import json
import secrets
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.config import ROOT
from app.db import DispositionRow, DraftRow, DraftVersionRow, SendAttemptRow, SendSlotRow
from app.email_research import lookup_research
from app.matching import SCORING_VERSION, catalog_digest, recommendations
from app.schemas import (
    DispositionInput,
    DraftEdit,
    DraftInput,
    DraftPage,
    DraftView,
    RecommendationPage,
    RegenerateInput,
)
from app.transport import send_policy
from app.workflow import (
    catalog,
    current_approval,
    event,
    find_founder,
    invalidate_approvals,
    owned_draft,
    owned_profile,
)


def phase_two_router(session_hash, settings):
    router = APIRouter(tags=["Phase two"])

    def view_draft(db, row, profile):
        versions = list(
            db.scalars(
                select(DraftVersionRow)
                .where(DraftVersionRow.draft_id == row.id)
                .order_by(DraftVersionRow.version)
            )
        )
        current = versions[-1].payload
        stale_reasons = []
        if current["profile_revision"] != profile.revision:
            stale_reasons.append("profile_changed")
        if current["catalog_digest"] != catalog_digest(catalog(db)):
            stale_reasons.append("catalog_changed")
        policy = send_policy(settings)
        approval = current_approval(db, row, current, profile, policy)
        slot = db.get(SendSlotRow, (row.id, row.version))
        attempt = db.get(SendAttemptRow, slot.attempt_id) if slot else None
        return {
            "id": row.id,
            "profile_id": row.profile_id,
            "founder_id": row.founder_id,
            "version": row.version,
            **current,
            "stale": bool(stale_reasons),
            "stale_reasons": stale_reasons,
            "history": [{"version": v.version, **v.payload} for v in versions],
            "approved": approval is not None,
            "review_required": approval is None,
            "approval": {
                "id": approval.id,
                "version": approval.version,
                "created_at": approval.created_at.isoformat(),
                "mode": policy["mode"],
                "recipient": policy["recipient"],
            }
            if approval
            else None,
            "sending_enabled": approval is not None
            and policy["ready"]
            and (attempt is None or attempt.status == "failed"),
            "last_send_status": attempt.status if attempt else None,
            "last_send_attempt_id": attempt.id if attempt else None,
        }

    @router.get("/api/profiles/{profile_id}/recommendations", response_model=RecommendationPage)
    def ranked(
        profile_id: str,
        request: Request,
        owner: str = Depends(session_hash),
        sector: str | None = Query(None, max_length=100),
        location: str | None = Query(None, max_length=100),
        limit: int = Query(25, ge=1, le=100),
        dismissed_only: bool = False,
    ):
        with request.app.state.factory() as db:
            profile = owned_profile(db, profile_id, owner, confirmed=True)
            records = catalog(db)
            dismissed = set(
                db.scalars(
                    select(DispositionRow.founder_id).where(
                        DispositionRow.profile_id == profile_id, DispositionRow.dismissed.is_(True)
                    )
                )
            )
        matches = recommendations(
            profile, records, () if dismissed_only else dismissed, sector, location
        )
        if dismissed_only:
            matches = [
                {**match, "dismissed": True}
                for match in matches
                if match["founder_id"] in dismissed
            ]
        return {
            "profile_revision": profile.revision,
            "scoring_version": SCORING_VERSION,
            "catalog_digest": catalog_digest(records),
            "score_maximum": 100,
            "total": len(matches),
            "items": matches[:limit],
        }

    @router.put("/api/profiles/{profile_id}/founders/{founder_id}/disposition")
    def disposition(
        profile_id: str,
        founder_id: str,
        body: DispositionInput,
        request: Request,
        owner: str = Depends(session_hash),
    ):
        with request.app.state.factory.begin() as db:
            owned_profile(db, profile_id, owner)
            find_founder(catalog(db), founder_id)
            db.merge(
                DispositionRow(
                    profile_id=profile_id, founder_id=founder_id, dismissed=body.dismissed
                )
            )
        return {"founder_id": founder_id, "dismissed": body.dismissed}

    @router.get("/api/profiles/{profile_id}/dispositions")
    def dispositions(profile_id: str, request: Request, owner: str = Depends(session_hash)):
        with request.app.state.factory() as db:
            owned_profile(db, profile_id, owner)
            return {
                "items": [
                    {"founder_id": row.founder_id, "dismissed": row.dismissed}
                    for row in db.scalars(
                        select(DispositionRow).where(DispositionRow.profile_id == profile_id)
                    )
                ]
            }

    @router.get("/api/founders/{founder_id}/email-research")
    def research(founder_id: str, request: Request):
        with request.app.state.factory() as db:
            startup, founder = find_founder(catalog(db), founder_id)
        return lookup_research(founder.model_dump(mode="json"), startup.model_dump(mode="json"))

    @router.get("/api/email-research/summary")
    def research_summary():
        path = ROOT / "data/email_research.json"
        if not path.exists():
            raise HTTPException(
                503, "Research snapshot unavailable; run python -m app.email_research"
            )
        return {k: v for k, v in json.loads(path.read_text("utf-8")).items() if k != "records"}

    async def generated_payload(request, profile_id, founder_id, owner):
        with request.app.state.factory() as db:
            profile = owned_profile(db, profile_id, owner, confirmed=True)
            records = catalog(db)
            startup, founder = find_founder(records, founder_id)
            disposition = db.get(DispositionRow, (profile_id, founder_id))
            if disposition and disposition.dismissed:
                raise HTTPException(409, "Restore this dismissed founder before drafting")
        request.app.state.quota.take(owner)
        payload = await request.app.state.drafter.generate(profile, startup, founder)
        payload.update(
            {
                "created_at": datetime.now(timezone.utc).isoformat(),
                "catalog_digest": catalog_digest(records),
            }
        )
        return profile, payload

    def assert_fresh_generation(db, profile, payload, founder_id, owner):
        current = owned_profile(db, profile.id, owner, confirmed=True)
        if current.revision != profile.revision or payload["catalog_digest"] != catalog_digest(
            catalog(db)
        ):
            raise HTTPException(409, "Profile or catalog changed during generation; generate again")
        disposition = db.get(DispositionRow, (profile.id, founder_id))
        if disposition and disposition.dismissed:
            raise HTTPException(409, "Founder was dismissed during generation")
        return current

    @router.post("/api/profiles/{profile_id}/drafts", response_model=DraftView, status_code=201)
    async def generate(
        profile_id: str, body: DraftInput, request: Request, owner: str = Depends(session_hash)
    ):
        profile, payload = await generated_payload(request, profile_id, body.founder_id, owner)
        with request.app.state.factory.begin() as db:
            current = assert_fresh_generation(db, profile, payload, body.founder_id, owner)
            row = DraftRow(
                id=secrets.token_urlsafe(16),
                profile_id=profile_id,
                founder_id=body.founder_id,
                version=1,
            )
            db.add(row)
            db.flush()
            db.add(DraftVersionRow(draft_id=row.id, version=1, payload=payload))
            event(
                db,
                profile_id,
                body.founder_id,
                "draft_generated",
                {"draft_id": row.id, "version": 1},
            )
            db.flush()
            return view_draft(db, row, current)

    @router.get("/api/profiles/{profile_id}/drafts", response_model=DraftPage)
    def list_drafts(
        profile_id: str,
        request: Request,
        owner: str = Depends(session_hash),
        offset: int = Query(0, ge=0),
        limit: int = Query(25, ge=1, le=100),
    ):
        with request.app.state.factory() as db:
            profile = owned_profile(db, profile_id, owner)
            rows = list(
                db.scalars(
                    select(DraftRow).where(DraftRow.profile_id == profile_id).order_by(DraftRow.id)
                )
            )
            return {
                "total": len(rows),
                "items": [view_draft(db, r, profile) for r in rows[offset : offset + limit]],
            }

    @router.get("/api/drafts/{draft_id}", response_model=DraftView)
    def read_draft(draft_id: str, request: Request, owner: str = Depends(session_hash)):
        with request.app.state.factory() as db:
            row, profile = owned_draft(db, draft_id, owner)
            return view_draft(db, row, profile)

    def new_version(db, row, expected, payload):
        if row.version != expected:
            raise HTTPException(409, "Draft changed; reload the latest version")
        version = expected + 1
        result = db.execute(
            update(DraftRow)
            .where(DraftRow.id == row.id, DraftRow.version == expected)
            .values(version=version)
        )
        if result.rowcount != 1:
            raise HTTPException(409, "Draft changed; reload the latest version")
        db.add(DraftVersionRow(draft_id=row.id, version=version, payload=payload))
        invalidate_approvals(db, [row.id])
        try:
            db.flush()
        except IntegrityError as exc:
            raise HTTPException(409, "Draft changed; reload the latest version") from exc

    @router.put("/api/drafts/{draft_id}", response_model=DraftView)
    def edit(draft_id: str, body: DraftEdit, request: Request, owner: str = Depends(session_hash)):
        with request.app.state.factory.begin() as db:
            row, profile = owned_draft(db, draft_id, owner)
            current = view_draft(db, row, profile)
            if current["stale"]:
                raise HTTPException(
                    409, "Profile or catalog changed; regenerate this draft before editing"
                )
            payload = {
                k: current[k]
                for k in current
                if k
                not in {
                    "id",
                    "profile_id",
                    "founder_id",
                    "version",
                    "stale",
                    "stale_reasons",
                    "history",
                    "sending_enabled",
                    "approval",
                    "last_send_status",
                    "last_send_attempt_id",
                }
            }
            payload.update(
                {
                    "subject": body.subject,
                    "body": body.body,
                    "method": "manual_edit",
                    "review_required": True,
                    "approved": False,
                    "created_at": datetime.now(timezone.utc).isoformat(),
                    "generation_details": "User-edited text. Original evidence is context, not validation of new claims.",
                }
            )
            payload["warnings"] = [
                "User-edited content may contain unsupported claims; review before sending."
            ]
            new_version(db, row, body.expected_version, payload)
            event(
                db,
                row.profile_id,
                row.founder_id,
                "draft_edited",
                {"draft_id": row.id, "version": row.version},
            )
            return view_draft(db, row, profile)

    @router.post("/api/drafts/{draft_id}/regenerate", response_model=DraftView)
    async def regenerate(
        draft_id: str, body: RegenerateInput, request: Request, owner: str = Depends(session_hash)
    ):
        with request.app.state.factory() as db:
            row, _ = owned_draft(db, draft_id, owner)
            if row.version != body.expected_version:
                raise HTTPException(409, "Draft changed; reload the latest version")
            profile_id, founder_id = row.profile_id, row.founder_id
        profile, payload = await generated_payload(request, profile_id, founder_id, owner)
        with request.app.state.factory.begin() as db:
            row, _ = owned_draft(db, draft_id, owner)
            current = assert_fresh_generation(db, profile, payload, founder_id, owner)
            new_version(db, row, body.expected_version, payload)
            event(
                db,
                row.profile_id,
                row.founder_id,
                "draft_regenerated",
                {"draft_id": row.id, "version": row.version},
            )
            return view_draft(db, row, current)

    return router
