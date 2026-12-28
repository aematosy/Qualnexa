import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  Check,
  Copy,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react";

/** Title, one line of context and the actions of a screen. */
export function PageHeader({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        <h1 className="qn-title truncate">{title}</h1>
        {description && <p className="mt-0.5 text-[13.5px] text-[var(--text-tertiary)]">{description}</p>}
      </div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </header>
  );
}

/** A titled surface. `flush` lets tables and lists reach the borders. */
export function Section({ title, description, actions, children, flush = false, className = "" }: { title: string; description?: ReactNode; actions?: ReactNode; children: ReactNode; flush?: boolean; className?: string }) {
  return (
    <section className={`panel min-w-0 overflow-hidden rounded-panel ${className}`}>
      <header className={`flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 pt-3.5 ${flush ? "border-b border-[var(--hairline)] pb-3" : "pb-3"}`}>
        <div className="min-w-0">
          <h2 className="text-[14px] font-semibold leading-5">{title}</h2>
          {description && <p className="text-[12px] text-[var(--text-quaternary)]">{description}</p>}
        </div>
        {actions}
      </header>
      <div className={flush ? "" : "px-4 pb-4"}>{children}</div>
    </section>
  );
}

export interface Stat {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  tone?: "passed" | "failed" | "error" | "running";
  extra?: ReactNode;
}

const STAT_COLUMNS: Record<number, string> = { 3: "sm:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4", 5: "sm:grid-cols-3 xl:grid-cols-5" };

/** Related figures, one card each. The tone marks which result a figure counts. */
export function StatRow({ stats, className = "mb-5" }: { stats: Stat[]; className?: string }) {
  return (
    <dl className={`qn-stagger grid grid-cols-2 gap-3 ${STAT_COLUMNS[stats.length] ?? ""} ${className}`}>
      {stats.map((stat) => (
        <div key={stat.label} className={`panel relative flex min-w-0 flex-col overflow-hidden rounded-panel px-4 py-3.5 ${stats.length === 5 ? "max-xl:last:col-span-2" : "max-sm:last:odd:col-span-2"}`}>
          {stat.tone && <span aria-hidden className="qn-grow-x absolute inset-x-0 top-0 h-[3px]" style={{ background: `var(--status-${stat.tone})` }} />}
          <dt className="flex items-center gap-1.5 text-[12.5px] text-[var(--text-tertiary)]">
            {stat.label}
          </dt>
          <dd className="mt-1 flex items-end justify-between gap-2">
            <span className="text-[28px] font-semibold leading-9 tracking-[-0.02em] tabular-nums">{stat.value}</span>
            {stat.extra}
          </dd>
          {stat.detail && <dd className="mt-0.5 text-[12px] text-[var(--text-quaternary)]">{stat.detail}</dd>}
        </div>
      ))}
    </dl>
  );
}

export function EmptyState({ icon, title, children, action }: { icon?: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-10 text-center">
      {icon && <span className="qn-float mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]">{icon}</span>}
      <p className="text-[15.5px] font-semibold">{title}</p>
      {children && <p className="mt-1 max-w-md text-[13px] leading-5 text-[var(--text-tertiary)]">{children}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Alert({ title, children, onRetry, className = "mb-5" }: { title?: string; children: ReactNode; onRetry?: () => void; className?: string }) {
  return (
    <div role="alert" className={`flex items-start gap-2.5 rounded-control border border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] px-3.5 py-2.5 text-[13px] leading-5 text-[var(--badge-red-text)] ${className}`}>
      <TriangleAlert size={15} className="mt-0.5 shrink-0" />
      <div className="min-w-0 flex-1 break-words">{title && <span className="font-semibold">{title}. </span>}{children}</div>
      {onRetry && <button type="button" onClick={onRetry} className="shrink-0 font-semibold hover:underline">Try again</button>}
    </div>
  );
}

export function RefreshButton({ onClick, loading = false }: { onClick: () => void; loading?: boolean }) {
  return (
    <button type="button" onClick={onClick} aria-label="Refresh" title="Refresh" className="qn-btn qn-btn-secondary qn-btn-icon">
      <RefreshCw size={15} className={loading ? "animate-spin" : ""} />
    </button>
  );
}

export function Segmented<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: { value: T; label: string }[]; onChange: (value: T) => void }) {
  const active = Math.max(0, options.findIndex((option) => option.value === value));
  return (
    <div role="radiogroup" aria-label={label} className="relative grid h-[34px] auto-cols-fr grid-flow-col rounded-control border border-[var(--hairline-strong)] bg-[var(--fill-tertiary)] p-[3px]">
      <span
        aria-hidden
        className="absolute bottom-[3px] left-[3px] top-[3px] rounded-chip bg-[var(--surface-elevated)] shadow-[0_1px_3px_rgba(0,0,0,0.12)] transition-transform duration-200"
        style={{ width: `calc((100% - 6px) / ${options.length})`, transform: `translateX(${active * 100}%)` }}
      />
      {options.map((option) => (
        <button key={option.value} type="button" role="radio" aria-checked={option.value === value} onClick={() => onChange(option.value)}
          className={`relative px-3 text-[12.5px] font-medium transition-colors ${option.value === value ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function CopyButton({ value, label = "Copy" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 1500);
    return () => window.clearTimeout(timer);
  }, [copied]);

  return (
    <button type="button" onClick={() => void navigator.clipboard?.writeText(value).then(() => setCopied(true)).catch(() => undefined)}
      aria-label={label} title={label} className="inline-flex items-center gap-1 rounded-chip p-1 text-[12px] text-[var(--text-quaternary)] transition-colors hover:bg-[var(--fill-tertiary)] hover:text-[var(--text-primary)]">
      {copied ? <Check size={13} className="text-[var(--badge-green-text)]" /> : <Copy size={13} />}
      {copied && "Copied"}
    </button>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`qn-skeleton ${className}`} aria-hidden />;
}

/** Shape of a screen while its code or data arrives. Appears only if that takes a moment. */
export function PageSkeleton({ header = true }: { header?: boolean }) {
  return (
    <div className="qn-late" role="status" aria-label="Loading">
      {header && <Skeleton className="mb-6 h-7 w-48" />}
      <Skeleton className="mb-5 h-[92px] rounded-panel" />
      <Skeleton className="mb-5 h-[260px] rounded-panel" />
      <Skeleton className="h-[180px] rounded-panel" />
    </div>
  );
}

export function RowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <div className="qn-late space-y-3 p-4" role="status" aria-label="Loading">
      {Array.from({ length: rows }, (_, index) => <Skeleton key={index} className="h-8" />)}
    </div>
  );
}

const openDialogs: symbol[] = [];

/**
 * Behaviour every modal shares: Escape closes the topmost one, Tab stays
 * inside, the page behind does not scroll and focus returns where it was.
 */
export function useModal<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T | null>(null);
  const close = useRef(onClose);

  useEffect(() => { close.current = onClose; }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const id = Symbol("dialog");
    const previous = document.activeElement as HTMLElement | null;
    openDialogs.push(id);
    document.documentElement.style.overflow = "hidden";
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus({ preventScroll: true });

    function onKeyDown(event: KeyboardEvent) {
      if (openDialogs.at(-1) !== id) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close.current();
      } else if (event.key === "Tab" && ref.current) {
        const items = [...ref.current.querySelectorAll<HTMLElement>("a[href],button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled),[tabindex='0']")].filter((item) => item.offsetParent !== null);
        const first = items[0];
        const last = items.at(-1);
        const current = document.activeElement;
        if (!first || !last) return;
        if (!ref.current.contains(current) || (event.shiftKey && (current === first || current === ref.current))) {
          event.preventDefault();
          (event.shiftKey ? last : first).focus();
        } else if (!event.shiftKey && current === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      openDialogs.splice(openDialogs.indexOf(id), 1);
      if (openDialogs.length === 0) document.documentElement.style.overflow = "";
      previous?.focus?.({ preventScroll: true });
    };
  }, [open]);

  return ref;
}

export function Dialog({ title, description, onClose, footer, children, width = "max-w-3xl", flush = false }: { title: string; description?: ReactNode; onClose: () => void; footer?: ReactNode; children: ReactNode; width?: string; flush?: boolean }) {
  const ref = useModal<HTMLDivElement>(true, onClose);
  return (
    <div className="qn-overlay fixed inset-0 z-50 flex items-center justify-center p-4">
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className={`panel animate-pop-in flex max-h-[90vh] w-full flex-col overflow-hidden rounded-panel shadow-pop outline-none ${width}`}>
        <header className="flex items-start justify-between gap-4 border-b border-[var(--hairline)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="truncate text-[15px] font-semibold leading-6">{title}</h2>
            {description && <p className="truncate text-[12.5px] text-[var(--text-tertiary)]">{description}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="qn-btn qn-btn-ghost qn-btn-icon -mr-2"><X size={17} /></button>
        </header>
        <div className={`min-h-0 flex-1 overflow-y-auto ${flush ? "" : "p-5"}`}>{children}</div>
        {footer && <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-[var(--hairline)] bg-[var(--fill-quinary)] px-5 py-3">{footer}</footer>}
      </div>
    </div>
  );
}

export function Switch({ label, checked, disabled = false, title, onChange }: { label: string; checked: boolean; disabled?: boolean | undefined; title?: string | undefined; onChange: (checked: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-label={label} aria-checked={checked} disabled={disabled} title={title} onClick={() => onChange(!checked)}
      className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-200 disabled:opacity-50 ${checked ? "bg-[var(--accent-fill)]" : "bg-[var(--hairline-heavy)]"}`}>
      <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${checked ? "translate-x-5" : ""}`} />
    </button>
  );
}
