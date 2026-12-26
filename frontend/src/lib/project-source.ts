/** The computer of the project runs it (a published Qualnexa has no code of its own). */
export const onComputer = (sourceType: string): boolean => sourceType === "RUNNER";

/** Nothing here can run its tests: it only shows what its pipelines publish. */
export function onlyResults(sourceType: string, hosted: boolean): boolean {
  return sourceType === "CI" || (hosted && !onComputer(sourceType));
}

/** The line that connects a computer, ready to paste in its terminal. */
export function setupCommand(address: string, code: string): string {
  return `npm run runner -- setup ${address} ${code}`;
}

/** Where the Qualnexa of this same computer asks for permission. After the #, the code is not sent or logged. */
export function allowAddress(address: string, code: string): string {
  return `http://127.0.0.1:8080/connect-computer#${new URLSearchParams({ server: address, code })}`;
}
