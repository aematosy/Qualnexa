import type { ProjectManifest } from "../types/api-project";
import type { ExecutionSummary } from "../types/execution-job";
import { ExecutionList } from "./ExecutionList";
import { PageHeader } from "./ui";

export function HistorySection({ projects, refreshKey, onOpenJob }: { projects: ProjectManifest[]; refreshKey: string; onOpenJob: (job: ExecutionSummary) => void }) {
  return (
    <div className="qn-page">
      <PageHeader title="History" description="Every execution of every project, with how it ended" />
      <ExecutionList projects={projects} refreshKey={refreshKey} onOpen={onOpenJob} />
    </div>
  );
}
