// OpenRender dashboards: the runtime inside the page's sandboxed frame. The app page (viewer/dash.js) builds the
// frame: this file and viewer/dash-d3.js in its head, the dashboard's HTML in <div id="dash-root">, and
// window.__DASH with what the page needs to start. Data comes from the app page by postMessage; the frame never
// fetches from the server itself.
//
// The page's scripts get, as on Claude:
//   dash.data(id)                 {status: ok | loading | error | missing, data, columns, message, refreshing, truncated, meta}
//   dash.onData(fn)               runs before the drawings on every load
//   dash.calc(id, {inputs, fn, title, description})     a worked-out value, listed in Sources with its code
//   dash.loader(id, {description, fn})                  makes rows of an answer that isn't rows
//   dash.draw(name, fn | {mount, update, unmount})      fills each data-draw="name"; reruns on data, filters, the
//                                                       page's width and the element's own width
//   dash.colors                   the look's chart colours as var(--…) strings
//   dash.refresh(id), dash.params(), dash.setParams({}), dash.resetParams(), dash.setLink(name)
//   claude.use("db") and claude.use("user"): db.collection(path).add(row), db.doc(path).set(row) | update | delete,
//                                user.id()
// The runtime also marks cells of marked tables, sets data-dash-source-state on marks and the dash-skeleton class's
// end, lets a person pick a figure, a cell or a chart (Sources), edit the words in place (the pencil), and reports
// back how the page ran: check, runs and page.

(function () {
  "use strict";
  const INIT = window.__DASH || {};
  const STATIC = !!INIT.static;
  const parentWin = window.parent !== window ? window.parent : null;
  const post = (msg) => { if (parentWin && !STATIC) try { parentWin.postMessage({ oa: "dash", ...msg }, "*"); } catch {} };
  const datasets = INIT.datasets || {};
  const defaults = INIT.defaults || {};
  let setVals = { ...(INIT.params || {}) };

  // ---------------------------------------------------------------- data

  const raws = new Map();      // dataset id -> what the server answered
  const results = new Map();   // dataset id -> what dash.data gives
  const requested = new Set();
  const calcs = new Map();     // id -> {inputs, fn, title, description, key, cache}
  const loaders = new Map();   // id -> {fn, description}
  const loading = new Set();   // loaders running
  const loaderRun = new Map(); // dataset id -> the number of its latest answer or loader run: an older run's rows are dropped
  const errors = [];           // {what, where, by}: by is what threw, when it can run again
  let tracking = null;
  let reading = null;          // what the running calc reads beyond its inputs: {filters, ids}
  // What threw is a problem until it runs again without throwing.
  const threw = (by, what, where) => { errors.push({ what, where, by }); };
  const ranAgain = (by) => { for (let i = errors.length - 1; i >= 0; i--) if (errors[i].by === by) errors.splice(i, 1); };
  const loadingResult = () => ({ status: "loading", data: [], columns: [], message: null, refreshing: false, truncated: false });

  function request(id) {
    if (requested.has(id) || !datasets[id]) return;
    requested.add(id);
    if (STATIC) { const r = (INIT.results || {})[id]; if (r && !held.has(id)) receive(id, r, drawing); return; }
    queueNeed(id);
  }
  let needQ = null;
  function queueNeed(id) {
    if (!needQ) { needQ = new Set(); Promise.resolve().then(() => { const ids = [...needQ]; needQ = null; post({ t: "need", ids }); }); }
    needQ.add(id);
  }

  function toResult(raw, prev) {
    if (!raw) return loadingResult();
    if (raw.status === "loading") return prev && prev.status === "ok" ? { ...prev, refreshing: true } : loadingResult();
    if (raw.status !== "ok") {
      const base = { status: raw.status === "refused" ? "error" : raw.status || "error", data: [], columns: [], message: raw.message || "didn't load", refreshing: false, truncated: false };
      if (prev && prev.status === "ok") return { ...prev, status: base.status, message: base.message, stale: true, refreshing: false };
      return base;
    }
    const rows = Array.isArray(raw.rows) ? raw.rows : [];
    return { status: "ok", data: rows, columns: raw.columns || (rows[0] ? Object.keys(rows[0]) : []), message: raw.message || null, refreshing: false, truncated: !!raw.truncated, meta: raw.meta || null, ...(raw.value !== undefined && !rows.length ? { value: raw.value } : {}) };
  }

  function receive(id, raw, quiet = false) {
    raws.set(id, raw);
    loaderRun.set(id, (loaderRun.get(id) || 0) + 1);   // a loader still working on an older answer is too late
    loading.delete(id);
    if (loaders.has(id) && raw && raw.status === "ok") runLoader(id);
    else results.set(id, toResult(raw, results.get(id)));
    if (!quiet) changed(id);
  }

  // A loader turns an answer that isn't rows into rows.
  const readers = {
    sheet: async (answer) => {
      const grid = Array.isArray(answer) ? answer : Array.isArray(answer?.values) ? answer.values : Array.isArray(answer?.rows) ? answer.rows : null;
      if (!grid || !grid.length) return { data: [], columns: [], truncated: false, meta: [] };
      if (!Array.isArray(grid[0])) return { data: grid, columns: Object.keys(grid[0] || {}), truncated: false, meta: [] };
      const columns = grid[0].map((h, i) => String(h ?? "").trim() || `column${i + 1}`);
      return { data: grid.slice(1).map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i] ?? null]))), columns, truncated: false, meta: [] };
    },
  };
  for (const k of ["bigquery", "governed", "snowflake", "databricks"]) readers[k] = async () => { throw new Error(`read.${k} isn't available in OpenRender`); };
  function runLoader(id) {
    const L = loaders.get(id), raw = raws.get(id);
    if (!L || !raw) return;
    const prev = results.get(id);
    results.set(id, prev && prev.status === "ok" ? { ...prev, refreshing: true } : loadingResult());
    loading.add(id);
    const run = (loaderRun.get(id) || 0) + 1, latest = () => loaderRun.get(id) === run, by = `loader ${id}`;
    loaderRun.set(id, run);
    const answer = raw.value !== undefined && !(raw.rows && raw.rows.length) ? raw.value : raw.rows;
    Promise.resolve().then(() => L.fn({ answer, items: [answer], args: {}, read: readers, call: async () => { throw new Error("call isn't available in OpenRender: a source makes one request"); } }))
      .then((out) => {
        if (!latest()) return;
        let rows, columns, truncated = false, meta = null;
        if (Array.isArray(out)) rows = out;
        else if (out && Array.isArray(out.rows)) ({ rows, columns, truncated, meta } = out);
        else if (out && "data" in out) { rows = Array.isArray(out.data) ? out.data : out.data; columns = out.columns; truncated = !!out.truncated; meta = out.meta || null; }
        else throw new Error("a loader returns rows, {columns, rows} or {data, columns}");
        ranAgain(by);
        results.set(id, { status: "ok", data: rows, columns: columns || (Array.isArray(rows) && rows[0] && typeof rows[0] === "object" ? Object.keys(rows[0]) : []), message: null, refreshing: false, truncated: !!truncated || !!raw.truncated, meta });
      })
      .catch((e) => {
        if (!latest()) return;
        ranAgain(by);
        results.set(id, { status: "error", data: [], columns: [], message: e && e.message ? e.message : String(e), refreshing: false, truncated: false });
        threw(by, `the loader of ${id} threw: ${e && e.message ? e.message : e}`, withLine(`dash.loader('${id}')`, e));
      })
      .finally(() => { if (latest()) { loading.delete(id); changed(id); } });
  }

  // An answer that isn't rows is a value: for a loader, or read by the page itself. One nobody reads is said in the check.
  const valueRead = new Set();
  function watchValue(id, r) {
    if (!r || r.value === undefined) return r;
    const v = r.value;
    return Object.defineProperty({ ...r }, "value", { enumerable: true, get() { valueRead.add(id); return v; } });
  }
  function data(id) {
    id = String(id);
    if (reading) reading.ids.add(id);
    if (calcs.has(id)) { if (tracking) tracking.add(id); return calcResult(id); }
    if (!datasets[id]) return { status: "missing", data: [], columns: [], message: `no source ${id}`, refreshing: false, truncated: false };
    if (tracking) tracking.add(id);
    request(id);
    return watchValue(id, results.get(id)) || loadingResult();
  }

  // A calc's value, worked out again when an input changed, or something else its fn read: the filters, or a source it
  // doesn't name in its inputs.
  const filterKey = () => JSON.stringify({ ...defaults, ...setVals });
  const sameRead = ([i, was]) => { const r = data(i); return r.status === was.status && (r.status !== "ok" || Object.is(r.data, was.data)); };
  function calcResult(id) {
    const c = calcs.get(id), by = `calc ${id}`;
    const bad = (message) => ({ status: "error", data: null, columns: [], message, refreshing: false, truncated: false });
    if (c.busy) return bad(`${id} depends on itself`);
    const outer = reading;
    c.busy = true;
    reading = null;
    try {
      const ins = c.inputs.map((i) => data(i));
      const off = ins.findIndex((r) => r.status === "error" || r.status === "missing");
      if (off >= 0) { ranAgain(by); return bad(`${c.inputs[off]} didn't load${ins[off].message ? `: ${ins[off].message}` : ""}`); }
      if (ins.some((r) => r.status !== "ok")) return { status: "loading", data: null, columns: [], message: null, refreshing: false, truncated: false };
      const key = ins.map((r) => r.data);
      const same = c.key && c.key.length === key.length && c.key.every((v, i) => Object.is(v, key[i])) && (c.filters === null || c.filters === filterKey()) && c.reads.every(sameRead);
      if (!same) {
        ranAgain(by);
        reading = { filters: false, ids: new Set() };
        try {
          const v = c.fn(...key);
          c.cache = { status: "ok", data: v, columns: Array.isArray(v) && v[0] && typeof v[0] === "object" ? Object.keys(v[0]) : [], message: null };
        } catch (e) {
          c.cache = bad(e && e.message ? e.message : String(e));
          threw(by, `the calc ${id} threw: ${c.cache.message}`, withLine(`dash.calc('${id}')`, e));
        }
        const read = reading;
        reading = null;
        c.key = key;
        c.filters = read.filters ? filterKey() : null;
        c.reads = [...read.ids].map((i) => { const r = data(i); return [i, { status: r.status, data: r.data }]; });
      }
      // rows on their way again, or cut, are so for what is worked out from them too
      return c.cache.status === "ok" ? { ...c.cache, refreshing: ins.some((r) => !!r.refreshing), truncated: ins.some((r) => !!r.truncated) } : c.cache;
    } finally { reading = outer; c.busy = false; }
  }

  // ---------------------------------------------------------------- drawings

  const draws = new Map();     // name -> {spec, els: Map(el -> {made, mounted, deps, width})}
  const onDataFns = [];
  let started = false, flushing = false, drawing = false, pendingAll = false;
  let selfRuns = 0;            // reruns in a row that the drawings asked for themselves
  const pendingIds = new Set(), pendingNames = new Set();

  function changed(id) { pendingIds.add(id); schedule(); }
  function schedule() {
    if (!started || flushing) { if (flushing) again = true; return; }
    if (scheduled) return;
    scheduled = true;
    setTimeout(flush, 0);
  }
  let scheduled = false, again = false;

  function depsHit(deps, ids) {
    for (const d of deps) {
      if (ids.has(d)) return true;
      if (calcs.has(d) && calcHit(d, ids, new Set())) return true;
    }
    return false;
  }
  function calcHit(id, ids, seen) {
    if (seen.has(id)) return false;
    seen.add(id);
    for (const i of calcs.get(id).inputs) { if (ids.has(i)) return true; if (calcs.has(i) && calcHit(i, ids, seen)) return true; }
    return false;
  }

  function drawEls(name) {
    return Array.from(document.querySelectorAll(`#dash-root [data-draw="${cssEsc(name)}"]`)).filter((el) => !el.parentElement.closest("[data-draw]") && !el.closest("[hidden], [data-oa-off]"));
  }

  function runDraw(name, el, entry) {
    const d = draws.get(name);
    tracking = new Set();
    ranAgain(entry);
    try {
      if (typeof d.spec === "function") d.spec(el);
      else {
        if (!entry.mounted) { el.replaceChildren(); entry.made = d.spec.mount ? d.spec.mount(el) : undefined; entry.mounted = true; }
        if (d.spec.update) d.spec.update(el, entry.made);
      }
    } catch (e) {
      threw(entry, `the drawing ${name} threw: ${e && e.message ? e.message : e}`, withLine(whereOf(el), e));
      if (typeof d.spec === "object" && entry.mounted) { try { d.spec.unmount && d.spec.unmount(el, entry.made); } catch {} entry.mounted = false; }
    } finally {
      entry.deps = tracking;
      tracking = null;
      entry.width = el.clientWidth;
    }
  }

  const ro = typeof ResizeObserver === "function" ? new ResizeObserver((list) => {
    for (const r of list) {
      const el = r.target;
      const name = el.getAttribute("data-draw");
      const entry = draws.get(name)?.els.get(el);
      if (entry && entry.width !== el.clientWidth) { pendingNames.add(name); schedule(); }
    }
  }) : null;

  function flush() {
    scheduled = false;
    if (!started) return;
    flushing = true;
    again = false;
    try {
      const anyData = pendingAll || pendingIds.size > 0;
      if (anyData) for (const fn of onDataFns) { ranAgain(fn); try { fn(); } catch (e) { threw(fn, `dash.onData threw: ${e && e.message ? e.message : e}`, withLine("dash.onData", e)); } }
      // What this run draws for. A filter set, or a drawing asked for, from inside a drawing waits for the next run.
      const all = pendingAll, ids = new Set(pendingIds), names = new Set(pendingNames);
      pendingIds.clear(); pendingNames.clear(); pendingAll = false;
      drawing = true;
      for (const [name, d] of draws) {
        const els = drawEls(name);
        const live = new Set(els);
        for (const [el, entry] of d.els) if (!live.has(el) || !el.isConnected) {
          if (typeof d.spec === "object" && entry.mounted) try { d.spec.unmount && d.spec.unmount(el, entry.made); } catch {}
          d.els.delete(el);
          ranAgain(entry);
          ro && ro.unobserve(el);
        }
        for (const el of els) {
          let entry = d.els.get(el);
          const fresh = !entry;
          if (fresh) { entry = { made: undefined, mounted: false, deps: new Set(), width: -1 }; d.els.set(el, entry); ro && ro.observe(el); }
          if (fresh || all || names.has(name) || depsHit(entry.deps, ids)) runDraw(name, el, entry);
        }
      }
      drawing = false;
      afterDraw();
    } finally { flushing = drawing = false; }
    selfRuns = pendingAll || pendingNames.size ? selfRuns + 1 : 0;
    ranAgain(draws);
    if (selfRuns > 20) { threw(draws, "the drawings keep changing the filters or asking each other to draw, and were stopped", "the page's drawings"); pendingAll = again = false; pendingNames.clear(); selfRuns = 0; }
    if (again) schedule();
    settleSoon();
  }

  // Under hidden nothing loads and nothing draws; when hidden comes off, its drawings run.
  const mo = new MutationObserver((list) => {
    for (const m of list) if (m.type === "attributes" && m.attributeName === "hidden" && !m.target.hasAttribute("hidden")) { pendingAll = true; schedule(); return; }
  });

  function rerunAll() { pendingAll = true; schedule(); }

  // ---------------------------------------------------------------- marks: tables, states, skeletons

  const cssEsc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/["\\]/g, "\\$&"));
  const rootEl = () => document.getElementById("dash-root");
  const visible = (el) => !el.closest("[hidden], [data-oa-off]");
  const sourceOf = (el) => el.getAttribute("data-source");

  function whereOf(el) {
    const parts = [];
    const dd = el.closest && el.closest("[data-draw]");
    if (dd) parts.push(`data-draw="${dd.getAttribute("data-draw")}"`);
    const idEl = el.closest && el.closest("[id]:not(#dash-root)");
    if (idEl) parts.push(`#${idEl.id}`);
    return parts.join(" in ") || "the page";
  }

  function rowsOf(r) { return r && r.status === "ok" ? (Array.isArray(r.data) ? r.data : r.data && typeof r.data === "object" ? [r.data] : []) : []; }
  function rowIndex(el, rows) {
    const where = el.getAttribute("data-where"), row = el.getAttribute("data-row");
    if (row != null && row !== "") { const i = Number(row); return Number.isInteger(i) && i >= 0 && i < rows.length ? i : -1; }
    if (where) {
      const conds = where.split(/[;&]/).map((p) => { const k = p.indexOf("="); return k > 0 ? [p.slice(0, k).trim(), decodeURIComponent(p.slice(k + 1).trim())] : null; }).filter(Boolean);
      return rows.findIndex((r) => conds.every(([c, v]) => String(r[c] ?? "") === v));
    }
    return rows.length === 1 ? 0 : -1;
  }
  const isFigure = (el) => el.hasAttribute("data-field") || (!["TABLE", "TBODY", "THEAD", "TR", "UL", "OL", "SELECT", "svg"].includes(el.tagName) && !el.querySelector("svg, canvas, table, div, p, li, tr"));

  // A marked table's cells: each <td> under a <th data-field> in a row whose key matches one row of the data.
  const tableCells = new WeakMap();   // td -> {source, field, row, key}
  function markTables() {
    for (const t of document.querySelectorAll("#dash-root table[data-source]")) {
      if (!visible(t)) continue;
      const src = sourceOf(t);
      const keyCols = (t.getAttribute("data-row-key") || "").split(",").map((s) => s.trim()).filter(Boolean);
      const heads = Array.from(t.querySelectorAll("thead th, tr:first-child th"));
      const fields = heads.map((th) => ({ field: th.getAttribute("data-field"), source: th.getAttribute("data-source") || src }));
      const base = rowsOf(data(src));
      for (const tr of t.querySelectorAll("tbody tr")) {
        const cells = Array.from(tr.children);
        let key;
        if (tr.hasAttribute("data-key")) key = tr.getAttribute("data-key").split(",").map((s) => decodeURIComponent(s));
        else key = keyCols.map((k) => { const i = fields.findIndex((f) => f.field === k); return i >= 0 && cells[i] ? cells[i].textContent.trim() : null; });
        const match = (rows) => keyCols.length ? rows.findIndex((r) => keyCols.every((k, j) => key[j] != null && String(r[k] ?? "") === key[j])) : -1;
        cells.forEach((td, i) => {
          const f = fields[i];
          if (!f || !f.field || td.tagName !== "TD") { td.removeAttribute("data-oa-field"); return; }
          const rows = f.source === src ? base : rowsOf(data(f.source));
          const idx = match(rows);
          if (idx < 0) { td.removeAttribute("data-oa-field"); tableCells.delete(td); return; }
          td.setAttribute("data-oa-field", f.field);
          tableCells.set(td, { source: f.source, field: f.field, row: idx, key });
        });
      }
    }
  }

  let firstLoadsOver = false;
  function afterDraw() {
    markTables();
    const root = rootEl();
    if (!root) return;
    let anyLoading = false, anyError = false;
    for (const id of requested) { const r = results.get(id); if (!r || r.status === "loading") anyLoading = true; else if (r.status === "error") anyError = true; }
    if (loading.size) anyLoading = true;
    if (anyLoading) root.setAttribute("data-dash-state", "loading"); else if (anyError) root.setAttribute("data-dash-state", "error"); else root.removeAttribute("data-dash-state");
    if (!anyLoading) firstLoadsOver = true;
    for (const el of root.querySelectorAll("[data-source]")) {
      const src = sourceOf(el);
      if (!visible(el)) continue;
      const known = datasets[src] || calcs.has(src);
      if (known && !requested.has(src) && datasets[src]) request(src);
      const r = known ? (calcs.has(src) ? calcResult(src) : results.get(src)) : null;
      let state = null;
      if (r) {
        if (r.status === "loading") state = "loading";
        else if (r.refreshing) state = "refreshing";
        else if (r.stale) state = "stale";
        else if (r.status === "error") state = "error";
        else if (r.status === "ok" && Array.isArray(r.data) && !r.data.length) state = "empty";
      }
      if (state) el.setAttribute("data-dash-source-state", state); else el.removeAttribute("data-dash-source-state");
      if (el.classList.contains("dash-skeleton") && firstLoadsOver && r && r.status !== "loading" && !r.refreshing) {
        const txt = el.textContent.trim();
        if (el.children.length || (txt && txt !== "—")) el.classList.remove("dash-skeleton");
      }
      el.classList.toggle("oa-fig", isFigure(el));
      el.classList.toggle("oa-box", !isFigure(el));
    }
    for (const td of root.querySelectorAll("td[data-oa-field]")) td.classList.add("oa-cell");
    placeSel();
    if (mode === "pencil") markEditable();
  }

  // ---------------------------------------------------------------- params and links

  const okValue = (v) => v === null || ["string", "number", "boolean"].includes(typeof v) && (typeof v !== "string" || !/[\n\r]/.test(v));
  // Lists are copied both ways: the page may change the one it got without changing the filter.
  const copyOf = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v.slice() : v]));
  function params() { if (reading) reading.filters = true; return copyOf({ ...defaults, ...setVals }); }
  function setParams(obj) {
    if (!obj || typeof obj !== "object") return;
    const changedNames = [];
    for (const [k, v] of Object.entries(obj)) {
      if (v === null || v === undefined) { if (k in setVals) { delete setVals[k]; changedNames.push(k); } continue; }
      const ok = okValue(v) || (Array.isArray(v) && v.every(okValue));
      if (!ok) continue;
      if (JSON.stringify(setVals[k]) !== JSON.stringify(v)) { setVals[k] = Array.isArray(v) ? v.slice() : v; changedNames.push(k); }
    }
    if (!changedNames.length) return;
    post({ t: "params", params: setVals, names: changedNames });
    holdStatic();
    rerunAll();
  }
  function resetParams() { const names = Object.keys(setVals); setVals = {}; post({ t: "params", params: {}, names }); holdStatic(); rerunAll(); }

  // A downloaded copy has each source's rows for the filters it was saved with (INIT.filters: the names each source
  // uses). With another value the source says so, as a source that didn't load does, until the value is back.
  const savedWith = copyOf({ ...defaults, ...setVals });
  const held = new Set();
  function holdStatic() {
    if (!STATIC) return;
    const now = { ...defaults, ...setVals };
    for (const [id, names] of Object.entries(INIT.filters || {})) {
      const off = names.filter((n) => JSON.stringify(now[n] ?? null) !== JSON.stringify(savedWith[n] ?? null));
      if (off.length) {
        held.add(id);
        receive(id, { status: "loading" });
        results.set(id, { status: "error", data: [], columns: [], message: `this copy was saved with ${off.map((n) => `${n}: ${[].concat(savedWith[n] ?? "none").join(", ")}`).join(", ")}; other values need the dashboard itself`, refreshing: false, truncated: false });
      } else if (held.delete(id)) { results.delete(id); const raw = (INIT.results || {})[id]; if (raw) receive(id, raw); }
    }
  }

  // ---------------------------------------------------------------- the dash object

  const dash = {
    data,
    onData(fn) { if (typeof fn === "function") { onDataFns.push(fn); if (started && !drawing) rerunAll(); } },
    calc(id, spec = {}) {
      if (!spec || typeof spec.fn !== "function") throw new Error(`dash.calc('${id}') needs fn`);
      const inputs = Array.isArray(spec.inputs) ? spec.inputs.map(String) : [];
      calcs.set(String(id), { inputs, fn: spec.fn, title: spec.title || String(id), description: spec.description || "", key: null, cache: null, filters: null, reads: [] });
      ranAgain(`calc ${id}`);
      for (const i of inputs) if (datasets[i]) request(i);
      if (started && !drawing) rerunAll();
    },
    loader(id, spec = {}) {
      if (!spec || typeof spec.fn !== "function") throw new Error(`dash.loader('${id}') needs fn`);
      loaders.set(String(id), { fn: spec.fn, description: spec.description || "" });
      if (raws.has(String(id)) && raws.get(String(id)).status === "ok") runLoader(String(id));
    },
    draw(name, spec) {
      name = String(name);
      if (spec === undefined) { pendingNames.add(name); schedule(); return; }
      if (typeof spec !== "function" && !(spec && typeof spec === "object")) throw new Error(`dash.draw('${name}') takes a function or {mount, update, unmount}`);
      const old = draws.get(name);
      if (old) for (const [el, entry] of old.els) { ranAgain(entry); if (typeof old.spec === "object" && entry.mounted) try { old.spec.unmount && old.spec.unmount(el, entry.made); } catch {} }
      draws.set(name, { spec, els: new Map() });
      if (started) { pendingNames.add(name); schedule(); }
    },
    colors: Array.from({ length: 8 }, (_, i) => `var(--dash-chart-${i + 1})`),
    refresh(id) {
      if (STATIC) return;
      const ids = id == null ? [...requested] : [String(id)];
      for (const i of ids) { const r = results.get(i); if (r && r.status === "ok") results.set(i, { ...r, refreshing: true }); }
      post({ t: "refresh", ids });
      rerunAll();
    },
    params, setParams, resetParams,
    setLink(name) { post({ t: "link", name: name == null ? "" : String(name) }); },
  };
  Object.freeze(dash.colors);
  window.dash = dash;

  // claude.use("db") and claude.use("user")
  let rpcN = 0;
  const rpcs = new Map();
  function rpc(kind, body) {
    if (STATIC) return Promise.reject(new Error("a downloaded copy can't save"));
    return new Promise((resolve, reject) => { const id = ++rpcN; rpcs.set(id, { resolve, reject }); post({ t: "rpc", id, kind, body }); setTimeout(() => { if (rpcs.has(id)) { rpcs.delete(id); reject(new Error("no answer from the app")); } }, 20000); });
  }
  const db = {
    collection(path) {
      const p = String(path);
      return { add: (row) => rpc("db", { op: "add", path: p, data: row }).then((r) => ({ id: r.id, path: r.path })), doc: (id) => db.doc(`${p}/${id}`) };
    },
    doc(path) {
      const p = String(path);
      return { set: (row) => rpc("db", { op: "set", path: p, data: row }).then(() => undefined), update: (row) => rpc("db", { op: "update", path: p, data: row }).then(() => undefined), delete: () => rpc("db", { op: "delete", path: p }).then(() => undefined) };
    },
  };
  const user = { id: () => Promise.resolve(INIT.user || "you"), name: () => Promise.resolve(INIT.userName || "You") };
  window.claude = window.claude || {};
  window.claude.use = (name) => (name === "db" ? Promise.resolve(db) : name === "user" ? Promise.resolve(user) : Promise.reject(new Error(`${name} isn't available in a dashboard here`)));
  window.print = () => {};

  // ---------------------------------------------------------------- errors from the page's scripts

  const scriptMap = Array.isArray(INIT.scripts) ? INIT.scripts : [];

  // {file, line, near} for a line of the frame's document: which of the page's scripts it is in, the line in that
  // file, and the last element with an id before the script. null for a line outside the page's scripts.
  function placeOf(line) {
    let best = null;
    for (const s of scriptMap) if (s.line <= line && (!best || s.line > best.line)) best = s;
    if (!best || !line) return null;
    const n = best.n != null ? document.querySelector(`[data-oa-n="${best.n}"]`) : null;
    let near = null;
    if (n) for (const el of document.querySelectorAll("#dash-root [id]")) { if (el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) near = "#" + el.id; else break; }
    return { file: best.file, line: best.srcLine + (line - best.line), near };
  }
  // the page's own line a throw came from: the first frame of its stack in the frame's document (about:srcdoc)
  function lineOfThrow(e) {
    const st = e && typeof e.stack === "string" ? e.stack : "";
    for (const m of st.matchAll(/about:srcdoc:(\d+):\d+/g)) { const p = placeOf(Number(m[1])); if (p) return p; }
    return null;
  }
  const withLine = (where, e) => { const p = lineOfThrow(e); return p ? `${where}, ${p.file} line ${p.line}` : where; };

  window.addEventListener("error", (e) => {
    if (e.target && e.target !== window) return;
    let where = "a script";
    const p = placeOf(e.lineno || 0);
    if (p) where = `${p.file} line ${p.line}${p.near ? ` (the <script> after ${p.near})` : ""}`;
    errors.push({ what: `${e.error && e.error.name ? e.error.name + ": " : ""}${e.error && e.error.message ? e.error.message : e.message}`, where });
    settleSoon();
  });
  window.addEventListener("unhandledrejection", (e) => { errors.push({ what: `a promise failed: ${e.reason && e.reason.message ? e.reason.message : e.reason}`, where: "the page's scripts" }); settleSoon(); });

  // ---------------------------------------------------------------- the report back: check, runs, page

  let settleTimer = null, lastReport = "", stillTimer = null, reportedOnce = false;
  function busy() {
    if (loading.size || scheduled || flushing) return true;
    for (const id of requested) { const r = results.get(id); if (!r || r.status === "loading" || r.refreshing) return true; }
    return false;
  }
  function settleSoon() {
    if (!started) return;
    clearTimeout(settleTimer);
    settleTimer = setTimeout(() => { if (busy()) { settleSoon(); return; } report(); }, 350);
  }

  function num(s) {
    let t = String(s).replace(/\u2212/g, "-").replace(/[\s,$€£¥]/g, "");
    let mult = 1;
    const m = /^(-?\(?[-+]?\d*\.?\d+(?:e[-+]?\d+)?)\)?([kmbt]|%)?$/i.exec(t);
    if (!m) return null;
    t = m[1].replace(/[()]/g, "");
    if (m[2]) { const u = m[2].toLowerCase(); mult = u === "k" ? 1e3 : u === "m" ? 1e6 : u === "b" ? 1e9 : u === "t" ? 1e12 : u === "%" ? 0.01 : 1; }
    const v = parseFloat(t);
    if (!isFinite(v)) return null;
    const dec = (t.split(".")[1] || "").replace(/e.*/i, "").length;
    return { v: v * mult, tol: (0.5 * Math.pow(10, -dec)) * mult, pct: m[2] === "%", raw: v };
  }
  function agrees(shown, value) {
    if (value == null || value === "") return shown === "—" || shown === "" || /^(n\/a|none|–|-)$/i.test(shown);
    const sv = String(value).trim();
    if (shown === sv || shown.toLowerCase() === sv.toLowerCase()) return true;
    const a = num(shown), b = typeof value === "number" ? { v: value } : num(sv);
    if (a && b) {
      if (Math.abs(a.v - b.v) <= a.tol + 1e-9 * Math.abs(b.v)) return true;
      if (a.pct && Math.abs(a.raw - b.v) <= a.tol * 100 + 1e-9) return true;
      return false;
    }
    const lo = shown.toLowerCase(), lv = sv.toLowerCase();
    const dateish = (s) => /\d{4}-\d{1,2}-\d{1,2}|[A-Za-z]{3,}\.? \d{1,2}\b|\b\d{1,2} [A-Za-z]{3,}/.test(s);
    if (dateish(shown) && dateish(sv)) {
      // a date printed another way: the same day (and the same year when the page shows one)
      const da = new Date(shown), dv = new Date(/^\d{4}-\d\d-\d\d$/.test(sv) ? sv + "T00:00:00Z" : sv);
      if (!isNaN(da) && !isNaN(dv)) {
        const ys = /\b\d{4}\b/.test(shown);
        const same = (x, y) => x.getMonth() === y.getUTCMonth() && x.getDate() === y.getUTCDate() || x.getUTCMonth() === y.getUTCMonth() && x.getUTCDate() === y.getUTCDate();
        return same(da, dv) && (!ys || da.getFullYear() === dv.getUTCFullYear() || da.getUTCFullYear() === dv.getUTCFullYear());
      }
      return lo.includes(lv) || lv.includes(lo);
    }
    return lo.includes(lv) || lv.includes(lo);
  }
  function markProblems() {
    const out = [];
    const root = rootEl();
    if (!root) return out;
    for (const el of root.querySelectorAll("[data-source]")) {
      if (!visible(el) || el.tagName === "TH" || el.closest(".oa-ui")) continue;
      const src = sourceOf(el);
      if (!datasets[src] && !calcs.has(src)) { out.push({ where: whereOf(el), problem: `data-source="${src}" names no dataset or calc`, source: src }); continue; }
      if (el.tagName === "TABLE") continue;
      const r = calcs.has(src) ? calcResult(src) : results.get(src);
      if (!r || r.status !== "ok") continue;
      const field = el.getAttribute("data-field");
      const shown = el.textContent.replace(/\s+/g, " ").trim();
      if (!shown || shown === "—" || el.querySelector("svg, canvas")) continue;
      let value;
      if (field == null) {
        if (!isFigure(el) || Array.isArray(r.data) || (r.data && typeof r.data === "object")) continue;
        value = r.data;
      } else {
        const rows = rowsOf(r);
        const i = rowIndex(el, rows);
        if (i < 0) { out.push({ where: whereOf(el), problem: `${src} has no row for ${el.getAttribute("data-where") || (el.hasAttribute("data-row") ? `data-row="${el.getAttribute("data-row")}"` : "this mark (give data-row or data-where)")}`, source: src }); continue; }
        if (!(field in rows[i])) { out.push({ where: whereOf(el), problem: `${src} has no field ${field}`, source: src }); continue; }
        value = rows[i][field];
      }
      if (!agrees(shown, value)) out.push({ where: whereOf(el), problem: `shows "${shown.slice(0, 60)}" but ${src}${field ? `.${field}` : ""} is ${JSON.stringify(value)}`, source: src, field, shown, value, el });
    }
    let cells = 0;
    for (const td of root.querySelectorAll("td[data-oa-field]")) {
      if (++cells > 400) break;
      const c = tableCells.get(td);
      if (!c) continue;
      const rows = rowsOf(calcs.has(c.source) ? calcResult(c.source) : results.get(c.source));
      const row = rows[c.row];
      if (!row) continue;
      const shown = td.textContent.replace(/\s+/g, " ").trim();
      if (!agrees(shown, row[c.field])) out.push({ where: whereOf(td), problem: `a cell shows "${shown.slice(0, 60)}" but ${c.source}.${c.field} for ${c.key.join(", ")} is ${JSON.stringify(row[c.field])}`, source: c.source, field: c.field, shown, value: row[c.field], el: td });
    }
    for (const t of root.querySelectorAll("table[data-source][data-row-key]")) {
      if (!visible(t)) continue;
      const heads = Array.from(t.querySelectorAll("thead th, tr:first-child th")).map((th) => th.getAttribute("data-field"));
      const keyCols = t.getAttribute("data-row-key").split(",").map((s) => s.trim());
      for (const k of keyCols) if (!heads.includes(k) && !t.querySelector("tbody tr[data-key]")) out.push({ where: whereOf(t), problem: `data-row-key names ${k}, but no <th data-field="${k}">`, source: sourceOf(t) });
    }
    return out;
  }

  const KEEP = new Set(["id", "data-source", "data-field", "data-row", "data-where", "data-draw", "data-embeddable", "data-row-key", "data-key", "hidden", "aria-label", "role", "colspan", "rowspan", "lang", "data-read", "data-faded", "href"]);
  function pageHtml() {
    const root = rootEl();
    if (!root) return { html: "", truncated: false };
    const clone = root.cloneNode(true);
    clone.querySelectorAll("script, style, link, template, noscript, .oa-ui").forEach((n) => n.remove());
    clone.querySelectorAll("svg, canvas, img, picture, video").forEach((n) => { const img = document.createElement("img"); const l = n.getAttribute("aria-label") || n.getAttribute("alt"); if (l) img.setAttribute("aria-label", l); n.replaceWith(img); });
    clone.querySelectorAll("input, textarea").forEach((n) => n.remove());
    clone.querySelectorAll("select").forEach((n) => { const o = document.createElement("output"); const live = document.querySelector(`[data-oa-n="${n.getAttribute("data-oa-n")}"]`); o.textContent = live && live.selectedOptions && live.selectedOptions[0] ? live.selectedOptions[0].textContent : ""; for (const a of ["id", "aria-label", "data-source", "data-draw"]) if (n.hasAttribute(a)) o.setAttribute(a, n.getAttribute(a)); n.replaceWith(o); });
    const all = [clone, ...clone.querySelectorAll("*")];
    for (const el of all) for (const a of Array.from(el.attributes)) if (!KEEP.has(a.name)) el.removeAttribute(a.name);
    let html = clone.innerHTML.replace(/<!--[\s\S]*?-->/g, "").replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();
    const truncated = html.length > 100000;
    if (truncated) html = html.slice(0, 100000);
    return { html, truncated };
  }

  function report(state) {
    if (STATIC) return;
    const at = new Date().toISOString();
    const loadingIds = [...requested].filter((id) => { const r = results.get(id); return !r || r.status === "loading"; }).concat([...loading]);
    const problems = [];
    for (const e of errors) problems.push({ what: e.what, where: e.where });
    const sources = {};
    for (const id of requested) {
      const r = results.get(id);
      sources[id] = { status: r ? r.status : "loading", rows: r && Array.isArray(r.data) ? r.data.length : r && r.status === "ok" ? 1 : 0, ...(r && r.message ? { message: r.message } : {}), ...(r && r.value !== undefined && !(r.data && r.data.length) ? { value: true } : {}) };
      if (r && r.status === "ok" && r.value !== undefined && !loaders.has(id) && !valueRead.has(id)) problems.push({ what: `the source ${id} came back as a value, not rows, and nothing reads it: make rows of it with dash.loader('${id}', {fn})`, where: `datasets/${id}` });
      if (r && r.status === "error") problems.push({ what: `the source ${id} didn't load: ${r.message || "no message"}`, where: `datasets/${id}` });
    }
    for (const [id, c] of calcs) { sources[id] = sources[id] || { status: c.cache ? c.cache.status : "unused", calc: true, ...(c.cache && c.cache.message ? { message: c.cache.message } : {}) }; }
    const marks = flagOff(markProblems());
    for (const m of marks) problems.push({ what: m.problem, where: m.where });
    // the formats' markup (a Visual short's chapters and captions, a Scrollyteller's steps, data-read): viewer/dash-formats.js
    try { for (const e of (window.__oaFormatChecks ? window.__oaFormatChecks() : [])) problems.push({ what: e.what, where: e.where }); } catch {}
    const st = state || (loadingIds.length ? "still_loading" : problems.length ? "failed" : "passed");
    const check = { state: st, page: dedupe(problems).slice(0, 60), at, ...(loadingIds.length ? { loading: loadingIds } : {}) };
    const runs = st === "passed" ? null : { sources, errors: dedupe(errors).slice(0, 40).map(({ what, where }) => ({ what, where })), marks: marks.slice(0, 60), at };
    const pg = pageHtml();
    const filters = {};
    for (const [k, v] of Object.entries(setVals)) if (JSON.stringify(v) !== JSON.stringify(defaults[k])) filters[k] = v;
    const page = { at, width: window.innerWidth, filters, html: pg.html, ...(pg.truncated ? { truncated: true } : {}) };
    const sig = JSON.stringify([check.state, check.page, runs && runs.sources, page.html, filters]);
    if (sig === lastReport && reportedOnce) return;
    lastReport = sig;
    reportedOnce = true;
    post({ t: "report", check, runs, page, calcs: calcList() });
  }
  // a figure or cell that disagrees with its data is marked on the page itself (data-oa-wrong, styled in dash-looks.js),
  // numbered so the Sources warning can point at it; the element never leaves the frame
  function flagOff(marks) {
    const keep = new Set();
    let k = 0;
    const out = marks.map(({ el, ...m }) => {
      if (el && el.isConnected && m.shown != null) { el.setAttribute("data-oa-wrong", String(k)); keep.add(el); return { ...m, k: k++ }; }
      return m;
    });
    for (const el of document.querySelectorAll("[data-oa-wrong]")) if (!keep.has(el)) el.removeAttribute("data-oa-wrong");
    return out;
  }
  function dedupe(list) { const seen = new Set(); return list.filter((e) => { const k = e.what + "|" + e.where; if (seen.has(k)) return false; seen.add(k); return true; }); }

  function calcList() {
    return [...calcs].map(([id, c]) => {
      const r = calcResult(id);
      // how the page shows it (34%, $1.2k), from the first figure that marks this calc alone
      let shown = null;
      for (const el of document.querySelectorAll(`#dash-root [data-source="${cssEsc(id)}"]:not([data-field])`)) {
        const t = (el.textContent || "").trim();
        if (visible(el) && !el.querySelector("svg, table, canvas") && t && t.length <= 24 && t !== "—") { shown = t; break; }
      }
      return { id, title: c.title, description: c.description, inputs: c.inputs, code: String(c.fn), status: r.status, message: r.message || null, value: r.status === "ok" ? safeValue(r.data) : null, ...(shown ? { shown } : {}) };
    });
  }
  function safeValue(v) { try { const s = JSON.stringify(v); return s && s.length > 200000 ? null : JSON.parse(s); } catch { return null; } }
  let calcSig = "";
  function sendCalcs() { const list = calcList(); const s = JSON.stringify(list); if (s !== calcSig) { calcSig = s; post({ t: "calcs", list }); } }

  // ---------------------------------------------------------------- picking: a figure, a cell, a chart, any part

  const IC = {
    comment: '<path d="M12 4.5a7.5 7.5 0 1 1-3.6 14.1L4.5 19.5l1-3.7A7.5 7.5 0 0 1 12 4.5z"/>',
    ask: '<path d="M12 4.5c.6 3.6 1.9 5.9 6.5 7.5-4.6 1.6-5.9 3.9-6.5 7.5-.6-3.6-1.9-5.9-6.5-7.5 4.6-1.6 5.9-3.9 6.5-7.5z"/>',
    bold: '<path d="M7.5 5h5.25a3.25 3.25 0 0 1 0 6.5H7.5zM7.5 11.5h6a3.5 3.5 0 0 1 0 7h-6z"/>',
    italic: '<path d="M10 5h8M6 19h8M14.5 5l-5 14"/>',
  };
  const svgI = (n) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n]}</svg>`;
  let mode = INIT.mode || "select";
  let sel = null;        // {el, info}
  const selBox = document.createElement("div");
  selBox.className = "oa-ui oa-sel";
  selBox.hidden = true;
  const bar = document.createElement("div");
  bar.className = "oa-ui oa-bar";
  bar.hidden = true;
  bar.setAttribute("role", "toolbar");

  function valueText(v) { return v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v); }
  function infoOf(el) {
    const idEl = el.closest("[id]:not(#dash-root)");
    const base = { elId: idEl ? idEl.id : null, text: el.textContent.replace(/\s+/g, " ").trim().slice(0, 140) };
    if (el.tagName === "TD" && tableCells.has(el)) {
      const c = tableCells.get(el);
      const rows = rowsOf(calcs.has(c.source) ? calcResult(c.source) : results.get(c.source));
      const raw = rows[c.row] && rows[c.row][c.field];
      return { ...base, kind: "cell", source: c.source, field: c.field, row: c.row, key: c.key, value: valueText(raw), shown: base.text, ...(rows[c.row] && !agrees(base.text, raw) ? { off: true } : {}) };
    }
    const src = sourceOf(el);
    if (src && isFigure(el)) {
      const field = el.getAttribute("data-field");
      const r = calcs.has(src) ? calcResult(src) : results.get(src);
      let value = base.text, row = null, key = null, off = false;
      if (r && r.status === "ok") {
        if (field) { const rows = rowsOf(r); row = rowIndex(el, rows); if (row >= 0 && field in rows[row]) { value = valueText(rows[row][field]); off = !!base.text && !agrees(base.text, rows[row][field]); } }
        else if (!Array.isArray(r.data)) { value = valueText(r.data); off = !!base.text && !(r.data && typeof r.data === "object") && !agrees(base.text, r.data); }
      }
      if (el.getAttribute("data-where")) key = el.getAttribute("data-where").split(/[;&]/).map((p) => decodeURIComponent(p.split("=").slice(1).join("=")));
      return { ...base, kind: "figure", source: src, field: field || null, row, key, value, shown: base.text, ...(off ? { off: true } : {}) };
    }
    if (src) return { ...base, kind: el.tagName === "TABLE" ? "table" : "chart", source: src, field: null, value: null };
    return { ...base, kind: "element", tag: el.tagName.toLowerCase() };
  }

  function pickTarget(t) {
    if (!t || !t.closest || t.closest(".oa-ui")) return null;
    const root = rootEl();
    if (!root || !root.contains(t)) return null;
    const td = t.closest("td");
    if (td && tableCells.has(td)) return td;
    const fig = t.closest(".oa-fig");
    if (fig && sourceOf(fig)) return fig;
    const box = t.closest("[data-source]");
    if (box) return box;
    const idEl = t.closest("[id]");
    if (idEl && idEl !== root) return idEl;
    return null;
  }

  function select(el, { quiet = false } = {}) {
    sel = el ? { el, info: infoOf(el) } : null;
    placeSel();
    if (!quiet) post({ t: "pick", info: sel ? { ...sel.info, rect: rectOf(sel.el) } : null });
  }
  function rectOf(el) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  function placeSel() {
    if (!sel || !sel.el.isConnected) { selBox.hidden = true; bar.hidden = true; if (sel && !sel.el.isConnected) sel = null; return; }
    const r = sel.el.getBoundingClientRect();
    const sx = window.scrollX, sy = window.scrollY;
    selBox.hidden = false;
    Object.assign(selBox.style, { left: `${r.left + sx - 2}px`, top: `${r.top + sy - 2}px`, width: `${r.width + 4}px`, height: `${r.height + 4}px` });
    bar.innerHTML = mode === "pencil"
      ? `<button type="button" data-a="bold" aria-label="Bold" title="Bold">${svgI("bold")}</button><button type="button" data-a="italic" aria-label="Italic" title="Italic">${svgI("italic")}</button><button type="button" data-a="comment" aria-label="Comment" title="Comment">${svgI("comment")}</button>`
      : `<button type="button" data-a="comment" aria-label="Comment" title="Comment">${svgI("comment")}</button><button type="button" data-a="ask" class="wide">${svgI("ask")}<span>Ask agent</span></button>`;
    bar.hidden = false;
    const bw = bar.offsetWidth || 160, bh = bar.offsetHeight || 34;
    let top = r.bottom + sy + 8;
    if (r.bottom + bh + 12 > window.innerHeight && r.top > bh + 12) top = r.top + sy - bh - 8;
    let left = mode === "pencil" || sel.info.kind === "figure" || sel.info.kind === "cell" ? r.left + sx + (sel.info.kind === "cell" ? r.width + 8 : -2) : r.left + sx + r.width / 2 - bw / 2;
    if (sel.info.kind === "cell") top = r.top + sy + r.height + 4;
    left = Math.max(sx + 6, Math.min(left, sx + window.innerWidth - bw - 6));
    Object.assign(bar.style, { left: `${left}px`, top: `${top}px` });
  }
  bar.addEventListener("mousedown", (e) => e.preventDefault());
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-a]");
    if (!b || !sel) return;
    const a = b.dataset.a;
    if (a === "bold" || a === "italic") { document.execCommand(a); queueSave(sel.el); return; }
    post({ t: "bar", action: a, info: { ...sel.info, rect: rectOf(sel.el) } });
  });

  document.addEventListener("click", (e) => {
    if (!started) return;
    if (e.target.closest && e.target.closest(".oa-ui")) return;
    if (mode === "pencil") {
      const ed = e.target.closest && e.target.closest(".oa-edit");
      if (ed) { if (!sel || sel.el !== ed) select(ed); return; }
      const t = pickTarget(e.target);
      select(t);
      return;
    }
    if (e.target.closest && e.target.closest("input, select, textarea, button, a[href], label, summary, [contenteditable='true']")) return;
    const t = pickTarget(e.target);
    select(t);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { if (sel) { select(null); e.preventDefault(); } post({ t: "key", key: "Escape" }); }
    if ((e.metaKey || e.ctrlKey) && !e.altKey && ["z", "f", "k", "/", "\\"].includes(e.key.toLowerCase()) && !(e.target.closest && e.target.closest(".oa-edit, input, textarea"))) post({ t: "key", key: e.key, meta: true, shift: e.shiftKey });
  });
  window.addEventListener("scroll", () => placeSel(), { passive: true });
  window.addEventListener("resize", () => { placeSel(); rerunAll(); });

  // ---------------------------------------------------------------- the pencil: words the HTML holds, edited in place

  const SKIP_EDIT = new Set(["SCRIPT", "STYLE", "SELECT", "OPTION", "INPUT", "TEXTAREA", "BUTTON", "SVG", "CANVAS", "TEMPLATE", "TBODY", "THEAD", "TABLE", "TR", "UL", "OL"]);
  function editableIn(el) {
    if (SKIP_EDIT.has(el.tagName.toUpperCase()) || el.closest("svg")) return false;
    if (el.hasAttribute("data-draw") || el.parentElement.closest("[data-draw]")) return false;
    // the new dashboard's hint is the app talking, not words of the page (.oa-start #lede: made before data-dash-hint)
    if (el.closest("[data-dash-hint], .oa-start > #lede")) return false;
    // numbers from the data are not words to edit
    if (el.hasAttribute("data-source") || el.hasAttribute("data-field") || (el.closest("td") && el.closest("table[data-source]"))) return false;
    if (!el.hasAttribute("data-oa-n")) return false;
    for (const n of el.childNodes) if (n.nodeType === 3 && n.data.trim()) return true;
    return false;
  }
  function markEditable() {
    const root = rootEl();
    if (!root) return;
    for (const el of root.querySelectorAll("*")) {
      if (el.closest(".oa-ui")) continue;
      if (el.classList.contains("oa-edit")) continue;
      if (el.closest(".oa-edit")) continue;
      if (!editableIn(el)) continue;
      el.classList.add("oa-edit");
      el.setAttribute("contenteditable", "true");
      el.setAttribute("spellcheck", "false");
      for (const d of el.querySelectorAll("[data-draw]")) d.setAttribute("contenteditable", "false");
    }
  }
  function unmarkEditable() {
    for (const el of document.querySelectorAll(".oa-edit")) { el.classList.remove("oa-edit"); el.removeAttribute("contenteditable"); el.removeAttribute("spellcheck"); }
    for (const d of document.querySelectorAll("[data-draw][contenteditable]")) d.removeAttribute("contenteditable");
  }
  const escT = (s) => String(s).replace(/\u00a0/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function serialize(el) {
    const ser = (node) => {
      if (node.nodeType === 3) return escT(node.data);
      if (node.nodeType !== 1 || node.classList.contains("oa-ui")) return "";
      const n = node.getAttribute("data-oa-n");
      if (n != null && node.hasAttribute("data-draw")) return `<oa-keep n="${n}"></oa-keep>`;
      let inner = "";
      for (const c of node.childNodes) inner += ser(c);
      if (n != null) return `<oa-el n="${n}">${inner}</oa-el>`;
      const tag = node.tagName.toLowerCase();
      if (tag === "br") return "<br>";
      if (["b", "strong", "i", "em", "u", "s"].includes(tag)) return inner ? `<${tag}>${inner}</${tag}>` : "";
      if (tag === "div" || tag === "p") return "<br>" + inner;
      if (tag === "span" && node.style && node.style.fontWeight >= 600) return `<b>${inner}</b>`;
      return inner;
    };
    let out = "";
    for (const c of el.childNodes) out += ser(c);
    return out.replace(/(<br>)+$/, "");
  }
  const dirty = new Set();
  let saveTimer = null;
  function queueSave(el) { if (!el || !el.hasAttribute("data-oa-n")) return; dirty.add(el); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
  function saveNow() {
    clearTimeout(saveTimer);
    if (!dirty.size) return;
    const edits = [...dirty].filter((el) => el.isConnected).map((el) => ({ n: Number(el.getAttribute("data-oa-n")), inner: serialize(el) }));
    dirty.clear();
    if (edits.length) post({ t: "pencil", edits });
  }
  document.addEventListener("input", (e) => { const ed = e.target.closest && e.target.closest(".oa-edit"); if (ed && mode === "pencil") { queueSave(ed); placeSel(); } });
  document.addEventListener("keydown", (e) => {
    const ed = e.target.closest && e.target.closest(".oa-edit");
    if (!ed || mode !== "pencil") return;
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ed.blur(); saveNow(); }
    if ((e.metaKey || e.ctrlKey) && (e.key === "b" || e.key === "i")) { e.preventDefault(); document.execCommand(e.key === "b" ? "bold" : "italic"); queueSave(ed); }
  });
  document.addEventListener("focusout", (e) => { if (e.target.closest && e.target.closest(".oa-edit")) saveNow(); });
  document.addEventListener("paste", (e) => {
    const ed = e.target.closest && e.target.closest(".oa-edit");
    if (!ed) return;
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData("text/plain").replace(/\s+/g, " ");
    document.execCommand("insertText", false, text);
  });

  function setMode(m) {
    if (m === mode) return;
    const prev = mode;
    if (mode === "pencil") { saveNow(); unmarkEditable(); }
    mode = m;
    document.documentElement.classList.toggle("oa-sources", m === "sources");
    document.documentElement.classList.toggle("oa-pencil", m === "pencil");
    if (m === "pencil") markEditable();
    if (sel && (m === "pencil" || prev === "pencil")) select(null, { quiet: true });
    else placeSel();
  }

  // ---------------------------------------------------------------- print, embed, look

  const unhidden = [];
  let printFoot = null;
  function printOn() {
    document.documentElement.classList.add("oa-print");
    select(null, { quiet: true });
    for (const s of document.querySelectorAll("#dash-root section[hidden], #dash-root [role='tabpanel'][hidden]")) { s.removeAttribute("hidden"); unhidden.push(s); }
    try { window.dispatchEvent(new Event("beforeprint")); } catch {}
    printFoot = document.createElement("div");
    printFoot.className = "oa-ui oa-print-foot";
    printFoot.textContent = `Data as of ${new Date().toLocaleString()}`;
    rootEl()?.append(printFoot);
    rerunAll();
    const t0 = Date.now();
    const wait = () => { if (busy() && Date.now() - t0 < 20000) { setTimeout(wait, 120); return; } setTimeout(() => post({ t: "printready", height: Math.ceil(document.documentElement.scrollHeight) }), 150); };
    setTimeout(wait, 100);
  }
  function printOff() {
    document.documentElement.classList.remove("oa-print");
    for (const s of unhidden.splice(0)) s.setAttribute("hidden", "");
    printFoot?.remove(); printFoot = null;
    try { window.dispatchEvent(new Event("afterprint")); } catch {}
  }
  function embed(part) {
    const el = part ? document.getElementById(part) : null;
    if (!el || !el.hasAttribute("data-embeddable")) { post({ t: "embedded", ok: false }); return; }
    document.documentElement.classList.add("oa-embed");
    for (let n = el; n && n.id !== "dash-root"; n = n.parentElement) {
      const p = n.parentElement;
      if (!p) break;
      for (const sib of p.children) if (sib !== n && !["SCRIPT", "STYLE"].includes(sib.tagName) && !sib.classList.contains("oa-ui")) { sib.style.setProperty("display", "none", "important"); sib.setAttribute("data-oa-off", ""); }
    }
    rerunAll();
    post({ t: "embedded", ok: true });
  }
  function setLook(css, theme) {
    let st = document.getElementById("dash-look");
    if (!st) { st = document.createElement("style"); st.id = "dash-look"; document.head.prepend(st); }
    if (css != null) st.textContent = css;
    if (theme) document.documentElement.dataset.theme = theme;
    rerunAll();
  }
  function hl(source) {
    for (const el of document.querySelectorAll(".oa-hl")) el.classList.remove("oa-hl");
    if (!source) return;
    for (const el of document.querySelectorAll(`#dash-root [data-source="${cssEsc(source)}"]`)) el.classList.add("oa-hl");
  }
  // What an agent just changed: outlined for a moment (agent-live.js).
  let agentT = null;
  function agentMarks({ sources = [], ids = [], all = false, ms = 2600, go = false }) {
    for (const el of document.querySelectorAll(".oa-agent")) el.classList.remove("oa-agent");
    clearTimeout(agentT);
    const els = new Set();
    for (const s of sources) for (const el of document.querySelectorAll(`#dash-root [data-source="${cssEsc(s)}"]`)) els.add(el);
    for (const i of ids) { const el = document.getElementById(i); if (el && el.id !== "dash-root") els.add(el); }
    if (all && !els.size) { const el = document.getElementById("dash-root"); if (el) els.add(el); }
    for (const el of els) el.classList.add("oa-agent");
    if (go) [...els][0]?.scrollIntoView({ block: "center" });
    agentT = setTimeout(() => { for (const el of document.querySelectorAll(".oa-agent")) el.classList.remove("oa-agent"); }, ms);
  }
  function threadMarks(list) {
    for (const el of document.querySelectorAll(".oa-pin")) el.remove();
    for (const t of list || []) {
      const el = t.el ? document.getElementById(t.el) : null;
      if (!el) continue;
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "oa-ui oa-pin" + (t.agent ? " agent" : "");
      pin.title = "Comment";
      pin.innerHTML = svgI("comment");
      pin.addEventListener("click", (e) => { e.stopPropagation(); post({ t: "openthread", id: t.id }); });
      document.body.append(pin);
      const r = el.getBoundingClientRect();
      Object.assign(pin.style, { left: `${r.right + window.scrollX - 12}px`, top: `${r.top + window.scrollY - 10}px` });
    }
  }
  let pins = [];

  // ---------------------------------------------------------------- messages from the app page

  window.addEventListener("message", (e) => {
    if (e.source !== parentWin) return;
    const m = e.data;
    if (!m || m.oa !== "dash") return;
    switch (m.t) {
      case "data": for (const [id, raw] of Object.entries(m.results || {})) receive(id, raw); break;
      case "params": setVals = copyOf(m.params || {}); rerunAll(); break;
      case "mode": setMode(m.mode); break;
      case "look": setLook(m.css, m.theme); setTimeout(() => threadMarks(pins), 50); break;
      case "clear": select(null, { quiet: true }); break;
      case "select": { const el = m.el ? document.getElementById(m.el) : null; if (el) { el.scrollIntoView({ block: "center" }); select(el); } break; }
      case "hl": hl(m.source); break;
      case "agent": agentMarks(m); break;
      case "show-off": { const el = document.querySelector(`[data-oa-wrong="${Number(m.k)}"]`); if (el) { el.scrollIntoView({ block: "center" }); select(el); } break; }
      case "threads": pins = m.list || []; threadMarks(pins); break;
      case "print": printOn(); break;
      case "afterprint": printOff(); break;
      case "embed": embed(m.part); break;
      case "rpc": { const r = rpcs.get(m.id); if (r) { rpcs.delete(m.id); m.ok ? r.resolve(m.result || {}) : r.reject(new Error(m.error || "not saved")); } break; }
      case "save": saveNow(); post({ t: "saved" }); break;
      case "report": lastReport = ""; settleSoon(); break;
      case "find": {
        const q = String(m.q || "").toLowerCase(), list = [];
        document.querySelectorAll("[data-oa-found]").forEach((e) => e.removeAttribute("data-oa-found"));
        if (q) for (const el of document.querySelectorAll("#dash-root h1, #dash-root h2, #dash-root h3, #dash-root h4, #dash-root p, #dash-root li, #dash-root td, #dash-root th, #dash-root span, #dash-root div, #dash-root text, #dash-root label, #dash-root button")) {
          if (el.closest(".oa-ui") || !visible(el)) continue;
          let own = "";
          for (const c of el.childNodes) if (c.nodeType === 3) own += c.data;
          own = own.replace(/\s+/g, " ").trim();
          if (own && own.toLowerCase().includes(q)) { el.setAttribute("data-oa-found", String(list.length)); list.push({ label: el.textContent.replace(/\s+/g, " ").trim().slice(0, 120), k: list.length }); }
          if (list.length >= 60) break;
        }
        post({ t: "found", req: m.req, list });
        break;
      }
      case "show-found": {
        const el = document.querySelector(`[data-oa-found="${Number(m.k)}"]`);
        if (el) { el.scrollIntoView({ block: "center" }); const p = pickTarget(el) || el; select(p, { quiet: true }); }
        break;
      }
      case "goto": { const el = m.id ? document.getElementById(m.id) : null; if (el) el.scrollIntoView({ block: "start" }); break; }
    }
  });

  // ---------------------------------------------------------------- start: after the page's own scripts

  function start() {
    if (started) return;
    document.body.append(selBox, bar);
    started = true;
    document.documentElement.dataset.theme = INIT.theme || document.documentElement.dataset.theme || "light";
    const root = rootEl();
    if (root) mo.observe(root, { attributes: true, subtree: true, attributeFilter: ["hidden"] });
    // datasets the page marks load at once
    for (const el of document.querySelectorAll("#dash-root [data-source]")) { const s = sourceOf(el); if (datasets[s] && visible(el)) request(s); }
    pendingAll = true;
    flush();
    if (mode !== "select") { const m = mode; mode = "select"; setMode(m); }
    post({ t: "ready", embeddable: Array.from(document.querySelectorAll("#dash-root [data-embeddable][id]")).map((e) => e.id), height: document.documentElement.scrollHeight });
    if (INIT.embed) embed(INIT.embed);
    else if (INIT.hash) setTimeout(() => { const el = document.getElementById(INIT.hash); if (el) el.scrollIntoView({ block: "start" }); }, 60);
    clearTimeout(stillTimer);
    stillTimer = setTimeout(() => { if (busy()) report("still_loading"); }, 15000);
    setInterval(sendCalcs, 1500);
    setTimeout(sendCalcs, 200);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => setTimeout(start, 0));
  else setTimeout(start, 0);

  // For tests in Node: the parts that need no page.
  window.__dashTest = { dash, receive, flush: () => flush(), errors, report: () => report(), markProblems, agrees, setMode, serialize, start };
})();
