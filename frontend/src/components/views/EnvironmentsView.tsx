import { useCallback, useEffect, useState } from "react";
import { Boxes, CircleCheck, CircleX } from "lucide-react";

import type { ProjectManifest } from "../../types/api-project";
import type { DoctorReport } from "../../types/environment";
import { formatDateTime } from "../../lib/execution-format";
import { Alert, EmptyState, PageHeader, RefreshButton, RowsSkeleton, Section } from "../ui";

/** Named targets of the projects, and the tools installed on this machine. */
export function EnvironmentsView({ projects }: { projects: ProjectManifest[] }) {
  const [report, setReport] = useState<DoctorReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/environment/doctor");
      if (!response.ok) throw new Error("Unable to check the tools of this machine.");
      setReport((await response.json()) as DoctorReport);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to check the tools of this machine.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const prepares = report?.tools.some((tool) => tool.prepared !== undefined) ?? false;
  const environments = projects.flatMap((project) => project.environments.map((environment) => ({ ...environment, project })));

  return (
    <div className="qn-page">
      <PageHeader title="Environments" description="Where your tests can point, and what this machine can run">
        <RefreshButton onClick={() => void load()} loading={loading} />
      </PageHeader>

      {error && <Alert onRetry={() => void load()}>{error}</Alert>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Section title="Project environments" description="Found in the configuration of each project" flush>
          {environments.length === 0 ? (
            <EmptyState icon={<Boxes size={24} />} title="No named environments found">Projects without named environments run with their own defaults. You can still type one when you run them.</EmptyState>
          ) : (
            <div className="overflow-x-auto">
              <table className="qn-table min-w-[520px]">
                <thead><tr><th>Environment</th><th>Project</th><th>Defined in</th></tr></thead>
                <tbody>
                  {environments.map((item) => (
                    <tr key={`${item.project.id}-${item.id}`}>
                      <td className="font-semibold">{item.displayName}{item.isDefault && <span className="ml-2 text-[12px] font-normal text-[var(--text-quaternary)]">default</span>}</td>
                      <td>{item.project.name}<div className="text-[12px] text-[var(--text-quaternary)]">{item.project.frameworks[0]?.displayName}</div></td>
                      <td className="break-all font-mono text-[12px] text-[var(--text-tertiary)]">{item.source ?? "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Section>

        <Section title="This machine" description={report ? `Checked ${formatDateTime(report.generatedAt)}` : "Looking for installed tools"} flush>
          {!report ? (!error && <RowsSkeleton rows={6} />) : (
            <>
              <ul className="py-1.5">
                {report.tools.map((tool) => (
                  <li key={tool.id} title={tool.error} className="flex items-center gap-2.5 px-4 py-[7px] text-[13px]">
                    {tool.found ? <CircleCheck size={15} className="text-[var(--status-passed)]" /> : <CircleX size={15} className="text-[var(--text-quinary)]" />}
                    <span className="flex-1">{tool.displayName}</span>
                    <span className={tool.found ? "font-mono text-[12px] text-[var(--text-secondary)]" : "text-[12px] text-[var(--text-quaternary)]"}>{tool.found ? tool.version ?? "Installed" : tool.prepared ? "Added when needed" : "Not found"}</span>
                  </li>
                ))}
              </ul>
              <div className="border-t border-[var(--hairline)] px-4 py-3">
                <h3 className="text-[13px] font-semibold">Java versions</h3>
                {report.jdks.length === 0 ? <p className="mt-1 text-[12.5px] text-[var(--text-tertiary)]">{prepares ? "None installed." : "None installed. Maven and Gradle projects need one."}</p> : (
                  <ul className="mt-2 space-y-2">
                    {report.jdks.map((jdk) => (
                      <li key={jdk.path} className="text-[13px]">
                        <span className="font-medium">{jdk.version ?? "Unknown version"}</span>{jdk.vendor && <span className="text-[var(--text-tertiary)]"> {jdk.vendor}</span>}{jdk.isSystemDefault && <span className="text-[12px] text-[var(--text-quaternary)]"> · system default</span>}
                        <div className="truncate font-mono text-[11.5px] text-[var(--text-quaternary)]" title={jdk.path}>{jdk.path}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              {prepares && <p className="border-t border-[var(--hairline)] px-4 py-3 text-[12.5px] text-[var(--text-tertiary)]">When a project needs something that is missing, or another version, Qualnexa downloads it to a folder of its own. What you have installed does not change.</p>}
            </>
          )}
        </Section>
      </div>
    </div>
  );
}
