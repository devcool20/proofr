import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import Settings
from app.db import OutreachEventRow, ProfileRow
from app.main import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(
        create_app(Settings(database_url=f"sqlite:///{tmp_path / 'web.db'}", ai_enabled=False))
    ) as client:
        client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
        yield client


def test_landing_preview_uses_actual_data_and_valid_scores_without_creating_profiles(client):
    result = client.get("/api/demo/preview")
    assert result.status_code == 200
    preview = result.json()
    assert preview["illustrative"] and preview["startup_count"] == 25
    assert preview["draft"]["startup_snapshot"]["location"] == "Gurugram"
    assert preview["draft"]["founder_snapshot"]["name"] == "Snehanshu Gandhi"
    maximums = {"sector": 30, "skills_product": 30, "shared_background": 25, "location": 15}
    for match in preview["matches"]:
        assert sum(match["components"].values()) == match["score"]
        assert all(0 <= value <= maximums[key] for key, value in match["components"].items())
    with client.app.state.factory() as db:
        assert db.scalar(select(func.count()).select_from(ProfileRow)) == 0


def test_illustrative_profile_creation_is_atomic_private_and_persistent(client):
    response = client.post("/api/demo/profile")
    assert response.status_code == 201, response.text
    profile = response.json()
    assert profile["illustrative"] and profile["status"] == "confirmed"
    assert client.get(f"/api/profiles/{profile['id']}").json() == profile
    with client.app.state.factory() as db:
        assert db.scalar(select(func.count()).select_from(OutreachEventRow)) == 1
    token = client.headers["X-Session-Token"]
    client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
    assert client.get(f"/api/profiles/{profile['id']}").status_code == 404
    client.headers["X-Session-Token"] = token
    assert client.delete(f"/api/profiles/{profile['id']}").status_code == 204


def test_dismissed_view_is_researchable_and_restore_is_consistent(client):
    p = client.post("/api/demo/profile").json()
    path = f"/api/profiles/{p['id']}"
    founder = client.get(path + "/recommendations").json()["items"][0]["founder_id"]
    client.put(path + f"/founders/{founder}/disposition", json={"dismissed": True})
    view = client.get(path + "/recommendations?dismissed_only=true").json()
    assert view["total"] == 1 and view["items"][0]["dismissed"]
    assert client.get(path + "/dispositions").json()["items"][0]["dismissed"]
    client.put(path + f"/founders/{founder}/disposition", json={"dismissed": False})
    assert client.get(path + "/recommendations?dismissed_only=true").json()["total"] == 0


def test_approval_checks_the_destination_that_was_actually_reviewed(client):
    p = client.post("/api/demo/profile").json()
    founder = client.get(f"/api/profiles/{p['id']}/recommendations").json()["items"][0][
        "founder_id"
    ]
    draft = client.post(f"/api/profiles/{p['id']}/drafts", json={"founder_id": founder}).json()
    path = f"/api/drafts/{draft['id']}"
    body = {
        "expected_version": 1,
        "reviewed": True,
        "expected_recipient": "another@example.com",
        "expected_mode": "capture",
        "expected_sender": "preview@proofr.invalid",
    }
    assert client.post(path + "/approve", json=body).status_code == 409
    assert not client.get(path).json()["approved"]
    body["expected_recipient"] = "preview@proofr.invalid"
    assert client.post(path + "/approve", json=body).status_code == 200


def test_unknown_api_and_asset_traversal_are_not_spa_responses(client):
    assert client.get("/api/not-a-real-endpoint").status_code == 404
    assert client.get("/%2e%2e%2fpyproject.toml").status_code == 404
