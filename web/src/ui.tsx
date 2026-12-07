import {
  type ButtonHTMLAttributes,
  type ReactNode,
  useEffect,
  useRef,
} from "react";
import * as Dialog from "@radix-ui/react-dialog";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronDown,
  ExternalLink,
  FileText,
  LoaderCircle,
  MoreHorizontal,
  X,
} from "lucide-react";
import type { Evidence, Match } from "./types";
import { useBlocker } from "react-router-dom";

export function Button({
  children,
  variant = "secondary",
  busy = false,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "quiet";
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || busy}
      className={`button ${variant} ${className}`}
      aria-busy={busy || undefined}
    >
      {busy && (
        <LoaderCircle size={16} className="spinner" aria-hidden="true" />
      )}
      {children}
    </button>
  );
}
export function IconButton({
  label,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      {...props}
      className={`icon-button ${props.className || ""}`}
      aria-label={label}
      title={label}
    >
      {children}
    </button>
  );
}
export function Logo() {
  return (
    <span className="brand">
      <svg
        className="brand-mark"
        viewBox="0 0 48 48"
        fill="none"
        aria-hidden="true"
      >
        <use className="brand-ribbon" href="/proofr-logo.svg#proofr-ribbon" />
        <use className="brand-fold" href="/proofr-logo.svg#proofr-fold" />
      </svg>
      <svg className="brand-wordmark" viewBox="0 0 96.84 40" aria-hidden="true">
        <use href="/proofr-logo.svg#proofr-wordmark" />
      </svg>
      <span className="sr-only">Proofr</span>
    </span>
  );
}
export function PageLines() {
  return (
    <svg
      className="page-lines"
      viewBox="0 0 1440 1400"
      preserveAspectRatio="none"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        vectorEffect="non-scaling-stroke"
        d="M-120 230H300C328 230 350 208 350 180V105C350 82 368 64 391 64H1039C1062 64 1080 82 1080 105V365C1080 388 1062 406 1039 406H830"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M350 124L715 345L1080 124M602 248H940M602 280H892"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M1550 620H1206C1180 620 1158 642 1158 668V870C1158 896 1136 918 1110 918H382C356 918 334 940 334 966V1156C334 1182 312 1204 286 1204H-80"
      />
      <path
        vectorEffect="non-scaling-stroke"
        d="M520 725H1070C1093 725 1112 744 1112 767V1098C1112 1121 1093 1140 1070 1140H520C497 1140 478 1121 478 1098V767C478 744 497 725 520 725ZM478 787L795 980L1112 787M660 1032H930"
      />
    </svg>
  );
}
export function Avatar({
  name,
  small = false,
}: {
  name: string;
  small?: boolean;
}) {
  return (
    <span className={`avatar ${small ? "small" : ""}`} aria-hidden="true">
      {name
        .split(" ")
        .map((p) => p[0])
        .filter(Boolean)
        .slice(0, 2)
        .join("")}
    </span>
  );
}
export function Status({
  children,
  icon = <Check size={13} />,
}: {
  children: ReactNode;
  icon?: ReactNode;
}) {
  return (
    <span className="status">
      {icon}
      {children}
    </span>
  );
}
export function Notice({
  children,
  action,
  title,
}: {
  children: ReactNode;
  title?: string;
  action?: ReactNode;
}) {
  return (
    <div className="notice" role="status">
      <AlertCircle size={17} aria-hidden="true" />
      <div>
        {title && <strong>{title}</strong>}
        <div>{children}</div>
        {action && <div className="notice-actions">{action}</div>}
      </div>
    </div>
  );
}
export function ErrorNotice({
  message,
  retry,
}: {
  message: string;
  retry?: () => void;
}) {
  return (
    <div className="notice error" role="alert">
      <AlertCircle size={18} aria-hidden="true" />
      <div>
        <strong>Something needs your attention</strong>
        <p>{message}</p>
        {retry && <Button onClick={retry}>Try again</Button>}
      </div>
    </div>
  );
}
export function Empty({
  icon = <FileText size={26} />,
  title,
  children,
  action,
}: {
  icon?: ReactNode;
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-symbol" aria-hidden="true">
        {icon}
      </div>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Loading({
  label = "Loading",
  rows = 5,
}: {
  label?: string;
  rows?: number;
}) {
  return (
    <div aria-busy="true" aria-label={label} className="loading-state">
      <span className="sr-only" role="status">
        {label}
      </span>
      {Array.from({ length: rows }, (_, i) => (
        <div className="skeleton-row" key={i}>
          <div className="skeleton-avatar" />
          <div className="skeleton-lines">
            <span />
            <span />
          </div>
          <span className="skeleton-short" />
        </div>
      ))}
    </div>
  );
}
export function Modal({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  sheet = false,
  wide = false,
  className = "",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  sheet?: boolean;
  wide?: boolean;
  className?: string;
}) {
  const returnFocus = useRef<HTMLElement | null>(null);
  const wasOpen = useRef(false);
  if (open && !wasOpen.current)
    returnFocus.current = document.activeElement as HTMLElement;
  wasOpen.current = open;
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className={`dialog-content ${sheet ? "sheet" : ""} ${wide ? "wide" : ""} ${className}`}
          onCloseAutoFocus={(event) => {
            if (returnFocus.current?.isConnected) {
              event.preventDefault();
              returnFocus.current.focus();
            }
          }}
        >
          <header className="dialog-header">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Description className={description ? "" : "sr-only"}>
                {description || title}
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <IconButton label="Close">
                <X size={18} />
              </IconButton>
            </Dialog.Close>
          </header>
          <div className="dialog-body">{children}</div>
          {footer && <footer className="dialog-footer">{footer}</footer>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function Menu({
  label = "More options",
  items,
}: {
  label?: string;
  items: {
    label: string;
    onSelect: () => void;
    icon?: ReactNode;
    disabled?: boolean;
  }[];
}) {
  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <IconButton label={label}>
          <MoreHorizontal size={19} />
        </IconButton>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="dropdown" sideOffset={6} align="end">
          {items.map((item) => (
            <Dropdown.Item
              className="dropdown-item"
              disabled={item.disabled}
              key={item.label}
              onSelect={item.onSelect}
            >
              {item.icon}
              {item.label}
            </Dropdown.Item>
          ))}
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
export function Source({
  evidence,
  label = "View source",
  excerpt,
}: {
  evidence?: Evidence;
  label?: string;
  excerpt?: string;
}) {
  return (
    <details className="source-disclosure">
      <summary>
        {label}
        <ChevronDown size={13} aria-hidden="true" />
      </summary>
      <div className="source-body">
        {excerpt && <blockquote>{excerpt}</blockquote>}
        {evidence && (
          <>
            <a href={evidence.url} target="_blank" rel="noreferrer">
              {new URL(evidence.url).hostname.replace("www.", "")}
              <ExternalLink size={12} />
            </a>
            <p>Checked {date(evidence.checked_on)}</p>
            <p>{evidence.note.replace(/\u2014/g, ".")}</p>
          </>
        )}
      </div>
    </details>
  );
}
export const maximums: Record<string, number> = {
  sector: 30,
  skills_product: 30,
  shared_background: 25,
  location: 15,
};
export function validScore(match: Match) {
  return (
    Object.keys(maximums).every(
      (key) =>
        Number.isInteger(match.components[key]) &&
        match.components[key] >= 0 &&
        match.components[key] <= maximums[key],
    ) &&
    Object.values(match.components).reduce((sum, n) => sum + n, 0) ===
      match.score
  );
}
export function Score({ match }: { match: Match }) {
  return (
    <span
      className="score"
      title="Relevance based on confirmed facts and preferences. This is not a hiring probability."
    >
      {validScore(match) ? (
        <>
          {match.score}
          <span> / 100</span>
        </>
      ) : (
        "Unavailable"
      )}
    </span>
  );
}
export function ScoreBreakdown({ match }: { match: Match }) {
  const labels: Record<string, string> = {
    sector: "Sector fit",
    skills_product: "Product relevance",
    shared_background: "Shared background",
    location: "Location",
  };
  return (
    <details className="score-breakdown">
      <summary>
        <span>How relevance is calculated</span>
        <Score match={match} />
        <ChevronDown size={14} />
      </summary>
      {validScore(match) ? (
        <div>
          {Object.keys(maximums).map((key) => (
            <div className="score-part" key={key}>
              <span>{labels[key]}</span>
              <span className="score-bar">
                <span
                  style={{
                    width: `${(match.components[key] / maximums[key]) * 100}%`,
                  }}
                />
              </span>
              <span>
                {match.components[key]} / {maximums[key]}
              </span>
            </div>
          ))}
          <p className="meta">
            A relevance heuristic, not a prediction of hiring or replies.
          </p>
        </div>
      ) : (
        <p className="meta">
          This score could not be validated. Please refresh the recommendations.
        </p>
      )}
    </details>
  );
}
export function date(value?: string | null) {
  if (!value) return "Not recorded";
  const parsed = new Date(value);
  return isNaN(+parsed)
    ? "Not recorded"
    : new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(parsed);
}
export function time(value?: string | null) {
  if (!value) return "No activity yet";
  const parsed = new Date(
    value.endsWith("Z") || /[+-]\d\d:\d\d$/.test(value) ? value : value + "Z",
  );
  return isNaN(+parsed)
    ? "Not recorded"
    : new Intl.DateTimeFormat("en-IN", {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      }).format(parsed);
}
export const sectorLabel = (value: string) =>
  ({
    saas: "SaaS",
    fintech: "Fintech",
    edtech: "Education",
    ai: "AI products",
    "hr-tech": "People & work",
    healthcare: "Healthcare",
    insurance: "Insurance",
    marketplace: "Marketplaces",
    logistics: "Logistics",
    climate: "Climate",
    proptech: "Property",
  })[value] || value;
export function NextButton({
  children = "Continue",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Button {...props} variant="primary">
      {children}
      <ArrowRight size={16} />
    </Button>
  );
}
export function useTitle(title: string) {
  useEffect(() => {
    document.title = `${title} | Proofr`;
  }, [title]);
}
export function UnsavedGuard({
  dirty,
  onDiscard,
}: {
  dirty: boolean;
  onDiscard?: () => void;
}) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty &&
      currentLocation.pathname + currentLocation.search !==
        nextLocation.pathname + nextLocation.search,
  );
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (dirty) {
        event.preventDefault();
        event.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return (
    <Modal
      open={blocker.state === "blocked"}
      onOpenChange={(open) => {
        if (!open && blocker.state === "blocked") blocker.reset();
      }}
      title="Keep your changes?"
      description="You have changes that have not been saved."
      footer={
        <>
          <Button
            onClick={() => {
              if (blocker.state === "blocked") {
                onDiscard?.();
                blocker.proceed();
              }
            }}
          >
            Leave without saving
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              if (blocker.state === "blocked") blocker.reset();
            }}
          >
            Keep editing
          </Button>
        </>
      }
    >
      <p>
        Your saved version will stay as it is. Choose Keep editing to finish and
        save the text you are working on.
      </p>
    </Modal>
  );
}
