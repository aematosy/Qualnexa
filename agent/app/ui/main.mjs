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

let shownFacts;
function showFacts(facts) {
  const now = JSON.stringify(facts);
  if (now === shownFacts) return;
  shownFacts = now;
  byId("facts").replaceChildren(...facts.map(([name, value]) => {
    const row = document.createElement("div");
    for (const [tag, text] of [["dt", name], ["dd", value]]) {
      const cell = document.createElement(tag);
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
}

function show(state) {
  const view = viewOf(state);
  if (document.body.dataset.cloud !== state.cloud.status) arrive(byId("title").parentElement);
  document.body.dataset.cloud = state.cloud.status;
  document.body.dataset.engine = state.agent.engine.status;
  document.body.classList.toggle("looking", view.looking);
  for (const id of ["title", "detail", "computer", "engine", "version", "project", "folder", "problem"]) write(id, view[id]);
  showFacts(view.facts);
  byId("problem").hidden = !view.problem;
  if (view.connect) write("connect", view.connect);
  byId("connect").hidden = !view.connect;
  byId("cancel").hidden = !view.canCancel;
  write("select", view.selectLabel);
  byId("select").disabled = !view.canSelect;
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
for (const [id, command] of [["select", "select_folder"], ["retry", "retry_engine"], ["connect", "connect"], ["cancel", "cancel_connect"]]) {
  byId(id).addEventListener("click", () => core.invoke(command).catch(failed));
}

// First listen, then ask: nothing that changes in between is missed.
Promise.all(["agent", "cloud"].map((part) => event.listen(part, ({ payload }) => { heard[part] = payload; draw(); })))
  .then(() => core.invoke("get_state"))
  .then((state) => { first = state; draw(); })
  .catch(failed);
