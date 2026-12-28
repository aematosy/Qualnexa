import { createMcpHandler, ProtocolError, ProtocolErrorCode, Server } from "@modelcontextprotocol/server";

import { instructions, scopeMessage, type Gate, type Visit } from "./gate.js";

/**
 * MCP 2026-07-28, with the official SDK. Each request brings its version and
 * who asks, and nothing is kept between two of them. The SDK checks the
 * headers against the body and refuses the versions that it does not know.
 */

const LIST_TTL_MS = 60_000;

interface Extra { visit: Visit; web: string }

export function modernMcp(gate: Gate, version: string) {
  const handler = createMcpHandler(({ authInfo }) => {
    const { visit, web } = authInfo?.extra as unknown as Extra;
    const server = new Server({ name: "qualnexa", title: "Qualnexa", version }, { capabilities: { tools: {} }, instructions: instructions(web) });

    // They depend on the permission of the app: nobody else may keep this answer.
    server.setRequestHandler("tools/list", async () => ({ tools: gate.tools(visit), ttlMs: LIST_TTL_MS, cacheScope: "private" as const }));

    server.setRequestHandler("tools/call", async ({ params }) => {
      const answer = await gate.call(visit, params.name, params.arguments);
      if (answer.kind === "unknown") throw new ProtocolError(ProtocolErrorCode.InvalidParams, "Unknown tool.");
      if (answer.kind === "scope") throw new ProtocolError(ProtocolErrorCode.InvalidParams, scopeMessage(answer.needs));
      return { content: [{ type: "text" as const, text: answer.text }], isError: answer.isError };
    });
    return server;
    // The earlier generations are answered apart, and there are no lists that change on their own to subscribe to.
  }, { legacy: "reject", maxSubscriptions: 0 });

  return (request: Request, body: unknown, extra: Extra): Promise<Response> =>
    handler.fetch(request, { parsedBody: body, authInfo: { token: "", clientId: extra.visit.access.connectionId, scopes: [...extra.visit.access.scopes], extra: { ...extra } } });
}
