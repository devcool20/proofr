import csv
import io
import smtplib
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from email import policy as email_policy
from email.parser import Parser

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.config import Settings
from app.db import (
    ApprovalRow,
    OutreachEventRow,
    OutreachRow,
    SendAttemptRow,
    SendSlotRow,
    StartupRow,
)
from app.main import create_app
from app.transport import DeliveryResult, deliver, message_for, send_policy


@pytest.fixture
def setup(tmp_path):
    settings = Settings(database_url=f"sqlite:///{tmp_path / 'test.db'}", ai_enabled=False)
    with TestClient(create_app(settings)) as client:
        token = client.post("/api/sessions").json()["token"]
        client.headers["X-Session-Token"] = token
        facts = [
            {
                "category": "name",
                "value": "Alex Kumar",
                "evidence": "Alex Kumar",
                "origin": "manual",
            },
            {"category": "skill", "value": "Python", "evidence": "Python", "origin": "manual"},
        ]
        p = client.post("/api/profiles/manual", json={"facts": facts}).json()
        assert (
            client.put(
                f"/api/profiles/{p['id']}/confirm", json={"expected_revision": 1, "facts": facts}
            ).status_code
            == 200
        )
        founder_id = client.get("/api/startups").json()["items"][0]["founders"][0]["id"]
        response = client.post(f"/api/profiles/{p['id']}/drafts", json={"founder_id": founder_id})
        assert response.status_code == 201, response.text
        yield client, p, response.json(), settings


def approve(client, draft):
    response = client.post(
        f"/api/drafts/{draft['id']}/approve",
        json={"expected_version": draft["version"], "reviewed": True},
    )
    assert response.status_code == 200, response.text
    return response.json()


def send_body(version=1, key="test-send-key", recipient="preview@proofr.invalid", retry_of=None):
    return {
        "expected_version": version,
        "idempotency_key": key,
        "recipient": recipient,
        "retry_of": retry_of,
    }


def test_capture_exact_version_idempotency_preview_and_tracking(setup):
    client, p, draft, _ = setup
    path = f"/api/drafts/{draft['id']}"
    assert client.post(path + "/test-send", json=send_body()).status_code == 409
    approval = approve(client, draft)
    assert approve(client, draft)["id"] == approval["id"]
    current = client.get(path).json()
    assert current["approved"] and not current["review_required"] and current["sending_enabled"]
    first = client.post(path + "/test-send", json=send_body())
    assert first.status_code == 200, first.text
    attempt = first.json()
    assert attempt["status"] == "captured" and not attempt["confirmed_delivery"]
    replay = client.post(path + "/test-send", json=send_body()).json()
    assert replay["id"] == attempt["id"] and replay["replayed"]
    assert replay["created_at"] == attempt["created_at"]
    assert client.post(path + "/test-send", json=send_body(key="another-key")).status_code == 409
    assert not client.get(path).json()["sending_enabled"]
    eml = client.get(attempt["message_url"])
    assert eml.status_code == 200
    message = Parser(policy=email_policy.default).parsestr(eml.text)
    assert str(message["To"]) == "preview@proofr.invalid"
    assert not message["Cc"] and not message["Bcc"]
    assert message.get_content().strip() == draft["body"].strip()
    outreach = client.get(f"/api/profiles/{p['id']}/outreach").json()
    assert outreach["counts"] == {"captured": 1}
    kinds = [
        e["kind"]
        for e in client.get(
            f"/api/profiles/{p['id']}/outreach/{draft['founder_id']}/events"
        ).json()["items"]
    ]
    assert "draft_approved" in kinds and "send_captured" in kinds
    assert client.get(f"/api/send-attempts/{attempt['id']}").json()["status"] == "captured"


@pytest.mark.parametrize(
    "change", ["edit", "regenerate", "profile", "catalog", "destination", "revoke"]
)
def test_changes_invalidate_approval(setup, change):
    client, p, draft, settings = setup
    approve(client, draft)
    path = f"/api/drafts/{draft['id']}"
    if change == "edit":
        assert (
            client.put(
                path, json={"expected_version": 1, "subject": "Edited", "body": "Edited body"}
            ).status_code
            == 200
        )
    elif change == "regenerate":
        assert client.post(path + "/regenerate", json={"expected_version": 1}).status_code == 200
    elif change == "profile":
        assert (
            client.put(
                f"/api/profiles/{p['id']}/confirm",
                json={"expected_revision": 2, "facts": p["facts"]},
            ).status_code
            == 200
        )
    elif change == "catalog":
        with client.app.state.factory.begin() as db:
            row = db.get(StartupRow, draft["startup_snapshot"]["id"])
            row.payload = {**row.payload, "description": "Updated description"}
    elif change == "destination":
        settings.test_recipient = "self@example.com"
    else:
        assert client.post(path + "/revoke", json={"expected_version": 1}).status_code == 200
    assert not client.get(path).json()["approved"]
    recipient = send_policy(settings)["recipient"]
    assert client.post(path + "/test-send", json=send_body(recipient=recipient)).status_code == 409


def test_other_recipients_and_cc_bcc_never_dispatch(setup):
    client, _, draft, _ = setup
    approve(client, draft)
    path = f"/api/drafts/{draft['id']}/test-send"
    assert client.post(path, json=send_body(recipient="founder@company.com")).status_code == 403
    for field in ("cc", "bcc", "to", "body"):
        assert (
            client.post(path, json={**send_body(), field: "founder@company.com"}).status_code == 422
        )
    with client.app.state.factory() as db:
        assert db.scalar(select(func.count()).select_from(SendAttemptRow)) == 0


def test_idempotency_key_cannot_change_request(setup):
    client, _, draft, _ = setup
    approve(client, draft)
    path = f"/api/drafts/{draft['id']}/test-send"
    assert client.post(path, json=send_body()).status_code == 200
    assert client.post(path, json=send_body(version=2)).status_code == 409


def test_failed_attempt_requires_deliberate_retry(setup):
    client, _, draft, _ = setup
    approve(client, draft)
    path = f"/api/drafts/{draft['id']}/test-send"
    client.app.state.transport = lambda _: DeliveryResult("failed", "Explicit test rejection")
    failure = client.post(path, json=send_body()).json()
    assert failure["status"] == "failed"
    assert client.post(path, json=send_body(key="different-key")).status_code == 409
    client.app.state.transport = lambda _: DeliveryResult("captured", "Test capture")
    retried = client.post(path, json=send_body(key="deliberate-retry", retry_of=failure["id"]))
    assert retried.status_code == 200, retried.text
    assert retried.json()["status"] == "captured"
    assert client.post(path, json=send_body()).json()["status"] == "failed"


@pytest.mark.parametrize("status", ["unknown", "smtp_accepted"])
def test_uncertain_and_accepted_messages_cannot_be_resent(setup, status):
    client, _, draft, _ = setup
    approve(client, draft)
    client.app.state.transport = lambda _: DeliveryResult(status, "Test outcome")
    path = f"/api/drafts/{draft['id']}/test-send"
    result = client.post(path, json=send_body()).json()
    assert result["status"] == status and not result["confirmed_delivery"]
    assert (
        client.post(path, json=send_body(key="unsafe-retry-key", retry_of=result["id"])).status_code
        == 409
    )


def test_unknown_transport_error_is_not_retryable(setup):
    client, _, draft, _ = setup
    approve(client, draft)

    def crashed(_):
        raise RuntimeError("private credential-like diagnostic must not be exposed")

    client.app.state.transport = crashed
    result = client.post(f"/api/drafts/{draft['id']}/test-send", json=send_body()).json()
    assert result["status"] == "unknown"
    assert "credential" not in result["detail"]


def test_simultaneous_requests_dispatch_once_and_protect_in_flight_profile(setup):
    client, p, draft, _ = setup
    approve(client, draft)
    entered, release = threading.Event(), threading.Event()
    calls = []

    def transport(message):
        calls.append(message)
        entered.set()
        assert release.wait(5)
        return DeliveryResult("captured", "Captured")

    client.app.state.transport = transport
    path = f"/api/drafts/{draft['id']}/test-send"
    with ThreadPoolExecutor(max_workers=1) as pool:
        future = pool.submit(client.post, path, json=send_body())
        try:
            assert entered.wait(5)
            replay = client.post(path, json=send_body()).json()
            assert replay["status"] == "sending" and replay["replayed"]
            assert client.post(path, json=send_body(key="another-flight-key")).status_code == 409
            assert client.delete(f"/api/profiles/{p['id']}").status_code == 409
        finally:
            release.set()
        assert future.result().status_code == 200
    assert len(calls) == 1


def test_private_attempts_notes_export_and_cascade(setup):
    client, p, draft, _ = setup
    approve(client, draft)
    attempt = client.post(f"/api/drafts/{draft['id']}/test-send", json=send_body()).json()
    url = f"/api/profiles/{p['id']}/outreach/{draft['founder_id']}"
    response = client.put(
        url, json={"notes": '=HYPERLINK("bad")', "outcome": "replied", "saved": True}
    )
    assert response.status_code == 200
    assert response.json()["outcome_source"] == "user_reported"
    assert (
        client.put(url, json={"notes": "stale update", "expected_revision": 0}).status_code == 409
    )
    data = client.get(f"/api/profiles/{p['id']}/outreach.csv")
    rows = list(csv.reader(io.StringIO(data.text.lstrip("\ufeff"))))
    assert rows[1][6].startswith("'=") and rows[1][5] == "user_reported"
    assert rows[1][-1] == "False"
    token = client.headers["X-Session-Token"]
    client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
    for private_url in (
        attempt["message_url"],
        f"/api/send-attempts/{attempt['id']}",
        f"/api/profiles/{p['id']}/outreach.csv",
        url + "/events",
    ):
        assert client.get(private_url).status_code == 404
    client.headers["X-Session-Token"] = token
    assert client.delete(f"/api/profiles/{p['id']}").status_code == 204
    with client.app.state.factory() as db:
        for table in (ApprovalRow, SendAttemptRow, SendSlotRow, OutreachRow, OutreachEventRow):
            assert db.scalar(select(func.count()).select_from(table)) == 0


def test_hourly_limits(setup):
    client, p, draft, settings = setup
    settings.sends_per_hour = 1
    approve(client, draft)
    assert client.post(f"/api/drafts/{draft['id']}/test-send", json=send_body()).status_code == 200
    second = client.post(
        f"/api/profiles/{p['id']}/drafts", json={"founder_id": draft["founder_id"]}
    ).json()
    approve(client, second)
    assert (
        client.post(
            f"/api/drafts/{second['id']}/test-send", json=send_body(key="second-version-key")
        ).status_code
        == 429
    )
    client.app.state.quota.limit = 1
    assert (
        client.post(
            f"/api/profiles/{p['id']}/drafts", json={"founder_id": draft["founder_id"]}
        ).status_code
        == 429
    )


def smtp_settings(**overrides):
    return Settings(
        send_mode="smtp",
        test_recipient="self@example.com",
        smtp_host="smtp.example.com",
        smtp_from="self@example.com",
        smtp_username="self@example.com",
        smtp_password="test-secret",
        **overrides,
    )


def test_public_demo_forces_capture_without_credentials():
    settings = Settings(public_demo=True, send_mode="smtp", test_recipient="private@example.com")
    policy = send_policy(settings)
    assert (
        policy["mode"] == "capture"
        and policy["ready"]
        and policy["recipient"] == "preview@proofr.invalid"
    )
    assert send_policy(Settings(send_mode="smtp"))["ready"] is False


@pytest.mark.parametrize(
    "mode,expected",
    [
        ("ok", "smtp_accepted"),
        ("refused", "failed"),
        ("auth", "failed"),
        ("data_rejected", "failed"),
        ("disconnect", "unknown"),
        ("timeout", "unknown"),
        ("quit_failure", "smtp_accepted"),
    ],
)
def test_smtp_outcomes_and_envelope_guard(monkeypatch, mode, expected):
    settings = smtp_settings()
    calls = []

    class SMTP:
        def __init__(self, host, port, **kwargs):
            calls.append((host, port))

        def ehlo(self):
            pass

        def starttls(self, **kwargs):
            assert kwargs["context"].check_hostname

        def login(self, username, password):
            assert username == "self@example.com" and password == "test-secret"
            if mode == "auth":
                raise smtplib.SMTPAuthenticationError(535, b"sensitive diagnostic")

        def send_message(self, message, from_addr, to_addrs):
            assert to_addrs == ["self@example.com"] and from_addr == "self@example.com"
            if mode == "data_rejected":
                raise smtplib.SMTPDataError(550, b"Rejected")
            if mode == "disconnect":
                raise smtplib.SMTPServerDisconnected("disconnected")
            if mode == "timeout":
                raise TimeoutError()
            return {"self@example.com": (550, b"refused")} if mode == "refused" else {}

        def quit(self):
            if mode == "quit_failure":
                raise smtplib.SMTPServerDisconnected("already accepted")

        def close(self):
            pass

    monkeypatch.setattr(smtplib, "SMTP", SMTP)
    message = message_for(
        {"subject": "Hello", "body": "Test only"},
        send_policy(settings),
        "test-id",
        datetime.now(timezone.utc),
    )
    result = deliver(settings, message)
    assert (
        result.status == expected
        and "test-secret" not in result.detail
        and "sensitive diagnostic" not in result.detail
    )
    assert len(calls) == 1
    message.replace_header("To", "founder@example.com")
    assert deliver(settings, message).status == "failed"
    assert len(calls) == 1


def test_smtp_ssl_and_cc_guard(monkeypatch):
    settings = smtp_settings(smtp_security="ssl", smtp_port=465)

    class SMTP:
        def __init__(self, host, port, **kwargs):
            assert port == 465 and kwargs["context"].check_hostname

        def login(self, *_):
            pass

        def send_message(self, *_args, **_kwargs):
            return {}

        def quit(self):
            pass

    monkeypatch.setattr(smtplib, "SMTP_SSL", SMTP)
    message = message_for(
        {"subject": "Test", "body": "Test"}, send_policy(settings), "id", datetime.now(timezone.utc)
    )
    assert deliver(settings, message).status == "smtp_accepted"
    message["Cc"] = "founder@example.com"
    assert deliver(settings, message).status == "failed"


def test_interrupted_dispatch_recovery_is_durable_and_never_retried(setup):
    client, p, draft, settings = setup
    approve(client, draft)
    result = client.post(f"/api/drafts/{draft['id']}/test-send", json=send_body()).json()
    # Simulate the durable state left behind by a crash after external submission.
    with client.app.state.factory.begin() as db:
        attempt = db.get(SendAttemptRow, result["id"])
        attempt.status = "sending"
    token = client.headers["X-Session-Token"]
    with TestClient(create_app(settings)) as restarted:
        restarted.headers["X-Session-Token"] = token
        recovered = restarted.get(f"/api/send-attempts/{result['id']}").json()
        assert recovered["status"] == "unknown"
        assert (
            restarted.post(
                f"/api/drafts/{draft['id']}/test-send",
                json=send_body(key="recovered-new-key", retry_of=result["id"]),
            ).status_code
            == 409
        )
        assert (
            restarted.get(f"/api/profiles/{p['id']}/outreach").json()["items"][0]["status"]
            == "unknown"
        )
