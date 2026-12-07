import asyncio
import json

import dns.resolver
import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import ROOT, Settings
from app.db import DispositionRow, DraftRow, DraftVersionRow, StartupRow
from app.drafting import Drafter
from app.email_research import check_domain, syntax_valid
from app.extraction import Extractor
from app.main import create_app
from app.matching import recommendations
from app.schemas import ProfileView, Startup


@pytest.fixture
def client(tmp_path):
    with TestClient(
        create_app(Settings(database_url=f"sqlite:///{tmp_path / 'test.db'}", ai_enabled=False))
    ) as client:
        client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
        yield client


def make_profile(
    client, sector="saas", school="IIT Bombay", employer="Boston Consulting Group", confirmed=True
):
    facts = [
        {"category": "name", "value": "Alex Kumar", "evidence": "Alex Kumar", "origin": "manual"}
    ]
    for category, value in [
        ("education", school),
        ("employment", employer),
        ("project", "Built an API with Python, SQL and React"),
    ]:
        if value:
            facts.append(
                {"category": category, "value": value, "evidence": value, "origin": "manual"}
            )
    prefs = {"sectors": [sector], "locations": ["Bangalore"], "target_roles": ["Backend engineer"]}
    result = client.post("/api/profiles/manual", json={"facts": facts, "preferences": prefs})
    assert result.status_code == 201, result.text
    profile = result.json()
    if confirmed:
        response = client.put(
            f"/api/profiles/{profile['id']}/confirm",
            json={"expected_revision": 1, "facts": facts, "preferences": prefs},
        )
        assert response.status_code == 200
        return response.json()
    return profile


def rank(client, profile):
    result = client.get(f"/api/profiles/{profile['id']}/recommendations")
    assert result.status_code == 200
    return result.json()


def draft(client, profile, founder_id=None):
    founder_id = founder_id or rank(client, profile)["items"][0]["founder_id"]
    response = client.post(f"/api/profiles/{profile['id']}/drafts", json={"founder_id": founder_id})
    assert response.status_code == 201, response.text
    return response.json()


def test_matching_explanations_and_profile_changes(client):
    p = make_profile(client)
    ranked = rank(client, p)
    assert ranked["total"] == 25
    assert ranked["profile_revision"] == 2
    for item in ranked["items"]:
        assert item["score"] == sum(item["components"].values())
        assert 0 <= item["score"] <= 100
        assert all(r["source_evidence"]["url"] for r in item["reasons"])
    kaagaz = next(m for m in ranked["items"] if m["company"] == "Kaagaz")
    assert kaagaz["components"]["shared_background"] == 15
    hiration = next(m for m in ranked["items"] if m["company"] == "Hiration")
    assert hiration["components"]["shared_background"] == 10  # BCG alias
    old = {m["founder_id"]: m["score"] for m in ranked["items"]}
    prefs = {**p["preferences"], "sectors": ["fintech"]}
    response = client.put(
        f"/api/profiles/{p['id']}/confirm",
        json={"expected_revision": 2, "facts": p["facts"], "preferences": prefs},
    )
    assert response.status_code == 200
    updated = rank(client, p)
    assert updated["profile_revision"] == 3
    assert any(m["score"] != old[m["founder_id"]] for m in updated["items"])
    assert any(
        m["components"]["sector"] == 30 and m["sector"] == "fintech" for m in updated["items"]
    )


def test_confirm_gate_dismiss_restore_filters_and_isolation(client):
    p = make_profile(client, confirmed=False)
    url = f"/api/profiles/{p['id']}"
    assert client.get(url + "/recommendations").status_code == 409
    assert client.post(url + "/drafts", json={"founder_id": "anything"}).status_code == 409
    p = make_profile(client)
    url = f"/api/profiles/{p['id']}"
    founder = rank(client, p)["items"][0]["founder_id"]
    path = url + f"/founders/{founder}/disposition"
    assert client.put(path, json={"dismissed": True}).status_code == 200
    assert founder not in [m["founder_id"] for m in rank(client, p)["items"]]
    assert client.post(url + "/drafts", json={"founder_id": founder}).status_code == 409
    assert client.put(path, json={"dismissed": False}).status_code == 200
    matches = client.get(url + "/recommendations?sector=fintech&location=Bangalore").json()["items"]
    assert matches and all(
        m["sector"] == "fintech" and m["location"] == "Bengaluru" for m in matches
    )
    client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
    assert client.get(url + "/recommendations").status_code == 404
    assert client.put(path, json={"dismissed": True}).status_code == 404


def test_sparse_profile_does_not_invent_connections():
    records = json.loads((ROOT / "data/startups.json").read_text())
    profile = ProfileView(
        id="test",
        revision=1,
        status="confirmed",
        method="manual",
        facts=[],
        preferences={},
        warnings=[],
    )
    matches = recommendations(profile, records)
    assert all(m["score"] == 0 and not m["shared_connections"] for m in matches)
    assert all(m["warnings"] for m in matches)
    assert matches == recommendations(profile, records)


def test_draft_version_history_conflicts_and_cascade(client):
    p = make_profile(client)
    d = draft(client, p)
    assert d["version"] == 1 and d["method"] == "template" and not d["approved"]
    assert d["evidence"] and not d["stale"] and d["review_required"]
    path = f"/api/drafts/{d['id']}"
    body = {"expected_version": 1, "subject": "A new subject", "body": "A user-written draft"}
    response = client.put(path, json=body)
    assert response.status_code == 200
    edited = response.json()
    assert edited["version"] == 2 and edited["method"] == "manual_edit"
    assert edited["history"][0]["body"] == d["body"]
    assert not edited["approved"] and edited["review_required"]
    assert client.put(path, json=body).status_code == 409
    regenerated = client.post(path + "/regenerate", json={"expected_version": 2})
    assert regenerated.status_code == 200
    assert regenerated.json()["version"] == 3
    assert len(regenerated.json()["history"]) == 3
    assert client.get(f"/api/profiles/{p['id']}/drafts").json()["total"] == 1
    client.delete(f"/api/profiles/{p['id']}")
    assert client.get(path).status_code == 404
    with client.app.state.factory() as db:
        for table in (DraftRow, DraftVersionRow, DispositionRow):
            assert db.scalar(select(func.count()).select_from(table)) == 0


def test_stale_profile_blocks_edit_and_regenerates(client):
    p = make_profile(client)
    d = draft(client, p)
    path = f"/api/drafts/{d['id']}"
    response = client.put(
        f"/api/profiles/{p['id']}/confirm",
        json={"expected_revision": 2, "facts": p["facts"], "preferences": p["preferences"]},
    )
    assert response.status_code == 200
    assert client.get(path).json()["stale"]
    assert (
        client.put(
            path, json={"expected_version": 1, "subject": "subject", "body": "body"}
        ).status_code
        == 409
    )
    regenerated = client.post(path + "/regenerate", json={"expected_version": 1}).json()
    assert not regenerated["stale"] and regenerated["profile_revision"] == 3
    assert regenerated["history"][0]["profile_revision"] == 2


def test_drafts_private_and_no_email_sending(client):
    p = make_profile(client)
    d = draft(client, p)
    client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
    assert client.get(f"/api/drafts/{d['id']}").status_code == 404
    assert (
        client.post(f"/api/drafts/{d['id']}/regenerate", json={"expected_version": 1}).status_code
        == 404
    )
    assert client.get(f"/api/profiles/{p['id']}/drafts").status_code == 404
    assert not d["sending_enabled"]  # Approval is required before restricted self-test dispatch.


@pytest.mark.parametrize("subject", ["", "   ", "Header\nBcc: someone@example.com"])
def test_bad_draft_edit(client, subject):
    p = make_profile(client)
    d = draft(client, p)
    assert (
        client.put(
            f"/api/drafts/{d['id']}",
            json={"expected_version": 1, "subject": subject, "body": "hello"},
        ).status_code
        == 422
    )


@pytest.mark.parametrize("mode", ["valid", "unknown_index", "extra_claim", "broken", "timeout"])
def test_small_model_cannot_inject_new_draft_claims(monkeypatch, mode):
    records = json.loads((ROOT / "data/startups.json").read_text())
    startup = Startup.model_validate(next(r for r in records if r["id"] == "rivia-ai"))
    profile = ProfileView(
        id="test",
        revision=2,
        status="confirmed",
        method="manual",
        facts=[{"category": "skill", "value": "Python", "evidence": "Python", "origin": "manual"}],
        preferences={},
        warnings=[],
    )

    async def fake_post(self, url, json):
        assert json["keep_alive"] == 0 and json["options"]["num_ctx"] == 2048
        if mode == "timeout":
            raise httpx.ReadTimeout("timeout")
        plan = {"fact_index": 0, "style": "warm", "ask": "learning"}
        if mode == "unknown_index":
            plan["fact_index"] = 7
        if mode == "extra_claim":
            plan["body"] = "We met at Stanford and NASA"
        content = "broken" if mode == "broken" else __import__("json").dumps(plan)
        return httpx.Response(
            200, request=httpx.Request("POST", url), json={"message": {"content": content}}
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    result = asyncio.run(
        Drafter(Settings(), asyncio.Lock()).generate(profile, startup, startup.founders[0])
    )
    assert result["method"] == ("ollama_assisted" if mode == "valid" else "template")
    assert "Stanford" not in result["body"] and "NASA" not in result["body"]
    assert not result["match_snapshot"]["shared_connections"]


def test_profile_change_during_model_generation_is_rejected(client, monkeypatch):
    p = make_profile(client)
    founder_id = rank(client, p)["items"][0]["founder_id"]
    original = client.app.state.drafter.generate

    async def changed(*args):
        payload = await original(*args)
        response = await asyncio.to_thread(
            client.put,
            f"/api/profiles/{p['id']}/confirm",
            json={"expected_revision": 2, "facts": p["facts"], "preferences": p["preferences"]},
        )
        assert response.status_code == 200
        return payload

    monkeypatch.setattr(client.app.state.drafter, "generate", changed)
    assert (
        client.post(f"/api/profiles/{p['id']}/drafts", json={"founder_id": founder_id}).status_code
        == 409
    )


def test_research_publication_does_not_claim_deliverability(client):
    summary = client.get("/api/email-research/summary").json()
    assert summary["sample_size"] == 10
    assert summary["published_founder_count"] == 3
    records = json.loads((ROOT / "data/startups.json").read_text())
    all_candidates = []
    for record in records:
        founder = record["founders"][0]
        response = client.get(f"/api/founders/{founder['id']}/email-research")
        assert response.status_code == 200
        research = response.json()
        assert not research["sending_enabled"]
        all_candidates.extend(research["candidates"])
    assert all(
        c.get("deliverability", "unknown") == "unknown" and not c.get("mailbox_verified", False)
        for c in all_candidates
    )
    general = [c for c in all_candidates if c["kind"] == "published_general"]
    assert general and all(c["source_url"] for c in general)
    assert not syntax_valid("bad..address@example.com")
    assert not syntax_valid("one@example.com\r\nBcc: two@example.com")
    assert syntax_valid("first.last+tag@example.com")
    assert client.get("/api/founders/missing/email-research").status_code == 404


@pytest.mark.parametrize(
    "mode,status",
    [
        ("mx", "mx_found"),
        ("null", "null_mx"),
        ("nxdomain", "domain_not_found"),
        ("implicit", "implicit_route_possible"),
        ("timeout", "unknown"),
    ],
)
def test_dns_failures_and_mailbox_uncertainty(mode, status):
    class Answer:
        exchange = "." if mode == "null" else "mx.example.com."

    class Resolver:
        def resolve(self, domain, kind):
            if mode == "nxdomain":
                raise dns.resolver.NXDOMAIN()
            if mode == "timeout":
                raise dns.exception.Timeout()
            if mode == "implicit" and kind == "MX":
                raise dns.resolver.NoAnswer()
            return [Answer()]

    result = check_domain("example.com", Resolver())
    assert result["status"] == status and not result["mailbox_verified"]


def test_draft_history_persists_across_restart(tmp_path):
    settings = Settings(database_url=f"sqlite:///{tmp_path / 'persist.db'}", ai_enabled=False)
    with TestClient(create_app(settings)) as client:
        token = client.post("/api/sessions").json()["token"]
        client.headers["X-Session-Token"] = token
        p = make_profile(client)
        d = draft(client, p)
        assert (
            client.put(
                f"/api/drafts/{d['id']}",
                json={"expected_version": 1, "subject": "Edited", "body": "Edited content"},
            ).status_code
            == 200
        )
    with TestClient(create_app(settings)) as client:
        result = client.get(f"/api/drafts/{d['id']}", headers={"X-Session-Token": token}).json()
        assert result["version"] == 2 and len(result["history"]) == 2


def test_changed_catalog_marks_draft_stale(client):
    p = make_profile(client)
    d = draft(client, p)
    with client.app.state.factory.begin() as db:
        row = db.get(StartupRow, d["startup_snapshot"]["id"])
        row.payload = {**row.payload, "description": "Updated product description"}
    view = client.get(f"/api/drafts/{d['id']}").json()
    assert view["stale"] and "catalog_changed" in view["stale_reasons"]
    assert (
        client.put(
            f"/api/drafts/{d['id']}",
            json={"expected_version": 1, "subject": "Edited", "body": "Edited"},
        ).status_code
        == 409
    )


def test_extraction_and_drafting_share_single_model_slot(monkeypatch):
    active, peak = 0, 0

    async def fake_post(self, url, json):
        nonlocal active, peak
        active += 1
        peak = max(peak, active)
        await asyncio.sleep(0.01)
        active -= 1
        content = (
            {"facts": [{"category": "skill", "value": "Python", "evidence": "Python"}]}
            if "facts" in json["format"]["properties"]
            else {"fact_index": 0, "style": "direct", "ask": "learning"}
        )
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={"message": {"content": __import__("json").dumps(content)}},
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)

    async def run():
        lock = asyncio.Lock()
        extractor = Extractor(Settings())
        extractor.lock = lock
        drafter = Drafter(Settings(), lock)
        startup = Startup.model_validate(json.loads((ROOT / "data/startups.json").read_text())[0])
        profile = ProfileView(
            id="test",
            revision=2,
            status="confirmed",
            method="manual",
            facts=[{"category": "skill", "value": "Python", "evidence": "Python"}],
            preferences={},
            warnings=[],
        )
        await asyncio.gather(
            extractor.extract("Python"), drafter.generate(profile, startup, startup.founders[0])
        )

    asyncio.run(run())
    assert peak == 1
