import { toolLabel } from "../lib/execution-format";
import { useEffect, useState } from "react";
import { ArrowLeft, FlaskConical, Play, RefreshCw, Workflow, X } from "lucide-react";

import type { ProjectManifest } from "../types/api-project";
import type { ExecutionSelection } from "../types/execution";
import type { ExecutionSummary } from "../types/execution-job";
import { formatRelativeTime } from "../lib/analytics-format";
import { formatRoute, type ProjectTab } from "../lib/app-route";
import { fetchExecutions } from "../lib/executions-api";
import { formatRescanSummary, rescanAvailability, rescanProject } from "../lib/project-rescan";
import { HOSTED } from "../lib/platform";
import { onComputer, onlyResults } from "../lib/project-source";
import { GitHubLinkDialog } from "./github/GitHubLinkDialog";
import { StatusStrip } from "./dashboard/charts";
import { ExecutionList } from "./ExecutionList";
import { TestTreePanel } from "./TestTreePanel";
import { EmptyState, Section } from "./ui";

interface Props {
  project: ProjectManifest;
  tab: ProjectTab;
  /** An administrator: connects it to GitHub. */
  canManage: boolean;
  refreshKey: string;
  onExecute: (selection: ExecutionSelection) => void;
  onOpenRun: (job: ExecutionSummary) => void;
  onProjectUpdated: (project: ProjectManifest) => void;
}

const RECENT_RUNS = 20;
const TABS: { id: ProjectTab; label: string }[] = [{ id: "OVERVIEW", label: "Tests" }, { id: "RUNS", label: "Runs" }];

const count = (value: number, word: string) => `${value.toLocaleString("en-US")} ${word.toLowerCase()}${value === 1 ? "" : "s"}`;

export function ProjectDetailsPage({ project, tab, canManage, refreshKey, onExecute, onOpenRun, onProjectUpdated }: Props) {
  const [recent, setRecent] = useState<ExecutionSummary[]>([]);
  const [rescanning, setRescanning] = useState(false);
  const [notice, setNotice] = useState<{ error: boolean; text: string } | null>(null);
  const [linking, setLinking] = useState(false);
  const [now] = useState(() => Date.now());

  const vocabulary = project.frameworks[0]?.vocabulary ?? { container: "File", test: "Test", label: "Tag" };
  const { containers, labels, testCount } = project.testCatalog;
  const rescan = rescanAvailability(project.source.type);
  const ciOnly = onlyResults(project.source.type, HOSTED);
  const computer = onComputer(project.source.type);
  // Without code here there are no tests to choose: its runs are the project.
  const tabs = ciOnly ? TABS.filter((item) => item.id === "RUNS") : TABS;
  const shownTab = ciOnly ? "RUNS" : tab;
  const projectId = project.id;

  useEffect(() => {
    let cancelled = false;
    void fetchExecutions({ projectId, limit: RECENT_RUNS }).then((page) => { if (!cancelled) setRecent(page.items); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, [projectId, refreshKey]);

  async function handleRescan() {
    setRescanning(true);
    setNotice(null);
    try {
      const { project: updated, summary } = await rescanProject(project.id);
      onProjectUpdated(updated);
      setNotice({ error: false, text: `Project read again: ${formatRescanSummary(summary, (updated.frameworks[0]?.vocabulary.test ?? "test").toLowerCase())}` });
    } catch (cause) {
      // The stored catalog is unchanged: keep showing it.
      setNotice({ error: true, text: cause instanceof Error ? cause.message : "The project could not be read again." });
    } finally {
      setRescanning(false);
    }
  }

  const connectable = HOSTED && canManage && project.source.type === "CI";
  // Its last run says which repository it comes from.
  const repository = recent.map((run) => /^https:\/\/github\.com\/([^/]+\/[^/]+)\/actions\//.exec(run.ci?.pipelineUrl ?? "")?.[1]).find(Boolean);

  const stack: [string, string[]][] = [
    ["Framework", project.frameworks.map((item) => [item.displayName, item.version].filter(Boolean).join(" "))],
    ["Runtime", project.runtimes.map((item) => toolLabel(item))],
    ["Build tool", project.buildTools.map((item) => toolLabel(item))],
    ["Environments", project.environments.map((item) => item.displayName)],
  ];

  return (
    <div className="qn-page">
      <div>
        <a href="#/projects" className="mb-3 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-tertiary)] transition-colors hover:text-[var(--text-primary)]"><ArrowLeft size={14} />Projects</a>
        <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1 className="qn-title">{project.name}</h1>
            <p className="mt-0.5 break-all text-[13px] text-[var(--text-tertiary)]">{project.github ? `Runs in GitHub · ${project.github.repository}` : ciOnly ? "Results published from CI" : computer ? (project.available === false ? `${project.source.provider ?? "Its computer"} no longer shares it` : `Runs on ${project.source.provider ?? "your computer"}`) : project.source.location}{project.inspectedAt && <span className="whitespace-nowrap"> · read {formatRelativeTime(project.inspectedAt, now)}</span>}</p>
          </div>
          {(project.github || connectable) && (
            <div className="flex gap-2">
              {connectable && <button type="button" onClick={() => setLinking(true)} className="qn-btn qn-btn-secondary"><Workflow size={14} />{project.github ? "GitHub" : "Connect GitHub"}</button>}
              {project.github && <button type="button" onClick={() => onExecute({ type: "ALL" })} className="qn-btn qn-btn-primary"><Play size={14} />Run</button>}
            </div>
          )}
          {!ciOnly && (
            <div className="flex gap-2">
              {rescan !== "HIDDEN" && (
                <button type="button" onClick={() => void handleRescan()} disabled={rescan === "REUPLOAD" || rescanning} className="qn-btn qn-btn-secondary"
                  title={rescan === "REUPLOAD" ? "This project was uploaded as a copy. Upload it again to refresh its tests." : "Read the project folder again to find new or changed tests"}>
                  <RefreshCw size={14} className={rescanning ? "animate-spin" : ""} />{rescanning ? "Reading" : "Re-scan"}
                </button>
              )}
              <button type="button" disabled={project.available === false} onClick={() => onExecute({ type: "ALL" })} className="qn-btn qn-btn-primary"><Play size={14} />Run all tests</button>
            </div>
          )}
        </header>
      </div>

      {linking && <GitHubLinkDialog project={project} repository={repository} onClose={() => setLinking(false)} onSaved={(updated) => { onProjectUpdated(updated); setLinking(false); }} />}

      {notice && (
        <div role="status" className={`animate-pop-in mt-4 flex items-center justify-between gap-3 rounded-control border px-3.5 py-2 text-[13px] ${notice.error ? "border-[var(--danger-soft-border)] bg-[var(--danger-soft-surface)] text-[var(--badge-red-text)]" : "border-[var(--success-soft-border)] bg-[var(--success-soft-surface)] text-[var(--badge-green-text)]"}`}>
          <span className="min-w-0 break-words">{notice.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice(null)} className="shrink-0 p-1"><X size={14} /></button>
        </div>
      )}

      <div className="mb-5 mt-4 flex items-end justify-between gap-4 border-b border-[var(--hairline)]">
        <nav aria-label="Project" className="flex gap-5">
          {tabs.map((item) => (
            <a key={item.id} href={formatRoute({ view: "PROJECT", projectId: project.id, tab: item.id })} aria-current={shownTab === item.id ? "page" : undefined}
              className={`relative pb-2.5 text-[13.5px] transition-colors ${shownTab === item.id ? "font-semibold" : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"}`}>
              {item.label}{item.id === "OVERVIEW" && <span className="ml-1.5 text-[12px] font-normal tabular-nums text-[var(--text-quaternary)]">{testCount}</span>}
              {shownTab === item.id && <span className="qn-grow-x absolute inset-x-0 -bottom-px h-0.5 bg-[var(--accent-fill)]" />}
            </a>
          ))}
        </nav>
        {recent.length > 0 && <span className="hidden items-center gap-2.5 pb-2.5 text-[12px] text-[var(--text-quaternary)] sm:flex">Last {recent.length} {recent.length === 1 ? "run" : "runs"}<StatusStrip statuses={recent.map((run) => run.status).reverse()} slots={recent.length} /></span>}
      </div>

      {shownTab === "RUNS" ? <ExecutionList key={project.id} project={project} refreshKey={refreshKey} onOpen={onOpenRun} /> : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
          <Section title={`${count(testCount, vocabulary.test)} in ${count(containers.length, vocabulary.container)}`} flush>
            {containers.length > 0 ? <TestTreePanel project={project} onSelectTest={onExecute} onProjectUpdated={onProjectUpdated} /> : (
              <EmptyState icon={<FlaskConical size={24} />} title="No tests found">
                Qualnexa did not recognize test files. You can still run the project with your own command, from Run all tests.
              </EmptyState>
            )}
          </Section>

          <div className="space-y-5">
            {labels.length > 0 && (
              <Section title={`Run by ${vocabulary.label.toLowerCase()}`}>
                <div className="flex max-h-60 flex-wrap gap-1.5 overflow-y-auto">
                  {labels.map((label) => <button key={label} type="button" title={`Run the tests with ${label}`} onClick={() => onExecute({ type: "LABELS", labels: [label], labelMatch: "ANY" })} className="h-7 rounded-chip border border-[var(--hairline-strong)] px-2.5 text-[12.5px] text-[var(--text-secondary)] transition-colors hover:border-[var(--accent-soft-border)] hover:bg-[var(--accent-soft-surface)] hover:text-[var(--accent-strong)]">{label}</button>)}
                </div>
              </Section>
            )}
            <Section title="What it uses">
              <dl className="space-y-2.5 text-[13px]">
                {stack.map(([label, values]) => <div key={label}><dt className="text-[12px] text-[var(--text-quaternary)]">{label}</dt><dd className="break-words">{values.join(", ") || <span className="text-[var(--text-tertiary)]">Not detected</span>}</dd></div>)}
              </dl>
            </Section>
          </div>
        </div>
      )}
    </div>
  );
}
