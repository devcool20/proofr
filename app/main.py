import hashlib
import secrets
from contextlib import asynccontextmanager
from datetime import datetime, timezone

import httpx
from fastapi import Depends, FastAPI, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, RedirectResponse
from fastapi.security import APIKeyHeader
from fastapi.staticfiles import StaticFiles
from sqlalchemy import select, update
from starlette.concurrency import run_in_threadpool

from app.catalog import import_catalog
from app.config import ROOT, Settings
from app.db import DraftRow, ProfileRow, SendAttemptRow, StartupRow, database
from app.demo import demo_router
from app.drafting import Drafter
from app.extraction import MAX_UPLOAD, Extractor, document_text, grounded
from app.phase_three import phase_three_router, recover_interrupted
from app.phase_two import phase_two_router
from app.quota import GenerationQuota
from app.schemas import Confirmation, ManualProfile, Preferences, ProfileInput, ProfileView
from app.transport import deliver, send_policy
from app.workflow import event, invalidate_approvals

session_header = APIKeyHeader(name="X-Session-Token", auto_error=False)


def session_hash(token: str | None = Depends(session_header)) -> str:
    if not token or len(token) != 43 or not all(c.isalnum() or c in "-_" for c in token):
        raise HTTPException(
            401, "Create a session with POST /api/sessions and use its X-Session-Token"
        )
    return hashlib.sha256(token.encode()).hexdigest()


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app):
        engine, factory = database(settings.database_url)
        app.state.factory = factory
        app.state.extractor = Extractor(settings)
        app.state.drafter = Drafter(settings, app.state.extractor.lock)
        app.state.quota = GenerationQuota(settings.generations_per_hour)
        app.state.transport = lambda message: deliver(settings, message)
        import_catalog(factory, ROOT / "data/startups.json")
        recover_interrupted(factory)
        try:
            yield
        finally:
            engine.dispose()

    app = FastAPI(
        title="Proofr API",
        version="0.4.0",
        lifespan=lifespan,
        description="Confirm your background, find founders, review and approve drafts, capture or self-test emails and track outreach. No sending to founders is permitted.",
    )

    def save_profile(owner, text, facts, method, warnings, preferences=None):
        view = ProfileView(
            id=secrets.token_urlsafe(16),
            revision=1,
            status="pending_confirmation",
            method=method,
            facts=facts,
            preferences=preferences or Preferences(),
            warnings=warnings,
        )
        with app.state.factory.begin() as db:
            db.add(
                ProfileRow(
                    id=view.id,
                    session_hash=owner,
                    source_text=text,
                    payload=view.model_dump(mode="json"),
                )
            )
        return view

    def owned(db, profile_id, owner):
        row = db.get(ProfileRow, profile_id)
        if not row or row.session_hash != owner:
            raise HTTPException(404, "Profile not found")
        return row

    @app.get("/api/health")
    async def health():
        state = "disabled"
        if settings.ai_enabled:
            try:
                async with httpx.AsyncClient(timeout=2, trust_env=False) as client:
                    response = await client.get(settings.ollama_url + "/api/tags")
                    response.raise_for_status()
                    names = [m["name"] for m in response.json().get("models", [])]
                state = "ready" if settings.ollama_model in names else "model_missing"
            except (httpx.HTTPError, ValueError, KeyError, TypeError):
                state = "unavailable"
        return {
            "status": "ok",
            "phase": 4,
            "send_mode": send_policy(settings)["mode"],
            "ollama": state,
            "model": settings.ollama_model,
            "context_tokens": 2048,
            "concurrent_model_requests": 1,
            "keep_alive": 0,
        }

    @app.post("/api/sessions", status_code=201)
    def new_session():
        return {
            "token": secrets.token_urlsafe(32),
            "header": "X-Session-Token",
            "note": "Keep this token private. It grants access to your local profiles.",
        }

    @app.post("/api/profiles/extract", response_model=ProfileView, status_code=201)
    async def extract_profile(body: ProfileInput, owner: str = Depends(session_hash)):
        app.state.quota.take(owner)
        facts, method, warnings = await app.state.extractor.extract(body.text)
        return save_profile(owner, body.text, facts, method, warnings, body.preferences)

    @app.post("/api/profiles/upload", response_model=ProfileView, status_code=201)
    async def upload_profile(file: UploadFile = File(...), owner: str = Depends(session_hash)):
        try:
            app.state.quota.take(owner)
            data = await file.read(MAX_UPLOAD + 1)
            if len(data) > MAX_UPLOAD:
                raise HTTPException(413, "CV must be no larger than 5 MB")
            text, warnings = await run_in_threadpool(document_text, data, file.filename or "")
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        finally:
            await file.close()
        facts, method, extraction_warnings = await app.state.extractor.extract(text)
        return save_profile(owner, text, facts, method, warnings + extraction_warnings)

    @app.post("/api/profiles/manual", response_model=ProfileView, status_code=201)
    def manual_profile(body: ManualProfile, owner: str = Depends(session_hash)):
        facts = [fact.model_copy(update={"origin": "manual"}) for fact in body.facts]
        return save_profile(
            owner,
            "",
            facts,
            "manual",
            ["These facts were entered by the user, not independently verified."],
            body.preferences,
        )

    @app.get("/api/profiles/{profile_id}", response_model=ProfileView)
    def get_profile(profile_id: str, owner: str = Depends(session_hash)):
        with app.state.factory() as db:
            return owned(db, profile_id, owner).payload

    @app.put("/api/profiles/{profile_id}/confirm", response_model=ProfileView)
    def confirm(profile_id: str, body: Confirmation, owner: str = Depends(session_hash)):
        with app.state.factory.begin() as db:
            row = owned(db, profile_id, owner)
            if row.revision != body.expected_revision:
                raise HTTPException(409, "Profile changed. Reload it before confirming.")
            for fact in body.facts:
                if fact.origin == "resume" and not grounded(fact, row.source_text):
                    raise HTTPException(
                        422,
                        "Resume facts need verbatim evidence from the original text. Mark added statements as manual.",
                    )
            view = ProfileView.model_validate(row.payload).model_copy(
                update={
                    "revision": row.revision + 1,
                    "status": "confirmed",
                    "facts": body.facts,
                    "preferences": body.preferences,
                }
            )
            result = db.execute(
                update(ProfileRow)
                .where(ProfileRow.id == profile_id, ProfileRow.revision == body.expected_revision)
                .values(
                    revision=view.revision,
                    payload=view.model_dump(mode="json"),
                    updated_at=datetime.now(timezone.utc),
                )
            )
            if result.rowcount != 1:
                raise HTTPException(409, "Profile changed. Reload before confirming.")
            invalidate_approvals(db, select(DraftRow.id).where(DraftRow.profile_id == profile_id))
            event(db, profile_id, None, "profile_confirmed", {"revision": view.revision})
            return view

    @app.delete("/api/profiles/{profile_id}", status_code=204)
    def delete_profile(profile_id: str, owner: str = Depends(session_hash)):
        with app.state.factory.begin() as db:
            profile = owned(db, profile_id, owner)
            if db.scalar(
                select(SendAttemptRow.id)
                .where(SendAttemptRow.profile_id == profile_id, SendAttemptRow.status == "sending")
                .limit(1)
            ):
                raise HTTPException(
                    409, "Wait for the in-flight test send to finish before deleting this profile"
                )
            db.delete(profile)

    @app.get("/api/startups")
    def list_startups(
        q: str = Query("", max_length=100),
        sector: str | None = None,
        location: str | None = None,
        offset: int = Query(0, ge=0),
        limit: int = Query(25, ge=1, le=100),
    ):
        with app.state.factory() as db:
            records = [r.payload for r in db.scalars(select(StartupRow).order_by(StartupRow.id))]
        records = [
            r
            for r in records
            if (
                not q
                or q.casefold()
                in (
                    r["name"]
                    + " "
                    + r["description"]
                    + " "
                    + " ".join(f["name"] for f in r["founders"])
                ).casefold()
            )
            and (not sector or sector.casefold() == r["sector"].casefold())
            and (not location or location.casefold() in r["location"].casefold())
        ]
        return {"total": len(records), "items": records[offset : offset + limit]}

    @app.get("/api/startups/{startup_id}")
    def get_startup(startup_id: str):
        with app.state.factory() as db:
            row = db.get(StartupRow, startup_id)
            if not row:
                raise HTTPException(404, "Startup not found")
            return row.payload

    @app.get("/api/founders/{founder_id}")
    def get_founder(founder_id: str):
        with app.state.factory() as db:
            for row in db.scalars(select(StartupRow)):
                for founder in row.payload["founders"]:
                    if founder["id"] == founder_id:
                        return {
                            **founder,
                            "startup_id": row.id,
                            "startup_name": row.payload["name"],
                        }
        raise HTTPException(404, "Founder not found")

    app.include_router(phase_two_router(session_hash, settings))
    app.include_router(phase_three_router(session_hash, settings))
    app.include_router(demo_router(session_hash))
    dist = ROOT / "web/dist"
    app.mount("/assets", StaticFiles(directory=dist / "assets", check_dir=False), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def frontend(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "API route not found")
        candidate = (dist / path).resolve()
        if not candidate.is_relative_to(dist.resolve()):
            raise HTTPException(404, "Not found")
        if candidate.is_file():
            return FileResponse(candidate)
        if (dist / "index.html").exists():
            return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})
        return RedirectResponse("/docs")

    return app


app = create_app()
