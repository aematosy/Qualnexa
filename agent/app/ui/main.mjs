import { viewOf } from "./view.mjs";

const { core, event } = window.__TAURI__;
const byId = (id) => document.getElementById(id);

/** Only what changed is written, so the animations of the rest go on. */
function write(id, text) {
  const element = byId(id);
  if (element.textContent !== text) element.textContent = text;
}

function arrive(element) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  element.animate([{ opacity: 0, transform: "translateY(6px)" }, {}], { duration: 320, easing: "ease-out" });
}

function show(state) {
  const view = viewOf(state);
  if (document.body.dataset.cloud !== state.cloud.status) arrive(byId("title").parentElement);
  document.body.dataset.cloud = state.cloud.status;
  document.body.dataset.engine = state.agent.engine.status;
  for (const id of ["title", "detail", "computer", "engine", "version", "work", "projects", "problem"]) write(id, view[id]);
  byId("problem").hidden = !view.problem;
  if (view.connect) write("connect", view.connect);
  byId("connect").hidden = !view.connect;
  byId("cancel").hidden = !view.canCancel;
  byId("open").hidden = !view.canOpen;
  byId("retry").hidden = !view.canRetry;
}

const active = () => document.body.classList.toggle("active", document.hasFocus());
window.addEventListener("focus", active);
window.addEventListener("blur", active);
active();

/** The last thing heard of each part; the rest comes from the first answer. */
const heard = {};
let first;
const draw = () => { if (first) show({ ...first, ...heard }); };

function failed(error) {
  byId("problem").textContent = String(error);
  byId("problem").hidden = false;
}
for (const [id, command] of [["retry", "retry_engine"], ["connect", "connect"], ["cancel", "cancel_connect"], ["open", "open_qualnexa"], ["quit", "quit"]]) {
  byId(id).addEventListener("click", () => core.invoke(command).catch(failed));
}

// First listen, then ask: nothing that changes in between is missed.
Promise.all(["agent", "cloud"].map((part) => event.listen(part, ({ payload }) => { heard[part] = payload; draw(); })))
  .then(() => core.invoke("get_state"))
  .then((state) => { first = state; draw(); })
  .catch(failed);
