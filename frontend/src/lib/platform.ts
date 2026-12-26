/**
 * Published for a team: tests run in CI, and nothing runs or is read on the
 * server. The server writes it in the page, so it is known from the start.
 */
export const HOSTED = document.querySelector("meta[name='qualnexa-mode']")?.getAttribute("content") === "hosted";
