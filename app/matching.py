"""Transparent, deterministic relevance. Scores are not hiring probabilities."""

import hashlib
import json
import re

from app.schemas import ProfileView, Startup

SCORING_VERSION = "1.0"
ALIASES = {
    "bangalore": "bengaluru",
    "gurgaon": "gurugram",
    "new delhi": "delhi",
    "financial technology": "fintech",
    "finance": "fintech",
    "education technology": "edtech",
    "education": "edtech",
    "healthtech": "healthcare",
    "health tech": "healthcare",
    "artificial intelligence": "ai",
    "software as a service": "saas",
    "hr tech": "hr-tech",
    "human resources": "hr-tech",
    "ecommerce": "marketplace",
    "e-commerce": "marketplace",
    "bcg": "boston consulting group",
    "bain & co": "bain & company",
    "bain and company": "bain & company",
}
ORG_ALIASES = {
    "IIT Bombay": ["IIT Bombay", "Indian Institute of Technology Bombay"],
    "IIT Delhi": ["IIT Delhi", "Indian Institute of Technology Delhi"],
    "IIT Roorkee": ["IIT Roorkee", "Indian Institute of Technology Roorkee"],
    "IIT Indore": ["IIT Indore", "Indian Institute of Technology Indore"],
    "IIM Calcutta": ["IIM Calcutta", "Indian Institute of Management Calcutta"],
    "Boston Consulting Group": ["Boston Consulting Group", "BCG"],
    "Bain & Company": ["Bain & Company", "Bain & Co", "Bain and Company"],
}
# These are editorial product/capability mappings, never claims about a company's stack.
CAPABILITIES = {
    "api": (
        [
            "python",
            "fastapi",
            "django",
            "flask",
            "node.js",
            "express",
            "java",
            "go",
            "rust",
            "api",
            "backend",
        ],
        {
            "saas",
            "fintech",
            "insurance",
            "marketplace",
            "logistics",
            "hr-tech",
            "healthcare",
            "edtech",
            "proptech",
            "ai",
        },
    ),
    "data": (
        ["sql", "postgresql", "sqlite", "analytics", "data", "pandas"],
        {
            "saas",
            "fintech",
            "insurance",
            "logistics",
            "hr-tech",
            "healthcare",
            "edtech",
            "proptech",
            "climate",
            "ai",
            "marketplace",
        },
    ),
    "interface": (
        [
            "react",
            "vue",
            "javascript",
            "typescript",
            "html",
            "css",
            "figma",
            "frontend",
            "mobile",
            "flutter",
        ],
        {
            "saas",
            "fintech",
            "marketplace",
            "hr-tech",
            "healthcare",
            "edtech",
            "proptech",
            "logistics",
            "insurance",
        },
    ),
    "ai": (
        ["pytorch", "tensorflow", "machine learning", "llm", "ai"],
        {"ai", "climate", "healthcare", "edtech"},
    ),
}


def canonical(value: str) -> str:
    normalized = " ".join(value.casefold().strip().split())
    return ALIASES.get(normalized, normalized)


def contains(text: str, phrase: str) -> bool:
    return bool(re.search(r"(?<!\w)" + re.escape(phrase) + r"(?!\w)", text, re.I))


def catalog_digest(startups):
    return hashlib.sha256(json.dumps(startups, sort_keys=True).encode()).hexdigest()


def score_founder(profile: ProfileView, startup: Startup, founder):
    components = {"sector": 0, "skills_product": 0, "shared_background": 0, "location": 0}
    reasons = []
    shared = []
    if canonical(startup.sector) in {canonical(s) for s in profile.preferences.sectors}:
        components["sector"] = 30
        reasons.append(
            {
                "kind": "professional_relevance",
                "text": f"Your preferred sector includes {startup.sector}.",
                "profile_reference": "preferences.sectors",
                "source_evidence": startup.evidence[0].model_dump(mode="json"),
            }
        )
    for capability, (phrases, sectors) in CAPABILITIES.items():
        if startup.sector not in sectors or components["skills_product"] >= 30:
            continue
        for index, fact in enumerate(profile.facts):
            if fact.category in ("skill", "project") and any(
                contains(fact.value, p) for p in phrases
            ):
                components["skills_product"] += 10
                reasons.append(
                    {
                        "kind": "professional_relevance",
                        "text": f"Your {capability} experience may be relevant to this {startup.sector} product (editorial mapping; company stack unknown).",
                        "profile_reference": f"facts.{index}",
                        "user_fact": fact.model_dump(),
                        "source_evidence": startup.evidence[0].model_dump(mode="json"),
                    }
                )
                break
    for category, values, points in [
        ("education", founder.education, 15),
        ("employment", founder.past_companies, 10),
    ]:
        for value in values:
            aliases = next(
                (
                    aliases
                    for key, aliases in ORG_ALIASES.items()
                    if canonical(key) == canonical(value)
                ),
                [value],
            )
            pair = next(
                (
                    (i, f)
                    for i, f in enumerate(profile.facts)
                    if f.category == category
                    and not re.search(r"\b(not|never|no)\b", f.value, re.I)
                    and any(contains(f.value, a) for a in aliases)
                ),
                None,
            )
            if pair:
                index, fact = pair
                components["shared_background"] += points
                reason = {
                    "kind": "shared_background",
                    "text": f"Shared {'education' if category == 'education' else 'past employer'}: {value}.",
                    "shared_value": value,
                    "category": category,
                    "profile_reference": f"facts.{index}",
                    "user_fact": fact.model_dump(),
                    "source_evidence": founder.evidence[0].model_dump(mode="json"),
                }
                reasons.append(reason)
                shared.append(reason)
                break
    if canonical(startup.location) in {canonical(p) for p in profile.preferences.locations}:
        components["location"] = 15
        reasons.append(
            {
                "kind": "professional_relevance",
                "text": f"Company directory location matches your preference: {startup.location}. This is not the founder's home location.",
                "profile_reference": "preferences.locations",
                "source_evidence": startup.evidence[-1].model_dump(mode="json"),
            }
        )
    return {
        "founder_id": founder.id,
        "name": founder.name,
        "role": founder.role,
        "startup_id": startup.id,
        "company": startup.name,
        "sector": startup.sector,
        "location": startup.location,
        "score": sum(components.values()),
        "components": components,
        "reasons": reasons,
        "shared_connections": shared,
        "warnings": []
        if reasons
        else [
            "No evidenced match signals. Shown as an unranked research option; no personal connection is implied."
        ],
    }


def recommendations(profile, records, dismissed=(), sector=None, location=None):
    matches = []
    for record in records:
        startup = Startup.model_validate(record)
        if sector and canonical(startup.sector) != canonical(sector):
            continue
        if location and canonical(startup.location) != canonical(location):
            continue
        for founder in startup.founders:
            if founder.id not in dismissed:
                matches.append(score_founder(profile, startup, founder))
    return sorted(matches, key=lambda m: (-m["score"], m["company"].casefold(), m["founder_id"]))
