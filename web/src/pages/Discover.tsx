import { useEffect, useRef, useState } from "react";
import {
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Bookmark,
  Check,
  Compass,
  FileText,
  MapPin,
  Maximize2,
  RotateCcw,
  Search,
  SlidersHorizontal,
  User,
  X,
} from "lucide-react";
import { useApp } from "../context";
import { allItems, errorMessage, request } from "../api";
import {
  Avatar,
  Button,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Menu,
  Modal,
  Score,
  ScoreBreakdown,
  Source,
  Status,
  sectorLabel,
  useTitle,
} from "../ui";
import type {
  Draft,
  Founder,
  Match,
  MatchPage,
  Outreach,
  Reason,
  Research,
  Startup,
} from "../types";

function reasonCopy(reason: Reason, match: Match) {
  if (reason.kind === "shared_background")
    return {
      label:
        reason.category === "education"
          ? "Shared education"
          : "Shared past employer",
      text: reason.shared_value || reason.text,
    };
  if (reason.profile_reference === "preferences.sectors")
    return {
      label: "Sector interest",
      text: `You are interested in ${sectorLabel(match.sector)} products.`,
    };
  if (reason.profile_reference === "preferences.locations")
    return {
      label: "Company location",
      text: `${match.company} is listed in ${match.location}, one of your preferred locations.`,
    };
  const capability = reason.text.match(
    /^Your (.+?) experience may be relevant/,
  );
  const skill = capability?.[1] === "api" ? "API" : capability?.[1];
  return {
    label: "Product relevance",
    text: skill
      ? `Your ${skill} experience could be relevant to this ${sectorLabel(match.sector)} product.`
      : reason.text,
  };
}

function groupedReasons(match: Match) {
  const groups = new Map<string, Reason[]>();
  for (const reason of match.reasons) {
    const key =
      reason.kind === "shared_background"
        ? `shared-${reason.category}`
        : reason.user_fact
          ? "product"
          : reason.profile_reference;
    groups.set(key, [...(groups.get(key) || []), reason]);
  }
  return [...groups]
    .sort(
      ([a], [b]) =>
        Number(b.startsWith("shared")) - Number(a.startsWith("shared")),
    )
    .map(([key, reasons]) => {
      const copy = reasonCopy(reasons[0], match);
      if (key === "product") {
        const capabilities = [
          ...new Set(
            reasons
              .map((reason) => reason.text.match(/^Your (.+?) experience/)?.[1])
              .filter(Boolean),
          ),
        ].map((value) => (value === "api" ? "API" : value));
        const list =
          capabilities.length > 1
            ? `${capabilities.slice(0, -1).join(", ")} and ${capabilities.at(-1)}`
            : capabilities[0] || "confirmed technical";
        copy.text = `Your ${list} experience could be relevant to this ${sectorLabel(match.sector)} product.`;
      }
      const sources = [
        ...new Set(reasons.map((reason) => reason.source_evidence.url)),
      ].map((url) => ({
        evidence: reasons.find((reason) => reason.source_evidence.url === url)!
          .source_evidence,
        excerpt: [
          ...new Set(
            reasons
              .filter((reason) => reason.source_evidence.url === url)
              .flatMap((reason) =>
                reason.user_fact ? [reason.user_fact.value] : [],
              ),
          ),
        ].join("\n\n"),
      }));
      return {
        key,
        ...copy,
        shared: reasons[0].kind === "shared_background",
        sources,
      };
    });
}

export function useSmallScreen(mediaQuery = "(max-width: 1050px)") {
  const [small, setSmall] = useState(
    () => window.matchMedia(mediaQuery).matches,
  );
  useEffect(() => {
    const query = window.matchMedia(mediaQuery);
    const changed = () => setSmall(query.matches);
    query.addEventListener("change", changed);
    return () => query.removeEventListener("change", changed);
  }, [mediaQuery]);
  return small;
}

export function relevance(match: Match, startup?: Startup) {
  if (match.shared_connections.length)
    return {
      label:
        match.shared_connections[0].category === "education"
          ? "Shared education"
          : "Shared past employer",
      text: match.shared_connections[0].text
        .replace(/^Shared (education|past employer): /, "")
        .replace(/\.$/, ""),
      detail: startup?.description || `${sectorLabel(match.sector)} products`,
    };
  if (!match.reasons.length)
    return {
      label: "Research option",
      text: "No evidenced match signals yet.",
      detail:
        startup?.description ||
        "Explore the researched background before deciding.",
    };
  return {
    label: "Relevant product area",
    text: startup?.description || `${sectorLabel(match.sector)} products`,
    detail: match.components.sector
      ? `Matches your interest in ${sectorLabel(match.sector)}.`
      : match.components.skills_product
        ? "Your confirmed skills may be relevant to this product."
        : `Matches your location preference: ${match.location}.`,
  };
}

export function FounderRows({
  matches,
  catalog,
  selected,
  onSelect,
  onDismiss,
}: {
  matches: Match[];
  catalog: Startup[];
  selected?: string | null;
  onSelect: (match: Match) => void;
  onDismiss?: (match: Match) => void;
}) {
  return (
    <>
      <div className="founder-column-head" aria-hidden="true">
        <span>Person</span>
        <span>Company</span>
        <span>Why this person</span>
        <span>Relevance</span>
      </div>
      <ul className="founder-list" aria-label="Founder recommendations">
        {matches.map((match) => {
          const reason = relevance(
            match,
            catalog.find((s) => s.id === match.startup_id),
          );
          return (
            <li
              className={`founder-row ${selected === match.founder_id ? "selected" : ""}`}
              key={match.founder_id}
            >
              <button
                type="button"
                className="founder-select"
                aria-expanded={selected === match.founder_id}
                aria-controls={
                  selected === match.founder_id
                    ? "founder-inspector"
                    : undefined
                }
                onClick={() => onSelect(match)}
              >
                <div className="founder-identity">
                  <Avatar name={match.name} />
                  <div>
                    <strong>{match.name}</strong>
                    <span>{match.role}</span>
                  </div>
                </div>
                <div className="founder-company">
                  <strong>{match.company}</strong>
                  <span>{match.location}</span>
                </div>
                <div className="founder-reason">
                  <span
                    className={`connection-label ${match.shared_connections.length ? "shared" : ""}`}
                  >
                    {reason.label}
                  </span>
                  <p>{reason.text}</p>
                  <span className="reason-detail">{reason.detail}</span>
                </div>
                <Score match={match} />
              </button>
              {onDismiss && (
                <div className="row-actions">
                  <Menu
                    label={`Options for ${match.name}`}
                    items={[
                      {
                        label: match.dismissed
                          ? "Restore person"
                          : "Dismiss person",
                        icon: match.dismissed ? (
                          <RotateCcw size={15} />
                        ) : (
                          <X size={15} />
                        ),
                        onSelect: () => onDismiss(match),
                      },
                    ]}
                  />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

export function Discover() {
  useTitle("Discover");
  const { profile, catalog, refresh, notify } = useApp();
  const [params, setParams] = useSearchParams();
  const [error, setError] = useState("");
  const compactViewport = useSmallScreen(
    "(max-width: 1050px), (max-height: 820px)",
  );
  const [expanded, setExpanded] = useState(false);
  const small = compactViewport || expanded;
  const lastSelected = useRef<HTMLElement | null>(null);
  const sector = params.get("sector") || "";
  const location = params.get("location") || "";
  const dismissed = params.get("dismissed") === "true";
  const search = params.get("q") || "";
  const selectedId = params.get("founder");
  const query = useQuery({
    queryKey: [
      "matches",
      profile?.id,
      profile?.revision,
      sector,
      location,
      dismissed,
    ],
    queryFn: () =>
      request<MatchPage>(
        `/api/profiles/${profile!.id}/recommendations?limit=100&sector=${encodeURIComponent(sector)}&location=${encodeURIComponent(location)}&dismissed_only=${dismissed}`,
      ),
    enabled: !!profile,
    placeholderData: keepPreviousData,
  });
  const dispositions = useQuery({
    queryKey: ["dispositions", profile?.id],
    queryFn: () =>
      request<{ items: { founder_id: string; dismissed: boolean }[] }>(
        `/api/profiles/${profile!.id}/dispositions`,
      ),
    enabled: !!profile,
  });
  const matches = (query.data?.items || []).filter((m) =>
    `${m.name} ${m.company} ${m.location} ${m.reasons.map((r) => r.text).join(" ")}`
      .toLowerCase()
      .includes(search.toLowerCase()),
  );
  const selected = query.data?.items.find((m) => m.founder_id === selectedId);
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "founder") next.delete("founder");
    setParams(next, { replace: key === "q" });
  };
  const close = () => {
    update("founder", "");
    setExpanded(false);
    requestAnimationFrame(() => lastSelected.current?.focus());
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        selected &&
        !small &&
        !event.defaultPrevented &&
        !(event.target as HTMLElement).closest('[role="dialog"], [role="menu"]')
      )
        close();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [selectedId, small]);
  const dismiss = async (match: Match) => {
    try {
      setError("");
      await request(
        `/api/profiles/${profile!.id}/founders/${match.founder_id}/disposition`,
        { method: "PUT", body: { dismissed: !match.dismissed } },
      );
      if (selectedId === match.founder_id) close();
      await refresh();
      notify(
        match.dismissed
          ? "Person restored to Discover."
          : "Person moved to dismissed.",
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="page discover-page">
      <div className="page-heading">
        <div>
          <h1>People worth reaching out to</h1>
          <p>Ranked from your confirmed background.</p>
        </div>
        <span className="research-count">
          <Compass size={15} />
          {catalog.length} researched startups
        </span>
      </div>
      {profile?.illustrative && (
        <div className="illustrative-note">
          <User size={14} />
          <span>
            Exploring as <strong>Alex Kumar</strong>, an illustrative applicant.
          </span>
          <Link to="/onboarding/background">
            Use my background
            <ArrowRight size={13} />
          </Link>
        </div>
      )}
      <div className="discovery-tools">
        <div className="search-field">
          <Search size={17} />
          <label className="sr-only" htmlFor="founder-search">
            Search founders or companies
          </label>
          <input
            id="founder-search"
            type="search"
            value={search}
            onChange={(event) => update("q", event.target.value)}
            placeholder="Search people or companies"
          />
        </div>
        <label className="select-control">
          <SlidersHorizontal size={15} />
          <span className="sr-only">Sector</span>
          <select
            aria-label="Sector"
            value={sector}
            onChange={(event) => update("sector", event.target.value)}
          >
            <option value="">All sectors</option>
            {Array.from(new Set(catalog.map((s) => s.sector)))
              .sort()
              .map((s) => (
                <option value={s} key={s}>
                  {sectorLabel(s)}
                </option>
              ))}
          </select>
        </label>
        <label className="select-control">
          <MapPin size={15} />
          <span className="sr-only">Location</span>
          <select
            aria-label="Location"
            value={location}
            onChange={(event) => update("location", event.target.value)}
          >
            <option value="">All locations</option>
            {Array.from(new Set(catalog.map((s) => s.location)))
              .sort()
              .map((s) => (
                <option key={s}>{s}</option>
              ))}
          </select>
        </label>
        <Button
          variant="quiet"
          className={dismissed ? "selected-control" : ""}
          aria-pressed={dismissed}
          onClick={() => update("dismissed", dismissed ? "" : "true")}
        >
          {dismissed ? <RotateCcw size={15} /> : <X size={15} />}Dismissed
          <span className="count">
            {dispositions.data?.items.filter((d) => d.dismissed).length || 0}
          </span>
        </Button>
      </div>
      {error && <ErrorNotice message={error} />}
      <div
        className={`discover-layout ${selected && !small ? "has-inspector" : ""}`}
      >
        <section
          className="founder-panel panel"
          aria-label={dismissed ? "Dismissed founders" : "Recommended founders"}
        >
          {query.isLoading ? (
            <Loading label="Finding relevant founders" />
          ) : query.isError ? (
            <ErrorNotice
              message={errorMessage(query.error)}
              retry={() => void query.refetch()}
            />
          ) : matches.length ? (
            <FounderRows
              matches={matches}
              catalog={catalog}
              selected={selectedId}
              onSelect={(match) => {
                lastSelected.current = document.activeElement as HTMLElement;
                update("founder", match.founder_id);
              }}
              onDismiss={(match) => void dismiss(match)}
            />
          ) : (
            <Empty
              icon={<Compass size={27} />}
              title={
                dismissed
                  ? "No dismissed people here"
                  : search || sector || location
                    ? "No people match these filters"
                    : "No recommendations yet"
              }
              action={
                <Button onClick={() => setParams({})}>
                  {dismissed ? "Back to Discover" : "Clear filters"}
                  <ArrowRight size={15} />
                </Button>
              }
            >
              {dismissed
                ? "People you dismiss will be kept here, ready to restore whenever you want."
                : "Try a different company name, sector or location. Your background will stay as it is."}
            </Empty>
          )}
          <div className="list-footer">
            <span>
              {matches.length} {matches.length === 1 ? "person" : "people"}
              {query.isFetching && !query.isLoading ? " · Updating" : ""}
            </span>
            <span>Reasons first. Scores are a guide.</span>
          </div>
        </section>
        {selected && !small && (
          <aside
            id="founder-inspector"
            className="founder-inspector panel"
            aria-label={`${selected.name} profile`}
          >
            <FounderInspector
              key={selected.founder_id}
              match={selected}
              onClose={close}
              onExpand={() => setExpanded(true)}
            />
          </aside>
        )}
      </div>
      {small && (
        <Modal
          open={!!selected}
          onOpenChange={(open) => {
            if (!open) close();
          }}
          title={selected?.name || "Founder profile"}
          sheet
          className="founder-profile-sheet"
        >
          <div id="founder-inspector">
            {selected && (
              <FounderInspector
                key={selected.founder_id}
                match={selected}
                onClose={close}
                compact
              />
            )}
          </div>
        </Modal>
      )}
      <p className="catalog-footnote">
        Company information comes from researched sources. Inclusion does not
        mean a company is hiring.
      </p>
    </div>
  );
}

export function ContactResearch({ research }: { research?: Research }) {
  if (!research) return <div className="meta">Loading contact research</div>;
  const published = research.candidates.filter(
    (c) => c.kind !== "pattern_guess",
  );
  const patterns = research.candidates.filter(
    (c) => c.kind === "pattern_guess",
  );
  const render = (candidate: Research["candidates"][number]) => (
    <div className="contact-entry" key={candidate.address}>
      <span className="meta">
        {candidate.kind === "published_founder"
          ? "Published founder address"
          : candidate.kind === "published_general"
            ? "Company inbox"
            : "Unverified pattern"}
      </span>
      <span className="contact-address">{candidate.address}</span>
      <p className="meta">
        {candidate.domain_check?.status === "mx_found"
          ? "Mail routing found. Mailbox delivery is unconfirmed."
          : candidate.domain_check?.status === "domain_not_found"
            ? "Domain not found at the last check. Do not rely on this address."
            : "Mailbox ownership and delivery are unconfirmed."}
      </p>
      {candidate.source_url && (
        <a
          className="quiet-link meta"
          href={candidate.source_url}
          target="_blank"
          rel="noreferrer"
        >
          Publication source
          <ArrowRight size={12} />
        </a>
      )}
    </div>
  );
  return (
    <div className="contact-research">
      {research.status === "not_researched" && (
        <p className="meta">
          Not researched. No publication or mail-routing check is recorded for
          this founder.
        </p>
      )}
      {published.length ? (
        published.map(render)
      ) : (
        <p className="meta">
          No published founder address was established in the researched sample.
        </p>
      )}
      {patterns.length > 0 && (
        <details className="pattern-disclosure">
          <summary>Unverified patterns ({patterns.length})</summary>
          <p className="meta">
            Name-derived guesses only. These are not discovered or verified
            addresses.
          </p>
          {patterns.map(render)}
        </details>
      )}
      <p className="meta">
        These addresses are research context. They are never the destination for
        an assignment test.
      </p>
    </div>
  );
}

export function FounderInspector({
  match,
  onClose,
  compact = false,
  onExpand,
}: {
  match: Match;
  onClose: () => void;
  compact?: boolean;
  onExpand?: () => void;
}) {
  const { profile, catalog, refresh, notify } = useApp();
  const navigate = useNavigate();
  const client = useQueryClient();
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const startup = catalog.find((s) => s.id === match.startup_id);
  const detail = useQuery({
    queryKey: ["founder", match.founder_id],
    queryFn: () =>
      request<Founder>(`/api/founders/${match.founder_id}`, { public: true }),
  });
  const research = useQuery({
    queryKey: ["research", match.founder_id],
    queryFn: () =>
      request<Research>(`/api/founders/${match.founder_id}/email-research`, {
        public: true,
      }),
  });
  const outreach = useQuery({
    queryKey: ["outreach", profile?.id],
    queryFn: () =>
      request<{ items: Outreach[] }>(
        `/api/profiles/${profile!.id}/outreach?limit=100`,
      ),
    enabled: !!profile,
  });
  useEffect(() => {
    setError("");
    setSaved(false);
  }, [match.founder_id]);
  const prepare = async () => {
    setBusy("draft");
    setError("");
    try {
      const draft = await request<Draft>(
        `/api/profiles/${profile!.id}/drafts`,
        { method: "POST", body: { founder_id: match.founder_id } },
      );
      client.setQueryData(["draft", draft.id], draft);
      await refresh();
      navigate(`/drafts/${draft.id}`);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const save = async () => {
    setBusy("save");
    setError("");
    try {
      const rows = await allItems<Outreach>(
        `/api/profiles/${profile!.id}/outreach`,
      );
      const existing = rows.find((row) => row.founder_id === match.founder_id);
      await request(
        `/api/profiles/${profile!.id}/outreach/${match.founder_id}`,
        {
          method: "PUT",
          body: {
            expected_revision: existing?.revision || 0,
            saved: true,
            notes: existing?.notes || "",
            outcome: existing?.reported_outcome || null,
          },
        },
      );
      setSaved(true);
      await refresh();
      notify("Person saved to Outreach.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };
  const founder = detail.data;
  const isSaved =
    saved ||
    outreach.data?.items.some(
      (row) => row.founder_id === match.founder_id && row.saved,
    );
  return (
    <>
      <div className="inspector-header">
        {!compact && (
          <>
            <span className="meta">Founder profile</span>
            <div className="inspector-header-actions">
              {onExpand && (
                <IconButton label="Expand founder profile" onClick={onExpand}>
                  <Maximize2 size={16} />
                </IconButton>
              )}
              <IconButton label="Close founder inspector" onClick={onClose}>
                <X size={17} />
              </IconButton>
            </div>
          </>
        )}
      </div>
      <div className="inspector-scroll">
        <div className="founder-profile-heading">
          <Avatar name={match.name} />
          <h2>{match.name}</h2>
          <p>
            {match.role} at <strong>{match.company}</strong>
          </p>
          <span className="meta">
            <MapPin size={13} />
            {match.location}
          </span>
        </div>
        <p className="company-description">{startup?.description}</p>
        <section className="inspector-section">
          <h3>Why this person</h3>
          {match.reasons.length ? (
            groupedReasons(match).map((group) => (
              <div className="match-reason" key={group.key}>
                <span
                  className={`connection-label ${group.shared ? "shared" : ""}`}
                >
                  {group.label}
                </span>
                <p>{group.text}</p>
                {group.sources.map((source) => (
                  <Source
                    key={source.evidence.url}
                    evidence={source.evidence}
                    label="Evidence"
                    excerpt={source.excerpt || undefined}
                  />
                ))}
              </div>
            ))
          ) : (
            <p className="meta">
              No shared background or preference match is established. You can
              still research their work.
            </p>
          )}
          {match.components.skills_product > 0 && (
            <p className="meta">
              Product relevance is an editorial assessment. The company’s
              technology stack is unconfirmed.
            </p>
          )}
          <ScoreBreakdown match={match} />
        </section>
        <section className="inspector-section">
          <h3>Background</h3>
          {detail.isLoading ? (
            <Loading rows={1} label="Loading founder background" />
          ) : detail.isError ? (
            <ErrorNotice
              message={errorMessage(detail.error)}
              retry={() => void detail.refetch()}
            />
          ) : (
            <>
              <p>
                {founder?.background ||
                  "Not available from the researched sources."}
              </p>
              <div className="background-detail">
                <h4>Education</h4>
                <p>
                  {founder?.education.length
                    ? founder.education.join(", ")
                    : "Not available from the researched sources."}
                </p>
                <h4>Previous work</h4>
                <p>
                  {founder?.past_companies.length
                    ? founder.past_companies.join(", ")
                    : "Not available from the researched sources."}
                </p>
              </div>
            </>
          )}
        </section>
        <section className="inspector-section">
          <h3>Sources</h3>
          {founder?.evidence.map((source, i) => (
            <Source
              key={source.url + i}
              evidence={source}
              label="Founder background source"
            />
          ))}
          {startup?.evidence.map((source, i) => (
            <Source
              key={source.url + i}
              evidence={source}
              label={i ? "India directory" : "Company profile"}
            />
          ))}
        </section>
        <section className="inspector-section">
          <h3>Contact research</h3>
          {research.isError ? (
            <ErrorNotice
              message="Contact research could not be loaded."
              retry={() => void research.refetch()}
            />
          ) : (
            <ContactResearch research={research.data} />
          )}
        </section>
        {error && <ErrorNotice message={error} />}
      </div>
      <footer className="inspector-actions">
        <Button
          variant="primary"
          busy={busy === "draft"}
          disabled={!!busy || match.dismissed}
          onClick={() => void prepare()}
        >
          Prepare a draft
          <ArrowRight size={16} />
        </Button>
        <Button
          busy={busy === "save"}
          disabled={!!busy || isSaved}
          onClick={() => void save()}
        >
          {isSaved ? <Check size={15} /> : <Bookmark size={15} />}
          {isSaved ? "Saved to Outreach" : "Save person"}
        </Button>
        {match.dismissed && (
          <span className="meta">
            Restore this person before preparing a draft.
          </span>
        )}
      </footer>
    </>
  );
}
