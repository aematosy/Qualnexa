import {
  ExternalLink,
  GitBranch,
  GitCommitHorizontal,
  Workflow,
} from "lucide-react";

import type {
  ExecutionCiOrigin,
} from "../types/execution-job";

const PROVIDER_LABEL: Record<ExecutionCiOrigin["provider"], string> = {
  github: "GitHub Actions",
  gitlab: "GitLab CI",
  jenkins: "Jenkins",
  azure: "Azure Pipelines",
  other: "CI",
};

/** Branch, commit, build and pipeline link of an execution published from CI. */
export function CiOriginBadge({ ci, compact = false }: { ci: ExecutionCiOrigin; compact?: boolean }) {
  return (
    <span className="inline-flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-[var(--text-tertiary)]">
      <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft-surface)] px-2 py-0.5 font-semibold text-[var(--accent-strong)]">
        <Workflow size={11} />
        {PROVIDER_LABEL[ci.provider] ?? "CI"}{ci.buildNumber && !compact ? ` #${ci.buildNumber}` : ""}
      </span>
      {ci.branch && <span className="inline-flex items-center gap-1 font-mono"><GitBranch size={11} />{ci.branch}</span>}
      {ci.commit && <span className="inline-flex items-center gap-1 font-mono" title={ci.commitMessage ?? ci.commit}><GitCommitHorizontal size={11} />{ci.commit.slice(0, 7)}</span>}
      {ci.pipelineUrl && !compact && (
        <a href={ci.pipelineUrl} target="_blank" rel="noreferrer noopener" onClick={(event) => event.stopPropagation()} className="inline-flex items-center gap-1 font-semibold text-[var(--accent-strong)] hover:underline">
          Pipeline <ExternalLink size={11} />
        </a>
      )}
    </span>
  );
}
