import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  ArrowRight,
  Check,
  Clock,
  Download,
  FileText,
  Inbox,
  Maximize2,
  Search,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { allItems, ApiError, errorMessage, request, download } from "../api";
import {
  Avatar,
  Button,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Modal,
  Notice,
  Status,
  UnsavedGuard,
  time,
  useTitle,
} from "../ui";
import { ResultModal } from "./Drafts";
import { useSmallScreen } from "./Discover";
import type { Draft, Outreach } from "../types";

const labels: Record<string, string> = {
  not_saved: "Not saved",
  saved: "Saved",
  drafted: "Drafted",
  approved: "Approved",
  captured: "Captured",
  test_sent: "Test sent",
  failed: "Failed",
  unknown: "Outcome unknown",
  sending: "In progress",
};
export const outcomeLabels: Record<string, string> = {
  replied: "Replied",
  meeting_booked: "Meeting booked",
  not_interested: "Not interested",
  self_test_received: "Self-test received",
};
interface Timeline {
  total: number;
  items: {
    id: number;
    kind: string;
    payload: Record<string, unknown>;
    created_at: string;
  }[];
}

export function OutreachPage() {
  useTitle("Outreach");
  const { profile } = useApp();
  const id = useParams()["*"] || "";
  const navigate = useNavigate();
  const compactViewport = useSmallScreen(
    "(max-width: 1050px), (max-height: 820px)",
  );
  const [expanded, setExpanded] = useState(false);
  const small = compactViewport || expanded;
  const lastSelected = useRef<HTMLAnchorElement | null>(null);
  const [params, setParams] = useSearchParams();
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState("");
  const query = useQuery({
    queryKey: ["outreach-all", profile?.id],
    queryFn: () => allItems<Outreach>(`/api/profiles/${profile!.id}/outreach`),
    enabled: !!profile,
  });
  const search = params.get("q") || "";
  const status = params.get("status") || "";
  const items = (query.data || []).filter(
    (item) =>
      (!status || item.status === status) &&
      `${item.founder_name} ${item.company}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const selected = query.data?.find((item) => item.founder_id === id);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const close = () => {
    if (!lastSelected.current?.isConnected)
      lastSelected.current = document.querySelector<HTMLAnchorElement>(
        ".outreach-row.selected",
      );
    navigate(`/outreach${params.size ? "?" + params.toString() : ""}`);
  };
  useEffect(() => {
    if (!id) {
      setExpanded(false);
      const frame = requestAnimationFrame(() => lastSelected.current?.focus());
      return () => cancelAnimationFrame(frame);
    }
  }, [id]);
  const exportCsv = async () => {
    setExporting(true);
    setError("");
    try {
      await download(
        `/api/profiles/${profile!.id}/outreach.csv`,
        "proofr-outreach.csv",
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="page outreach-page">
      <div className="page-heading">
        <div>
          <h1>Keep the conversation in view.</h1>
          <p>Your saved people, drafts and test outcomes in one place.</p>
        </div>
        <Button onClick={() => void exportCsv()} busy={exporting}>
          <Download size={16} />
          Export CSV
        </Button>
      </div>
      <div className="outreach-counts">
        {["saved", "drafted", "approved", "captured"].map((stage) => (
          <span key={stage}>
            <strong>
              {query.data?.filter((item) => item.status === stage).length || 0}
            </strong>
            {labels[stage]}
          </span>
        ))}
        <span className="meta">
          Test outcomes do not confirm founder contact.
        </span>
      </div>
      <div className="discovery-tools">
        <div className="search-field">
          <Search size={17} />
          <label className="sr-only" htmlFor="outreach-search">
            Search outreach
          </label>
          <input
            id="outreach-search"
            type="search"
            placeholder="Search people or companies"
            value={search}
            onChange={(event) => update("q", event.target.value)}
          />
        </div>
        <label className="select-control">
          <span className="sr-only">Workflow status</span>
          <select
            aria-label="Workflow status"
            value={status}
            onChange={(event) => update("status", event.target.value)}
          >
            <option value="">All states</option>
            {Object.entries(labels).map(([key, text]) => (
              <option value={key} key={key}>
                {text}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <ErrorNotice message={error} />}
      <div
        className={`outreach-layout ${selected && !small ? "has-inspector" : ""}`}
      >
        <section className="outreach-panel panel">
          {query.isLoading ? (
            <Loading label="Loading outreach" />
          ) : query.isError ? (
            <ErrorNotice
              message={errorMessage(query.error)}
              retry={() => void query.refetch()}
            />
          ) : items.length ? (
            <>
              <div className="outreach-column-head" aria-hidden="true">
                <span>Person & company</span>
                <span>Workflow state</span>
                <span>Last activity</span>
                <span>Outcome reported by you</span>
              </div>
              <ul className="outreach-list">
                {items.map((item) => (
                  <li key={item.founder_id}>
                    <Link
                      onClick={(event) => {
                        lastSelected.current = event.currentTarget;
                      }}
                      to={`/outreach/${item.founder_id}${params.size ? "?" + params.toString() : ""}`}
                      className={`outreach-row ${id === item.founder_id ? "selected" : ""}`}
                    >
                      <span className="founder-identity">
                        <Avatar name={item.founder_name} />
                        <span>
                          <strong>{item.founder_name}</strong>
                          <span>{item.company}</span>
                        </span>
                      </span>
                      <Status
                        icon={
                          item.status === "unknown" ||
                          item.status === "sending" ? (
                            <Clock size={13} />
                          ) : (
                            <FileText size={13} />
                          )
                        }
                      >
                        {labels[item.status] || item.status}
                      </Status>
                      <span className="meta">
                        {time(
                          item.latest_attempt?.updated_at || item.updated_at,
                        )}
                      </span>
                      <span className="meta reported-outcome">
                        {outcomeLabels[item.reported_outcome || ""] ||
                          "No outcome recorded"}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Empty
              icon={<Inbox size={28} />}
              title={
                search || status
                  ? "No people in this view"
                  : "A place for the people you keep in mind"
              }
              action={
                search || status ? (
                  <Button onClick={() => setParams({})}>Clear filters</Button>
                ) : (
                  <Link className="button primary" to="/discover">
                    Discover founders
                    <ArrowRight size={16} />
                  </Link>
                )
              }
            >
              {search || status
                ? "Try a different name or workflow state."
                : "Save a person or prepare a draft. Your progress and test previews will appear here."}
            </Empty>
          )}
          <div className="list-footer">
            <span>
              {items.length} {items.length === 1 ? "person" : "people"}
            </span>
            <span>Outcomes are reported by you.</span>
          </div>
        </section>
        {selected && (
          <OutreachDetail
            key={selected.founder_id}
            item={selected}
            onClose={close}
            expanded={small}
            onExpand={() => setExpanded(true)}
          />
        )}
      </div>
    </div>
  );
}

function OutreachDetail({
  item,
  onClose,
  expanded,
  onExpand,
}: {
  item: Outreach;
  onClose: () => void;
  expanded: boolean;
  onExpand: () => void;
}) {
  const { profile, refresh, notify } = useApp();
  const [notes, setNotes] = useState(item.notes);
  const [outcome, setOutcome] = useState(item.reported_outcome || "");
  const [saved, setSaved] = useState(item.saved);
  const [base, setBase] = useState(
    JSON.stringify([item.notes, item.reported_outcome || "", item.saved]),
  );
  const [revision, setRevision] = useState(item.revision);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [reloadOpen, setReloadOpen] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const dirty = JSON.stringify([notes, outcome, saved]) !== base;
  const timeline = useQuery({
    queryKey: ["timeline", profile?.id, item.founder_id],
    queryFn: () =>
      request<Timeline>(
        `/api/profiles/${profile!.id}/outreach/${item.founder_id}/events?limit=100`,
      ),
  });
  const draftId = item.latest_attempt?.draft_id || item.latest_draft_id;
  const draft = useQuery({
    queryKey: ["draft", draftId],
    queryFn: () => request<Draft>(`/api/drafts/${draftId}`),
    enabled: resultOpen && !!draftId,
  });
  useEffect(() => {
    if (!dirty) {
      setNotes(item.notes);
      setOutcome(item.reported_outcome || "");
      setSaved(item.saved);
      setRevision(item.revision);
      setBase(
        JSON.stringify([item.notes, item.reported_outcome || "", item.saved]),
      );
    }
  }, [item.revision]);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      const response = await request<{ revision: number }>(
        `/api/profiles/${profile!.id}/outreach/${item.founder_id}`,
        {
          method: "PUT",
          body: {
            expected_revision: revision,
            saved,
            notes,
            outcome: outcome || null,
          },
        },
      );
      setRevision(response.revision);
      setBase(JSON.stringify([notes, outcome, saved]));
      setConflict(false);
      await refresh();
      notify("Outreach notes saved.");
    } catch (e) {
      setError(errorMessage(e));
      setConflict(e instanceof ApiError && e.status === 409);
    } finally {
      setBusy(false);
    }
  };
  const eventLabels: Record<string, string> = {
    draft_generated: "Draft prepared",
    draft_edited: "Draft edited by you",
    draft_regenerated: "A new version prepared",
    draft_approved: "Message version approved",
    approval_revoked: "Approval revoked",
    send_reserved: "Test requested",
    send_captured: "Preview captured locally",
    send_smtp_accepted: "Self-test accepted by mail server",
    send_failed: "Test failed",
    send_unknown: "Test outcome unknown",
    outreach_updated: "Notes or reported outcome updated",
  };
  const actions = (
    <>
      <Status icon={dirty ? <FileText size={14} /> : <Check size={14} />}>
        {dirty ? "Unsaved changes" : "Saved"}
      </Status>
      <Button
        variant="primary"
        busy={busy}
        disabled={!dirty}
        onClick={() => void save()}
      >
        Save notes
        <Check size={15} />
      </Button>
    </>
  );
  const content = (
    <div className="outreach-detail-body">
      <div className="founder-profile-heading">
        <Avatar name={item.founder_name} />
        <h2>{item.founder_name}</h2>
        <p>{item.company}</p>
        <Status>{labels[item.status] || item.status}</Status>
      </div>
      <section className="inspector-section">
        <div className="field">
          <label htmlFor="outreach-notes">Notes</label>
          <textarea
            id="outreach-notes"
            rows={5}
            maxLength={5000}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="What would you like to remember?"
          />
        </div>
        <div className="field">
          <label htmlFor="reported-outcome">Outcome reported by you</label>
          <select
            id="reported-outcome"
            value={outcome}
            onChange={(event) => setOutcome(event.target.value)}
          >
            <option value="">No outcome recorded</option>
            {Object.entries(outcomeLabels).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <span className="field-help">
            This is your record, not an automatically detected reply.
          </span>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={saved}
            onChange={(event) => setSaved(event.target.checked)}
          />
          Keep this person saved
        </label>
        {error && <ErrorNotice message={error} />}
        {conflict && (
          <Notice>
            Your notes are still here. Copy them before loading another saved
            version.
            <Button
              variant="quiet"
              onClick={() =>
                void navigator.clipboard
                  .writeText(notes)
                  .then(() => notify("Your notes were copied."))
                  .catch(() =>
                    notify(
                      "Could not copy. Select and copy your notes manually.",
                    ),
                  )
              }
            >
              Copy my notes
            </Button>
            <Button variant="quiet" onClick={() => setReloadOpen(true)}>
              Load saved notes
            </Button>
          </Notice>
        )}
      </section>
      <section className="inspector-section">
        <h3>Draft & test</h3>
        {item.latest_draft_id && (
          <Link className="quiet-link" to={`/drafts/${item.latest_draft_id}`}>
            Open latest draft
            <ArrowRight size={14} />
          </Link>
        )}
        {item.latest_attempt ? (
          <>
            <div className="test-detail">
              <span className="meta">Actual test destination</span>
              <strong>{item.latest_attempt.recipient}</strong>
              <p>
                {item.latest_attempt.status === "captured"
                  ? "A local preview was saved. No email was delivered."
                  : item.latest_attempt.status === "smtp_accepted"
                    ? "The mail server accepted the test. Inbox delivery is unconfirmed."
                    : item.latest_attempt.detail}
              </p>
            </div>
            <Button onClick={() => setResultOpen(true)}>
              <FileText size={15} />
              View test outcome
            </Button>
          </>
        ) : (
          <p className="meta">No test has been requested for this person.</p>
        )}
      </section>
      <section className="inspector-section">
        <h3>Activity</h3>
        {timeline.isLoading ? (
          <Loading rows={2} label="Loading activity" />
        ) : timeline.isError ? (
          <ErrorNotice
            message="Activity could not be loaded."
            retry={() => void timeline.refetch()}
          />
        ) : (
          <ol className="timeline">
            {[...(timeline.data?.items || [])].reverse().map((event) => (
              <li key={event.id}>
                <span className="timeline-dot" />
                <div>
                  <strong>
                    {eventLabels[event.kind] || "Workspace updated"}
                  </strong>
                  <span className="meta">{time(event.created_at)}</span>
                  {event.payload.version !== undefined && (
                    <span className="meta">
                      Version {String(event.payload.version)}
                    </span>
                  )}
                  {event.kind === "outreach_updated" &&
                  event.payload.outcome ? (
                    <span className="meta">
                      {outcomeLabels[String(event.payload.outcome)]} · Reported
                      by you
                    </span>
                  ) : null}
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
  return (
    <>
      <UnsavedGuard dirty={dirty} />
      {expanded ? (
        <Modal
          open
          onOpenChange={(open) => {
            if (!open) onClose();
          }}
          title={item.founder_name}
          sheet
          className="outreach-person-sheet"
          footer={actions}
        >
          {content}
        </Modal>
      ) : (
        <aside
          className="outreach-inspector panel"
          aria-label={`${item.founder_name} outreach`}
        >
          <div className="inspector-header">
            <span className="meta">Outreach details</span>
            <div className="inspector-header-actions">
              <IconButton label="Expand outreach details" onClick={onExpand}>
                <Maximize2 size={16} />
              </IconButton>
              <IconButton label="Close outreach details" onClick={onClose}>
                <X size={17} />
              </IconButton>
            </div>
          </div>
          {content}
          <footer className="outreach-detail-actions">{actions}</footer>
        </aside>
      )}
      <Modal
        open={reloadOpen}
        onOpenChange={setReloadOpen}
        title="Load saved notes?"
        footer={
          <>
            <Button onClick={() => setReloadOpen(false)}>Keep editing</Button>
            <Button
              busy={busy}
              onClick={async () => {
                setBusy(true);
                try {
                  const rows = await allItems<Outreach>(
                    `/api/profiles/${profile!.id}/outreach`,
                  );
                  const value = rows.find(
                    (row) => row.founder_id === item.founder_id,
                  );
                  if (!value)
                    throw new Error(
                      "These saved notes are no longer available.",
                    );
                  setNotes(value.notes);
                  setOutcome(value.reported_outcome || "");
                  setSaved(value.saved);
                  setRevision(value.revision);
                  setBase(
                    JSON.stringify([
                      value.notes,
                      value.reported_outcome || "",
                      value.saved,
                    ]),
                  );
                  setConflict(false);
                  setError("");
                  setReloadOpen(false);
                  await refresh();
                } catch (e) {
                  setError(errorMessage(e));
                  setReloadOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Load saved notes
            </Button>
          </>
        }
      >
        <p>
          Your unsaved notes and outcome will be replaced. Copy your notes first
          if you want to keep them.
        </p>
      </Modal>
      <ResultModal
        attempt={item.latest_attempt}
        open={resultOpen}
        onOpenChange={setResultOpen}
        body={
          draft.data?.history.find(
            (v) => v.version === item.latest_attempt?.version,
          )?.body
        }
        onOutreach={() => setResultOpen(false)}
      />
    </>
  );
}
