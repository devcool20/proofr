"""Exercise the live phase-one API using a synthetic CV, never personal data."""

import argparse
import io
import json
import time

import httpx
from docx import Document


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    args = parser.parse_args()
    with httpx.Client(base_url=args.base_url, timeout=90, trust_env=False) as client:
        health = client.get("/api/health")
        health.raise_for_status()
        session = client.post("/api/sessions")
        session.raise_for_status()
        client.headers["X-Session-Token"] = session.json()["token"]
        doc = Document()
        for line in [
            "Alex Kumar",
            "Education",
            "B.Tech at Example University",
            "Experience",
            "Backend intern at Example Labs",
            "Projects",
            "Built a billing API with Python and FastAPI",
            "Skills",
            "Python, SQL, Docker",
            "Interests",
            "Fintech and cycling",
        ]:
            doc.add_paragraph(line)
        stream = io.BytesIO()
        doc.save(stream)
        started = time.perf_counter()
        upload = client.post(
            "/api/profiles/upload", files={"file": ("synthetic-cv.docx", stream.getvalue())}
        )
        upload.raise_for_status()
        elapsed = round(time.perf_counter() - started, 2)
        profile = upload.json()
        assert profile["status"] == "pending_confirmation"
        assert any(f["value"] == "Python" for f in profile["facts"])
        # Simulate the user's explicit review and addition of a self-reported interest.
        facts = profile["facts"] + [
            {
                "category": "interest",
                "value": "Open-source tools",
                "evidence": "I enjoy building open-source tools",
                "origin": "manual",
            }
        ]
        confirmed = client.put(
            f"/api/profiles/{profile['id']}/confirm",
            json={
                "expected_revision": profile["revision"],
                "facts": facts,
                "preferences": {
                    "target_roles": ["Backend engineer"],
                    "sectors": ["fintech"],
                    "locations": ["Bengaluru"],
                    "outreach_goal": "Learn about engineering work at Indian startups",
                },
            },
        )
        confirmed.raise_for_status()
        assert confirmed.json()["status"] == "confirmed"
        persisted = client.get(f"/api/profiles/{profile['id']}")
        persisted.raise_for_status()
        assert persisted.json() == confirmed.json()
        catalog = client.get("/api/startups").json()
        assert catalog["total"] == 25
        first = catalog["items"][0]
        founder = client.get(f"/api/founders/{first['founders'][0]['id']}")
        founder.raise_for_status()
        assert founder.json()["evidence"]
        result = {
            "health": health.json(),
            "extraction_seconds": elapsed,
            "method": profile["method"],
            "confirmed_facts": len(facts),
            "profile_revision": confirmed.json()["revision"],
            "startup_count": catalog["total"],
            "founder_sample": founder.json()["name"],
            "result": "passed",
        }
        # Leave no synthetic profiles behind; the actual persistence was checked above.
        deletion = client.delete(f"/api/profiles/{profile['id']}")
        deletion.raise_for_status()
        print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
