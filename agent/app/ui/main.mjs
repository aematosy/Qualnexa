import { viewOf } from "./view.mjs";

const { core, event } = window.__TAURI__;
const byId = (id) => document.getElementById(id);

function show(state) {
  const { facts, problem, connect, canCancel, canSelect, canRetry } = viewOf(state);
  byId("facts").replaceChildren(...facts.map(([name, value]) => {
    const row = document.createElement("div");
    for (const [tag, text] of [["dt", name], ["dd", value]]) {
      const cell = document.createElement(tag);
      cell.textContent = text;
      row.append(cell);
    }
    return row;
  }));
  byId("problem").textContent = problem;
  byId("problem").hidden = !problem;
  byId("connect").textContent = connect ?? "";
  byId("connect").hidden = !connect;
  byId("cancel").hidden = !canCancel;
  byId("select").disabled = !canSelect;
  byId("retry").hidden = !canRetry;
}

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
