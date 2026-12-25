// OpenRender: Details, What this render may do. What the person allowed a render's code, to be taken back, and at the
// computer OpenRender runs on the tool servers a render may ask for. Loaded when it is opened (details.js).

import { esc, icon, toast } from "./ui.js";
import { callJson, clean, keptCount, many, runtimeInfo } from "./render-call.js";

export async function openRuntimePermissions({ id, title = "" }) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog oa-ask";
  d.setAttribute("aria-labelledby", "oa-perm-title");
  let tools = null, last = null, box = null;
  const draw = (r) => {
    last = r;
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
    // (the same part again while its list is the same: what is being typed there stays)
    if (tools) d.append(box ||= toolServers(id, tools, (list, word) => { tools = list; box = null; draw(last); box.said(word); }));
  };
  // (only at the computer OpenRender runs on: elsewhere the server doesn't say, and nothing of it shows)
  const [r, there] = await Promise.all([runtimeInfo(id), callJson(id, "GET", "/tool-servers").catch(() => null)]);
  tools = there?.servers || null;
  draw(r);
  document.body.append(d);
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

// The tool servers any render here may ask for, under what this one may do: one is added by its address, once it answers.
function toolServers(id, list, changed) {
  const box = document.createElement("section");
  box.className = "oa-tools";
  box.innerHTML = `<h3>Tool servers</h3>
    <p class="oa-ask-by">Tools (MCP) that renders on this computer may ask to use. You're asked before a render uses one, and before each tool.</p>
    ${list.length ? `<ul class="oa-perms">${list.map((s, i) => `<li><span>${esc(clean(s.name, 60))} <small>${esc(clean(s.address || s.program, 120))}${s.page ? "" : " · from your file"}</small></span>${s.page ? `<button type="button" class="btn" data-out="${i}" aria-label="Take out: ${esc(clean(s.name, 60))}">Take out</button>` : ""}</li>`).join("")}</ul>` : ""}
    <p class="oa-ask-by" role="status" data-done></p>
    <button type="button" class="btn" data-add>${icon("plus", 14)}Add a tool server</button>
    <form hidden novalidate>
      <label class="oa-field">Name<input name="name" maxlength="60" autocomplete="off" placeholder="Notes"></label>
      <label class="oa-field">Address<input name="address" type="url" inputmode="url" maxlength="2000" autocomplete="off" spellcheck="false" placeholder="https://example.com/mcp"></label>
      <label class="oa-field">Key, if it needs one<input name="key" type="password" maxlength="4000" autocomplete="off"></label>
      <p class="oa-ask-by" role="status" data-said>The key stays on this computer and goes only to this address.</p>
      <div class="actions"><button type="button" class="btn" data-no>Cancel</button><button type="submit" class="btn primary">Add</button></div>
    </form>`;
  const form = box.querySelector("form"), open = box.querySelector("[data-add]"), said = box.querySelector("[data-said]"), go = form.querySelector("[type=submit]");
  open.addEventListener("click", () => { form.hidden = false; open.hidden = true; form.querySelector("input").focus(); form.scrollIntoView({ block: "nearest" }); });
  box.querySelector("[data-no]").addEventListener("click", () => { form.reset(); form.hidden = true; open.hidden = false; open.focus(); });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (go.disabled) return;
    const v = Object.fromEntries(["name", "address", "key"].map((k) => [k, form.querySelector(`[name="${k}"]`).value.trim()]));
    go.disabled = true; said.classList.remove("error"); said.textContent = "Looking which tools it has…";
    try {
      const j = await callJson(id, "POST", "/tool-servers", v);
      changed(j.servers, `Added ${v.name}: ${j.tools.length ? `${many(j.tools.length, "tool")}, ${j.tools.slice(0, 3).map((t) => clean(t.title, 40)).join(", ")}${j.tools.length > 3 ? " and more" : ""}` : "it has no tools yet"}.`);
    } catch (err) { said.classList.add("error"); said.textContent = err.message; go.disabled = false; if (/ key\b/.test(err.message)) form.querySelector('[name="key"]').focus(); }
  });
  for (const b of box.querySelectorAll("[data-out]")) b.addEventListener("click", async () => {
    b.disabled = true;
    try { changed((await callJson(id, "DELETE", "/tool-servers", { name: list[Number(b.dataset.out)].name })).servers, `Took out ${clean(list[Number(b.dataset.out)].name, 60)}.`); } catch (e) { toast(e.message, { error: true }); b.disabled = false; }
  });
  // (in the dialog, not in a message behind it; and the keyboard goes on from here)
  box.said = (word) => { open.focus(); setTimeout(() => { box.querySelector("[data-done]").textContent = word || ""; }, 50); };
  return box;
}
