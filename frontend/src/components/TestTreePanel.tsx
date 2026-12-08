import {
  ChevronDown,
  ChevronRight,
  Code2,
  Play,
  Sparkles,
} from "lucide-react";

import {
  TestSourceView,
} from "./TestSourceView";

import type {
  ProjectManifest,
} from "../types/api-project";

import type {
  ExecutionSelection,
} from "../types/execution";

import {
  useMemo,
  useState,
} from "react";

type Props = {
  project: ProjectManifest;
  onSelectTest: (selection: ExecutionSelection) => void;
  /** Called when editing data changed the project (its catalog was rebuilt). */
  onProjectUpdated?: (project: ProjectManifest) => void;
};

export function TestTreePanel({ project, onSelectTest, onProjectUpdated }: Props) {
  const [expandedContainers, setExpandedContainers] = useState<string[]>(
    () => project.testCatalog.containers.slice(0, 1).map((container) => container.id),
  );
  const [openSources, setOpenSources] = useState<string[]>([]);

  const vocabulary = project.frameworks[0]?.vocabulary ?? { container: "Container", test: "Test", label: "Label" };
  const plural = (word: string, count: number) => `${count} ${word.toLowerCase()}${count === 1 ? "" : "s"}`;
  const sourceLabel = project.testCatalog.containers.some((container) => container.path.endsWith(".feature")) ? "Gherkin" : "Code";

  function toggleSource(testId: string) {
    setOpenSources((current) => (current.includes(testId) ? current.filter((id) => id !== testId) : [...current, testId]));
  }

  const totalScenarios = useMemo(
    () => project.testCatalog.containers.reduce((sum, container) => sum + container.tests.length, 0),
    [project.testCatalog.containers],
  );

  function toggleContainer(containerId: string) {
    setExpandedContainers((prev) =>
      prev.includes(containerId)
        ? prev.filter((id) => id !== containerId)
        : [...prev, containerId],
    );
  }

  if (project.testCatalog.containers.length === 0) {
    return (
      <div className="rounded-[22px] border border-dashed border-[var(--hairline-strong)] bg-[var(--fill-quinary)] p-8 text-center text-[12.5px] text-[var(--text-quaternary)]">
        No tests found
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-[var(--hairline)] bg-[var(--fill-quinary)] px-4 py-3">
        <div>
          <div className="text-[13px] font-semibold">Discovered test tree</div>
          <div className="mt-1 text-[11.5px] text-[var(--text-quaternary)]">
            {plural(vocabulary.container, project.testCatalog.containers.length)} · {plural(vocabulary.test, totalScenarios)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => onSelectTest({ type: "ALL" })}
          className="inline-flex items-center gap-2 rounded-2xl bg-[var(--accent-strong)] px-4 py-2 text-[12px] font-semibold text-white transition hover:bg-[var(--accent-strong-hover)]"
        >
          <Sparkles size={14} />
          Run full tree
        </button>
      </div>

      <div className="space-y-3">
        {project.testCatalog.containers.map((container, index) => {
          const isExpanded = expandedContainers.includes(container.id);
          const scenarioCount = container.tests.length;

          return (
            <div
              key={container.id}
              className="overflow-hidden rounded-[24px] border border-[var(--hairline)] bg-[var(--surface)] shadow-[0_8px_22px_rgba(0,0,0,0.05)]"
            >
              <div className="flex flex-wrap items-center gap-3 px-4 py-4 sm:flex-nowrap">
                <button
                  type="button"
                  onClick={() => toggleContainer(container.id)}
                  className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[var(--fill-quinary)] text-[var(--text-secondary)] transition hover:bg-[var(--fill-tertiary)]"
                >
                  {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-[var(--accent-strong)]">
                      {container.vocabulary.container} {index + 1}
                    </span>
                    <span className="rounded-full bg-[var(--fill-quinary)] px-2.5 py-1 text-[10px] font-medium text-[var(--text-quaternary)]">
                      {plural(container.vocabulary.test, scenarioCount)}
                    </span>
                  </div>
                  <div className="mt-2 truncate text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                    {container.name}
                  </div>
                  <div className="mt-1 truncate text-[11.5px] text-[var(--text-quaternary)]">
                    {container.path}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectTest({ type: "CONTAINER", containerId: container.id })}
                  className="inline-flex items-center gap-2 rounded-2xl border border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] px-4 py-2 text-[12px] font-semibold text-[var(--accent-strong)] transition hover:bg-[var(--accent-strong)] hover:text-white"
                  title={`Run all ${container.vocabulary.test.toLowerCase()}s in this ${container.vocabulary.container.toLowerCase()}`}
                >
                  <Play size={14} />
                  Run {container.vocabulary.container.toLowerCase()}
                </button>
              </div>

              {isExpanded && (
                <div className="border-t border-[var(--hairline)] bg-[var(--fill-quinary)]/45 px-4 py-3">
                  <div className="space-y-2">
                    {container.tests.map((test, testIndex) => (
                      <div
                        key={test.id}
                        className="rounded-2xl border border-[var(--hairline)] bg-[var(--surface)] shadow-[0_4px_12px_rgba(0,0,0,0.03)]"
                      >
                      <div className="flex flex-wrap items-center gap-3 px-4 py-3 sm:flex-nowrap">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[var(--fill-quinary)] text-[11px] font-semibold text-[var(--text-secondary)]">
                          {testIndex + 1}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13px] font-medium text-[var(--text-primary)]">
                            {test.name}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-2">
                            {test.labels.slice(0, 4).map((label) => (
                              <span
                                key={label}
                                className="rounded-full bg-[var(--fill-quinary)] px-2 py-0.5 text-[10px] font-medium text-[var(--text-quaternary)]"
                              >
                                {label}
                              </span>
                            ))}
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleSource(test.id)}
                          aria-expanded={openSources.includes(test.id)}
                          className={`inline-flex items-center gap-2 rounded-2xl border px-3 py-2 text-[12px] font-semibold transition ${openSources.includes(test.id) ? "border-[var(--accent-soft-border)] bg-[var(--accent-soft-surface)] text-[var(--accent-strong)]" : "border-[var(--hairline-strong)] text-[var(--text-secondary)] hover:bg-[var(--fill-tertiary)]"}`}
                          title={`Show the ${sourceLabel === "Gherkin" ? "Gherkin" : "source"} of this ${container.vocabulary.test.toLowerCase()}`}
                        >
                          <Code2 size={14} />
                          {sourceLabel}
                        </button>

                        <button
                          type="button"
                          onClick={() => onSelectTest({ type: "TESTS", testIds: [test.id] })}
                          className="inline-flex items-center gap-2 rounded-2xl border border-[var(--hairline-strong)] bg-[var(--surface)] px-4 py-2 text-[12px] font-semibold text-[var(--text-primary)] transition hover:border-[var(--accent-soft-border)] hover:bg-[var(--accent-strong)] hover:text-white"
                          title={`Run this ${container.vocabulary.test.toLowerCase()}`}
                        >
                          <Play size={14} />
                          Run {container.vocabulary.test.toLowerCase()}
                        </button>
                      </div>

                      {openSources.includes(test.id) && (
                        <div className="border-t border-[var(--hairline)] px-4 py-3">
                          <TestSourceView
                            projectId={project.id}
                            testId={test.id}
                            onRunRows={(lines) => onSelectTest({ type: "TESTS", testIds: [test.id], exampleLines: { [test.id]: lines } })}
                            onProjectUpdated={onProjectUpdated}
                          />
                        </div>
                      )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
