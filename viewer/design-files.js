// OpenRender: a design as a file and back, in the app: one .html that works on its own, its source as a .zip, PowerPoint
// (lib/design-files.mjs makes them), and "Import a design…" in the New menus.

import { icon, esc, toast } from "./ui.js";

// What the server says could not come along (a header: a file has no other place for it).
export function leftOut(res) {
  try { const l = JSON.parse(decodeURIComponent(res.headers.get("x-openrender-left-out") || "%5B%5D")); return Array.isArray(l) ? l : []; } catch { return []; }
}
const sentence = (l) => `${l.what}: ${l.why}${l.boards?.length ? ` (${l.boards.join(", ")}${l.more ? ` and ${l.more} more` : ""})` : ""}.`;

function listDialog(title, lead, lines) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog";
  d.setAttribute("aria-label", title);
  d.innerHTML = `<h2>${esc(title)}</h2><p>${esc(lead)}</p><ul class="left-list">${lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>
    <div class="actions"><button type="button" class="btn primary">Close</button></div>`;
  document.body.append(d);
  d.addEventListener("click", (e) => { if (e.target === d || e.target.closest("button")) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

// The Export items for a design's files. ctx: share.js exportItems'; i: /api/info; get(query, fallback, done): share.js download.
export function designFileItems(ctx, i, get) {
  const board = ctx.board?.(), page = ctx.page?.();
  const pick = "Select an artboard first";
  const run = (query, fallback) => get(ctx.id, query, fallback, (res) => {
    const left = leftOut(res);
    if (!left.length) return toast(query.format === "html" ? "Exported. It opens with no network" : "Exported");
    toast("Exported, with something to know", { ms: 8000, action: { label: "See what", onClick: () => listDialog("What isn't in the file", "The rest came along. These didn't come along as they are:", left.map(sentence)) } });
  });
  const items = [
    { label: "One HTML file", icon: "download", items: [
      { label: ctx.playing?.() ? "This screen" : "Selected artboard", desc: "Opens on its own, pictures and fonts inside", disabled: !board, tip: board ? undefined : pick, onSelect: () => run({ format: "html", board }, "artboard.html") },
      { label: "This page", desc: "Links between its artboards work", onSelect: () => run({ format: "html", page }, "page.html") },
      { label: "Whole design", desc: "Every page, links between artboards work", onSelect: () => run({ format: "html" }, "design.html") },
    ] },
  ];
  if (i.export) items.push({ label: "PowerPoint", icon: "download", items: [
    { label: "Current fonts", desc: "A slide per artboard, text you can edit", onSelect: () => run({ format: "pptx", fonts: "current" }, "design.pptx") },
    { label: "Basic fonts", desc: "Editable, fonts every computer has", onSelect: () => run({ format: "pptx", fonts: "basic" }, "design.pptx") },
    { label: "Artboards as pictures", desc: "Looks the same everywhere, text can't be edited", onSelect: () => run({ format: "pptx", fonts: "pictures" }, "design.pptx") },
    { label: "This page only", desc: "Current fonts", onSelect: () => run({ format: "pptx", page }, "page.pptx") },
  ] });
  items.push({ label: "Source (.zip)", icon: "download", desc: "Its files. Import brings it back as the same design", onSelect: () => run({ format: "source" }, "design.zip") });
  return items;
}

// Pick a .zip and open the design it holds.
export function importDesign() {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".zip,application/zip,application/x-zip-compressed";
  input.hidden = true;
  input.addEventListener("change", async () => {
    const file = input.files[0];
    input.remove();
    if (!file) return;
    const busy = toast("Importing…", { ms: 120000 });
    try {
      const res = await fetch(`/api/artifacts/import?title=${encodeURIComponent(file.name.replace(/\.zip$/i, ""))}`, { method: "POST", headers: { "content-type": "application/zip" }, body: file });
      const r = await res.json().catch(() => null);
      if (!res.ok || !r) throw new Error(r?.error || (res.status === 413 ? "the file is too big" : res.statusText));
      if (!r.skipped.length) { location.href = r.url; return; }
      busy.remove();
      const d = document.createElement("dialog");
      d.className = "oa-dialog";
      d.setAttribute("aria-label", "Imported");
      d.innerHTML = `<h2>Imported, but not all of it</h2><p>These parts were left out:</p><ul class="left-list">${r.skipped.slice(0, 40).map((s) => `<li>${esc(s)}</li>`).join("")}${r.skipped.length > 40 ? `<li>and ${r.skipped.length - 40} more</li>` : ""}</ul>
        <div class="actions"><button type="button" class="btn primary">Open the design</button></div>`;
      document.body.append(d);
      const go = () => { location.href = r.url; };
      d.querySelector("button").addEventListener("click", go);
      d.addEventListener("close", go);
      d.showModal();
    } catch (e) { busy.remove(); toast(`Not imported: ${e.message}`, { error: true, ms: 6000 }); }
  });
  input.addEventListener("cancel", () => input.remove());
  document.body.append(input);      // Safari opens the picker only for an input on the page
  input.click();
}
export const importItem = () => ({ label: "Import a design…", iconHtml: `<span class="type-ink" data-type="design">${icon("design", 16)}</span>`, onSelect: importDesign });
