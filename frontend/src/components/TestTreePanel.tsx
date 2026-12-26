import { useMemo, useState } from "react";
import { ChevronRight, Code2, Play, Search } from "lucide-react";

import type { ProjectManifest, TestContainerDescriptor } from "../types/api-project";
import type { ExecutionSelection } from "../types/execution";
import { onComputer } from "../lib/project-source";
import { EmptyState } from "./ui";
import { TestSourceView } from "./TestSourceView";

interface Props {
  project: ProjectManifest;
  onSelectTest: (selection: ExecutionSelection) => void;
  /** Called when editing data changed the project (its catalog was rebuilt). */
  onProjectUpdated?: (project: ProjectManifest) => void;
}

function matching(containers: TestContainerDescriptor[], text: string): TestContainerDescriptor[] {
  if (!text) return containers;
  const has = (value: string) => value.toLowerCase().includes(text);
  return containers.flatMap((container) => {
    if (has(container.name) || has(container.path)) return [container];
    const tests = container.tests.filter((test) => has(test.name) || test.labels.some(has));
    return tests.length > 0 ? [{ ...container, tests }] : [];
  });
}

/** Files and tests found in the project: read any of them, run any of them. */
export function TestTreePanel({ project, onSelectTest, onProjectUpdated }: Props) {
  const { containers } = project.testCatalog;
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<string[]>(() => containers.slice(0, 1).map((container) => container.id));
  const [sources, setSources] = useState<string[]>([]);

  const text = query.trim().toLowerCase();
  const visible = useMemo(() => matching(containers, text), [containers, text]);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

  return (
    <>
      <div className="border-b border-[var(--hairline)] px-2.5 py-2">
        <label className="flex h-8 items-center gap-2 rounded-control px-2 text-[var(--text-quaternary)] focus-within:bg-[var(--fill-quaternary)]">
          <Search size={14} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} aria-label="Find a test" placeholder="Find by name, file or tag" className="w-full bg-transparent text-[13px] text-[var(--text-primary)] outline-none placeholder:text-[var(--text-quaternary)]" />
        </label>
      </div>

      {visible.length === 0 ? <EmptyState title="No test matches your search" /> : (
        <ul>
          {visible.map((container) => {
            const expanded = text !== "" || open.includes(container.id);
            const testWord = container.vocabulary.test.toLowerCase();
            return (
              <li key={container.id} className="border-b border-[var(--hairline)] last:border-0">
                <div className="group flex items-center gap-2 pr-3 transition-colors hover:bg-[var(--fill-quinary)]">
                  <button type="button" onClick={() => setOpen((current) => toggle(current, container.id))} aria-expanded={expanded} className="flex min-w-0 flex-1 items-center gap-2.5 py-2.5 pl-3.5 text-left">
                    <ChevronRight size={15} className={`shrink-0 text-[var(--text-quaternary)] transition-transform duration-200 ${expanded ? "rotate-90" : ""}`} />
                    <span className="min-w-0"><span className="block truncate text-[13px] font-semibold">{container.name}</span>{container.path !== container.name && <span className="block truncate font-mono text-[11.5px] text-[var(--text-quaternary)]">{container.path}</span>}</span>
                    <span className="ml-auto shrink-0 text-[12px] tabular-nums text-[var(--text-quaternary)]">{container.tests.length} {testWord}{container.tests.length === 1 ? "" : "s"}</span>
                  </button>
                  <button type="button" onClick={() => onSelectTest({ type: "CONTAINER", containerId: container.id })} title={`Run every ${testWord} of this ${container.vocabulary.container.toLowerCase()}`} className="qn-btn qn-btn-secondary qn-btn-sm"><Play size={12} />Run</button>
                </div>

                <div className="qn-collapse" data-open={expanded} inert={!expanded}>
                  <div>
                    {expanded && (
                      <ul className="pb-1.5">
                        {container.tests.map((test) => {
                          const showing = sources.includes(test.id);
                          return (
                            <li key={test.id}>
                              <div className="group/test flex items-center gap-2 py-1 pl-[40px] pr-3 transition-colors hover:bg-[var(--fill-quinary)]">
                                <span className="min-w-0 flex-1 py-0.5">
                                  <span className="block truncate text-[13px]" title={test.name}>{test.name}</span>
                                  {test.labels.length > 0 && <span className="block truncate text-[12px] text-[var(--text-quaternary)]">{test.labels.join("  ")}</span>}
                                </span>
                                {/* The code never leaves the computer that runs it. */}
                                {!onComputer(project.source.type) && <button type="button" onClick={() => setSources((current) => toggle(current, test.id))} aria-expanded={showing} aria-label={`Source of ${test.name}`} title="Show the source" className={`qn-btn qn-btn-ghost qn-btn-sm qn-btn-icon ${showing ? "text-[var(--accent-strong)]" : ""}`}><Code2 size={15} /></button>}
                                <button type="button" onClick={() => onSelectTest({ type: "TESTS", testIds: [test.id] })} aria-label={`Run ${test.name}`} title={`Run this ${testWord}`} className="qn-btn qn-btn-ghost qn-btn-sm qn-btn-icon"><Play size={13} /></button>
                              </div>
                              {showing && (
                                <div className="animate-fade-in border-y border-[var(--hairline)] bg-[var(--fill-quinary)] py-3 pl-[40px] pr-3">
                                  <TestSourceView projectId={project.id} testId={test.id} onRunRows={(lines) => onSelectTest({ type: "TESTS", testIds: [test.id], exampleLines: { [test.id]: lines } })} onProjectUpdated={onProjectUpdated} />
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
