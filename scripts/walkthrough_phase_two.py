"""Live phase-two walkthrough with a synthetic profile. Sends no emails."""

import argparse
import json
import time

import httpx


def checked(response):
    response.raise_for_status()
    return response.json()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://127.0.0.1:8000")
    parser.add_argument("--require-ai", action="store_true")
    args = parser.parse_args()
    with httpx.Client(base_url=args.base_url, timeout=90, trust_env=False) as client:
        client.headers["X-Session-Token"] = checked(client.post("/api/sessions"))["token"]
        facts = [
            {"category": category, "value": value, "evidence": value, "origin": "manual"}
            for category, value in [
                ("name", "Alex Kumar"),
                ("education", "IIT Bombay"),
                ("project", "Built document tools with Python, SQL and React"),
            ]
        ]
        preferences = {
            "sectors": ["saas"],
            "target_roles": ["Software engineer"],
            "locations": ["Gurgaon"],
            "outreach_goal": "Learn how I could contribute to document products",
        }
        profile = checked(
            client.post("/api/profiles/manual", json={"facts": facts, "preferences": preferences})
        )
        profile_id = profile["id"]
        try:
            checked(
                client.put(
                    f"/api/profiles/{profile_id}/confirm",
                    json={"expected_revision": 1, "facts": facts, "preferences": preferences},
                )
            )
            ranked = checked(client.get(f"/api/profiles/{profile_id}/recommendations"))
            match = next(m for m in ranked["items"] if m["startup_id"] == "kaagaz")
            # 30 sector + 30 product capabilities + 15 shared school + 15 location.
            assert match["score"] == 90 and match["components"]["shared_background"] == 15
            started = time.perf_counter()
            draft = checked(
                client.post(
                    f"/api/profiles/{profile_id}/drafts", json={"founder_id": match["founder_id"]}
                )
            )
            elapsed = round(time.perf_counter() - started, 2)
            if args.require_ai:
                assert draft["method"] == "ollama_assisted", draft["warnings"]
            assert "IIT Bombay" in draft["body"] and draft["evidence"]
            path = f"/api/drafts/{draft['id']}"
            edited = checked(
                client.put(
                    path,
                    json={
                        "expected_version": 1,
                        "subject": "Learning about Kaagaz engineering",
                        "body": draft["body"] + "\n\nThank you for your time.",
                    },
                )
            )
            assert edited["version"] == 2 and edited["method"] == "manual_edit"
            checked(
                client.put(
                    f"/api/profiles/{profile_id}/confirm",
                    json={"expected_revision": 2, "facts": facts, "preferences": preferences},
                )
            )
            assert checked(client.get(path))["stale"]
            regenerated = checked(client.post(path + "/regenerate", json={"expected_version": 2}))
            assert (
                not regenerated["stale"]
                and regenerated["version"] == 3
                and len(regenerated["history"]) == 3
            )
            research = checked(client.get(f"/api/founders/{match['founder_id']}/email-research"))
            summary = checked(client.get("/api/email-research/summary"))
            print(
                json.dumps(
                    {
                        "result": "passed",
                        "founders_ranked": ranked["total"],
                        "sample_match": match["company"],
                        "score": match["score"],
                        "components": match["components"],
                        "draft_method": draft["method"],
                        "generation_seconds": elapsed,
                        "versions_preserved": len(regenerated["history"]),
                        "research_sample_size": summary["sample_size"],
                        "published_founder_addresses": summary["published_founder_count"],
                        "sample_email_kinds": [c["kind"] for c in research["candidates"]],
                        "sending_enabled": regenerated["sending_enabled"],
                    },
                    indent=2,
                )
            )
        finally:
            client.delete(f"/api/profiles/{profile_id}").raise_for_status()


if __name__ == "__main__":
    main()
