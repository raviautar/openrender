// OpenRender share and export: the Share dialog (who can open the link, Copy link, Export ›) and the exports
// (a board or a page as PNG, taken by the server's Chrome; a design's files are viewer/design-files.js).

import { icon, esc, toast } from "./ui.js";
import { K } from "./keys.js";
import { designFileItems, tellLeft } from "./design-files.js";
import { serverInfo } from "./server-info.js";
import { save } from "./save-file.js";

export { serverInfo, save };

export const fileName = (res, fallback) => {
  const cd = res.headers.get("content-disposition") || "";
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  try { return m ? decodeURIComponent(m[1]) : fallback; } catch { return fallback; }
};

// A whiteboard's page, or the things picked on it, as an .svg: made without a browser on the server.
export const boardSvg = async (ctx, what) => { await ctx.saved?.(); return download(ctx.id, { format: "svg", ...what }, "board.svg", (res, name) => { if (!tellLeft(res, "What isn't in the file", "Everything else is in the file. These parts are missing or different:")) toast(`Exported ${name}`); }); };

// A file from the server: {board} or {page} as a PNG, {pdf: true} the whole design as a PDF, {boards: [file]} a .zip of PNGs,
// {items: [id]} the things picked on a whiteboard.
export async function exportPng(id, what, fallback = "export.png") {
  const i = await serverInfo();
  if (!i.export) { toast("Export needs Chrome or Chromium where OpenRender runs", { error: true, ms: 5000 }); return; }
  const busy = toast(what.pdf || what.boards ? "Exporting… this takes a little while" : "Exporting…", { ms: 180000 });
  try {
    const res = await fetch(`/api/artifacts/${encodeURIComponent(id)}/export`, {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(what),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "OpenRender couldn't do that just now. Try again.");
    const name = fileName(res, fallback);
    save(await res.blob(), name);
    busy.remove();
    toast(`Exported ${name}`);
  } catch (e) { busy.remove(); toast(`Couldn't export it: ${e.message}`, { error: true }); }
}

// A deck's export from the server (lib/slides-export.mjs): pdf, png (one slide), zip (every slide as PNG), pptx.
export async function exportDeck(id, query, fallback = "slides") { return exportOne(id, query, fallback); }
async function exportOne(id, query, fallback = "slides") {
  const i = await serverInfo();
  if (!i.export && query.format !== "html") { toast("Export needs Chrome or Chromium where OpenRender runs", { error: true, ms: 5000 }); return; }
  // (That its own fonts need a computer that has them, the menu says before it starts.)
  await download(id, query, fallback, (res, name) => { if (!tellLeft(res, "What isn't in the file", "Everything else is in the file. These parts are missing or different:", (l) => l.boards?.length)) toast(`Exported ${name}`); });
}
async function download(id, query, fallback, done) {
  const busy = toast("Exporting…", { ms: 180000 });
  try {
    const res = await fetch(`/api/artifacts/${encodeURIComponent(id)}/export?${new URLSearchParams(query)}`);
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error || "OpenRender couldn't do that just now. Try again.");
    const name = fileName(res, fallback);
    save(await res.blob(), name);
    busy.remove();
    done(res, name);
  } catch (e) { busy.remove(); toast(`Couldn't export it: ${e.message}`, { error: true }); }
}

// A deck's export items: PDF, PNG (this slide, or every slide in a .zip), PowerPoint in three kinds, and one web page.
function deckItems(ctx, i) {
  // figures older than their sheet are said first, with one press to take them (viewer/chart-line.js beforeOut)
  const exportDeck = async (...a) => { if (ctx.beforeOut && a[1]?.format !== "html" && !(await ctx.beforeOut())) return; return exportOne(...a); };
  const web = { label: "Web page (.html)", icon: "globe", desc: "One file that plays in any browser, offline too, without your notes", onSelect: () => exportDeck(ctx.id, { format: "html" }, "slides.html") };
  if (!i.export) return [web, { label: "PDF, PowerPoint and PNG need Chrome or Chromium where OpenRender runs", icon: "download", disabled: true }];
  const s = ctx.slide();
  return [
    { label: "PDF", icon: "download", onSelect: () => exportDeck(ctx.id, { format: "pdf" }, "slides.pdf") },
    { label: "PowerPoint", icon: "slides", items: [
      { label: "Current fonts", desc: "Editable; uses the deck's fonts", onSelect: () => exportDeck(ctx.id, { format: "pptx", fonts: "current" }, "slides.pptx") },
      { label: "Basic fonts", desc: "Editable; fonts every computer has", onSelect: () => exportDeck(ctx.id, { format: "pptx", fonts: "basic" }, "slides.pptx") },
      { label: "Slides as pictures", desc: "Each slide as one picture; text can't be edited", onSelect: () => exportDeck(ctx.id, { format: "pptx", fonts: "pictures" }, "slides.pptx") },
    ] },
    { label: "PNG", icon: "image", items: [
      { label: "This slide", disabled: !s, onSelect: () => exportDeck(ctx.id, { format: "png", slide: s.id }, "slide.png") },
      { label: "All slides (.zip)", onSelect: () => exportDeck(ctx.id, { format: "zip" }, "slides.zip") },
    ] },
    web,
  ];
}

// The export items of the title menu and the Share dialog. ctx: {type, board(): the selected board or null,
// boards(): every selected board, page(): the page on show, png(what, name)}
export async function exportItems(ctx) {
  const i = await serverInfo();
  if (ctx.type === "doc") return ctx.docItems(i);
  if (ctx.type === "slides") return deckItems(ctx, i);
  const items = [];
  const board = ctx.board?.();
  if (!i.export) items.push({ label: "PNG needs Chrome or Chromium where OpenRender runs", icon: "image", disabled: true });
  if (ctx.type === "design") {
    if (i.export) {
      const boards = ctx.boards?.() || [];
      if (boards.length > 60) items.push({ label: `${boards.length} selected artboards as PNGs (.zip)`, icon: "image", disabled: true, tip: "At most 60 artboards at once" });
      else if (boards.length > 1) items.push({ label: `${boards.length} selected artboards as PNGs (.zip)`, icon: "image", onSelect: () => ctx.png({ boards }, "boards.zip") });
      else items.push({ label: ctx.playing?.() ? "This screen as PNG" : ctx.lone?.() ? "This artboard as PNG" : "Selected artboard as PNG", icon: "image", disabled: !board, tip: board ? undefined : "Select an artboard first", onSelect: () => ctx.png({ board }, `${board}.png`) });
      items.push({ label: "This page as PNG", icon: "image", onSelect: () => ctx.png({ page: ctx.page() }, "page.png") });
      items.push({ label: "Whole design as PDF", icon: "download", desc: "Every page, one PDF page each", onSelect: () => ctx.png({ pdf: true }, "design.pdf") });
    }
    items.push(...designFileItems(ctx, i, download));
  } else {
    // (An edit just made is saved first, or the file wouldn't have it.)
    const ids = ctx.picked?.() || [], png = async (what, name) => { await ctx.saved?.(); return ctx.png(what, name); }, svg = "Shapes and words you can change in Figma or a drawing program";
    if (ids.length) {
      const it = ids.length === 1 ? "Selected item" : `${ids.length} selected items`;
      if (i.export) items.push({ label: `${it} as PNG`, icon: "image", onSelect: () => png({ items: ids }, "board.png") });
      items.push({ label: `${it} as SVG`, icon: "shape", onSelect: () => boardSvg(ctx, { items: ids.join() }) });
    }
    if (i.export) items.push({ label: "This page as PNG", icon: "image", onSelect: () => png({ page: ctx.page() }, "page.png") });
    items.push({ label: "This page as SVG", icon: "shape", desc: svg, onSelect: () => boardSvg(ctx, { page: ctx.page() }) });
    if (i.export) items.push({ label: "Whole board as PDF", icon: "download", desc: "Every page, one PDF page each", onSelect: () => png({ pdf: true }, "board.pdf") });
  }
  return items;
}

// The Share dialog, true to where it runs: a local app (anyone who can reach this server can open the link) or the
// hosted site (private to the signed-in person).
export async function openShare({ title, link, exportCtx }) {
  const i = await serverInfo();
  // A phone sends the link with its own share sheet (Messages, Mail, AirDrop, Copy); elsewhere the button copies.
  const native = !i.local && typeof navigator.share === "function" && matchMedia("(hover: none) and (pointer: coarse)").matches;
  const d = document.createElement("dialog");
  d.className = "oa-dialog share-dialog";
  d.setAttribute("aria-labelledby", "share-title");
  const where = i.hosted
    ? `<span class="sh-ic">${icon("lock", 16)}</span><span><strong>Private to you.</strong> To show someone, send them an export. Sharing with teammates isn't here yet.</span>`
    : i.local
    ? `<span class="sh-ic">${icon("computer", 16)}</span><span><strong>Only this computer.</strong> The link opens in a browser here. To open it on your phone or send it to someone, start OpenRender with a public address (OPENRENDER_PUBLIC_URL).</span>`
    : `<span class="sh-ic">${icon("globe", 16)}</span><span><strong>Through ${esc(i.publicUrl)}.</strong> Whoever can reach that address can open the link.</span>`;
  // On the hosted site the link is of use only to the person: what shows it to someone else comes first, its choices open.
  const linkRow = `<div class="sh-link"><input type="text" readonly value="${esc(link)}" aria-label="Link"><button type="button" class="btn ${i.hosted ? "" : "primary "}sh-copy">${icon(native ? "share" : "link", 15)}${native ? "Send link" : "Copy link"}</button></div>`;
  const exportRow = `<button type="button" class="sh-export" aria-haspopup="menu">${icon("download", 16)}<span>Export</span>${icon("right", 15)}</button>`;
  d.innerHTML = `<div class="sh-head"><h2 id="share-title">${esc(title)}</h2><button type="button" class="icon-btn sh-close" aria-label="Close">${icon("x", 16)}</button></div>
    ${i.hosted || i.local ? "" : `<p class="sh-lead">Anyone who can reach this OpenRender can open this link.</p>`}
    <div class="sh-where">${where}</div>
${i.hosted ? `${exportRow}
    <p class="sh-own">The link opens it for you alone, where you are signed in.</p>${linkRow}` : `${linkRow}
    ${exportRow}`}`;
  document.body.append(d);
  d.querySelector(".sh-close").addEventListener("click", () => d.close());
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.querySelector(".sh-copy").addEventListener("click", async () => {
    if (native) {
      try { await navigator.share({ title, url: link }); d.close(); return; }
      catch (e) { if (e?.name === "AbortError") return; }   // closed the sheet: nothing to do
    }
    try { await navigator.clipboard.writeText(link); toast("Link copied"); }
    catch {
      const input = d.querySelector(".sh-link input");
      input.select();
      toast(matchMedia("(hover: none)").matches ? "The link is selected: tap Copy" : `Press ${K("⌘C")} to copy the link`);
    }
  });
  // Export › opens its choices in the dialog (a menu would sit under the dialog's backdrop).
  const ex = d.querySelector(".sh-export");
  ex.addEventListener("click", async () => {
    const open = ex.getAttribute("aria-expanded") === "true";
    d.querySelector(".sh-export-list")?.remove();
    ex.setAttribute("aria-expanded", String(!open));
    if (open) return;
    const list = document.createElement("div");
    list.className = "sh-export-list";
    list.setAttribute("role", "menu");
    // Choices with their own choices (PowerPoint ›) are listed under their name.
    const add = (it, sub = null) => {
      const b = document.createElement("button");
      b.type = "button";
      b.setAttribute("role", "menuitem");
      b.innerHTML = `${icon(sub ? sub.icon || "download" : it.icon || "download", 15)}<span class="sh-x">${esc(sub ? `${sub.label}: ${it.label}` : it.label)}${it.desc ? `<span class="sh-desc">${esc(it.desc)}</span>` : ""}</span>`;
      if (it.disabled) { b.disabled = true; if (it.tip) b.title = it.tip; }
      b.addEventListener("click", () => { d.close(); it.onSelect?.(); });
      list.append(b);
    };
    for (const it of await exportItems(exportCtx)) {
      if (it === "-") { if (list.lastChild) list.append(document.createElement("hr")); continue; }
      if (it.items) for (const x of it.items) add(x, it);
      else add(it);
    }
    ex.after(list);
  });
  d.showModal();
  if (i.hosted) { ex.click(); ex.focus(); } else d.querySelector(".sh-copy").focus();
}
