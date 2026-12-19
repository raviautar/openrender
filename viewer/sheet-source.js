// OpenRender sheet page: ranges that fill from a web address or a file. The server reads the address (POST .../sheet/pull:
// the dashboards' rules, no private addresses); what it says goes in as this page's own edit (source.add, source.fill),
// so it undoes like one. Nothing is read unless someone asks. Cells outside the range are never written over unasked.
//
// createSources(X, {redraw}) -> {place(), items(r, c): the cell menu's part, refresh(id), fill({url | file, at})}

import { parseRange, addr, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { fillOver, sourceGrew } from "./sheet-ops.js";
import { saidOf } from "./sheet-read.js";
import { icon, toast, openMenu, confirmDialog, promptDialog, relTime } from "./ui.js";

const FILES = ".csv,.tsv,.txt,.json,text/csv,application/json";
export const nameOf = (x) => { if (x.kind === "file") return x.name; try { return new URL(x.url).host; } catch { return x.url; } };
const whenOf = (x) => { const t = relTime(x.at); return !t ? "" : t === "now" ? "just now" : t; };

// Files picked before, so that a refresh can read the same one again (browsers that can hand one out).
const shelf = {
  open: () => new Promise((ok, no) => { const q = indexedDB.open("oa-sheet-files", 1); q.onupgradeneeded = () => q.result.createObjectStore("files"); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); }),
  async do(mode, fn) { try { const db = await shelf.open(); return await new Promise((ok) => { const q = fn(db.transaction("files", mode).objectStore("files")); q.onsuccess = () => { ok(q.result); db.close(); }; q.onerror = () => { ok(null); db.close(); }; }); } catch { return null; } },
  get: (k) => shelf.do("readonly", (s) => s.get(k)),
  put: (k, v) => shelf.do("readwrite", (s) => s.put(v, k)),
};

// The file a person picks: {file, handle?}, or null when they don't.
async function pick() {
  if (window.showOpenFilePicker) {
    try { const [handle] = await window.showOpenFilePicker({ types: [{ description: "CSV, TSV or JSON", accept: { "text/csv": [".csv", ".tsv", ".txt"], "application/json": [".json"] } }] }); return { file: await handle.getFile(), handle }; } catch (e) { if (e?.name === "AbortError") return null; }
  }
  return new Promise((ok) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = FILES;
    input.addEventListener("change", () => ok(input.files[0] ? { file: input.files[0] } : null));
    input.addEventListener("cancel", () => ok(null));
    input.click();
  });
}

export function createSources(X, { redraw }) {
  const { G, grid } = X, key = (id) => `${X.A.id}:${id}`, busy = new Set(), coarse = matchMedia("(pointer: coarse)");
  const list = (sid = G.sid) => G.model.sheets[sid]?.sources || [];
  const find = (sid, id) => list(sid).find((x) => x.id === id) || null;

  // ---------- filling

  // What an address or a file says now, or null (and why is said).
  async function pull(what) {
    const t = toast("Reading…", { ms: 60000 });
    try {
      let body = { url: what.url, format: what.format };
      if (what.file) {
        if (what.file.size > 10 << 20) throw new Error(`${what.file.name} is over 10 MB`);
        if (/\.xlsx?$/i.test(what.file.name)) throw new Error("an Excel file comes in whole, with Import");
        body = { text: await what.file.text(), file: what.file.name };
      }
      return await X.req("POST", `${X.base}/pull`, body);
    } catch (e) { toast(`Nothing changed: ${e.message}`, { error: true, ms: 6000 }); return null; } finally { t?.remove?.(); }
  }
  const some = (a) => `${a.slice(0, 5).join(", ")}${a.length > 5 ? ` and ${a.length - 5} more` : ""}`;
  // The op, once what it would write over was agreed to. was(): the source as it is by now (null for a new one, which
  // starts at `at`: a pinned cell, X.pin).
  async function put(sid, got, op, was, at) {
    const yes = new Set();
    let grewOk = false, guarded = false, over = false;
    for (;;) {
      const x = was?.(), S = G.model.sheets[sid];
      if (!S || (was && !x) || at?.gone) { toast(was && find(sid, op.source) ? "Nothing changed: it fills from somewhere else by now. Refresh it again." : "Nothing changed: the range is gone", { error: true }); return null; }
      const g = x ? parseRange(x.range) : { r1: at.r, c1: at.c, r2: at.r - 1, c2: at.c };
      const { to, hit } = fillOver(S, got.values, g);
      const grew = !!x && sourceGrew(x), fresh = hit.filter((a) => !yes.has(a));
      if (fresh.length || (grew && !grewOk)) {
        const body = [grew ? `Rows or columns were added inside ${x.range} since it was last filled. Filling it again writes over the whole range.` : "", hit.length ? `${hit.length === 1 ? `Cell ${hit[0]} is` : `Cells ${some(hit)} are`} in the way and would be replaced.` : ""].filter(Boolean).join(" ");
        if (!(await confirmDialog({ title: hit.length ? `Write over ${hit.length === 1 ? "a cell" : `${hit.length} cells`}?` : "Write over the range?", body, confirm: "Write over", danger: true }))) return null;
        for (const a of hit) yes.add(a);
        grewOk = over = true;
        continue;
      }
      if (!guarded) { guarded = true; if (!(await X.guard([x ? { r1: g.r1, c1: g.c1, r2: Math.min(MAX_ROWS - 1, Math.max(g.r2, to.r2)), c2: Math.min(MAX_COLS - 1, Math.max(g.c2, to.c2)) } : to], sid))) return null; continue; }
      const out = X.apply([{ ...op, ...(at ? { at: addr(at.r, at.c) } : {}), sheet: sid, values: got.values, ...(got.raw ? { raw: true } : {}), time: got.at, ...(over ? { over: true } : {}) }], { refused: "Nothing changed: " });
      if (!out) return null;
      if (sid === G.sid) redraw();
      const n = got.values.length - 1, message = [got.message, saidOf(out.results[0].said)].filter(Boolean).join(". ");
      toast(`${n.toLocaleString("en-US")} row${n === 1 ? "" : "s"} from ${op.url || x?.url ? nameOf({ kind: "url", url: op.url || x.url }) : op.name || x?.name}${got.truncated ? ", the first 50,000" : ""}${message ? `. ${message}` : ""}`, message ? { ms: 15000 } : {});
      return out.results[0];
    }
  }
  async function fill({ url, file, handle, at }) {
    if (G.readOnly) return null;
    X.pin(at);
    try {
      const got = await pull({ url, file });
      if (!got) return null;
      const id = X.rid("i"), r = await put(at.sid, got, { op: "source.add", id, kind: url ? "url" : "file", ...(url ? { url } : { name: file.name }) }, null, at);
      if (r && handle) shelf.put(key(id), handle);
      return r;
    } finally { X.unpin(at); }
  }
  async function refresh(id, { url = null, again = false } = {}) {
    const sid = G.sid, x = find(sid, id);
    if (!x || G.readOnly || busy.has(id)) return null;
    busy.add(id);
    place();
    try {
      let what = { url: url || x.url, format: url ? undefined : x.format }, handle = null;
      if (x.kind === "file" && !url) {
        const kept = again ? null : await shelf.get(key(id));
        let file = null;
        if (kept) try { if ((await kept.queryPermission?.({ mode: "read" })) === "granted" || (await kept.requestPermission?.({ mode: "read" })) === "granted") file = await kept.getFile(); } catch {}
        if (!file) { const p = await pick(); if (!p) return null; file = p.file; handle = p.handle; }
        what = { file };
      }
      const got = await pull(what);
      if (!got) return null;
      const r = await put(sid, got, { op: "source.fill", source: id, ...(what.file ? { name: what.file.name } : url ? { url } : {}) }, () => {
        const now = find(sid, id);
        // someone gave it another address while the old one was read: what came is not what it fills from
        return now && (now.kind !== x.kind || (now.url !== x.url && !url)) ? null : now;
      });
      if (r && handle) shelf.put(key(id), handle);
      return r;
    } finally { busy.delete(id); place(); }
  }

  // ---------- menus

  async function askUrl(at) {
    X.pin(at);
    const url = await promptDialog({ title: "Fill from a web address", label: `A CSV, or JSON that is a list. It fills from ${addr(at.r, at.c)}, and everyone who can open the sheet sees the address`, placeholder: "https://example.com/data.csv", confirm: "Fill" });
    if (url?.trim()) await fill({ url: url.trim(), at }); else X.unpin(at);
  }
  async function askFile(at) { X.pin(at); const p = await pick(); if (p) await fill({ ...p, at }); else X.unpin(at); }
  function menuOf(x) {
    const ro = G.readOnly, web = x.kind === "url";
    return [
      { head: `${x.range} from ${nameOf(x)}. Refreshed ${whenOf(x)}` },
      { label: "Refresh now", icon: "refresh", disabled: ro || busy.has(x.id), onSelect: () => refresh(x.id) },
      ...(web ? [
        { label: "Change the address", icon: "link", disabled: ro, onSelect: async () => { const u = await promptDialog({ title: "Change the address", label: "The range fills from it at once", value: x.url, confirm: "Fill" }); if (u?.trim()) refresh(x.id, { url: u.trim() }); } },
        { label: "Copy the address", icon: "copy", onSelect: () => navigator.clipboard?.writeText(x.url).then(() => toast("Copied"), () => toast("Couldn't copy", { error: true })) },
      ] : [{ label: "Pick another file", icon: "page", disabled: ro, onSelect: () => refresh(x.id, { again: true }) }]),
      "-",
      { label: "Stop filling it", desc: "The cells stay as they are", icon: "x", disabled: ro, onSelect: () => X.apply([{ op: "source.remove", source: x.id }]) },
    ];
  }
  function items(r, c) {
    const x = list().find((y) => { const g = parseRange(y.range); return g && r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2; });
    if (x) return [{ label: `From ${nameOf(x)}`, icon: "refresh", hint: whenOf(x), items: menuOf(x) }];
    const at = { r, c };
    return [{ label: "Fill from the web or a file", icon: "link", disabled: G.readOnly, items: [
      { label: "From a web address", icon: "link", onSelect: () => askUrl(at) },
      { label: "From a file", icon: "page", desc: "CSV, TSV or JSON", onSelect: () => askFile(at) },
    ] }];
  }

  // ---------- the button at the range's top right, past the table's own

  const host = document.createElement("div");
  host.className = "sx-tbtns";
  grid.over.append(host);
  function place() {
    const S = G.sheet(), all = S?.sources || [];
    if (host.childElementCount !== all.length) host.innerHTML = all.map(() => `<button type="button" class="sx-tbtn" aria-haspopup="menu">${icon("refresh", 14)}</button>`).join("");
    all.forEach((x, i) => {
      const b = host.children[i], g = parseRange(x.range);
      if (b.dataset.s !== x.id) b.dataset.s = x.id;
      const says = `${nameOf(x)}, refreshed ${whenOf(x)}`;
      if (b.dataset.tip !== says) { b.dataset.tip = says; b.setAttribute("aria-label", `Filled from ${says}`); }
      b.classList.toggle("busy", busy.has(x.id));
      const box = grid.boxOf({ r1: g.r1, c1: g.c2, r2: g.r1, c2: g.c2 }), r = g.r1, c = g.c2 + 1, cell = X.cell(r, c);
      const taken = (cell && ((cell.v != null && cell.v !== "") || cell.f)) || (G.sel.r === r && G.sel.c === c) || (G.editing && G.editing.r === r && G.editing.c === c);
      const beside = (S.tables || []).some((t) => { const h = parseRange(t.range); return h && h.r1 === g.r1 && h.c2 === g.c2; });
      b.hidden = box.y < 22 || box.x + box.w < 46 || !!taken;
      b.style.transform = `translate(${box.x + box.w + (!beside ? 6 : coarse.matches ? 52 : 34)}px, ${box.y + (box.h - 22) / 2}px)`;
    });
  }
  host.addEventListener("pointerdown", (e) => e.stopPropagation());
  host.addEventListener("click", (e) => {
    const b = e.target.closest("[data-s]"), x = b && find(G.sid, b.dataset.s);
    if (x) openMenu(b, menuOf(x));
  });

  return { place, items, refresh, fill };
}
