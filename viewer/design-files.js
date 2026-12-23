// OpenRender: a design as a file and back, in the app: one .html that works on its own, its source as a .zip, PowerPoint
// (lib/design-files.mjs makes them), and importing a file from the New menus, Cmd+K and by dropping it (lib/deck-in.mjs reads
// PowerPoint, lib/sheet-in.mjs an Excel or CSV file).

import { icon, esc, toast, confirmDialog } from "./ui.js";
import { idOf, forget } from "./asked-once.js";
import { dropped, picked, importMany } from "./import-many.js";

// What the server says could not come along (a header: a file has no other place for it).
export function leftOut(res) {
  try { const l = JSON.parse(decodeURIComponent(res.headers.get("x-openrender-left-out") || "%5B%5D")); return Array.isArray(l) ? l : []; } catch { return []; }
}
export const sentence = (l) => `${l.what}: ${l.why}${l.boards?.length ? ` (${l.boards.join(", ")}${l.more ? ` and ${l.more} more` : ""})` : ""}.`;

export function listDialog(title, lead, lines) {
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

// Says what there is to know about a file that was just saved; false when there is nothing.
export function tellLeft(res, title, lead, which = () => true) {
  const left = leftOut(res).filter(which);
  if (left.length) toast("Exported, with something to know", { ms: 8000, action: { label: "See what", onClick: () => listDialog(title, lead, left.map(sentence)) } });
  return left.length > 0;
}

// The Export items for a design's files. ctx: share.js exportItems'; i: /api/info; get(query, fallback, done): share.js download.
export function designFileItems(ctx, i, get) {
  const board = ctx.board?.(), page = ctx.page?.();
  const pick = "Select an artboard first";
  const run = (query, fallback) => get(ctx.id, query, fallback, (res) => {
    if (!tellLeft(res, "What isn't in the file", "Everything else is in the file. These parts are missing or different:")) toast(query.format === "html" ? "Exported. It opens offline too" : "Exported");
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
  items.push({ label: "Source (.zip)", icon: "download", desc: "Import it to get the same design back", onSelect: () => run({ format: "source" }, "design.zip") });
  return items;
}

// ---------- in: a .zip with a design's source, a PowerPoint file as a deck, a Markdown file as a doc, Excel or CSV as a sheet

const KINDS = { doc: ".md,.markdown,.mdown,.mkd,text/markdown", deck: ".pptx,.ppsx,.potx,.pptm,.ppsm,.potm,application/vnd.openxmlformats-officedocument.presentationml.presentation", design: ".zip,application/zip,application/x-zip-compressed", sheet: ".xlsx,.csv,.tsv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" };
const IN = /\.(zip|pptx|ppsx|potx|pptm|ppsm|potm|md|markdown|mdown|mkdn?|mdwn|xlsx|csv|tsv)$/i;
export const isSheetFile = (file) => /\.(xlsx|csv|tsv)$/i.test(file?.name || "");
export const canImport = (file) => IN.test(file?.name || "");
// Why a file can't come in, in words, or null when it can (hosted: the hosted site's limit per file counts too).
export function whyNot(file, { hosted = false } = {}) {
  const n = file?.name || "", ext = /\.([^.]+)$/.exec(n)?.[1].toLowerCase() || "";
  if (canImport(file)) return hosted && file.size > MOST_HOSTED ? tooBig(file) : file.size === 0 ? "the file is empty" : null;
  if (/^(ppt|key|odp|pps)$/.test(ext)) return "save it as a PowerPoint file (.pptx) first, then bring that in";
  if (/^(xls|xlsm|xlsb|ods|numbers)$/.test(ext)) return "save it as an Excel workbook (.xlsx) or a CSV first, then bring that in";
  if (/^(doc|docx|odt|rtf|pages)$/.test(ext)) return "a Word file can't be read yet: save it as Markdown or open it and copy its text into a doc";
  if (ext === "pdf") return "a PDF can't be read yet";
  if (/^(png|jpe?g|gif|webp|svg|heic|avif)$/.test(ext)) return "a picture goes into a doc or a design: open one and drop it there";
  if (ext === "txt") return "a text file can't come in yet: give it the name .md to bring it in as a doc";
  return ext ? `OpenRender doesn't bring in .${ext} files` : "OpenRender can't tell what kind of file it is (it has no extension)";
}

// What didn't come along, before its page opens (a deck says it on its own page: viewer/slides-imported.js).
function report(r) {
  const many = r.skipped.length, d = document.createElement("dialog");
  d.className = "oa-dialog";
  d.setAttribute("aria-label", "Imported");
  d.innerHTML = `<h2>Imported, but not all of it</h2><p>These parts were left out:</p><ul class="left-list">${r.skipped.slice(0, 40).map((s) => `<li>${esc(s)}</li>`).join("")}${many > 40 ? `<li>and ${many - 40} more</li>` : ""}</ul>${(r.notes || []).map((s) => `<p>${esc(s)}</p>`).join("")}
    <div class="actions"><button type="button" class="btn primary">Open the ${r.type === "doc" ? "doc" : r.type === "sheet" ? "sheet" : "design"}</button></div>`;
  document.body.append(d);
  const go = () => { location.href = r.url; };
  d.querySelector("button").addEventListener("click", go);
  d.addEventListener("close", go);
  d.showModal();
}

// The hosted site's server takes no more than this in one request, and says so in no words of its own.
const MOST_HOSTED = 4.4 * 1024 * 1024;
const tooBig = (file) => `the hosted site takes files of up to 4 MB, and this one is ${Math.ceil(file.size / (1 << 20))} MB. ${/\.(xlsx|csv|tsv)$/i.test(file.name) ? "Save a smaller one first (fewer rows or tabs)" : /\.(md|markdown)$/i.test(file.name) ? "Split it in two first" : "Make its pictures smaller first (in PowerPoint: File, Compress Pictures)"}, or import it in OpenRender on your own computer`;

let busy = false;
// A file to a render of its own, and its page. folder: the one it goes in.
export async function importFile(file, { folder } = {}) {
  if (!file || busy) return;
  if (!canImport(file)) { toast(`Not imported: ${whyNot(file)}`, { error: true, ms: 6000 }); return; }
  busy = true;
  // One whose answer never came keeps its id in this tab, so the same file imported again is there once.
  const key = `oa-import:${file.name}:${file.size}:${file.lastModified}`;
  let status = 0;
  let note = toast(`Importing ${file.name}…`, { ms: 300000 });
  try {
    if (file.size > MOST_HOSTED && (await fetch("/api/info").then((r) => r.json(), () => null))?.hosted) { status = 413; throw new Error(tooBig(file)); }
    const send = (order) => fetch(`/api/artifacts/import?file=${encodeURIComponent(file.name)}&mid=${idOf(key)}${folder ? `&folder=${encodeURIComponent(folder)}` : ""}${isSheetFile(file) ? (order ? `&order=${order}` : "&ask=1") : ""}`, { method: "POST", headers: { "content-type": "application/zip" }, body: file });
    let res = await send(null);
    status = res.status;
    let r = await res.json().catch(() => null);
    if (res.ok && r?.ask) {      // a sheet whose dates could go either way: asked, then sent again; nothing was made
      note.remove();
      const order = await askDateOrder(r.ask.dates);
      if (!order) { forget(key); busy = false; return; }
      note = toast(`Importing ${file.name}…`, { ms: 300000 });
      res = await send(order); status = res.status; r = await res.json().catch(() => null);
    }
    if (res.ok ? r : res.status < 500) forget(key);
    if (!res.ok || !r) throw new Error(r?.error || (res.status === 413 ? "the file is too big" : "something went wrong"));
    note.remove();
    if (r.type === "sheet") try { sessionStorage.setItem(`oa-tidy:${r.id}`, "1"); } catch {}      // the sheet says what's off in the file
    // a deck says what differs from the file itself, in one line over its slides
    if (r.skipped.length && r.type !== "slides") report(r);
    else {
      // What's good to know (the other addresses it loads from) is a quiet line on its page.
      if (r.notes?.length && r.type !== "slides") try { sessionStorage.setItem("oa-copied", JSON.stringify({ id: r.id, says: r.notes.join(" "), ms: 9000 })); } catch {}
      location.href = r.url;
    }
  } catch (e) { note.remove(); toast(status ? `Not imported. ${e.message.charAt(0).toUpperCase()}${e.message.slice(1).replace(/\.$/, "")}.` : "OpenRender didn't answer. Import the file again to open it: it isn't made twice.", { error: true, ms: 10000 }); }
  busy = false;
}

// "dmy", "mdy" or null (Cancel), asked with the first column's own date: 03-04-2026 is 3 April or 4 March.
export async function askDateOrder(dates) {
  const { column, example } = dates[0], [a, b] = example.split(/\D/).map(Number);
  const month = (m) => new Date(2000, m - 1, 1).toLocaleString("en-GB", { month: "long" });
  const more = dates.length > 1 ? ` The same goes for ${dates.length - 1} more column${dates.length > 2 ? "s" : ""}.` : "";
  const a1 = await confirmDialog({ title: `Is ${example} ${a} ${month(b)} or ${b} ${month(a)}?`,
    body: `No date in ${column} says whether the day or the month comes first.${more}`, confirm: `${a} ${month(b)}`, other: `${b} ${month(a)}` });
  return a1 === true ? "dmy" : a1 === "other" ? "mdy" : null;
}

// kind: one of KINDS, or "folder" (a whole folder, its folders kept). More than one picked come in together.
function pickFile(kind, opt) {
  const input = document.createElement("input");
  input.type = "file";
  if (kind === "folder") input.webkitdirectory = true;
  else { input.accept = KINDS[kind]; input.multiple = true; }
  input.hidden = true;
  input.addEventListener("change", () => {
    input.remove();
    if (input.files.length === 1 && kind !== "folder") importFile(input.files[0], opt?.());
    else if (input.files.length) importMany(picked(input.files), opt?.());
  });
  input.addEventListener("cancel", () => input.remove());
  document.body.append(input);      // Safari opens the picker only for an input on the page
  input.click();
}
// The New menus' rows. opt(): importFile's options, asked when the file is picked.
export const importItems = (opt) => [
  { label: "Import Excel or CSV…", iconHtml: `<span class="type-ink" data-type="sheet">${icon("sheet", 16)}</span>`, onSelect: () => pickFile("sheet", opt) },
  { label: "Import a PowerPoint…", iconHtml: `<span class="type-ink" data-type="slides">${icon("slides", 16)}</span>`, onSelect: () => pickFile("deck", opt) },
  { label: "Import a Markdown file…", iconHtml: `<span class="type-ink" data-type="doc">${icon("doc", 16)}</span>`, onSelect: () => pickFile("doc", opt) },
  { label: "Import a design…", iconHtml: `<span class="type-ink" data-type="design">${icon("design", 16)}</span>`, onSelect: () => pickFile("design", opt) },
  { label: "Import a folder…", icon: "folder", onSelect: () => pickFile("folder", opt) },
];

// A file dropped anywhere on the page is imported, with a sign over the page while it hangs there.
export function dropToImport(opt) {
  const holds = (e) => [...(e.dataTransfer?.types || [])].includes("Files");
  const sign = document.createElement("div");
  sign.className = "import-drop";
  sign.hidden = true;
  sign.innerHTML = "<div>Drop files or a folder to bring them in: Excel or CSV, PowerPoint, Markdown, a design's .zip</div>";
  document.body.append(sign);
  let off = 0;
  document.addEventListener("dragover", (e) => {
    if (!holds(e)) return;
    e.preventDefault();      // else the browser opens the file in place of the page
    const blocked = document.querySelector("dialog[open]");
    e.dataTransfer.dropEffect = blocked ? "none" : "copy";
    sign.hidden = !!blocked;
    clearTimeout(off);
    off = setTimeout(() => { sign.hidden = true; }, 250);      // a drag that left the window says nothing more
  });
  document.addEventListener("drop", (e) => {
    if (!holds(e)) return;
    e.preventDefault();
    sign.hidden = true;
    if (document.querySelector("dialog[open]")) return;
    // One file on its own opens as it comes in; more, or a folder, come in together (viewer/import-many.js).
    const entries = [...(e.dataTransfer.items || [])].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.());
    const files = [...e.dataTransfer.files];
    if (files.length === 1 && !entries[0]?.isDirectory) { importFile(files[0], opt?.()); return; }
    const all = dropped(e.dataTransfer);
    all.then((list) => importMany(list, opt?.()));
  });
}
