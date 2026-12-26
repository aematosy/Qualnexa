/** The computer of the project runs it (a published Qualnexa has no code of its own). */
export const onComputer = (sourceType: string): boolean => sourceType === "RUNNER";

/** Nothing here can run its tests: it only shows what its pipelines publish. */
export function onlyResults(sourceType: string, hosted: boolean): boolean {
  return sourceType === "CI" || (hosted && !onComputer(sourceType));
}

/** The line that connects a computer, ready to paste in its terminal. */
export function setupCommand(address: string, code: string, folder: string): string {
  const path = folder.trim().replace(/^["']|["']$/g, "");
  return `npm run runner -- setup ${address} ${code}${path ? ` "${path}"` : ""}`;
}
