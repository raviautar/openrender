// OpenRender: Details, What this render may do. What the person allowed a render's code, to be taken back.
// Loaded when it is opened (details.js).

import { esc, icon, toast } from "./ui.js";
import { callJson, clean, keptCount, many, runtimeInfo } from "./render-call.js";

export async function openRuntimePermissions({ id, title = "" }) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog oa-ask";
  d.setAttribute("aria-labelledby", "oa-perm-title");
  const draw = (r) => {
    const rows = [];
    const nothing = !r?.error ? `Nothing yet. ${clean(title, 80) ? `“${esc(clean(title, 80))}”` : "It"} asks you the first time it wants Claude, a tool or to keep files.` : esc(r.error);
    if (r?.claude) rows.push(["Ask Claude", "", { what: "claude" }]);
    if (r?.files?.allowed) {
      const n = keptCount(r.files);
      rows.push(["Keep files", n ? `${many(n, "file")}, which ${n === 1 ? "stays" : "stay"} when you take this back` : "none yet", { what: "files" }]);
    }
    for (const s of r?.servers || []) {
      rows.push([`Use ${clean(s.name, 60)}`, s.tools.length ? "" : "no tool allowed yet", { what: "server", server: s.name }]);
      for (const t of s.tools) rows.push([clean(t, 80), `tool of ${clean(s.name, 60)}`, { what: "tool", server: s.name, tool: t }]);
    }
    d.innerHTML = `<div class="ho-head"><h2 id="oa-perm-title">What this render may do</h2><button type="button" class="icon-btn ho-close" aria-label="Close">${icon("x", 16)}</button></div>
      ${rows.length ? `<ul class="oa-perms">${rows.map(([a, b], i) => `<li><span>${esc(a)}${b ? ` <small>${esc(b)}</small>` : ""}</span><button type="button" class="btn" data-n="${i}" aria-label="Take back: ${esc(a)}">Take back</button></li>`).join("")}</ul>` : `<p>${nothing}</p>`}`;
    d.querySelector(".ho-close").addEventListener("click", () => d.close());
    for (const b of d.querySelectorAll("[data-n]")) b.addEventListener("click", async () => {
      b.disabled = true;
      try { draw(await callJson(id, "DELETE", "/allow", rows[Number(b.dataset.n)][2])); } catch (e) { toast(e.message, { error: true }); b.disabled = false; }
    });
  };
  draw(await runtimeInfo(id));
  document.body.append(d);
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}
