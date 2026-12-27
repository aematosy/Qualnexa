import {
  useState,
  type ReactNode,
} from "react";

import {
  Check,
  Copy,
  KeyRound,
  Lock,
  TriangleAlert,
  X,
} from "lucide-react";

export type SettingSource = "environment" | "settings" | "default";

export interface SettingView {
  key: string;
  section: "ai" | "email" | "auth" | "access" | "storage" | "github" | "limits";
  type: "enum" | "string" | "url" | "secret" | "bool" | "int" | "domains" | "sender" | "text";
  label: string;
  help?: string;
  options?: string[];
  min?: number;
  max?: number;
  placeholder?: string;
  /** What applies while nobody chooses. */
  defaultValue?: string;
  /** AI provider this setting belongs to. */
  provider?: string;
  source: SettingSource;
  locked: boolean;
  value?: string;
  set: boolean;
  hint?: string;
  unreadable?: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

/** Pending edits: a string/boolean sets the value, `null` clears it. */
export type Draft = Record<string, string | boolean | null>;

export function Panel({ title, description, actions, children }: { title: string; description?: string; icon?: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <section className="panel rounded-panel p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <div>
            <h3 className="text-[14.5px] font-semibold tracking-tight">{title}</h3>
            {description && <p className="mt-0.5 max-w-xl text-[12px] leading-5 text-[var(--text-tertiary)]">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </section>
  );
}

export function StatusChip({ tone, children }: { tone: "ok" | "warn" | "off" | "info"; children: ReactNode }) {
  const style = tone === "ok"
    ? "bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]"
    : tone === "warn"
      ? "bg-[var(--warning-soft-surface)] text-[var(--badge-orange-text)]"
      : tone === "info"
        ? "bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]"
        : "bg-[var(--fill-tertiary)] text-[var(--text-tertiary)]";
  const dot = tone === "ok" ? "var(--status-passed)" : tone === "warn" ? "var(--status-error)" : tone === "info" ? "var(--accent-strong)" : "var(--text-quaternary)";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-chip px-2.5 py-1 text-[11px] font-semibold ${style}`}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: dot }} />
      {children}
    </span>
  );
}

export function Button({ tone = "secondary", children, ...props }: { tone?: "primary" | "secondary" | "danger" } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...props} className={`qn-btn qn-btn-${tone} ${props.className ?? ""}`}>{children}</button>;
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <div className="mb-1 text-[11.5px] font-semibold text-[var(--text-secondary)]">{label}</div>
      <div className="flex items-center gap-2 rounded-control border border-[var(--hairline)] bg-[var(--fill-quinary)] px-3 py-2">
        <code className="min-w-0 flex-1 truncate font-mono text-[11.5px]">{value}</code>
        <button
          type="button"
          onClick={() => { void navigator.clipboard?.writeText(value); setCopied(true); window.setTimeout(() => setCopied(false), 1500); }}
          className="inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--accent-strong)]"
        >
          {copied ? <Check size={13} /> : <Copy size={13} />}{copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}

const inputClass = "qn-input w-full";

/**
 * One editable setting. Secrets are write-only: the field starts empty,
 * shows whether a value is set (and its last 4 characters) and can be
 * replaced or cleared. Values set by the environment are locked.
 */
export function SettingControl({ setting, draft, onChange, labelOverride }: { setting: SettingView; draft: Draft; onChange: (key: string, value: string | boolean | null | undefined) => void; labelOverride?: string }) {
  const pending = Object.prototype.hasOwnProperty.call(draft, setting.key);
  const pendingValue = draft[setting.key];
  const label = labelOverride ?? setting.label;

  const header = (
    <div className="mb-1 flex items-center gap-2">
      <span className="text-[11.5px] font-semibold text-[var(--text-secondary)]">{label}</span>
      {setting.locked && <span className="inline-flex items-center gap-1 rounded-chip bg-[var(--fill-tertiary)] px-2 py-px text-[10px] font-semibold text-[var(--text-tertiary)]" title="Defined by an environment variable of the backend; it wins over the value saved here."><Lock size={10} />Set by environment</span>}
      {setting.unreadable && <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--badge-orange-text)]"><TriangleAlert size={11} />Saved value unreadable: enter it again</span>}
      {pending && <span className="text-[10.5px] font-semibold text-[var(--accent-strong)]">Unsaved</span>}
    </div>
  );

  const help = setting.help && <p className="mt-1 text-[11px] leading-4 text-[var(--text-quaternary)]">{setting.help}</p>;

  if (setting.type === "secret") {
    const cleared = pending && pendingValue === null;
    return (
      <div>
        {header}
        <div className="flex items-center gap-2">
          <span className="relative flex-1">
            <KeyRound size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-quaternary)]" />
            <input
              type="password"
              autoComplete="new-password"
              disabled={setting.locked}
              value={typeof pendingValue === "string" ? pendingValue : ""}
              onChange={(event) => onChange(setting.key, event.target.value ? event.target.value : undefined)}
              placeholder={setting.locked ? `Set by environment ${setting.hint ?? ""}` : cleared ? "Will be removed on save" : setting.set ? `Saved ${setting.hint ?? ""} · type to replace` : "Not set · paste the key"}
              className={`${inputClass} pl-8 font-mono`}
            />
          </span>
          {setting.set && !setting.locked && !cleared && <Button tone="danger" onClick={() => onChange(setting.key, null)} title="Remove the saved value"><X size={13} />Clear</Button>}
          {cleared && <Button onClick={() => onChange(setting.key, undefined)}>Undo</Button>}
        </div>
        {help}
      </div>
    );
  }

  const current = pending ? pendingValue : setting.value ?? (setting.type === "bool" ? setting.defaultValue : undefined);

  if (setting.type === "bool") {
    const on = current === true || current === "true";
    return (
      <div>
        {header}
        <button
          type="button"
          role="switch"
          aria-checked={on}
          disabled={setting.locked}
          onClick={() => onChange(setting.key, !on)}
          className={`relative h-6 w-11 rounded-full transition disabled:opacity-50 ${on ? "bg-[var(--status-passed)]" : "bg-[var(--fill-secondary,var(--fill-tertiary))]"}`}
        >
          <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${on ? "left-[22px]" : "left-0.5"}`} />
        </button>
        {help}
      </div>
    );
  }

  if (setting.type === "enum") {
    return (
      <div>
        {header}
        <select disabled={setting.locked} value={typeof current === "string" ? current : ""} onChange={(event) => onChange(setting.key, event.target.value || null)} className={inputClass}>
          <option value="">Default</option>
          {setting.options?.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
        {help}
      </div>
    );
  }

  if (setting.type === "text") {
    return (
      <div>
        {header}
        <textarea rows={4} maxLength={4000} aria-label={label} disabled={setting.locked} value={typeof current === "string" ? current : ""} placeholder={setting.placeholder}
          onChange={(event) => onChange(setting.key, event.target.value === "" ? (setting.set ? null : undefined) : event.target.value)} className={`${inputClass} !h-auto resize-y py-2 leading-5`} />
        {help}
      </div>
    );
  }

  return (
    <div>
      {header}
      <input
        type={setting.type === "int" ? "number" : "text"}
        min={setting.min}
        max={setting.max}
        disabled={setting.locked}
        value={typeof current === "string" ? current : current === null ? "" : ""}
        onChange={(event) => onChange(setting.key, event.target.value === "" ? (setting.set ? null : undefined) : event.target.value)}
        placeholder={setting.placeholder ?? setting.defaultValue ?? "Default"}
        className={inputClass}
      />
      {help}
    </div>
  );
}

export function relativeTime(value?: string): string {
  if (!value) return "never";
  const diff = Date.now() - Date.parse(value);
  const future = diff < 0;
  const minutes = Math.round(Math.abs(diff) / 60_000);
  const text = minutes < 1 ? "just now" : minutes < 60 ? `${minutes} min` : minutes < 1440 ? `${Math.round(minutes / 60)} h` : `${Math.round(minutes / 1440)} d`;
  if (text === "just now") return text;
  return future ? `in ${text}` : `${text} ago`;
}
