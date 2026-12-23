// OpenRender: many files at once, and folders, brought in from home (dropped, or picked with Import files or a folder).
// Each file goes in its own request to /api/artifacts/import, as one file does (so the hosted site's limit per file
// stays), a folder becomes a folder (and one inside it a folder inside that), a line at the bottom says how far it is,
// and one dialog at the end says by name what came in and what didn't, with why. One Undo takes the lot back: what was
// made goes to the Trash and the folders made for it go.

import { esc, toast } from "./ui.js";
import { idOf, forget } from "./asked-once.js";
import { askDateOrder, whyNot } from "./design-files.js";

const enc = encodeURIComponent;
// What a folder holds that nobody means to bring in: said nowhere.
const NOISE = /^(\.|~\$)|^(thumbs\.db|desktop\.ini|icon\r?)$/i;
const MAX_DEPTH = 5;      // folders inside folders, as lib/folders.mjs keeps them

// The files of a drop, each with the folders it sits in ([] for one dropped on its own). Called in the drop handler
// itself: the browser empties dataTransfer once the handler is over, so its entries are taken before the first wait.
export function dropped(dt) {
  const entries = [...(dt?.items || [])].filter((i) => i.kind === "file").map((i) => i.webkitGetAsEntry?.()).filter(Boolean);
  const plain = [...(dt?.files || [])];
  return (async () => {
    if (!entries.length) return { files: plain.map((file) => ({ file, dir: [] })), folders: 0 };
    const files = [];
    let folders = 0;
    const read = (r) => new Promise((ok) => r.readEntries(ok, () => ok([])));
    async function walk(e, dir) {
      if (NOISE.test(e.name)) return;
      if (e.isFile) {
        const file = await new Promise((ok) => e.file(ok, () => ok(null)));
        files.push(file ? { file, dir } : { name: e.name, dir, why: "it couldn't be read from the disk" });
      } else if (e.isDirectory) {
        folders++;
        const r = e.createReader(), inside = [...dir, e.name];
        for (let got = await read(r); got.length; got = await read(r)) for (const c of got) await walk(c, inside);
      }
    }
    for (const e of entries) await walk(e, []);
    return { files, folders };
  })();
}

// Picked with an input (multiple, or a folder with webkitdirectory): the folders are in each file's relative path.
export const picked = (list) => ({ files: [...list].filter((f) => !NOISE.test(f.name)).map((file) => ({ file, dir: (file.webkitRelativePath || "").split("/").slice(0, -1) })), folders: new Set([...list].map((f) => (f.webkitRelativePath || "").split("/").slice(0, -1).join("/")).filter(Boolean)).size });

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const KIND = { design: "design", slides: "deck", doc: "doc", sheet: "sheet" };

let running = false;
// {files: [{file, dir} | {name, dir, why}]} into the open folder (folder: its id, or null). Resolves when it's done.
export async function importMany({ files }, { folder = null, done = () => {} } = {}) {
  if (running) { toast("Still bringing in the last ones. Drop these again when that's done"); return; }
  if (!files.length) { toast("There's nothing in it to bring in"); return; }
  running = true;
  const info = await fetch("/api/info").then((r) => r.json(), () => ({}));
  const hosted = !!info?.hosted;
  const made = [], left = [], folderIds = new Map(), madeFolders = [];
  let foldersOff = !!hosted, unkept = new Set();
  const bar = progress(files.length);
  // The folder for a path of names, made the first time a file in it comes in.
  async function folderFor(dir) {
    if (!dir.length || foldersOff) { if (dir.length) unkept.add(dir[0]); return folder; }
    const key = dir.slice(0, MAX_DEPTH).join("/");
    if (folderIds.has(key)) return folderIds.get(key);
    const parent = await folderFor(dir.slice(0, Math.min(dir.length, MAX_DEPTH) - 1));
    if (foldersOff) return folder;
    const res = await fetch("/api/folders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: dir[Math.min(dir.length, MAX_DEPTH) - 1].slice(0, 80), ...(parent ? { parent } : {}) }) }).catch(() => null);
    const f = res?.ok ? await res.json().catch(() => null) : null;
    if (!f?.id) { foldersOff = true; unkept.add(dir[0]); return folder; }
    folderIds.set(key, f.id);
    madeFolders.push(f.id);
    return f.id;
  }
  try {
    for (let i = 0; i < files.length; i++) {
      const it = files[i], name = it.file?.name || it.name, where = [...it.dir, name].join("/");
      bar.at(i, name);
      if (it.why) { left.push({ name: where, why: it.why }); continue; }
      const why = whyNot(it.file, { hosted });
      if (why) { left.push({ name: where, why }); continue; }
      const into = await folderFor(it.dir);
      const got = await sendOne(it.file, into);
      if (got.error) left.push({ name: where, why: got.error });
      else made.push({ name: where, r: got.r });
    }
  } finally { bar.remove(); running = false; }
  done();
  report({ made, left, unkept: [...unkept], madeFolders, folders: folderIds.size });
}

// One file to the server, as importFile sends it, without leaving the page. -> {r} or {error}
async function sendOne(file, folder) {
  const key = `oa-import:${file.name}:${file.size}:${file.lastModified}`;
  const sheet = /\.(xlsx|csv|tsv)$/i.test(file.name);
  const send = (order) => fetch(`/api/artifacts/import?file=${enc(file.name)}&mid=${idOf(key)}${folder ? `&folder=${enc(folder)}` : ""}${sheet ? (order ? `&order=${order}` : "&ask=1") : ""}`, { method: "POST", headers: { "content-type": "application/zip" }, body: file });
  try {
    let res = await send(null), r = await res.json().catch(() => null);
    if (res.ok && r?.ask) {
      const order = await askDateOrder(r.ask.dates);
      if (!order) { forget(key); return { error: "you left the question about its dates open" }; }
      res = await send(order); r = await res.json().catch(() => null);
    }
    if (res.ok ? r : res.status < 500) forget(key);
    if (!res.ok || !r) return { error: lower(r?.error || (res.status === 413 ? "the file is too big" : "something went wrong on the server")) };
    if (r.type === "sheet") try { sessionStorage.setItem(`oa-tidy:${r.id}`, "1"); } catch {}
    return { r };
  } catch { return { error: "OpenRender didn't answer. Bring it in again: it isn't made twice" }; }
}
const lower = (s) => String(s).replace(/\.$/, "").replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase());

// The line at the bottom while it runs: "Bringing in 3 of 12: Budget.xlsx", with a bar.
function progress(n) {
  const el = toast("", { ms: 3600000 });      // in the page's line of toasts, taken off when it's done
  el.classList.add("import-progress");
  el.innerHTML = `<span class="ip-text"></span><progress max="${n}" value="0"></progress>`;
  return {
    at(i, name) { el.querySelector(".ip-text").textContent = `Bringing in ${i + 1} of ${n}: ${name}`; el.querySelector("progress").value = i; },
    remove() { el.remove(); },
  };
}

// At the end, in one place: what came in (each a link, with what it came in without) and what didn't, with why.
function report({ made, left, unkept, madeFolders, folders }) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog import-report";
  const total = made.length + left.length;
  const title = !made.length ? `Nothing could be brought in` : left.length ? `Brought in ${made.length} of ${plural(total, "file")}` : `Brought in ${plural(made.length, "file")}`;
  d.setAttribute("aria-label", title);
  const ids = made.flatMap((m) => m.r.made?.length ? m.r.made : [m.r.id]);
  const without = (r) => {
    const s = [...(r.skipped || []), ...(r.notes || [])].map((x) => /[.!?]$/.test(x) ? x : `${x}.`);
    return s.length ? `<div class="ir-without">${esc(s.slice(0, 3).join(" "))}${s.length > 3 ? ` And ${s.length - 3} more.` : ""}</div>` : "";
  };
  d.innerHTML = `<h2>${esc(title)}</h2>
    ${made.length ? `<p>${folders ? `In ${plural(folders, "new folder")}, as on your computer. ` : ""}Each opens from here or from home:</p>
    <ul class="left-list ir-made">${made.map((m) => `<li><a href="${esc(m.r.url)}">${esc(m.name)}</a> <span class="ir-kind">${esc(KIND[m.r.type] || m.r.type)}</span>${without(m.r)}</li>`).join("")}</ul>` : ""}
    ${left.length ? `<p>${made.length ? "These didn't come in:" : "None of these could come in:"}</p>
    <ul class="left-list ir-left">${left.map((l) => `<li><b>${esc(l.name)}</b>: ${esc(l.why)}</li>`).join("")}</ul>` : ""}
    ${unkept.length ? `<p class="ir-note">Folders aren't on the hosted site yet, so what was in ${unkept.map((u) => `“${esc(u)}”`).join(", ")} came in without its folder.</p>` : ""}
    <div class="actions">${ids.length ? `<button type="button" class="btn ir-undo">Undo</button>` : ""}<button type="button" class="btn primary ir-close" autofocus>Done</button></div>`;
  document.body.append(d);
  let undone = false;
  d.querySelector(".ir-close").addEventListener("click", () => d.close());
  d.querySelector(".ir-undo")?.addEventListener("click", () => { undone = true; d.close(); takeBack(ids, madeFolders); });
  // Closed without Undo: the same Undo stays a while on a line at the bottom.
  d.addEventListener("close", () => {
    d.remove();
    if (ids.length && !undone) toast(`Brought in ${plural(made.length, "file")}`, { ms: 12000, action: { label: "Undo", onClick: () => takeBack(ids, madeFolders) } });
  });
  d.showModal();
}

// Undo: what came in goes to the Trash (restore it from there), and the folders made for it go, the deepest first.
async function takeBack(ids, folders) {
  let gone = 0;
  for (const id of ids) { const r = await fetch(`/api/artifacts/${enc(id)}`, { method: "DELETE" }).catch(() => null); if (r?.ok) gone++; }
  for (const f of [...folders].reverse()) await fetch(`/api/folders/${enc(f)}`, { method: "DELETE" }).catch(() => null);
  toast(gone === ids.length ? `Took back the ${plural(gone, "render")} brought in: ${gone === 1 ? "it's" : "they're"} in the Trash` : `Took back ${gone} of ${ids.length}; the others were changed or gone already`, gone === ids.length ? {} : { error: true, ms: 8000 });
}
