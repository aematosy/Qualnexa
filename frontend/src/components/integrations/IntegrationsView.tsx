import {
  useCallback,
  useEffect,
  useState,
} from "react";

import {
  FolderGit2,
  KeyRound,
  Plus,
  Trash2,
  Webhook,
} from "lucide-react";

import type {
  ProjectManifest,
} from "../../types/api-project";

import type {
  ExecutionSummary,
} from "../../types/execution-job";

import {
  Alert,
  CopyButton,
  PageHeader,
  RefreshButton,
  Segmented,
} from "../ui";

import {
  JobStatusPill,
} from "../JobStatusPill";

import {
  CiOriginBadge,
} from "../CiOriginBadge";

import {
  formatRelativeTime,
} from "../../lib/analytics-format";

import {
  HOSTED,
} from "../../lib/platform";

interface TokenInfo {
  id: string;
  projectId: string;
  name: string;
  hint: string;
  createdAt: string;
  lastUsedAt?: string;
  revokedAt?: string;
}

type SnippetKind = "github" | "gitlab" | "jenkins" | "curl";

const SNIPPET_LABEL: Record<SnippetKind, string> = { github: "GitHub Actions", gitlab: "GitLab CI", jenkins: "Jenkins", curl: "curl" };

function snippet(kind: SnippetKind, baseUrl: string): string {
  switch (kind) {
    case "github":
      return `# .github/workflows/tests.yml (after your test step)
- name: Publish results to Qualnexa
  if: always()
  env:
    QUALNEXA_URL: ${baseUrl}
    QUALNEXA_TOKEN: \${{ secrets.QUALNEXA_TOKEN }}
    QUALNEXA_ENVIRONMENT: staging
  run: |
    curl -fsSL --retry 5 "$QUALNEXA_URL/api/ingest/qualnexa-publish.sh" -o qualnexa-publish.sh
    bash qualnexa-publish.sh "test-results/*.xml" "allure-results/*-result.json"`;
    case "gitlab":
      return `# .gitlab-ci.yml
test:
  script:
    - ./run-tests.sh
  after_script:
    - curl -fsSL --retry 5 "$QUALNEXA_URL/api/ingest/qualnexa-publish.sh" -o qualnexa-publish.sh
    - bash qualnexa-publish.sh "target/surefire-reports/*.xml"
  variables:
    QUALNEXA_URL: ${baseUrl}
    QUALNEXA_ENVIRONMENT: qa
  # QUALNEXA_TOKEN: masked CI/CD variable`;
    case "jenkins":
      return `// Jenkinsfile
post {
  always {
    withCredentials([string(credentialsId: 'qualnexa-token', variable: 'QUALNEXA_TOKEN')]) {
      sh '''
        export QUALNEXA_URL=${baseUrl} QUALNEXA_ENVIRONMENT=qa
        curl -fsSL --retry 5 "$QUALNEXA_URL/api/ingest/qualnexa-publish.sh" -o qualnexa-publish.sh
        bash qualnexa-publish.sh "target/surefire-reports/*.xml"
      '''
    }
  }
}`;
    case "curl":
      return `curl -X POST "${baseUrl}/api/ingest/v1/executions" \\
  -H "Authorization: Bearer $QUALNEXA_TOKEN" \\
  --form-string ciProvider=other \\
  --form-string branch=main \\
  --form-string commit=$(git rev-parse HEAD) \\
  --form-string environment=staging \\
  --form-string externalId=my-run-123 \\
  --form-string analyze=true \\
  -F "file=@results/TEST-suite.xml"`;
  }
}

/** Integrations: ingest tokens per project, CI snippets and recent publications. */
export function IntegrationsView({ projects, canManageTokens, onProjectCreated, onOpenReport }: { projects: ProjectManifest[]; canManageTokens: boolean; onProjectCreated: (project: ProjectManifest) => void; onOpenReport: (executionId: string) => void }) {
  const [projectId, setProjectId] = useState<string>(() => projects[0]?.id ?? "");
  const [tokens, setTokens] = useState<TokenInfo[]>([]);
  const [recent, setRecent] = useState<ExecutionSummary[]>([]);
  const [tokenName, setTokenName] = useState("");
  const [newToken, setNewToken] = useState<string | null>(null);
  const [ciName, setCiName] = useState("");
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<SnippetKind>("github");
  const [error, setError] = useState<string | null>(null);
  const baseUrl = window.location.origin;
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!projectId && projects[0]) setProjectId(projects[0].id);
  }, [projects, projectId]);

  const load = useCallback(async () => {
    if (!projectId) return;
    const [tokensResponse, recentResponse] = await Promise.all([
      fetch(`/api/projects/${projectId}/ingest-tokens`),
      fetch(`/api/ingest/recent?projectId=${encodeURIComponent(projectId)}`),
    ]);
    setTokens(tokensResponse.ok ? ((await tokensResponse.json()) as TokenInfo[]) : []);
    setNow(Date.now());
    setRecent(recentResponse.ok ? ((await recentResponse.json()) as ExecutionSummary[]) : []);
  }, [projectId]);

  useEffect(() => {
    setNewToken(null);
    void load();
  }, [load]);

  async function request<T>(url: string, init: RequestInit): Promise<T> {
    const response = await fetch(url, { ...init, headers: init.body ? { "Content-Type": "application/json" } : {} });
    const body = (await response.json().catch(() => ({}))) as T & { message?: string };
    if (!response.ok) throw new Error(body.message ?? `Request failed (${response.status}).`);
    return body;
  }

  async function createToken() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const created = await request<{ token: string; info: TokenInfo }>(`/api/projects/${projectId}/ingest-tokens`, { method: "POST", body: JSON.stringify({ name: tokenName.trim() }) });
      setNewToken(created.token);
      setTokenName("");
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create the token.");
    } finally {
      setBusy(false);
    }
  }

  async function revoke({ id, name }: TokenInfo) {
    if (!window.confirm(`Revoke the token “${name}”? The pipelines that use it stop publishing.`)) return;
    setError(null);
    try {
      await request(`/api/ingest-tokens/${id}`, { method: "DELETE" });
      await load();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to revoke the token.");
    }
  }

  async function createCiProject() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const project = await request<ProjectManifest>("/api/projects/ci", { method: "POST", body: JSON.stringify({ name: ciName.trim() }) });
      onProjectCreated(project);
      setProjectId(project.id);
      setCiName("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to create the project.");
    } finally {
      setBusy(false);
    }
  }

  const selected = projects.find((project) => project.id === projectId);

  return (
    <div className="qn-page">
      <PageHeader title="Integrations" description={HOSTED ? "Send the results of your pipelines to Qualnexa" : "Publish the results of your pipelines next to your local runs"}>
        <RefreshButton onClick={() => void load()} />
      </PageHeader>

      {error && <Alert>{error}</Alert>}

      <div className="grid gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <aside className="space-y-4">
          <div className="panel rounded-panel border border-[var(--hairline)] p-2">
            <div className="px-2 pb-2 pt-1 text-[11px] font-semibold text-[var(--text-quaternary)]">Projects</div>
            <ul className="space-y-0.5">
              {projects.map((project) => (
                <li key={project.id}>
                  <button type="button" onClick={() => setProjectId(project.id)} className={`flex w-full items-center gap-2 rounded-control px-3 py-2 text-left text-[12.5px] transition ${project.id === projectId ? "bg-[var(--accent-soft-surface)] font-semibold text-[var(--accent-strong)]" : "hover:bg-[var(--fill-quaternary)]"}`}>
                    {project.source.type === "CI" ? <Webhook size={14} /> : <FolderGit2 size={14} />}
                    <span className="min-w-0 flex-1 truncate">{project.name}</span>
                    {project.source.type === "CI" && <span className="text-[9.5px] font-semibold text-[var(--text-quaternary)]">CI</span>}
                  </button>
                </li>
              ))}
            </ul>
          </div>

          <div className="panel rounded-panel border border-[var(--hairline)] p-4">
            <div className="mb-1 text-[13px] font-semibold">{HOSTED ? "New project" : "New CI-only project"}</div>
            <p className="mb-3 text-[11.5px] leading-5 text-[var(--text-tertiary)]">{HOSTED ? "One per repository or suite." : "For suites that only run in pipelines: no local code needed."}</p>
            <div className="flex gap-2">
              <input value={ciName} onChange={(event) => setCiName(event.target.value)} placeholder="checkout-web" className="min-w-0 flex-1 qn-input" />
              <button type="button" disabled={!ciName.trim() || busy} onClick={() => void createCiProject()} className="qn-btn qn-btn-primary"><Plus size={13} />Add</button>
            </div>
          </div>
        </aside>

        <div className="min-w-0 space-y-6">
          {!selected ? (
            <div className="rounded-panel border border-dashed border-[var(--hairline-strong)] p-6 text-[13px] text-[var(--text-quaternary)]">{HOSTED ? "Create a project to get its token and its steps." : "Register a project first, or create a CI-only project."}</div>
          ) : (
            <>
              <section className="panel rounded-panel border border-[var(--hairline)] p-5">
                <header className="mb-4 flex flex-wrap items-center gap-2">
                  <KeyRound size={16} className="text-[var(--accent-strong)]" />
                  <h3 className="text-[14px] font-semibold">Ingest tokens · {selected.name}</h3>
                </header>

                {newToken && (
                  <div className="mb-4 rounded-control border border-[var(--success-soft-border)] bg-[var(--success-soft-surface)] p-3.5">
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                      <span className="text-[12px] font-semibold text-[var(--badge-green-text)]">Copy this token now — it will not be shown again</span>
                      <CopyButton value={newToken} />
                    </div>
                    <code className="block break-all rounded-control bg-[var(--surface)] px-3 py-2 font-mono text-[12px]">{newToken}</code>
                  </div>
                )}

                {!canManageTokens && <p className="mb-4 rounded-control bg-[var(--fill-quinary)] px-3 py-2 text-[12px] text-[var(--text-tertiary)]">Only administrators can create or revoke CI tokens.</p>}
                <div className={`mb-4 flex gap-2 ${canManageTokens ? "" : "hidden"}`}>
                  <input value={tokenName} onChange={(event) => setTokenName(event.target.value)} placeholder="Token name (e.g. github-main)" className="min-w-0 flex-1 qn-input" />
                  <button type="button" disabled={!tokenName.trim() || busy} onClick={() => void createToken()} className="qn-btn qn-btn-primary"><Plus size={14} />Create token</button>
                </div>

                {tokens.length === 0 ? (
                  <p className="text-[12px] text-[var(--text-quaternary)]">No tokens yet. Store them as masked secrets in your pipeline: each one is shown only once.</p>
                ) : (
                  <table className="w-full text-left text-[12.5px]">
                    <thead><tr className="text-[10.5px] text-[var(--text-quaternary)]"><th className="pb-2 font-medium">Name</th><th className="pb-2 font-medium">Token</th><th className="pb-2 font-medium">Created</th><th className="pb-2 font-medium">Last used</th><th className="pb-2" /></tr></thead>
                    <tbody>
                      {tokens.map((token) => (
                        <tr key={token.id} className={token.revokedAt ? "opacity-50" : ""}>
                          <td className="border-t border-[var(--hairline)] py-2 font-semibold">{token.name}</td>
                          <td className="border-t border-[var(--hairline)] py-2 font-mono text-[11.5px]">{token.hint}</td>
                          <td className="border-t border-[var(--hairline)] py-2 text-[var(--text-tertiary)]">{formatRelativeTime(token.createdAt, now)}</td>
                          <td className="border-t border-[var(--hairline)] py-2 text-[var(--text-tertiary)]">{token.lastUsedAt ? formatRelativeTime(token.lastUsedAt, now) : "Never"}</td>
                          <td className="border-t border-[var(--hairline)] py-2 text-right">
                            {token.revokedAt
                              ? <span className="text-[11px] font-semibold text-[var(--badge-red-text)]">Revoked</span>
                              : !canManageTokens ? null : <button type="button" onClick={() => void revoke(token)} className="inline-flex items-center gap-1 rounded-control px-2.5 py-1 text-[11.5px] font-semibold text-[var(--badge-red-text)] transition hover:bg-[var(--danger-soft-surface)]"><Trash2 size={12} />Revoke</button>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </section>

              <section className="panel rounded-panel border border-[var(--hairline)] p-5">
                <header className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold">Publish from your pipeline</h3>
                  <Segmented label="Pipeline" value={kind} options={(Object.keys(SNIPPET_LABEL) as SnippetKind[]).map((item) => ({ value: item, label: SNIPPET_LABEL[item] }))} onChange={setKind} />
                </header>
                <div className="relative">
                  <pre className="overflow-x-auto rounded-control border border-[var(--hairline)] bg-[var(--fill-quaternary)] p-4 font-mono text-[11.5px] leading-5">{snippet(kind, baseUrl)}</pre>
                  <div className="absolute right-3 top-3"><CopyButton value={snippet(kind, baseUrl)} /></div>
                </div>
                <p className="mt-2 text-[11.5px] leading-5 text-[var(--text-tertiary)]">
                  <code className="font-mono">qualnexa-publish.sh</code> (served by this Qualnexa, also in <code className="font-mono">ci/</code>) reads branch, commit, build and pipeline URL from GitHub, GitLab or Jenkins variables, sends the results together with the HTML report of the framework when it finds it, and never fails your pipeline because of failing tests. If your report is in another folder, set <code className="font-mono">QUALNEXA_ARTIFACT</code> to it. Set <code className="font-mono">QUALNEXA_ANALYZE=true</code> to start the AI triage of failed runs.
                </p>
              </section>

              <section className="panel rounded-panel border border-[var(--hairline)] p-5">
                <h3 className="mb-3 text-[14px] font-semibold">Recent publications</h3>
                {recent.length === 0 ? (
                  <p className="text-[12px] text-[var(--text-quaternary)]">Nothing published for this project yet.</p>
                ) : (
                  <ul className="space-y-1">
                    {recent.map((execution) => (
                      <li key={execution.id}>
                        <button type="button" onClick={() => onOpenReport(execution.id)} className="flex w-full flex-wrap items-center gap-3 rounded-control px-3 py-2.5 text-left transition hover:bg-[var(--fill-quaternary)]">
                          <JobStatusPill status={execution.status} />
                          {execution.ci && <CiOriginBadge ci={execution.ci} compact />}
                          {execution.environment && <span className="rounded-chip bg-[var(--fill-tertiary)] px-2 py-0.5 text-[10.5px] text-[var(--text-tertiary)]">{execution.environment}</span>}
                          <span className="ml-auto text-[11.5px] tabular-nums text-[var(--text-tertiary)]">
                            {execution.result ? `${execution.result.passed}/${execution.result.total} passed` : execution.error ?? ""} · {formatRelativeTime(execution.createdAt, now)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
