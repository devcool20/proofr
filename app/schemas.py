from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, HttpUrl, field_validator

Category = Literal["name", "education", "employment", "project", "skill", "interest"]


class Fact(BaseModel):
    model_config = ConfigDict(extra="forbid")
    category: Category
    value: str = Field(min_length=1, max_length=500)
    evidence: str = Field(min_length=1, max_length=1000)
    origin: Literal["resume", "manual"] = "resume"
    project_name: str | None = Field(default=None, max_length=150)
    project_key: str | None = Field(default=None, max_length=80)

    @field_validator("value", "evidence")
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Must not be blank")
        return value.strip()


class Preferences(BaseModel):
    model_config = ConfigDict(extra="forbid")
    target_roles: list[str] = Field(default_factory=list, max_length=10)
    sectors: list[str] = Field(default_factory=list, max_length=10)
    locations: list[str] = Field(default_factory=list, max_length=10)
    outreach_goal: str = Field(default="", max_length=1000)

    @field_validator("target_roles", "sectors", "locations")
    @classmethod
    def bounded_items(cls, values: list[str]) -> list[str]:
        if any(not v.strip() or len(v) > 100 for v in values):
            raise ValueError("Items must contain 1–100 characters")
        return list(dict.fromkeys(v.strip() for v in values))


class ProfileInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(min_length=1, max_length=30000)
    preferences: Preferences = Field(default_factory=Preferences)

    @field_validator("text")
    @classmethod
    def not_blank(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("Please enter your background")
        return value


class ManualProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    facts: list[Fact] = Field(min_length=1, max_length=100)
    preferences: Preferences = Field(default_factory=Preferences)


class Confirmation(ManualProfile):
    expected_revision: int = Field(ge=1)


class ProfileView(BaseModel):
    id: str
    revision: int
    status: Literal["pending_confirmation", "confirmed"]
    method: Literal["ollama", "fallback", "manual"]
    facts: list[Fact]
    preferences: Preferences
    warnings: list[str]
    illustrative: bool = False


class Evidence(BaseModel):
    model_config = ConfigDict(extra="forbid")
    url: HttpUrl
    checked_on: date
    supports: list[str] = Field(min_length=1)
    note: str = Field(min_length=1, max_length=1000)


class Founder(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=1)
    role: str = Field(min_length=1)
    background: str | None = None
    education: list[str] = Field(default_factory=list)
    past_companies: list[str] = Field(default_factory=list)
    evidence: list[Evidence] = Field(min_length=1)


class Startup(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[a-z0-9-]+$")
    name: str = Field(min_length=1)
    domain: str = Field(pattern=r"^[a-z0-9.-]+\.[a-z]{2,}$")
    description: str = Field(min_length=1)
    sector: str
    location: str
    country: Literal["India"] = "India"
    tags: list[str]
    selection_reason: str
    founders: list[Founder] = Field(min_length=1)
    evidence: list[Evidence] = Field(min_length=1)


class DispositionInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    dismissed: bool


class DraftInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    founder_id: str = Field(min_length=1, max_length=150)


class RegenerateInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1)


class DraftEdit(RegenerateInput):
    subject: str = Field(min_length=1, max_length=160)
    body: str = Field(min_length=1, max_length=5000)

    @field_validator("subject", "body")
    @classmethod
    def clean_text(cls, text, info):
        if not text.strip() or "\x00" in text:
            raise ValueError("Text cannot be blank or contain NUL")
        if info.field_name == "subject" and ("\n" in text or "\r" in text):
            raise ValueError("Subject must be a single line")
        return text.strip()


class MatchReason(BaseModel):
    kind: Literal["professional_relevance", "shared_background"]
    text: str
    profile_reference: str
    source_evidence: Evidence
    user_fact: Fact | None = None
    shared_value: str | None = None
    category: str | None = None


class MatchView(BaseModel):
    founder_id: str
    name: str
    role: str
    startup_id: str
    company: str
    sector: str
    location: str
    score: int = Field(ge=0, le=100)
    components: dict[str, int]
    reasons: list[MatchReason]
    shared_connections: list[MatchReason]
    warnings: list[str]
    dismissed: bool = False


class RecommendationPage(BaseModel):
    profile_revision: int
    scoring_version: str
    catalog_digest: str
    score_maximum: int
    total: int
    items: list[MatchView]


class DraftVersion(BaseModel):
    subject: str
    body: str
    method: Literal["template", "ollama_assisted", "manual_edit"]
    generation_details: str
    profile_revision: int
    evidence: list[dict]
    match_snapshot: MatchView
    founder_snapshot: Founder
    startup_snapshot: Startup
    warnings: list[str]
    review_required: Literal[True]
    approved: Literal[False]
    created_at: datetime
    catalog_digest: str


class DraftHistory(DraftVersion):
    version: int


class DraftView(DraftVersion):
    id: str
    profile_id: str
    founder_id: str
    version: int
    stale: bool
    stale_reasons: list[str]
    history: list[DraftHistory]
    review_required: bool
    approved: bool
    approval: dict | None = None
    sending_enabled: bool
    last_send_status: str | None = None
    last_send_attempt_id: str | None = None


class DraftPage(BaseModel):
    total: int
    items: list[DraftView]


class ApprovalInput(RegenerateInput):
    reviewed: Literal[True]
    expected_recipient: str | None = Field(default=None, max_length=254)
    expected_mode: Literal["capture", "smtp"] | None = None
    expected_sender: str | None = Field(default=None, max_length=254)


class SendInput(RegenerateInput):
    recipient: str = Field(min_length=3, max_length=254)
    idempotency_key: str = Field(min_length=8, max_length=100, pattern=r"^[a-zA-Z0-9_-]+$")
    retry_of: str | None = Field(default=None, max_length=100)


class OutreachInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(default=0, ge=0)
    saved: bool = True
    notes: str = Field(default="", max_length=5000)
    outcome: Literal["replied", "meeting_booked", "not_interested", "self_test_received"] | None = (
        None
    )


class SendAttemptView(BaseModel):
    id: str
    profile_id: str
    draft_id: str
    founder_id: str
    version: int
    status: Literal["sending", "captured", "smtp_accepted", "failed", "unknown"]
    mode: Literal["capture", "smtp"]
    recipient: str
    sender: str
    subject: str
    message_id: str
    detail: str
    created_at: datetime
    updated_at: datetime
    confirmed_delivery: Literal[False] = False
    message_url: str
    replayed: bool = False
