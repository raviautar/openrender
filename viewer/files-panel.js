// OpenRender: Details, Storage, the files a render keeps: what there is, whose, how big, with Download and Delete, and
// what agents cleared in the last 30 days, to put back or delete for good. openFiles({id}).
//
// It's for the person at this computer, who sees everybody's files; the server refuses anybody else. It sends no client
// id, so a render that is open hears of what is deleted here. Names come from anybody: they are drawn as text.

import { confirmDialog, esc, icon } from "./ui.js";
import { HIDDEN, callJson, many, runtimeUrl, sizeWords } from "./render-call.js";

const ROWS = 100;                    // drawn at a time
const KIND = {
  "application/pdf": "PDF", "application/zip": "ZIP", "application/json": "JSON", "application/octet-stream": "File", "text/csv": "CSV", "text/plain": "Text", "text/markdown": "Markdown",
  "image/svg+xml": "SVG", "video/quicktime": "MOV", "audio/mpeg": "MP3",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "Word", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "Excel", "application/vnd.openxmlformats-officedocument.presentationml.presentation": "PowerPoint",
};
const kind = (t) => KIND[t] || String(t).split("/").pop().replace(/^x-/, "").toUpperCase().slice(0, 12);
const day = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(+d) ? "" : d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
};
const words = (v) => String(v ?? "").replace(new RegExp(HIDDEN, "gu"), " ").slice(0, 200);
const who = (f) => (f.by === "visitor" ? "Visitor" : f.by === "agent" ? words(f.byName) || "An agent" : "You");

export async function openFiles({ id, changed = () => {} }) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog oa-files-dialog";
  d.setAttribute("aria-labelledby", "oa-files-title");
  d.innerHTML = `<div class="ho-head"><h2 id="oa-files-title" tabindex="-1">Files this render keeps</h2><button type="button" class="icon-btn ho-close" aria-label="Close">${icon("x", 16)}</button></div>
    <p class="oa-files-sum"></p><p class="oa-files-said" role="status"></p><div class="oa-files-body"></div>`;
  const body = d.querySelector(".oa-files-body"), said = d.querySelector(".oa-files-said");
  let L = null, from = 0;

  function say(text, error = false) { said.textContent = text; said.classList.toggle("error", error); }
  function row(f) {
    const name = esc(words(f.name)), at = runtimeUrl(id, `/files/${encodeURIComponent(f.id)}`);
    return `<li data-id="${esc(f.id)}"><span class="oa-file-pic">${icon(f.picture ? "image" : "doc", 18)}${f.picture ? `<img src="${at}/preview" alt="" loading="lazy">` : ""}</span>
      <span class="oa-file-what"><b><bdi>${name}</bdi></b><small>${esc([`${kind(f.type)}, ${sizeWords(f.size)}`, ...(f.shared ? ["Shared"] : []), [who(f), day(f.at)].filter(Boolean).join(", ")].join(" · "))}</small></span>
      <a class="icon-btn" href="${at}" download aria-label="Download ${name}" title="Download">${icon("download", 16)}</a><button type="button" class="icon-btn" data-do="one" aria-label="Delete ${name}" title="Delete">${icon("trash", 16)}</button></li>`;
  }
  function draw() {
    const n = L.files.length, cleared = L.cleared || [], held = cleared.reduce((k, c) => k + c.bytes, 0);
    from = Math.max(0, Math.min(from, Math.floor((n - 1) / ROWS) * ROWS));
    d.querySelector(".oa-files-sum").textContent = `${n ? `${many(n, "file")}, ${sizeWords(L.total.bytes)} of ${sizeWords(L.limits.bytes)}` : "No files are kept"}${held ? `${n ? "," : ""} and ${sizeWords(held)} cleared` : ""}.${L.free == null ? "" : ` This computer has ${sizeWords(L.free)} free.`}`;
    const off = (no) => (no ? ' aria-disabled="true"' : "");
    body.innerHTML = `${n ? `<ul class="oa-files" aria-label="Files">${L.files.slice(from, from + ROWS).map(row).join("")}</ul>` : ""}
      ${n > ROWS ? `<div class="oa-files-pages"><button type="button" class="btn" data-do="prev"${off(!from)}>Newer</button><span>${from + 1} to ${Math.min(n, from + ROWS)} of ${n.toLocaleString("en-US")}</span><button type="button" class="btn" data-do="next"${off(from + ROWS >= n)}>Older</button></div>` : ""}
      ${cleared.length ? `<ul class="oa-cleared" aria-label="Cleared">${cleared.map((c) => {
        const what = esc(many(c.files, "file")), on = `${what} cleared on ${esc(day(c.at))}`;
        return `<li data-set="${esc(c.set)}"><span><bdi>${esc(words(c.by) || "An agent")}</bdi> cleared ${what} (${sizeWords(c.bytes)}) on ${esc(day(c.at))}. ${c.files === 1 ? "It" : "They"} can be put back until ${esc(day(c.until))}.</span>
        <span class="oa-cleared-do"><button type="button" class="btn" data-do="back" aria-label="Put back ${on}">Put back</button><button type="button" class="btn" data-do="gone" aria-label="Delete for good ${on}">Delete for good</button></span></li>`;
      }).join("")}</ul>` : ""}
      ${n ? `<div class="actions"><button type="button" class="btn danger" data-do="all">Delete all files</button></div>` : ""}`;
    // A picture nobody has drawn small yet: its icon stays.
    for (const img of body.querySelectorAll("img")) img.addEventListener("error", () => img.remove());
  }
  // One thing at a time, then the list as it is now; the focus goes to what took the place of what went.
  let busy = false;
  async function act(fn, focus) {
    if (busy) return;
    busy = true;
    d.setAttribute("aria-busy", "true");
    try {
      const done = await fn();
      if (done == null) return;
      L = await callJson(id, "GET", "/files?scope=all");
      draw();
      say(done);
      (focus?.() || d.querySelector("#oa-files-title")).focus();
      changed();
    } catch (e) {
      if (e.code === "changed") try { L = await callJson(id, "GET", "/files?scope=all"); draw(); } catch {}
      say(e.message, true);
    } finally { busy = false; d.setAttribute("aria-busy", "false"); }
  }
  const sure = (title, text) => confirmDialog({ title, body: text, confirm: "Delete", danger: true });

  d.addEventListener("click", (e) => {
    if (e.target === d || e.target.closest?.(".ho-close")) return d.close();
    const b = e.target.closest?.("[data-do]");
    if (!b || b.getAttribute("aria-disabled") === "true") return;
    const li = b.closest("li"), f = li && L.files.find((x) => x.id === li.dataset.id), c = li && L.cleared?.find((x) => x.set === li.dataset.set);
    const nth = li ? li.parentNode.children.indexOf(li) : 0;
    switch (b.dataset.do) {
      case "prev": case "next": {
        from += b.dataset.do === "next" ? ROWS : -ROWS;
        draw();
        const span = body.querySelector(".oa-files-pages span");
        say(`Files ${span.textContent}`);
        body.querySelector(`[data-do="${b.dataset.do}"]`).focus();
        return;
      }
      case "one": return void act(async () => {
        const name = words(f.name);
        if (!(await sure(`Delete “${name}”?`, `${f.shared ? "Everyone who opens the render loses it. " : f.by === "visitor" ? "The visitor who added it loses it. " : ""}This can't be undone.`))) return null;
        const r = await callJson(id, "DELETE", `/files/${encodeURIComponent(f.id)}`);
        return r.deleted === false ? `${name} was gone already.` : `Deleted ${name}.`;
      }, () => { const all = body.querySelectorAll('[data-do="one"]'); return all[Math.min(nth, all.length - 1)]; });
      case "all": return void act(async () => {
        L = await callJson(id, "GET", "/files?scope=all");      // others may have added some since it was drawn
        draw();
        const n = L.files.length;
        if (!n) return "No files are kept any more.";
        if (!(await sure(n === 1 ? "Delete the file it keeps?" : `Delete all ${many(n, "file")}?`, "Yours, the shared ones and those visitors keep for themselves. This can't be undone."))) return null;
        const r = await callJson(id, "DELETE", `/files?scope=all&seen=${n}.${L.files[0].id}`);
        return `Deleted ${many(r.cleared, "file")}.`;
      });
      case "back": return void act(async () => {
        const r = await callJson(id, "PUT", "/files", { restore: true, set: c.set });
        return `${many(r.back, "file")} ${r.back === 1 ? "is" : "are"} back.${r.kept ? ` ${r.kept} ${r.kept === 1 ? "was" : "were"} here already.` : ""}`;
      });
      case "gone": return void act(async () => {
        if (!(await sure(`Delete ${many(c.files, "cleared file")} for good?`, "They can't be put back after this."))) return null;
        await callJson(id, "DELETE", `/files?cleared=${encodeURIComponent(c.set)}`);
        return `Deleted ${many(c.files, "file")} for good.`;
      });
    }
  });
  d.addEventListener("close", (e) => { if (e.target === d) d.remove(); });
  try { L = await callJson(id, "GET", "/files?scope=all"); draw(); } catch (e) { say(e.message, true); }
  document.body.append(d);
  d.showModal();
  d.querySelector("#oa-files-title").focus();
}
