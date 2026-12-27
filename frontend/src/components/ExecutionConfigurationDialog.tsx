import { toolLabel } from "../lib/execution-format";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronRight, Loader2 } from "lucide-react";

import type { ProjectManifest } from "../types/api-project";
import type { JdkCandidate } from "../types/environment";
import type { ExecutionSelection, ToolVersions } from "../types/execution";
import type { CustomCommandConfig, ExecutionPreferences } from "../types/execution-job";
import { formatCommandArguments, parseCommandArguments } from "../lib/command-line";
import { onComputer } from "../lib/project-source";
import { computerOf, LANGUAGES, versionChoices } from "../lib/tool-versions";
import { useComputerTools } from "./ComputerTools";
import { Alert, Dialog, Segmented } from "./ui";

interface Props {
  project: ProjectManifest;
  selection: ExecutionSelection;
  onClose: () => void;
  onConfirm: (projectId: string, selection: ExecutionSelection, environment?: string, toolVersions?: ToolVersions) => void;
}

interface CommandForm {
  enabled: boolean;
  executable: string;
  arguments: string;
  workingDirectory: string;
  timeoutMinutes: string;
  /** Not editable here: kept as loaded so saving never drops it. */
  environment?: Record<string, string>;
}

/** No environment is called like this. */
const ANOTHER = "\u0000";

const NO_COMMAND: CommandForm = { enabled: false, executable: "", arguments: "", workingDirectory: "", timeoutMinutes: "30" };

function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium">{label}</span>
      {children}
      {(error || hint) && <span className={`mt-1.5 block text-[12px] leading-[18px] ${error ? "text-[var(--badge-red-text)]" : "text-[var(--text-quaternary)]"}`}>{error ?? hint}</span>}
    </label>
  );
}

function labelsOf(project: ProjectManifest, selection: ExecutionSelection): string[] {
  const scope = selection.type === "LABELS" ? selection.containerId : undefined;
  const containers = project.testCatalog.containers.filter((container) => !scope || container.id === scope);
  return [...new Set(containers.flatMap((container) => [...container.labels, ...container.tests.flatMap((test) => test.labels)]))].sort((left, right) => left.localeCompare(right));
}

export function ExecutionConfigurationDialog({ project, selection, onClose, onConfirm }: Props) {
  // The command of a connected computer is not set from here.
  const remote = onComputer(project.source.type);
  const [environment, setEnvironment] = useState(() => (project.environments.find((item) => item.isDefault) ?? project.environments[0])?.id ?? "");
  const [typing, setTyping] = useState(project.environments.length === 0);
  const computer = useComputerTools(remote ? computerOf(project) : undefined);
  const [versions, setVersions] = useState<ToolVersions>({});
  const [labels, setLabels] = useState<string[]>(selection.type === "LABELS" ? selection.labels : []);
  const [labelMatch, setLabelMatch] = useState<"ANY" | "ALL">(selection.type === "LABELS" ? selection.labelMatch : "ANY");
  const [jdks, setJdks] = useState<JdkCandidate[]>([]);
  const [jdkPath, setJdkPath] = useState("");
  const [command, setCommand] = useState<CommandForm>(NO_COMMAND);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Saving before the stored preferences are known would erase them.
  const [loaded, setLoaded] = useState(remote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const java = project.runtimes.find((runtime) => runtime.type === "JAVA");
  const projectId = project.id;

  useEffect(() => {
    if (remote) return;
    let cancelled = false;
    setError(null);

    void fetch(`/api/projects/${projectId}/execution-preferences`)
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const preferences = (await response.json()) as ExecutionPreferences;
        if (cancelled) return;
        setJdkPath(preferences.jdkPath ?? "");
        if (preferences.customCommand) {
          const saved = preferences.customCommand;
          setCommand({
            enabled: true,
            executable: saved.executable,
            arguments: formatCommandArguments(saved.arguments),
            workingDirectory: saved.workingDirectory ?? "",
            timeoutMinutes: String(saved.timeoutMinutes ?? 30),
            environment: saved.environment,
          });
          setAdvancedOpen(true);
        }
        setLoaded(true);
      })
      .catch(() => { if (!cancelled) setError("The saved settings of this project could not be loaded."); });

    return () => { cancelled = true; };
  }, [projectId, attempt, remote]);

  const needsJava = Boolean(java) && !remote;
  useEffect(() => {
    if (!needsJava) return;
    void fetch("/api/environment/jdks").then(async (response) => { if (response.ok) setJdks((await response.json()) as JdkCandidate[]); }).catch(() => undefined);
  }, [needsJava]);

  const availableLabels = useMemo(() => labelsOf(project, selection), [project, selection]);
  const parsed = useMemo(() => parseCommandArguments(command.arguments), [command.arguments]);
  const minutes = Number(command.timeoutMinutes);
  const executableError = command.enabled && !command.executable.trim() ? "Write the program to run, for example mvn or npx." : null;
  const argumentsError = command.enabled && !parsed.ok ? parsed.error : null;
  const timeoutError = command.enabled && !(Number.isInteger(minutes) && minutes >= 1) ? "Use a whole number of minutes, 1 or more." : null;
  const byLabel = selection.type === "LABELS";
  const canPrepare = loaded && !saving && (!byLabel || labels.length > 0) && !executableError && !argumentsError && !timeoutError;

  async function confirm() {
    if (!canPrepare) return;
    setSaving(true);
    setError(null);

    const chosen: ExecutionSelection = selection.type === "LABELS" ? { type: "LABELS", labels, labelMatch, ...(selection.containerId ? { containerId: selection.containerId } : {}) } : selection;
    if (remote) {
      onConfirm(projectId, chosen, environment.trim() || undefined, Object.keys(versions).length > 0 ? versions : undefined);
      return;
    }

    const customCommand: CustomCommandConfig | null = command.enabled ? {
      executable: command.executable.trim(),
      arguments: parsed.ok ? parsed.arguments : [],
      environment: command.environment,
      workingDirectory: command.workingDirectory.trim() || undefined,
      timeoutMinutes: minutes,
    } : null;

    try {
      // The plan reads the saved preferences, so they are stored first; if
      // that fails the run would use older ones, and it must not start.
      const response = await fetch(`/api/projects/${projectId}/execution-preferences`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jdkPath: jdkPath || null, customCommand }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as { message?: string };
        throw new Error(body.message ?? "The settings could not be saved, so nothing was run.");
      }
      onConfirm(projectId, chosen, environment.trim() || undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The settings could not be saved, so nothing was run.");
      setSaving(false);
    }
  }

  const change = (patch: Partial<CommandForm>) => setCommand((current) => ({ ...current, ...patch }));
  const source = project.environments.find((item) => item.id === environment)?.source;
  const tools = [...project.runtimes, ...project.buildTools].map((item) => toolLabel(item)).join(", ");

  return (
    <Dialog
      title={`Run ${project.name}`}
      description={`${describeSelection(project, selection)}${tools ? ` · needs ${tools}` : ""}`}
      onClose={onClose}
      width="max-w-xl"
      footer={(
        <>
          <button type="button" onClick={onClose} className="qn-btn qn-btn-secondary">Cancel</button>
          <button type="button" disabled={!canPrepare} onClick={() => void confirm()} className="qn-btn qn-btn-primary">{saving && <Loader2 size={14} className="animate-spin" />}Review execution</button>
        </>
      )}
    >
      <div className="space-y-5">
        {error && <Alert className="" onRetry={loaded ? undefined : () => setAttempt(attempt + 1)}>{error}</Alert>}

        {byLabel && (
          <div>
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-[13px] font-medium">{resolveLabelVocabulary(project, selection)} <span className="font-normal text-[var(--text-quaternary)]">{labels.length} chosen</span></span>
              <Segmented label="Match" value={labelMatch} onChange={setLabelMatch} options={[{ value: "ANY", label: "Any of them" }, { value: "ALL", label: "All of them" }]} />
            </div>
            {availableLabels.length === 0 ? <p className="text-[13px] text-[var(--badge-orange-text)]">These tests have no labels to choose from.</p> : (
              <div className="flex max-h-56 flex-wrap gap-1.5 overflow-y-auto">
                {availableLabels.map((label) => {
                  const chosen = labels.includes(label);
                  return <button key={label} type="button" aria-pressed={chosen} onClick={() => setLabels((current) => (chosen ? current.filter((item) => item !== label) : [...current, label]))} className={`h-7 rounded-chip border px-2.5 text-[12.5px] transition-colors ${chosen ? "border-transparent bg-[var(--accent-fill)] font-medium text-white" : "border-[var(--hairline-strong)] text-[var(--text-secondary)] hover:bg-[var(--fill-tertiary)]"}`}>{label}</button>;
                })}
              </div>
            )}
          </div>
        )}

        <Field label="Environment" hint={project.environments.length === 0 ? "This project names no environments. Leave it empty, or type the value your tests expect." : source ? `Defined in ${source}` : undefined}>
          {project.environments.length > 0 && (
            <select value={typing ? ANOTHER : environment} onChange={(event) => { const other = event.target.value === ANOTHER; setTyping(other); setEnvironment(other ? "" : event.target.value); }} className="qn-input w-full">
              {project.environments.map((item) => <option key={item.id} value={item.id}>{item.displayName}{item.isDefault && item.displayName !== "default" ? " (default)" : ""}</option>)}
              <option value={ANOTHER}>Another one…</option>
            </select>
          )}
          {typing && <input value={environment} onChange={(event) => setEnvironment(event.target.value)} aria-label="Name of the environment" placeholder="Project default" className={`qn-input w-full ${project.environments.length > 0 ? "mt-2" : ""}`} />}
        </Field>

        {remote && project.runtimes.filter((runtime) => LANGUAGES[runtime.type]).map(({ type, versionConstraint }) => {
          const { installed, others: all } = computer.tools ? versionChoices(type, computer.tools) : { installed: [], others: [] };
          // The one of the project is Automatic, that keeps it.
          const others = all.filter((item) => item.value !== versionConstraint);
          const chosen = versions[type] ?? "";
          const apart = others.some((item) => item.value === chosen);
          return (
            <Field key={type} label={`${LANGUAGES[type]} version`} hint={computer.error ?? (computer.loading && !computer.tools ? "Looking at what your computer has…" : apart ? "Your computer does not have it. It is downloaded apart for this run, and removed when it ends." : "What is installed on your computer never changes.")}>
              <select value={chosen} disabled={!computer.tools} onChange={(event) => { const { [type]: _old, ...rest } = versions; setVersions(event.target.value ? { ...rest, [type]: event.target.value } : rest); }} className="qn-input w-full">
                <option value="">{versionConstraint ? `Automatic (the project asks for ${versionConstraint})` : "Automatic"}</option>
                {installed.length > 0 && <optgroup label="On your computer">{installed.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Only for this run">{others.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}</optgroup>}
              </select>
            </Field>
          );
        })}

        {java && !remote && (
          <Field label="Java version" hint="Automatic uses the installed version closest to what the project asks for. Your system default is never changed.">
            <select value={jdkPath} onChange={(event) => setJdkPath(event.target.value)} className="qn-input w-full">
              <option value="">{java.versionConstraint ? `Automatic (Java ${java.versionConstraint})` : "Automatic"}</option>
              {jdkPath && !jdks.some((jdk) => jdk.path === jdkPath) && <option value={jdkPath}>{jdkPath}</option>}
              {jdks.map((jdk) => <option key={jdk.path} value={jdk.path}>{[jdk.version ?? "Unknown", jdk.vendor, jdk.isSystemDefault ? "(system default)" : undefined].filter(Boolean).join(" ")}</option>)}
            </select>
          </Field>
        )}

        {!remote && <div>
          <button type="button" aria-expanded={advancedOpen} onClick={() => setAdvancedOpen(!advancedOpen)} className="flex items-center gap-1.5 text-[13px] font-medium"><ChevronRight size={15} className={`transition-transform duration-200 ${advancedOpen ? "rotate-90" : ""}`} />Custom command{command.enabled && !advancedOpen && <span className="font-normal text-[var(--text-quaternary)]">in use</span>}</button>
          <div className="qn-collapse" data-open={advancedOpen} inert={!advancedOpen}>
            <div>
              <div className="space-y-4 pl-[21px] pt-3">
                <label className="flex items-start gap-2.5 text-[13px] text-[var(--text-secondary)]"><input type="checkbox" checked={command.enabled} onChange={(event) => change({ enabled: event.target.checked })} className="mt-0.5 h-4 w-4 accent-[var(--accent-fill)]" />Use my own command instead of the one Qualnexa detects. It is saved for this project.</label>
                {command.enabled && (
                  <div className="animate-fade-in space-y-4">
                    <Field label="Program" error={executableError}><input value={command.executable} onChange={(event) => change({ executable: event.target.value })} placeholder="mvn" className="qn-input w-full font-mono" /></Field>
                    <Field label="Arguments" error={argumentsError} hint="Quote the ones with spaces. No shell expands them."><input value={command.arguments} onChange={(event) => change({ arguments: event.target.value })} aria-invalid={Boolean(argumentsError)} placeholder="test -Dkarate.env=qa" className="qn-input w-full font-mono" /></Field>
                    <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_140px]">
                      <Field label="Folder"><input value={command.workingDirectory} onChange={(event) => change({ workingDirectory: event.target.value })} placeholder={project.source.location} className="qn-input w-full font-mono" /></Field>
                      <Field label="Time limit (min)" error={timeoutError}><input type="number" min="1" value={command.timeoutMinutes} onChange={(event) => change({ timeoutMinutes: event.target.value })} className="qn-input w-full" /></Field>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>}
      </div>
    </Dialog>
  );
}

function resolveLabelVocabulary(
  project: ProjectManifest,
  selection: ExecutionSelection,
): string {
  if (
    selection.type ===
      "LABELS" &&
    selection.containerId
  ) {
    const container =
      project.testCatalog.containers.find(
        (item) =>
          item.id ===
          selection.containerId,
      );

    if (container) {
      return (
        container.vocabulary.label
      );
    }
  }

  return (
    project.frameworks[0]
      ?.vocabulary.label ??
    "Labels"
  );
}

function describeSelection(
  project: ProjectManifest,
  selection: ExecutionSelection,
): string {
  if (
    selection.type ===
    "ALL"
  ) {
    return "All tests";
  }

  if (
    selection.type ===
    "CONTAINER"
  ) {
    return (
      project.testCatalog.containers.find(
        (container) =>
          container.id ===
          selection.containerId,
      )?.name ??
      "Container"
    );
  }

  if (
    selection.type ===
    "TESTS"
  ) {
    if (
      selection.testIds.length ===
      1
    ) {
      for (
        const container
        of project.testCatalog.containers
      ) {
        const test =
          container.tests.find(
            (item) =>
              item.id ===
              selection.testIds[0],
          );

        if (test) {
          const rows = selection.exampleLines?.[test.id]?.length ?? 0;
          return rows > 0
            ? `${test.name} · ${rows} example row${rows === 1 ? "" : "s"}`
            : test.name;
        }
      }
    }

    return `${selection.testIds.length} selected`;
  }

  if (
    selection.type ===
      "LABELS" &&
    selection.containerId
  ) {
    return (
      project.testCatalog.containers.find(
        (container) =>
          container.id ===
          selection.containerId,
      )?.name ??
      "Label selection"
    );
  }

  return "Label selection";
}
