import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  Bot,
  Boxes,
  ChartColumn,
  ChevronsUpDown,
  FolderGit2,
  GitCompareArrows,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Play,
  Settings,
  Sparkles,
  Sun,
  UserRound,
  Users,
  Webhook,
  X,
} from "lucide-react";

import {
  formatRoute,
  type AppRoute,
  type Section,
} from "../../lib/app-route";

import type {
  CurrentUser,
} from "../../types/auth";

import type {
  ExecutionSummary,
} from "../../types/execution-job";

import {
  HOSTED,
} from "../../lib/platform";

import {
  useTheme,
} from "../../theme";

import {
  statusColor,
} from "../dashboard/chart-colors";

import {
  jobStatusLabel,
} from "../JobStatusPill";

import {
  Logo,
  Wordmark,
} from "./Logo";

const NAV: { title: string; items: { section: Section; route: AppRoute; label: string; icon: ReactNode }[] }[] = [
  {
    title: "Run",
    items: [
      { section: "DASHBOARD", route: { view: "SECTION", section: "DASHBOARD" }, label: "Dashboard", icon: <LayoutDashboard size={16} /> },
      { section: "PROJECTS", route: { view: "SECTION", section: "PROJECTS" }, label: "Projects", icon: <FolderGit2 size={16} /> },
      { section: "EXECUTIONS", route: { view: "SECTION", section: "EXECUTIONS" }, label: "Executions", icon: <Play size={16} /> },
      { section: "HISTORY", route: { view: "SECTION", section: "HISTORY" }, label: "History", icon: <History size={16} /> },
    ],
  },
  {
    title: "Understand",
    items: [
      { section: "REPORTS", route: { view: "SECTION", section: "REPORTS" }, label: "Reports", icon: <ChartColumn size={16} /> },
      { section: "COMPARE", route: { view: "SECTION", section: "COMPARE" }, label: "Compare", icon: <GitCompareArrows size={16} /> },
      { section: "AI_INSIGHTS", route: { view: "AI" }, label: "AI Insights", icon: <Sparkles size={16} /> },
    ],
  },
  {
    title: "Set up",
    items: [
      ...(HOSTED ? [] : [{ section: "ENVIRONMENTS" as const, route: { view: "SECTION" as const, section: "ENVIRONMENTS" as const }, label: "Environments", icon: <Boxes size={16} /> }]),
      { section: "INTEGRATIONS", route: { view: "SECTION", section: "INTEGRATIONS" }, label: "Integrations", icon: <Webhook size={16} /> },
      { section: "SETTINGS", route: { view: "SETTINGS", tab: "PROFILE" }, label: "Settings", icon: <Settings size={16} /> },
    ],
  },
];

const RECENT_TICKS = 22;

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("") || "?";
}

/** Menu with one highlight that slides to the current section. */
function Navigation({ active, activeRuns }: { active: Section; activeRuns: number }) {
  const list = useRef<HTMLElement | null>(null);
  const [highlight, setHighlight] = useState<{ top: number; height: number } | null>(null);

  useLayoutEffect(() => {
    const nav = list.current;
    if (!nav) return;
    const measure = () => {
      const item = nav.querySelector<HTMLElement>("[aria-current='page']");
      if (item) setHighlight({ top: item.offsetTop, height: item.offsetHeight });
    };
    measure();
    // The rows move when the text size or the styles settle after the first paint.
    const observer = new ResizeObserver(measure);
    nav.querySelectorAll("div").forEach((group) => observer.observe(group));
    return () => observer.disconnect();
  }, [active]);

  return (
    <nav ref={list} aria-label="Main" className="relative flex-1 overflow-y-auto px-3 pb-3">
      {highlight && (
        <span aria-hidden className="absolute inset-x-3 top-0 rounded-control bg-[linear-gradient(90deg,rgb(63_108_240/0.42),rgb(63_108_240/0.16))] shadow-[inset_3px_0_0_var(--brand-cyan)] transition-transform duration-[380ms] ease-[var(--ease)]" style={{ height: highlight.height, transform: `translateY(${highlight.top}px)` }} />
      )}
      {NAV.map((group) => (
        <div key={group.title} className="pt-4 first:pt-1">
          <div className="px-2.5 pb-1 text-[11.5px] text-[var(--text-quaternary)]">{group.title}</div>
          {group.items.map((item) => {
            const current = item.section === active;
            return (
              <a key={item.section} href={formatRoute(item.route)} aria-current={current ? "page" : undefined}
                className={`relative flex h-9 items-center gap-3 rounded-control px-3 text-[13.5px] transition-colors ${current ? "font-semibold text-white" : "font-medium text-[var(--text-secondary)] hover:bg-[var(--fill-tertiary)] hover:text-[var(--text-primary)]"}`}>
                <span className={item.section === "AI_INSIGHTS" ? "text-[var(--ai-strong)]" : current ? "" : "text-[var(--text-quaternary)]"}>{item.icon}</span>
                {item.label}
                {item.section === "EXECUTIONS" && activeRuns > 0 && (
                  <span className="animate-pop-in ml-auto min-w-5 rounded-chip bg-[var(--accent-fill)] px-1.5 text-center text-[11px] font-semibold leading-[18px] text-white tabular-nums">{activeRuns}</span>
                )}
              </a>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/** The workspace's pulse: one tick per recent execution, colored by its real outcome. */
function RecentRuns({ jobs, onOpen }: { jobs: ExecutionSummary[]; onOpen: (job: ExecutionSummary) => void }) {
  const recent = jobs.slice(0, RECENT_TICKS).reverse();
  if (recent.length === 0) return null;

  return (
    <div className="border-t border-[var(--hairline)] px-5 py-3">
      <div className="mb-1.5 flex justify-between text-[11.5px] text-[var(--text-quaternary)]"><span>Latest runs</span><span>newest last</span></div>
      <div className="flex h-5 justify-end gap-[3px]">
        {recent.map((job, index) => (
          <button key={job.id} type="button" onClick={() => onOpen(job)}
            aria-label={`${job.projectName}: ${jobStatusLabel(job.status)}`} title={`${job.projectName} · ${jobStatusLabel(job.status)}`}
            className={`qn-tick h-full max-w-[7px] flex-1 rounded-[2px] transition-opacity hover:opacity-60 ${job.status === "RUNNING" ? "animate-pulse" : ""}`}
            style={{ background: statusColor(job.status), animationDelay: `${index * 14}ms` }} />
        ))}
      </div>
    </div>
  );
}

function AccountMenu({ user, onSignOut }: { user: CurrentUser; onSignOut: () => void }) {
  const { theme, toggleTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement | null>(null);
  const admin = user.role === "ADMIN";

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const links: { route: AppRoute; label: string; icon: ReactNode }[] = [
    { route: { view: "SETTINGS", tab: "PROFILE" }, label: "Account and security", icon: <UserRound size={15} /> },
    ...(admin ? [
      { route: { view: "SETTINGS", tab: "TEAM" } as AppRoute, label: "Team and invitations", icon: <Users size={15} /> },
      { route: { view: "SETTINGS", tab: "AI" } as AppRoute, label: "AI provider", icon: <Bot size={15} /> },
    ] : []),
  ];
  const item = "flex h-8 w-full items-center gap-2.5 rounded-chip px-2.5 text-left text-[13px] text-[var(--text-secondary)] transition-colors hover:bg-[var(--fill-tertiary)] hover:text-[var(--text-primary)]";

  return (
    <div ref={root} className="relative flex items-center gap-1 border-t border-[var(--hairline)] p-2.5">
      {open && (
        <div className="animate-pop-in absolute inset-x-2.5 bottom-[calc(100%-4px)] z-10 rounded-panel border border-[var(--hairline-strong)] bg-[var(--surface-elevated)] p-1.5 shadow-pop">
          {links.map((link) => <a key={link.label} href={formatRoute(link.route)} onClick={() => setOpen(false)} className={item}>{link.icon}{link.label}</a>)}
          <div className="my-1 h-px bg-[var(--hairline)]" />
          <button type="button" onClick={onSignOut} className={item}><LogOut size={15} />Sign out</button>
        </div>
      )}
      <button type="button" aria-expanded={open} onClick={() => setOpen((current) => !current)} className="flex min-w-0 flex-1 items-center gap-2.5 rounded-control p-1.5 text-left transition-colors hover:bg-[var(--fill-tertiary)]">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-control bg-[var(--accent-fill)] text-[11px] font-semibold text-white">{initials(user.name)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] font-medium leading-4">{user.name}</span>
          <span className="block truncate text-[11.5px] leading-4 text-[var(--text-quaternary)]">{admin ? "Administrator" : "Member"}</span>
        </span>
        <ChevronsUpDown size={14} className="shrink-0 text-[var(--text-quaternary)]" />
      </button>
      <button type="button" onClick={toggleTheme} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"} className="qn-btn qn-btn-ghost qn-btn-icon">
        {theme === "dark" ? <Sun size={16} /> : <Moon size={16} />}
      </button>
    </div>
  );
}

/** Frame of the signed-in workspace: menu, recent runs, account, and the current screen. */
export function AppShell({ active, jobs, user, onOpenJob, onSignOut, children }: { active: Section; jobs: ExecutionSummary[]; user: CurrentUser; onOpenJob: (job: ExecutionSummary) => void; onSignOut: () => void; children: ReactNode }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const activeRuns = jobs.filter((job) => job.status === "RUNNING" || job.status === "QUEUED").length;

  // On small screens the menu is a drawer: choosing a destination closes it.
  useEffect(() => {
    const close = () => setMenuOpen(false);
    window.addEventListener("hashchange", close);
    return () => window.removeEventListener("hashchange", close);
  }, []);

  return (
    <div className="qn-canvas min-h-screen lg:pl-[228px]">
      {menuOpen && <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="qn-overlay fixed inset-0 z-30 lg:hidden" />}

      <aside className={`fixed inset-y-0 left-0 z-40 flex w-[228px] on-night qn-side flex-col border-r border-[var(--hairline)] transition-[transform,visibility] duration-[240ms] ease-[var(--ease)] lg:visible lg:translate-x-0 ${menuOpen ? "visible translate-x-0" : "invisible -translate-x-full"}`}>
        <div className="flex h-[58px] shrink-0 items-center justify-between px-5">
          <a href="#/" className="flex items-center gap-2.5 text-[16.5px]"><Logo size={28} /><Wordmark /></a>
          <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)} className="qn-btn qn-btn-ghost qn-btn-icon lg:hidden"><X size={17} /></button>
        </div>
        <Navigation active={active} activeRuns={activeRuns} />
        <RecentRuns jobs={jobs} onOpen={onOpenJob} />
        <AccountMenu user={user} onSignOut={onSignOut} />
      </aside>

      <div className="sticky top-0 z-20 flex h-12 items-center gap-2 border-b border-[var(--hairline)] bg-[var(--surface)] px-3 lg:hidden">
        <button type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)} className="qn-btn qn-btn-ghost qn-btn-icon"><Menu size={18} /></button>
        <span className="flex items-center gap-2 text-[15px]"><Logo size={24} /><Wordmark /></span>
      </div>

      <main className="mx-auto max-w-[1480px] px-4 py-7 sm:px-6 lg:px-9">{children}</main>
    </div>
  );
}
