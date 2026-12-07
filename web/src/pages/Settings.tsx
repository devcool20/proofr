import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  ArrowRight,
  Check,
  Copy,
  FileText,
  Inbox,
  Monitor,
  ShieldCheck,
  Trash2,
  User,
} from "lucide-react";
import { useApp } from "../context";
import { errorMessage, request, session } from "../api";
import {
  Button,
  Empty,
  ErrorNotice,
  Modal,
  Notice,
  Status,
  useTitle,
} from "../ui";
import type { Profile } from "../types";

function Toggle({
  checked,
  onChange,
  label,
  disabled = false,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      className="toggle"
      onClick={() => onChange(!checked)}
    >
      <span />
    </button>
  );
}
export function Settings() {
  useTitle("Settings");
  const {
    profile,
    policy,
    reducedMotion,
    setReducedMotion,
    reducedTransparency,
    setReducedTransparency,
    clearProfile,
    activate,
    notify,
  } = useApp();
  const navigate = useNavigate();
  const [systemMotion, setSystemMotion] = useState(
    window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  const [systemTransparency, setSystemTransparency] = useState(
    window.matchMedia("(prefers-reduced-transparency: reduce)").matches,
  );
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [ack, setAck] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const transparency = window.matchMedia(
      "(prefers-reduced-transparency: reduce)",
    );
    const update = () => {
      setSystemMotion(motion.matches);
      setSystemTransparency(transparency.matches);
    };
    motion.addEventListener("change", update);
    transparency.addEventListener("change", update);
    return () => {
      motion.removeEventListener("change", update);
      transparency.removeEventListener("change", update);
    };
  }, []);
  const remove = async () => {
    if (!profile || !ack) return;
    setDeleting(true);
    setError("");
    try {
      await request(`/api/profiles/${profile.id}`, { method: "DELETE" });
      clearProfile();
      setConfirmDelete(false);
      navigate("/discover");
      notify("Background and its private records deleted.");
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setDeleting(false);
    }
  };
  const switchPersonal = async () => {
    const id = localStorage.getItem("proofr.personal");
    if (!id) return;
    try {
      const value = await request<Profile>(`/api/profiles/${id}`);
      activate(value);
      navigate("/background");
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  return (
    <div className="page settings-page">
      <div className="page-heading">
        <div>
          <h1>Settings</h1>
          <p>A few things that make this workspace yours.</p>
        </div>
      </div>
      {error && !confirmDelete && <ErrorNotice message={error} />}
      <section className="settings-section">
        <h2>Session & local data</h2>
        <div className="settings-group panel">
          <div className="settings-row">
            <span className="setting-icon">
              <User size={19} />
            </span>
            <div>
              <strong>This browser’s session</strong>
              <p>
                {profile
                  ? profile.illustrative
                    ? "An illustrative background is open."
                    : "Your background is saved for this private session."
                  : "No background is open yet."}
              </p>
            </div>
            <Status icon={<ShieldCheck size={14} />}>Private</Status>
          </div>
          <div className="settings-row">
            <span className="setting-icon">
              <Copy size={18} />
            </span>
            <div>
              <strong>Private session code</strong>
              <p>
                Keep it private. It provides access to your saved background.
              </p>
            </div>
            <Button
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(await session());
                  notify("Recovery code copied. Keep it private.");
                } catch {
                  setError(
                    "The code could not be copied. Check clipboard permission and try again.",
                  );
                }
              }}
            >
              Copy code
            </Button>
          </div>
          {profile?.illustrative && localStorage.getItem("proofr.personal") && (
            <div className="settings-row">
              <span className="setting-icon">
                <FileText size={18} />
              </span>
              <div>
                <strong>Your personal background is still saved</strong>
                <p>
                  You can switch back without replacing the illustrative
                  profile.
                </p>
              </div>
              <Button onClick={() => void switchPersonal()}>
                Open my background
                <ArrowRight size={14} />
              </Button>
            </div>
          )}
        </div>
        <p className="settings-footnote">
          Backgrounds, drafts and captured messages are saved by this
          application. Uploaded CV files are discarded after extraction.
          Downloaded exports and backups are managed separately.
        </p>
      </section>
      <section className="settings-section">
        <h2>Test sending</h2>
        <div className="settings-group panel">
          <div className="settings-row">
            <span className="setting-icon">
              <Inbox size={19} />
            </span>
            <div>
              <strong>
                {policy?.mode === "smtp"
                  ? "Restricted self-test email"
                  : "Capture only"}
              </strong>
              <p>
                {policy?.mode === "smtp"
                  ? "Only your privately configured test destination can receive an email."
                  : "A preview is saved here. No email leaves the application."}
              </p>
            </div>
            <Status icon={<Check size={13} />}>
              {policy?.ready ? "Ready" : "Not configured"}
            </Status>
          </div>
          <div className="settings-row">
            <span className="setting-icon">
              <ArrowRight size={18} />
            </span>
            <div>
              <strong>Allowed destination</strong>
              <p className="destination-address">
                {policy?.recipient || "Loading destination"}
              </p>
            </div>
            <span className="meta">
              {policy?.public_demo ? "Public demo" : "Managed privately"}
            </span>
          </div>
        </div>
        <p className="settings-footnote">
          Private SMTP setup is managed outside this interface. See the project
          README for setup steps. A published founder address is always research
          context, never a test destination.
        </p>
      </section>
      <section className="settings-section">
        <h2>Appearance & accessibility</h2>
        <div className="settings-group panel">
          <div className="settings-row">
            <span className="setting-icon">
              <Monitor size={18} />
            </span>
            <div>
              <strong>Appearance</strong>
              <p>A bright, consistent workspace.</p>
            </div>
            <span className="setting-value">
              Light
              <Check size={15} />
            </span>
          </div>
          <div className="settings-row">
            <div>
              <strong>Reduce motion</strong>
              <p>
                {systemMotion
                  ? "Enabled by your system setting."
                  : "Use quick fades in place of movement and scale."}
              </p>
            </div>
            <Toggle
              label="Reduce motion"
              checked={systemMotion || reducedMotion}
              disabled={systemMotion}
              onChange={setReducedMotion}
            />
          </div>
          <div className="settings-row">
            <div>
              <strong>Reduce transparency</strong>
              <p>
                {systemTransparency
                  ? "Enabled by your system setting."
                  : "Use solid surfaces for navigation and overlay chrome."}
              </p>
            </div>
            <Toggle
              label="Reduce transparency"
              checked={systemTransparency || reducedTransparency}
              disabled={systemTransparency}
              onChange={setReducedTransparency}
            />
          </div>
        </div>
      </section>
      <section className="settings-section">
        <h2>Your data</h2>
        <div className="settings-group panel">
          <div className="settings-row">
            <span className="setting-icon">
              <Trash2 size={18} />
            </span>
            <div>
              <strong>Delete this background</strong>
              <p>Remove its facts, drafts, captures, notes and history.</p>
            </div>
            <Button
              disabled={!profile}
              onClick={() => {
                setAck(false);
                setError("");
                setConfirmDelete(true);
              }}
            >
              Delete background
            </Button>
          </div>
        </div>
      </section>
      <div className="settings-links">
        <Link to="/review">
          Interface review
          <ArrowRight size={14} />
        </Link>
        <a href="/docs" target="_blank" rel="noreferrer">
          API reference
          <ArrowRight size={14} />
        </a>
      </div>
      <Modal
        open={confirmDelete}
        onOpenChange={(open) => {
          if (!deleting) setConfirmDelete(open);
        }}
        title="Delete this background?"
        description="Its private records will be permanently removed from this application."
        footer={
          <>
            <Button onClick={() => setConfirmDelete(false)} disabled={deleting}>
              Keep my background
            </Button>
            <Button
              busy={deleting}
              disabled={!ack}
              onClick={() => void remove()}
            >
              <Trash2 size={15} />
              Delete background
            </Button>
          </>
        }
      >
        <p>
          This removes the open background and its drafts, captured messages,
          notes and activity. Downloaded files and separate backups will remain
          where you saved them.
        </p>
        <label className="check-row">
          <input
            type="checkbox"
            checked={ack}
            onChange={(event) => setAck(event.target.checked)}
          />
          I understand this cannot be undone.
        </label>
        {error && <ErrorNotice message={error} />}
      </Modal>
    </div>
  );
}
