export interface Run { text: string; font?: string; color?: string; fontSize?: number; noWrap?: boolean }

/** What the fonts of the PDF have: Latin letters and the usual signs. */
const DRAWN = /[\u0020-\u007e\u00a0-\u00ff\u0131\u0152\u0153\u02c6\u02da\u02dc\u2013\u2014\u2018-\u201a\u201c-\u201e\u2022\u2026\u2039\u203a\u20ac\u2122\u2212\u200b]/;
/** What the second font adds: other Latin, Greek and Cyrillic. */
const SECOND = /[\u0100-\u024f\u0370-\u052f\u1e00-\u1eff\u2070-\u20cf]/;
const SIGNS: Record<string, string> = { "\u2192": "›", "\u2190": "‹", "\u21d2": "›", "\u2713": "·", "\u2714": "·", "\u2717": "×", "\u2718": "×", "\u2265": ">=", "\u2264": "<=", "\u2260": "!=", "\u2248": "~", "\t": "  ", "\u2010": "-", "\u2011": "-" };

/** Long paths, addresses and names may be cut after their separators. */
export function breakable(text: string): string {
  return text.replace(/\S{40,}/g, (word) => word.replace(/([/\\._\-:,=&?)\]}])(?=[^/\\._\-:,=&?])/g, "$1\u200b").replace(/[^\u200b]{40}(?=[^\u200b])/g, "$&\u200b"));
}

export function fontRuns(text: string, base: Omit<Run, "text"> = {}): Run[] {
  const clean = [...breakable(text.replace(/\u001b\[[0-9;]*m/g, "").normalize("NFC"))].map((char) => (char === "\n" || DRAWN.test(char) || SECOND.test(char) ? char : SIGNS[char] ?? (/\p{Extended_Pictographic}|\p{M}|\p{C}/u.test(char) ? "" : "?")));
  const runs: Run[] = [];
  let second: boolean | undefined;
  for (const char of clean) {
    if (!char) continue;
    const other = char !== "\n" && !DRAWN.test(char[0] as string);
    const last = runs.at(-1);
    if (last && other === second) last.text += char;
    else runs.push({ ...base, text: char, ...(other ? { font: "Second" } : {}) });
    second = other;
  }
  return runs.length > 0 ? runs : [{ ...base, text: "" }];
}

/** Options such as --env are not cut after their dashes. */
const whole = (text: string) => text.split(/(--[\w-]+)/).flatMap((part, index) => (part === "" ? [] : fontRuns(part, index % 2 === 1 ? { noWrap: true } : {})));

/**
 * Whether the text fills its lines when both sides are aligned. A long name
 * that goes to the next line would leave big gaps between the words before it.
 */
export function fillsLines(runs: Run[], width: number): boolean {
  let used = 0;
  for (const run of runs) {
    // Widths of the fonts at the size of the paragraphs.
    const letter = run.font === "Mono" ? 5.4 : 5.15;
    for (const piece of run.noWrap ? [run.text] : run.text.split(/(?<=[\s\u200b/-])/)) {
      const size = piece.trimEnd().length * letter;
      if (used + size > width) {
        if (used < width * 0.86) return false;
        used = 0;
      }
      used += piece.length * letter;
    }
  }
  return true;
}

/** Text of the analyst, with its `code` marked. */
export function rich(text: string): Run[] {
  return text.split(/`([^`]+)`/).flatMap((part, index) => (part === "" ? [] : index % 2 === 1 ? mono(part, { color: "#1f4bc4", fontSize: 9, ...(part.length <= 30 ? { noWrap: true } : {}) }) : whole(part)));
}

export function mono(text: string, base: Omit<Run, "text" | "font"> = {}): Run[] {
  return fontRuns(text).flatMap((run) => (run.font ? [{ ...base, ...run }] : [{ ...base, text: run.text, font: "Mono" }]));
}
