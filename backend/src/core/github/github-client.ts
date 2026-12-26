import { z } from "zod";

const API = "https://api.github.com";
// The version whose dispatch answers with the run it started when it is asked to.
const API_VERSION = "2022-11-28";
const TIMEOUT_MS = 20_000;
const MAX_PAGES = 5;

export const REPOSITORY = /^(?!\.)[\w.-]{1,39}\/(?!\.{1,2}$)[\w.-]{1,100}$/;
export const WORKFLOW_FILE = /^[\w][\w.-]{0,199}\.ya?ml$/;

export class GitHubError extends Error {
  /** `temporary`: worth asking again later. */
  constructor(message: string, readonly status: number, readonly temporary: boolean) {
    super(message);
  }
}

export interface GitHubRepository { name: string; defaultBranch: string }
export interface GitHubRun { status: string; conclusion: string | null; url: string; number: string; startedAt: string | undefined }

const repositories = z.array(z.object({ full_name: z.string(), default_branch: z.string(), archived: z.boolean().optional() }));
const workflows = z.object({ workflows: z.array(z.object({ name: z.string(), path: z.string(), state: z.string() })) });
const dispatched = z.object({ workflow_run_id: z.number().int(), html_url: z.string() });
const run = z.object({ status: z.string(), conclusion: z.string().nullable(), html_url: z.string(), run_number: z.number(), run_started_at: z.string().nullish() });

/** The part of GitHub's API that starts and follows a workflow. */
export class GitHubClient {
  constructor(private readonly token: string) {}

  private async request(method: string, path: string, options: { body?: unknown; raw?: boolean } = {}): Promise<Response> {
    let response: Response;
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: {
          Accept: options.raw ? "application/vnd.github.raw+json" : "application/vnd.github+json",
          Authorization: `Bearer ${this.token}`,
          "X-GitHub-Api-Version": API_VERSION,
          "User-Agent": "Qualnexa",
          ...(options.body ? { "Content-Type": "application/json" } : {}),
        },
        body: options.body ? JSON.stringify(options.body) : null,
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      throw new GitHubError("GitHub cannot be reached now.", 0, true);
    }
    if (response.ok) return response;

    const { message } = (await response.json().catch(() => ({}))) as { message?: unknown };
    const detail = typeof message === "string" ? message.slice(0, 300) : `HTTP ${response.status}`;
    const limited = response.status === 429 || (response.status === 403 && (response.headers.get("x-ratelimit-remaining") === "0" || response.headers.has("retry-after")));
    if (limited) throw new GitHubError("GitHub is receiving too many requests with this key. Try again later.", response.status, true);
    if (response.status === 401) throw new GitHubError("GitHub does not accept the key: it expired or was deleted. Save a new one in Settings → GitHub.", 401, false);
    if (response.status === 403) throw new GitHubError(`The key of Settings → GitHub has no permission for this: it needs Actions (read and write) and Contents (read). GitHub said: ${detail}`, 403, false);
    if (response.status === 404) throw new GitHubError("GitHub does not find it, or the key of Settings → GitHub does not include this repository.", 404, false);
    throw new GitHubError(`GitHub said: ${detail}`, response.status, response.status >= 500);
  }

  private async read<T>(schema: z.ZodType<T>, response: Response): Promise<T> {
    const parsed = schema.safeParse(await response.json().catch(() => undefined));
    if (!parsed.success) throw new GitHubError("GitHub gave an answer that Qualnexa does not understand.", 502, true);
    return parsed.data;
  }

  /** Those the key can see, the most recently used first. */
  async repositories(): Promise<GitHubRepository[]> {
    const found: GitHubRepository[] = [];
    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const items = await this.read(repositories, await this.request("GET", `/user/repos?per_page=100&sort=pushed&page=${page}`));
      found.push(...items.filter((item) => !item.archived).map((item) => ({ name: item.full_name, defaultBranch: item.default_branch })));
      if (items.length < 100) break;
    }
    return found;
  }

  async workflows(repository: string): Promise<{ file: string; name: string }[]> {
    const { workflows: items } = await this.read(workflows, await this.request("GET", `/repos/${repository}/actions/workflows?per_page=100`));
    return items
      .filter((item) => item.state === "active" && item.path.startsWith(".github/workflows/"))
      .map((item) => ({ file: item.path.slice(".github/workflows/".length), name: item.name }));
  }

  async workflowSource(repository: string, file: string, branch: string): Promise<string> {
    const response = await this.request("GET", `/repos/${repository}/contents/.github/workflows/${encodeURIComponent(file)}?ref=${encodeURIComponent(branch)}`, { raw: true });
    return response.text();
  }

  async dispatch(repository: string, file: string, branch: string, inputs: Record<string, string>): Promise<{ runId: number; url: string }> {
    const response = await this.request("POST", `/repos/${repository}/actions/workflows/${encodeURIComponent(file)}/dispatches`, { body: { ref: branch, inputs, return_run_details: true } });
    const started = await this.read(dispatched, response);
    return { runId: started.workflow_run_id, url: started.html_url };
  }

  async run(repository: string, runId: number): Promise<GitHubRun> {
    const item = await this.read(run, await this.request("GET", `/repos/${repository}/actions/runs/${runId}`));
    return { status: item.status, conclusion: item.conclusion, url: item.html_url, number: String(item.run_number), startedAt: item.run_started_at ?? undefined };
  }

  async cancel(repository: string, runId: number): Promise<void> {
    try {
      await this.request("POST", `/repos/${repository}/actions/runs/${runId}/cancel`);
    } catch (error) {
      // It had just finished: following it says how.
      if (!(error instanceof GitHubError && error.status === 409)) throw error;
    }
  }
}
