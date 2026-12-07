import { type ReactNode, useState } from "react";
import {
  Link,
  NavLink,
  Route,
  Routes,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  Compass,
  FileText,
  Inbox,
  Layers,
  PanelLeftClose,
  PanelLeftOpen,
  Settings as SettingsIcon,
  ShieldCheck,
  User,
  X,
} from "lucide-react";
import { useApp, emptyPreferences } from "./context";
import { errorMessage, request } from "./api";
import {
  Avatar,
  Button,
  Empty,
  ErrorNotice,
  IconButton,
  Loading,
  Logo,
  PageLines,
  Menu,
  Score,
  Source,
  Status,
  useTitle,
} from "./ui";
import { Onboarding, Background } from "./pages/Background";
import { Discover, useSmallScreen } from "./pages/Discover";
import { Drafts } from "./pages/Drafts";
import { OutreachPage } from "./pages/Outreach";
import { Settings } from "./pages/Settings";
import { ReviewBoard } from "./pages/ReviewBoard";
import type { Preview } from "./types";

const nav = [
  { to: "/discover", label: "Discover", icon: Compass },
  { to: "/drafts", label: "Drafts", icon: FileText },
  { to: "/outreach", label: "Outreach", icon: Inbox },
  { to: "/background", label: "My background", icon: User },
];

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Landing />} />
      <Route path="/onboarding/:step" element={<Onboarding />} />
      <Route path="/review" element={<ReviewBoard />} />
      <Route
        path="/discover"
        element={
          <Shell>
            <ProfileGate>
              <Discover />
            </ProfileGate>
          </Shell>
        }
      />
      <Route
        path="/drafts/*"
        element={
          <Shell>
            <ProfileGate>
              <Drafts />
            </ProfileGate>
          </Shell>
        }
      />
      <Route
        path="/outreach/*"
        element={
          <Shell>
            <ProfileGate>
              <OutreachPage />
            </ProfileGate>
          </Shell>
        }
      />
      <Route
        path="/background"
        element={
          <Shell>
            <ProfileGate allowPending>
              <Background />
            </ProfileGate>
          </Shell>
        }
      />
      <Route
        path="/settings"
        element={
          <Shell>
            <Settings />
          </Shell>
        }
      />
      <Route
        path="*"
        element={
          <Shell>
            <Empty
              title="This page is not here"
              action={
                <Link className="button primary" to="/discover">
                  Open workspace
                  <ArrowRight size={16} />
                </Link>
              }
            >
              Use the workspace navigation to get back to your background,
              founders and drafts.
            </Empty>
          </Shell>
        }
      />
    </Routes>
  );
}

export function ProfileGate({
  children,
  allowPending = false,
}: {
  children: ReactNode;
  allowPending?: boolean;
}) {
  const {
    profile,
    profileId,
    profileLoading,
    profileError,
    refreshProfile,
    openDemo,
    demoBusy,
  } = useApp();
  if (profileLoading) return <Loading label="Opening your background" />;
  if (profileError)
    return (
      <div className="page narrow">
        <ErrorNotice
          message={errorMessage(profileError)}
          retry={refreshProfile}
        />
        <div className="button-row">
          <Link className="button primary" to="/onboarding/background">
            Build a new background
          </Link>
          <Button busy={demoBusy} onClick={() => void openDemo()}>
            Open demo
          </Button>
        </div>
      </div>
    );
  if (!profileId || !profile)
    return (
      <Empty
        icon={<Compass size={28} />}
        title="Start with a little about you"
        action={
          <div className="button-row">
            <Link className="button primary" to="/onboarding/background">
              Build my background
              <ArrowRight size={16} />
            </Link>
            <Button busy={demoBusy} onClick={() => void openDemo()}>
              Explore the demo
            </Button>
          </div>
        }
      >
        Add your background to find relevant founders, or explore with a clearly
        labelled illustrative profile.
      </Empty>
    );
  if (profile.status !== "confirmed" && !allowPending)
    return (
      <Empty
        title="Your background needs a review"
        action={
          <Link className="button primary" to="/background">
            Review my background
          </Link>
        }
      >
        Check the facts extracted from your background before they shape your
        recommendations.
      </Empty>
    );
  return <>{children}</>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { profile, policy } = useApp();
  const location = useLocation();
  const navigate = useNavigate();
  const narrow = useSmallScreen();
  const [navigationPreference, setNavigationPreference] = useState<
    boolean | null
  >(() => {
    const stored = localStorage.getItem("proofr.navigationCompact");
    return stored === null ? null : stored === "true";
  });
  const compact = navigationPreference ?? narrow;
  const toggleNavigation = () => {
    setNavigationPreference(!compact);
    localStorage.setItem("proofr.navigationCompact", String(!compact));
  };
  const current =
    nav.find((item) => location.pathname.startsWith(item.to))?.label ||
    (location.pathname === "/settings" ? "Settings" : "Workspace");
  const name =
    profile?.facts.find((f) => f.category === "name")?.value ||
    "Your workspace";
  return (
    <div className={`app-shell ${compact ? "compact-nav" : ""}`}>
      <a href="#main-content" className="skip-link">
        Skip to content
      </a>
      <aside id="proofr-sidebar" className="sidebar chrome">
        <Link className="brand-link" to="/" aria-label="Proofr home">
          <Logo />
        </Link>
        <nav aria-label="Main navigation">
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              aria-label={item.label}
              title={item.label}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""}`
              }
            >
              <item.icon size={18} aria-hidden="true" />
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-note">
            <span className="tiny-dot" />
            <span>
              {policy?.mode === "smtp"
                ? "Self-test workspace"
                : "Your outreach, at your pace"}
            </span>
          </div>
          <NavLink
            to="/settings"
            aria-label="Settings"
            title="Settings"
            className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}
          >
            <SettingsIcon size={18} aria-hidden="true" />
            <span>Settings</span>
          </NavLink>
          <div className="session-card">
            <Avatar name={name} small />
            <div>
              <strong>{name}</strong>
              <span>
                {profile?.illustrative
                  ? "Illustrative profile"
                  : "Private session"}
              </span>
            </div>
          </div>
        </div>
      </aside>
      <div className="workspace">
        <PageLines />
        <header className="topbar capsule-bar chrome">
          <div className="toolbar-leading">
            <IconButton
              label={compact ? "Expand navigation" : "Collapse navigation"}
              onClick={toggleNavigation}
              aria-expanded={!compact}
              aria-controls="proofr-sidebar"
              className="collapse-nav"
            >
              {compact ? (
                <PanelLeftOpen size={18} />
              ) : (
                <PanelLeftClose size={18} />
              )}
            </IconButton>
            <span className="toolbar-page">{current}</span>
          </div>
          <div className="topbar-actions">
            <Status icon={<Inbox size={14} />}>
              {policy?.mode === "smtp" ? "Self-test only" : "Capture only"}
            </Status>
            {profile?.illustrative && <span className="demo-label">Demo</span>}
            <Menu
              label="Session options"
              items={[
                {
                  label: "My background",
                  icon: <User size={15} />,
                  onSelect: () => navigate("/background"),
                },
                {
                  label: "Settings",
                  icon: <SettingsIcon size={15} />,
                  onSelect: () => navigate("/settings"),
                },
                {
                  label: "Proofr home",
                  icon: <ArrowLeft size={15} />,
                  onSelect: () => navigate("/"),
                },
              ]}
            />
            <Avatar name={name} small />
          </div>
        </header>
        <main id="main-content" className="main-content">
          {children}
        </main>
        <nav
          className="mobile-nav capsule-bar chrome"
          aria-label="Mobile navigation"
        >
          {nav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              <item.icon size={20} aria-hidden="true" />
              <span>
                {item.label === "My background" ? "Profile" : item.label}
              </span>
            </NavLink>
          ))}
        </nav>
      </div>
    </div>
  );
}

export function Landing() {
  useTitle("Find a reason to reach out");
  const { openDemo, demoBusy, profileId, setWizard } = useApp();
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const preview = useQuery({
    queryKey: ["preview"],
    queryFn: () => request<Preview>("/api/demo/preview", { public: true }),
    staleTime: Infinity,
  });
  const demo = async (founderId?: string) => {
    try {
      setError("");
      await openDemo(founderId);
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  const start = () => {
    setWizard({ preferences: emptyPreferences });
    navigate("/onboarding/background");
  };
  return (
    <div className="landing">
      <PageLines />
      <a href="#landing-main" className="skip-link">
        Skip to content
      </a>
      <header className="landing-nav capsule-bar chrome">
        <div className="landing-nav-inner">
          <Link to="/" className="brand-link">
            <Logo />
          </Link>
          <nav aria-label="Primary navigation">
            <a href="#how-it-works">How it works</a>
            <a href="#database">The database</a>
            <Button
              busy={demoBusy}
              onClick={() => (profileId ? navigate("/discover") : void demo())}
            >
              {profileId ? "Open workspace" : "Open demo"}
              <ArrowRight size={15} />
            </Button>
          </nav>
        </div>
      </header>
      <main id="landing-main">
        <section className="hero" aria-labelledby="hero-title">
          <div className="hero-copy">
            <h1 id="hero-title">
              Find a reason
              <br />
              to reach out.
            </h1>
            <div className="hero-aside">
              <p>
                Discover founders at Indian startups, understand the fit, and
                write an email you can stand behind.
              </p>
              <div className="button-row">
                <Button variant="primary" onClick={start}>
                  Build my background
                  <ArrowRight size={16} />
                </Button>
                <Button busy={demoBusy} onClick={() => void demo()}>
                  Explore the demo
                </Button>
              </div>
              <span className="meta">
                25 researched startups. Every recommendation has a reason.
              </span>
            </div>
          </div>
          {error && <ErrorNotice message={error} retry={() => void demo()} />}
          <ProductPreview
            preview={preview.data}
            loading={preview.isLoading}
            error={preview.isError}
            onOpen={(id) => void demo(id)}
          />
          <div className="hero-caption">
            <span>
              <ShieldCheck size={14} /> Your facts. Visible sources. Your final
              say.
            </span>
            <a href="#how-it-works">
              A considered way to connect
              <ArrowDown size={14} />
            </a>
          </div>
        </section>
        <section id="how-it-works" className="how-section landing-container">
          <div className="section-intro">
            <span className="meta">From background to conversation</span>
            <h2>A little context goes a long way.</h2>
            <p>A thoughtful email starts well before the subject line.</p>
          </div>
          <div className="how-steps">
            {[
              {
                n: "1",
                icon: User,
                title: "Your background",
                text: "Add your CV or tell us about your work. Check the facts before they go any further.",
              },
              {
                n: "2",
                icon: Compass,
                title: "People worth knowing",
                text: "Find founders whose work relates to yours. See the reason, the source and what is still unknown.",
              },
              {
                n: "3",
                icon: FileText,
                title: "An email worth sending",
                text: "Prepare a short message, make it your own, and review the exact version before a test.",
              },
            ].map((step) => (
              <article key={step.n}>
                <div className="step-symbol">
                  <step.icon size={20} />
                  <span>{step.n}</span>
                </div>
                <h3>{step.title}</h3>
                <p>{step.text}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="database" className="database-section landing-container">
          <div>
            <span className="meta">A small, researched starting point</span>
            <h2>
              Know what is behind
              <br />
              the recommendation.
            </h2>
            <p>
              Our pool starts with 25 Indian startups and their founders. Every
              profile links back to the sources we used. Missing information
              stays missing.
            </p>
            <p className="secondary-copy">
              A published address is not a verified inbox. A relevant background
              is not a personal introduction. You can see the distinction before
              you write.
            </p>
            <Button onClick={() => void demo()} busy={demoBusy}>
              Explore the researched profiles
              <ArrowRight size={16} />
            </Button>
          </div>
          <div className="source-sample">
            <div className="source-sample-heading">
              <Layers size={18} />
              <strong>Sources, not assumptions</strong>
            </div>
            {preview.data?.draft.startup_snapshot.evidence.map((source, i) => (
              <div className="source-sample-row" key={source.url}>
                <span className="document-icon">
                  <FileText size={18} />
                </span>
                <div>
                  <strong>
                    {i === 0
                      ? "Kaagaz company profile"
                      : "Indian startup directory"}
                  </strong>
                  <Source evidence={source} label="Source and research date" />
                </div>
                <Check size={15} />
              </div>
            ))}
            <p className="meta">
              Researched 7 December 2026. Company information may change.
            </p>
          </div>
        </section>
        <section className="final-cta landing-container">
          <div>
            <h2>Start with what makes you, you.</h2>
            <p>A few honest facts are enough to begin.</p>
          </div>
          <Button variant="primary" onClick={start}>
            Build my background
            <ArrowRight size={16} />
          </Button>
        </section>
      </main>
      <footer className="landing-footer landing-container">
        <Logo />
        <span>Thoughtful outreach, with the facts in view.</span>
        <Link to="/review">
          Interface review
          <ChevronRight size={14} />
        </Link>
      </footer>
    </div>
  );
}

export function ProductPreview({
  preview,
  loading,
  error,
  onOpen,
}: {
  preview?: Preview;
  loading?: boolean;
  error?: boolean;
  onOpen: (id?: string) => void;
}) {
  return (
    <figure className="product-preview">
      <div className="preview-toolbar capsule-bar chrome">
        <div className="preview-window-controls" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <span>
          Proofr<span className="preview-divider">/</span>Discover & draft
        </span>
        <Status icon={<Inbox size={13} />}>Capture only</Status>
      </div>
      <div className="preview-content">
        <aside className="preview-nav">
          <Logo />
          <div>
            <span className="active">
              <Compass size={16} />
              Discover
            </span>
            <span>
              <FileText size={16} />
              Drafts
            </span>
            <span>
              <Inbox size={16} />
              Outreach
            </span>
            <span>
              <User size={16} />
              My background
            </span>
          </div>
          <span className="preview-person">
            <Avatar name="Alex Kumar" small />
            <span>
              Alex Kumar<small>Illustrative applicant</small>
            </span>
          </span>
        </aside>
        <div className="preview-discover">
          <div className="preview-heading">
            <h2>People worth reaching out to</h2>
            <span className="meta">A reason to start a conversation.</span>
          </div>
          <div className="preview-column-labels">
            <span>Person</span>
            <span>Why this person</span>
          </div>
          {loading ? (
            <Loading rows={3} label="Loading the product preview" />
          ) : error ? (
            <Empty
              title="The preview could not load"
              action={
                <Button onClick={() => onOpen()}>Open the workspace</Button>
              }
            >
              The workspace is still available. Try opening it directly.
            </Empty>
          ) : (
            preview?.matches.map((match, i) => (
              <button
                className={`preview-founder ${i === 0 ? "selected" : ""}`}
                key={match.founder_id}
                onClick={() => onOpen(match.founder_id)}
              >
                <div>
                  <Avatar name={match.name} />
                  <span>
                    <strong>{match.name}</strong>
                    <small>{match.company}</small>
                  </span>
                </div>
                <div>
                  <span className="connection-label">
                    {match.shared_connections.length
                      ? "Shared education"
                      : "Relevant product area"}
                  </span>
                  <p>
                    {match.shared_connections[0]?.shared_value ||
                      `${sectorName(match.sector)} products`}
                  </p>
                  <Score match={match} />
                </div>
              </button>
            ))
          )}
          <button className="preview-browse" onClick={() => onOpen()}>
            Explore all researched founders
            <ArrowRight size={14} />
          </button>
        </div>
        <div className="preview-composer">
          <div className="preview-message-top">
            <FileText size={17} />
            <span>Prepare a thoughtful introduction</span>
          </div>
          <div className="preview-recipient">
            <span>Founder context</span>
            <strong>Snehanshu Gandhi at Kaagaz</strong>
          </div>
          <div className="preview-subject">
            {preview?.draft.subject || "Exploring opportunities at Kaagaz"}
          </div>
          <div className="preview-email">
            {preview?.draft.body
              .split("\n\n")
              .slice(0, 5)
              .map((paragraph, i) => (
                <p key={i}>{paragraph}</p>
              ))}
          </div>
          <div className="preview-review">
            <Status icon={<FileText size={13} />}>Needs your review</Status>
            <Button onClick={() => onOpen(preview?.matches[0]?.founder_id)}>
              View the workflow
              <ArrowRight size={14} />
            </Button>
          </div>
        </div>
      </div>
      <figcaption>
        <span className="tiny-dot" />
        Illustrative applicant. Real sourced companies. Nothing has been sent.
      </figcaption>
    </figure>
  );
}
function sectorName(value: string) {
  return value === "saas" ? "SaaS" : value;
}
