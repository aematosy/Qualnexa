import type { FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { instructions, scopeMessage, type Gate, type Visit } from "./gate.js";

/**
 * The generations of MCP before 2026-07-28, as they were published in 1.31.
 * Temporary: Settings → Activity says which apps still use them. When nobody
 * does, this file and its line in `mcp-routes.ts` go away, and the SDK
 * answers those apps which version they need.
 */

const PROTOCOLS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];

const messageSchema = z.object({ jsonrpc: z.literal("2.0"), id: z.union([z.string(), z.number()]).optional(), method: z.string().max(200).optional(), params: z.record(z.string(), z.unknown()).optional() });

export async function answerLegacy(request: FastifyRequest, reply: FastifyReply, gate: Gate, visit: Visit, { web, version }: { web: string; version: string }) {
  const said = request.headers["mcp-protocol-version"];
  if (said !== undefined && !PROTOCOLS.includes(String(said))) {
    return reply.code(400).send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: `Unsupported protocol version. Use one of: 2026-07-28, ${PROTOCOLS.join(", ")}` } });
  }
  // The oldest ones do not say it.
  visit.protocol = String(said ?? "before 2025-06-18");

  const answer = async (raw: unknown): Promise<object | undefined> => {
    const parsed = messageSchema.safeParse(raw);
    if (!parsed.success) return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request." } };
    const { id, method, params = {} } = parsed.data;
    // Notifications, and answers to questions that are never asked.
    if (id === undefined || !method) return undefined;
    const result = (value: object) => ({ jsonrpc: "2.0", id, result: value });
    const error = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

    switch (method) {
      case "initialize": {
        const asked = params.protocolVersion;
        return result({
          protocolVersion: typeof asked === "string" && PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
          capabilities: { tools: {} },
          serverInfo: { name: "qualnexa", title: "Qualnexa", version },
          instructions: instructions(web),
        });
      }
      case "ping": return result({});
      case "tools/list": return result({ tools: gate.tools(visit) });
      case "tools/call": {
        const called = await gate.call(visit, params.name, params.arguments);
        if (called.kind === "unknown") return error(-32602, "Unknown tool.");
        if (called.kind === "scope") return result({ content: [{ type: "text", text: scopeMessage(called.needs) }], isError: true });
        return result({ content: [{ type: "text", text: called.text }], isError: called.isError });
      }
      default: return error(-32601, "Method not found.");
    }
  };

  if (Array.isArray(request.body)) {
    if (request.body.length === 0 || request.body.length > 20) return reply.code(400).send({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid request." } });
    const answers = [];
    for (const message of request.body) answers.push(await answer(message));
    const given = answers.filter(Boolean);
    return given.length > 0 ? given : reply.code(202).send();
  }
  return await answer(request.body) ?? reply.code(202).send();
}
