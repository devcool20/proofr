import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Download,
  FileText,
  History,
  Inbox,
  Info,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { useApp } from "../context";
import { allItems, ApiError, download, errorMessage, request } from "../api";
import {
  Avatar,
  Button,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Modal,
  Notice,
  Source,
  Status,
  UnsavedGuard,
  time,
  useTitle,
} from "../ui";
import type {
  Attempt,
  Draft,
  DraftVersion,
  SendPolicy,
  Evidence,
} from "../types";
import { useSmallScreen } from "./Discover";

export function draftState(draft: Draft) {
  return draft.stale
    ? "Needs refresh"
    : {
        captured: "Captured",
        smtp_accepted: "Test sent",
        failed: "Failed",
        unknown: "Outcome unknown",
        sending: "In progress",
      }[draft.last_send_status || ""] ||
        (draft.approved ? "Approved" : "Needs review");
}
const stateIcon = (label: string) =>
  label === "Approved" || label === "Captured" || label === "Test sent" ? (
    <Check size={13} />
  ) : label === "Outcome unknown" || label === "In progress" ? (
    <Clock size={13} />
  ) : (
    <FileText size={13} />
  );

export function Drafts() {
  useTitle("Drafts");
  const { profile } = useApp();
  const id = useParams()["*"] || "";
  const navigate = useNavigate();
  const [filter, setFilter] = useState("All drafts");
  const compactViewport = useSmallScreen(
    "(max-width: 1180px), (max-height: 820px)",
  );
  const [expanded, setExpanded] = useState(false);
  const composerExpanded = compactViewport || expanded;
  const query = useQuery({
    queryKey: ["drafts", profile?.id],
    queryFn: () => allItems<Draft>(`/api/profiles/${profile!.id}/drafts`),
    enabled: !!profile,
  });
  const rows = (query.data || [])
    .filter((d) =>
      filter === "All drafts" || filter === "Approved"
        ? filter === "All drafts" || (d.approved && !d.stale)
        : filter === "Needs refresh"
          ? d.stale
          : !d.approved && !d.stale,
    )
    .sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
  return (
    <div
      className={`page drafts-page ${id ? "has-draft" : ""} ${id && composerExpanded ? "composer-expanded" : ""}`}
    >
      <div className="page-heading">
        <div>
          <h1>Your drafts</h1>
          <p>A little care before the first hello.</p>
        </div>
        <span className="meta">{query.data?.length || 0} saved drafts</span>
      </div>
      <div className="drafts-layout">
        <section className="draft-list-panel panel" aria-label="Saved drafts">
          <div className="draft-list-filters">
            <label className="sr-only" htmlFor="draft-filter">
              Filter drafts
            </label>
            <select
              id="draft-filter"
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
            >
              {["All drafts", "Needs review", "Approved", "Needs refresh"].map(
                (value) => (
                  <option key={value}>{value}</option>
                ),
              )}
            </select>
          </div>
          {query.isLoading ? (
            <Loading rows={4} label="Loading drafts" />
          ) : query.isError ? (
            <ErrorNotice
              message={errorMessage(query.error)}
              retry={() => void query.refetch()}
            />
          ) : rows.length ? (
            <ul className="draft-list">
              {rows.map((draft) => (
                <li key={draft.id}>
                  <Link
                    className={`draft-list-item ${id === draft.id ? "selected" : ""}`}
                    to={`/drafts/${draft.id}`}
                  >
                    <div className="draft-list-person">
                      <Avatar name={draft.founder_snapshot.name} small />
                      <div>
                        <strong>{draft.founder_snapshot.name}</strong>
                        <span>{draft.startup_snapshot.name}</span>
                      </div>
                    </div>
                    <p>{draft.subject}</p>
                    <div className="draft-list-meta">
                      <Status icon={stateIcon(draftState(draft))}>
                        {draftState(draft)}
                      </Status>
                      <span>v{draft.version}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty
              title={
                filter === "All drafts"
                  ? "Your first draft starts with a person"
                  : "No drafts in this view"
              }
              action={
                <Link className="button secondary" to="/discover">
                  Find a person
                  <ArrowRight size={14} />
                </Link>
              }
            >
              {filter === "All drafts"
                ? "Explore a founderâ€™s work and prepare an introduction from your confirmed facts."
                : "Try another filter or continue with a different draft."}
            </Empty>
          )}
        </section>
        <section className="composer-region panel">
          {id ? (
            <Composer
              key={id}
              id={id}
              expanded={composerExpanded}
              onToggleExpanded={
                compactViewport ? undefined : () => setExpanded(!expanded)
              }
            />
          ) : (
            <Empty
              icon={<FileText size={28} />}
              title={
                query.data?.length
                  ? "Choose a draft to make it yours"
                  : "A thoughtful introduction starts here"
              }
              action={
                <Link className="button primary" to="/discover">
                  Discover founders
                  <ArrowRight size={16} />
                </Link>
              }
            >
              Your message, the facts behind it, and a separate review before
              anything leaves this workspace.
            </Empty>
          )}
        </section>
      </div>
    </div>
  );
}

function groupedDraftEvidence(items: Draft["evidence"]) {
  const groups = new Map<string, Draft["evidence"]>();
  for (const item of items) {
    const key = `${item.kind}:${item.category || ""}`;
    groups.set(key, [...(groups.get(key) || []), item]);
  }
  return [...groups].map(([key, entries]) => {
    const item = entries[0];
    const label =
      item.kind === "company"
        ? "Company information"
        : item.kind === "founder"
          ? "Founder background"
          : item.kind === "shared_background"
            ? "Shared background"
            : item.kind === "user_preference"
              ? "Your direction"
              : item.category === "name"
                ? "Signature"
                : item.category === "project"
                  ? "Project experience"
                  : item.category === "employment"
                    ? "Work experience"
                    : item.category === "skill"
                      ? "Technical skills"
                      : "Your background";
    const sources = entries.flatMap((entry) =>
      entry.source_evidence
        ? [entry.source_evidence as Evidence]
        : Array.isArray(entry.sources)
          ? (entry.sources as Evidence[])
          : [],
    );
    return {
      key,
      label,
      claims: [
        ...new Set(
          entries.map((entry) =>
            String(entry.claim || entry.value || entry.text || ""),
          ),
        ),
      ],
      sources: [
        ...new Map(sources.map((source) => [source.url, source])).values(),
      ],
      excerpt: [
        ...new Set(
          entries
            .map((entry) => String(entry.evidence || entry.value || ""))
            .filter(Boolean),
        ),
      ].join("\n\n"),
    };
  });
}

interface Editor {
  id: string;
  version: number;
  subject: string;
  body: string;
  baseSubject: string;
  baseBody: string;
}
interface SendBody {
  expected_version: number;
  recipient: string;
  idempotency_key: string;
  retry_of?: string;
}
function fromDraft(draft: Draft): Editor {
  return {
    id: draft.id,
    version: draft.version,
    subject: draft.subject,
    body: draft.body,
    baseSubject: draft.subject,
    baseBody: draft.body,
  };
}

function Composer({
  id,
  expanded,
  onToggleExpanded,
}: {
  id: string;
  expanded: boolean;
  onToggleExpanded?: () => void;
}) {
  const { policy, refresh, notify } = useApp();
  const client = useQueryClient();
  const navigate = useNavigate();
  const query = useQuery({
    queryKey: ["draft", id],
    queryFn: () => request<Draft>(`/api/drafts/${id}`),
    refetchInterval: (q) =>
      q.state.data?.last_send_status === "sending" ? 1500 : false,
  });
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [historyVersion, setHistoryVersion] = useState<number | null>(null);
  const [review, setReview] = useState<{
    draft: Draft;
    policy: SendPolicy;
  } | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [reloadConfirm, setReloadConfirm] = useState(false);
  const [result, setResult] = useState<Attempt | null>(null);
  const [resultOpen, setResultOpen] = useState(false);
  const [pendingSend, setPendingSend] = useState<SendBody | null>(() => {
    try {
      return JSON.parse(
        sessionStorage.getItem(`proofr.pending.${id}`) || "null",
      );
    } catch {
      return null;
    }
  });
  const dirty =
    !!editor &&
    (editor.subject !== editor.baseSubject || editor.body !== editor.baseBody);
  const draft = query.data;
  const lastAttempt = useQuery({
    queryKey: ["attempt", draft?.last_send_attempt_id],
    queryFn: () =>
      request<Attempt>(`/api/send-attempts/${draft!.last_send_attempt_id}`),
    enabled: !!draft?.last_send_attempt_id,
    refetchInterval: (q) => (q.state.data?.status === "sending" ? 1500 : false),
  });
  useEffect(() => {
    if (!draft) return;
    if (!editor) {
      let local: Editor | null = null;
      try {
        local = JSON.parse(
          sessionStorage.getItem(`proofr.edit.${id}`) || "null",
        );
      } catch {
        /* Use the saved version when no draft can be recovered. */
      }
      setEditor(local?.id === id ? local : fromDraft(draft));
      if (local && local.version !== draft.version) setConflict(true);
    } else if (draft.version !== editor.version) {
      if (!dirty) setEditor(fromDraft(draft));
      else setConflict(true);
    }
  }, [draft?.id, draft?.version]);
  useEffect(() => {
    if (editor && dirty)
      sessionStorage.setItem(`proofr.edit.${id}`, JSON.stringify(editor));
    else if (editor) sessionStorage.removeItem(`proofr.edit.${id}`);
  }, [editor, dirty, id]);
  useEffect(() => {
    if (lastAttempt.data && result?.id === lastAttempt.data.id)
      setResult(lastAttempt.data);
  }, [lastAttempt.data]);
  const updateDraft = async (value: Draft) => {
    setEditor(fromDraft(value));
    setConflict(false);
    client.setQueryData(["draft", id], value);
    await refresh();
  };
  const save = async () => {
    if (!editor || !draft || !dirty) return;
    if (!editor.subject.trim() || !editor.body.trim()) {
      setError("Add a subject and a message before saving.");
      return;
    }
    setBusy("save");
    setError("");
    try {
      await updateDraft(
        await request<Draft>(`/api/drafts/${id}`, {
          method: "PUT",
          body: {
            expected_version: editor.version,
            subject: editor.subject,
            body: editor.body,
          },
        }),
      );
      notify("Your edits are saved.");
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.status === 409) {
        setConflict(true);
        void query.refetch();
      }
    } finally {
      setBusy("");
    }
  };
  const regenerate = async () => {
    if (!draft || dirty) return;
    setBusy("regenerate");
    setError("");
    try {
      await updateDraft(
        await request<Draft>(`/api/drafts/${id}/regenerate`, {
          method: "POST",
          body: { expected_version: draft.version },
        }),
      );
      notify("A new draft version is ready for review.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const openReview = async () => {
    if (!draft || dirty) return;
    setBusy("review");
    setError("");
    try {
      const [latest, destination] = await Promise.all([
        request<Draft>(`/api/drafts/${id}`),
        request<SendPolicy>("/api/send-policy"),
      ]);
      client.setQueryData(["draft", id], latest);
      client.setQueryData(["policy"], destination);
      if (latest.stale)
        throw new ApiError(
          409,
          "Refresh this draft from your current background before reviewing.",
        );
      setAcknowledged(false);
      setReview({ draft: latest, policy: destination });
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const approve = async () => {
    if (!review || !acknowledged) return;
    setBusy("approve");
    setError("");
    try {
      await request(`/api/drafts/${id}/approve`, {
        method: "POST",
        body: {
          expected_version: review.draft.version,
          reviewed: true,
          expected_recipient: review.policy.recipient,
          expected_mode: review.policy.mode,
          expected_sender: review.policy.sender,
        },
      });
      setReview(null);
      await refresh();
      notify(
        `Version ${review.draft.version} approved. Nothing has been sent.`,
      );
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const dispatch = async (retryOf?: string) => {
    if (!draft || !policy) return;
    const body = pendingSend || {
      expected_version: draft.version,
      recipient: draft.approval?.recipient || policy.recipient,
      idempotency_key: crypto.randomUUID(),
      ...(retryOf ? { retry_of: retryOf } : {}),
    };
    sessionStorage.setItem(`proofr.pending.${id}`, JSON.stringify(body));
    setPendingSend(body);
    setBusy("send");
    setError("");
    try {
      const attempt = await request<Attempt>(`/api/drafts/${id}/test-send`, {
        method: "POST",
        body,
      });
      setPendingSend(null);
      sessionStorage.removeItem(`proofr.pending.${id}`);
      setResult(attempt);
      notify("");
      setResultOpen(true);
      client.setQueryData(["attempt", attempt.id], attempt);
      await refresh();
    } catch (e) {
      setError(errorMessage(e));
      if (e instanceof ApiError && e.status < 500) {
        setPendingSend(null);
        sessionStorage.removeItem(`proofr.pending.${id}`);
      }
      void query.refetch();
    } finally {
      setBusy("");
    }
  };
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "s") {
        event.preventDefault();
        if (!busy && dirty) void save();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, [dirty, editor, busy]);
  if (query.isLoading || (!editor && !query.isError))
    return <Loading rows={5} label="Opening your draft" />;
  if (query.isError || !draft || !editor)
    return (
      <ErrorNotice
        message={errorMessage(query.error)}
        retry={() => void query.refetch()}
      />
    );
  const version =
    draft.history.find((v) => v.version === historyVersion) ||
    draft.history[draft.history.length - 1];
  return (
    <>
      <UnsavedGuard
        dirty={dirty}
        onDiscard={() => sessionStorage.removeItem(`proofr.edit.${id}`)}
      />
      <div className="composer-toolbar">
        <Link className="quiet-link back-to-drafts" to="/drafts">
          <ArrowLeft size={16} />
          Drafts
        </Link>
        <div>
          <div className="composer-focus-person">
            <strong>
              <span className="composer-for-label">Draft for</span>{" "}
              {draft.founder_snapshot.name}
            </strong>
            <span>
              {draft.founder_snapshot.role} at {draft.startup_snapshot.name}
            </span>
          </div>
          <span className="composer-context">
            {draft.startup_snapshot.name}
          </span>
        </div>
        <div className="composer-toolbar-actions">
          <span className="meta composer-version">Version {draft.version}</span>
          <span className="composer-focus-status">
            <Status icon={stateIcon(draftState(draft))}>
              {draftState(draft)}
            </Status>
          </span>
          {onToggleExpanded && (
            <IconButton
              label={expanded ? "Restore split view" : "Expand draft composer"}
              onClick={onToggleExpanded}
            >
              {expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}
            </IconButton>
          )}
          <IconButton
            label="Version history"
            onClick={() => {
              setHistoryVersion(draft.version);
              setHistoryOpen(true);
            }}
          >
            <History size={17} />
          </IconButton>
          <IconButton
            label={evidenceOpen ? "Close evidence" : "Show evidence"}
            aria-pressed={evidenceOpen}
            onClick={() => setEvidenceOpen(!evidenceOpen)}
          >
            {evidenceOpen ? (
              <PanelRightClose size={17} />
            ) : (
              <PanelRightOpen size={17} />
            )}
          </IconButton>
        </div>
      </div>
      <div className="composer-title">
        <Avatar name={draft.founder_snapshot.name} />
        <div>
          <h2>{draft.founder_snapshot.name}</h2>
          <p>
            {draft.founder_snapshot.role} at {draft.startup_snapshot.name}
          </p>
        </div>
        <Status icon={stateIcon(draftState(draft))}>{draftState(draft)}</Status>
      </div>
      <div className="test-destination">
        <Inbox size={15} />
        <span>Actual test destination</span>
        <strong>{policy?.recipient || "Loading destination"}</strong>
        <span className="destination-mode">
          {policy?.mode === "smtp" ? "Self-test email" : "Local capture"}
        </span>
      </div>
      {draft.stale && (
        <Notice title="This draft needs a refresh">
          Your background or its sources changed. Regenerate from the current
          facts before reviewing again.
          {dirty && (
            <Button onClick={() => setReloadConfirm(true)}>
              Load saved version first
            </Button>
          )}
        </Notice>
      )}
      {draft.warnings.some((warning) =>
        warning.startsWith("Add background detail:"),
      ) && (
        <Notice title="Give this introduction a concrete example">
          Add a sentence about what you built or achieved in{" "}
          <Link to="/background">your background</Link>, then regenerate the
          draft.
        </Notice>
      )}
      {draft.approved && !draft.last_send_status && !dirty && (
        <div className="approved-banner">
          <ShieldCheck size={17} />
          <span>
            Version {draft.version} approved. Your message is ready for a
            separate test.
          </span>
          <Button
            variant="quiet"
            onClick={async () => {
              try {
                await request(`/api/drafts/${id}/revoke`, {
                  method: "POST",
                  body: { expected_version: draft.version },
                });
                await refresh();
                notify("Approval revoked.");
              } catch (e) {
                setError(errorMessage(e));
              }
            }}
          >
            Revoke
          </Button>
        </div>
      )}
      <div
        className={`composer-body-layout ${evidenceOpen ? "evidence-visible" : ""}`}
      >
        <div className="message-editor">
          <div className="subject-field">
            <label htmlFor="email-subject">Subject</label>
            <input
              id="email-subject"
              value={editor.subject}
              maxLength={160}
              onChange={(event) =>
                setEditor({ ...editor, subject: event.target.value })
              }
              disabled={!!busy}
            />
          </div>
          <label className="sr-only" htmlFor="email-body">
            Email body
          </label>
          <textarea
            id="email-body"
            className="email-body"
            maxLength={5000}
            value={editor.body}
            onChange={(event) =>
              setEditor({ ...editor, body: event.target.value })
            }
            disabled={!!busy}
          />
          <div className="editor-metadata">
            <Status
              icon={
                busy === "save" ? (
                  <RefreshCw size={13} className="spinner" />
                ) : dirty ? (
                  <FileText size={13} />
                ) : (
                  <Check size={13} />
                )
              }
            >
              {busy === "save"
                ? "Saving changes"
                : dirty
                  ? "Unsaved changes"
                  : "Saved"}
            </Status>
            <span>
              {editor.body.trim().split(/\s+/).filter(Boolean).length} words
            </span>
          </div>
        </div>
        {evidenceOpen && (
          <aside className="evidence-panel">
            <h3>Why this draft says this</h3>
            <p className="meta">
              Confirmed facts and researched information used to prepare this
              version.
            </p>
            {groupedDraftEvidence(draft.evidence).map((group) => (
              <div className="evidence-item" key={group.key}>
                <span className="connection-label">{group.label}</span>
                {group.claims.map((claim) => (
                  <p key={claim}>{claim}</p>
                ))}
                {group.sources.length ? (
                  group.sources.map((source) => (
                    <Source key={source.url} evidence={source} label="Source" />
                  ))
                ) : (
                  <Source
                    label="Confirmed statements"
                    excerpt={group.excerpt}
                  />
                )}
              </div>
            ))}
            {draft.method === "manual_edit" && (
              <Notice>
                Your edits are saved. Review any new claims before approving.
                Original evidence is context for this version.
              </Notice>
            )}
          </aside>
        )}
      </div>
      {error && <ErrorNotice message={error} />}
      {conflict && (
        <Notice title="Another saved version is available">
          Your local text has been preserved. Copy it or load the latest saved
          version before continuing.
          <div className="button-row">
            <Button
              onClick={() =>
                void navigator.clipboard
                  .writeText(`${editor.subject}\n\n${editor.body}`)
                  .then(() => notify("Your local text was copied."))
                  .catch(() =>
                    notify(
                      "Could not copy. Select and copy your text manually.",
                    ),
                  )
              }
            >
              <Copy size={14} />
              Copy my text
            </Button>
            <Button onClick={() => setReloadConfirm(true)}>
              Load saved version
            </Button>
          </div>
        </Notice>
      )}
      {pendingSend && (
        <Notice title="The test outcome has not been confirmed">
          Check the result using the same request. This will not create another
          send.
          <Button busy={busy === "send"} onClick={() => void dispatch()}>
            Check test result
          </Button>
        </Notice>
      )}
      <footer className="composer-footer">
        <div className="composer-secondary">
          <Button
            busy={busy === "save"}
            disabled={!dirty || !!busy || draft.stale}
            onClick={() => void save()}
          >
            Save changes
          </Button>
          <Button
            variant="quiet"
            busy={busy === "regenerate"}
            disabled={dirty || !!busy}
            onClick={() => void regenerate()}
          >
            <RefreshCw size={15} />
            Regenerate
          </Button>
        </div>
        {draft.last_send_status && lastAttempt.data && !dirty ? (
          <Button
            variant="primary"
            onClick={() => {
              setResult(lastAttempt.data!);
              setResultOpen(true);
            }}
          >
            {draft.last_send_status === "captured"
              ? "View capture"
              : "View test outcome"}
            <ArrowRight size={16} />
          </Button>
        ) : draft.approved && !dirty ? (
          <Button
            variant="primary"
            busy={busy === "send"}
            disabled={!draft.sending_enabled || !!busy || !!pendingSend}
            onClick={() => void dispatch()}
          >
            <Inbox size={16} />
            {policy?.mode === "smtp"
              ? "Send test to myself"
              : "Capture preview"}
          </Button>
        ) : (
          <Button
            variant="primary"
            busy={busy === "review"}
            disabled={dirty || !!busy || draft.stale}
            onClick={() => void openReview()}
          >
            Review message
            <ArrowRight size={16} />
          </Button>
        )}
      </footer>
      <div className="composer-help">
        {dirty
          ? "Save your changes before reviewing this version."
          : draft.method !== "manual_edit" &&
              draft.body.includes("A little about my background:")
            ? "Use Regenerate to rewrite this older draft with a more specific background example."
            : "Approval and capture are separate actions. No founder receives an assignment test."}
      </div>
      <Modal
        open={!!review}
        onOpenChange={(open) => {
          if (!open && busy !== "approve") setReview(null);
        }}
        title="Review before you test"
        description="Read the full message and check its actual destination."
        wide
        footer={
          <>
            <Button
              onClick={() => setReview(null)}
              disabled={busy === "approve"}
            >
              Back to editing
            </Button>
            <Button
              variant="primary"
              busy={busy === "approve"}
              disabled={!acknowledged || !review?.policy.ready}
              onClick={() => void approve()}
            >
              Approve version {review?.draft.version}
              <Check size={16} />
            </Button>
          </>
        }
      >
        {review && (
          <>
            <div className="review-context">
              <span>Founder context</span>
              <strong>
                {review.draft.founder_snapshot.name} at{" "}
                {review.draft.startup_snapshot.name}
              </strong>
              <span>Actual destination</span>
              <strong>{review.policy.recipient}</strong>
              <span>Test method</span>
              <strong>
                {review.policy.mode === "capture"
                  ? "Local capture. No email is delivered."
                  : "Self-test email to your configured address."}
              </strong>
            </div>
            <div className="message-preview">
              <h3>{review.draft.subject}</h3>
              <div>{review.draft.body}</div>
            </div>
            <label className="check-row">
              <input
                type="checkbox"
                checked={acknowledged}
                onChange={(event) => setAcknowledged(event.target.checked)}
              />
              <span>I reviewed this message and its destination.</span>
            </label>
            <p className="meta">
              Changing this draft or its sources will require another review.
              Approval does not capture or send the message.
            </p>
            {!review.policy.ready && (
              <Notice>
                Test sending is not configured. Check the test sending section
                in Settings.
              </Notice>
            )}
            {error && <ErrorNotice message={error} />}
          </>
        )}
      </Modal>
      <Modal
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        title="Version history"
        description="Every generated and saved version stays available."
        sheet
      >
        <div className="history-list">
          {[...draft.history].reverse().map((item) => (
            <button
              type="button"
              key={item.version}
              className={version?.version === item.version ? "selected" : ""}
              onClick={() => setHistoryVersion(item.version)}
            >
              <span>
                <strong>Version {item.version}</strong>
                <span>
                  {item.method === "manual_edit"
                    ? "Edited by you"
                    : item.version === 1
                      ? "Generated"
                      : "Regenerated"}
                </span>
              </span>
              <span>
                {item.version === draft.version
                  ? "Current version"
                  : time(item.created_at)}
              </span>
            </button>
          ))}
        </div>
        {version && (
          <div className="history-preview message-preview">
            <h3>{version.subject}</h3>
            <div>{version.body}</div>
          </div>
        )}
        <Button onClick={() => setHistoryOpen(false)}>
          <ArrowLeft size={15} />
          Back to current draft
        </Button>
      </Modal>
      <Modal
        open={reloadConfirm}
        onOpenChange={setReloadConfirm}
        title="Load the saved version?"
        description="This replaces the local text in your editor."
        footer={
          <>
            <Button onClick={() => setReloadConfirm(false)}>
              Keep my text
            </Button>
            <Button
              variant="primary"
              onClick={async () => {
                const value = await query.refetch();
                if (value.data) {
                  setEditor(fromDraft(value.data));
                  setConflict(false);
                  setError("");
                  setReloadConfirm(false);
                }
              }}
            >
              Load saved version
            </Button>
          </>
        }
      >
        <p>Copy your local changes first if you want to keep them.</p>
      </Modal>
      <ResultModal
        attempt={result}
        open={resultOpen}
        onOpenChange={setResultOpen}
        body={
          draft.history.find((v) => v.version === result?.version)?.body ||
          draft.body
        }
        onRetry={(attemptId) => {
          setResultOpen(false);
          void dispatch(attemptId);
        }}
        onOutreach={() => {
          setResultOpen(false);
          navigate(`/outreach/${draft.founder_id}`);
        }}
      />
    </>
  );
}

export function ResultModal({
  attempt,
  open,
  onOpenChange,
  body,
  onRetry,
  onOutreach,
}: {
  attempt: Attempt | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  body?: string;
  onRetry?: (id: string) => void;
  onOutreach: () => void;
}) {
  const [messageOpen, setMessageOpen] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setMessageOpen(false);
    setError("");
  }, [attempt?.id]);
  if (!attempt) return null;
  const title = {
    captured: "Preview captured",
    smtp_accepted: "Test email accepted",
    failed: "The test needs your attention",
    unknown: "Outcome unknown",
    sending: "Your test is in progress",
  }[attempt.status];
  const description = {
    captured: "No email was delivered.",
    smtp_accepted:
      "Your mail server accepted the message. Inbox delivery is unconfirmed.",
    failed:
      "The test was not accepted. Review the details before trying again.",
    unknown:
      "The connection ended before the outcome was confirmed. Check your inbox before taking another action.",
    sending:
      "The outcome is still being recorded. This version will not be submitted again.",
  }[attempt.status];
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title={title}
      description={description}
      footer={
        <>
          <Button onClick={() => onOpenChange(false)}>Back to draft</Button>
          {attempt.status === "failed" && onRetry ? (
            <Button variant="primary" onClick={() => onRetry(attempt.id)}>
              Retry this test
            </Button>
          ) : (
            <Button variant="primary" onClick={onOutreach}>
              View outreach
              <ArrowRight size={16} />
            </Button>
          )}
        </>
      }
    >
      <div className="result-summary">
        <span className="result-symbol">
          {attempt.status === "captured" ||
          attempt.status === "smtp_accepted" ? (
            <Inbox size={25} />
          ) : (
            <Clock size={25} />
          )}
        </span>
        <div>
          <span className="meta">Actual test destination</span>
          <strong>{attempt.recipient}</strong>
          <span className="meta">
            Version {attempt.version} Â· {time(attempt.updated_at)}
          </span>
        </div>
      </div>
      <p className="meta">{attempt.detail}</p>
      {attempt.status === "unknown" && (
        <Notice>
          No retry is available for this version. Check your own mailbox before
          taking another action.
        </Notice>
      )}
      <div className="button-row">
        <Button onClick={() => setMessageOpen(!messageOpen)}>
          <FileText size={15} />
          {messageOpen ? "Hide message" : "View message"}
        </Button>
        <Button
          onClick={() =>
            void download(attempt.message_url, "proofr-preview.eml").catch(
              (e) => setError(errorMessage(e)),
            )
          }
        >
          <Download size={15} />
          Download email
        </Button>
      </div>
      {messageOpen && (
        <div className="message-preview result-message">
          <h3>{attempt.subject}</h3>
          <div>
            {body ||
              "Open the corresponding draft version to read this message."}
          </div>
        </div>
      )}
      {error && <ErrorNotice message={error} />}
    </Modal>
  );
}
