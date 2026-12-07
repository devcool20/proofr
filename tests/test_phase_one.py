import asyncio
import io
import json

import httpx
import pytest
from docx import Document
from fastapi.testclient import TestClient
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject
from sqlalchemy import func, select

from app.catalog import import_catalog
from app.config import ROOT, Settings
from app.db import StartupRow
from app.extraction import Extractor, fallback_facts, grounded
from app.main import create_app

SAMPLE = "Alex Kumar\nEducation\nB.Tech at Example University\nExperience\nBackend intern at Example Labs\nProjects\nBuilt a billing API\nSkills\nPython, FastAPI, SQL\nInterests\nFintech and cycling"


@pytest.fixture
def client(tmp_path):
    app = create_app(Settings(database_url=f"sqlite:///{tmp_path / 'test.db'}", ai_enabled=False))
    with TestClient(app) as client:
        token = client.post("/api/sessions").json()["token"]
        client.headers["X-Session-Token"] = token
        yield client


def extract(client):
    response = client.post("/api/profiles/extract", json={"text": SAMPLE})
    assert response.status_code == 201, response.text
    return response.json()


def test_full_profile_journey_and_revision(client):
    profile = extract(client)
    assert profile["status"] == "pending_confirmation"
    assert profile["method"] == "fallback"
    assert any(f["value"] == "FastAPI" for f in profile["facts"])
    body = {
        "expected_revision": 1,
        "facts": profile["facts"],
        "preferences": {"sectors": ["fintech"], "target_roles": ["Backend engineer"]},
    }
    result = client.put(f"/api/profiles/{profile['id']}/confirm", json=body)
    assert result.status_code == 200
    assert result.json()["status"] == "confirmed"
    assert result.json()["revision"] == 2
    assert client.get(f"/api/profiles/{profile['id']}").json() == result.json()
    assert client.put(f"/api/profiles/{profile['id']}/confirm", json=body).status_code == 409


def test_evidence_rejection_and_manual_correction(client):
    profile = extract(client)
    fact = {
        "category": "employment",
        "value": "Worked at NASA",
        "evidence": "Worked at NASA",
        "origin": "resume",
    }
    body = {"expected_revision": 1, "facts": [fact]}
    assert client.put(f"/api/profiles/{profile['id']}/confirm", json=body).status_code == 422
    fact["origin"] = "manual"
    assert client.put(f"/api/profiles/{profile['id']}/confirm", json=body).status_code == 200


def test_profile_session_isolation_and_delete(client):
    profile = extract(client)
    path = f"/api/profiles/{profile['id']}"
    original = client.headers["X-Session-Token"]
    client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
    assert client.get(path).status_code == 404
    assert client.delete(path).status_code == 404
    client.headers["X-Session-Token"] = original
    assert client.delete(path).status_code == 204
    assert client.get(path).status_code == 404
    del client.headers["X-Session-Token"]
    assert client.post("/api/profiles/extract", json={"text": SAMPLE}).status_code == 401


def test_manual_entry(client):
    result = client.post(
        "/api/profiles/manual",
        json={"facts": [{"category": "skill", "value": "Python", "evidence": "I use Python"}]},
    )
    assert result.status_code == 201
    assert result.json()["method"] == "manual"
    assert result.json()["facts"][0]["origin"] == "manual"
    assert result.json()["status"] == "pending_confirmation"


@pytest.mark.parametrize("text", ["", "   ", "a" * 30001])
def test_invalid_profile_text(client, text):
    assert client.post("/api/profiles/extract", json={"text": text}).status_code == 422


def test_docx_upload(client):
    doc = Document()
    for line in SAMPLE.splitlines():
        doc.add_paragraph(line)
    table = doc.add_table(rows=1, cols=1)
    table.cell(0, 0).text = "Docker"
    stream = io.BytesIO()
    doc.save(stream)
    result = client.post("/api/profiles/upload", files={"file": ("cv.docx", stream.getvalue())})
    assert result.status_code == 201
    assert any(f["value"] == "Docker" for f in result.json()["facts"])


def test_scanned_pdf_upload(client):
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    stream = io.BytesIO()
    writer.write(stream)
    result = client.post("/api/profiles/upload", files={"file": ("scanned.pdf", stream.getvalue())})
    assert result.status_code == 201
    assert result.json()["facts"] == []
    assert any("Scanned" in w for w in result.json()["warnings"])


def test_text_pdf_upload(client):
    writer = PdfWriter()
    page = writer.add_blank_page(width=612, height=792)
    font = DictionaryObject(
        {
            NameObject("/Type"): NameObject("/Font"),
            NameObject("/Subtype"): NameObject("/Type1"),
            NameObject("/BaseFont"): NameObject("/Helvetica"),
        }
    )
    page[NameObject("/Resources")] = DictionaryObject(
        {NameObject("/Font"): DictionaryObject({NameObject("/F1"): writer._add_object(font)})}
    )
    content = DecodedStreamObject()
    content.set_data(
        b"BT /F1 12 Tf 50 700 Td (Alex Kumar) Tj 0 -20 Td (Skills) Tj 0 -20 Td (Python, FastAPI and Docker) Tj ET"
    )
    page[NameObject("/Contents")] = writer._add_object(content)
    stream = io.BytesIO()
    writer.write(stream)
    result = client.post("/api/profiles/upload", files={"file": ("cv.pdf", stream.getvalue())})
    assert result.status_code == 201
    assert any(f["value"] == "Python" for f in result.json()["facts"])


def test_encrypted_and_excessive_page_pdf(client):
    writer = PdfWriter()
    writer.add_blank_page(width=612, height=792)
    writer.encrypt("secret")
    stream = io.BytesIO()
    writer.write(stream)
    result = client.post("/api/profiles/upload", files={"file": ("locked.pdf", stream.getvalue())})
    assert result.status_code == 422
    assert "Password" in result.json()["detail"]
    writer = PdfWriter()
    for _ in range(16):
        writer.add_blank_page(width=612, height=792)
    stream = io.BytesIO()
    writer.write(stream)
    assert (
        client.post(
            "/api/profiles/upload", files={"file": ("long.pdf", stream.getvalue())}
        ).status_code
        == 422
    )


@pytest.mark.parametrize(
    "name,content",
    [("cv.exe", b"malware"), ("cv.pdf", b"not pdf"), ("cv.docx", b"broken zip"), ("cv.pdf", b"")],
)
def test_bad_upload(client, name, content):
    assert client.post("/api/profiles/upload", files={"file": (name, content)}).status_code == 422


def test_large_upload(client):
    assert (
        client.post(
            "/api/profiles/upload", files={"file": ("large.pdf", b"x" * (5 * 1024 * 1024 + 1))}
        ).status_code
        == 413
    )


def test_catalog_and_filters(client):
    catalog = client.get("/api/startups").json()
    assert catalog["total"] == len(catalog["items"]) == 25
    for record in catalog["items"]:
        assert record["evidence"] and record["founders"][0]["evidence"]
        assert client.get(f"/api/startups/{record['id']}").status_code == 200
        assert client.get(f"/api/founders/{record['founders'][0]['id']}").status_code == 200
    assert client.get("/api/startups?sector=fintech").json()["total"] > 0
    assert client.get("/api/startups?q=Samanyou").json()["total"] == 1
    assert len(client.get("/api/startups?limit=2&offset=2").json()["items"]) == 2
    assert client.get("/api/startups?location=Gurugram").json()["total"] > 0
    assert client.get("/api/startups/missing").status_code == 404


def test_import_idempotency_and_atomic_duplicate_rejection(client, tmp_path):
    factory = client.app.state.factory
    assert import_catalog(factory, ROOT / "data/startups.json") == 25
    records = json.loads((ROOT / "data/startups.json").read_text())
    records.append(records[0])
    duplicate = tmp_path / "duplicate.json"
    duplicate.write_text(json.dumps(records))
    with pytest.raises(ValueError, match="Duplicate"):
        import_catalog(factory, duplicate)
    with factory() as db:
        assert db.scalar(select(func.count()).select_from(StartupRow)) == 25


def test_fallback_does_not_invent_go_or_java():
    facts = fallback_facts("Skills\nDjango JavaScript")
    assert not any(f.value in ("Go", "Java") for f in facts)
    assert all(grounded(f, "Skills\nDjango JavaScript") for f in facts)


@pytest.mark.parametrize("mode", ["valid", "ungrounded", "broken", "timeout"])
def test_model_output_validation(monkeypatch, mode):
    async def fake_post(self, url, json):
        assert json["options"]["num_ctx"] == 2048
        assert json["keep_alive"] == 0
        assert json["think"] is False
        if mode == "timeout":
            raise httpx.ReadTimeout("test timeout")
        value = "Python" if mode == "valid" else "NASA"
        content = (
            "broken"
            if mode == "broken"
            else __import__("json").dumps(
                {"facts": [{"category": "skill", "value": value, "evidence": value}]}
            )
        )
        return httpx.Response(
            200, request=httpx.Request("POST", url), json={"message": {"content": content}}
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    facts, method, warnings = asyncio.run(Extractor(Settings()).extract(SAMPLE))
    assert method == ("ollama" if mode == "valid" else "fallback")
    assert all(grounded(f, SAMPLE) for f in facts)
    assert not any(f.value == "NASA" for f in facts)
    assert warnings


def test_confirmed_profile_survives_restart(tmp_path):
    settings = Settings(database_url=f"sqlite:///{tmp_path / 'persist.db'}", ai_enabled=False)
    with TestClient(create_app(settings)) as client:
        token = client.post("/api/sessions").json()["token"]
        client.headers["X-Session-Token"] = token
        profile = extract(client)
        result = client.put(
            f"/api/profiles/{profile['id']}/confirm",
            json={"expected_revision": 1, "facts": profile["facts"]},
        )
        assert result.status_code == 200
    with TestClient(create_app(settings)) as client:
        assert (
            client.get(f"/api/profiles/{profile['id']}", headers={"X-Session-Token": token}).json()[
                "status"
            ]
            == "confirmed"
        )
