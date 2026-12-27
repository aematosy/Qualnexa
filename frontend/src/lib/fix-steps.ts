/** The actions of a suggested fix, one per line. Older analyses wrote them in one paragraph. */
export function fixSteps(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "").trim()).filter(Boolean);
}
