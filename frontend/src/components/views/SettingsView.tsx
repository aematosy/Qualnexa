import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Activity, Bell, Bot, Cloud, Contrast, FolderLock, Gauge, Info, KeyRound, Laptop, Mail, Play, SlidersHorizontal, UserRound, UsersRound, Wrench, Workflow, type LucideIcon } from "lucide-react";

import type { Session } from "../auth/AuthGate";
import type { DoctorReport } from "../../types/environment";
import { HOSTED } from "../../lib/platform";
import { formatRoute, type SettingsTab } from "../../lib/app-route";
import { formatBytes, formatDateTime } from "../../lib/execution-format";
import { useTheme } from "../../theme";
import { ComputersSettings } from "../settings/ComputersSettings";
import { ConfigSettings } from "../settings/ConfigSettings";
import { NotificationsSettings } from "../settings/NotificationsSettings";
import { ProfileSettings } from "../settings/ProfileSettings";
import { AppearanceSettings } from "../settings/AppearanceSettings";
import { ActivitySettings } from "../settings/ActivitySettings";
import { TeamSettings } from "../settings/TeamSettings";
import { UsageSettings } from "../settings/UsageSettings";
import { Alert, PageHeader, RefreshButton, RowsSkeleton, Section } from "../ui";

interface SettingsSummary {
  general: { workspaceName: string; description: string; timezone: string; language: string; dateTimeFormat: string; frontendUrl: string; backendUrl: string; backendStatus: string; version: string };
  execution: { defaultTimeoutMinutes: number; processKillGracePeriodSeconds: number; maximumConcurrentExecutions: number; maximumConcurrentPerProject: number; retryPolicy: { enabled: boolean; maxRetries: number; onlyTechnicalFailures: boolean } };
  projectAccess: { allowedRoots: { path: string; exists: boolean }[]; unrestricted: boolean };
  storage: { uploadDirectory: string; maxUploadZipBytes: number; maxUploadFileCount: number; files: { kind: "folder" | "s3"; location: string } };
  runtimes: DoctorReport;
  diagnostics: { backendStatus: string; filesystemPermissions: string; storageAccess: string; runtimeCheckGeneratedAt: string };
}

/** What a published Qualnexa tells: nothing about its machine. */
interface HostedSummary {
  general: { workspaceName: string; timezone: string; frontendUrl: string; version: string };
  ingestion: { maxBytes: number; maxFiles: number; maxPerMinute: number };
  /** Only for the owner. */
  storage?: "folder" | "s3";
  backup?: { last?: string; problem?: string };
}

const ADMIN_TABS: SettingsTab[] = ["TEAM", "USAGE", "ACTIVITY", "COMPUTERS", "GITHUB", "NOTIFICATIONS", "AI", "EMAIL", "SIGN_IN", "LIMITS", "STORAGE"];

/** Of the whole installation, not of each space. */
const OWNER_TABS: SettingsTab[] = ["EMAIL", "SIGN_IN", "LIMITS", "STORAGE"];

const GROUPS: { title: string; admin?: boolean; owner?: boolean; tabs: { id: SettingsTab; label: string }[] }[] = [
  { title: "Account", tabs: [{ id: "PROFILE", label: "Profile and security" }, { id: "APPEARANCE", label: "Appearance" }] },
  { title: "Workspace", admin: true, tabs: [{ id: "TEAM", label: "Team" }, ...(HOSTED ? [{ id: "COMPUTERS" as const, label: "Computers" }, { id: "GITHUB" as const, label: "GitHub" }] : []), { id: "NOTIFICATIONS", label: "Notifications" }, { id: "AI", label: "AI provider" }, { id: "USAGE", label: "Usage" }, { id: "ACTIVITY", label: "Activity" }] },
  { title: "This Qualnexa", owner: true, tabs: [{ id: "EMAIL", label: "Email" }, { id: "SIGN_IN", label: "Sign-in and access" }, { id: "LIMITS", label: "Limits" }, { id: "STORAGE", label: "Storage" }] },
  HOSTED ? { title: "Server", tabs: [{ id: "ABOUT", label: "About" }] } : { title: "Server", tabs: [{ id: "GENERAL", label: "General" }, { id: "EXECUTION", label: "Execution" }, { id: "RUNTIMES", label: "Runtimes and tools" }, { id: "PROJECT_ACCESS", label: "Project access" }, { id: "ABOUT", label: "About" }] },
];

const ICONS: Record<SettingsTab, LucideIcon> = {
  PROFILE: UserRound, APPEARANCE: Contrast,
  TEAM: UsersRound, COMPUTERS: Laptop, GITHUB: Workflow, NOTIFICATIONS: Bell, AI: Bot, USAGE: Gauge, ACTIVITY: Activity,
  EMAIL: Mail, SIGN_IN: KeyRound, LIMITS: SlidersHorizontal, STORAGE: Cloud,
  GENERAL: SlidersHorizontal, EXECUTION: Play, RUNTIMES: Wrench, PROJECT_ACCESS: FolderLock, ABOUT: Info,
};

function Rows({ rows }: { rows: [label: string, value: ReactNode][] }) {
  return (
    <dl className="divide-y divide-[var(--hairline)]">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-x-6 gap-y-0.5 px-4 py-2.5 text-[13px] sm:grid-cols-[220px_minmax(0,1fr)]">
          <dt className="text-[var(--text-tertiary)]">{label}</dt>
          <dd className="break-words font-medium">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function HostedAbout() {
  const [summary, setSummary] = useState<HostedSummary | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const response = await fetch("/api/settings/summary");
      if (!response.ok) throw new Error();
      setSummary((await response.json()) as HostedSummary);
    } catch {
      setError("Unable to load the server settings.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (error) return <Alert onRetry={() => void load()}>{error}</Alert>;
  if (!summary) return <div className="panel rounded-panel"><RowsSkeleton rows={6} /></div>;

  const { general, ingestion, backup } = summary;
  return <Section title="About" description="State of this Qualnexa" flush><Rows rows={[
    ["Address", general.frontendUrl],
    ["Version", general.version],
    ["Time zone", general.timezone],
    ...(backup ? [["Reports and evidence", summary.storage === "s3" ? "Cloud storage" : "Disk of the server"],
    ["Last backup", <>{backup.last ?? "None yet"}{backup.problem && <span className="block font-normal text-[var(--badge-orange-text)]">The next one could not be stored ({backup.problem}). Trying again every 10 minutes.</span>}</>]] as [string, ReactNode][] : []),
    ["Each publication", `Up to ${formatBytes(ingestion.maxBytes)} and ${ingestion.maxFiles} files`],
    ["Publications per project", `Up to ${ingestion.maxPerMinute} a minute`],
  ]} /></Section>;
}

/** Read-only facts of the server. Loaded only here: checking the tools takes a moment. */
function ServerSettings({ tab }: { tab: SettingsTab }) {
  const [settings, setSettings] = useState<SettingsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/settings/summary");
      if (!response.ok) throw new Error("Unable to load the server settings.");
      setSettings((await response.json()) as SettingsSummary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to load the server settings.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (error) return <Alert onRetry={() => void load()}>{error}</Alert>;
  if (!settings) return <div className="panel rounded-panel"><RowsSkeleton rows={6} /></div>;

  const { general, execution, projectAccess, storage, runtimes, diagnostics } = settings;
  const refresh = <RefreshButton onClick={() => void load()} loading={loading} />;

  if (tab === "EXECUTION") {
    return <Section title="Execution" description="Defaults the server applies to every framework" flush><Rows rows={[
      ["Default time limit", `${execution.defaultTimeoutMinutes} minutes`],
      ["Wait before forcing a stop", `${execution.processKillGracePeriodSeconds} seconds`],
      ["Runs at the same time", `Up to ${execution.maximumConcurrentExecutions}, and ${execution.maximumConcurrentPerProject} per project folder`],
      ["Automatic retries", execution.retryPolicy.enabled ? `Up to ${execution.retryPolicy.maxRetries}` : "Off"],
    ]} /></Section>;
  }

  if (tab === "RUNTIMES") {
    return <Section title="Runtimes and tools" description="Found on the machine where Qualnexa runs" actions={refresh} flush><Rows rows={[
      ...runtimes.tools.map((tool): [string, ReactNode] => [tool.displayName, tool.found ? tool.version ?? "Installed" : <span key="state" className="font-normal text-[var(--text-quaternary)]">Not found</span>]),
      ["Java versions", runtimes.jdks.length],
    ]} /></Section>;
  }

  if (tab === "PROJECT_ACCESS") {
    return (
      <Section title="Project access" description="Folders Qualnexa may browse and analyze" flush>
        {projectAccess.unrestricted
          ? <p className="px-4 py-4 text-[13px] text-[var(--badge-orange-text)]">Access is not restricted: Qualnexa can browse every folder its user can read.</p>
          : <Rows rows={projectAccess.allowedRoots.map((root) => [root.path, root.exists ? "Available" : <span key="state" className="text-[var(--badge-red-text)]">Folder not found</span>])} />}
      </Section>
    );
  }

  if (tab === "ABOUT") {
    return <Section title="About" description="State of this installation" actions={refresh} flush><Rows rows={[
      ["Version", general.version],
      ["Backend", diagnostics.backendStatus],
      ["Storage", diagnostics.storageAccess === "AVAILABLE" ? "Available" : "Not writable"],
      [storage.files.kind === "s3" ? "Files in the cloud" : "Files folder", storage.files.location],
      ["Upload limit", `${formatBytes(storage.maxUploadZipBytes)} or ${storage.maxUploadFileCount.toLocaleString("en-US")} files`],
      ["Checked", formatDateTime(diagnostics.runtimeCheckGeneratedAt)],
    ]} /></Section>;
  }

  return <Section title="General" description="How this workspace is set up" flush><Rows rows={[
    ["Workspace", general.workspaceName],
    ["Time zone", general.timezone],
    ["Language", general.language],
    ["Frontend address", general.frontendUrl],
    ["Backend address", general.backendUrl],
    ["Backend", general.backendStatus],
  ]} /></Section>;
}

export function SettingsView({ session, tab: requested, onOpenReport, onChooseFolder }: { session: Session; tab: SettingsTab; onChooseFolder: () => void; onOpenReport: (executionId: string) => void }) {
  const { theme, setTheme } = useTheme();
  const admin = session.user.role === "ADMIN";
  const { owner } = session.user;
  const closed = (!admin && ADMIN_TABS.includes(requested)) || (!owner && OWNER_TABS.includes(requested));
  const tab = closed ? "PROFILE" : requested;

  // The highlight slides to the chosen entry.
  const nav = useRef<HTMLElement>(null);
  const [mark, setMark] = useState<{ x: number; y: number; width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const place = () => {
      const entry = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
      if (entry) setMark({ x: entry.offsetLeft, y: entry.offsetTop, width: entry.offsetWidth, height: entry.offsetHeight });
    };
    place();
    // On a phone the menu is a row: the chosen entry comes into view.
    const chosen = nav.current?.querySelector<HTMLElement>("[aria-current=page]");
    if (chosen) nav.current?.scrollTo({ left: chosen.offsetLeft - 12 });
    const watch = new ResizeObserver(place);
    if (nav.current) watch.observe(nav.current);
    return () => watch.disconnect();
  }, [tab]);

  return (
    <div className="qn-page">
      <PageHeader title="Settings" />
      <div className="grid items-start gap-6 lg:grid-cols-[200px_minmax(0,860px)]">
        <nav ref={nav} aria-label="Settings" className="relative flex gap-x-6 overflow-x-auto lg:sticky lg:top-6 lg:block">
          {mark && <span aria-hidden className="absolute left-0 top-0 rounded-control border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] transition-[transform,width] duration-300" style={{ width: mark.width, height: mark.height, transform: `translate(${mark.x}px, ${mark.y}px)`, transitionTimingFunction: "var(--ease)" }} />}
          {GROUPS.filter((group) => (admin || !group.admin) && (owner || !group.owner)).map((group) => (
            <div key={group.title} className="shrink-0 pb-4">
              <div className="px-2.5 pb-1 text-[11.5px] text-[var(--text-quaternary)]">{group.title}</div>
              {group.tabs.map((item) => {
                const Icon = ICONS[item.id];
                return <a key={item.id} href={formatRoute({ view: "SETTINGS", tab: item.id })} aria-current={tab === item.id ? "page" : undefined}
                  className={`relative flex items-center gap-2.5 whitespace-nowrap rounded-control px-2.5 py-1.5 text-[13px] transition-colors ${tab === item.id ? "font-semibold text-[var(--accent-strong)]" : "text-[var(--text-secondary)] hover:bg-[var(--fill-tertiary)] hover:text-[var(--text-primary)]"}`}><Icon size={15} strokeWidth={1.8} className="shrink-0" />{item.label}</a>;
              })}
            </div>
          ))}
        </nav>

        <div key={tab} className="animate-fade-in min-w-0">
          {tab === "PROFILE" ? <ProfileSettings user={session.user} onUserChange={session.setUser} onSignOut={() => void session.signOut()} />
            : tab === "TEAM" ? <TeamSettings currentUser={session.user} />
              : tab === "USAGE" ? <UsageSettings />
              : tab === "ACTIVITY" ? <ActivitySettings owner={session.user.owner} />
              : tab === "LIMITS" ? <ConfigSettings section="limits" currentEmail={session.user.email} />
              : tab === "COMPUTERS" && HOSTED ? <ComputersSettings onChooseFolder={onChooseFolder} />
              : tab === "GITHUB" && HOSTED ? <ConfigSettings section="github" currentEmail={session.user.email} />
              : tab === "NOTIFICATIONS" ? <NotificationsSettings onOpenReport={onOpenReport} />
                : tab === "AI" || tab === "EMAIL" || tab === "SIGN_IN" || tab === "STORAGE" ? <ConfigSettings section={tab === "AI" ? "ai" : tab === "EMAIL" ? "email" : tab === "STORAGE" ? "storage" : "signin"} currentEmail={session.user.email} />
                  : tab === "APPEARANCE" ? (
                    <AppearanceSettings value={theme} onChange={setTheme} />
                  ) : HOSTED ? <HostedAbout /> : <ServerSettings tab={tab} />}
        </div>
      </div>
    </div>
  );
}
