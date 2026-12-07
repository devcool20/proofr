import asyncio
import json

from fastapi.testclient import TestClient

from app.config import ROOT, Settings
from app.drafting import Drafter
from app.extraction import deduplicate, fallback_facts, grounded
from app.main import create_app
from app.schemas import Fact, ProfileView, Startup

RESUME = """Alex Kumar
Education
B.Tech in Computer Science at Example University
Experience
Backend Engineer, Example Labs
May 2026 - July 2026
• Contributed to 10 pull requests in a PostgreSQL search engine, working across
MPP execution.
• Improved database reliability and regression coverage through parallel worker statistics and
testing.
Projects
MicroManus
• Built a document search tool with Python, SQL and React for a student community.
Skills
Python, SQL, React, Cloudflare
"""


def test_wrapped_resume_statements_stay_together_and_keep_source_grounding():
    facts = fallback_facts(RESUME)
    assert all(grounded(fact, RESUME) for fact in facts)
    assert not any(
        fact.value in ("MPP execution.", "testing.", "MicroManus", "May 2026 - July 2026")
        for fact in facts
    )
    assert any("across MPP execution." in fact.value for fact in facts)
    assert any("statistics and testing." in fact.value for fact in facts)
    assert any(
        fact.project_name == "MicroManus" and "Built a document search tool" in fact.value
        for fact in facts
    )
    assert any(fact.value == "Cloudflare" for fact in facts)
    assert not any(fact.value == "Python, SQL, React, Cloudflare" for fact in facts)


def test_long_resume_statements_are_bounded_without_dropping_the_end():
    source = "Alex Kumar\nProjects\nBuilt " + "useful software " * 80 + "with PostgreSQL."
    facts = fallback_facts(source)
    assert all(len(fact.value) <= 500 and grounded(fact, source) for fact in facts)
    assert any("with PostgreSQL." in fact.value for fact in facts if fact.category == "project")


def test_model_fragments_do_not_duplicate_complete_source_statements():
    facts = [
        Fact(category="project", value=value, evidence=value)
        for value in [
            "MicroManus",
            "MicroManus Built a document search tool with Python",
            "Built a document search tool with Python",
        ]
    ]
    result = deduplicate(facts)
    assert len(result) == 1 and result[0].value.startswith("MicroManus Built")


def profile(facts):
    return ProfileView(
        id="quality",
        revision=2,
        status="confirmed",
        method="manual",
        facts=[Fact(category="name", value="Alex Kumar", evidence="Alex Kumar"), *facts],
        preferences={"target_roles": ["Backend engineer"]},
        warnings=[],
    )


def startup():
    return Startup.model_validate(
        next(
            record
            for record in json.loads((ROOT / "data/startups.json").read_text())
            if record["id"] == "algouniversity"
        )
    )


def generate(p):
    company = startup()
    return asyncio.run(
        Drafter(Settings(ai_enabled=False), asyncio.Lock()).generate(
            p, company, company.founders[0]
        )
    )


def test_draft_prefers_an_accomplishment_over_a_bare_title_or_date():
    p = profile(
        [
            Fact(category="project", value=value, evidence=value)
            for value in [
                "MicroManus",
                "May 2026 - July 2026",
                "Built a document search tool with Python, SQL and React for a student community",
            ]
        ]
    )
    draft = generate(p)
    assert "I built a document search tool with Python, SQL and React" in draft["body"]
    assert "A little about my background" not in draft["body"]
    assert "your work:" not in draft["body"]
    assert "May 2026" not in draft["body"] and "“MicroManus”" not in draft["body"]
    assert "Backend engineer at AlgoUniversity" == draft["subject"]
    assert "Live technical" not in draft["body"] and "live technical" in draft["body"]
    assert any(item.get("profile_reference") == "facts.3" for item in draft["evidence"])
    assert "hiring" not in draft["body"] and "attached" not in draft["body"]


def test_sparse_project_gets_a_specific_warning_instead_of_a_bare_title_sentence():
    draft = generate(profile([Fact(category="project", value="MicroManus", evidence="MicroManus")]))
    assert "MicroManus" not in draft["body"]
    assert any(warning.startswith("Add background detail:") for warning in draft["warnings"])


def test_skill_fallback_is_readable_and_cites_each_claim():
    draft = generate(
        profile(
            [
                Fact(category="skill", value=value, evidence=value)
                for value in ["Python", "SQL", "React"]
            ]
        )
    )
    assert "I work with Python, SQL and React." in draft["body"]
    references = {item.get("profile_reference") for item in draft["evidence"]}
    assert {"facts.1", "facts.2", "facts.3"} <= references


def test_legacy_wrapped_fragment_is_not_rendered_as_a_complete_accomplishment():
    draft = generate(
        profile(
            [
                Fact(
                    category="project",
                    value="Built a search tool working across",
                    evidence="Built a search tool working across",
                ),
                Fact(category="skill", value="Python", evidence="Python"),
            ]
        )
    )
    assert "working across." not in draft["body"]
    assert "I work with Python." in draft["body"]
    assert any(warning.startswith("Add background detail:") for warning in draft["warnings"])


def test_draft_does_not_turn_using_another_teams_tool_into_building_it():
    value = "Used a document search tool built by another team with Python and SQL"
    draft = generate(profile([Fact(category="project", value=value, evidence=value)]))
    assert "I used a document search tool built by another team" in draft["body"]
    assert "I built" not in draft["body"]


def test_unknown_skill_names_are_not_lost_to_substring_matches():
    facts = fallback_facts("Alex Kumar\nSkills\nGit, GitHub Actions, JavaScript, Cloudflare")
    assert {"Git", "GitHub Actions", "JavaScript", "Cloudflare"} <= {
        fact.value for fact in facts if fact.category == "skill"
    }
    assert not any(fact.value == "Java" for fact in facts)


def test_cleaned_extraction_can_be_confirmed_and_used_for_an_actual_draft(tmp_path):
    with TestClient(
        create_app(Settings(database_url=f"sqlite:///{tmp_path / 'quality.db'}", ai_enabled=False))
    ) as client:
        client.headers["X-Session-Token"] = client.post("/api/sessions").json()["token"]
        p = client.post("/api/profiles/extract", json={"text": RESUME}).json()
        confirmed = client.put(
            f"/api/profiles/{p['id']}/confirm",
            json={
                "expected_revision": 1,
                "facts": p["facts"],
                "preferences": {"target_roles": ["Backend engineer"]},
            },
        )
        assert confirmed.status_code == 200, confirmed.text
        response = client.post(
            f"/api/profiles/{p['id']}/drafts", json={"founder_id": "algouniversity-swapnil-daga"}
        )
        assert response.status_code == 201, response.text
        assert "I built a document search tool" in response.json()["body"]
