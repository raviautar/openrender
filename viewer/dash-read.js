// OpenRender dashboards by keyboard and for a screen reader: the part that runs in the page's frame, after
// viewer/dash-runtime.js (which hands it what it needs as __oaPage) and viewer/chart-say.js (__oaSay).
//
// Tab goes along the page's figures, charts, tables and its own fields and buttons in reading order. Return goes in: a
// figure's source, comments and Ask agent; a chart's numbers as a table; a table's cells, by arrows. Escape comes out to
// where you were. Each of them says what it is, from the data it was drawn from.
//
// What that puts on the page's own elements (tabindex, role, aria-label) is written down on each of them, in data-oa-own
// as it was before, so the check, the page an agent reads and the pencil see the element without it. Nothing is added
// while the pencil is out, or for Turn into.
//
//   dash.describe(el, chart, d) -> its sentence      a drawing says which numbers it draws (chart and d: chart-say.js)

(function () {
  "use strict";
  const P = window.__oaPage, S = window.__oaSay;
  delete window.__oaPage;
  if (!P || !S) return;
  const { INIT, STATIC, post, reader, datasets, calcs, results, resultOf, rowsOf, isRow, titleOf, depsOf, visible, sourceOf, isFigure, infoOf, shownOf, isNone, tableCells, headsOf, whereOf, bar } = P;
  const words = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const all = (el, s) => Array.from(el.querySelectorAll(s));
  const joined = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}`);
  const count = (n) => n.toLocaleString("en-US");
  const many = (n, one, more = `${one}s`) => `${count(n)} ${n === 1 ? one : more}`;
  const end = (s) => (/[.!?…”]$/.test(s) ? s : `${s}.`);
  const pretty = (f) => String(f).replace(/[_-]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2").trim();
  const off = () => !!window.__oaTake || P.mode() === "pencil";

  // ---------------------------------------------------------------- what is put on the page's elements

  const put = new WeakMap();      // element -> what we set on it
  const wasOf = (el) => { try { return JSON.parse(el.getAttribute("data-oa-own") || "{}"); } catch { return {}; } };
  const set = (el, k, v) => { if (v == null) el.removeAttribute(k); else if (el.getAttribute(k) !== v) el.setAttribute(k, v); };
  // want: {name: value, or null for none}. What isn't wanted any more goes back to what the page had.
  function own(el, want) {
    const was = wasOf(el), mine = put.get(el) || {};
    for (const k of Object.keys(was)) if (k in mine && el.getAttribute(k) !== mine[k]) was[k] = el.getAttribute(k);   // the page's script wrote it since
    for (const k of Object.keys(was)) if (!(k in want)) { set(el, k, was[k]); delete was[k]; }
    for (const k of Object.keys(want)) { if (!(k in was)) was[k] = el.getAttribute(k); set(el, k, want[k]); }
    put.set(el, { ...want });
    set(el, "data-oa-own", Object.keys(was).length ? JSON.stringify(was) : null);
  }
  const theirs = (el, k) => { const was = wasOf(el), mine = put.get(el) || {}; return k in was && el.getAttribute(k) === (mine[k] ?? null) ? was[k] : el.getAttribute(k); };
  // A copy of the page, as it is without us.
  reader.bare = (copy) => { for (const el of all(copy, "[data-oa-own]")) { for (const [k, v] of Object.entries(wasOf(el))) set(el, k, v); el.removeAttribute("data-oa-own"); } };

  // ---------------------------------------------------------------- what a drawing says of itself

  const told = new WeakMap();     // element -> {chart, d, text} or {bad}
  reader.describe = (el, chart, d) => {
    el = el && typeof el.node === "function" ? el.node() : el;
    if (!el || !el.setAttribute) return "";
    const c = typeof chart === "string" ? { type: chart } : { ...chart }, list = d && Array.isArray(d.series) ? d.series : null;
    if (!list || !Array.isArray(d.labels) || list.some((s) => !s || !Array.isArray(s.values) || s.values.length !== d.labels.length)) {
      told.set(el, { bad: "dash.describe(el, {type, title}, {labels, series: [{name, values, unit}], over}) needs as many values in each series as there are labels" });
      return "";
    }
    let text = "";
    try { text = S.chartSays(c, d); } catch (e) { told.set(el, { bad: `dash.describe can't read this: ${e.message}` }); return ""; }
    told.set(el, { chart: c, d, text });
    el.setAttribute("data-oa-says", text);
    return text;
  };
  const forget = (el) => { for (const x of [el, ...all(el, "[data-oa-says]")]) { told.delete(x); if (x.hasAttribute("data-oa-says")) x.removeAttribute("data-oa-says"); } };

  // ---------------------------------------------------------------- what is on the page, in reading order

  const PARTS = "[data-source], [data-draw], [data-oa-says]";
  const NATIVE = "a[href], button, input, select, textarea, summary, [contenteditable=true]";
  const NO_ROLE = new Set(["DIV", "SPAN", "P", "B", "STRONG", "EM", "I", "SMALL", "SECTION", "ARTICLE", "SVG", "CANVAS"]);
  const big = (x) => { const r = x.getBoundingClientRect(); return r.width >= 60 && r.height >= 24; };
  const drawingsIn = (el) => (el.matches("svg, canvas") ? [el] : all(el, "svg, canvas")).filter((x) => x.closest(PARTS) === el && !x.parentElement.closest("svg, .oa-ui") && theirs(x, "aria-hidden") !== "true" && big(x));
  function things() {
    const root = P.root(), out = [];
    if (!root) return out;
    for (const el of all(root, PARTS)) {
      const t = el.tagName.toUpperCase();
      if (!visible(el) || el.closest(".oa-ui") || (t !== "TABLE" && el.closest("table[data-source]")) || el.closest(`${NATIVE}, label`)) continue;
      if (theirs(el, "tabindex") != null) continue;          // the page's script sees to it
      const src = sourceOf(el), drawings = drawingsIn(el);
      if (t === "TABLE") { if (src) out.push({ el, kind: "table" }); }
      else if (["TBODY", "THEAD", "TR", "TH", "IMG", "VIDEO", "PROGRESS", "METER"].includes(t)) continue;
      else if (drawings.length) out.push({ el, kind: "chart", drawings });
      else if (src == null) continue;
      else if (isFigure(el)) { if (shownOf(el) || infoOf(el).value) out.push({ el, kind: "figure" }); }
      else if (shownOf(el) && !el.querySelector(`[data-source], ${NATIVE}`)) out.push({ el, kind: "box" });
    }
    return out;
  }

  // ---------- names

  const HEADS = "h1, h2, h3, h4, h5, h6, dt, legend, figcaption";
  const labelled = (el) => words(theirs(el, "aria-label")) || words((theirs(el, "aria-labelledby") || "").split(/\s+/).map((id) => (id && document.getElementById(id)?.textContent) || "").join(" "));
  // The one heading of the card it stands in; with more than one there, none is surely its own.
  function headOf(el) {
    const box = el.parentElement && el.parentElement.closest("section, article, figure, li, [id]");
    if (!box || box.id === "dash-root") return "";
    const list = all(box, HEADS).filter((h) => !el.contains(h) && !h.contains(el) && visible(h));
    return list.length === 1 ? words(list[0].textContent) : "";
  }
  // What the page calls it: its own label, a table's caption, the heading over it.
  reader.nameOf = (el) => (el ? labelled(el) || (el.tagName === "TABLE" && words(el.querySelector("caption")?.textContent)) || headOf(el) : "");
  // "From Sales": the sources' titles, through what is worked out from them.
  function from(id) {
    const out = new Set(), seen = new Set();
    const go = (i) => { if (seen.has(i)) return; seen.add(i); if (datasets[i]) out.add(titleOf(i)); else for (const x of calcs.get(i)?.inputs || []) go(x); };
    go(id);
    const list = [...out];
    return !list.length ? "" : `From ${list.length > 3 ? `${list.slice(0, 2).join(", ")} and ${list.length - 2} more` : joined(list)}.`;
  }
  const dataWords = (v) => (v !== "" && Number.isFinite(Number(v)) ? S.sayNumber(Number(v)) : `“${v.slice(0, 80)}”`);
  // What a figure shows, or why it shows nothing, and whether the data says something else.
  function valueWords(el, info) {
    const r = resultOf(info.source), shown = info.shown;
    if (isNone(shown) && r && r.status !== "ok") return r.status === "loading" ? "loading" : "not loaded";
    if (isNone(shown) && (!info.value || isNone(info.value))) return "empty";
    if (!shown || (isNone(shown) && info.off)) return `empty, but its data says ${dataWords(info.value)}`;
    return `${S.sayShown(shown)}${info.off && info.value != null ? `, doesn’t match its data, which says ${info.value === "" ? "empty" : dataWords(info.value)}` : ""}${r && r.stale ? ", from before: its source didn’t load again" : ""}`;
  }
  const commentsOn = (el) => { const id = el.closest("[id]:not(#dash-root)")?.id; return id ? P.pins().filter((t) => t.el === id) : []; };
  const tail = (el, src) => [src ? from(src) : "", commentsOn(el).length ? `${many(commentsOn(el).length, "comment")}.` : ""].filter(Boolean).join(" ");

  const changeOf = (el) => { const box = el.parentElement && el.parentElement.closest("section, article, li, [id]"); return el.getAttribute("data-field") === "value" && el.hasAttribute("data-row") && box ? all(box, '[data-field="compare"]').find((x) => x.getAttribute("data-source") === sourceOf(el) && x.getAttribute("data-row") === el.getAttribute("data-row")) || null : null; };
  function figureWords(el) {
    const info = infoOf(el), src = info.source, change = words(changeOf(el)?.textContent);
    const row = info.row >= 0 && info.field ? rowsOf(resultOf(src))[info.row] : null;
    const name = labelled(el) || headOf(el) || (row && typeof row.name === "string" && row.name && info.field !== "name" ? [row.name, info.field === "value" ? "" : pretty(info.field)] : [titleOf(src), info.field ? pretty(info.field) : "", ...(info.key || [])]).filter(Boolean).join(", ");
    // in the middle of a sentence only the value: the words around it say the rest
    const inline = Array.from(el.parentElement.childNodes).some((n) => n.nodeType === 3 && /[\p{L}]/u.test(n.data));
    const value = valueWords(el, info), rest = [change && `${S.sayShown(change)}.`, tail(el, src)].filter(Boolean).join(" ");
    return { name, label: inline ? value : `${name}, ${end(value)}${rest ? ` ${rest}` : ""}`, ...(inline ? { more: `${end(name)}${rest ? ` ${rest}` : ""}` } : {}) };
  }

  // ---------- charts

  // The rows that stand on a drawing's marks, when every one is a row of a source it read, and what sort of marks they
  // are (dash-d3.js notes a line, an area and a slice). A row made in the drawing itself says nothing of the data.
  function rowsOn(drawings, ids) {
    const known = new Set(ids.flatMap((id) => rowsOf(resultOf(id)))), out = new Set(), kinds = new Set();
    let strange = false;
    const take = (v, depth = 0) => {
      if (v == null || typeof v !== "object" || typeof v.getTime === "function") return false;
      if (known.has(v)) { out.add(v); return true; }
      if (v.data && typeof v.data === "object") return take(v.data, depth);
      if (Array.isArray(v) && depth < 3) { const got = v.filter((x) => typeof x === "object" && x).map((x) => take(x, depth + 1)); return got.includes(true); }
      strange = true;
      return false;
    };
    for (const svg of drawings) for (const m of all(svg, "*")) {
      if (m.__data__ == null || m.closest(".tick, .domain")) continue;
      if (take(m.__data__) && !["g", "text", "title", "tspan"].includes(m.tagName)) kinds.add(m.__oaKind === "arc" && !m.__data__.data ? "mark" : m.__oaKind || "mark");
    }
    return !strange && out.size ? { rows: [...out], type: kinds.size === 1 ? { line: "line", area: "area", arc: "pie" }[[...kinds][0]] || "chart" : kinds.size === 2 && kinds.has("line") && kinds.has("area") ? "area" : "chart" } : null;
  }
  const MOST = 500;
  const rowTable = (rows, cols) => ({ head: cols.map(pretty), rows: rows.map((r) => cols.map((c) => (r[c] == null ? "" : typeof r[c] === "object" ? JSON.stringify(r[c]) : String(r[c])))) });
  // {name, label, table: {name, head, rows} or null, level}
  function chartWords({ el, drawings }) {
    const ids = depsOf(el), src = ids[0] || null, mine = [el, ...drawings.map((x) => x.closest("[data-oa-says]"))].map((x) => x && told.get(x)).find((x) => x && x.d);
    const its = labelled(el) || drawings.map((x) => (x === el ? "" : labelled(x)) || words(Array.from(x.children).find((c) => c.tagName === "title")?.textContent)).find(Boolean) || "";
    const name = words(mine?.chart.title) || headOf(el) || (src ? titleOf(src) : "") || its.slice(0, 80) || "Drawing";
    const page = its && !(mine && its === mine.text) && its !== name ? ` The page calls it “${its.length > 160 ? `${its.slice(0, 159)}…` : its}”.` : "";
    const got = (level, text, table) => ({ name, level, table, label: `${end(text)}${page}${src ? ` ${tail(el, src)}` : ""}`.trim() });
    if (mine) return got("A", S.chartSays({ ...mine.chart, title: mine.chart.title || headOf(el) }, mine.d), { name: `Numbers of ${name}`, ...S.chartRows(mine.chart, mine.d) });
    const on = rowsOn(drawings, ids), title = headOf(el);
    if (on) {
      const cols = [...new Set(on.rows.flatMap((r) => Object.keys(r)))], numeric = cols.filter((c) => on.rows.some((r) => typeof r[c] === "number") && on.rows.every((r) => r[c] == null || typeof r[c] === "number")), rest = cols.filter((c) => !numeric.includes(c));
      const table = { name: `Numbers of ${name}`, ...rowTable(on.rows, cols) };
      if (numeric.length === 1 && rest.length === 1) return got("B", S.chartSays({ type: on.type, title }, { labels: on.rows.map((r) => String(r[rest[0]] ?? "")), over: pretty(rest[0]), series: [{ name: pretty(numeric[0]), values: on.rows.map((r) => (typeof r[numeric[0]] === "number" ? r[numeric[0]] : null)), unit: "" }] }), table);
      return got("B", `${{ line: "Line chart", area: "Area chart", pie: "Pie chart" }[on.type] || "Chart"}${title ? `: ${title}` : ""}. ${many(on.rows.length, "row")} of ${joined(cols.map(pretty))}`, table);
    }
    const id = ids.find((i) => rowsOf(resultOf(i)).length && isRow(rowsOf(resultOf(i))[0]));
    if (id) {
      const rows = rowsOf(resultOf(id)), cols = Object.keys(rows[0]), axis = drawings.some((x) => x.querySelector(".tick, .domain"));
      return got("C", `${axis ? "Chart" : "Drawing"}${title ? `: ${title}` : ""}. Made from ${titleOf(id)}: ${many(rows.length, "row")} of ${cols.length > 6 ? `${cols.length} columns` : joined(cols.map(pretty))}`, { name: `The rows ${name} is made from`, ...rowTable(rows, cols) });
    }
    const bad = ids.map((i) => resultOf(i)).find((r) => r && r.status !== "ok");
    return got("D", `${title ? `${title}. ` : ""}${bad ? (bad.status === "loading" ? "Loading" : "Not loaded") : "A drawing without a description"}`, null);
  }

  const dress = {
    figure({ el }) { const w = figureWords(el); return [w, { role: "img", "aria-roledescription": "figure" }]; },
    box({ el }) { const src = sourceOf(el), name = labelled(el) || headOf(el) || titleOf(src); return [{ name, label: `${end(name)} ${tail(el, src)}`.trim() }, { role: "group" }]; },
    table({ el }) {
      const src = sourceOf(el), its = labelled(el) || words(el.querySelector("caption")?.textContent), name = its || headOf(el) || titleOf(src);
      return [{ name, label: its ? null : name, more: tail(el, src) }, {}];
    },
    // The drawing's loose words (its axis) are hidden, the words beside it (a legend, a note) are not.
    chart(x) {
      const beside = (n) => (n.nodeType === 3 ? n.data : n.nodeType !== 1 || x.drawings.includes(n) ? "" : Array.from(n.childNodes).map(beside).join(" "));
      const w = chartWords(x), bare = x.el.matches("svg, canvas") || (!words(beside(x.el)) && !x.el.querySelector(`${NATIVE}, [tabindex], img`));
      return [w, { role: bare ? "img" : "group", "aria-roledescription": "chart" }, bare ? [] : x.drawings.filter((d) => !d.querySelector("a[href], [tabindex]"))];
    },
  };

  let ours = new Set(), stops = new Map();        // the elements that have something of us; element -> {el, kind, name}
  function decorate() {
    clearTimeout(soonT); soonT = null;
    const root = P.root();
    if (!root) return;
    const next = new Map(), now = new Map();
    if (!off()) {
      const list = things(), changes = new Set(list.map((x) => (x.kind === "figure" ? changeOf(x.el) : null)).filter(Boolean));
      for (const x of list) {
        let got; try { got = dress[x.kind](x); } catch { continue; }
        const [w, how, hide = []] = got, role = theirs(x.el, "role"), plain = NO_ROLE.has(x.el.tagName.toUpperCase());
        const still = !!x.el.closest(".vs-stage");        // nothing in a Visual short's chapter takes the focus
        const want = { ...(still || changes.has(x.el) ? {} : { tabindex: "0" }), ...(w.label == null ? {} : { "aria-label": w.label, ...(theirs(x.el, "aria-labelledby") ? { "aria-labelledby": null } : {}) }), ...(w.more ? { "aria-description": w.more } : {}), ...(plain && (!role || role === "img" || role === "figure") ? how : {}) };
        now.set(x.el, want);
        if (want.tabindex) next.set(x.el, { ...x, name: w.name });
        for (const d of hide) now.set(d, { "aria-hidden": "true" });
      }
    }
    for (const el of ours) if (!now.has(el) && el.isConnected && el !== cell) { if (el === document.activeElement && !off()) { next.set(el, stops.get(el) || { el, kind: "box", name: "" }); now.set(el, put.get(el)); continue; } own(el, {}); }
    for (const [el, want] of now) own(el, want);
    ours = new Set(now.keys()); stops = next;
    restore();
  }
  let soonT = null;
  const soon = () => { if (!soonT) soonT = setTimeout(decorate, 60); };

  // ---------------------------------------------------------------- where you are, also when it is drawn again

  const doc = document;
  const here = () => { const a = doc.activeElement; return a && a !== doc.body && a !== doc.documentElement && a.isConnected ? a : null; };
  const reachable = () => all(P.root(), `[tabindex], ${NATIVE}`).filter((el) => visible(el) && !el.closest(".oa-ui") && el.getAttribute("tabindex") !== "-1" && !el.hasAttribute("disabled"));
  const marksOf = (el) => [el.tagName, ...["data-source", "data-field", "data-row", "data-where", "data-draw", "name", "type"].map((k) => el.getAttribute(k) || "")].join("|");
  let cell = null, cellIn = null, at = null;      // the table cell you are in, its table, and [row, column]
  function placeOf(el) {
    if (el === cell) return { ...placeOf(cellIn), cell: at };
    const m = marksOf(el);
    return { id: el.id || "", marks: m, words: words(el.textContent).slice(0, 80), n: reachable().filter((x) => marksOf(x) === m).indexOf(el) };
  }
  function findPlace(p) {
    const list = reachable(), same = list.filter((x) => marksOf(x) === p.marks), has = (x) => x && words(x.textContent).slice(0, 80) === p.words;
    return (p.id && list.find((x) => x.id === p.id)) || (has(same[p.n]) ? same[p.n] : same.find(has)) || same[p.n] || null;
  }
  // rows: whether its table's rows are drawn by now (else its last row is as near as it gets).
  function goTo(p, rows = true) {
    const el = findPlace(p);
    if (!el || (p.cell && !rows && el.tagName === "TABLE" && all(el, "tr").length <= p.cell[0])) return false;
    if (p.cell && el.tagName === "TABLE" && toCell(el, ...p.cell)) return true;
    el.focus({ preventScroll: true });
    return true;
  }
  let lost = null, want = null, last = null, wantY = 0;      // what a drawing took away; where the page before this one was; the last stop
  const scrollBack = () => { if (wantY && window.scrollY < wantY) window.scrollTo?.(0, wantY); };
  reader.beforeDraw = (el) => {
    forget(el);
    const a = here();
    if (a && a !== el && el.contains(a) && !a.closest(".oa-ui")) { lost = placeOf(a); cell = null; }
  };
  function restore() {
    if (here() || !(lost || want)) return;
    if (lost) { const p = lost; lost = null; if (goTo(p)) return; }
    if (want && goTo(want, false)) want = null;
  }
  reader.drawn = () => { if (lost) decorate(); else soon(); };
  doc.addEventListener("focusin", (e) => {
    const el = e.target;
    if (cell && el !== cell) { own(cell, {}); cell = null; }
    if (!P.root()?.contains(el) || el === P.root()) return;
    last = el; want = null;
    post({ t: "at", at: { ...placeOf(el), keys: doc.documentElement.classList.contains("oa-keys") } });
  });
  let yT = null;
  window.addEventListener("scroll", () => { clearTimeout(yT); yT = setTimeout(() => post({ t: "at", y: window.scrollY, end: window.scrollY + window.innerHeight > document.documentElement.scrollHeight - 80 }), 200); }, { passive: true });
  const byKeys = (on) => doc.documentElement.classList.toggle("oa-keys", on);
  doc.addEventListener("pointerdown", () => { byKeys(false); want = null; wantY = 0; }, true);
  doc.addEventListener("wheel", () => { wantY = 0; }, { passive: true });

  // ---------------------------------------------------------------- in and out

  function toCell(table, r, c) {
    const grid = all(table, "tr").filter((tr) => visible(tr)).map((tr) => Array.from(tr.children)), first = grid.findIndex((row) => row[0] && !row[0].closest("thead") && row.some((x) => x.tagName === "TD"));
    if (!grid.length) return false;
    if (r == null) { r = first < 0 ? 0 : first; c = 0; }
    r = Math.max(0, Math.min(r, grid.length - 1)); c = Math.max(0, Math.min(c, grid[r].length - 1));
    const el = grid[r][c];
    if (!el || (el === cell && here() === cell)) return !!el;
    const said = words(el.textContent) ? S.sayShown(words(el.textContent)) : "blank", info = tableCells.has(el) ? infoOf(el) : null;
    const top = r < first || first < 0, head = top ? "" : words(headsOf(table)[c]?.textContent), row = !top && c > 0 && (!at || at[0] !== r || cellIn !== table) ? words(grid[r][0].textContent) : "";
    const was = cell;
    cell = null;
    own(el, { tabindex: "-1", "aria-label": `${row ? `${row}, ` : ""}${head ? `${head}: ` : ""}${said}${info?.off ? `, doesn’t match its data, which says ${dataWords(info.value)}` : ""}` });
    cell = el; cellIn = table; at = [r, c];
    if (was) own(was, {});
    el.focus();
    return true;
  }
  const MOVES = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0], Home: [0, -1e6], End: [0, 1e6] };

  // The small bar, reached by key: it has the source too, which a click opens by itself.
  function openBar(el) {
    if (STATIC) return;
    bar.setAttribute("aria-label", `What to do with ${stops.get(el)?.name || "this"}`);
    P.select(el, { quiet: true, key: true });
    bar.querySelector("button")?.focus();
  }
  function closeBar() { const el = P.selected()?.el; P.select(null, { quiet: true }); return el; }

  let numbers = null;             // {box, el}
  function openNumbers(x) {
    const w = chartWords(x), t = w.table;
    if (!t || !t.rows.length) { openBar(x.el); return; }
    const make = (tag, text, attrs = {}) => { const n = doc.createElement(tag); if (text != null) n.textContent = text; for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v); return n; };
    const box = make("div", null, { class: "oa-ui oa-numbers", role: "dialog", "aria-label": t.name }), head = make("div", null, { class: "oa-numbers-h" }), wrap = make("div", null, { class: "oa-numbers-t" });
    const table = make("table", null, { tabindex: "0", "aria-label": `${t.name}${t.rows.length > MOST ? `, the first ${MOST} of ${count(t.rows.length)} rows` : ""}` }), thead = make("thead"), tbody = make("tbody"), tr = make("tr");
    t.head.forEach((h) => tr.append(make("th", h, { scope: "col" })));
    thead.append(tr);
    for (const r of t.rows.slice(0, MOST)) { const line = make("tr"); r.forEach((v, i) => line.append(i ? make("td", v) : make("th", v, { scope: "row" }))); tbody.append(line); }
    table.append(thead, tbody);
    wrap.append(table);
    head.append(make("strong", t.name));
    for (const [a, name] of [...(STATIC ? [] : [["source", "Source"], ["comment", "Comment"], ["ask", "Ask agent"]]), ["close", "Close"]]) {
      if (a === "source" && !sourceOf(x.el)) continue;
      const b = make("button", name, { type: "button" });
      b.addEventListener("click", () => { closeNumbers(); if (a !== "close") act(a, infoOf(x.el)); });
      head.append(b);
    }
    box.append(head, wrap);
    if (t.rows.length > MOST) box.append(make("p", `The first ${MOST} of ${count(t.rows.length)} rows`));
    const r = x.el.getBoundingClientRect(), wide = Math.min(Math.max(r.width, 300), window.innerWidth - 16);
    Object.assign(box.style, { width: `${wide}px`, left: `${Math.max(8, Math.min(r.left, window.innerWidth - wide - 8)) + window.scrollX}px`, top: `${Math.max(8, r.top) + window.scrollY}px` });
    doc.body.append(box);
    numbers = { box, el: x.el };
    table.focus();
  }
  function closeNumbers({ back = true } = {}) { const n = numbers; if (!n) return; numbers = null; n.box.remove(); if (back) (n.el.isConnected ? n.el : last)?.focus(); }
  const act = (action, info) => { if (action === "source") post({ t: "pick", key: true, info }); else post({ t: "bar", action, key: true, info: { ...info, rect: P.rectOf(last || P.root()) } }); };
  function goIn(el) { const x = stops.get(el); if (x.kind === "table") toCell(el); else if (x.kind === "chart") openNumbers(things().find((y) => y.el === el) || x); else openBar(el); }

  // ---------------------------------------------------------------- keys: the dashboard's own list (viewer/keys.js), as the app page sends it

  let keys = INIT.keys || { list: [], mac: false };
  // the same reading of a press as isKey in keys.js, for the keys a dashboard has
  function hit(k, e) {
    const key = String(e.key), code = e.code || "", foreign = /[^\x00-\x7f]/.test(key);
    if (k.ctrl ? !e.ctrlKey || e.metaKey : k.mod ? (keys.mac ? !e.metaKey || e.ctrlKey : !e.ctrlKey || e.metaKey) : e.metaKey || e.ctrlKey) return false;
    if (k.alt !== !!e.altKey) return false;
    if (k.base === "/") return key === "/" || (code === "Slash" && !e.shiftKey && foreign);
    if (["?", "@", ":", "#"].includes(k.base)) return key === k.base;      // signs come with or without Shift
    if (k.shift !== !!e.shiftKey) return false;
    if (k.base === ".") return key === "." || code === "Period";
    if (/^[a-z]$/.test(k.keys[0])) return key.toLowerCase() === k.keys[0] || ((e.altKey || foreign) && code === `Key${k.keys[0].toUpperCase()}`);
    return k.keys.includes(key);
  }
  const PAGES = ["area", "areaBack", "find", "search", "help", "full", "print", "save", "toolbar"], TOOLS = ["undo", "redo", "select", "pencil", "sources", "comment"];
  const TEXT = "input:not([type=checkbox]):not([type=radio]):not([type=button]):not([type=submit]):not([type=range]), textarea, select, .oa-edit, [contenteditable=true]";
  // the words typed in since they got the focus (their own ⌘Z takes that back)
  let typedIn = null;
  doc.addEventListener("input", (e) => { typedIn = e.target.closest?.(TEXT) || null; }, true);
  doc.addEventListener("focusin", (e) => { if (e.target.closest?.(TEXT) !== typedIn) typedIn = null; }, true);
  const tell = (e) => { e.preventDefault(); post({ t: "key", key: e.key, code: e.code || "", meta: !!e.metaKey, ctrl: !!e.ctrlKey, alt: !!e.altKey, shift: !!e.shiftKey }); };
  doc.addEventListener("keydown", (e) => {
    if (e.isComposing || e.defaultPrevented) return;
    const t = e.target, typing = !!t.closest?.(TEXT), is = new Set(keys.list.filter(([, ...ks]) => ks.some((k) => hit(k, e))).map(([id]) => id));
    const stop = stops.has(t) && t.getAttribute("tabindex") === "0", plain = !e.metaKey && !e.ctrlKey && !e.altKey;
    byKeys(true);
    if (!["Shift", "Meta", "Control", "Alt"].includes(e.key)) wantY = 0;
    if (e.key === "Escape") {
      if (numbers && numbers.box.contains(t)) { e.preventDefault(); closeNumbers(); return; }
      if (bar.contains(t)) { e.preventDefault(); closeBar()?.focus(); return; }
      if (t === cell) { e.preventDefault(); const table = cellIn; table.focus(); return; }
      if (P.selected()) { P.select(null); e.preventDefault(); }
      post({ t: "key", key: "Escape" });
      return;
    }
    // Tab goes on from what the bar, or the table of numbers, belongs to.
    if (e.key === "Tab" && plain) {
      if (bar.contains(t)) { closeBar()?.focus(); return; }
      if (t === cell && !numbers) { const table = cellIn; if (e.shiftKey) e.preventDefault(); table.focus(); return; }
      if (numbers && numbers.box.contains(t)) {
        const list = all(numbers.box, "button, table"), i = list.indexOf(t === cell ? cellIn : t);
        if (e.shiftKey ? i <= 0 : i === list.length - 1) { closeNumbers(); if (e.shiftKey) e.preventDefault(); } else if (t === cell && e.shiftKey) { e.preventDefault(); cellIn.focus(); }
        return;
      }
    }
    if (MOVES[e.key] && plain && !e.shiftKey) {
      const go = MOVES[e.key];
      if (t === cell) { e.preventDefault(); toCell(cellIn, at[0] + go[0], at[1] + go[1]); return; }
      if (numbers && t.tagName === "TABLE" && numbers.box.contains(t)) { e.preventDefault(); toCell(t); return; }
      if (bar.contains(t)) {
        const bs = all(bar, "button"), d = go[0] || go[1];
        e.preventDefault();
        bs[d < -1 ? 0 : d > 1 ? bs.length - 1 : (bs.indexOf(t) + d + bs.length) % bs.length].focus();
        return;
      }
    }
    if (e.key === "Enter" && plain && !e.shiftKey && (stop || (t === cell && tableCells.has(t)))) { e.preventDefault(); if (stop) goIn(t); else openBar(t); return; }
    if (STATIC) return;
    // ⇧F10 or the menu key on a part gone to: its menu (Show as, Full width, Move, Comment), as a right-click gives
    if ((is.has("menu") || e.key === "ContextMenu") && !typing && stop) { e.preventDefault(); act("menu", infoOf(t)); return; }
    if (PAGES.some((id) => is.has(id))) { tell(e); return; }
    // ⌘Z in words nothing was typed in since they got the focus (the page drawn again after an Undo leaves the focus in
    // them): the browser has nothing to take back there, so it is the page's Undo, as it is outside them.
    if (typing && (is.has("undo") || is.has("redo")) && t.closest?.(".oa-edit") && typedIn !== t.closest(TEXT)) { tell(e); return; }
    if (typing || !TOOLS.some((id) => is.has(id))) return;
    const on = P.selected()?.el || (stop || t === cell ? t : null);
    if (is.has("comment") && on) { e.preventDefault(); act("comment", infoOf(on)); } else tell(e);
  });

  // ---------------------------------------------------------------- what changed, said once when the page has settled

  const FIELD = "input, select, textarea, button, [role=radio], [role=checkbox], [role=switch], [role=slider]";
  function fieldName(el) {
    const a = labelled(el); if (a) return a;
    const l = (el.id && all(P.root(), "label").find((x) => x.getAttribute("for") === el.id)) || el.closest("label");
    return (l ? words(Array.from(l.childNodes).filter((c) => c !== el && !c.contains(el)).map((c) => c.textContent).join(" ")) : "").replace(/:$/, "") || words(el.getAttribute("title") || el.getAttribute("placeholder"));
  }
  let chose = null, again = null, seen = null, offs = 0;
  const failed = new Set();
  reader.chose = (names, reset) => {
    if (reset) { chose = { text: "Filters cleared." }; return; }
    const a = here(), el = a && a !== doc.body && a.closest(FIELD), vals = P.params();
    let name = "", value = "";
    if (el && P.root().contains(el)) {
      const pressed = el.tagName === "BUTTON" || el.getAttribute("role") === "radio", group = pressed || el.type === "radio" ? el.closest("[role=group], [role=radiogroup], [role=toolbar], fieldset") : null;
      name = group ? labelled(group) || words(group.querySelector("legend")?.textContent) : pressed ? "" : fieldName(el);
      value = pressed ? words(el.textContent) || labelled(el) : el.type === "radio" ? fieldName(el) : el.type === "checkbox" ? (el.checked ? "on" : "off") : el.tagName === "SELECT" ? words((el.selectedOptions && el.selectedOptions[0] || all(el, "option").find((o) => o.value === el.value))?.textContent) : words(el.value);
    }
    if (names.length === 1 && !/^(pick|param|p|f|filter)\d*$/i.test(names[0])) {
      name ||= pretty(names[0]).replace(/^./, (c) => c.toUpperCase());
      const v = vals[names[0]];
      value ||= v == null || v === "" || (Array.isArray(v) && !v.length) ? "all" : [].concat(v).join(", ");
    }
    chose = { text: name && value ? `${end(`${name}: ${value}`)}` : "", names };
  };
  // "4 of 8 rows", only of a calc that reads the filters and lets through the very rows of what it reads.
  const lets = new WeakSet();     // calcs that were seen to
  function rowsLeft(names) {
    const got = new Map();
    for (const [id, c] of calcs) {
      const r = c.filters == null ? null : resultOf(id);
      if (!r || r.status !== "ok" || !Array.isArray(r.data)) continue;
      for (const i of c.inputs) {
        const was = resultOf(i), rows = rowsOf(was), set = new Set(rows);
        if (!rows.length || !isRow(rows[0]) || !(r.data.length ? r.data.every((x) => set.has(x)) && new Set(r.data).size === r.data.length : lets.has(c))) continue;
        lets.add(c);
        const before = got.get(i);
        got.delete(i);
        got.set(id, { title: titleOf(id), n: r.data.length, of: before ? before.of : rows.length, cut: before ? before.cut : was.truncated });
        break;
      }
    }
    const list = [...got.values()], say = (x) => `${count(x.n)} of ${x.cut ? "at least " : ""}${many(x.of, "row")}`;
    if (new Set(list.map(say)).size === 1) return `${say(list[0])}.`;
    if (list.length) return list.length > 3 ? "" : `${list.map((x) => `${x.title}: ${say(x)}`).join("; ")}.`;
    const ran = Object.entries(INIT.filters || {}).filter(([id, f]) => f.some((n) => !names || names.includes(n)) && results.get(id)?.status === "ok" && Array.isArray(results.get(id).data));
    if (ran.length !== 1) return "";
    const r = results.get(ran[0][0]);
    return `${r.truncated ? "At least " : ""}${r.data.length ? many(r.data.length, "row") : "No rows"}.`;
  }
  // what the page's figures say, and its drawings and tables, to tell afterwards how many are other ones
  function look() {
    const figures = new Map(), rest = new Map(), nth = new Map();
    for (const x of things()) { const m = marksOf(x.el), n = (nth.get(m) || 0) + 1; nth.set(m, n); if (x.kind === "figure") figures.set(`${m} ${n}`, shownOf(x.el)); else rest.set(`${m} ${n}`, x.kind === "chart" ? chartWords(x).label : shownOf(x.el)); }
    return { figures, rest };
  }
  const others = (a, b) => [...a].filter(([k, v]) => b.has(k) && b.get(k) !== v).length;
  function againWords() {
    if (!again?.why || !again.was) return "";
    const now = look(), n = others(again.was.figures, now.figures), more = others(again.was.rest, now.rest);
    if (again.why === "asked") return `Numbers loaded again, ${n ? `${count(n)} changed` : more ? "a chart or table changed" : "nothing changed"}.`;
    return n || more ? `${again.why === "timer" ? "Numbers loaded again, " : ""}${n ? (again.why === "timer" ? `${count(n)} changed` : `${many(n, "number")} changed`) : `${again.why === "timer" ? "a" : "A"} chart or table changed`}.` : "";
  }
  reader.settled = () => {
    decorate();
    scrollBack(); wantY = 0;
    if (want && !here()) goTo(want);
    const asked = again?.why === "asked", bad = Object.keys(datasets).filter((id) => { const r = results.get(id); return r && r.status === "error"; });
    const news = bad.filter((id) => asked || !failed.has(id)), back = [...failed].filter((id) => results.get(id)?.status === "ok");
    failed.clear(); for (const id of bad) failed.add(id);
    const out = [];
    if (chose) out.push(chose.text, rowsLeft(chose.names));
    out.push(againWords());
    for (const id of news.slice(0, 2)) out.push(end(`${titleOf(id)} didn’t load${results.get(id).message ? `: ${results.get(id).message}` : ""}`));
    if (news.length > 2) out.push(`${count(news.length - 2)} more didn’t load.`);
    if (back.length) out.push(`${joined(back.map(titleOf))} ${back.length === 1 ? "loads" : "load"} again.`);
    const wrong = all(doc, "[data-oa-wrong]").length;
    if (wrong && wrong !== offs) out.push(`${count(wrong)} ${wrong === 1 ? "number doesn’t match its" : "numbers don’t match their"} data.`);
    offs = wrong; chose = null;
    if (again?.why) again = null;
    const text = out.filter(Boolean).join(" ");
    if (!text) return;
    if (!STATIC) post({ t: "settled", text });
    else live.textContent = text;
  };
  // A downloaded copy has no app page to speak for it.
  const live = doc.createElement("div");
  live.className = "oa-ui oa-say";
  live.setAttribute("role", "status");

  // ---------------------------------------------------------------- what the check tells an agent: hints, the check passes with them

  const inWords = /\p{L}{2,}|[+\-−–▲▼△▽↑↓↗↘()]/u, WAY = /\b(up|down|more|less|higher|lower|over|under|above|below|better|worse|late|behind|ahead|short|growth|decline|gain|loss)\b|[▲▼△▽↑↓↗↘]/i;
  reader.hints = () => {
    const out = [], root = P.root(), add = (el, what) => out.push({ what, where: whereOf(el) });
    if (!root || off()) return out;
    const list = things();
    for (const x of list) {
      if (x.kind !== "chart") continue;
      const mine = [x.el, ...all(x.el, "*")].map((n) => told.get(n)).filter(Boolean), bad = mine.find((m) => m.bad);
      if (bad) { add(x.el, bad.bad); continue; }
      if (!mine.length && !x.drawings.some((s) => s.closest("[data-oa-says]"))) { add(x.el, "this drawing doesn't say what it shows to whoever can't see it: call dash.describe(el, {type, title}, {labels, series, over}) with the rows it draws"); continue; }
      const ids = depsOf(x.el), has = new Set(ids.flatMap((id) => rowsOf(resultOf(id))).flatMap((r) => Object.values(r || {})).filter((v) => v != null && v !== "").map(Number).filter(Number.isFinite).map((n) => n.toPrecision(9)));
      const nums = mine.filter((m) => m.chart.type !== "pie").flatMap((m) => m.d.series.flatMap((s) => s.values)), odd = nums.filter((v) => typeof v === "number" && Number.isFinite(v) && !has.has(v.toPrecision(9)));
      if (has.size && odd.length) add(x.el, `${odd.length} of the numbers given to dash.describe (like ${odd[0]}) ${odd.length === 1 ? "is" : "are"} in no row of ${ids.slice(0, 3).join(", ")}: work them out in a calc and draw its rows, so they can be checked`);
      if (nums.some((v) => typeof v === "string" && v)) add(x.el, "dash.describe was given text where a number belongs: it counts as empty");
    }
    for (const el of all(root, "input, select, textarea")) if (visible(el) && !["hidden", "button", "submit", "reset"].includes(el.getAttribute("type")) && !fieldName(el)) add(el, `a ${el.tagName === "SELECT" ? "picker" : "field"} without a name: give it a <label> or an aria-label`);
    const probe = doc.createElement("i"), paint = (c) => { probe.style.color = `var(${c})`; return getComputedStyle(probe).color; };
    probe.className = "oa-ui";
    doc.body.append(probe);
    const good = paint("--color-ok"), low = paint("--color-bad");
    if (good && low && good !== low) for (const x of list) {
      if (x.kind !== "figure" || out.length > 20) continue;
      const c = getComputedStyle(x.el).color, t = shownOf(x.el);
      if ((c === good || c === low) && /\d/.test(t) && !inWords.test(t) && !WAY.test(shownOf(x.el.parentElement))) add(x.el, `only its colour says that "${t.slice(0, 40)}" is ${c === good ? "good" : "bad"}: put a sign or a word beside it`);
    }
    probe.remove();
    return out;
  };

  // ---------------------------------------------------------------- the app page, and the start

  // Into the dashboard: where you were in it; or (swap) at the place you had in the page that stood here before.
  function comeIn(m) {
    byKeys(!m.swap || !!m.at?.keys);
    closeNumbers({ back: false });
    if (P.selected()) P.select(null, { quiet: true });
    if (m.y) { wantY = m.y; scrollBack(); }
    if (m.swap && !m.at) return;
    if (m.at) { if (!goTo(m.at, false)) { want = m.at; setTimeout(() => { want = null; }, 8000); } return; }
    const to = last && last.isConnected && visible(last) ? last : reachable()[0];
    if (to) to.focus(); else { const r = P.root(); r.setAttribute("tabindex", "-1"); r.focus(); }
  }
  reader.message = (m) => {
    if (m.t === "keys") keys = m;
    else if (m.t === "focus") { if (!stops.size) decorate(); comeIn(m); }
    else if (m.t === "again") { if (m.why) { again = { ...(again || {}), why: m.why }; P.settleSoon(); } else if (!again) again = { was: look() }; }
    else if (m.t === "scroll") { wantY = m.y; scrollBack(); }
    else if (m.t === "threads") soon();
  };
  reader.mode = () => { closeNumbers({ back: false }); decorate(); };
  reader.start = () => { if (STATIC) doc.body.append(live); };
})();
