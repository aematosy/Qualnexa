import {
  lazy,
  Suspense,
  useCallback,
  useEffect,
  useRef, useState,
  type ComponentType,
} from "react";

import type { Session } from "./components/auth/AuthGate";
import type { ProjectManifest } from "./types/api-project";
import type { TestHistoryTarget } from "./types/comparison";
import type { ExecutionParameters, ExecutionPlan, ExecutionSelection, ToolVersions } from "./types/execution";
import type { ExecutionSummary } from "./types/execution-job";
import type { AddProjectRequest } from "./types/project";

import { AppShell } from "./components/shell/AppShell";
import { ErrorBoundary } from "./components/shell/ErrorBoundary";
import { EmptyState, PageSkeleton } from "./components/ui";
import { formatRoute, parseRoute, sectionOf, type AppRoute } from "./lib/app-route";
import { fetchExecutions, isActive } from "./lib/executions-api";
import { HOSTED } from "./lib/platform";
import { registerProject } from "./lib/register-project";

/** Each screen is its own file: opening the app downloads only the one shown. */
const loaders: (() => Promise<unknown>)[] = [];

// Keeps the props of each screen checked, which a wider type would hide.
// oxlint-disable-next-line typescript/no-explicit-any -- the constraint React.lazy itself uses
function screen<M, C extends ComponentType<any>>(load: () => Promise<M>, pick: (module: M) => C) {
  loaders.push(load);
  return lazy(async () => ({ default: pick(await load()) }));
}

const DashboardView = screen(() => import("./components/dashboard/DashboardView"), (module) => module.DashboardView);
const ProjectsView = screen(() => import("./components/views/ProjectsView"), (module) => module.ProjectsView);
const ProjectDetailsPage = screen(() => import("./components/ProjectDetailsPage"), (module) => module.ProjectDetailsPage);
const ExecutionsView = screen(() => import("./components/views/ExecutionsView"), (module) => module.ExecutionsView);
const RunDetailView = screen(() => import("./components/views/RunDetailView"), (module) => module.RunDetailView);
const HistorySection = screen(() => import("./components/HistorySection"), (module) => module.HistorySection);
const ReportsView = screen(() => import("./components/reports/ReportsView"), (module) => module.ReportsView);
const CompareView = screen(() => import("./components/compare/CompareView"), (module) => module.CompareView);
const EnvironmentsView = screen(() => import("./components/views/EnvironmentsView"), (module) => module.EnvironmentsView);
const IntegrationsView = screen(() => import("./components/integrations/IntegrationsView"), (module) => module.IntegrationsView);
const AiInsightsView = screen(() => import("./components/ai/AiInsightsView"), (module) => module.AiInsightsView);
const SettingsView = screen(() => import("./components/views/SettingsView"), (module) => module.SettingsView);
const ConnectAppView = screen(() => import("./components/views/ConnectAppView"), (module) => module.ConnectAppView);
const PairComputerView = screen(() => import("./components/views/PairComputerView"), (module) => module.PairComputerView);
const TestHistoryPanel = screen(() => import("./components/history/TestHistoryPanel"), (module) => module.TestHistoryPanel);
const AddProjectDialog = screen(() => import("./components/AddProjectDialog"), (module) => module.AddProjectDialog);
const GitHubRunDialog = screen(() => import("./components/github/GitHubRunDialog"), (module) => module.GitHubRunDialog);
const ExecutionConfigurationDialog = screen(() => import("./components/ExecutionConfigurationDialog"), (module) => module.ExecutionConfigurationDialog);
const ExecutionPlanDialog = screen(() => import("./components/ExecutionPlanDialog"), (module) => module.ExecutionPlanDialog);
const ExecutionJobDialog = screen(() => import("./components/ExecutionJobDialog"), (module) => module.ExecutionJobDialog);

const RECENT_EXECUTIONS = 100;
const ACTIVE_REFRESH_MS = 3000;
const WATCH_REFRESH_MS = 5000;
const IDLE_REFRESH_MS = 30_000;

const PROJECTS: AppRoute = { view: "SECTION", section: "PROJECTS" };
const REPORTS: AppRoute = { view: "SECTION", section: "REPORTS" };

const BACK_LABELS: Partial<Record<string, string>> = {
  DASHBOARD: "Dashboard", PROJECTS: "Project runs", EXECUTIONS: "Executions", HISTORY: "History", REPORTS: "Reports",
  COMPARE: "Compare", INTEGRATIONS: "Integrations", AI_INSIGHTS: "AI Insights", SETTINGS: "Settings",
};

function navigate(route: AppRoute) {
  window.location.hash = formatRoute(route);
}

/** The address decides the screen, so reload, back and shared links all work. */
function useAppRoute(): AppRoute {
  const [hash, setHash] = useState(() => window.location.hash);

  useEffect(() => {
    const onChange = () => {
      setHash(window.location.hash);
      window.scrollTo({ top: 0 });
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);

  return parseRoute(hash);
}

function App({ session }: { session: Session }) {
  const route = useAppRoute();
  const section = sectionOf(route);

  const [projects, setProjects] = useState<ProjectManifest[]>([]);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [projectError, setProjectError] = useState<string | null>(null);
  const [jobs, setJobs] = useState<ExecutionSummary[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(true);
  // Changes when an execution may have changed, so open lists reload.
  const [refreshKey, setRefreshKey] = useState(0);

  const [addProjectOpen, setAddProjectOpen] = useState(false);
  const [configuration, setConfiguration] = useState<{ projectId: string; selection: ExecutionSelection } | null>(null);
  const [plan, setPlan] = useState<ExecutionPlan | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [starting, setStarting] = useState(false);
  // Plan already sent to run. A ref, because the second click of a double click comes before the next render.
  const sentPlan = useRef<string | null>(null);
  const [executionError, setExecutionError] = useState<string | null>(null);
  const [openJobId, setOpenJobId] = useState<string | null>(null);
  const [historyTarget, setHistoryTarget] = useState<TestHistoryTarget | null>(null);
  // Screen a run was opened from; a run opened by its address has none.
  const [cameFrom, setCameFrom] = useState<AppRoute | null>(null);

  /** Projects, with its window to add one. Going there closes the windows first. */
  function chooseFolder() {
    window.addEventListener("hashchange", () => setAddProjectOpen(true), { once: true });
    navigate({ view: "SECTION", section: "PROJECTS" });
  }

  // Going to another screen, also with the browser's back button, leaves its windows behind.
  useEffect(() => {
    const closeWindows = () => {
      setHistoryTarget(null);
      setAddProjectOpen(false);
      setConfiguration(null);
      setPlan(null);
      setExecutionError(null);
      setOpenJobId(null);
    };
    window.addEventListener("hashchange", closeWindows);
    return () => window.removeEventListener("hashchange", closeWindows);
  }, []);

  const loadProjects = useCallback(async () => {
    setLoadingProjects(true);
    setProjectError(null);
    try {
      const response = await fetch("/api/projects");
      if (!response.ok) throw new Error("Unable to load the projects.");
      setProjects((await response.json()) as ProjectManifest[]);
    } catch (cause) {
      setProjectError(cause instanceof Error ? cause.message : "Unable to load the projects.");
    } finally {
      setLoadingProjects(false);
    }
  }, []);

  const loadJobs = useCallback(async () => {
    try {
      setJobs((await fetchExecutions({ limit: RECENT_EXECUTIONS })).items);
    } catch {
      // Keep the last known list; the next refresh tries again.
    } finally {
      setLoadingJobs(false);
    }
  }, []);

  useEffect(() => {
    void loadProjects();
    void loadJobs();

    // Once the first screen is up, fetch the others so moving around is instant.
    const preload = () => { for (const load of loaders) void load().catch(() => undefined); };
    if ("requestIdleCallback" in window) {
      const id = window.requestIdleCallback(preload, { timeout: 4000 });
      return () => window.cancelIdleCallback(id);
    }
    const timer = setTimeout(preload, 2000);
    return () => clearTimeout(timer);
  }, [loadProjects, loadJobs]);

  const activeRuns = jobs.filter((job) => isActive(job.status)).length;
  const interval = activeRuns > 0 ? ACTIVE_REFRESH_MS : section === "EXECUTIONS" ? WATCH_REFRESH_MS : IDLE_REFRESH_MS;

  useEffect(() => {
    const timer = window.setInterval(() => { if (document.visibilityState === "visible") void loadJobs(); }, interval);
    return () => window.clearInterval(timer);
  }, [interval, loadJobs]);

  // A computer may have shared a folder meanwhile.
  useEffect(() => { if (HOSTED && section === "PROJECTS") void loadProjects(); }, [section, loadProjects]);

  // A run started or finished somewhere: lists that are open reload.
  const latest = jobs[0]?.id;
  const listKey = `${refreshKey}:${activeRuns}:${latest ?? ""}`;

  function openRun(executionId: string, projectId?: string) {
    setHistoryTarget(null);
    if (route.view !== "RUN") setCameFrom(route);
    navigate({ view: "RUN", executionId, projectId });
  }

  /** Active executions open live; finished ones open their report. */
  function openJob(job: ExecutionSummary) {
    if (isActive(job.status)) setOpenJobId(job.id);
    else openRun(job.id);
  }

  async function addProject(request: AddProjectRequest) {
    const project = await registerProject(request);
    setProjects((current) => [...current.filter((item) => item.id !== project.id), project]);
    setAddProjectOpen(false);
    navigate(request.sourceType === "CI" && !request.github ? { view: "SECTION", section: "INTEGRATIONS" } : { view: "PROJECT", projectId: project.id, tab: "OVERVIEW" });
  }

  async function prepareExecution(projectId: string, selection: ExecutionSelection, environment?: string, parameters?: ExecutionParameters, toolVersions?: ToolVersions) {
    setConfiguration(null);
    setPreparing(true);
    setExecutionError(null);
    setPlan(null);
    try {
      const response = await fetch("/api/executions/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ projectId, selection, environment, parameters, toolVersions }),
      });
      const body = (await response.json()) as ExecutionPlan & { message?: string };
      if (!response.ok) throw new Error(body.message ?? "Unable to prepare the execution.");
      setPlan(body);
    } catch (cause) {
      setExecutionError(cause instanceof Error ? cause.message : "Unable to prepare the execution.");
    } finally {
      setPreparing(false);
    }
  }

  async function startExecution() {
    if (!plan || sentPlan.current === plan.id) return;
    sentPlan.current = plan.id;
    setStarting(true);
    setExecutionError(null);
    try {
      const response = await fetch("/api/executions/jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId: plan.id }),
      });
      const body = (await response.json()) as { id: string; message?: string };
      if (!response.ok) throw new Error(body.message ?? "Unable to start the execution.");
      setPlan(null);
      setOpenJobId(body.id);
      void loadJobs();
    } catch (cause) {
      sentPlan.current = null;
      setExecutionError(cause instanceof Error ? cause.message : "Unable to start the execution.");
    } finally {
      setStarting(false);
    }
  }

  function closeJob() {
    setOpenJobId(null);
    setRefreshKey((key) => key + 1);
    void loadJobs();
  }

  const openProject = (projectId: string) => navigate({ view: "PROJECT", projectId, tab: "OVERVIEW" });
  const addToProjects = (project: ProjectManifest) => setProjects((current) => [...current.filter((item) => item.id !== project.id), project]);

  function currentScreen() {
    switch (route.view) {
      case "PROJECT": {
        const project = projects.find((item) => item.id === route.projectId);
        if (!project) {
          return loadingProjects ? <PageSkeleton /> : (
            <EmptyState title={projectError ?? "This project does not exist"} action={<a href={formatRoute(PROJECTS)} className="qn-btn qn-btn-secondary">See all projects</a>}>
              {projectError ? undefined : "It may have been removed, or the link is incomplete."}
            </EmptyState>
          );
        }
        return (
          <ProjectDetailsPage
            project={project}
            tab={route.tab}
            canManage={session.user.role === "ADMIN"}
            refreshKey={listKey}
            onExecute={(selection: ExecutionSelection) => setConfiguration({ projectId: project.id, selection })}
            onProjectUpdated={(updated: ProjectManifest) => setProjects((current) => current.map((item) => (item.id === updated.id ? updated : item)))}
            onOpenRun={(job: ExecutionSummary) => (isActive(job.status) ? setOpenJobId(job.id) : openRun(job.id, project.id))}
          />
        );
      }

      case "RUN": {
        const back = cameFrom ?? (route.projectId ? { view: "PROJECT", projectId: route.projectId, tab: "RUNS" } as AppRoute : REPORTS);
        return (
          <RunDetailView
            key={route.executionId}
            executionId={route.executionId}
            projectId={route.projectId}
            backLabel={BACK_LABELS[sectionOf(back)] ?? "Back"}
            onBack={() => navigate(back)}
            onOpenProject={openProject}
            onOpenLog={setOpenJobId}
            onAnalyze={(executionId: string) => navigate({ view: "AI", executionId })}
            onAsk={(executionId: string) => navigate({ view: "AI", tab: "ASK", executionId })}
            onOpenTestHistory={setHistoryTarget}
          />
        );
      }

      case "AI":
        return <AiInsightsView executionId={route.executionId} tab={route.tab} canManage={session.user.role === "ADMIN"} onOpenReport={openRun} />;

      case "CONNECT_APP":
        return <ConnectAppView key={route.request} request={route.request} email={session.user.email} />;

      case "PAIR":
        return <PairComputerView key={route.pairingId} pairingId={route.pairingId} canAllow={session.user.role === "ADMIN"} onChooseFolder={chooseFolder} />;

      case "SETTINGS":
        return <SettingsView session={session} tab={route.tab} onOpenReport={openRun} onChooseFolder={chooseFolder} />;

      case "SECTION":
        switch (route.section) {
          case "PROJECTS":
            return <ProjectsView projects={projects} jobs={jobs} loading={loadingProjects} error={projectError} onRetry={() => void loadProjects()} onAddProject={() => setAddProjectOpen(true)} onOpenProject={openProject} onRun={(projectId: string) => setConfiguration({ projectId, selection: { type: "ALL" } })} />;
          case "EXECUTIONS":
            return <ExecutionsView jobs={jobs} loading={loadingJobs} onOpen={openJob} onOpenHistory={() => navigate({ view: "SECTION", section: "HISTORY" })} onOpenProjects={() => navigate(PROJECTS)} />;
          case "HISTORY":
            return <HistorySection projects={projects} refreshKey={listKey} onOpenJob={openJob} />;
          case "REPORTS":
            return <ReportsView onViewReport={openRun} />;
          case "COMPARE":
            return <CompareView projects={projects} onOpenReport={openRun} onOpenTestHistory={setHistoryTarget} />;
          case "ENVIRONMENTS":
            return HOSTED ? <EmptyState title="Tests run in your pipelines">Each pipeline decides its environment and publishes it with the results.</EmptyState> : <EnvironmentsView projects={projects} />;
          case "INTEGRATIONS":
            return <IntegrationsView projects={projects} canManageTokens={session.user.role === "ADMIN"} onProjectCreated={addToProjects} onOpenReport={openRun} onOpenProject={openProject} />;
          default:
            return (
              <DashboardView
                refreshKey={listKey}
                nav={{
                  onAddProject: () => setAddProjectOpen(true),
                  onGoToProjects: () => navigate(PROJECTS),
                  onGoToHistory: () => navigate({ view: "SECTION", section: "HISTORY" }),
                  onOpenProject: openProject,
                  onOpenExecution: setOpenJobId,
                  onOpenTestHistory: setHistoryTarget,
                  onOpenReport: (executionId: string) => openRun(executionId),
                }}
              />
            );
        }
    }
  }

  const screenKey = formatRoute(route.view === "SETTINGS" ? { view: "SETTINGS", tab: "PROFILE" } : route);
  const configured = configuration ? projects.find((project) => project.id === configuration.projectId) : undefined;

  return (
    <>
      <AppShell active={section} jobs={jobs} user={session.user} onOpenJob={openJob} onSignOut={() => void session.signOut()}>
        <ErrorBoundary key={screenKey}>
          <Suspense fallback={<PageSkeleton />}>{currentScreen()}</Suspense>
        </ErrorBoundary>
      </AppShell>

      <Suspense fallback={null}>
        {historyTarget && <TestHistoryPanel target={historyTarget} onClose={() => setHistoryTarget(null)} onOpenReport={(executionId: string) => openRun(executionId)} />}
        {addProjectOpen && <AddProjectDialog onClose={() => setAddProjectOpen(false)} onSubmit={addProject} onAdded={(projectId: string) => void loadProjects().then(() => { setAddProjectOpen(false); openProject(projectId); })} />}
        {configuration && configured?.github && <GitHubRunDialog project={configured} onClose={() => setConfiguration(null)} onConfirm={(parameters: ExecutionParameters) => void prepareExecution(configured.id, configuration.selection, undefined, parameters)} />}
        {configuration && configured && !configured.github && <ExecutionConfigurationDialog project={configured} selection={configuration.selection} onClose={() => setConfiguration(null)} onConfirm={(projectId: string, selection: ExecutionSelection, environment?: string, toolVersions?: ToolVersions) => void prepareExecution(projectId, selection, environment, undefined, toolVersions)} />}
        {(plan || preparing || executionError) && <ExecutionPlanDialog plan={plan} loading={preparing} starting={starting} error={executionError} onExecute={() => void startExecution()} onClose={() => { setPlan(null); setExecutionError(null); }} />}
        {openJobId && <ExecutionJobDialog key={openJobId} jobId={openJobId} onClose={closeJob} onOpenReport={(executionId: string) => { closeJob(); openRun(executionId); }} />}
      </Suspense>
    </>
  );
}

export default App;
