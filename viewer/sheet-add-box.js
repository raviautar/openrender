// OpenRender sheets, on the page: next month's export, pasted under a list or dropped on the sheet. One question says what
// would go in (sheet-add-rows.js works it out): how many rows are new, which are there already, a column that is new or
// goes by another name, a name spelled otherwise, and what the totals become. One Undo takes all of it back.
//
//   offerAdd(X, rows, {at, more}) -> null when the rows are no next rows of a list here; else, once answered:
//       "added", "none" (cancelled) or the key of another button
//     rows   what was pasted or read: lists of texts or {v, fmt}, the names first; pasted without names: at says where
//     at     {r, c}: where it was pasted, so only the list there counts; left out: the list anywhere in the workbook
//     more   [[key, words]]: the other buttons; note: a line said first
//   asked(X, rows, {r, c}, sel)            for a paste there -> true when nothing is left to paste
//                                          (a Total they would be written over is kept, when he says so)
//   offerSplit(X, rows, sel)               lines pasted in one column: a split offered
//   offerFile(X, tabs, {name, more})        the same for a file's tabs [{name, rows}], its names maybe under a title
import "./sheet-fns.js";      // what it writes comes from what the cells show: with every function in, or not at all
import { confirmDialog, esc, toast } from "./ui.js";
import { addr, parseAddr, parseRange, rangeText } from "./sheet-formula.js";
import { listFor, namesRow, planAdd } from "./sheet-add-rows.js";
import { valueChanges } from "./sheet-sort.js";
import { totalsRow } from "./sheet-ops.js";

const count = (n) => n.toLocaleString("en-US"), rowsOf = (n) => `${count(n)} row${n === 1 ? "" : "s"}`;
const quoted = (l) => (l.length > 3 ? [...l.slice(0, 2), null] : l).map((x) => (x == null ? `${l.length - 2} more` : `“${x}”`)).reduce((a, x, i, all) => (i === 0 ? x : `${a}${i === all.length - 1 ? " and " : ", "}${x}`), "");

// Whether a first row is names: words, or with years among them when they are those of a list here.
const isHead = (G, row, how) => namesRow(row) || (namesRow(row, true) && !!listFor(G.model, G.engine, row, how));

export async function offerAdd(X, rows, { at = null, more = [], note = "" } = {}) {
  const { G } = X, sid = at ? G.sid : null, headed = isHead(G, rows[0], { sid, open: G.sid, at });
  if (!headed && !at) return null;
  let list, given = rows;
  if (headed) list = listFor(G.model, G.engine, rows[0], { sid, open: G.sid, at });
  else {
    // no names came along: the list right over them, and its names by where the rows were put
    const over = G.sheet().tables?.length || at.r > 0 ? namesOver(G, at) : null, top = over || (at.r > 0 ? rowAt(G, at.r - 1, at.c) : null);
    if (!top) return null;
    list = listFor(G.model, G.engine, top, { sid, at });
    if (!list || (!over && list.rows.length)) return null;
    given = [Array.from({ length: Math.max(...rows.map((r) => r.length)) }, (_, i) => list.names[at.c + i - list.g.c1] || ""), ...rows];
  }
  if (!list) return null;
  const to = {}, same = {};
  let take = false, both = false, plan = planAdd(G.model, G.engine, list, given);
  // an emptied list: more rows than fit over what stands under it (a Total) are asked about, written as they are they would
  // take its place; the others only when there is something to say
  const moves = (p) => p.ops.find((x) => x.op === "rows.insert")?.count || 0, empty = !list.rows.length, tight = empty && !!moves(plan);
  if (!headed && empty && !tight && !plan.twice) return null;
  // rows without their names go in as they are, unless some of them would count twice
  if (!headed && !empty && plan.there + plan.differ.length < 2) {
    // (or stand a column off: words under a column of numbers, or a value past the last name with numbers under one of words)
    const off = plan.crossed.filter((x) => x.has !== "text"), over = plan.cols.some((x) => x.how === "out" && !x.empty), l = off.length || over ? [...off, ...plan.crossed.filter((x) => x.has === "text")] : [];
    if (!l.length) return null;
    const kind = { number: "numbers", date: "dates", text: "words" }, x = l[0], word = typeof x.v === "string" ? `“${x.v.slice(0, 30)}”` : kind[x.gets];
    return (await confirmDialog({ title: "Paste a column off?", body: `${word[0].toUpperCase()}${word.slice(1)} would stand under “${x.name}”, where the list has ${kind[x.has]}${l.length > 1 ? `, and ${l.length - 1} more column${l.length > 2 ? "s are" : " is"} off too` : ""}. Copy the rows with their names on top, and each column goes under its own.`, confirm: "Paste as it is" })) ? "as" : "none";
  }
  if (!plan.rows) return null;
  // the list pasted over itself: as it is, nothing changes
  if (headed && at && !plan.add && !plan.differ.length && at.r === list.g.r1 && at.c === list.g.c1) return null;
  // (and one emptied, the same columns in the same places: nothing to ask)
  if (headed && at && empty && !tight && at.r === list.g.r1 && !plan.twice && !plan.spelled.some((x) => !x.sure) && plan.cols.every((x) => x.how === "same" && x.to === at.c + x.i)) return null;
  const still = X.still(), d = document.createElement("dialog");
  d.className = "oa-dialog sx-cf sx-add";
  d.setAttribute("aria-labelledby", "sx-add-title");
  document.body.append(d);
  const line = (html, cls = "") => `<li${cls ? ` class="${cls}"` : ""}>${html}</li>`;
  const tick = (key, on, html) => `<label class="sx-tick"><input type="checkbox" data-k="${esc(key)}"${on ? " checked" : ""}> <span>${html}</span></label>`;
  function draw() {
    const p = plan, there = p.there - p.differ.length, odd = p.cols.filter((x) => !x.empty && !["same", "sum"].includes(x.how)), sure = p.spelled.filter((x) => x.sure), ask = p.spelled.filter((x) => !x.sure);
    const focus = d.contains(document.activeElement) ? document.activeElement.dataset?.k : null;
    d.innerHTML = `<h2 id="sx-add-title">${p.add ? `Add ${rowsOf(p.add)} to the list on “${esc(list.tab)}”?` : p.differ.length ? `These rows are in the list on “${esc(list.tab)}” already` : p.kin ? `All ${rowsOf(p.twice)} are on “${esc(p.kin)}” already` : `All ${rowsOf(p.there)} are in the list on “${esc(list.tab)}” already`}</h2>
      <ul>${note ? line(esc(note)) : ""}${p.add ? line(`They go in under row ${count(p.at)}${headed ? ", each column under its own name" : ""}.`) : ""}
      ${empty && moves(p) ? line(`What stands under it moves down ${rowsOf(moves(p))}.`) : ""}
      ${there ? line(p.add || p.differ.length ? `${rowsOf(there)} ${there > 1 ? "are" : "is"} in the list already, so ${there > 1 ? "they aren't" : "it isn't"} added again.` : "Nothing in them is new.") : ""}
      ${p.twice ? line(`${p.add || both ? `${rowsOf(p.twice)} ${p.twice > 1 ? "are" : "is"} on “${esc(p.kin)}” already. ` : ""}${tick("both", both, `Have ${p.twice > 1 ? "them" : "it"} here too`)}`) : ""}
      ${p.differ.length ? line(`${rowsOf(p.differ.length)} ${p.differ.length > 1 ? "are" : "is"} there too, but read${p.differ.length > 1 ? "" : "s"} otherwise. The list keeps its own:
        <ul class="sx-add-odd">${p.differ.slice(0, 4).map((x) => `<li>Row ${x.r + 1}${x.key ? ` (${esc(x.key)})` : ""}: ${x.cells.map((y) => `${esc(y.name)} is <b>${esc(y.was)}</b>, <b>${esc(y.now)}</b> in the new rows`).join("; ")}</li>`).join("")}${p.differ.length > 4 ? `<li>and ${count(p.differ.length - 4)} more</li>` : ""}</ul>
        ${tick("take", take, `Change ${p.differ.length > 1 ? "them" : "it"} to what the new rows say`)}`) : ""}
      ${ask.map((x) => line(`“${esc(x.from)}” (${rowsOf(x.n)}) isn't in ${esc(x.name)}${p.kin ? ` on “${esc(p.kin)}”` : " yet"}. ${tick(`${x.c}:${x.from}`, !!same[`${x.c}:${x.from}`], `It is “${esc(x.to)}”: write it that way`)}`)).join("")}
      ${sure.length ? line(`${sure.length > 2 ? `${count(sure.length)} names are` : `${sure.map((x) => `“${esc(x.from.trim())}”`).join(" and ")} ${sure.length > 1 ? "are" : "is"}`} written as ${p.kin ? `“${esc(p.kin)}”` : "the list"} has ${sure.length > 1 ? "them" : `it: “${esc(sure[0].to)}”`}.`) : ""}
      ${p.totals ? line(`${p.totals > 1 ? `The last ${p.totals} rows add` : "The last row adds"} up the others, so ${p.totals > 1 ? "they stay" : "it stays"} out.`) : ""}
      ${p.dropped.length ? line(`${rowsOf(p.dropped.length)} of the list ${p.dropped.length > 1 ? "aren't" : "isn't"} in the new rows, though the ones around ${p.dropped.length > 1 ? "them" : "it"} are: ${p.dropped.slice(0, 3).map((x) => `row ${x.r + 1} (${esc(x.key)})`).join(", ")}${p.dropped.length > 3 ? ` and ${count(p.dropped.length - 3)} more` : ""}. ${p.dropped.length > 1 ? "They stay" : "It stays"}.`) : ""}
      ${p.add && p.missing.length ? line(`Nothing came for ${quoted(p.missing.map(esc))}: empty in the new rows.`) : ""}
      ${line("", "sx-add-after")}</ul>
      ${odd.length && p.add ? `<div class="sx-add-cols">${odd.map((x) => `<label><span>${esc(x.name)}</span><select data-k="col ${x.i}" data-i="${x.i}">${x.left.map((o) => `<option value="${o.c}"${x.to === o.c ? " selected" : ""}>goes in ${esc(o.name)}</option>`).join("")}<option value="new"${x.to === "new" ? " selected" : ""}>is a new column</option><option value=""${x.to == null ? " selected" : ""}>is left out</option></select></label>`).join("")}</div>` : ""}
      <div class="actions"><button type="button" class="btn" value="none">Cancel</button>${more.map(([k, t]) => `<button type="button" class="btn" value="${esc(k)}">${esc(t)}</button>`).join("")}
      ${p.ops.length ? `<button type="button" class="btn primary" value="add">${p.add ? `Add ${rowsOf(p.add)}` : "Change them"}</button>` : ""}</div>`;
    (focus ? [...d.querySelectorAll("[data-k]")].find((x) => x.dataset.k === focus) : d.querySelector('[value="add"]') || d.querySelector('[value="none"]'))?.focus();
    after();
  }
  // what the formulas over the list become, worked out on a copy
  let turn = 0;
  function after() {
    const mine = ++turn, li = d.querySelector(".sx-add-after");
    li.hidden = true;
    if (!plan.ops.length || Object.values(G.model.sheets).reduce((n, s) => n + Object.keys(s.cells).length, 0) > 60000) return;
    setTimeout(() => {
      if (mine !== turn || !d.open) return;
      const own = (x) => x.sheet === list.tab && x.was === "" ;
      let l = []; try { l = valueChanges(G.model, plan.ops).filter((x) => x.at && !own(x)); } catch {}
      if (!l.length) return;
      // (a word on the list's own rows is one of its values, no name for a total beside it)
      const named = (y) => y.label && !(y.sheet === list.tab && (parseAddr(y.at)?.r ?? 0) <= Math.max(list.g.r2, plan.at + plan.add - 1)), x = l.find((y) => named(y) && /\d/.test(y.nowText || "")) || l[0], where = `${x.sheet === X.sheetName() ? "" : `${x.sheet}!`}${x.at}`;
      li.innerHTML = `${named(x) ? `“${esc(x.label)}” (${esc(where)})` : esc(where)} goes from <b>${esc(x.wasText || "nothing")}</b> to <b>${esc(x.nowText || "nothing")}</b>${l.length > 1 ? `, and ${count(l.length - 1)} more formula${l.length > 2 ? "s" : ""} change${l.length > 2 ? "" : "s"}` : ""}.`;
      li.hidden = false;
    }, 30);
  }
  draw();
  const again = () => { plan = planAdd(G.model, G.engine, list, given, { to, same, take, both }); draw(); };
  return new Promise((done) => {
    let answer = "none";
    d.addEventListener("change", (e) => {
      const k = e.target.dataset.k;
      if (e.target.dataset.i != null) { const v = e.target.value; to[e.target.dataset.i] = v === "" ? null : v === "new" ? "new" : Number(v); } else if (k === "take") take = e.target.checked; else if (k === "both") both = e.target.checked; else same[k] = e.target.checked;
      again();
    });
    d.addEventListener("keydown", (e) => e.stopPropagation());
    d.addEventListener("click", (e) => { const b = e.target.closest(".actions button"); if (b) { answer = b.value; d.close(); } else if (e.target === d) d.close(); });
    d.addEventListener("close", async () => {
      d.remove();
      if (answer !== "add") { done(answer); return; }
      if (!still() || !G.model.sheets[list.sid]) { done("none"); return; }
      // (somebody may have changed the list while the question stood there)
      const now = listFor(G.model, G.engine, headed ? rows[0] : list.names, { sid: list.sid });
      if (now) { list = now; plan = planAdd(G.model, G.engine, list, given, { to, same, take, both }); }
      const p = plan;
      if (G.sid !== list.sid) X.switchSheet(list.sid);
      const g = { r1: p.at, c1: list.g.c1, r2: p.at + Math.max(1, p.add) - 1, c2: list.g.c2 + p.cols.filter((x) => x.to === "new").length };
      if (p.ops.length && (await X.guard([g])) && X.apply(p.ops, { tell: false })) {
        if (p.add) X.setSel(p.at, list.g.c1, { range: g });
        let hid = 0; for (let r = g.r1; r <= g.r2 && p.add; r++) if (G.hiddenRows?.has(r)) hid++;
        if (p.add) { let r = g.r1; while (r < g.r2 && G.hiddenRows?.has(r)) r++; X.reveal(r, g.c1); }
        X.undoToast(p.add ? `${rowsOf(p.add)} added, row${p.add > 1 ? "s" : ""} ${count(p.at + 1)}${p.add > 1 ? ` to ${count(p.at + p.add)}` : ""}${hid ? `. The filter hides ${count(hid)} of them` : p.there ? `. ${count(p.there)} ${p.there > 1 ? "were" : "was"} there already` : p.twice && !both ? `. ${count(p.twice)} on “${p.kin}” left out` : ""}` : `${rowsOf(p.differ.length)} changed to what the new ones say`);
        done("added");
      } else done("none");
    });
    d.showModal();
    (d.querySelector('[value="add"]') || d.querySelector('[value="none"]')).focus();
  });
}

// Rows being pasted at p (sheet.js): true when they are dealt with, or another cell was picked while this file came.
export async function asked(X, rows, { r, c }, was) {
  if (X.G.sel !== was) return true;
  const said = await offerAdd(X, rows, { at: { r, c }, more: [["as", "Paste as it is"]] });
  return !!said && said !== "as" ? true : keepTotal(X, rows, r, c);
}
// Rows put over a list's own. More of them than it has: its Total would go with them, asked; -> true when dealt with.
// Fewer, and new ones: the rest of the old list stays under them and in its totals, said once they are in.
async function keepTotal(X, rows, r, c) {
  const { G } = X, S = G.sheet(), headed = isHead(G, rows[0], { sid: G.sid }), top = headed ? r : r - 1, names = top >= 0 ? rowAt(G, top, c) : null, list = names && listFor(G.model, G.engine, names, { sid: G.sid });
  if (!list?.rows.length || list.g.r1 !== top || list.g.c1 !== c) return false;
  const last = list.rows.at(-1), w = Math.max(...rows.map((x) => x.length)), t = [1, 2].map((n) => last + n).find((y) => totalsRow(S, y, list.g.c1, list.g.c2)), extra = t == null ? 0 : r + rows.length - t;
  // (rows a filter hides are pasted round: as it is)
  if (extra <= 0 && last >= r + rows.length) { leftUnder(X, list, rows, headed, r + rows.length, last); return false; }
  if (extra <= 0 || [...(G.hiddenRows || [])].some((y) => y >= r && y <= t)) return false;
  const still = X.still(), word = Array.from({ length: list.g.c2 - c + 1 }, (_, i) => S.cells[addr(t, c + i)]?.v).find((v) => typeof v === "string") || "Total";
  const said = await confirmDialog({ title: `Keep “${word}” under them?`, body: `The list has ${rowsOf(last - top)}, these are ${count(rows.length - (headed ? 1 : 0))}. Pasted over it they would take the place of row ${count(t + 1)} too, “${word}”.`, confirm: "Keep it", other: "Paste over it" });
  if (said === "other") return false;
  if (!said || !still()) return true;
  const g = { r1: r, c1: c, r2: r + rows.length - 1, c2: c + w - 1 }, values = rows.map((x) => Array.from({ length: w }, (_, i) => (x[i] === "" ? null : x[i] ?? null)));
  if ((await X.guard([g])) && X.apply([{ op: "rows.insert", sheet: G.sid, at: t + 1, count: extra, widen: true }, { op: "cells.set", sheet: G.sid, at: addr(r, c), values }], { tell: false })) { X.setSel(r, c, { range: g }); X.undoToast(`${rowsOf(rows.length - (headed ? 1 : 0))} pasted, “${word}” is in row ${count(t + 1 + extra)}`); }
  return true;
}

export async function offerFile(X, tabs, { name = "", more = [] } = {}) {
  const { G } = X;
  for (const t of tabs) for (let i = 0; i < Math.min(30, t.rows.length - 1); i++) {
    if (!namesRow(t.rows[i], true) || !listFor(G.model, G.engine, t.rows[i], { open: G.sid })) continue;
    const rows = t.rows.slice(i), rest = tabs.filter((x) => x !== t).map((x) => x.name);
    return offerAdd(X, rows, { more, note: rest.length ? `From the tab “${t.name}” of ${name}. ${quoted(rest)} ${rest.length > 1 ? "stay" : "stays"} out.` : "" });
  }
  return null;
}

async function leftUnder(X, list, rows, headed, from, last) {
  const { G } = X, n = rows.length - (headed ? 1 : 0), sid = G.sid, was = X.undoTop();
  // (a few put right at the top of a long list, or most of them its own: no new month)
  if (n < 3 || n * 3 < list.rows.length || planAdd(G.model, G.engine, list, [list.names, ...(headed ? rows.slice(1) : rows)]).there * 2 > n) return;
  for (let i = 0; i < 40 && X.undoTop() === was; i++) await new Promise((ok) => setTimeout(ok, 50));
  const top = X.undoTop(), k = last - from + 1, range = rangeText({ r1: from, r2: last, c1: list.g.c1, c2: list.g.c2 });
  if (top === was || G.sid !== sid) return;
  toast(`${rowsOf(k)} of the old list ${k > 1 ? "are" : "is"} still under them, from row ${count(from + 1)}`, { ms: 20000, action: { label: k > 1 ? "Clear them" : "Clear it", onClick: async () => {
    if (G.sid !== sid || X.undoTop() !== top) { toast("The sheet has changed since. Select the rows and press Delete."); return; }
    if ((await X.guard([parseRange(range)])) && X.apply([{ op: "cells.clear", sheet: sid, range, what: "contents" }])) X.undoToast(`${rowsOf(k)} cleared`);
  } } });
}

// Lines with commas (or semicolons) in them, pasted in one column (at sel): a split offered, as a spreadsheet does.
export function offerSplit(X, rows, sel) {
  const { G } = X, sep = [",", ";"].find((x) => rows.filter((r) => String(r[0] ?? "").includes(x)).length >= Math.max(2, rows.length * 0.8)), sid = G.sid, top = X.undoTop();
  if (!sep || G.sel !== sel) return;
  toast(`Pasted in one column. Split it at the ${sep === "," ? "commas" : "semicolons"}?`, { ms: 12000, action: { label: "Split into columns", onClick: () => {
    if (G.sid !== sid || X.undoTop() !== top) return;
    X.setSel(sel.r, sel.c, { ranges: sel.ranges });
    X.menus.splitColumn(sep);
  } } });
}

// The names of the list right over a cell: the first row, going up, of the block there.
function namesOver(G, { r, c }) {
  let y = r - 1;
  const S = G.sheet(), at = (k) => S.cells[addr(k, c)];
  if (y >= 0 && !at(y)) y--;
  if (y < 1 || !at(y)) return null;
  while (y > 0 && at(y - 1)) y--;
  return rowAt(G, y, c);
}
// The row of names a cell is in, or null.
function rowAt(G, y, c) {
  const S = G.sheet();
  if (!S.cells[addr(y, c)]) return null;
  const row = []; let a = c; while (a > 0 && S.cells[addr(y, a - 1)]) a--;
  for (let k = a; k < a + 200 && S.cells[addr(y, k)]; k++) { const v = S.cells[addr(y, k)].v ?? null; row.push(typeof v === "number" ? G.engine.show(G.sid, y, k).text : v); }
  return namesRow(row, true) ? row : null;
}
