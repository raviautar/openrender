// OpenRender sheet page: other numbers tried out in a model, with a slider each, and nothing in the sheet changed. A right
// click on a typed number, or on a result: a panel with a slider for the number (for a result: for the numbers it is made
// from) and the results they lead to, before and after. The whole grid works with the tried numbers meanwhile. Keep puts
// them in the sheet as one step with one Undo; closing the panel leaves the sheet as it was.
//
//   inputsOf({engine, model}, sid, r, c, refsIn, most) -> [{sid, r, c}]   the typed numbers behind a formula, nearest first,
//                                                             those in a longer list of them last; six unless most says so
//   behind(...the same) -> {list, all, left, more}            and how many there are, for the panel to say what it doesn't list
//   endsOf(engine, sid, r, c) -> [{sid, r, c}]                the results a number leads to: what no other formula reads
//   reach(was, fmt) -> {min, max, step}                       a slider's ends and step
//   createTryout(X) -> {items(r, c): the cell menu's row, open(), close(), on()}

import { addr, parseAddr, sheetRef } from "./sheet-formula.js";
import { formatValue, isDateFormat, isPercentFormat, parseInput } from "./sheet-format.js";
import { percentTyped, shiftView } from "./sheet-ops.js";
import { isErr } from "./sheet-values.js";
import { createNames } from "./sheet-trace.js";
import { confirmDialog, esc, icon, toast } from "./ui.js";

const MOST_IN = 6, MOST_ALL = 40, MOST_OUT = 8, MOST_LOOKED = 4000, MOST_SEEN = 20000;
const key = (x) => `${x.sid} ${x.r} ${x.c}`;
const plain = (engine, model, x) => { const cell = model.sheets[x.sid]?.cells[addr(x.r, x.c)]; return !!cell && !cell.f && typeof cell.v === "number" && !isDateFormat(engine.fmtOf(x.sid, x.r, x.c)); };

// all: how many there are, listed or not; more: there may be others still, past the most that is looked at; key(x) of the
// ones not listed are in left. any: whether there is one at all is enough.
export function behind({ engine, model }, sid, r, c, refsIn, most = MOST_IN, any = false) {
  const out = [], listed = [], seen = new Set(), left = new Set();
  let todo = [{ sid, r, c }], n = 0, looked = 0, more = false;
  while (todo.length && !more && !(any && out.length + listed.length)) {
    const next = [];
    for (const x of todo) {
      const f = model.sheets[x.sid]?.cells[addr(x.r, x.c)]?.f;
      if (!f) continue;
      if (++n > 200) { more = true; break; }
      for (const { sid: s, g } of refsIn(f, x.sid)) {
        if (!s || !model.sheets[s]) continue;
        // (B2:B goes as far down as something is filled)
        const b = engine.bounds(s), r2 = Math.min(g.r2, b.rows - 1), c2 = Math.min(g.c2, b.cols - 1), into = (r2 - g.r1 + 1) * (c2 - g.c1 + 1) > MOST_IN ? listed : out;
        for (let i = g.r1; i <= r2 && !more; i++) for (let j = g.c1; j <= c2; j++) {
          if (++looked > MOST_SEEN) { more = true; break; }
          const y = { sid: s, r: i, c: j }, k = key(y);
          if (seen.has(k)) continue;
          seen.add(k);
          if (plain(engine, model, y)) { if (into.length < most) into.push(y); else left.add(k); } else if (model.sheets[s].cells[addr(i, j)]?.f) next.push(y);
        }
      }
    }
    todo = next;
  }
  const list = [...out, ...listed];
  for (const y of list.splice(most)) left.add(key(y));
  return { list, left, all: list.length + left.size, more };
}
export const inputsOf = (...x) => behind(...x).list;

export function endsOf(engine, sid, r, c) {
  const out = [], seen = new Set([`${sid} ${r} ${c}`]);
  let todo = [{ sid, r, c }];
  // A formula that says only an error is no result to watch, and what leads into one is where the figures end.
  const wrong = (y) => isErr(engine.value(y.sid, y.r, y.c));
  while (todo.length && seen.size < MOST_LOOKED) {
    const next = [];
    for (const x of todo) {
      const by = engine.readers(x.sid, x.r, x.c).filter((y) => !(y.sid === x.sid && y.r === x.r && y.c === x.c) && !wrong(y));
      if (!by.length && !(x.sid === sid && x.r === r && x.c === c)) out.push(x);
      for (const y of by) { const k = `${y.sid} ${y.r} ${y.c}`; if (!seen.has(k)) { seen.add(k); next.push(y); } }
    }
    todo = next;
  }
  // (thousands of them: the first that nothing reads)
  for (const x of todo) { if (out.length >= MOST_OUT) break; if (!engine.readers(x.sid, x.r, x.c).length) out.push(x); }
  return out;
}

// From nothing to twice the number, in steps a person would take: a share by half a point, a count by ones.
export function reach(was, fmt) {
  if (isPercentFormat(fmt)) { const top = Math.max(was < 0 ? 0 : was * 2, was <= 1 && was >= 0 ? Math.min(1, Math.max(0.2, was * 2)) : was * 2); return { min: was < 0 ? was * 2 : 0, max: top || 1, step: 0.005 }; }
  if (!was) return { min: 0, max: 100, step: 1 };
  const span = Math.abs(was) * 2, raw = span / 200, e = 10 ** Math.floor(Math.log10(raw)), nice = [1, 2, 5, 10].find((k) => k * e >= raw * 0.999) * e;
  const step = Number.isInteger(was) ? Math.max(1, Math.round(nice)) : Number(nice.toPrecision(1));
  return { min: was < 0 ? -span : 0, max: was < 0 ? 0 : span, step };
}
// A number on the slider's steps, without the tail 0.1 + 0.2 leaves.
const tidy = (v, step) => { const d = Math.max(0, Math.min(10, -Math.floor(Math.log10(step)) + 1)); return Number(v.toFixed(d)); };

export function createTryout(X) {
  const { G, grid } = X;
  let el = null, ins = [], outs = [], rest = [], names = null;      // rest: numbers behind the result that have no slider yet
  let others = { left: new Set(), n: 0, more: false };              // and those that aren't listed: too many
  // What was tried last and not kept: {ins, outs, rest}, each cell pinned: rows are put in and sorted after it as well. In
  // this tab it is there after a reload too (stored), each number with its name and what it was: one whose cell says
  // something else by then isn't offered.
  const KEY = `oa-try-${X.A.id}`;
  let last = null, offered = null, stored = null;                   // offered: the message with "Try them again"
  try { const v = JSON.parse(sessionStorage.getItem(KEY)); if (Array.isArray(v)) stored = v.filter((x) => typeof x?.sid === "string" && Number.isInteger(x.r) && Number.isInteger(x.c) && typeof x.v === "number"); } catch {}
  const store = () => { try { const l = last?.ins.filter((x) => x.tried && !x.gone).map(({ sid, r, c, v, was, name }) => ({ sid, r, c, v, was, name })); if (l?.length) sessionStorage.setItem(KEY, JSON.stringify(l)); else sessionStorage.removeItem(KEY); } catch {} };
  addEventListener("pagehide", () => { if (last) store(); });
  const forget = () => { for (const x of last ? [...last.ins, ...last.outs, ...last.rest] : []) X.unpin(x); last = null; stored = null; store(); };
  const keepLast = (had) => { forget(); last = had; for (const x of [...had.ins, ...had.outs, ...had.rest]) X.pin(x); store(); };
  // A filter, an order or a closed group just for this person, set while trying, is theirs in the sheet too.
  let began = null;                                                 // S.mine of each sheet as the panel opened
  function keepMine() {
    const live = model().sheets;
    for (const [sid, S] of Object.entries(G.model.sheets)) {
      if (!live[sid] || S.mine === began?.get(sid)) continue;
      const mine = S.mine && (G.viewing?.moves || []).reduce((v, m) => (m.axis && m.sheet === sid ? shiftView(v, m) : v), S.mine);
      if (mine) live[sid].mine = mine; else delete live[sid].mine;
    }
    began = null;
  }
  const on = () => !!el;
  const model = () => G.viewing?.liveModel || G.model;
  const nameOf = (x) => names.of(x.sid, x.r, x.c) || refOf(x);
  const refOf = (x) => (G.model.book.sheets.length > 1 && x.sid !== G.sid ? `${sheetRef(X.sheetName(x.sid))}!` : "") + addr(x.r, x.c);
  const same = (a, b) => a.sid === b.sid && a.r === b.r && a.c === b.c;
  const text = (x) => G.engine.show(x.sid, x.r, x.c).text || "0";
  const value = (x) => G.engine.value(x.sid, x.r, x.c);
  const written = (v, x) => formatValue(v, G.engine.fmtOf(x.sid, x.r, x.c), G.model.book.locale || "en-US").text;

  function items(r, c) {
    if (G.viewing) return [];
    const x = { sid: G.sid, r, c }, f = X.cell(r, c)?.f;
    const can = f ? behind(G, x.sid, r, c, X.refsIn, MOST_ALL, true).list.length : plain(G.engine, G.model, x) && G.engine.readers(G.sid, r, c).length;
    return can ? [{ label: "Try other numbers", icon: "sliders", onSelect: () => open() }] : [];
  }
  function open() {
    const x = { sid: G.sid, r: G.sel.r, c: G.sel.c }, f = X.cell(x.r, x.c)?.f, all = f ? behind(G, x.sid, x.r, x.c, X.refsIn, MOST_ALL) : { list: [x], left: new Set(), more: false };
    begin(all.list.slice(0, MOST_IN), f ? [x] : endsOf(G.engine, x.sid, x.r, x.c).slice(0, MOST_OUT), all.list.slice(MOST_IN), { left: all.left, n: all.left.size, more: all.more });
  }
  // from: the numbers with a slider; to: the results watched; more: the other numbers behind them; un: how many aren't listed.
  function begin(from, to, more, un) {
    if (!from.length) return;
    X.trace?.close(); X.pivot?.close?.();
    offered?.remove(); offered = null;
    names = createNames(G.engine);
    if (!last && stored) {
      const ins = stored.filter((x) => plain(G.engine, G.model, x) && value(x) === x.was && nameOf(x) === x.name).map((x) => ({ ...x, tried: true, own: true }));
      stored = null;
      if (ins.length) keepLast({ ins, outs: [], rest: [] });
    }
    const M = G.model, sheets = { ...M.sheets };
    for (const sid of Object.keys(sheets)) sheets[sid] = { ...sheets[sid], cells: { ...sheets[sid].cells } };
    began = new Map(Object.entries(sheets).map(([sid, S]) => [sid, S.mine]));
    X.swapIn({ book: M.book, sheets }, { trying: true });
    // the cells that show a tried number, or what comes of one, in the colour of a change
    const live = G.viewing.liveEngine, differs = (sid) => (a) => {
      const p = parseAddr(a), cell = G.model.sheets[sid]?.cells[a];
      if (!cell || !(cell.f || ins.some((x) => x.sid === sid && x.r === p.r && x.c === p.c))) return false;
      const now = X.placeNow({ sid, r: p.r, c: p.c });
      return !now.gone && G.engine.value(sid, p.r, p.c) !== live.value(sid, now.r, now.c);
    };
    G.versionMarks = new Map(M.book.sheets.map((s) => [s.id, { rows: new Map(), cols: new Map(), gapRows: new Map(), gapCols: new Map(), cells: { size: 0, has: differs(s.id) } }]));
    ins = from.map(input);
    outs = to.map(watched);
    rest = more;
    others = un;
    el = document.createElement("aside");
    el.className = "sx-pivot sx-trace sx-try";
    el.setAttribute("aria-label", "Try other numbers");
    document.body.append(el);
    el.addEventListener("pointerdown", (e) => e.stopPropagation());
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      const field = e.target.matches("input[type=text]") ? e.target : null, x = field && ins[+field.dataset.i];
      if (e.key === "Escape") {
        // In a field the number before the typing comes back first.
        if (x && before.x === x && field.value !== before.text) { set(x, before.v); figures(true); field.select(); } else close();
      } else if (x && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); set(x, x.v + (e.key === "ArrowUp" ? x.step : -x.step), { from: "slider" }); figures(true); field.select(); keepBefore(field); }
    });
    el.addEventListener("focusin", (e) => { if (e.target.type === "text") keepBefore(e.target); });
    // The result goes along while a number is typed, as with the slider.
    el.addEventListener("input", (e) => {
      const x = ins[+e.target.dataset.i];
      if (e.target.type === "range") set(x, +e.target.value, { from: "slider" });
      else if (x) { const v = numberIn(e.target, x); if (v != null) set(x, v); }
    });
    el.addEventListener("change", (e) => { if (e.target.type === "text") typed(e.target); });
    el.addEventListener("click", clicked);
    render();
    // Ready for a number where there are keys; on a phone that would bring its keyboard up over the sliders.
    if (matchMedia("(pointer: coarse)").matches) el.querySelector("input[type=range]")?.focus({ preventScroll: true });
    else { const f = el.querySelector("input[type=text]"); f?.focus({ preventScroll: true }); f?.select(); }
  }
  let before = {};                                                  // the field being typed in: {x, v, text} before that
  const keepBefore = (field) => { const x = ins[+field.dataset.i]; before = { x, v: x?.v, text: field.value }; };
  function input(x) { const cell = G.model.sheets[x.sid].cells[addr(x.r, x.c)], fmt = G.engine.fmtOf(x.sid, x.r, x.c); G.model.sheets[x.sid].cells[addr(x.r, x.c)] = { ...cell }; return { ...x, was: cell.v, v: cell.v, fmt, name: nameOf(x), ...reach(cell.v, fmt) }; }
  function watched(x) { return { ...x, name: nameOf(x), was: value(x), wasText: text(x) }; }
  function set(x, v, { from = "" } = {}) {
    x.v = from === "slider" ? tidy(v, x.step) : v;
    if (from === "slider" && Math.abs(x.v - x.was) < x.step / 2) x.v = x.was;      // the number itself, when the slider is back on it
    if (x.v < x.min) x.min = x.v; if (x.v > x.max) x.max = x.v;
    G.model.sheets[x.sid].cells[addr(x.r, x.c)].v = x.v;
    G.engine.touch(x.sid, [addr(x.r, x.c)]);
    grid.schedule();
    figures();
  }
  // The number a field says: 25 where the cell says 21% is 25%, as it is typed in the cell itself.
  function numberIn(field, x) {
    const said = field.value.trim(), { locale } = G.model.book, p = percentTyped(said, G.model.sheets[x.sid], x.r, x.c, locale) || parseInput(said, locale);
    return typeof p?.v === "number" ? p.v : null;
  }
  function typed(field) {
    const x = ins[+field.dataset.i], v = numberIn(field, x);
    if (v != null) set(x, v); else { set(x, before.x === x ? before.v : x.v); toast("Type a number"); }
    figures(true);
    keepBefore(field);
  }
  // kept: the numbers go into the sheet. Closed without that, what was tried is one press away.
  function close(kept = false) {
    if (!el) return;
    const held = (x) => ({ ...X.placeNow(x), own: true });
    const had = { ins: ins.map((x) => ({ ...held(x), v: x.v, was: x.was, name: x.name, tried: x.v !== x.was })), outs: outs.map(held), rest: rest.map(held), others: { ...others, left: new Set() } };
    el.remove(); el = null; ins = []; outs = []; rest = [];
    keepMine();
    X.swapBack();
    X.mine.save();
    X.focusSink?.();
    if (kept === true) forget(); else if (had.ins.some((x) => x.tried)) keepLast(had);
    if (kept !== true && had.ins.some((x) => x.tried)) offered = toast("The sheet is as it was", { ms: 7000, action: { label: "Try them again", onClick: () => again(had) } });
  }
  function again(had) {
    if (el) return;
    if (G.viewing) { toast("Go back to the current version first"); return; }
    const there = had.ins.filter((x) => !x.gone && plain(G.engine, G.model, x)), now = (list) => list.filter((x) => !x.gone && G.model.sheets[x.sid]).map(({ sid, r, c }) => ({ sid, r, c }));
    if (!there.length) { toast("Those numbers aren't in the sheet any more"); return; }
    begin(now(there), now(had.outs), now(had.rest), had.others);
    there.forEach((x, i) => { if (x.tried && ins[i]) set(ins[i], x.v); });
    figures(true);
  }
  // The tried numbers into the sheet, one step: each where its cell is by now (at), when rows were put in or sorted. A
  // number somebody changed meanwhile is asked about first; one whose row was deleted has nowhere to go, and that is said.
  async function keep() {
    const put = ins.filter((x) => x.v !== x.was).map((x) => ({ ...x, at: X.pin(X.placeNow(x)) }));
    if (!put.length) { close(true); return; }
    try { await putIn(put); } finally { for (const x of put) X.unpin(x.at); }
  }
  async function putIn(all) {
    const live = model(), there = (x) => !x.at.gone && !!live.sheets[x.at.sid], cell = (x) => live.sheets[x.at.sid].cells[addr(x.at.r, x.at.c)];
    const other = all.filter((x) => there(x) && (cell(x)?.f || cell(x)?.v !== x.was));
    if (other.length && !(await confirmDialog({ title: "Changed while you tried numbers", body: `${other.map((x) => `${addr(x.at.r, x.at.c)} (${x.name})`).join(", ")} ${other.length === 1 ? "is" : "are"} not what ${other.length === 1 ? "it was" : "they were"} when you started. Put your number${other.length === 1 ? "" : "s"} in anyway?`, confirm: "Put mine in" }))) return;
    const gone = all.filter((x) => !there(x)), lost = gone.length ? `${gone.map((x) => x.name).join(" and ")} ${gone.length === 1 ? "was" : "were"} deleted from the sheet meanwhile` : "";
    if (gone.length === all.length) { toast(`Nothing put in: ${lost}`, { error: true }); return; }
    close(true);
    const here = all.filter((x) => there(x) && x.at.sid === G.sid).map(({ at }) => ({ r1: at.r, c1: at.c, r2: at.r, c2: at.c }));
    if (here.length && !(await X.guard(here))) return;
    const put = all.filter(there);
    if (X.apply(put.map((x) => ({ op: "cells.set", sheet: x.at.sid, at: addr(x.at.r, x.at.c), values: [[{ v: x.v }]] })))) X.undoToast((put.length === 1 ? `${put[0].name} is ${text(put[0].at)} now` : `${put.length} numbers put in`) + (lost ? `. ${lost}` : ""));
  }
  function clicked(e) {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset, at = { sid: G.sid, r: G.sel.r, c: G.sel.c };
    if (d.do === "close") return close();
    if (d.do === "keep") return keep();
    if (d.do === "reset") { for (const x of ins) set(x, x.was); figures(true); return; }
    if (d.do === "last") { const now = ins.map(X.placeNow); for (const x of last.ins) { const i = x.tried && !x.gone ? now.findIndex((y) => same(y, x)) : -1; if (i >= 0) set(ins[i], x.v); } forget(); render(); return; }
    if (d.do === "slider") { ins.push(input(at)); rest = rest.filter((x) => !same(x, at)); if (others.left.delete(key(at))) others.n--; render(); el.querySelector(`input[type=range][data-i="${ins.length - 1}"]`)?.focus(); return; }
    if (d.do === "rest") { const at = ins.length; ins.push(...rest.splice(0, MOST_IN).map(input)); render(); el.querySelector(`input[type=range][data-i="${at}"]`)?.focus(); return; }
    if (d.do === "watch") { outs.push(watched(at)); render(); return; }
    if (d.off) { const [l, i] = d.off.split(" "); if (l === "in") { set(ins[+i], ins[+i].was); ins.splice(+i, 1); } else outs.splice(+i, 1); render(); return; }
    if (d.go) { const [l, i] = d.go.split(" "), x = (l === "in" ? ins : outs)[+i]; X.goTo(`${sheetRef(X.sheetName(x.sid))}!${addr(x.r, x.c)}`); }
  }

  // ---------- what it shows

  const diff = (x) => { const v = value(x); if (typeof v !== "number" || typeof x.was !== "number" || v === x.was) return ""; const by = v - x.was; return `${by > 0 ? "+" : "−"}${written(Math.abs(by), x)}${x.was ? `, ${by > 0 ? "+" : "−"}${Math.abs((by / Math.abs(x.was)) * 100).toLocaleString("en-US", { maximumFractionDigits: 1 })}%` : ""}`; };
  // The figures only: a slider being dragged stays the one it was.
  function figures(fields = false) {
    if (!el) return;
    ins.forEach((x, i) => {
      const f = el.querySelector(`input[type=text][data-i="${i}"]`), s = el.querySelector(`input[type=range][data-i="${i}"]`), w = el.querySelector(`[data-was="${i}"]`);
      if (f && (fields || document.activeElement !== f)) f.value = text(x);
      if (s && Number(s.value) !== x.v) { s.min = x.min; s.max = x.max; s.value = x.v; }
      if (s) s.setAttribute("aria-valuetext", text(x));
      if (w) w.hidden = x.v === x.was;
    });
    outs.forEach((x, i) => { const v = el.querySelector(`[data-now="${i}"]`), d = el.querySelector(`[data-diff="${i}"]`); if (v) v.textContent = text(x); if (d) d.textContent = value(x) === x.was ? refOf(x) : `was ${x.wasText}${diff(x) ? `: ${diff(x)}` : ""}`; });
    const any = ins.some((x) => x.v !== x.was);
    for (const b of el.querySelectorAll("[data-do=keep], [data-do=reset]")) b.disabled = !any;
  }
  let pickedKey = "";
  function render() {
    const at = { sid: G.sid, r: G.sel.r, c: G.sel.c }, isIn = ins.some((x) => same(x, at)), isOut = outs.some((x) => same(x, at));
    pickedKey = `${at.sid} ${at.r} ${at.c}`;
    const canIn = !isIn && ins.length < MOST_ALL && plain(G.engine, G.model, at), canOut = !isOut && outs.length < 20 && !!X.cell(at.r, at.c)?.f;
    const now = last && ins.every((x) => x.v === x.was) ? ins.map(X.placeNow) : [];
    const tried = now.flatMap((p, i) => (last.ins.some((x) => x.tried && !x.gone && same(x, p) && x.v !== ins[i].was) ? [{ x: ins[i], v: last.ins.find((x) => same(x, p)).v }] : []));       // tried before, and not in here now
    const all = ins.length + rest.length + others.n, orMore = others.more ? " or more" : "";
    const unlisted = others.n ? `${others.n.toLocaleString("en-US")}${orMore} ${others.n === 1 && !orMore ? "other isn't" : "others aren't"} listed` : orMore ? "There may be others, further back" : "";
    const drop = (k) => `<button type="button" class="icon-btn sm" data-off="${k}" aria-label="Remove" data-tip="Remove">${icon("x", 13)}</button>`;
    const top = el.querySelector(".tr-body")?.scrollTop || 0;
    el.innerHTML = `<div class="dp-head"><span class="title">Try other numbers</span><span class="grow"></span><button type="button" class="icon-btn" data-do="close" aria-label="Close, the sheet stays as it was">${icon("x", 16)}</button></div>
      <div class="pv-body tr-body" tabindex="-1"><p class="tr-said">The cells they change are marked. The sheet stays as it was${X.A.readOnly ? "" : " until you keep them"}.</p>
      <section class="ty-outs"><h3>${outs.length > 1 ? "Results" : "Result"}</h3>${outs.map((x, i) => `<div class="tr-row ty-out"><button type="button" class="tr-what" data-go="out ${i}"><b>${esc(x.name)}</b><small data-diff="${i}"></small></button><strong class="tr-val" data-now="${i}" role="status"></strong>${drop(`out ${i}`)}</div>`).join("") || `<p class="tr-said">Pick a cell with a formula to watch it here.</p>`}</section>
      ${tried.length ? `<button type="button" class="text-btn ty-more" data-do="last">${icon("undo", 14)}<span>Your last try: ${esc(tried.slice(0, 3).map(({ x, v }) => `${ins.length > 1 ? `${x.name} ` : ""}${written(v, x)}`).join("; "))}${tried.length > 3 ? "; …" : ""}</span></button>` : ""}
      ${all > 1 ? `<h3>${all > ins.length || others.more ? `${ins.length} of the ${all.toLocaleString("en-US")}${orMore} numbers` : `${ins.length} numbers`} behind it</h3>` : ""}
      ${ins.map((x, i) => `<div class="ty-in"><div class="ty-line"><button type="button" class="tr-what" data-go="in ${i}"><b>${esc(x.name)}</b><small>${esc(refOf(x))}<span data-was="${i}" hidden></span></small></button><input type="text" inputmode="decimal" data-i="${i}" aria-label="${esc(x.name)}">${ins.length > 1 ? drop(`in ${i}`) : ""}</div><input type="range" data-i="${i}" min="${x.min}" max="${x.max}" step="${x.step}" value="${x.v}" aria-label="${esc(x.name)}"></div>`).join("")}
      ${rest.length ? `<button type="button" class="text-btn ty-more" data-do="rest">${icon("plus", 14)}<span>${rest.length === 1 ? "1 more number" : `${rest.length} more numbers`}: ${esc(rest.slice(0, 3).map(nameOf).join("; "))}${rest.length > 3 ? "; …" : ""}</span></button>` : ""}
      ${unlisted ? `<p class="tr-said">${unlisted}: click one in the sheet to try it.</p>` : ""}
      ${canIn || canOut ? `<button type="button" class="text-btn ty-more" data-do="${canIn ? "slider" : "watch"}">${icon("plus", 14)}${canIn ? `A slider for ${addr(at.r, at.c)}` : `Watch ${addr(at.r, at.c)}`}</button>` : `<p class="tr-said">Click another number or result in the sheet to add it.</p>`}
      <div class="ty-foot"><button type="button" class="btn" data-do="reset">Reset</button><span class="grow"></span>${X.A.readOnly ? "" : `<button type="button" class="btn primary" data-do="keep">Keep these numbers</button>`}</div></div>`;
    ins.forEach((x, i) => { const w = el.querySelector(`[data-was="${i}"]`); if (w) w.textContent = `, was ${written(x.was, x)}`; });
    el.querySelector(".tr-body").scrollTop = top;
    figures(true);
  }
  // With every drawing: another cell picked offers itself.
  function place() { if (el && !G.viewing?.trying) { el.remove(); el = null; ins = []; outs = []; rest = []; return; } if (el && pickedKey !== `${G.sid} ${G.sel.r} ${G.sel.c}`) render(); }
  return { items, open, close, on, place };
}
