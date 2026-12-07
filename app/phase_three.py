import csv
import hashlib
import io
import json
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from fastapi.responses import Response
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError

from app.db import (
    ApprovalRow,
    DispositionRow,
    DraftRow,
    OutreachEventRow,
    OutreachRow,
    SendAttemptRow,
    SendSlotRow,
)
from app.schemas import ApprovalInput, OutreachInput, RegenerateInput, SendAttemptView, SendInput
from app.transport import message_for, send_policy
from app.workflow import (
    approval_digest,
    catalog,
    current_approval,
    event,
    find_founder,
    invalidate_approvals,
    latest_payload,
    owned_draft,
    owned_profile,
    stale_reasons,
)


def attempt_view(row, replayed=False):
    payload = row.payload
    return {
        "id": row.id,
        "profile_id": row.profile_id,
        "draft_id": row.draft_id,
        "founder_id": payload["founder_id"],
        "version": row.version,
        "status": row.status,
        **{
            k: payload[k]
            for k in ("mode", "recipient", "sender", "subject", "message_id", "detail")
        },
        "created_at": row.created_at.replace(tzinfo=timezone.utc),
        "updated_at": row.updated_at.replace(tzinfo=timezone.utc),
        "confirmed_delivery": False,
        "message_url": f"/api/send-attempts/{row.id}/message.eml",
        "replayed": replayed,
    }


def recover_interrupted(factory):
    # One worker is supported. Never automatically retry work left in flight by a prior process.
    with factory.begin() as db:
        for row in db.scalars(select(SendAttemptRow).where(SendAttemptRow.status == "sending")):
            row.status = "unknown"
            row.updated_at = datetime.now(timezone.utc)
            row.payload = {
                **row.payload,
                "detail": "Process stopped during dispatch. Outcome unknown; no automatic retry.",
            }
            event(
                db,
                row.profile_id,
                row.payload["founder_id"],
                "send_unknown",
                {"attempt_id": row.id, "reason": "process_interrupted"},
            )


def csv_cell(value):
    text = "" if value is None else str(value)
    if text.lstrip().startswith(("=", "+", "-", "@")) or text.startswith(("\t", "\r", "\n")):
        return "'" + text
    return text


def phase_three_router(session_hash, settings):
    router = APIRouter(tags=["Phase three"])

    @router.get("/api/send-policy")
    def policy(owner: str = Depends(session_hash)):
        return send_policy(settings)

    @router.post("/api/drafts/{draft_id}/approve")
    def approve(
        draft_id: str, body: ApprovalInput, request: Request, owner: str = Depends(session_hash)
    ):
        policy = send_policy(settings)
        with request.app.state.factory.begin() as db:
            row, profile = owned_draft(db, draft_id, owner)
            payload = latest_payload(db, row)
            if row.version != body.expected_version or stale_reasons(db, payload, profile):
                raise HTTPException(
                    409, "Draft or source data changed; reload or regenerate before approval"
                )
            if not policy["ready"]:
                raise HTTPException(409, policy["problems"])
            for field in ("recipient", "mode", "sender"):
                expected = getattr(body, "expected_" + field)
                if expected is not None and expected != policy[field]:
                    raise HTTPException(
                        409,
                        "The test destination or method changed. Review the updated destination before approving.",
                    )
            if "[Your name]" in payload["body"]:
                raise HTTPException(422, "Replace the sender-name placeholder before approval")
            existing = current_approval(db, row, payload, profile, policy)
            if existing:
                return {
                    "id": existing.id,
                    "version": existing.version,
                    "approved": True,
                    "mode": policy["mode"],
                    "recipient": policy["recipient"],
                }
            invalidate_approvals(db, [row.id])
            approval = ApprovalRow(
                id=secrets.token_urlsafe(16),
                draft_id=row.id,
                version=row.version,
                digest=approval_digest(payload, policy),
                created_at=datetime.now(timezone.utc),
            )
            db.add(approval)
            event(
                db,
                row.profile_id,
                row.founder_id,
                "draft_approved",
                {
                    "draft_id": row.id,
                    "version": row.version,
                    "approval_id": approval.id,
                    "mode": policy["mode"],
                    "recipient": policy["recipient"],
                },
            )
            return {
                "id": approval.id,
                "version": approval.version,
                "approved": True,
                "mode": policy["mode"],
                "recipient": policy["recipient"],
            }

    @router.post("/api/drafts/{draft_id}/revoke")
    def revoke(
        draft_id: str, body: RegenerateInput, request: Request, owner: str = Depends(session_hash)
    ):
        with request.app.state.factory.begin() as db:
            row, _ = owned_draft(db, draft_id, owner)
            if row.version != body.expected_version:
                raise HTTPException(409, "Draft changed; reload before revoking approval")
            invalidate_approvals(db, [row.id])
            event(
                db,
                row.profile_id,
                row.founder_id,
                "approval_revoked",
                {"draft_id": row.id, "version": row.version},
            )
        return {"approved": False}

    @router.post("/api/drafts/{draft_id}/test-send", response_model=SendAttemptView)
    def test_send(
        draft_id: str, body: SendInput, request: Request, owner: str = Depends(session_hash)
    ):
        factory = request.app.state.factory
        fingerprint = hashlib.sha256(
            json.dumps(
                {"draft_id": draft_id, **body.model_dump(exclude={"idempotency_key"})},
                sort_keys=True,
            ).encode()
        ).hexdigest()
        try:
            with factory.begin() as db:
                row, profile = owned_draft(db, draft_id, owner)
                existing = db.scalar(
                    select(SendAttemptRow).where(
                        SendAttemptRow.profile_id == profile.id,
                        SendAttemptRow.idempotency_key == body.idempotency_key,
                    )
                )
                if existing:
                    if existing.payload["request_fingerprint"] != fingerprint:
                        raise HTTPException(
                            409, "Idempotency key already belongs to a different request"
                        )
                    return attempt_view(existing, replayed=True)
                policy = send_policy(settings)
                if body.recipient != policy["recipient"]:
                    raise HTTPException(
                        403,
                        "Only the exact server-configured test recipient is allowed; CC/BCC are unsupported",
                    )
                if not policy["ready"]:
                    raise HTTPException(409, policy["problems"])
                payload = latest_payload(db, row)
                approval = current_approval(db, row, payload, profile, policy)
                if row.version != body.expected_version or not approval:
                    raise HTTPException(
                        409,
                        "The current, fresh draft version must be reviewed and approved for this destination",
                    )
                slot = db.get(SendSlotRow, (row.id, row.version))
                if slot:
                    previous = db.get(SendAttemptRow, slot.attempt_id)
                    if previous.status != "failed":
                        raise HTTPException(
                            409,
                            "This draft version is already captured, accepted, in flight or uncertain. It cannot be resent.",
                        )
                    if body.retry_of != previous.id:
                        raise HTTPException(
                            409,
                            "A retry requires retry_of to name the most recent definitively failed attempt",
                        )
                elif body.retry_of:
                    raise HTTPException(409, "There is no failed attempt to retry")
                count = db.scalar(
                    select(func.count())
                    .select_from(SendAttemptRow)
                    .where(
                        SendAttemptRow.profile_id == profile.id,
                        SendAttemptRow.created_at
                        >= datetime.now(timezone.utc) - timedelta(hours=1),
                    )
                )
                if count >= settings.sends_per_hour:
                    raise HTTPException(429, "Hourly test-send limit reached")
                now = datetime.now(timezone.utc)
                attempt_id = secrets.token_urlsafe(16)
                message = message_for(payload, policy, attempt_id, now)
                attempt_payload = {
                    "founder_id": row.founder_id,
                    "founder_name": payload["founder_snapshot"]["name"],
                    "company": payload["startup_snapshot"]["name"],
                    "mode": policy["mode"],
                    "recipient": policy["recipient"],
                    "sender": policy["sender"],
                    "subject": payload["subject"],
                    "message_id": str(message["Message-ID"]),
                    "mime": message.as_string(),
                    "profile_revision": profile.revision,
                    "approval_id": approval.id,
                    "request_fingerprint": fingerprint,
                    "retry_of": body.retry_of,
                    "detail": "Dispatch reserved; outcome pending",
                }
                attempt = SendAttemptRow(
                    id=attempt_id,
                    profile_id=profile.id,
                    draft_id=row.id,
                    version=row.version,
                    idempotency_key=body.idempotency_key,
                    status="sending",
                    payload=attempt_payload,
                    created_at=now,
                    updated_at=now,
                )
                db.add(attempt)
                db.flush()
                if slot:
                    # Conditional claim stops two different retry requests winning the same failed slot.
                    claimed = db.execute(
                        update(SendSlotRow)
                        .where(
                            SendSlotRow.draft_id == row.id,
                            SendSlotRow.version == row.version,
                            SendSlotRow.attempt_id == body.retry_of,
                        )
                        .values(attempt_id=attempt_id)
                    )
                    if claimed.rowcount != 1:
                        raise HTTPException(
                            409, "Another retry already reserved this draft version"
                        )
                else:
                    db.add(SendSlotRow(draft_id=row.id, version=row.version, attempt_id=attempt_id))
                event(
                    db,
                    profile.id,
                    row.founder_id,
                    "send_reserved",
                    {
                        "attempt_id": attempt_id,
                        "draft_id": row.id,
                        "version": row.version,
                        "mode": policy["mode"],
                        "recipient": policy["recipient"],
                    },
                )
                db.flush()
        except IntegrityError as exc:
            raise HTTPException(
                409,
                "Concurrent send reservation detected; repeat the same idempotency key to retrieve its result",
            ) from exc
        # The durable reservation is committed before any external operation.
        try:
            result = request.app.state.transport(message)
            if result.status not in {"captured", "smtp_accepted", "failed", "unknown"}:
                raise ValueError("Invalid transport result")
        except Exception:
            from app.transport import DeliveryResult

            result = DeliveryResult(
                "unknown", "Transport ended unexpectedly. Outcome unknown; automatic retry blocked."
            )
        with factory.begin() as db:
            attempt = db.get(SendAttemptRow, attempt_id)
            attempt.status = result.status
            attempt.updated_at = datetime.now(timezone.utc)
            attempt.payload = {**attempt.payload, "detail": result.detail}
            event(
                db,
                attempt.profile_id,
                attempt.payload["founder_id"],
                f"send_{result.status}",
                {
                    "attempt_id": attempt.id,
                    "version": attempt.version,
                    "mode": attempt.payload["mode"],
                },
            )
            return attempt_view(attempt)

    def owned_attempt(db, attempt_id, owner):
        row = db.get(SendAttemptRow, attempt_id)
        if not row:
            raise HTTPException(404, "Send attempt not found")
        owned_profile(db, row.profile_id, owner)
        return row

    @router.get("/api/send-attempts/{attempt_id}", response_model=SendAttemptView)
    def get_attempt(attempt_id: str, request: Request, owner: str = Depends(session_hash)):
        with request.app.state.factory() as db:
            return attempt_view(owned_attempt(db, attempt_id, owner))

    @router.get("/api/send-attempts/{attempt_id}/message.eml")
    def download_message(attempt_id: str, request: Request, owner: str = Depends(session_hash)):
        with request.app.state.factory() as db:
            attempt = owned_attempt(db, attempt_id, owner)
            return Response(
                attempt.payload["mime"],
                media_type="message/rfc822",
                headers={
                    "Content-Disposition": f'attachment; filename="proofr-{attempt.id}.eml"',
                    "Cache-Control": "no-store",
                },
            )

    @router.put("/api/profiles/{profile_id}/outreach/{founder_id}")
    def save_outreach(
        profile_id: str,
        founder_id: str,
        body: OutreachInput,
        request: Request,
        owner: str = Depends(session_hash),
    ):
        with request.app.state.factory.begin() as db:
            owned_profile(db, profile_id, owner)
            startup, founder = find_founder(catalog(db), founder_id)
            row = db.get(OutreachRow, (profile_id, founder_id))
            if (row.revision if row else 0) != body.expected_revision:
                raise HTTPException(409, "Outreach notes changed; reload before editing")
            payload = {
                "saved": body.saved,
                "notes": body.notes,
                "outcome": body.outcome,
                "outcome_source": "user_reported" if body.outcome else None,
                "founder_name": founder.name,
                "company": startup.name,
                "updated_at": datetime.now(timezone.utc).isoformat(),
            }
            if row:
                updated = db.execute(
                    update(OutreachRow)
                    .where(
                        OutreachRow.profile_id == profile_id,
                        OutreachRow.founder_id == founder_id,
                        OutreachRow.revision == body.expected_revision,
                    )
                    .values(revision=body.expected_revision + 1, payload=payload)
                )
                if updated.rowcount != 1:
                    raise HTTPException(409, "Outreach notes changed; reload before editing")
            else:
                db.add(
                    OutreachRow(
                        profile_id=profile_id, founder_id=founder_id, revision=1, payload=payload
                    )
                )
                try:
                    db.flush()
                except IntegrityError as exc:
                    raise HTTPException(
                        409, "Outreach entry was created concurrently; reload"
                    ) from exc
            event(
                db,
                profile_id,
                founder_id,
                "outreach_updated",
                {
                    "revision": body.expected_revision + 1,
                    "saved": body.saved,
                    "outcome": body.outcome,
                    "outcome_source": payload["outcome_source"],
                },
            )
            return {"founder_id": founder_id, "revision": body.expected_revision + 1, **payload}

    def outreach_items(db, profile, policy):
        records = catalog(db)
        people = {f["id"]: (s, f) for s in records for f in s["founders"]}
        saved = {
            r.founder_id: r
            for r in db.scalars(select(OutreachRow).where(OutreachRow.profile_id == profile.id))
        }
        drafts = list(db.scalars(select(DraftRow).where(DraftRow.profile_id == profile.id)))
        attempts = list(
            db.scalars(
                select(SendAttemptRow)
                .where(SendAttemptRow.profile_id == profile.id)
                .order_by(SendAttemptRow.created_at)
            )
        )
        dismissed = set(
            db.scalars(
                select(DispositionRow.founder_id).where(
                    DispositionRow.profile_id == profile.id, DispositionRow.dismissed.is_(True)
                )
            )
        )
        ids = set(saved) | {d.founder_id for d in drafts}
        items = []
        for founder_id in ids:
            entry = saved.get(founder_id)
            extra = entry.payload if entry else {}
            person_drafts = [d for d in drafts if d.founder_id == founder_id]
            person_attempts = [a for a in attempts if a.payload["founder_id"] == founder_id]
            status = "saved" if extra.get("saved", False) else "not_saved"
            latest_draft = None
            if person_drafts:
                latest_draft = max(person_drafts, key=lambda d: latest_payload(db, d)["created_at"])
                status = (
                    "approved"
                    if any(
                        current_approval(db, d, latest_payload(db, d), profile, policy)
                        for d in person_drafts
                    )
                    else "drafted"
                )
            last_attempt = person_attempts[-1] if person_attempts else None
            if last_attempt:
                status = {
                    "smtp_accepted": "test_sent",
                    "captured": "captured",
                    "failed": "failed",
                    "unknown": "unknown",
                    "sending": "sending",
                }[last_attempt.status]
            startup, founder = people.get(
                founder_id,
                (
                    {"name": extra.get("company", "Unknown company")},
                    {"name": extra.get("founder_name", "Unknown founder")},
                ),
            )
            items.append(
                {
                    "founder_id": founder_id,
                    "founder_name": founder["name"],
                    "company": startup["name"],
                    "status": status,
                    "saved": extra.get("saved", False),
                    "dismissed": founder_id in dismissed,
                    "revision": entry.revision if entry else 0,
                    "notes": extra.get("notes", ""),
                    "reported_outcome": extra.get("outcome"),
                    "outcome_source": extra.get("outcome_source"),
                    "updated_at": extra.get("updated_at"),
                    "draft_count": len(person_drafts),
                    "latest_draft_id": latest_draft.id if latest_draft else None,
                    "latest_attempt": attempt_view(last_attempt) if last_attempt else None,
                }
            )
        return sorted(items, key=lambda item: (item["company"].casefold(), item["founder_id"]))

    @router.get("/api/profiles/{profile_id}/outreach")
    def outreach(
        profile_id: str,
        request: Request,
        owner: str = Depends(session_hash),
        status: str | None = Query(None, max_length=30),
        offset: int = Query(0, ge=0),
        limit: int = Query(25, ge=1, le=100),
    ):
        with request.app.state.factory() as db:
            profile = owned_profile(db, profile_id, owner)
            items = outreach_items(db, profile, send_policy(settings))
        counts = {
            stage: sum(i["status"] == stage for i in items)
            for stage in {i["status"] for i in items}
        }
        filtered = [item for item in items if not status or item["status"] == status]
        return {
            "total": len(filtered),
            "counts": counts,
            "items": filtered[offset : offset + limit],
            "note": "Outcomes are user-reported; captured previews and SMTP acceptance do not confirm delivery or founder contact.",
        }

    @router.get("/api/profiles/{profile_id}/outreach.csv")
    def export_csv(profile_id: str, request: Request, owner: str = Depends(session_hash)):
        with request.app.state.factory() as db:
            profile = owned_profile(db, profile_id, owner)
            items = outreach_items(db, profile, send_policy(settings))
        stream = io.StringIO(newline="")
        writer = csv.writer(stream)
        writer.writerow(
            [
                "founder",
                "company",
                "status",
                "saved",
                "reported_outcome",
                "outcome_source",
                "notes",
                "test_recipient",
                "transport_status",
                "delivery_confirmed",
            ]
        )
        for item in items:
            last = item["latest_attempt"] or {}
            writer.writerow(
                [
                    csv_cell(v)
                    for v in [
                        item["founder_name"],
                        item["company"],
                        item["status"],
                        item["saved"],
                        item["reported_outcome"],
                        item["outcome_source"],
                        item["notes"],
                        last.get("recipient"),
                        last.get("status"),
                        False,
                    ]
                ]
            )
        return Response(
            "\ufeff" + stream.getvalue(),
            media_type="text/csv",
            headers={
                "Content-Disposition": 'attachment; filename="proofr-outreach.csv"',
                "Cache-Control": "no-store",
            },
        )

    @router.get("/api/profiles/{profile_id}/outreach/{founder_id}/events")
    def timeline(
        profile_id: str,
        founder_id: str,
        request: Request,
        owner: str = Depends(session_hash),
        offset: int = Query(0, ge=0),
        limit: int = Query(50, ge=1, le=100),
    ):
        with request.app.state.factory() as db:
            owned_profile(db, profile_id, owner)
            events = list(
                db.scalars(
                    select(OutreachEventRow)
                    .where(
                        OutreachEventRow.profile_id == profile_id,
                        OutreachEventRow.founder_id == founder_id,
                    )
                    .order_by(OutreachEventRow.id)
                )
            )
            return {
                "total": len(events),
                "items": [
                    {"id": e.id, "kind": e.kind, "payload": e.payload, "created_at": e.created_at}
                    for e in events[offset : offset + limit]
                ],
            }

    return router
