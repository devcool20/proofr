# Proofr

An evidence-led founder-outreach tool for Indian startups. The connected web interface is implemented over the phase-one through phase-three backend: background confirmation, a sourced founder catalog, explainable matching, email research, versioned drafts, exact-version approval, restricted self-test sending, tracking and export. Desktop is the primary layout, with responsive mobile views. Hosting and final submission publication remain separate steps.

## Start locally (Windows PowerShell)

Requires Python 3.11+, Node.js 20.19+ or 22.12+, [uv](https://docs.astral.sh/uv/) and optionally [Ollama](https://ollama.com/).

```powershell
uv sync --locked
npm --prefix web ci
npm --prefix web run build
ollama pull qwen3:0.6b
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Open http://127.0.0.1:8000 for the application. Choose **Explore the demo** to use an explicitly illustrative applicant with the real sourced founder catalog, or **Build my background** to upload your CV or enter facts manually. The interface review at http://127.0.0.1:8000/review keeps state selectors outside the product frames. The interactive API explorer remains at http://127.0.0.1:8000/docs. The database is created in `runtime/proofr.db`; the sourced catalog imports automatically. Run from the repository root.

Qwen3 0.6B is the only model needed: approximately 523 MB on disk, Q4_K_M quantization, Apache 2.0 license ([model details](https://ollama.com/library/qwen3:0.6b)). This replaces the original plan's 4B model to suit a laptop with 4 GB VRAM and 16 GB RAM. Runtime memory exceeds the model file size; no fixed memory guarantee is claimed.

Extraction uses a 2,048-token context, no thinking, at most 600 generated tokens, one request at a time per backend process and `keep_alive: 0` to unload after each call. Run **one Uvicorn worker**. It does not change global Ollama settings. Avoid running other models concurrently. Only the first 3,500 characters go to the model; rules inspect up to 30,000 extracted characters. Longer input gets a coverage warning. Model output is schema-validated and unsupported spans are discarded.

If Ollama is stopped or the model is missing, extraction returns explicitly labelled rule-based results. To force this mode, copy `.env.example` to `.env` and set `PROOFR_AI_ENABLED=false`. No paid API or API key is needed.

The CV review groups facts into expandable categories, with editable multiline details and source excerpts collected per category. Fallback extraction joins wrapped statements and avoids separate date-only fields. Drafts prefer a described project or accomplishment over a bare title, retain citations and flag sparse backgrounds. Use **Regenerate** on an older saved draft to create a new version with the improved selection, then review and approve that version separately.

Each project has one name field and one multiline details field. Extraction removes trailing link labels such as `Live | GitHub` from project names and keeps the following bullet points under that project. Existing flat project records are grouped by the editor too. Project identity is retained when long descriptions need several bounded facts internally, so storage chunks do not become separate project cards.

For frontend development, keep the backend running and use `npm --prefix web run dev` at http://127.0.0.1:5173. Vite proxies the API to port 8000. Rebuild the frontend to update the interface served by FastAPI. The interface review is at `/review`.

## API walkthrough

1. Call `POST /api/sessions` using **Try it out** in `/docs`. Copy the returned token.
2. Click **Authorize** and paste the token into `X-Session-Token`. Keep it private.
3. Call `POST /api/profiles/upload` with a text PDF or DOCX, or `POST /api/profiles/extract` with background text. These produce an unconfirmed profile.
4. Review the returned facts and their source excerpts. Correct categories, remove mistakes and add missing facts. Additions should use `origin: manual`; they are self-reported, not independently verified.
5. Call `PUT /api/profiles/{id}/confirm` with `expected_revision`, reviewed `facts` and your `preferences`. The response becomes `confirmed` and its revision increases. A stale revision returns 409.
6. Browse `GET /api/startups`, optionally filtering by `q`, `sector` or `location`. Open a startup and then its founder through `GET /api/founders/{id}` to inspect background and evidence. Ranked recommendations are a separate phase-two endpoint.
7. Reload the profile to check persistence. Delete it with `DELETE /api/profiles/{id}` when finished.

For manual entry without any document, call `POST /api/profiles/manual` with:

```json
{
  "facts": [
    {"category": "skill", "value": "Python", "evidence": "I build APIs with Python", "origin": "manual"}
  ],
  "preferences": {
    "target_roles": ["Backend engineer"],
    "sectors": ["fintech"],
    "locations": ["Bengaluru"],
    "outreach_goal": "Learn about engineering opportunities"
  }
}
```

This still needs confirmation before matching. Fact categories are `name`, `education`, `employment`, `project`, `skill`, `interest`. Resume facts must have evidence present in the extracted source and a value present in that evidence. These checks establish textual grounding, not factual truth or perfect categorisation; human review remains necessary.

## Verify

```powershell
uv run pytest -q
uv run ruff check app scripts tests
uv run ruff format --check app scripts tests
# With the server running, exercises real upload, extraction, correction, confirmation and catalog APIs:
uv run python scripts/walkthrough.py
uv run python scripts/walkthrough_phase_two.py --require-ai
uv run python scripts/walkthrough_phase_three.py --require-ai
# Optional explicit dataset validation / idempotent import:
uv run python -m app.catalog
```

Automated tests use temporary databases and synthetic documents, with model and SMTP responses mocked. Live walkthroughs use your installed local model when available and delete synthetic profiles afterward. The phase-three script refuses external delivery and records a local capture, checks idempotency and exports a CSV. This repository contains the runnable product and setup guide. The separate methodology document follows the assignment's required headings and is submitted as a Google Doc.

Default capture needs no credentials. Optional SMTP self-testing is configured privately through `.env`; only the exact `PROOFR_TEST_RECIPIENT` address can receive a message. The API rejects CC/BCC and other envelope overrides. `PROOFR_PUBLIC_DEMO=true` always forces capture to a reserved `.invalid` destination. A real inbox test has not yet been performed because private SMTP configuration was not supplied.

## Data and architecture

`data/startups.json` contains 25 Indian startups and one sourced founder per startup, researched on 7 December 2026. Every record has provenance URLs, checked dates, factual fields supported by those sources and an editorial selection reason. Empty backgrounds are honest unknowns. The separate `data/email_sources.json` and `data/email_research.json` record the ten-founder email investigation, publication evidence, guesses and real DNS results. No address is labelled mailbox-verified. See [data sourcing](data/README.md).

FastAPI handles request validation and OpenAPI documentation. Separate services own extraction, catalog import, matching, drafting, DNS research, shared workflow rules and transport. SQLAlchemy stores profiles, dismissals, immutable drafts, approvals, send reservations/MIME snapshots, outreach notes and events in SQLite. Pydantic schemas define the frontend contract. React, TypeScript and Vite implement the interface, TanStack Query manages server state, and Radix primitives provide accessible dialogs and menus. Geist is self-hosted. Extraction and drafting share one model lock. Test-send reservations commit before dispatch; unique version slots and idempotency keys prevent duplicate submission. Interrupted attempts become unknown and are not automatically retried. The local session token is a capability: only its SHA-256 digest is stored with a profile, and other sessions get 404. Losing the token loses API access to that profile. This is local session isolation, not a complete hosted authentication system.

The app does not retain uploaded files. It retains extracted text, profile facts, drafts and private captured messages in local SQLite until profile deletion. Associated approvals, notes and events are deleted with the profile. Downloaded exports and database backups must be managed separately. SQLite is not encrypted by this app. Avoid putting personal CVs or `runtime/` in Git. The source document is supplied assignment material, not an uploaded candidate CV.

## Limits and next phases

- Uploads are limited to 5 MB; PDFs to 15 pages; DOCX expanded content to 20 MB. Scanned PDFs show a manual-entry warning; encrypted and malformed documents are rejected. OCR is not included.
- The small model may miss or misclassify facts. Fallback extraction preserves source evidence and joins likely continuations, but can still miss résumé section or statement boundaries. Review and confirmation are required, and manual input remains available.
- The catalog is a small, YC-biased research sample. Listings are self-reported and may be stale; inclusion does not assert current hiring. Founder education and prior employers only appear where evidenced.
- This phase is local-only. Public deployment, session expiry, public upload quotas and stronger hosted abuse controls must be completed before exposing profile APIs on the internet.
- Phase three is complete at the backend level: approval, local capture, optional restricted SMTP, tracking, export and the methodology draft. Real SMTP inbox verification is still a private operator step. Model-assisted drafts use constrained planning and evidence-based rendering; user edits are labelled, with original citations retained as context. The phase-four UI is implemented and browser-tested locally. The hosted demo and final Google Doc/repository publication remain pending.
