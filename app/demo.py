"""An explicitly fictional applicant, ranked against the actual sourced catalog."""

import asyncio
import secrets

from fastapi import APIRouter, Depends, Request

from app.config import Settings
from app.db import ProfileRow
from app.drafting import Drafter
from app.matching import recommendations
from app.schemas import Fact, Preferences, ProfileView, Startup
from app.workflow import catalog, event


def sample_profile():
    facts = [
        ("name", "Alex Kumar"),
        ("education", "B.Tech at IIT Bombay"),
        ("project", "Built document tools with Python, SQL and React"),
        ("skill", "Python, SQL and React"),
        ("interest", "Document tools and SaaS products"),
    ]
    return ProfileView(
        id=secrets.token_urlsafe(16),
        revision=2,
        status="confirmed",
        method="manual",
        illustrative=True,
        facts=[
            Fact(category=category, value=value, evidence=value, origin="manual")
            for category, value in facts
        ],
        preferences=Preferences(
            target_roles=["Software engineer"],
            sectors=["saas"],
            locations=["Gurugram"],
            outreach_goal="Learn how I could contribute to useful software products",
        ),
        warnings=[
            "Alex Kumar is a fictional applicant for demonstration. Company and founder facts come from the sourced dataset."
        ],
    )


def demo_router(session_hash):
    router = APIRouter(tags=["Demo"])

    @router.get("/api/demo/preview")
    async def preview(request: Request):
        profile = sample_profile()
        with request.app.state.factory() as db:
            records = catalog(db)
        matches = recommendations(profile, records)
        chosen = [
            next(m for m in matches if m["startup_id"] == company)
            for company in ("kaagaz", "rivia-ai", "fieldproxy")
        ]
        startup = Startup.model_validate(next(s for s in records if s["id"] == "kaagaz"))
        draft = await Drafter(Settings(ai_enabled=False), asyncio.Lock()).generate(
            profile, startup, startup.founders[0]
        )
        return {
            "applicant": "Alex Kumar",
            "illustrative": True,
            "startup_count": len(records),
            "matches": chosen,
            "draft": draft,
            "note": "Illustrative applicant. Real sourced companies. No personal connection to the applicant is asserted outside this demonstration.",
        }

    @router.post("/api/demo/profile", response_model=ProfileView, status_code=201)
    def create_demo(request: Request, owner: str = Depends(session_hash)):
        profile = sample_profile()
        with request.app.state.factory.begin() as db:
            db.add(
                ProfileRow(
                    id=profile.id,
                    revision=profile.revision,
                    session_hash=owner,
                    source_text="",
                    payload=profile.model_dump(mode="json"),
                )
            )
            db.flush()
            event(
                db, profile.id, None, "illustrative_profile_created", {"revision": profile.revision}
            )
        return profile

    return router
