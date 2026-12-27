/**
 * A tab that stays open for days keeps the version it was opened with. When
 * the person comes back to it, or goes to another screen, and there is a newer
 * one, it is loaded. Never under a form that is being filled in.
 */
const CHECK_EVERY_MS = 60_000;
const SCRIPT = /\/assets\/index-[\w-]+\.js/;

export function installFreshPage(): void {
  const mine = SCRIPT.exec([...document.scripts].map((script) => script.src).join(" "))?.[0];
  if (!mine) return; // In development the page has no version.
  let old = false;
  let checkedAt = Date.now();

  const busy = () => document.querySelector("[role=dialog], dialog[open]") !== null
    || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input:not([type=checkbox], [type=radio]), textarea")].some((field) => field.value !== "");
  const reload = () => { if (old && !busy()) window.location.reload(); };

  window.addEventListener("hashchange", reload);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") return;
    if (old || Date.now() - checkedAt < CHECK_EVERY_MS) return reload();
    checkedAt = Date.now();
    void fetch("/", { cache: "no-store" }).then((answer) => answer.ok ? answer.text() : "").then((page) => {
      const now = SCRIPT.exec(page)?.[0];
      old = now !== undefined && now !== mine;
      reload();
    }, () => undefined);
  });
}
