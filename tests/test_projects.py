import asyncio

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.extraction import Extractor, clean_project_name, fallback_facts, grounded
from app.main import create_app

TEXT = """Alex Kumar
Projects
MicroManus Live | GitHub

• Self-hosted research assistant that searches and compiles reports.
• Built a Python API with SQL storage and
token billing for a small student community.

CaseVault Live | GitHub
• Built an interactive timeline with React.
• Added search filters and relationship views.
Skills
Python, SQL, React
"""


def test_names_exclude_link_labels_and_each_project_keeps_all_its_points():
    facts = fallback_facts(TEXT)
    projects = [fact for fact in facts if fact.category == "project"]
    assert {fact.project_name for fact in projects} == {"MicroManus", "CaseVault"}
    assert len({fact.project_key for fact in projects}) == 2
    first = [fact for fact in projects if fact.project_name == "MicroManus"]
    second = [fact for fact in projects if fact.project_name == "CaseVault"]
    assert len(first) == len(second) == 2
    assert "SQL storage and token billing" in first[1].value
    assert all("timeline" not in fact.value for fact in first)
    assert all("research assistant" not in fact.value for fact in second)
    assert "MicroManus Live | GitHub" in first[0].evidence
    assert all(grounded(fact, TEXT) for fact in facts)


@pytest.mark.parametrize(
    "raw,expected",
    [
        ("MicroManus Live | GitHub", "MicroManus"),
        ("CaseVault | Live Demo | GitHub", "CaseVault"),
        ("Cloud Notes | https://example.com", "Cloud Notes"),
        ("Go Live", "Go Live"),
        ("Live Caption Studio", "Live Caption Studio"),
        ("GitHub Copilot", "GitHub Copilot"),
    ],
)
def test_link_cleanup_preserves_actual_project_names(raw, expected):
    assert clean_project_name(raw) == expected


def test_long_project_keeps_one_identity_across_storage_chunks():
    source = (
        "Alex Kumar\nProjects\nResearch Desk Live | GitHub\n• Built "
        + "a useful analysis workflow " * 55
        + "with Python.\n• Added searchable reports."
    )
    facts = [fact for fact in fallback_facts(source) if fact.category == "project"]
    assert len(facts) > 2
    assert len({fact.project_key for fact in facts}) == 1
    assert {fact.project_name for fact in facts} == {"Research Desk"}
    assert all(len(fact.value) <= 500 and grounded(fact, source) for fact in facts)
    assert "Added searchable reports" in facts[-1].value


def test_project_metadata_survives_confirmation_and_unfounded_names_are_rejected(tmp_path):
    with TestClient(
        create_app(Settings(database_url=f"sqlite:///{tmp_path / 'projects.db'}", ai_enabled=False))
    ) as client:
        client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
        p = client.post("/api/profiles/extract", json={"text": TEXT}).json()
        path = f"/api/profiles/{p['id']}"
        forged = [dict(fact) for fact in p["facts"]]
        next(fact for fact in forged if fact["category"] == "project")["project_name"] = (
            "Invented Project"
        )
        assert (
            client.put(
                path + "/confirm", json={"expected_revision": 1, "facts": forged}
            ).status_code
            == 422
        )
        response = client.put(path + "/confirm", json={"expected_revision": 1, "facts": p["facts"]})
        assert response.status_code == 200, response.text
        assert response.json()["facts"] == p["facts"]
        assert client.get(path).json()["facts"] == p["facts"]


def test_model_title_and_bullet_fragments_do_not_duplicate_parsed_projects(monkeypatch):
    async def fake_post(self, url, json):
        return httpx.Response(
            200,
            request=httpx.Request("POST", url),
            json={
                "message": {
                    "content": __import__("json").dumps(
                        {
                            "facts": [
                                {
                                    "category": "project",
                                    "value": "MicroManus Live | GitHub",
                                    "evidence": "MicroManus Live | GitHub",
                                },
                                {
                                    "category": "project",
                                    "value": "Built a Python API with SQL storage and",
                                    "evidence": "Built a Python API with SQL storage and",
                                },
                            ]
                        }
                    )
                }
            },
        )

    monkeypatch.setattr(httpx.AsyncClient, "post", fake_post)
    facts, method, _ = asyncio.run(Extractor(Settings()).extract(TEXT))
    assert method == "ollama"
    projects = [fact for fact in facts if fact.category == "project"]
    assert len(projects) == 4
    assert all(fact.project_key and fact.project_name for fact in projects)
