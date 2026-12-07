import { useRef, useState, useEffect } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronRight,
  FileText,
  Plus,
  Settings,
  Trash2,
  Upload,
  User,
  X,
} from "lucide-react";
import { useApp, emptyPreferences } from "../context";
import { ApiError, errorMessage, request } from "../api";
import {
  Button,
  Empty,
  ErrorNotice,
  IconButton,
  Logo,
  PageLines,
  Modal,
  Notice,
  Status,
  UnsavedGuard,
  sectorLabel,
  useTitle,
} from "../ui";
import type { Category, Fact, Preferences, Profile } from "../types";
import { groupProjects } from "../projects";
import { ProjectFields } from "../ProjectFields";

const categories: { id: Category; label: string; singular: string }[] = [
  { id: "name", label: "About you", singular: "Name" },
  { id: "education", label: "Education", singular: "Education" },
  { id: "employment", label: "Experience", singular: "Experience" },
  { id: "project", label: "Projects", singular: "Project" },
  { id: "skill", label: "Skills", singular: "Skill" },
  { id: "interest", label: "Interests", singular: "Interest" },
];

export function FactsEditor({
  facts,
  onChange,
}: {
  facts: Fact[];
  onChange: (facts: Fact[]) => void;
}) {
  const [newCategory, setCategory] = useState<Category>("skill");
  const [opened, setOpened] = useState<Set<Category>>(() => new Set(["name"]));
  const toggle = (category: Category, open: boolean) =>
    setOpened((previous) => {
      const next = new Set(previous);
      if (open) next.add(category);
      else next.delete(category);
      return next;
    });
  return (
    <div className="facts-editor">
      <p className="facts-guidance">
        Open a section to review or edit its details. Source excerpts are
        collected inside each section.
      </p>
      {categories.map((group) => {
        const selected = facts
          .map((fact, index) => ({ fact, index }))
          .filter((row) => row.fact.category === group.id);
        const origins = new Set(selected.map((row) => row.fact.origin));
        const projects = group.id === "project" ? groupProjects(facts) : [];
        const sources = [
          ...new Map(
            selected.map((row) => [
              `${row.fact.origin}:${row.fact.evidence}`,
              row.fact,
            ]),
          ).values(),
        ];
        return (
          <details
            className="fact-group"
            data-category={group.id}
            key={group.id}
            open={opened.has(group.id)}
            onToggle={(event) => toggle(group.id, event.currentTarget.open)}
          >
            <summary>
              <span className="fact-summary-title">
                {group.label}
                <span className="count">
                  {group.id === "project" ? projects.length : selected.length}
                </span>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
              <span className="fact-preview">
                {group.id === "project"
                  ? projects
                      .map((project) => project.name || "Untitled project")
                      .join(" · ") || "No projects added"
                  : selected.length
                    ? selected
                        .slice(0, 2)
                        .map((row) => row.fact.value || "New detail")
                        .join(" · ") +
                      (selected.length > 2
                        ? ` · ${selected.length - 2} more`
                        : "")
                    : "No details added"}
              </span>
            </summary>
            <div className="fact-group-content">
              {selected.length > 0 && (
                <p className="fact-category-origin">
                  {origins.size > 1
                    ? "From your CV and your edits"
                    : origins.has("resume")
                      ? "Extracted from your CV"
                      : "Entered by you"}
                </p>
              )}
              {group.id === "project"
                ? projects.map((project, index) => (
                    <ProjectFields
                      key={project.key}
                      project={project}
                      facts={facts}
                      position={index}
                      onChange={onChange}
                      onRemove={() =>
                        onChange(
                          facts.filter((_, i) => !project.indices.includes(i)),
                        )
                      }
                    />
                  ))
                : selected.map(({ fact, index }, n) => (
                    <div className="fact-row" key={index}>
                      <label
                        className="fact-item-label"
                        htmlFor={`fact-${index}`}
                      >
                        {group.singular}
                        {selected.length > 1 ? ` ${n + 1}` : ""}
                        {fact.origin === "manual" && (
                          <span className="meta">Your entry</span>
                        )}
                      </label>
                      <div className="fact-control">
                        <textarea
                          id={`fact-${index}`}
                          rows={
                            group.id === "name"
                              ? 1
                              : Math.min(
                                  6,
                                  Math.max(
                                    2,
                                    Math.ceil(fact.value.length / 80),
                                  ),
                                )
                          }
                          value={fact.value}
                          maxLength={500}
                          onChange={(event) =>
                            onChange(
                              facts.map((f, i) =>
                                i === index
                                  ? {
                                      ...f,
                                      value: event.target.value,
                                      evidence:
                                        event.target.value || "Manual entry",
                                      origin: "manual",
                                    }
                                  : f,
                              ),
                            )
                          }
                        />
                        <IconButton
                          label={`Remove ${group.singular.toLowerCase()} ${n + 1}`}
                          onClick={() =>
                            onChange(facts.filter((_, i) => i !== index))
                          }
                        >
                          <X size={16} />
                        </IconButton>
                      </div>
                    </div>
                  ))}
              {!selected.length && (
                <p className="empty-fact">
                  No {group.label.toLowerCase()} added. You can add a detail
                  below.
                </p>
              )}
              {sources.length > 0 && (
                <details className="fact-sources">
                  <summary>
                    View source excerpts ({sources.length})
                    <ChevronRight size={14} aria-hidden="true" />
                  </summary>
                  <ol>
                    {sources.map((fact, index) => (
                      <li key={`${fact.origin}:${fact.evidence}`}>
                        <span className="meta">
                          {fact.origin === "resume"
                            ? "CV excerpt"
                            : "Your statement"}{" "}
                          {index + 1}
                        </span>
                        <blockquote>{fact.evidence}</blockquote>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          </details>
        );
      })}
      <div className="add-fact">
        <label className="sr-only" htmlFor="new-fact-category">
          Fact type
        </label>
        <select
          id="new-fact-category"
          value={newCategory}
          onChange={(event) => setCategory(event.target.value as Category)}
        >
          {categories.map((group) => (
            <option value={group.id} key={group.id}>
              {group.singular}
            </option>
          ))}
        </select>
        <Button
          onClick={() => {
            onChange([
              ...facts,
              {
                category: newCategory,
                value: "",
                evidence: "Manual entry",
                origin: "manual",
                ...(newCategory === "project"
                  ? { project_key: crypto.randomUUID(), project_name: null }
                  : {}),
              },
            ]);
            toggle(newCategory, true);
            setTimeout(
              () =>
                document
                  .getElementById(
                    newCategory === "project"
                      ? `project-name-${groupProjects(facts).length}`
                      : `fact-${facts.length}`,
                  )
                  ?.focus(),
              0,
            );
          }}
          disabled={facts.length >= 100}
        >
          <Plus size={16} />
          Add a detail
        </Button>
      </div>
    </div>
  );
}

function OptionsField({
  title,
  helper,
  options,
  values,
  onChange,
  id,
}: {
  title: string;
  helper: string;
  options: string[];
  values: string[];
  onChange: (values: string[]) => void;
  id: string;
}) {
  const [custom, setCustom] = useState("");
  const all = Array.from(new Set([...options, ...values]));
  const toggle = (value: string) =>
    onChange(
      values.includes(value)
        ? values.filter((item) => item !== value)
        : [...values, value].slice(0, 10),
    );
  const add = () => {
    const text = custom.trim();
    if (text && !values.includes(text))
      onChange([...values, text].slice(0, 10));
    setCustom("");
  };
  return (
    <fieldset className="preference-field">
      <legend>{title}</legend>
      <p>{helper}</p>
      <div className="choice-chips">
        {all.map((value) => (
          <button
            type="button"
            key={value}
            aria-pressed={values.includes(value)}
            onClick={() => toggle(value)}
          >
            {values.includes(value) && <Check size={13} />}
            {id === "sector" ? sectorLabel(value) : value}
          </button>
        ))}
      </div>
      <div className="custom-option">
        <label className="sr-only" htmlFor={id}>
          Another {id}
        </label>
        <input
          id={id}
          maxLength={100}
          placeholder="Add another option"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              add();
            }
          }}
        />
        <Button onClick={add} disabled={!custom.trim() || values.length >= 10}>
          <Plus size={14} />
          Add
        </Button>
      </div>
    </fieldset>
  );
}

export function PreferencesEditor({
  value,
  onChange,
}: {
  value: Preferences;
  onChange: (value: Preferences) => void;
}) {
  return (
    <div className="preferences-editor">
      <OptionsField
        id="role"
        title="What roles are you exploring?"
        helper="Choose a few directions. You can change these later."
        options={[
          "Software engineer",
          "Backend engineer",
          "Frontend engineer",
          "Full-stack engineer",
          "ML engineer",
        ]}
        values={value.target_roles}
        onChange={(target_roles) => onChange({ ...value, target_roles })}
      />
      <OptionsField
        id="sector"
        title="Which product areas interest you?"
        helper="Choose the problems you would like to work on."
        options={[
          "saas",
          "fintech",
          "edtech",
          "healthcare",
          "ai",
          "climate",
        ].map((value) => value)}
        values={value.sectors}
        onChange={(sectors) => onChange({ ...value, sectors })}
      />
      <OptionsField
        id="location"
        title="Where would you like to work?"
        helper="This matches a company's listed location, not its remote policy."
        options={[
          "Bengaluru",
          "Gurugram",
          "Delhi",
          "Hyderabad",
          "Mumbai",
          "Chennai",
        ]}
        values={value.locations}
        onChange={(locations) => onChange({ ...value, locations })}
      />
      <div className="field">
        <label htmlFor="outreach-goal">
          What would you like to ask a founder?
        </label>
        <textarea
          id="outreach-goal"
          maxLength={1000}
          rows={3}
          placeholder="For example, how I could contribute to developer tools."
          value={value.outreach_goal}
          onChange={(event) =>
            onChange({ ...value, outreach_goal: event.target.value })
          }
        />
        <span className="field-help">
          A specific question helps your introduction feel considered.
        </span>
      </div>
    </div>
  );
}

export function Onboarding() {
  const { step = "background" } = useParams();
  const navigate = useNavigate();
  const { wizard, setWizard, activate, refresh } = useApp();
  const [manual, setManual] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filename, setFilename] = useState(wizard.filename || "");
  const [manualValues, setManualValues] = useState<Record<Category, string>>({
    name: "",
    education: "",
    employment: "",
    project: "",
    skill: "",
    interest: "",
  });
  const fileRef = useRef<HTMLInputElement>(null);
  const current = step === "preferences" ? 1 : step === "review" ? 2 : 0;
  useTitle(
    current === 0
      ? "Add your background"
      : current === 1
        ? "Your preferences"
        : "Review your background",
  );
  useEffect(() => {
    setError("");
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [step]);
  const upload = async (file?: File) => {
    if (!file || busy) return;
    setError("");
    setFilename(file.name);
    if (file.size > 5 * 1024 * 1024) {
      setError(
        "Choose a file smaller than 5 MB. You can also enter your background manually.",
      );
      return;
    }
    if (!/\.(pdf|docx)$/i.test(file.name)) {
      setError("Choose a PDF or DOCX file, or enter your background manually.");
      return;
    }
    setBusy(true);
    try {
      const data = new FormData();
      data.append("file", file);
      const profile = await request<Profile>("/api/profiles/upload", {
        method: "POST",
        body: data,
      });
      setWizard({
        profile,
        filename: file.name,
        preferences: wizard.preferences,
      });
      navigate("/onboarding/preferences");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const submitManual = async () => {
    if (!manualValues.name.trim()) {
      setError("Add your name so your introduction has a signature.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const facts = categories
        .filter((group) => manualValues[group.id].trim())
        .map((group) => ({
          category: group.id,
          value: manualValues[group.id].trim(),
          evidence: manualValues[group.id].trim(),
          origin: "manual",
        }));
      const profile = await request<Profile>("/api/profiles/manual", {
        method: "POST",
        body: { facts },
      });
      setWizard({ profile, preferences: wizard.preferences });
      navigate("/onboarding/preferences");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const confirm = async () => {
    if (!wizard.profile) return;
    if (
      !wizard.profile.facts.length ||
      wizard.profile.facts.some((fact) => !fact.value.trim())
    ) {
      setError(
        "Give each fact a value, or remove the ones you do not want to include.",
      );
      return;
    }
    setBusy(true);
    setError("");
    try {
      const value = await request<Profile>(
        `/api/profiles/${wizard.profile.id}/confirm`,
        {
          method: "PUT",
          body: {
            expected_revision: wizard.profile.revision,
            facts: wizard.profile.facts,
            preferences: wizard.preferences,
          },
        },
      );
      activate(value);
      setWizard({ preferences: emptyPreferences });
      await refresh();
      navigate("/discover");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="onboarding">
      <PageLines />
      <header className="onboarding-nav capsule-bar chrome">
        <Link to="/" className="brand-link">
          <Logo />
        </Link>
        <Link to="/discover" className="quiet-link">
          Back to workspace
          <X size={15} />
        </Link>
      </header>
      <main className="onboarding-main">
        <nav aria-label="Background steps" className="stepper">
          {["Background", "Preferences", "Review"].map((label, index) => (
            <div
              key={label}
              className={
                index === current
                  ? "current"
                  : index < current
                    ? "complete"
                    : ""
              }
            >
              <span>{index < current ? <Check size={13} /> : index + 1}</span>
              <span>{label}</span>
              {index < 2 && <ChevronRight size={14} />}
            </div>
          ))}
        </nav>
        {current === 0 ? (
          <>
            <div className="onboarding-heading">
              <h1>Start with what you know.</h1>
              <p>
                Your background is the starting point for a better introduction.
              </p>
            </div>
            <section className="onboarding-panel">
              <div className="group-heading">
                <h2>
                  {manual
                    ? "Tell us a little about yourself"
                    : "Start with your CV"}
                </h2>
                {manual && (
                  <Button variant="quiet" onClick={() => setManual(false)}>
                    <Upload size={14} />
                    Use a CV
                  </Button>
                )}
              </div>
              {manual ? (
                <div className="manual-form">
                  {categories.map((group) => (
                    <div className="field" key={group.id}>
                      <label htmlFor={`manual-${group.id}`}>
                        {group.singular}
                        {group.id === "name" && (
                          <span className="meta">Required</span>
                        )}
                      </label>
                      {group.id === "name" ? (
                        <input
                          id={`manual-${group.id}`}
                          maxLength={80}
                          autoComplete="name"
                          value={manualValues.name}
                          onChange={(event) =>
                            setManualValues({
                              ...manualValues,
                              name: event.target.value,
                            })
                          }
                          placeholder="Your full name"
                        />
                      ) : (
                        <textarea
                          id={`manual-${group.id}`}
                          rows={2}
                          maxLength={500}
                          value={manualValues[group.id]}
                          onChange={(event) =>
                            setManualValues({
                              ...manualValues,
                              [group.id]: event.target.value,
                            })
                          }
                          placeholder={
                            group.id === "project"
                              ? "Something you built and what you worked on"
                              : `Add your ${group.label.toLowerCase()}`
                          }
                        />
                      )}
                    </div>
                  ))}
                  <Button
                    variant="primary"
                    busy={busy}
                    onClick={() => void submitManual()}
                  >
                    Continue to preferences
                    <ArrowRight size={16} />
                  </Button>
                </div>
              ) : (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    accept=".pdf,.docx"
                    className="sr-only"
                    aria-label="Upload your CV"
                    disabled={busy}
                    onChange={(event) => void upload(event.target.files?.[0])}
                  />
                  <button
                    type="button"
                    className={`upload-zone ${dragging ? "drag-over" : ""}`}
                    disabled={busy}
                    onClick={() => fileRef.current?.click()}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      void upload(event.dataTransfer.files[0]);
                    }}
                  >
                    <span className="upload-symbol">
                      <Upload size={26} />
                    </span>
                    <strong>
                      {dragging
                        ? "Drop your CV here"
                        : "Drop your CV here, or choose a file"}
                    </strong>
                    <span>PDF or DOCX, up to 5 MB</span>
                    <span className="button secondary">Choose a file</span>
                  </button>
                  {filename && (
                    <div className="selected-file">
                      <FileText size={20} />
                      <div>
                        <strong>{filename}</strong>
                        <span>
                          {busy
                            ? "Reading your background. You will review every fact next."
                            : error
                              ? "This file needs your attention."
                              : "Selected for your background"}
                        </span>
                      </div>
                      {busy ? (
                        <span
                          className="reading-indicator"
                          aria-label="Processing"
                        />
                      ) : (
                        <IconButton
                          label="Remove selected file"
                          onClick={() => {
                            setFilename("");
                            setError("");
                            if (fileRef.current) fileRef.current.value = "";
                          }}
                        >
                          <X size={16} />
                        </IconButton>
                      )}
                    </div>
                  )}
                  <div className="manual-alternative">
                    <span>Prefer to start from scratch?</span>
                    <Button
                      variant="quiet"
                      onClick={() => setManual(true)}
                      disabled={busy}
                    >
                      Enter my background instead
                      <ArrowRight size={14} />
                    </Button>
                  </div>
                </>
              )}
              {error && <ErrorNotice message={error} />}
            </section>
            <div className="onboarding-footnote">
              <FileText size={15} />
              <p>
                We use the facts you confirm. Original uploads are discarded
                after extraction.
              </p>
            </div>
          </>
        ) : !wizard.profile ? (
          <Empty
            title="Add your background first"
            action={
              <Link className="button primary" to="/onboarding/background">
                Add background
                <ArrowRight size={16} />
              </Link>
            }
          >
            Upload a CV or enter a few facts before continuing.
          </Empty>
        ) : current === 1 ? (
          <>
            <div className="onboarding-heading">
              <h1>Where would you like to go?</h1>
              <p>
                A little direction helps us find people whose work relates to
                yours.
              </p>
            </div>
            <section className="onboarding-panel">
              <PreferencesEditor
                value={wizard.preferences}
                onChange={(preferences) =>
                  setWizard({ ...wizard, preferences })
                }
              />
            </section>
            <div className="wizard-actions">
              <Button onClick={() => navigate("/onboarding/background")}>
                <ArrowLeft size={15} />
                Back
              </Button>
              <Button
                variant="primary"
                onClick={() => navigate("/onboarding/review")}
              >
                Review my facts
                <ArrowRight size={16} />
              </Button>
            </div>
          </>
        ) : (
          <>
            <div className="onboarding-heading">
              <h1>Make sure this sounds like you.</h1>
              <p>Keep what is accurate. Change or add anything we missed.</p>
            </div>
            <div className="review-method">
              <Status icon={<FileText size={14} />}>
                {wizard.profile.method === "ollama"
                  ? "Read locally"
                  : wizard.profile.method === "manual"
                    ? "Entered by you"
                    : "Basic extraction used"}
              </Status>
              {wizard.filename && (
                <span className="meta">{wizard.filename}</span>
              )}
            </div>
            {wizard.profile.facts.length === 0 && (
              <Notice title="No readable facts were found">
                Add the facts you want to use below. Scanned documents can be
                entered manually.
              </Notice>
            )}
            {wizard.profile.warnings.some((w) =>
              /Scanned|Little or no|Only the first/.test(w),
            ) && (
              <Notice>
                Some background information may be missing. Review the extracted
                facts and add anything useful.
              </Notice>
            )}
            <section className="onboarding-panel review-panel">
              <FactsEditor
                facts={wizard.profile.facts}
                onChange={(facts) =>
                  setWizard({
                    ...wizard,
                    profile: { ...wizard.profile!, facts },
                  })
                }
              />
            </section>
            {error && <ErrorNotice message={error} />}
            <div className="wizard-actions">
              <Button onClick={() => navigate("/onboarding/preferences")}>
                <ArrowLeft size={15} />
                Back
              </Button>
              <Button
                variant="primary"
                busy={busy}
                onClick={() => void confirm()}
              >
                Confirm background
                <Check size={16} />
              </Button>
            </div>
            <p className="meta confirmation-note">
              Your confirmation guides recommendations. It does not
              independently verify these facts.
            </p>
          </>
        )}
      </main>
    </div>
  );
}

export function Background() {
  useTitle("My background");
  const { profile, activate, refresh, notify } = useApp();
  const [facts, setFacts] = useState(profile?.facts || []);
  const [preferences, setPreferences] = useState(
    profile?.preferences || emptyPreferences,
  );
  const [baseline, setBaseline] = useState(
    JSON.stringify({
      facts: profile?.facts,
      preferences: profile?.preferences,
    }),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [conflict, setConflict] = useState(false);
  const [baseRevision, setBaseRevision] = useState(profile?.revision);
  const [reloadOpen, setReloadOpen] = useState(false);
  const dirty = JSON.stringify({ facts, preferences }) !== baseline;
  useEffect(() => {
    if (profile && !dirty) {
      setBaseRevision(profile.revision);
      setFacts(profile.facts);
      setPreferences(profile.preferences);
      setBaseline(
        JSON.stringify({
          facts: profile.facts,
          preferences: profile.preferences,
        }),
      );
    }
  }, [profile?.id, profile?.revision]);
  const save = async () => {
    if (!profile) return;
    if (!facts.length || facts.some((f) => !f.value.trim())) {
      setError("Give each fact a value, or remove it before confirming.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const value = await request<Profile>(
        `/api/profiles/${profile.id}/confirm`,
        {
          method: "PUT",
          body: { expected_revision: baseRevision, facts, preferences },
        },
      );
      setBaseline(
        JSON.stringify({ facts: value.facts, preferences: value.preferences }),
      );
      setBaseRevision(value.revision);
      activate(value);
      await refresh();
      notify("Background confirmed. Recommendations updated.");
      setConflict(false);
    } catch (e) {
      setError(errorMessage(e));
      setConflict(e instanceof ApiError && e.status === 409);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="page profile-page">
      <UnsavedGuard dirty={dirty} />
      <div className="page-heading">
        <div>
          <h1>My background</h1>
          <p>The facts and preferences behind your introductions.</p>
        </div>
        <Link className="button secondary mobile-settings-link" to="/settings">
          <Settings size={16} />
          Settings
        </Link>
        <Status icon={dirty ? <FileText size={14} /> : <Check size={14} />}>
          {dirty
            ? "Unsaved changes"
            : profile?.status === "confirmed"
              ? "Confirmed by you"
              : "Needs review"}
        </Status>
      </div>
      {profile?.illustrative && (
        <Notice title="This is an illustrative profile">
          Alex Kumar is a fictional applicant. To use your own background,{" "}
          <Link to="/onboarding/background">
            start with your CV or manual entry
          </Link>
          .
        </Notice>
      )}
      <div className="background-layout">
        <section className="panel">
          <div className="panel-heading">
            <h2>Your facts</h2>
            <span className="meta">
              {facts.filter((fact) => fact.category !== "project").length +
                groupProjects(facts).length}{" "}
              entries
            </span>
          </div>
          <FactsEditor facts={facts} onChange={setFacts} />
        </section>
        <section className="panel preferences-panel">
          <div className="panel-heading">
            <h2>Your direction</h2>
            <CompassSymbol />
          </div>
          <PreferencesEditor value={preferences} onChange={setPreferences} />
        </section>
      </div>
      {error && <ErrorNotice message={error} />}
      {conflict && (
        <Notice>
          Your local edits are still here. Copy them before reloading another
          saved version.{" "}
          <Button
            variant="quiet"
            onClick={() =>
              void navigator.clipboard
                .writeText(JSON.stringify({ facts, preferences }, null, 2))
                .then(() => notify("Your edits were copied."))
                .catch(() =>
                  notify(
                    "Could not copy. Select and copy your edits manually.",
                  ),
                )
            }
          >
            Copy my edits
          </Button>
          <Button variant="quiet" onClick={() => setReloadOpen(true)}>
            Load saved background
          </Button>
        </Notice>
      )}
      <Modal
        open={reloadOpen}
        onOpenChange={setReloadOpen}
        title="Load the saved background?"
        description="Your unsaved edits will be replaced. Copy them first if you want to keep them."
        footer={
          <>
            <Button onClick={() => setReloadOpen(false)}>Keep editing</Button>
            <Button
              busy={busy}
              onClick={async () => {
                if (!profile) return;
                setBusy(true);
                try {
                  const value = await request<Profile>(
                    `/api/profiles/${profile.id}`,
                  );
                  setFacts(value.facts);
                  setPreferences(value.preferences);
                  setBaseline(
                    JSON.stringify({
                      facts: value.facts,
                      preferences: value.preferences,
                    }),
                  );
                  setBaseRevision(value.revision);
                  activate(value);
                  setConflict(false);
                  setError("");
                  setReloadOpen(false);
                } catch (e) {
                  setError(errorMessage(e));
                  setReloadOpen(false);
                } finally {
                  setBusy(false);
                }
              }}
            >
              Load saved background
            </Button>
          </>
        }
      >
        <p>
          Copy your edits first if you want to keep them. Loading replaces the
          facts and preferences currently in this editor.
        </p>
      </Modal>
      <div className="background-save">
        <p>
          Updating your background refreshes recommendations and requires draft
          review again.
        </p>
        <Button
          variant="primary"
          disabled={!dirty && profile?.status === "confirmed"}
          busy={busy}
          onClick={() => void save()}
        >
          Confirm background
          <Check size={16} />
        </Button>
      </div>
    </div>
  );
}
function CompassSymbol() {
  return <User size={17} className="muted" />;
}
