export type Category =
  "name" | "education" | "employment" | "project" | "skill" | "interest";
export interface Fact {
  project_name?: string | null;
  project_key?: string | null;
  category: Category;
  value: string;
  evidence: string;
  origin: "resume" | "manual";
}
export interface Preferences {
  target_roles: string[];
  sectors: string[];
  locations: string[];
  outreach_goal: string;
}
export interface Profile {
  id: string;
  revision: number;
  status: "pending_confirmation" | "confirmed";
  method: string;
  facts: Fact[];
  preferences: Preferences;
  warnings: string[];
  illustrative: boolean;
}
export interface Evidence {
  url: string;
  checked_on: string;
  supports: string[];
  note: string;
}
export interface Founder {
  id: string;
  name: string;
  role: string;
  background: string | null;
  education: string[];
  past_companies: string[];
  evidence: Evidence[];
}
export interface Startup {
  id: string;
  name: string;
  domain: string;
  description: string;
  sector: string;
  location: string;
  tags: string[];
  founders: Founder[];
  evidence: Evidence[];
}
export interface Reason {
  kind: "professional_relevance" | "shared_background";
  text: string;
  profile_reference: string;
  source_evidence: Evidence;
  user_fact?: Fact;
  shared_value?: string;
  category?: string;
}
export interface Match {
  founder_id: string;
  name: string;
  role: string;
  startup_id: string;
  company: string;
  sector: string;
  location: string;
  score: number;
  components: Record<string, number>;
  reasons: Reason[];
  shared_connections: Reason[];
  warnings: string[];
  dismissed?: boolean;
}
export interface MatchPage {
  profile_revision: number;
  total: number;
  items: Match[];
}
export interface DraftVersion {
  subject: string;
  body: string;
  method: string;
  version: number;
  profile_revision: number;
  evidence: Record<string, unknown>[];
  match_snapshot: Match;
  founder_snapshot: Founder;
  startup_snapshot: Startup;
  warnings: string[];
  created_at: string;
}
export interface Draft extends DraftVersion {
  id: string;
  profile_id: string;
  founder_id: string;
  stale: boolean;
  stale_reasons: string[];
  history: DraftVersion[];
  approved: boolean;
  review_required: boolean;
  approval: { id: string; recipient: string; mode: string } | null;
  sending_enabled: boolean;
  last_send_status: string | null;
  last_send_attempt_id: string | null;
}
export interface SendPolicy {
  mode: "capture" | "smtp";
  recipient: string;
  sender: string;
  ready: boolean;
  public_demo: boolean;
  problems: string[];
}
export interface Attempt {
  id: string;
  profile_id: string;
  draft_id: string;
  founder_id: string;
  version: number;
  status: "sending" | "captured" | "smtp_accepted" | "failed" | "unknown";
  mode: string;
  recipient: string;
  subject: string;
  detail: string;
  created_at: string;
  updated_at: string;
  message_url: string;
  replayed: boolean;
}
export interface Outreach {
  founder_id: string;
  founder_name: string;
  company: string;
  status: string;
  saved: boolean;
  revision: number;
  notes: string;
  reported_outcome: string | null;
  outcome_source: string | null;
  updated_at: string | null;
  latest_draft_id: string | null;
  latest_attempt: Attempt | null;
  draft_count: number;
}
export interface OutreachPage {
  total: number;
  counts: Record<string, number>;
  items: Outreach[];
}
export interface Contact {
  address: string;
  kind: "published_founder" | "published_general" | "pattern_guess";
  source_url: string | null;
  note: string;
  domain_check: { status: string; checked_at: string } | null;
}
export interface Research {
  status: string;
  candidates: Contact[];
  publication_checked_on?: string;
  note: string;
}
export interface Preview {
  applicant: string;
  illustrative: boolean;
  startup_count: number;
  matches: Match[];
  draft: DraftVersion;
}
