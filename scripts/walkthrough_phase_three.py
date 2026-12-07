"""Live upload-to-capture acceptance check. Refuses any externally delivered email."""

import argparse
import csv
import io
import json
import secrets
import time
from datetime import datetime, timezone
from email import policy as email_policy
from email.parser import Parser
from pathlib import Path

import httpx
from docx import Document


def checked(response):
    response.raise_for_status()
    return response.json()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--require-ai", action="store_true")
    args = parser.parse_args()
    started = time.perf_counter()
    with httpx.Client(base_url=args.base_url, timeout=90, trust_env=False) as client:
        client.headers["X-Session-Token"] = checked(client.post("/api/sessions"))["token"]
        policy = checked(client.get("/api/send-policy"))
        if (
            policy["mode"] != "capture"
            or policy["recipient"] != "preview@proofr.invalid"
            or not policy["ready"]
        ):
            raise SystemExit(
                "This walkthrough requires default local capture to preview@proofr.invalid. No email was submitted."
            )
        doc = Document()
        for line in [
            "Alex Kumar",
            "Education",
            "B.Tech at IIT Bombay",
            "Projects",
            "Built document tools with Python and SQL",
            "Skills",
            "Python, SQL, React",
        ]:
            doc.add_paragraph(line)
        buffer = io.BytesIO()
        doc.save(buffer)
        profile = checked(
            client.post(
                "/api/profiles/upload",
                files={"file": ("synthetic-phase-three.docx", buffer.getvalue())},
            )
        )
        profile_id = profile["id"]
        try:
            if args.require_ai:
                assert profile["method"] == "ollama", profile["warnings"]
            checked(
                client.put(
                    f"/api/profiles/{profile_id}/confirm",
                    json={
                        "expected_revision": 1,
                        "facts": profile["facts"],
                        "preferences": {
                            "sectors": ["saas"],
                            "locations": ["Gurgaon"],
                            "target_roles": ["Software engineer"],
                        },
                    },
                )
            )
            matches = checked(client.get(f"/api/profiles/{profile_id}/recommendations"))
            match = next(m for m in matches["items"] if m["startup_id"] == "kaagaz")
            draft = checked(
                client.post(
                    f"/api/profiles/{profile_id}/drafts", json={"founder_id": match["founder_id"]}
                )
            )
            if args.require_ai:
                assert draft["method"] == "ollama_assisted", draft["warnings"]
            path = f"/api/drafts/{draft['id']}"
            edited = checked(
                client.put(
                    path,
                    json={
                        "expected_version": 1,
                        "subject": "Learning about document engineering at Kaagaz",
                        "body": draft["body"] + "\n\nThank you for your time.",
                    },
                )
            )
            assert edited["version"] == 2 and not edited["approved"]
            checked(client.post(path + "/approve", json={"expected_version": 2, "reviewed": True}))
            body = {
                "expected_version": 2,
                "idempotency_key": secrets.token_urlsafe(16),
                "recipient": policy["recipient"],
            }
            sent = checked(client.post(path + "/test-send", json=body))
            assert sent["status"] == "captured" and not sent["confirmed_delivery"]
            replay = checked(client.post(path + "/test-send", json=body))
            assert replay["id"] == sent["id"] and replay["replayed"]
            assert (
                client.post(
                    path + "/test-send", json={**body, "idempotency_key": secrets.token_urlsafe(16)}
                ).status_code
                == 409
            )
            assert (
                client.post(
                    path + "/test-send",
                    json={
                        **body,
                        "idempotency_key": secrets.token_urlsafe(16),
                        "recipient": "founder@example.com",
                    },
                ).status_code
                == 403
            )
            checked(
                client.put(
                    f"/api/profiles/{profile_id}/outreach/{match['founder_id']}",
                    json={
                        "saved": True,
                        "notes": "Synthetic walkthrough: local capture only; no actual founder was contacted.",
                    },
                )
            )
            outreach = checked(client.get(f"/api/profiles/{profile_id}/outreach"))
            assert outreach["counts"] == {"captured": 1}
            events = checked(
                client.get(f"/api/profiles/{profile_id}/outreach/{match['founder_id']}/events")
            )
            assert any(e["kind"] == "send_captured" for e in events["items"])
            eml = client.get(sent["message_url"])
            eml.raise_for_status()
            message = Parser(policy=email_policy.default).parsestr(eml.text)
            assert (
                str(message["To"]) == "preview@proofr.invalid"
                and not message["Cc"]
                and not message["Bcc"]
            )
            assert message.get_content().strip() == edited["body"].strip()
            exported = client.get(f"/api/profiles/{profile_id}/outreach.csv")
            exported.raise_for_status()
            rows = list(csv.reader(io.StringIO(exported.text.lstrip("\ufeff"))))
            assert len(rows) == 2 and rows[1][2] == "captured"
            output = Path(__file__).resolve().parent.parent / "runtime"
            output.mkdir(exist_ok=True)
            (output / "phase-three-preview.eml").write_text(eml.text, encoding="utf-8")
            (output / "phase-three-outreach.csv").write_text(exported.text, encoding="utf-8")
            result = {
                "checked_at": datetime.now(timezone.utc).isoformat(),
                "result": "passed",
                "elapsed_seconds": round(time.perf_counter() - started, 2),
                "extraction_method": profile["method"],
                "draft_method": draft["method"],
                "founders_ranked": matches["total"],
                "approved_version": 2,
                "transport_status": sent["status"],
                "actual_recipient": sent["recipient"],
                "external_delivery": False,
                "duplicate_replayed_without_dispatch": True,
                "other_recipient_rejected": True,
                "csv_rows": len(rows) - 1,
                "timeline_events": events["total"],
                "smtp_live_test": "not performed; private configuration required",
            }
            (output / "phase-three-verification.json").write_text(
                json.dumps(result, indent=2) + "\n", encoding="utf-8"
            )
            print(json.dumps(result, indent=2))
        finally:
            client.delete(f"/api/profiles/{profile_id}").raise_for_status()


if __name__ == "__main__":
    main()
