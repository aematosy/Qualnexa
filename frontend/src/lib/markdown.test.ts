import assert from "node:assert/strict";
import { test } from "node:test";

import { parseInline, parseMarkdown } from "./markdown.ts";

test("inline code, bold and italics; no HTML is interpreted", () => {
  assert.deepEqual(parseInline("**Fallo** en `test_x` *hoy* <script>"), [
    { type: "strong", text: "Fallo" }, { type: "text", text: " en " }, { type: "code", text: "test_x" },
    { type: "text", text: " " }, { type: "em", text: "hoy" }, { type: "text", text: " <script>" },
  ]);
});

test("headings, lists, tables, code and rules", () => {
  const blocks = parseMarkdown("### Resumen\nHoy hay\n2 fallos.\n\n- uno\n- **dos**\n\n1. a\n2. b\n\n| Test | Estado |\n|---|---|\n| x | FAILED |\n\n```\ncode\n```\n---");
  assert.deepEqual(blocks.map((block) => block.type), ["heading", "paragraph", "list", "list", "table", "code", "rule"]);
  assert.deepEqual(blocks[1], { type: "paragraph", content: [{ type: "text", text: "Hoy hay 2 fallos." }] });
  assert.equal(blocks[3]?.type === "list" && blocks[3].ordered, true);
  assert.equal(blocks[4]?.type === "table" && blocks[4].rows.length, 1);
});
