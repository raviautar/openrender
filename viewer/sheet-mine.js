// OpenRender sheet page: what one person sees of the tables for themselves. A filter and a sort are either for everyone
// (ops: they change the sheet) or just for who sets them: those live in the page's copy of the sheet, in S.mine, and in
// this browser, and are never sent. A view is such a set with a name, kept in the sheet for who wants to open it.
//
//   S.mine   {view?: the open view's id, tables: {<table id>: {filters?: {B: ...}, query?, sort?: [{col: "B", desc?}]}},
//             folds?: {<group id>: closed}}        a table in it shows this and not what everyone sees (sheet-ops.js)
//
// createMine(X, {button, redraw}) -> mine. redraw({sort}): show it; sort: the rows are put in order afresh.

import { parseRange, colName, colIndex } from "./sheet-formula.js";
import { sharedView, sortBlocked, viewOf } from "./sheet-ops.js";
import { esc, icon, toast, openMenu, promptDialog, confirmDialog } from "./ui.js";

const clone = (x) => JSON.parse(JSON.stringify(x));
const filled = (x) => !!x && (!!x.query || Object.keys(x.filters || {}).length > 0 || (x.sort || []).length > 0);

// What was kept in the browser, on the sheet as it is now: a column is known by its header, so one that went elsewhere
// takes its filter along, and one that is gone loses it. heads: {<table>: {B: "Status"}}.
export function fitMine(kept, sheet, head) {
  const out = { ...(kept.folds ? { folds: kept.folds } : {}), tables: {} };
  if (kept.view && (sheet.views || []).some((v) => v.id === kept.view)) out.view = kept.view;
  for (const [id, x] of Object.entries(kept.tables || {})) {
    const t = (sheet.tables || []).find((y) => y.id === id), g = t && parseRange(t.range), was = kept.heads?.[id] || {};
    if (!g || !x || typeof x !== "object") continue;
    const now = new Map();
    if (t.header !== false) for (let c = g.c1; c <= g.c2; c++) if (!now.has(head(g.r1, c))) now.set(head(g.r1, c), colName(c));
    const go = (k) => { const c = colIndex(k); return was[k] == null || t.header === false || (c >= g.c1 && c <= g.c2 && head(g.r1, c) === was[k]) ? k : now.get(was[k]) ?? null; };
    const y = {};
    if (x.query) y.query = String(x.query);
    if (x.filters) y.filters = Object.fromEntries(Object.entries(x.filters).map(([k, f]) => [go(k), f]).filter(([k]) => k));
    if (Array.isArray(x.sort)) y.sort = x.sort.map((s) => ({ ...s, col: go(s.col) })).filter((s) => s.col);
    out.tables[id] = y;
  }
  return out;
}

export function createMine(X, { button, redraw }) {
  const { G } = X, key = `oa-sheet-mine-${X.A.id}`;
  // A filter or a sort is just for you unless you pick Everyone for it, or the table is already filtered or sorted for
  // everyone (then that is what you change). Nothing is remembered: Everyone once is not Everyone from then on.
  const sheet = () => G.sheet(), own = (t) => sheet().mine?.tables?.[t.id] || null;
  const seen = (t) => own(t) || sharedView(t);
  const forAll = (t) => { const x = now(t) || t; return Object.keys(x.filters || {}).length > 0 || (x.sort || []).length > 0 || !!x.query; };
  const who = (t) => (own(t) || G.readOnly || !forAll(t) ? "me" : "all");
  const now = (t) => (sheet().tables || []).find((x) => x.id === t.id) || null;
  const viewNow = () => (sheet().views || []).find((v) => v.id === sheet().mine?.view) || null;
  const changedView = () => { const v = viewNow(); return !!v && JSON.stringify(v.tables) !== JSON.stringify(sheet().mine.tables); };

  // ---------- kept in this browser

  let last = null;
  function save() {
    const out = {};
    for (const [sid, S] of Object.entries((G.viewing?.liveModel || G.model).sheets)) {
      const m = S.mine;
      if (!m || (!Object.keys(m.tables || {}).length && !m.view && !Object.keys(m.folds || {}).length)) continue;
      const heads = {};
      for (const t of S.tables || []) { const g = m.tables?.[t.id] && t.header !== false && parseRange(t.range); if (g) { heads[t.id] = {}; for (let c = g.c1; c <= g.c2; c++) heads[t.id][colName(c)] = X.shown(g.r1, c, sid).text; } }
      out[sid] = { ...m, heads };
    }
    const text = JSON.stringify(out);
    if (text === last) return;
    last = text;
    try { if (text === "{}") localStorage.removeItem(key); else localStorage.setItem(key, text); } catch {}
  }
  function load(viewId = null) {
    let kept = {};
    try { kept = JSON.parse(localStorage.getItem(key)) || {}; } catch {}
    for (const [sid, S] of Object.entries(G.model.sheets)) if (kept[sid] && typeof kept[sid] === "object") S.mine = fitMine(kept[sid], S, (r, c) => X.shown(r, c, sid).text);
    if (viewId) { const v = (sheet().views || []).find((x) => x.id === viewId); if (v) sheet().mine = { ...sheet().mine, view: v.id, tables: clone(v.tables) }; }
  }

  // ---------- changing it

  function shown({ sort = true } = {}) { redraw({ sort }); save(); draw(); }
  function setOwn(t, x) { const S = sheet(); S.mine = { ...S.mine, tables: { ...S.mine?.tables, [t.id]: x } }; }
  function dropOwn(t) { const S = sheet(); if (!own(t)) return; const { [t.id]: _, ...tables } = S.mine.tables; S.mine = { ...S.mine, tables }; if (!Object.keys(tables).length) delete S.mine.view; }
  // what: {col: "B", filter: f | null} (filters: [["B", f], ...] for more), {query}, {clear: true} or {sort: [{col, desc}]}; w: "me" or "all"
  // t may be the table as it was when a menu opened
  function set(t, what, w = who(t)) {
    t = now(t);
    if (!t) return false;
    if (G.readOnly) w = "me";
    const cols = what.filters || (what.col ? [[what.col, what.filter]] : []);
    if (w === "me") {
      if (what.sort?.length) { const no = sortBlocked(sheet(), t); if (no) { toast(`Can't sort this just for you: ${no}`, { error: true }); return false; } }
      const x = clone(seen(t));
      if (what.clear) { delete x.filters; delete x.query; }
      if ("query" in what) { if (what.query) x.query = what.query; else delete x.query; }
      for (const [col, f] of cols) { x.filters = { ...x.filters }; if (f) x.filters[col] = f; else delete x.filters[col]; if (!Object.keys(x.filters).length) delete x.filters; }
      if (what.sort) { if (what.sort.length) x.sort = what.sort.map((s) => ({ col: s.col, ...(s.desc ? { desc: true } : {}) })); else delete x.sort; }
      setOwn(t, x);
      shown({ sort: !!what.sort });
      return true;
    }
    dropOwn(t);
    const ops = [];
    if (what.clear) ops.push({ op: "filter.clear", table: t.id });
    if ("query" in what) ops.push({ op: "filter.set", table: t.id, query: what.query || null });
    for (const [col, one] of cols) { const { op, ...f } = one || {}; ops.push(one ? { op: "filter.set", table: t.id, col, ...f, ...(op ? { test: op } : {}) } : { op: "filter.clear", table: t.id, col }); }
    if (what.sort?.length) ops.push({ op: "sort", table: t.id, by: what.sort });
    const out = ops.length ? X.apply(ops) : true;
    shown();
    return !!out;
  }
  // Just you: from what everyone sees on, changes are yours. Everyone: back to what everyone sees.
  function turn(t, w) {
    t = now(t);
    if (!t) return;
    if (w === "me") { if (!own(t)) setOwn(t, clone(seen(t))); } else dropOwn(t);
    shown();
  }

  // ---------- views

  function open(v) { sheet().mine = { ...sheet().mine, view: v.id, tables: clone(v.tables) }; shown(); link(); }
  function leave() { const S = sheet(); S.mine = S.mine?.folds ? { folds: S.mine.folds, tables: {} } : undefined; if (!S.mine) delete S.mine; shown(); link(); }
  function link() { const v = viewNow(); history.replaceState(null, "", `#sheet=${encodeURIComponent(G.sid)}${v ? `&view=${encodeURIComponent(v.id)}` : ""}`); }
  async function saveAs() {
    const name = await promptDialog({ title: "Save as a view", label: "Its name. Everyone who can open the sheet can pick it", placeholder: "My open tasks", confirm: "Save" });
    if (!name?.trim()) return;
    const S = sheet(), id = X.rid("v"), tables = clone(S.mine?.tables || {});
    for (const t of S.tables || []) tables[t.id] ||= sharedView(t);
    if (X.apply([{ op: "view.add", id, name: name.trim(), tables }])) { S.mine = { ...S.mine, view: id, tables }; shown({ sort: false }); link(); toast(`Saved as “${name.trim()}”`); }
  }
  function showAll() {
    const S = sheet(), tables = S.mine?.tables || {}, ops = [];
    for (const t of S.tables || []) {
      const x = tables[t.id];
      if (!x) continue;
      const g = parseRange(t.range), v = viewOf(x, g);
      ops.push({ op: "filter.clear", table: t.id }, ...(v.query ? [{ op: "filter.set", table: t.id, query: v.query }] : []), ...v.filters.map(([c, { op, ...f }]) => ({ op: "filter.set", table: t.id, col: colName(c), ...f, ...(op ? { test: op } : {}) })));
      if (v.sort.length) ops.push({ op: "sort", table: t.id, by: v.sort.map((s) => ({ col: colName(s.c), desc: s.desc })) });
    }
    if (ops.length && !X.apply(ops)) return;
    leave();
    X.undoToast("Everyone sees these filters and this order now");
  }
  function items() {
    const S = sheet(), v = viewNow(), mine = Object.values(S.mine?.tables || {}).some(filled) || Object.keys(S.mine?.tables || {}).length > 0, ro = G.readOnly;
    const sorted = Object.values(S.mine?.tables || {}).some((x) => x.sort?.length);
    return [
      { label: "What everyone sees", checked: !mine && !v, onSelect: leave },
      ...(mine && !v ? [{ label: "Just you", checked: true, onSelect: () => {} }] : []),
      ...(S.views?.length ? [{ head: "Views" }, ...S.views.map((x) => ({ label: x.name, checked: v === x, hint: v === x && changedView() ? "Changed" : "", onSelect: () => open(x) }))] : []),
      "-",
      ...(sorted ? [{ label: "Sort again", icon: "refresh", onSelect: () => shown() }] : []),
      ...(v && changedView() && !ro ? [{ label: `Save the changes to “${v.name}”`, icon: "check", onSelect: () => { X.apply([{ op: "view.update", view: v.id, tables: clone(S.mine.tables) }]); draw(); } }] : []),
      { label: "Save as a view", icon: "plus", disabled: ro || !S.tables?.length, onSelect: saveAs },
      ...(mine && !ro ? [{ label: "Show this to everyone", icon: "globe", onSelect: showAll }] : []),
      ...(v ? [
        { label: "Copy a link to this view", icon: "link", onSelect: async () => { link(); try { await navigator.clipboard.writeText(location.href); toast("Link copied"); } catch { toast(location.href); } } },
        { label: "Rename view", icon: "rename", disabled: ro, onSelect: async () => { const n = await promptDialog({ title: "Rename view", label: "Name", value: v.name, confirm: "Rename" }); if (n?.trim() && n.trim() !== v.name) { X.apply([{ op: "view.update", view: v.id, name: n.trim() }]); draw(); } } },
        { label: "Delete view", icon: "trash", danger: true, disabled: ro, onSelect: async () => { if (await confirmDialog({ title: `Delete “${v.name}”?`, body: "No row goes: only this way of looking at them.", confirm: "Delete" })) { X.apply([{ op: "view.remove", view: v.id }]); leave(); } } },
      ] : []),
    ];
  }
  function draw() {
    const S = sheet(), v = viewNow(), mine = Object.keys(S?.mine?.tables || {}).length > 0;
    if (S?.mine?.view && !v) delete S.mine.view;
    button.hidden = !S || G.viewing || !(mine || v || S.views?.length);
    button.classList.toggle("on", mine || !!v);
    button.innerHTML = `${icon("filter", 14)}<span class="nm">${esc(v ? v.name + (changedView() ? " *" : "") : mine ? "Just you" : "Views")}</span>${icon("down", 12)}`;
    button.setAttribute("aria-label", v ? `View: ${v.name}` : mine ? "You see filters of your own. Views" : "Views");
  }
  button.addEventListener("click", () => openMenu(button, items(), { align: "right" }));

  // The sheet someone else's change left, after the one there was: what is yours stays on it; a view you opened and did
  // not touch follows what was saved to it.
  function carry(was, now) {
    if (!was?.mine) return;
    now.mine = was.mine;
    const before = (was.views || []).find((v) => v.id === was.mine.view), after = (now.views || []).find((v) => v.id === was.mine.view);
    if (before && after && JSON.stringify(before.tables) === JSON.stringify(was.mine.tables)) now.mine = { ...was.mine, tables: clone(after.tables) };
  }

  // the switch at the top of a menu or a dialog about a table
  // only the picked one takes focus (a dialog's first focus lands on it: autofocus, never a ring on the other); arrows switch
  const switchHtml = (w) => `<div class="sx-who" role="radiogroup" aria-label="Who it is for"><button type="button" role="radio" data-who="me" aria-checked="${w === "me"}" tabindex="${w === "me" ? 0 : -1}"${w === "me" ? " autofocus" : ""}>Just you</button><button type="button" role="radio" data-who="all" aria-checked="${w !== "me"}" tabindex="${w !== "me" ? 0 : -1}"${w !== "me" ? " autofocus" : ""} ${G.readOnly ? "disabled" : ""}>Everyone</button></div>`;
  function bindSwitch(el, fn = () => {}) {
    const pick = (b) => { if (!b || b.disabled) return; el.querySelectorAll("[data-who]").forEach((x) => { x.setAttribute("aria-checked", String(x === b)); x.tabIndex = x === b ? 0 : -1; }); fn(b.dataset.who); };
    el.addEventListener("click", (e) => pick(e.target.closest("[data-who]")));
    el.addEventListener("keydown", (e) => {
      if (!/^Arrow(Left|Right|Up|Down)$/.test(e.key) || !e.target.closest?.("[data-who]")) return;
      e.preventDefault();
      const b = [...el.querySelectorAll("[data-who]")].find((x) => x !== e.target.closest("[data-who]"));
      pick(b); b?.focus();
    });
  }
  const readSwitch = (el) => el.querySelector('[data-who][aria-checked="true"]')?.dataset.who || "me";
  const whoItems = (t) => [{ label: "Just for you", checked: who(t) === "me", onSelect: () => turn(t, "me") }, { label: "For everyone", checked: who(t) === "all", disabled: G.readOnly, onSelect: () => turn(t, "all") }];

  return { load, save, draw, view: viewNow, leave, showAll, items, set, turn, seen, own, who, whoItems, carry, saveAs, switchHtml, bindSwitch, readSwitch, link,
    fold(id, closed) { const S = sheet(); S.mine = { tables: {}, ...S.mine, folds: { ...S.mine?.folds, [id]: closed } }; shown({ sort: false }); } };
}
