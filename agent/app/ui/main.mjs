import { viewOf } from "./view.mjs";

const { core, event } = window.__TAURI__;
const byId = (id) => document.getElementById(id);

function show(state) {
  const { facts, problem, canSelect, canRetry } = viewOf(state);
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
  byId("select").disabled = !canSelect;
  byId("retry").hidden = !canRetry;
}

const failed = (error) => show({ engine: { status: "failed", message: String(error) }, folder: null, discovery: { status: "none" } });
byId("select").addEventListener("click", () => core.invoke("select_folder").catch(failed));
byId("retry").addEventListener("click", () => core.invoke("retry_engine").catch(failed));

// First listen, then ask: nothing that changes in between is missed.
let heard = false;
event.listen("state", ({ payload }) => { heard = true; show(payload); })
  .then(() => core.invoke("get_state"))
  .then((state) => { if (!heard) show(state); })
  .catch(failed);
