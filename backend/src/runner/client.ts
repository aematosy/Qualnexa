import { openAsBlob } from "node:fs";

import { NEXT_WAIT_MS, RUNNER_API, RUNNER_PROTOCOL, type ConnectAnswer, type EventsAnswer, type FolderAnswer, type FoundSummary, type NextAnswer, type QuestionAnswer, type RunnerEvents, type RunnerResult, type RunnerTask, type ShareChange, type SharedProject } from "../core/runners/protocol.js";

/** Qualnexa answered and does not want the request: repeating it changes nothing. */
export class RefusedError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const REQUEST_MS = 60_000;
const UPLOAD_MS = 10 * 60_000;

/** Speaks to the published Qualnexa. This computer always calls; nothing calls it. */
export class RunnerClient {
  constructor(private readonly server: string, private readonly token?: string) {}

  private async post<T>(path: string, body: unknown, timeoutMs = REQUEST_MS, signal?: AbortSignal): Promise<T> {
    const form = body instanceof FormData;
    const limit = AbortSignal.timeout(timeoutMs);
    const response = await fetch(`${this.server}${RUNNER_API}${path}`, {
      method: "POST",
      headers: { ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...(form ? {} : { "Content-Type": "application/json" }) },
      body: form ? body : JSON.stringify(body),
      // The token only goes to the address that was configured.
      redirect: "error",
      signal: signal ? AbortSignal.any([limit, signal]) : limit,
    });
    const answer = await response.json().catch(() => undefined) as (T & { message?: string }) | undefined;
    if (response.ok && answer) return answer;

    const message = answer?.message ?? `Qualnexa answered HTTP ${response.status}.`;
    // 408, 429 and 5xx pass: the server is starting, busy or updating.
    if (response.status >= 400 && response.status < 500 && response.status !== 408 && response.status !== 429) throw new RefusedError(response.status, message);
    throw new Error(message);
  }

  connect(input: { code: string; name: string; platform: string; earlierToken?: string | undefined }): Promise<ConnectAnswer> {
    return this.post("/connect", input);
  }

  async share(projects: SharedProject[], found: FoundSummary[] = []): Promise<void> {
    await this.post("/projects", { projects, found });
  }

  async next(signal?: AbortSignal): Promise<NextAnswer> {
    const { task, change } = await this.post<{ task: RunnerTask | null; change?: ShareChange }>("/next", { protocol: RUNNER_PROTOCOL }, NEXT_WAIT_MS + REQUEST_MS, signal);
    return { task: task ?? undefined, change };
  }

  async folder(answer: FolderAnswer): Promise<void> {
    await this.post("/folder", answer);
  }

  async answer(answer: QuestionAnswer): Promise<void> {
    await this.post("/answers", answer);
  }

  events(executionId: string, events: RunnerEvents): Promise<EventsAnswer> {
    return this.post(`/executions/${encodeURIComponent(executionId)}/events`, events);
  }

  /** Whether Qualnexa says that it kept it. */
  async result(executionId: string, report: RunnerResult, files: { name: string; path: string }[]): Promise<boolean> {
    const form = new FormData();
    form.set("report", JSON.stringify(report));
    for (const file of files) form.append("file", await openAsBlob(file.path), file.name);
    const { accepted } = await this.post<{ accepted?: boolean }>(`/executions/${encodeURIComponent(executionId)}/result`, form, UPLOAD_MS);
    return accepted === true;
  }
}
