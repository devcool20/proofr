import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Compass,
  FileText,
  Inbox,
  Info,
  RefreshCw,
  User,
  X,
} from "lucide-react";
import { request } from "../api";
import { useApp } from "../context";
import {
  Avatar,
  Button,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Logo,
  PageLines,
  Modal,
  Notice,
  ScoreBreakdown,
  Source,
  Status,
  useTitle,
} from "../ui";
import { FounderRows } from "./Discover";
import type { Match, Preview } from "../types";

const states = [
  { id: "normal", label: "Ready" },
  { id: "loading", label: "Loading" },
  { id: "empty", label: "Empty" },
  { id: "error", label: "Network error" },
  { id: "filter-empty", label: "No filter results" },
  { id: "fallback", label: "Basic extraction" },
  { id: "stale", label: "Needs refresh" },
  { id: "conflict", label: "Save conflict" },
  { id: "session", label: "Session unavailable" },
  { id: "rate-limit", label: "Rate limit" },
  { id: "unknown", label: "Outcome unknown" },
  { id: "revoked", label: "Approval revoked" },
];

export function ReviewBoard() {
  useTitle("Interface review");
  const [params, setParams] = useSearchParams();
  const screen = params.get("screen") || "discover";
  const state = params.get("state") || "normal";
  const { catalog } = useApp();
  const preview = useQuery({
    queryKey: ["preview"],
    queryFn: () => request<Preview>("/api/demo/preview", { public: true }),
  });
  const [selected, setSelected] = useState<Match | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [ack, setAck] = useState(false);
  const [approved, setApproved] = useState(false);
  const [captured, setCaptured] = useState(false);
  const [resultOpen, setResultOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const change = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    next.set(key, value);
    setParams(next);
    setSelected(null);
  };
  return (
    <div className="review-board">
      <PageLines />
      <header className="review-board-header capsule-bar chrome">
        <Link to="/" className="brand-link">
          <Logo />
        </Link>
        <Link className="button secondary" to="/discover">
          <ArrowLeft size={15} />
          Back to workspace
        </Link>
      </header>
      <main>
        <div className="review-board-intro">
          <h1>Interface review</h1>
          <p>
            Separate, reviewable states using the same components as the
            application.
          </p>
          <span className="meta">
            Illustrative interactions only. These controls do not change your
            background or send an email.
          </span>
        </div>
        <div className="review-controls">
          <div className="field">
            <label htmlFor="review-screen">Screen</label>
            <select
              id="review-screen"
              value={screen}
              onChange={(event) => change("screen", event.target.value)}
            >
              <option value="discover">Founder discovery</option>
              <option value="composer">Composer & approval</option>
              <option value="components">Components</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="review-state">State</label>
            <select
              id="review-state"
              value={state}
              onChange={(event) => change("state", event.target.value)}
            >
              {states.map((option) => (
                <option key={option.id} value={option.id}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
          <p>
            <Info size={15} />
            Preview controls live outside the product frame.
          </p>
        </div>
        <div className="review-frame">
          <aside className="review-frame-nav chrome">
            <Logo />
            <span className={screen === "discover" ? "active" : ""}>
              <Compass size={17} />
              Discover
            </span>
            <span className={screen === "composer" ? "active" : ""}>
              <FileText size={17} />
              Drafts
            </span>
            <span>
              <Inbox size={17} />
              Outreach
            </span>
            <span>
              <User size={17} />
              My background
            </span>
          </aside>
          <div className="review-frame-main">
            <div className="review-frame-toolbar capsule-bar chrome">
              <span>
                {screen === "discover"
                  ? "Discover"
                  : screen === "composer"
                    ? "Drafts"
                    : "Components"}
              </span>
              <Status icon={<Inbox size={13} />}>Capture only</Status>
            </div>
            <div className="review-frame-content">
              <ReviewState
                state={state}
                onRetry={() => change("state", "normal")}
              />
              {state !== "loading" &&
                state !== "empty" &&
                state !== "error" &&
                state !== "filter-empty" &&
                state !== "session" &&
                state !== "rate-limit" &&
                (screen === "discover" ? (
                  <>
                    <div className="page-heading">
                      <div>
                        <h2>People worth reaching out to</h2>
                        <p>
                          Ranked from an illustrative, confirmed background.
                        </p>
                      </div>
                    </div>
                    <div
                      className={`review-discovery ${selected ? "selected" : ""}`}
                    >
                      <div className="panel">
                        {preview.isLoading ? (
                          <Loading
                            label="Loading researched profiles"
                            rows={3}
                          />
                        ) : (
                          <FounderRows
                            matches={preview.data?.matches || []}
                            catalog={catalog}
                            selected={selected?.founder_id}
                            onSelect={setSelected}
                          />
                        )}
                      </div>
                      {selected && (
                        <aside className="panel review-inspector">
                          <div className="inspector-header">
                            <span className="meta">Founder profile</span>
                            <IconButton
                              label="Close review inspector"
                              onClick={() => setSelected(null)}
                            >
                              <X size={16} />
                            </IconButton>
                          </div>
                          <Avatar name={selected.name} />
                          <h3>{selected.name}</h3>
                          <p>
                            {selected.role} at {selected.company}
                          </p>
                          <p>
                            {
                              catalog.find((s) => s.id === selected.startup_id)
                                ?.description
                            }
                          </p>
                          <ScoreBreakdown match={selected} />
                          {catalog
                            .find((s) => s.id === selected.startup_id)
                            ?.founders[0].evidence.map((source) => (
                              <Source key={source.url} evidence={source} />
                            ))}
                          <Button
                            variant="primary"
                            onClick={() => change("screen", "composer")}
                          >
                            Prepare a draft
                            <ArrowRight size={15} />
                          </Button>
                        </aside>
                      )}
                    </div>
                  </>
                ) : screen === "composer" ? (
                  <div className="review-composer panel">
                    <div className="composer-title">
                      <Avatar name="Snehanshu Gandhi" />
                      <div>
                        <h2>Snehanshu Gandhi</h2>
                        <p>Founder at Kaagaz</p>
                      </div>
                      <Status icon={<FileText size={13} />}>
                        {captured
                          ? "Captured"
                          : approved
                            ? "Approved"
                            : "Needs review"}
                      </Status>
                    </div>
                    <div className="test-destination">
                      <Inbox size={15} />
                      <span>Actual test destination</span>
                      <strong>preview@proofr.invalid</strong>
                      <span>Local capture</span>
                    </div>
                    <div className="message-preview">
                      <h3>{preview.data?.draft.subject}</h3>
                      <div>{preview.data?.draft.body}</div>
                    </div>
                    <div className="composer-footer">
                      <Status icon={<Check size={13} />}>Saved</Status>
                      {captured ? (
                        <Button
                          variant="primary"
                          onClick={() => setResultOpen(true)}
                        >
                          View capture
                        </Button>
                      ) : approved ? (
                        <Button
                          variant="primary"
                          onClick={() => {
                            setCaptured(true);
                            setResultOpen(true);
                          }}
                        >
                          <Inbox size={15} />
                          Capture preview
                        </Button>
                      ) : (
                        <Button
                          variant="primary"
                          onClick={() => {
                            setAck(false);
                            setReviewOpen(true);
                          }}
                        >
                          Review message
                          <ArrowRight size={15} />
                        </Button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="component-board">
                    <section className="panel">
                      <h2>Buttons</h2>
                      <p className="meta">
                        Press feedback uses the same restrained motion
                        throughout.
                      </p>
                      <div className="button-row">
                        <Button
                          variant="primary"
                          onClick={() => setSaved(true)}
                        >
                          {saved ? (
                            <Check size={15} />
                          ) : (
                            <ArrowRight size={15} />
                          )}
                          {saved ? "Saved" : "Save changes"}
                        </Button>
                        <Button onClick={() => setSaved(false)}>
                          Secondary
                        </Button>
                        <Button variant="quiet">Quiet action</Button>
                        <Button disabled>Unavailable</Button>
                        <Button busy>Saving</Button>
                      </div>
                    </section>
                    <section className="panel">
                      <h2>Fields & selection</h2>
                      <div className="field">
                        <label htmlFor="sample-input">Your question</label>
                        <input
                          id="sample-input"
                          placeholder="What would you like to ask?"
                        />
                      </div>
                      <label className="check-row">
                        <input type="checkbox" />I reviewed this message and its
                        destination.
                      </label>
                      <div className="button-row">
                        <Status>Saved</Status>
                        <Status icon={<Info size={13} />}>Needs review</Status>
                        <Status icon={<Clock size={13} />}>
                          Outcome unknown
                        </Status>
                      </div>
                    </section>
                    <section className="panel">
                      <h2>Source disclosure</h2>
                      <p>Real source details from the researched dataset.</p>
                      {preview.data?.draft.startup_snapshot.evidence.map(
                        (source) => (
                          <Source
                            key={source.url}
                            evidence={source}
                            label="Company source"
                          />
                        ),
                      )}
                    </section>
                  </div>
                ))}
            </div>
          </div>
        </div>
        <p className="review-footnote">
          Use the live workspace for persisted drafts, exact-version approval
          and actual capture records. This board keeps visual states isolated
          for review.
        </p>
      </main>
      <Modal
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        title="Review before you test"
        description="Illustrative approval transition. Nothing is dispatched by approving."
        wide
        footer={
          <>
            <Button onClick={() => setReviewOpen(false)}>
              Back to editing
            </Button>
            <Button
              variant="primary"
              disabled={!ack}
              onClick={() => {
                setApproved(true);
                setReviewOpen(false);
              }}
            >
              Approve version 1<Check size={15} />
            </Button>
          </>
        }
      >
        <div className="test-destination">
          <Inbox size={15} />
          Actual destination<strong>preview@proofr.invalid</strong>
        </div>
        <div className="message-preview">
          <h3>{preview.data?.draft.subject}</h3>
          <div>{preview.data?.draft.body}</div>
        </div>
        <label className="check-row">
          <input
            type="checkbox"
            checked={ack}
            onChange={(event) => setAck(event.target.checked)}
          />
          I reviewed this message and its destination.
        </label>
      </Modal>
      <Modal
        open={resultOpen}
        onOpenChange={setResultOpen}
        title="Preview captured"
        description="Illustrative captured state. No email was delivered."
        footer={
          <Button variant="primary" onClick={() => setResultOpen(false)}>
            Back to preview
          </Button>
        }
      >
        <div className="result-summary">
          <Inbox size={24} />
          <strong>preview@proofr.invalid</strong>
        </div>
        <div className="message-preview">
          <h3>{preview.data?.draft.subject}</h3>
          <div>{preview.data?.draft.body}</div>
        </div>
      </Modal>
    </div>
  );
}

function ReviewState({
  state,
  onRetry,
}: {
  state: string;
  onRetry: () => void;
}) {
  if (state === "loading")
    return (
      <div className="panel">
        <Loading rows={6} label="Finding relevant founders" />
      </div>
    );
  if (state === "empty")
    return (
      <Empty
        title="Your next introduction starts here"
        action={
          <Button onClick={onRetry}>
            Discover founders
            <ArrowRight size={15} />
          </Button>
        }
      >
        Add a few confirmed facts or explore the illustrative background to get
        started.
      </Empty>
    );
  if (state === "filter-empty")
    return (
      <Empty
        icon={<Compass size={27} />}
        title="No people match these filters"
        action={<Button onClick={onRetry}>Clear filters</Button>}
      >
        Try a different name, sector or location. Your background stays as it
        is.
      </Empty>
    );
  if (state === "error")
    return (
      <ErrorNotice
        message="We could not connect. Your saved work is still here. Check your connection and try again."
        retry={onRetry}
      />
    );
  if (state === "session")
    return (
      <Empty
        title="This session is unavailable"
        action={<Button onClick={onRetry}>Start with a new background</Button>}
      >
        Use your private recovery code in the original browser, or begin again
        with a new session.
      </Empty>
    );
  if (state === "rate-limit")
    return (
      <Notice title="You have reached the current request limit">
        Your work is saved. Please try again later.
      </Notice>
    );
  if (state === "fallback")
    return (
      <Notice title="Basic extraction used">
        Your background was read without the local model. You can review,
        correct and add facts as usual.
      </Notice>
    );
  if (state === "stale")
    return (
      <Notice title="This draft needs a refresh">
        Your background or its sources changed. Prepare a new version and review
        it again.
        <Button onClick={onRetry}>
          <RefreshCw size={14} />
          Regenerate draft
        </Button>
      </Notice>
    );
  if (state === "conflict")
    return (
      <Notice title="Another saved version is available">
        Your local text has been preserved. Copy it before loading the saved
        version.<Button onClick={onRetry}>Keep editing</Button>
      </Notice>
    );
  if (state === "unknown")
    return (
      <Notice title="Outcome unknown">
        The connection ended before the outcome was confirmed. Check your own
        inbox before taking another action. No retry is available for this
        version.
      </Notice>
    );
  if (state === "revoked")
    return (
      <Notice title="Approval revoked">
        Nothing further will be sent from this approval. Review the current
        message before another test.
      </Notice>
    );
  return null;
}
