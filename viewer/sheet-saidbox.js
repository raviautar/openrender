// Where a chart, a colour rule, the rows to show and a formula can be asked for in words (viewer/sheet-said.js reads them):
// under the field stands what the sheet makes of it, Enter does that, and what it can't place goes to the person's agent,
// with the cells named.
//
//   createSaid(X) -> {field(input, want, {close, plain}), formula(text), pop(anchor, want, openPop, close)}
//     field    binds an input: want "chart", "rule" or "filter". plain(understood): called on each change. chart: a chart that is
//              there, {id, title, r, c: a cell of its data, was(T): what said() is to change}
//     formula  "total of cost where status is paid" typed after = -> {f, say} or null
//     load(), waiting(): what reads the words, and whether it is on its way
import { esc } from "./ui.js";
import { parseRange, colName, rangeText } from "./sheet-formula.js";
import { todayIn } from "./sheet-format.js";
import { tableAt } from "./sheet-ops.js";
import { tableFrom } from "./sheet-table.js";

// What reads the words (sheet-said.js): loaded with the first field or the first =. Until it is there the line says so,
// and Enter waits for it; when it can't be loaded, Enter asks the agent.
let readTable = null, said = null, loading = null;
const load = () => (loading ||= import("./sheet-said.js").then((m) => { ({ readTable, said } = m); }, () => { loading = null; }));

const HINT = { chart: "Amount by month, or a pie of cost by team", rule: "Status is late in red, or amount over 1000", filter: "Paid, amount over 100, last month" };
// tables of this many cells and tabs are read while someone types a formula; past that only the tab they are on
const MANY = 2_000_000, TABS = 12;

export function createSaid(X) {
  const { G, apply } = X;
  const today = () => todayIn(G.model.book.timeZone);
  // the table around a cell: the one someone made, else the block of rows as sort and the dashboard read it
  function around(r, c) {
    const t = tableAt(G.sheet(), r, c);
    const g = t && t.header !== false && !t.auto ? parseRange(t.range) : tableFrom(G.engine, G.sid, G.sheet(), r, c) || (t && t.header !== false ? parseRange(t.range) : null);
    return g && g.r2 > g.r1 ? { t, g } : null;
  }

  // ---------- a field in a menu

  function field(input, want, { close, plain = () => false, chart = null } = {}) {
    const line = document.createElement("div");
    line.className = "sx-said"; line.setAttribute("role", "status"); line.hidden = true;
    input.after(line);
    const at = chart ? { r: chart.r, c: chart.c } : { r: G.sel.r, c: G.sel.c };
    let T = null, x = null;
    const read = () => { if (!said) return null; if (T == null) { const a = around(at.r, at.c); T = a ? { ...readTable(G.engine, G.model, G.sid, a.g), t: a.t } : false; } return T; };
    const agent = () => !!X.ctx.chat?.() && !G.readOnly;
    const look = () => {
      const text = input.value.trim();
      x = text && read() ? said(text, T, { want, today: today(), col: chart ? null : at.c, was: chart?.was(T) || null }) : null;
      if (x && x.left != null) x = { why: x.why || (x.left ? `“${x.left}” doesn't fit here` : "") };
      const hide = !text || plain(x?.say ? x : null, text);
      line.hidden = hide;
      line.innerHTML = hide ? "" : x?.say ? `<b>${esc(x.say)}</b><span>Enter ${chart ? "changes it" : want === "chart" ? "makes it" : want === "rule" ? "adds it" : "shows them"}</span>`
        : !said && loading ? "<span>Reading your words…</span>"
        : `<span>${esc(!said ? "Your words can't be read here now." : T ? x.why ? `${x.why[0].toUpperCase()}${x.why.slice(1)}.` : "" : "There is no table with column names around this cell.")}${agent() ? " Enter asks your agent." : ""}</span>`;
    };
    input.addEventListener("input", look);
    if (!said) load().then(() => { if (said && input.isConnected && input.value.trim()) look(); });
    // true when it was done
    const go = (waited = false) => {
      const text = input.value.trim();
      if (!text) return false;
      if (!said && !waited) { load().then(() => { if (input.isConnected) go(true); }); return true; }
      look();
      if (x?.say) { const done = x; close(); act(done); return true; }
      if (!agent()) return false;
      close();
      X.askAgent(`${T ? `, the table ${rangeText(T.g)}` : ""}: ${chart ? `change the chart ${chart.title ? `“${chart.title}”` : chart.id}` : { chart: "make a chart", rule: "colour cells by a rule", filter: "show only some rows" }[want]}. ${text}`, "");
      return true;
    };
    return { go, look, understood: () => !!x?.say, act };
    function act(x) {
      if (chart) X.side.changeChart(chart.id, x);
      else if (x.kind === "chart") X.side.putChart(x.type, x.range, x.group, x.top);
      else if (x.kind === "rule") { if (apply([{ op: "cf.add", range: x.range, rule: x.rule }])) X.undoToast("Colour rule added"); } else {
        // rows can be shown and hidden in a table: a block that is none becomes one
        let t = T.t;
        if (!t) { const out = apply([{ op: "table.add", range: rangeText(T.g), own: true }]); if (!out) return; t = tableAt(G.sheet(), T.g.r1, T.g.c1); }
        if (t) X.mine.set(t, { clear: true, query: null, filters: x.filters.map(([c, f]) => [colName(c), f]), ...(x.sort ? { sort: x.sort.map((s) => ({ col: colName(s.c), ...(s.desc ? { desc: true } : {}) })) } : {}) });
      }
    }
  }

  // A small menu of its own with such a field, for a colour rule and the rows to show.
  function pop(anchor, want, openPop, closePop) {
    const P = openPop(anchor.getBoundingClientRect ? anchor : null, { cls: "sx-saidpop", ...(anchor.getBoundingClientRect ? {} : { at: anchor }), width: 320 });
    const label = want === "rule" ? "Which cells to colour" : "Which rows to show";
    P.el.innerHTML = `<input type="text" class="sx-search" placeholder="${esc(HINT[want])}" aria-label="${label}">`;
    const input = P.el.querySelector("input"), F = field(input, want, { close: () => { closePop(); X.focusSink(); } });
    input.addEventListener("input", () => P.place());
    input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter") { e.preventDefault(); F.go(); } if (e.key === "Escape") { e.preventDefault(); closePop(); X.focusSink(); } });
    P.place();
    input.focus();
  }

  // ---------- after an =

  // the tables a formula in a cell can speak of: those of its tab, then of the others; read once for an edit
  let key = null, tables = null;
  function tablesFor(k, at) {
    if (key === k && tables) return tables;
    key = k; tables = [];
    const cells = (sid) => { const b = G.engine.bounds(sid); return b.rows * b.cols; };
    let left = MANY;
    for (const [i, sid] of [at.sid, ...G.model.book.sheets.filter((s) => !s.hidden && s.id !== at.sid).map((s) => s.id).slice(0, TABS)].entries()) {
      if (i && (left -= cells(sid)) < 0) break;
      const S = G.model.sheets[sid], b = G.engine.bounds(sid), gs = (S.tables || []).filter((t) => t.header !== false && !t.auto).map((t) => parseRange(t.range)).filter(Boolean);
      // without one, the first block with a row of names
      const word = (r, c) => typeof G.engine.value(sid, r, c) === "string";
      for (let r = 0; r < Math.min(b.rows, 30) && !gs.length; r++) for (let c = 0; c < Math.min(b.cols, 50); c++) if (word(r, c) && word(r, c + 1)) { const g = tableFrom(G.engine, sid, S, r + 1, c); if (g && g.r2 > g.r1 && g.c2 > g.c1) { gs.push(g); break; } }
      for (const g of gs) if (!(i === 0 && at.r >= g.r1 && at.r <= g.r2 && at.c >= g.c1 && at.c <= g.c2)) tables.push({ ...readTable(G.engine, G.model, sid, g), elsewhere: i > 0 });
    }
    return tables;
  }
  // words after an =, never a formula: two words with a space between, and none of a formula's signs
  function formula(text, at = { sid: G.editing?.sid ?? G.sid, r: G.sel.r, c: G.sel.c }, k = G.editing) {
    const t = text.replace(/^=\s*/, "");
    if (!said) { load().then(() => { if (said && G.editing) X.suggest(); }); return null; }
    if (!k || !/^\p{L}+\s+[\p{L}\d“"]/u.test(t) || /[(){}!^]/.test(t)) return null;
    for (const T of tablesFor(k, at)) { const x = said(t, T, { want: "formula", today: today() }); if (x.f) return x; }
    return null;
  }
  return { field, pop, formula, load, waiting: () => !said && !!loading };
}
