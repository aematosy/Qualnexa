import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import type { CopilotClient, CopilotSession, Tool } from "@github/copilot-sdk";

import {
  AiResponseError,
  textOf,
  type AiCompletion,
  type AiCompletionRequest,
  type AiMessage,
  type AiProvider,
  type AiToolCaller,
} from "../../core/ai/model.js";

const ANSWER_TIMEOUT_MS = 10 * 60_000;
const IDLE_MS = 5 * 60_000;

/** What the runtime of Copilot may see of the server: never its settings or its keys. */
function cleanEnvironment(env: NodeJS.ProcessEnv = process.env): Record<string, string> {
  const names = ["PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "LANG", "SSL_CERT_FILE", "SSL_CERT_DIR", "NODE_EXTRA_CA_CERTS", "HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"];
  return Object.fromEntries(names.flatMap((name) => (env[name] ? [[name, env[name]]] : [])));
}

type Client = Pick<CopilotClient, "createSession" | "deleteSession" | "listModels" | "stop">;

async function startClient(token: string): Promise<Client> {
  const sdk = await import("@github/copilot-sdk").catch(() => {
    throw new AiResponseError("GitHub Copilot is not available on this server.");
  });
  const directory = await mkdtemp(join(tmpdir(), "qualnexa-copilot-"));
  // "empty": without its own tools, files, commands or memory.
  const client = new sdk.CopilotClient({ mode: "empty", gitHubToken: token, useLoggedInUser: false, baseDirectory: directory, workingDirectory: directory, env: cleanEnvironment() });
  await client.start();
  const stop = client.stop.bind(client);
  client.stop = async () => {
    const problems = await stop();
    await rm(directory, { recursive: true, force: true });
    return problems;
  };
  return client;
}

/** One runtime for the last token used; it leaves when nobody asks for a while. */
let shared: { token: string; client: Promise<Client>; users: number; idle?: NodeJS.Timeout | undefined } | undefined;

async function withClient<T>(token: string, start: (token: string) => Promise<Client>, use: (client: Client) => Promise<T>): Promise<T> {
  if (shared?.token !== token) {
    const previous = shared;
    shared = { token, client: start(token), users: 0 };
    if (previous && previous.users === 0) void close(previous);
  }
  const current = shared as NonNullable<typeof shared>;
  clearTimeout(current.idle);
  current.users += 1;

  try {
    return await use(await current.client);
  } catch (error) {
    // A runtime that failed is not used again.
    if (shared === current) shared = undefined;
    throw error;
  } finally {
    current.users -= 1;
    if (current.users === 0) {
      if (shared === current) current.idle = setTimeout(() => { if (shared === current) shared = undefined; void close(current); }, IDLE_MS).unref();
      else void close(current);
    }
  }
}

async function close(runtime: NonNullable<typeof shared>): Promise<void> {
  clearTimeout(runtime.idle);
  await runtime.client.then((client) => client.stop()).catch(() => undefined);
}

function describe(error: unknown): Error {
  if (error instanceof AiResponseError) return error;
  const message = error instanceof Error ? error.message : "it did not answer";
  if (/401|bad credentials|unauthori|authenticat/i.test(message)) return new AiResponseError("GitHub rejected the token: check that it is not expired and has the “Copilot Requests” permission.");
  if (/402|quota|premium request/i.test(message)) return new AiResponseError("Your GitHub Copilot plan has no requests left for this model.");
  if (/403|not (?:enabled|licensed)|subscription/i.test(message)) return new AiResponseError("This GitHub account cannot use Copilot, or this model is off in its settings.");
  return new AiResponseError(`GitHub Copilot: ${message.slice(0, 300)}`);
}

export async function listCopilotModels(token: string, start = startClient): Promise<{ id: string; label: string }[]> {
  try {
    return (await withClient(token, start, (client) => client.listModels()))
      .filter((model) => model.policy?.state !== "disabled")
      .map((model) => ({ id: model.id, label: model.name }));
  } catch (error) {
    throw describe(error);
  }
}

/** Earlier questions and answers as text: each question opens its own session. */
function promptOf(messages: AiMessage[]): string {
  const said = messages.flatMap((message) => {
    const text = textOf(message.content);
    return text ? [{ role: message.role, text }] : [];
  });
  const question = said.pop()?.text ?? "";
  if (said.length === 0) return question;
  return `Conversation so far:\n\n${said.map((item) => `${item.role === "user" ? "User" : "You"}: ${item.text}`).join("\n\n")}\n\nAnswer this now:\n\n${question}`;
}

/** GitHub Copilot with its official SDK and the subscription of who owns the token. */
export class CopilotProvider implements AiProvider {
  readonly id = "copilot";

  constructor(readonly model: string, private readonly token: string, private readonly start: (token: string) => Promise<Client> = startClient) {}

  complete(request: AiCompletionRequest): Promise<AiCompletion> {
    return this.converse(request, async () => ({ content: "There are no tools.", isError: true }));
  }

  async converse(request: AiCompletionRequest, callTool: AiToolCaller): Promise<AiCompletion> {
    request.signal?.throwIfAborted();
    const system = request.responseSchema
      ? `${request.system}\n\nAnswer with a single JSON object, no prose and no code fences, that follows this JSON Schema:\n${JSON.stringify(request.responseSchema)}`
      : request.system;
    const tools: Tool<unknown>[] = (request.tools ?? []).map((tool) => ({
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
      skipPermission: true,
      defer: "never" as const,
      handler: async (input: unknown) => {
        const { content, isError } = await callTool(tool.name, input);
        return { textResultForLlm: content, resultType: isError ? "failure" as const : "success" as const };
      },
    }));

    try {
      return await withClient(this.token, this.start, async (client) => {
        const session = await client.createSession({
          ...(this.model === "auto" ? {} : { model: this.model }),
          systemMessage: { mode: "replace", content: system },
          tools,
          availableTools: tools.map((tool) => `custom:${tool.name}`),
          streaming: Boolean(request.onText),
          infiniteSessions: { enabled: false },
          enableSessionTelemetry: false,
          onPermissionRequest: () => ({ kind: "reject" }),
        });
        try {
          return await this.ask(session, request);
        } finally {
          await session.disconnect().catch(() => undefined);
          await client.deleteSession(session.sessionId).catch(() => undefined);
        }
      });
    } catch (error) {
      request.signal?.throwIfAborted();
      throw describe(error);
    }
  }

  private async ask(session: CopilotSession, request: AiCompletionRequest): Promise<AiCompletion> {
    const usage = { inputTokens: 0, outputTokens: 0 };
    let model = this.model;
    session.on("assistant.usage", ({ data }) => {
      usage.inputTokens += data.inputTokens ?? 0;
      usage.outputTokens += data.outputTokens ?? 0;
      model = data.model;
    });
    if (request.onText) session.on("assistant.message_delta", ({ data }) => request.onText?.(data.deltaContent));

    let cancel: () => void = () => undefined;
    const cancelled = new Promise<never>((_, reject) => {
      cancel = () => { void session.abort().catch(() => undefined); reject(request.signal?.reason); };
    });
    request.signal?.addEventListener("abort", cancel, { once: true });

    try {
      const answer = await Promise.race([session.sendAndWait({ prompt: promptOf(request.messages) }, ANSWER_TIMEOUT_MS), cancelled]);
      const text = answer?.data.content.trim() ?? "";
      if (!text) throw new AiResponseError("GitHub Copilot returned an empty answer.");
      return { content: [{ type: "text", text }], stopReason: "end", usage, model };
    } finally {
      request.signal?.removeEventListener("abort", cancel);
    }
  }
}
