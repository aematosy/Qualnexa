import { useMemo, useState } from "react";
import { Activity, FolderPlus, KeyRound, Play, Plus, Search, Webhook } from "lucide-react";

import type { ProjectManifest } from "../../types/api-project";
import type { ExecutionSummary } from "../../types/execution-job";
import { formatRelativeTime } from "../../lib/analytics-format";
import { formatRoute } from "../../lib/app-route";
import { HOSTED } from "../../lib/platform";
import { onComputer, onlyResults } from "../../lib/project-source";
import { StatusStrip } from "../dashboard/charts";
import { useNow } from "../dashboard/useDashboard";
import { JobStatusPill } from "../JobStatusPill";
import { PipelineArt } from "../PipelineArt";
import { Alert, EmptyState, PageHeader, Skeleton } from "../ui";

interface Props {
  projects: ProjectManifest[];
  jobs: ExecutionSummary[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onAddProject: () => void;
  onOpenProject: (projectId: string) => void;
  onRun: (projectId: string) => void;
}

const plural = (count: number, word: string) => `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

const GRID = "grid gap-4 md:grid-cols-2 2xl:grid-cols-3";

const HOSTED_STEPS = [
  { icon: <FolderPlus size={18} />, title: "Name the project", text: "One per repository or suite. Its code stays where it is." },
  { icon: <KeyRound size={18} />, title: "Connect where it runs", text: "Your own computer, or GitHub Actions, GitLab CI or Jenkins." },
  { icon: <Webhook size={18} />, title: "Every run arrives here", text: "With its history, its evidence and one report, whatever the framework." },
];

const STEPS = HOSTED ? HOSTED_STEPS : [
  { icon: <FolderPlus size={18} />, title: "Point to a folder", text: "Cypress, Playwright, Selenium, REST Assured, Appium, Serenity, Karate, Pytest and others are recognized. Anything else runs with its own command." },
  { icon: <Play size={18} />, title: "Run what you need", text: "Everything, a file, a tag or a single test, with the log in front of you." },
  { icon: <Activity size={18} />, title: "Read one report", text: "Results look the same whatever the framework, and stay in the history." },
];

function Welcome({ onAddProject }: { onAddProject: () => void }) {
  return (
    <>
      <section className="panel overflow-hidden rounded-panel px-6 pb-9 pt-8 text-center">
        <PipelineArt />
        <h2 className="mt-6 text-[22px] font-semibold tracking-[-0.02em]">Add your first project</h2>
        <p className="mx-auto mb-5 mt-1.5 max-w-lg text-[14px] leading-6 text-[var(--text-tertiary)]">{HOSTED ? "Run the tests of your computer or of GitHub from here, or receive the results of your pipelines. Qualnexa keeps them together." : "Qualnexa finds its tests and runs them from here. The repository stays in its folder."}</p>
        <button type="button" onClick={onAddProject} className="qn-btn qn-btn-primary h-10 px-5 text-[14px]"><Plus size={16} />Add project</button>
      </section>
      <ol className="qn-stagger mt-4 grid gap-4 md:grid-cols-3">
        {STEPS.map((step) => (
          <li key={step.title} className="panel rounded-panel p-5">
            <span className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]">{step.icon}</span>
            <h3 className="text-[14px] font-semibold">{step.title}</h3>
            <p className="mt-1 text-[13px] leading-5 text-[var(--text-tertiary)]">{step.text}</p>
          </li>
        ))}
      </ol>
    </>
  );
}

function ProjectCard({ project, runs, now, onOpen, onRun }: { project: ProjectManifest; runs: ExecutionSummary[]; now: number; onOpen: () => void; onRun: () => void }) {
  const last = runs[0];
  const ci = onlyResults(project.source.type, HOSTED);
  const place = project.github ? `GitHub · ${project.github.repository}` : ci ? "Results published from CI" : !onComputer(project.source.type) ? project.source.location : project.available === false ? "No longer shared by its computer" : `Runs on ${project.source.provider ?? "your computer"}`;
  const framework = project.frameworks.map((item) => item.displayName).join(", ") || (ci ? "From reports" : "Custom command");

  return (
    <li className="panel qn-lift relative flex min-w-0 flex-col rounded-panel p-4">
      <div className="flex items-start gap-3">
        <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft-surface)] text-[14px] font-bold text-[var(--accent-strong)]">{ci && project.frameworks.length === 0 ? "CI" : framework.slice(0, 2)}</span>
        <div className="min-w-0 flex-1">
          {/* The link covers the card; the Run button stays above it. */}
          <a href={formatRoute({ view: "PROJECT", projectId: project.id, tab: "OVERVIEW" })} onClick={(event) => { if (!event.metaKey && !event.ctrlKey) { event.preventDefault(); onOpen(); } }}
            className="block truncate text-[15px] font-semibold after:absolute after:inset-0 after:rounded-panel" title={project.name}>{project.name}</a>
          <p className="truncate text-[12.5px] text-[var(--text-tertiary)]">{framework}{!ci && ` · ${plural(project.testCatalog.testCount, "test")}`}</p>
        </div>
        {last && <JobStatusPill status={last.status} />}
      </div>

      <p className="mt-3 truncate font-mono text-[11.5px] text-[var(--text-quaternary)]" title={place}>{place}</p>
      {!ci && project.inspectionStatus !== "INSPECTED" && <p className="mt-1 text-[12px] text-[var(--badge-orange-text)]">Inspection: {project.inspectionStatus.toLowerCase()}</p>}

      <div className="mt-4 flex min-h-[28px] items-center gap-3 border-t border-[var(--hairline)] pt-3.5">
        {last ? <><StatusStrip statuses={runs.slice(0, 12).map((run) => run.status).reverse()} /><span className="whitespace-nowrap text-[12px] text-[var(--text-quaternary)]">{formatRelativeTime(last.finishedAt ?? last.createdAt, now)}</span></>
          : <span className="text-[12.5px] text-[var(--text-quaternary)]">Never run</span>}
        <span className="ml-auto">
          {ci && !project.github ? <span className="text-[12px] text-[var(--text-quaternary)]">Runs in CI</span>
            : <button type="button" onClick={onRun} disabled={project.available === false} aria-label={`Run ${project.name}`} className="qn-btn qn-btn-secondary qn-btn-sm relative z-10"><Play size={13} />Run</button>}
        </span>
      </div>
    </li>
  );
}

export function ProjectsView({ projects, jobs, loading, error, onRetry, onAddProject, onOpenProject, onRun }: Props) {
  const [query, setQuery] = useState("");
  const now = useNow(true, 30_000);

  const runsByProject = useMemo(() => {
    const map = new Map<string, ExecutionSummary[]>();
    for (const job of jobs) map.set(job.projectId, [...(map.get(job.projectId) ?? []), job]);
    return map;
  }, [jobs]);

  const text = query.trim().toLowerCase();
  const visible = projects.filter((project) => !text || [project.name, project.source.location, ...project.frameworks.map((item) => item.displayName)].some((value) => value.toLowerCase().includes(text)));
  const tests = projects.reduce((sum, project) => sum + project.testCatalog.testCount, 0);

  return (
    <div className="qn-page">
      <PageHeader title="Projects" description={HOSTED ? "The suites that run on your computers, in GitHub, or publish their results here" : projects.length > 0 ? `${plural(projects.length, "project")} with ${plural(tests, "test")} ready to run` : "The automation repositories Qualnexa can run"}>
        {(projects.length > 0 || error) && <button type="button" onClick={onAddProject} className="qn-btn qn-btn-primary"><Plus size={15} />Add project</button>}
      </PageHeader>

      {error && <Alert onRetry={onRetry}>{error}</Alert>}

      {projects.length > 0 && (
        <label className="qn-input mb-4 flex max-w-md items-center gap-2 text-[var(--text-quaternary)]">
          <Search size={15} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find a project" placeholder="Find by name, path or framework" className="w-full bg-transparent text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-quaternary)]" />
        </label>
      )}

      {projects.length === 0 ? (
        loading ? <div className={`qn-late ${GRID}`} role="status" aria-label="Loading">{[0, 1, 2].map((item) => <Skeleton key={item} className="h-[164px] rounded-panel" />)}</div>
          : !error && <Welcome onAddProject={onAddProject} />
      ) : visible.length === 0 ? <EmptyState title="No project matches your search" /> : (
        <ul className={`qn-stagger ${GRID}`}>
          {visible.map((project) => (
            <ProjectCard key={project.id} project={project} runs={runsByProject.get(project.id) ?? []} now={now} onOpen={() => onOpenProject(project.id)} onRun={() => onRun(project.id)} />
          ))}
        </ul>
      )}
    </div>
  );
}
