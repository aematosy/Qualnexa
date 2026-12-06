/** A small, safe Markdown subset for assistant answers (no HTML is ever injected). */
export type Inline =
  | { type: "text"; text: string }
  | { type: "strong"; text: string }
  | { type: "em"; text: string }
  | { type: "code"; text: string };

export type Block =
  | { type: "heading"; level: 1 | 2 | 3; content: Inline[] }
  | { type: "paragraph"; content: Inline[] }
  | { type: "list"; ordered: boolean; items: Inline[][] }
  | { type: "code"; text: string }
  | { type: "table"; header: Inline[][]; rows: Inline[][][] }
  | { type: "rule" };

export function parseInline(text: string): Inline[] {
  const out: Inline[] = [];
  const pattern = /(`[^`]+`)|(\*\*[^*]+\*\*)|(\*[^*\s][^*]*\*)/g;
  let last = 0;

  for (const match of text.matchAll(pattern)) {
    const index = match.index ?? 0;
    if (index > last) out.push({ type: "text", text: text.slice(last, index) });
    const token = match[0];
    if (token.startsWith("`")) out.push({ type: "code", text: token.slice(1, -1) });
    else if (token.startsWith("**")) out.push({ type: "strong", text: token.slice(2, -2) });
    else out.push({ type: "em", text: token.slice(1, -1) });
    last = index + token.length;
  }

  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

const tableCells = (line: string) => line.trim().replace(/^\||\|$/g, "").split("|").map((cell) => parseInline(cell.trim()));

export function parseMarkdown(markdown: string): Block[] {
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: Block[] = [];
  let index = 0;

  while (index < lines.length) {
    const line = lines[index] as string;

    if (line.trim() === "") {
      index += 1;
    } else if (line.trim().startsWith("```")) {
      const code: string[] = [];
      index += 1;
      while (index < lines.length && !(lines[index] as string).trim().startsWith("```")) code.push(lines[index++] as string);
      index += 1;
      blocks.push({ type: "code", text: code.join("\n") });
    } else if (/^\s*(---|\*\*\*)\s*$/.test(line)) {
      blocks.push({ type: "rule" });
      index += 1;
    } else if (/^#{1,6}\s/.test(line)) {
      const level = Math.min(3, (/^#+/.exec(line)?.[0].length ?? 1)) as 1 | 2 | 3;
      blocks.push({ type: "heading", level, content: parseInline(line.replace(/^#+\s*/, "")) });
      index += 1;
    } else if (/^\s*\|.*\|\s*$/.test(line) && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[index + 1] ?? "")) {
      const header = tableCells(line);
      index += 2;
      const rows: Inline[][][] = [];
      while (index < lines.length && /^\s*\|.*\|\s*$/.test(lines[index] as string)) rows.push(tableCells(lines[index++] as string));
      blocks.push({ type: "table", header, rows });
    } else if (/^\s*([-*+]|\d+[.)])\s+/.test(line)) {
      const ordered = /^\s*\d+[.)]/.test(line);
      const items: Inline[][] = [];
      while (index < lines.length && /^\s*([-*+]|\d+[.)])\s+/.test(lines[index] as string)) {
        items.push(parseInline((lines[index++] as string).replace(/^\s*([-*+]|\d+[.)])\s+/, "")));
      }
      blocks.push({ type: "list", ordered, items });
    } else {
      const paragraph: string[] = [];
      while (index < lines.length && (lines[index] as string).trim() !== "" && !/^(#{1,6}\s|```|\s*([-*+]|\d+[.)])\s+|\s*\|)/.test(lines[index] as string)) {
        paragraph.push((lines[index++] as string).trim());
      }
      if (paragraph.length === 0) {
        paragraph.push(line.trim());
        index += 1;
      }
      blocks.push({ type: "paragraph", content: parseInline(paragraph.join(" ")) });
    }
  }

  return blocks;
}
