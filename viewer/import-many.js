// OpenRender: many files at once, and folders, brought in from home (dropped, or picked with Import files or a folder).
// Each file goes in its own request to /api/artifacts/import, as one file does (so the hosted site's limit per file
// stays), a folder becomes a folder (and one inside it a folder inside that), a line at the bottom says how far it is,
// and one dialog at the end says by name what came in and what didn't, with why. One Undo takes the lot back: what was
// made goes to the Trash and the folders made for it go.
//
// It stands on its own (no ui.js, its own few styles): the hosted site's home, a page of its own, loads it from /viewer/.

import { idOf, forget } from "./asked-once.js";
import { whyNot, isPictureFile, MOST_HOSTED, tooBig } from "./import-kinds.js";

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
// Its looks, in the app's colours where the page has them, else plain ones (the hosted home has its own).
const CSS = `
.oa-im-line { position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%); z-index: 95; display: flex; align-items: center; gap: 12px; max-width: calc(100vw - 32px);
  padding: 8px 14px; border-radius: 9px; background: var(--tip-bg, #1b2236); color: var(--tip-ink, #fff); font: 13px/1.4 system-ui, -apple-system, sans-serif; box-shadow: 0 6px 24px rgba(0,0,0,.18); }
.oa-im-line progress { width: 120px; height: 6px; accent-color: currentColor; flex: none; }
.oa-im-line .oa-im-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.oa-im-line button { margin-left: 4px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-weight: 600; text-decoration: underline; cursor: pointer; }
dialog.oa-im { width: min(560px, calc(100vw - 32px)); max-height: calc(100vh - 48px); padding: 20px 22px; border: 0; border-radius: 14px; background: var(--surface, #fff); color: var(--ink, #121a33);
  font: 14px/1.5 system-ui, -apple-system, sans-serif; box-shadow: 0 18px 60px rgba(0,0,0,.25); }
dialog.oa-im::backdrop { background: rgba(10, 14, 30, .35); }
dialog.oa-im h2 { margin: 0 0 6px; font-size: 17px; }
dialog.oa-im p { margin: 0 0 10px; color: var(--muted, #5b6886); }
dialog.oa-im ul { margin: 0 0 14px; padding-left: 18px; max-height: 34vh; overflow: auto; overflow-wrap: anywhere; }
dialog.oa-im li { margin: 4px 0; }
dialog.oa-im a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
dialog.oa-im .ir-kind { margin-left: 4px; font-size: 12px; color: var(--muted, #5b6886); }
dialog.oa-im .ir-without, dialog.oa-im .ir-note { font-size: 12.5px; color: var(--muted, #5b6886); }
dialog.oa-im .actions { display: flex; justify-content: flex-end; gap: 8px; margin-top: 6px; }
dialog.oa-im .actions button { padding: 7px 14px; border-radius: 9px; border: 1px solid var(--line-strong, #c9d0e0); background: var(--surface, #fff); color: inherit; font: inherit; cursor: pointer; }
dialog.oa-im .actions button.primary { background: var(--accent, #3b5bdb); border-color: var(--accent, #3b5bdb); color: var(--accent-ink, #fff); }
`;
function styled() {
  if (document.querySelector("style[data-oa-im]")) return;
  const st = document.createElement("style");
  st.dataset.oaIm = "";
  st.textContent = CSS;
  document.head.append(st);
}
// What a file come back onto his render brought: "2 tracked changes as suggestions, 1 new comment".
const many_ = (n, one) => `${n} ${one}${n === 1 ? "" : "s"}`;
export function backSaid(r, none = "nothing in it changed") {
  // a deck's: what else is in the file (a slide added or copied there, one taken out) is said too, not "no words changed"
  const notes = r.type === "slides" ? (r.notes || []).slice(0, 2).map((n) => String(n).replace(/\.$/, "")) : [];
  const what = r.type === "slides"
    ? [r.edits ? `changed words on ${many_(r.slides, "slide")}` : notes.length || !none ? "" : "no words changed in it", r.comments ? many_(r.comments, "new comment") : "", ...notes]
    : r.type === "sheet"
    ? [r.back ? "what they changed waits beside it" : "", r.comments ? many_(r.comments, "new comment") : ""]
    : [r.already ? "it came back before, and what it has waits there already" : r.suggestions ? `${many_(r.suggestions, "tracked change")} as suggestions` : r.decided ? "its changes were accepted or rejected there before" : "", r.comments ? many_(r.comments, "new comment") : ""];
  return what.filter(Boolean).join(", ") || none;
}
// A render of its own for it all the same: a sheet's and a doc's take back what they put on that one; a deck's changed
// words stay there as well, to take or leave.
export const asNewLabel = (r) => (r.type === "sheet" || r.type === "doc" ? "Open as a new one instead" : "Open as a new one too");
// A sheet's or a doc's own file made a new one instead: what it had just put on that one (the changes waiting, the
// suggestions, its comments) goes again. (What was there from an earlier time stays.)
export async function notOnto(r) {
  if (r?.type !== "sheet" && r?.type !== "doc") return;
  const at = `/api/artifacts/${enc(r.id)}`, send = (u, method, body = {}) => fetch(u, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {});
  const away = [...(r.type === "sheet" && r.back && !r.again ? [`${at}/sheet/back/${enc(r.back)}`] : []), ...(r.threads || []).map((t) => `${at}/comments/${enc(t)}`)];
  await Promise.all([...away.map((u) => send(u, "DELETE")), ...(r.type === "doc" && r.sgIds?.length ? [send(`${at}/doc/suggestions/unbring`, "POST", { ids: r.sgIds })] : [])]);
}
// A line at the bottom (how far it is, or what was done with an Undo): {text(t), remove()}.
function line(text, { ms = 0, action = null, also = null, error = false } = {}) {
  styled();
  for (const old of document.querySelectorAll(".oa-im-line")) old.remove();
  const el = document.createElement("div");
  el.className = "oa-im-line";
  el.setAttribute("role", "status");
  if (error) el.style.background = "var(--danger, #c92a2a)";
  el.innerHTML = `<span class="oa-im-text"></span>`;
  el.firstChild.textContent = text;
  for (const a of [action, also]) {
    if (!a) continue;
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = a.label;
    b.addEventListener("click", () => { el.remove(); a.onClick(); });
    el.append(b);
  }
  document.body.append(el);
  if (ms) setTimeout(() => el.remove(), ms);
  return el;
}
function dialog(html, label) {
  styled();
  const d = document.createElement("dialog");
  d.className = "oa-im";
  d.setAttribute("aria-label", label);
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener("close", () => d.remove());
  d.showModal();
  return d;
}
// A sheet whose dates could go either way: "dmy", "mdy" or null, asked with its first column's own date.
function askDateOrder(dates, name) {
  const { column, example } = dates[0], [a, b] = example.split(/\D/).map(Number);
  const month = (m) => new Date(2000, m - 1, 1).toLocaleString("en-GB", { month: "long" });
  const more = dates.length > 1 ? ` The same goes for ${dates.length - 1} more column${dates.length > 2 ? "s" : ""}.` : "";
  return new Promise((done) => {
    const d = dialog(`<h2>${esc(name)}: is ${esc(example)} ${a} ${esc(month(b))} or ${b} ${esc(month(a))}?</h2><p>No date in ${esc(column)} says whether the day or the month comes first.${esc(more)}</p>
      <div class="actions"><button type="button" data-o="">Skip this file</button><button type="button" data-o="mdy">${b} ${esc(month(a))}</button><button type="button" class="primary" data-o="dmy" autofocus>${a} ${esc(month(b))}</button></div>`, "Which date");
    let said = null;
    d.addEventListener("click", (e) => { const o = e.target.closest("button")?.dataset.o; if (o != null) { said = o || null; d.close(); } });
    d.addEventListener("close", () => done(said));
  });
}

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
const KIND = { design: "design", slides: "deck", doc: "doc", sheet: "sheet", "design-system": "design system", html: "web page", react: "React component", mermaid: "diagram" };

let running = false;
// {files: [{file, dir} | {name, dir, why}]} into the open folder (folder: its id, or null). Resolves when it's done.
// asNew: a render of its own even for one of his renders come back (Open as a new one instead); instead: what the import
// onto that render answered.
export async function importMany({ files }, { folder = null, done = () => {}, asNew = false, instead = null } = {}) {
  if (running) { line("Still bringing in the last ones. Drop these again when that's done", { ms: 5000 }); return; }
  if (!files.length) { line("There's nothing in it to bring in", { ms: 5000 }); return; }
  running = true;
  const info = await fetch("/api/info").then((r) => r.json(), () => ({}));
  const hosted = !!info?.hosted;
  const made = [], left = [], folderIds = new Map(), madeFolders = [];
  let foldersOff = !!hosted, unkept = new Set(), whyOff = hosted ? "Folders aren't on the hosted site yet" : "";
  // The folders there are: one of the same name in the same place is used as it is (and stays on Undo).
  const there = hosted ? [] : await fetch("/api/folders").then((r) => (r.ok ? r.json() : []), () => []);
  let reused = 0;
  const bar = progress(files.length);
  // The folder for a path of names, made the first time a file in it comes in.
  async function folderFor(dir) {
    if (!dir.length || foldersOff) { if (dir.length) unkept.add(dir[0]); return folder; }
    const key = dir.slice(0, MAX_DEPTH).join("/");
    if (folderIds.has(key)) return folderIds.get(key);
    const parent = await folderFor(dir.slice(0, Math.min(dir.length, MAX_DEPTH) - 1));
    if (foldersOff) return folder;
    const name = dir[Math.min(dir.length, MAX_DEPTH) - 1].slice(0, 80);
    const same = (Array.isArray(there) ? there : []).find((f) => f.name === name && (f.parent || null) === (parent || null));
    if (same) { folderIds.set(key, same.id); reused++; return same.id; }
    const res = await fetch("/api/folders", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name, ...(parent ? { parent } : {}) }) }).catch(() => null);
    const f = res?.ok ? await res.json().catch(() => null) : null;
    if (!f?.id) {
      const why = res ? (await res.json().catch(() => null))?.error : null;
      foldersOff = true; unkept.add(dir[0]);
      whyOff = `The folder “${name}” couldn't be made${why ? ` (${lower(why)})` : ""}`;
      return folder;
    }
    folderIds.set(key, f.id);
    madeFolders.push(f.id);
    return f.id;
  }
  // Pictures in the same folder are one design, a board each: the first makes it, the rest go on it.
  const picsIn = new Map(), designFor = new Map();
  for (const it of files) if (it.file && isPictureFile(it.file)) { const k = it.dir.join("/"); picsIn.set(k, (picsIn.get(k) || 0) + 1); }
  try {
    for (let i = 0; i < files.length; i++) {
      const it = files[i], name = it.file?.name || it.name, where = [...it.dir, name].join("/");
      bar.at(i, name);
      if (it.why) { left.push({ name: where, why: it.why }); continue; }
      const why = whyNot(it.file, { hosted });
      if (why) { left.push({ name: where, why }); continue; }
      const into = await folderFor(it.dir);
      const k = it.dir.join("/"), pic = isPictureFile(it.file);
      if (pic && designFor.has(k)) {
        const got = await addPicture(designFor.get(k), it.file);
        if (got.error) left.push({ name: where, why: got.error, again: got.again ? it : null }); else made.push({ name: where, r: got.r, also: true });
        continue;
      }
      const got = await sendOne(it.file, into, pic && picsIn.get(k) > 1 ? (it.dir[it.dir.length - 1] || "Pictures") : null, asNew, hosted);
      if (pic && got.r) designFor.set(k, got.r);
      if (got.error) left.push({ name: where, why: got.error, again: got.again ? it : null });
      else made.push({ name: where, r: got.r });
    }
  } finally { bar.remove(); running = false; }
  if (instead && made.length) await notOnto(instead);
  // One file on its own that came in whole opens, as it does from the New menu.
  const one = files.length === 1 && !files[0].dir.length && made.length === 1 ? made[0].r : null;
  // one of his renders come back from someone (its Word, Excel or PowerPoint file): it went onto that render; Open goes
  // there, or it can be a render of its own instead (viewer/design-files.js importFile says it the same)
  if ((one?.back || one?.backTo) && one.url) {
    done();
    line(`${files[0].file.name} came back onto “${one.title}”: ${backSaid(one)}`, { ms: 15000, action: { label: "Open", onClick: () => { location.href = one.url; } }, also: { label: asNewLabel(one), onClick: () => importMany({ files: [files[0]] }, { folder, done, asNew: true, instead: one }) } });
    return;
  }
  if (one && !one.skipped?.length && one.url) {
    if (one.notes?.length && one.type !== "slides") try { sessionStorage.setItem("oa-copied", JSON.stringify({ id: one.id, says: one.notes.join(" "), ms: 9000 })); } catch {}
    location.href = one.url;
    return;
  }
  done();
  // What didn't come in because nobody answered (the server gone a moment): one button brings those in again.
  const again = left.map((l) => l.again).filter(Boolean);
  report({ made, left, unkept: [...unkept], whyOff, madeFolders, folders: folderIds.size - reused, reused }, done, again.length ? () => importMany({ files: again }, { folder, done }) : null);
}

// One file to the server, as importFile sends it, without leaving the page. -> {r} or {error}
async function sendOne(file, folder, title = null, asNew = false, hosted = false) {
  const key = `oa-import${asNew ? "-new" : ""}:${file.name}:${file.size}:${file.lastModified}`;
  const sheet = /\.(xlsx|csv|tsv)$/i.test(file.name);
  let body = file, zip = {};
  const send = (order) => fetch(`/api/artifacts/import?file=${enc(file.name)}&mid=${idOf(key)}${asNew ? "&new=1" : ""}${title ? `&title=${enc(title)}` : ""}${folder ? `&folder=${enc(folder)}` : ""}${sheet ? (order ? `&order=${order}` : "&ask=1") : ""}`, { method: "POST", headers: { "content-type": "application/zip", ...zip }, body });
  try {
    if (hosted && file.size > MOST_HOSTED) ({ body, headers: zip } = await (await import("./zip-long.js")).zipLong(file, { hosted: () => true }));
    let res = await send(null), r = await res.json().catch(() => null);
    if (res.ok && r?.ask) {
      const order = await askDateOrder(r.ask.dates, file.name);
      if (!order) { forget(key); return { error: "skipped when its dates were asked about" }; }
      res = await send(order); r = await res.json().catch(() => null);
    }
    if (res.ok ? r : res.status < 500) forget(key);
    if (!res.ok || !r) return { error: lower(r?.error || (res.status === 413 ? tooBig(file) : "something went wrong on the server")) };
    if (r.type === "sheet") try { sessionStorage.setItem(`oa-tidy:${r.id}`, "1"); } catch {}
    return { r };
  } catch { return { error: "OpenRender didn't answer. Bring it in again: it isn't made twice", again: true }; }
}
// The next picture of a folder, as one more board in the design the first one made. -> {r} or {error}
async function addPicture(design, file) {
  try {
    const res = await fetch(`/api/artifacts/${enc(design.id)}/canvas/picture?file=${enc(file.name)}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file });
    const r = await res.json().catch(() => null);
    if (!res.ok || !r) return { error: lower(r?.error || (res.status === 413 ? "the file is too big" : "something went wrong on the server")) };
    return { r: { ...design, id: design.id, url: `${design.url}#artboard-${enc(r.board)}`, skipped: [], notes: r.notes || [], made: [] } };
  } catch { return { error: "OpenRender didn't answer. Bring it in again", again: true }; }
}
const lower = (s) => String(s).replace(/\.$/, "").replace(/^[A-Z](?=[a-z ])/, (c) => c.toLowerCase());

// The line at the bottom while it runs: "Bringing in 3 of 12: Budget.xlsx", with a bar.
function progress(n) {
  const el = line("");
  el.insertAdjacentHTML("beforeend", `<progress max="${n}" value="0"></progress>`);
  return {
    at(i, name) { el.querySelector(".oa-im-text").textContent = `Bringing in ${i + 1} of ${n}: ${name}`; el.querySelector("progress").value = i; },
    remove() { el.remove(); },
  };
}

// At the end, in one place: what came in (each a link, with what it came in without) and what didn't, with why.
// What one Undo takes to the Trash: what the drop made. A file that came back onto a render he had already (a deck's
// PowerPoint, a doc's Word file, a sheet's Excel file) made nothing, so Undo never takes that render.
export const undoIds = (made) => [...new Set(made.flatMap((m) => m.also || m.r.back || m.r.backTo ? [] : m.r.made?.length ? m.r.made : [m.r.id]))];

function report({ made, left, unkept, whyOff, madeFolders, folders, reused }, after, retry = null) {
  const total = made.length + left.length;
  const title = !made.length ? `Nothing could be brought in` : left.length ? `Brought in ${made.length} of ${plural(total, "file")}` : `Brought in ${plural(made.length, "file")}`;
  const ids = undoIds(made);
  const without = (r) => {
    const s = [...(r.skipped || []), ...(r.notes || [])].map((x) => /[.!?]$/.test(x) ? x : `${x}.`);
    return s.length ? `<div class="ir-without">${esc(s.slice(0, 3).join(" "))}${s.length > 3 ? ` And ${s.length - 3} more.` : ""}</div>` : "";
  };
  const d = dialog(`<h2>${esc(title)}</h2>
    ${made.length ? `<p>${folders || reused ? `In ${[folders ? plural(folders, "new folder") : "", reused ? `${plural(reused, "folder")} you had already` : ""].filter(Boolean).join(" and ")}, as on your computer. ` : ""}Each opens from here or from home:</p>
    <ul class="ir-made">${made.map((m) => `<li><a href="${esc(m.r.url)}">${esc(m.name)}</a> <span class="ir-kind">${m.also ? `a board in “${esc(m.r.title)}”` : m.r.back ? `came back onto “${esc(m.r.title)}”` : esc(KIND[m.r.type] || KIND[m.r.kind] || m.r.type)}</span>${without(m.r)}</li>`).join("")}</ul>` : ""}
    ${left.length ? `<p>${made.length ? "These didn't come in:" : "None of these could come in:"}</p>
    <ul class="ir-left">${left.map((l) => `<li><b>${esc(l.name)}</b>: ${esc(l.why)}</li>`).join("")}</ul>` : ""}
    ${unkept.length ? `<p class="ir-note">${esc(whyOff)}, so what was in ${unkept.map((u) => `“${esc(u)}”`).join(", ")} came in without its folder.</p>` : ""}
    <div class="actions">${ids.length ? `<button type="button" class="ir-undo">Undo</button>` : ""}${retry ? `<button type="button" class="ir-again">${left.filter((l) => l.again).length === left.length ? "Try again" : `Try the ${plural(left.filter((l) => l.again).length, "file")} OpenRender didn't answer for again`}</button>` : ""}<button type="button" class="primary ir-close" autofocus>Done</button></div>`, title);
  d.classList.add("import-report");
  let undone = false;
  d.querySelector(".ir-close").addEventListener("click", () => d.close());
  d.querySelector(".ir-again")?.addEventListener("click", () => { d.close(); retry(); });
  d.querySelector(".ir-undo")?.addEventListener("click", () => { undone = true; d.close(); takeBack(ids, madeFolders, after); });
  // Closed without Undo: the same Undo stays a while on a line at the bottom.
  d.addEventListener("close", () => {
    if (ids.length && !undone) line(`Brought in ${plural(made.length, "file")}`, { ms: 12000, action: { label: "Undo", onClick: () => takeBack(ids, madeFolders, after) } });
    after();
  });
}

// Undo: what came in goes to the Trash (restore it from there), and the folders made for it go, the deepest first.
async function takeBack(ids, folders, done = () => {}) {
  let gone = 0;
  for (const id of ids) { const r = await fetch(`/api/artifacts/${enc(id)}`, { method: "DELETE" }).catch(() => null); if (r?.ok) gone++; }
  for (const f of [...folders].reverse()) await fetch(`/api/folders/${enc(f)}`, { method: "DELETE" }).catch(() => null);
  line(gone === ids.length ? `Took back the ${plural(gone, "render")} brought in: ${gone === 1 ? "it's" : "they're"} in the Trash` : `Took back ${gone} of ${ids.length}; the others were changed or gone already`, gone === ids.length ? { ms: 5000 } : { error: true, ms: 8000 });
  done();
}
