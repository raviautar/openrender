// OpenRender sheet page: ranges that fill from a web address or a file. The server reads the address (POST .../sheet/pull:
// the dashboards' rules, no private addresses); what it says goes in as this page's own edit (source.add, source.fill),
// so it undoes like one. Cells outside the range are never written over unasked.
// A source can be read again by itself, every so many minutes (its every, the dashboards' choices), while the sheet is
// open on a page that can edit it and shows: nothing runs on the server by itself. The server reads it for one of the
// pages that ask at once (sheet/pull with source: the others are told to skip), and says when it gives what the range
// has: then nothing is written. A reading with fewer rows, other columns, or that fails keeps what is there, and says so
// in one line in the source's menu (and once in a toast). More rows than it has, with a Total or a note right under it:
// rows are put in for them first, which the total, the table, charts and names count. One Undo takes a reading back.
//
// createSources(X, {redraw}) -> {place(), items(r, c): the cell menu's part, refresh(id), fill({url | file, at}), tick()}

import { parseRange, parseAddr, addr, MAX_ROWS, MAX_COLS } from "./sheet-formula.js";
import { fillOver, sourceGrew, changedSince, changedText } from "./sheet-ops.js";
import { fillPlan } from "./sheet-fill-plan.js";
import { INTERVALS as EVERY, everyText } from "./dash-refresh.js";
import { saidOf } from "./sheet-read.js";
import { decodeText } from "./dash-page.js";
import { lettersLost, LOST } from "./old-letters.js";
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
  // of: {sheet, source, every} for a source the sheet has, so that the server reads it once for all who ask. auto: no
  // toasts; a failure comes back as {error}.
  async function pull(what, of = null, auto = false) {
    const t = auto ? null : toast("Reading…", { ms: 60000 });
    let lost = "";
    try {
      let body = { url: what.url, format: what.format };
      if (what.file) {
        if (what.file.size > 10 << 20) throw new Error(`${what.file.name} is over 10 MB`);
        if (/\.xlsx?$/i.test(what.file.name)) throw new Error("an Excel file comes in whole, with Import");
        // (in whatever letters it was saved: Excel's plain CSV is seldom UTF-8)
        const bytes = await what.file.arrayBuffer(), text = decodeText(bytes);
        if (lettersLost(bytes, text)) lost = LOST;
        body = { text, file: what.file.name };
      }
      const got = await X.req("POST", `${X.base}/pull`, { ...body, ...(of || {}) });
      if (lost && got) got.message = [got.message, lost].filter(Boolean).join(". ");
      return got;
    } catch (e) {
      // (taken out meanwhile, here or by the time the server had it)
      const why = of && !find(of.sheet, of.source) ? "the range is gone" : e.message;
      if (auto) return { error: why }; toast(`Nothing changed: ${why}`, { error: true, ms: 6000 }); return null;
    } finally { t?.remove?.(); }
  }
  // ---------- read again by itself (every): when it was last looked at here and found the same, what the last one said
  const checked = new Map(), notes = new Map(), tried = new Map();
  // Files this browser can read again (picked here before): only those are read by themselves. One an agent gave, or
  // picked in another browser, never is, so its menu offers no times.
  const held = new Set(), asked = new Set();
  const hold = (id, handle) => { held.add(id); return shelf.put(key(id), handle); };
  function look(x) { if (x.kind !== "file" || asked.has(x.id)) return; asked.add(x.id); shelf.get(key(x.id)).then((h) => { if (h) held.add(x.id); }); }
  const timed = (x) => x.kind === "url" || held.has(x.id);
  const clock = (ms = Date.now()) => new Date(ms).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  // raw: said as it is ("B3 was changed here, so it no longer refreshes by itself…"), not as a reading at a time
  function say(x, text, raw = false) {
    const was = notes.get(x.id);
    if (!text) { notes.delete(x.id); place(); return; }
    notes.set(x.id, raw ? text : `Not refreshed at ${clock()}: ${text}`);
    if (was?.replace(/^Not refreshed at [^:]+:\s*/, "") !== text) toast(notes.get(x.id), { ms: 6000 });
    place();
  }
  // The server said no to a reading by itself: something in the range was changed there meanwhile (another tab, an agent).
  function kept(sid, id, message) { const x = find(sid, id); if (x) say(x, message, true); }
  const whyKept = (x, p, host) => p.kind === "fewer" ? `${host} gave ${p.rows.toLocaleString("en-US")} row${p.rows === 1 ? "" : "s"}, the sheet has ${p.had.toLocaleString("en-US")}. Refresh now to take ${p.rows === 1 ? "it" : "them"}.`
    : p.kind === "columns" ? `${host} has other columns now (${some(p.columns)}). Refresh now to take them.`
    : p.kind === "inside" ? `rows or columns were put in inside ${x.range}. Refresh now to fill it anyway.`
    : p.kind === "hit" ? `${p.cells.length === 1 ? `cell ${p.cells[0]} is` : `cells ${some(p.cells)} are`} where its new ${p.what} would go. Refresh now to choose.`
    : p.kind === "protected" ? "cells it fills are protected." : "";
  const some = (a) => `${a.slice(0, 5).join(", ")}${a.length > 5 ? ` and ${a.length - 5} more` : ""}`;
  // The op, once what it would write over was agreed to. was(): the source as it is by now (null for a new one, which
  // starts at `at`: a pinned cell, X.pin).
  // auto: read by itself, so nothing is asked: what would need asking keeps what is there, {kept: why}. {same}: nothing
  // would change, nothing is written.
  async function put(sid, got, op, was, at, { auto = false } = {}) {
    const yes = new Set();
    let grewOk = false, guarded = false, over = false;
    for (;;) {
      const x = was?.(), S = G.model.sheets[sid];
      if (!S || (was && !x) || at?.gone) { if (auto) return { kept: null }; toast(was && find(sid, op.source) ? "Nothing changed: it fills from somewhere else by now. Refresh it again." : "Nothing changed: the range is gone", { error: true }); return null; }
      const g = x ? parseRange(x.range) : { r1: at.r, c1: at.c, r2: at.r - 1, c2: at.c };
      // read by itself: nothing changed in the range since the last reading (else it waits, and says so)
      const changed = auto && x ? changedSince(S, x, got.values) : [];
      if (changed.length) return { kept: { kind: "changed", cells: changed } };
      const plan = x && !op.url && !op.name ? fillPlan(G.model, sid, x.id, got.values, { raw: got.raw }) : null;
      if (plan?.kind === "same") return { same: true, rows: plan.rows };
      if (auto && plan && ["fewer", "columns", "inside"].includes(plan.kind)) return { kept: plan };
      // more rows, with something right under them: rows go in for them, and what was under goes down
      const room = plan?.room || 0;
      const { to, hit: all } = fillOver(S, got.values, g), hit = room ? all.filter((a) => parseAddr(a).r <= g.r2) : all;
      const grew = !!x && sourceGrew(x), fresh = hit.filter((a) => !yes.has(a));
      if (auto && (fresh.length || grew)) return { kept: { kind: "hit", cells: hit, what: to.c2 > g.c2 ? "columns" : "rows" } };
      if (fresh.length || (grew && !grewOk)) {
        const body = [grew ? `Rows or columns were added inside ${x.range} since it was last filled. Filling it again writes over the whole range.` : "", hit.length ? `${hit.length === 1 ? `Cell ${hit[0]} is` : `Cells ${some(hit)} are`} in the way and would be replaced.` : ""].filter(Boolean).join(" ");
        if (!(await confirmDialog({ title: hit.length ? `Write over ${hit.length === 1 ? "a cell" : `${hit.length} cells`}?` : "Write over the range?", body, confirm: "Write over", danger: true }))) return null;
        for (const a of hit) yes.add(a);
        grewOk = over = true;
        continue;
      }
      const span = x ? { r1: g.r1, c1: g.c1, r2: Math.min(MAX_ROWS - 1, Math.max(g.r2, to.r2)), c2: Math.min(MAX_COLS - 1, Math.max(g.c2, to.c2)) } : to;
      if (auto && locked(sid, span)) return { kept: { kind: "protected" } };
      if (!guarded) { guarded = true; if (!auto && !(await X.guard([span], sid))) return null; continue; }
      const fillOp = { ...op, ...(at ? { at: addr(at.r, at.c) } : {}), sheet: sid, values: got.values, ...(got.raw ? { raw: true } : {}), time: got.at, ...(over ? { over: true } : {}), ...(auto ? { auto: true, since: x?.at ?? null } : {}) };
      const out = X.apply([...(room ? [{ op: "rows.insert", sheet: sid, at: g.r2 + 2, count: room, widen: true }] : []), fillOp], { refused: "Nothing changed: ", tell: false });
      if (!out) return null;
      if (sid === G.sid) redraw();
      const done = out.results.at(-1), n = got.values.length - 1, message = [got.message, saidOf(done.said)].filter(Boolean).join(". ");
      const said = `${n.toLocaleString("en-US")} row${n === 1 ? "" : "s"} from ${op.url || x?.url ? nameOf({ kind: "url", url: op.url || x.url }) : op.name || x?.name}${got.truncated ? ", the first 50,000" : ""}${message ? `. ${message}` : ""}${out.grewSaid ? `. ${out.grewSaid}` : ""}`;
      // (read by itself, or rows put in for it: said once with an Undo, as the one step it is)
      if (auto || out.grewSaid) X.undoToast(said); else toast(said, message ? { ms: 15000 } : {});
      return done;
    }
  }
  // Whether cells in g are protected (a reading by itself doesn't ask to write in them).
  function locked(sid, g) {
    const S = G.model.sheets[sid];
    if (G.model.book.sheets.find((s) => s.id === sid)?.protected) return true;
    if ((S.protectedRanges || []).some((p) => { const h = parseRange(p); return h && h.r2 >= g.r1 && h.r1 <= g.r2 && h.c2 >= g.c1 && h.c1 <= g.c2; })) return true;
    return Object.entries(S.cells).some(([a, c]) => { if (!c?.protected) return false; const q = parseAddr(a); return q.r >= g.r1 && q.r <= g.r2 && q.c >= g.c1 && q.c <= g.c2; });
  }
  async function fill({ url, file, handle, at }) {
    if (G.readOnly) return null;
    X.pin(at);
    try {
      const got = await pull({ url, file });
      if (!got) return null;
      const id = X.rid("i"), r = await put(at.sid, got, { op: "source.add", id, kind: url ? "url" : "file", ...(url ? { url } : { name: file.name }) }, null, at);
      if (r && handle) hold(id, handle);
      return r;
    } finally { X.unpin(at); }
  }
  // auto: due by its every (tick); sid: the tab it is on, this one if not said.
  async function refresh(id, { url = null, again = false, auto = false, sid = G.sid } = {}) {
    const x = find(sid, id);
    if (!x || G.readOnly || busy.has(id)) return null;
    // by itself, after something in the range was changed: nothing is read (Refresh now replaces it; an undo of the
    // change lets it go on)
    if (auto) { const changed = changedSince(G.model.sheets[sid], x); if (changed.length) { say(x, changedText(changed), true); return null; } }
    busy.add(id);
    place();
    try {
      let what = { url: url || x.url, format: url ? undefined : x.format }, handle = null;
      if (x.kind === "file" && !url) {
        const kept = again ? null : await shelf.get(key(id));
        let file = null;
        // (by itself only a file it may read without asking)
        if (kept) try { if ((await kept.queryPermission?.({ mode: "read" })) === "granted" || (!auto && (await kept.requestPermission?.({ mode: "read" })) === "granted")) file = await kept.getFile(); } catch {}
        if (!file && auto) return null;
        if (!file) { const p = await pick(); if (!p) return null; file = p.file; handle = p.handle; }
        what = { file };
      }
      const got = await pull(what, url || again ? null : { sheet: sid, source: id, every: auto ? x.every || 0 : 0 }, auto);
      if (!got) return null;
      if (got.error) { say(x, got.error.replace(/\.$/, "") + "."); return null; }
      if (got.skip) { if (got.checked) checked.set(id, got.checked); if (!auto) toast("It is being read right now, by someone else who has the sheet open"); return null; }
      if (got.same) { checked.set(id, got.checked || Date.now()); say(x, null); if (!auto) toast(`Nothing changed: ${nameOf(x)} gives the same ${got.rows.toLocaleString("en-US")} row${got.rows === 1 ? "" : "s"}`); return { same: true }; }
      const r = await put(sid, got, { op: "source.fill", source: id, ...(what.file ? { name: what.file.name } : url ? { url } : {}) }, () => {
        const now = find(sid, id);
        // someone gave it another address while the old one was read: what came is not what it fills from
        return now && (now.kind !== x.kind || (now.url !== x.url && !url)) ? null : now;
      }, null, { auto });
      if (r?.kept !== undefined) { if (r.kept?.kind === "changed") say(x, changedText(r.kept.cells), true); else if (r.kept) say(x, whyKept(x, r.kept, nameOf(x))); return null; }
      if (r?.same) { checked.set(id, Date.now()); say(x, null); if (!auto) toast(`Nothing changed: ${nameOf(x)} gives the same ${r.rows.toLocaleString("en-US")} row${r.rows === 1 ? "" : "s"}`); return r; }
      if (r) say(x, null);
      if (r && handle) hold(id, handle);
      return r;
    } finally { busy.delete(id); place(); }
  }
  // A source whose every has come round, on any tab, one at a time; none while something is being edited or asked, or
  // the page is hidden (one that fell due meanwhile is read when it shows again). Tried again after an every when a
  // reading kept what was there.
  let ticking = false;
  async function tick(now = Date.now()) {
    // (a menu or a question open; the formula's suggestions are a menu that is always there, hidden)
    const asking = [...document.querySelectorAll("dialog")].some((d) => d.open) || [...document.querySelectorAll(".menu")].some((m) => !m.hidden);
    if (ticking || document.visibilityState === "hidden" || G.readOnly || G.editing || asking) return;
    for (const s of G.model.book.sheets) for (const x of G.model.sheets[s.id]?.sources || []) {
      if (!(x.every > 0) || busy.has(x.id)) continue;
      const last = Math.max(Date.parse(x.at) || 0, checked.get(x.id) || 0, tried.get(x.id) || 0);
      if (now - last < x.every * 60000) continue;
      ticking = true;
      tried.set(x.id, now);
      try { await refresh(x.id, { auto: true, sid: s.id }); } catch {} finally { ticking = false; }
      return;
    }
  }
  setInterval(() => tick(), 5000);
  document.addEventListener("visibilitychange", () => tick());
  function setEvery(x, m) {
    const out = X.apply([{ op: "source.update", source: x.id, every: m }]);
    if (out) toast(m ? `${everyText(m)} while the sheet is open` : "Refreshes only when asked");
  }

  // ---------- menus

  async function askUrl(at) {
    X.pin(at);
    const url = await promptDialog({ title: "Fill from a web address", label: `A CSV, or JSON that is a list. It fills from ${addr(at.r, at.c)}, and everyone who can open the sheet sees the address`, placeholder: "https://example.com/data.csv", confirm: "Fill" });
    if (url?.trim()) await fill({ url: url.trim(), at }); else X.unpin(at);
  }
  async function askFile(at) { X.pin(at); const p = await pick(); if (p) await fill({ ...p, at }); else X.unpin(at); }
  // "A1:C13 from example.com. Refreshed 2 h ago, the same at 10:05. Every hour while the sheet is open. Not refreshed at
  // 11:05: …"
  function headOf(x) {
    const same = checked.get(x.id), later = same && same > (Date.parse(x.at) || 0) + 1000;
    return [`${x.range} from ${nameOf(x)}. Refreshed ${whenOf(x)}${later ? `, the same at ${clock(same)}` : ""}`, x.every && timed(x) ? `${everyText(x.every)} while the sheet is open` : "", notes.get(x.id) || ""].filter(Boolean).join(". ");
  }
  function menuOf(x) {
    const ro = G.readOnly, web = x.kind === "url";
    const at = x.every || 0, all = EVERY.some(([m]) => m === at) ? EVERY : [...EVERY, [at, everyText(at)]].sort((p, q) => p[0] - q[0]);
    // (a time it has from another browser can still be taken off here)
    const list = timed(x) ? all : at ? all.filter(([m]) => !m || m === at) : [];
    return [
      { head: headOf(x) },
      { label: "Refresh now", icon: "refresh", disabled: ro || busy.has(x.id), onSelect: () => refresh(x.id) },
      ...(list.length ? ["-"] : []),
      ...list.map(([m, label]) => ({ label: m ? label : "Only when asked", checked: m === at, disabled: ro, onSelect: () => { if (m !== at) setEvery(x, m); } })),
      "-",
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
    all.forEach(look);
    if (host.childElementCount !== all.length) host.innerHTML = all.map(() => `<button type="button" class="sx-tbtn" aria-haspopup="menu">${icon("refresh", 14)}</button>`).join("");
    all.forEach((x, i) => {
      const b = host.children[i], g = parseRange(x.range);
      if (b.dataset.s !== x.id) b.dataset.s = x.id;
      const says = `${nameOf(x)}, refreshed ${whenOf(x)}${x.every ? `, ${everyText(x.every).toLowerCase()}` : ""}${notes.has(x.id) ? `. ${notes.get(x.id)}` : ""}`;
      b.classList.toggle("noted", notes.has(x.id));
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

  return { place, items, refresh, fill, tick, kept };
}
