"""Shared ownership, freshness and approval rules for drafting and dispatch."""

import hashlib
import json
from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import select, update

from app.db import ApprovalRow, DraftRow, DraftVersionRow, OutreachEventRow, ProfileRow, StartupRow
from app.matching import catalog_digest
from app.schemas import ProfileView, Startup


def catalog(db):
    return [row.payload for row in db.scalars(select(StartupRow).order_by(StartupRow.id))]


def owned_profile(db, profile_id, owner, confirmed=False):
    row = db.get(ProfileRow, profile_id)
    if not row or row.session_hash != owner:
        raise HTTPException(404, "Profile not found")
    profile = ProfileView.model_validate(row.payload)
    if confirmed and profile.status != "confirmed":
        raise HTTPException(409, "Confirm your profile before matching or drafting")
    return profile


def find_founder(records, founder_id):
    for record in records:
        startup = Startup.model_validate(record)
        for founder in startup.founders:
            if founder.id == founder_id:
                return startup, founder
    raise HTTPException(404, "Founder not found")


def owned_draft(db, draft_id, owner):
    row = db.get(DraftRow, draft_id)
    if not row:
        raise HTTPException(404, "Draft not found")
    return row, owned_profile(db, row.profile_id, owner, confirmed=True)


def latest_payload(db, row):
    return db.scalar(
        select(DraftVersionRow).where(
            DraftVersionRow.draft_id == row.id, DraftVersionRow.version == row.version
        )
    ).payload


def stale_reasons(db, payload, profile):
    reasons = []
    if payload["profile_revision"] != profile.revision:
        reasons.append("profile_changed")
    if payload["catalog_digest"] != catalog_digest(catalog(db)):
        reasons.append("catalog_changed")
    return reasons


def approval_digest(payload, policy):
    content = {k: payload[k] for k in ("subject", "body", "profile_revision", "catalog_digest")}
    content.update({k: policy[k] for k in ("mode", "recipient", "sender")})
    return hashlib.sha256(json.dumps(content, sort_keys=True).encode()).hexdigest()


def current_approval(db, row, payload, profile, policy):
    if stale_reasons(db, payload, profile) or not policy["ready"]:
        return None
    return db.scalar(
        select(ApprovalRow)
        .where(
            ApprovalRow.draft_id == row.id,
            ApprovalRow.version == row.version,
            ApprovalRow.digest == approval_digest(payload, policy),
            ApprovalRow.revoked_at.is_(None),
        )
        .order_by(ApprovalRow.created_at.desc())
    )


def invalidate_approvals(db, draft_ids):
    db.execute(
        update(ApprovalRow)
        .where(ApprovalRow.draft_id.in_(draft_ids), ApprovalRow.revoked_at.is_(None))
        .values(revoked_at=datetime.now(timezone.utc))
    )


def event(db, profile_id, founder_id, kind, payload):
    db.add(
        OutreachEventRow(
            profile_id=profile_id,
            founder_id=founder_id,
            kind=kind,
            payload=payload,
            created_at=datetime.now(timezone.utc),
        )
    )
