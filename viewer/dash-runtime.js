// OpenRender dashboards: the runtime inside the page's sandboxed frame. The app page (viewer/dash.js) builds the
// frame: this file and viewer/dash-d3.js in its head, the dashboard's HTML in <div id="dash-root">, and
// window.__DASH with what the page needs to start. Data comes from the app page by postMessage; the frame never
// fetches from the server itself.
//
// The page's scripts get, as on Claude:
//   dash.data(id)                 {status: ok | loading | error | missing, data, columns, message, refreshing, truncated, meta,
//                                 came: when a file source's rows came in (ISO), else null}
//   dash.onData(fn)               runs before the drawings on every load
//   dash.calc(id, {inputs, fn, title, description})     a worked-out value, listed in Sources with its code; runs again
//                                                       when its inputs change, or the filters its fn reads
//   dash.loader(id, {description, fn})                  makes rows of an answer that isn't rows
//   dash.draw(name, fn | {mount, update, unmount})      fills each data-draw="name"; reruns on data, filters, the
//                                                       page's width and the element's own width
//   dash.describe(el, chart, d)   says which numbers a drawing draws, for whoever can't see it (viewer/dash-read.js)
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
  // Looked up by names the page gives: only what is in them, not what every object has (constructor, toString).
  const dict = (o) => Object.setPrototypeOf({ ...o }, null);
  const datasets = dict(INIT.datasets);
  const defaults = dict(INIT.defaults);
  let setVals = dict(INIT.params);

  // ---------------------------------------------------------------- data

  const raws = new Map();      // dataset id -> what the server answered
  const results = new Map();   // dataset id -> what dash.data gives
  const requested = new Set();
  const calcs = new Map();     // id -> {inputs, fn, title, description, key, cache}
  const loaders = new Map();   // id -> {fn, description}
  const loading = new Set();   // loaders running
  const loaderRun = new Map(); // dataset id -> the number of its latest answer or loader run: an older run's rows are dropped
  const errors = [];           // {what, where, by}: by is what threw, when it can run again
  const reader = {};           // the keyboard and the words for a screen reader (viewer/dash-read.js) fill this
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
    return { status: "ok", data: rows, columns: raw.columns || (rows[0] ? Object.keys(rows[0]) : []), message: raw.message || null, refreshing: false, truncated: !!raw.truncated, meta: raw.meta || null, came: raw.came || null, ...(raw.value !== undefined && !rows.length ? { value: raw.value } : {}) };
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
  // Rows that are cut are said there too, unless the page looks whether they are.
  const valueRead = new Set();
  let cutRead = false, inside = 0;
  function watched(id, r) {
    if (!r || (r.value === undefined && !r.truncated)) return r;
    const v = r.value, out = { ...r };
    if (v !== undefined) Object.defineProperty(out, "value", { enumerable: true, get() { valueRead.add(id); return v; } });
    if (r.truncated) Object.defineProperty(out, "truncated", { enumerable: true, get() { if (!inside) cutRead = true; return true; } });
    return out;
  }
  // What a calc gives with other rows in its sources (viewer/dash-trace.js): worked out beside the page, nothing of it kept.
  let trial = null;           // id -> what data gives for it meanwhile
  function tried(id) {
    if (trial.has(id)) return trial.get(id);
    const c = calcs.get(id);
    if (!c) return results.get(id) || { ...loadingResult(), status: "missing" };
    trial.set(id, { status: "error", data: null, columns: [], message: "it depends on itself" });
    const ins = c.inputs.map((i) => tried(String(i))), off = ins.find((r) => r.status !== "ok");
    let out = off;
    if (!off) { const v = c.fn(...ins.map((r) => (Array.isArray(r.data) ? r.data.slice() : r.data))); out = { status: "ok", data: v, columns: Array.isArray(v) && v[0] && typeof v[0] === "object" ? Object.keys(v[0]) : [], message: null, refreshing: false, truncated: false }; }
    trial.set(id, out);
    return out;
  }
  // The sources beneath a calc, through the calcs in between and what those read by themselves.
  function beneath(id, seen = new Set(), out = new Set()) {
    if (seen.has(id)) return out;
    seen.add(id);
    const c = calcs.get(id);
    if (!c) { if (datasets[id]) out.add(id); return out; }
    calcResult(id);
    for (const i of [...c.inputs, ...(c.reads || []).map(([i]) => i)]) beneath(String(i), seen, out);
    return out;
  }
  async function traced(info) {
    const id = String(info.source || ""), r = resultOf(id);
    if (!window.__oaTrace || !r || r.status !== "ok") return { unknown: "loading" };
    const ids = [...beneath(id)], got = ids.map((i) => results.get(i));
    if (got.some((x) => x?.status !== "ok" || !Array.isArray(x.data) || !x.data.every(isRow))) return { unknown: "value" };
    const work = (rows) => {
      const was = trial;
      trial = new Map(ids.map((i, k) => [i, { ...got[k], data: rows[i] }]));
      try { const out = tried(id); return out.status === "ok" ? out.data : undefined; } finally { trial = was; }
    };
    const out = await window.__oaTrace.traceOf({ source: id, data: r.data, rows: Object.fromEntries(ids.map((i, k) => [i, got[k].data])), columns: Object.fromEntries(ids.map((i, k) => [i, got[k].columns])), work }, info.whole ? {} : { field: info.field, row: info.row, ...(info.where ? { key: info.where } : {}) });
    // rows a loader made: the ones it let through are found among the source's own, others can't be led back further
    for (const s of out.sources || []) {
      const own = loaders.has(s.id) ? raws.get(s.id)?.rows : null;
      if (!loaders.has(s.id)) continue;
      const at = new Map((own || []).map((x, i) => [x, i])), data = results.get(s.id).data, list = s.rows.flatMap(([a, n]) => data.slice(a, a + n)).map((x) => at.get(x));
      if (!own || list.some((i) => i === undefined)) Object.assign(s, { made: true, rows: [[0, own?.length || 0]], n: own?.length || 0, of: own?.length || 0 });
      else Object.assign(s, { rows: window.__oaTrace.runsOf(list.sort((a, b) => a - b)), of: own.length });
    }
    return out;
  }
  // The row of its source that a mark of a drawing stands for (a bar, a slice, a point), and its column where that is sure:
  // d3 leaves the row on the mark, by itself or within what its pie and its stack made of it.
  function markAt(hit, box) {
    const ids = [...new Set([sourceOf(box), ...depsOf(box)].filter(Boolean))];
    for (let el = hit; el && el !== box; el = el.parentElement) {
      const d = el.__data__;
      if (!d || typeof d !== "object" || el.closest(".tick, .domain")) continue;
      for (const source of ids) {
        const rows = rowsOf(resultOf(source)), row = [d, d.data].map((x) => (x && typeof x === "object" ? rows.indexOf(x) : -1)).find((i) => i >= 0);
        if (row === undefined) continue;
        const r = rows[row], layer = el.parentElement?.__data__?.key, nums = Object.keys(r).filter((k) => typeof r[k] === "number");
        const field = [d === r ? null : d.key, layer].find((k) => typeof k === "string" && Object.hasOwn(r, k)) || (nums.length === 1 ? nums[0] : null);
        const says = (el.querySelector("title")?.textContent || Object.values(r).find((v) => typeof v === "string") || "").replace(/\s+/g, " ").trim().slice(0, 140);
        return { source, row, field, value: field ? valueText(r[field]) : null, says };
      }
    }
    return null;
  }
  // The value behind a number in words that says only where all of them come from ("44 came in and 29 got closed", from
  // one row of ten numbers): the one of its sources' values that it is, when just one is. The very number before one it rounds.
  function fieldOf(n, el, ids, own) {
    const all = [];
    for (const source of ids) {
      const r = resultOf(source);
      if (r?.status !== "ok" || !calcs.has(source)) continue;
      if (!r.data || typeof r.data !== "object") { all.push({ source, field: null, row: null, v: r.data }); continue; }
      const rows = rowsOf(r);
      // (in a list some other number is 30 too, by chance: a short one counts only in the list the words name)
      if (rows.length === 1 || (rows.length <= 200 && (source === own || n.replace(/\D/g, "").length > 2))) rows.forEach((x, row) => { if (isRow(x)) for (const field of Object.keys(x)) if (typeof x[field] === "number") all.push({ source, field, row, v: x[field], rows }); });
    }
    const digits = n.replace(/[^\d.]/g, ""), on = all.filter(({ source, field, v, rows }) => typeof v === "number" && fits(el, n, v, { source, field, rows }));
    for (const some of [on.filter((x) => String(Math.abs(x.v)) === digits), on]) if (some.length) return some.length === 1 ? { source: some[0].source, field: some[0].field, row: some[0].row, value: valueText(some[0].v) } : null;
    return null;
  }
  // The number under a press, as it stands in the words there; no year, no day of a month.
  function numberAt({ x, y }, hit) {
    if (!hit?.closest || hit.closest("button, label, th, .tick, .oa-ui")) return null;
    const c = document.caretPositionFromPoint?.(x, y), g = c ? null : document.caretRangeFromPoint?.(x, y), n = c ? c.offsetNode : g?.startContainer;
    if (n?.nodeType !== 3 || !hit.contains(n)) return null;
    let a = c ? c.offset : g.startOffset, b = a;
    while (a > 0 && /\S/.test(n.data[a - 1])) a--;
    while (b < n.data.length && /\S/.test(n.data[b])) b++;
    const box = document.createRange(); box.setStart(n, a); box.setEnd(n, b);
    const r = box.getBoundingClientRect(), w = n.data.slice(a, b).replace(/^[("“‘[]+|[)"”’\].,;:!?]+$/g, "");
    const MONTH = /^(jan|feb|mar|mrt|mär|apr|may|mei|mai|jun|jul|aug|sep|oct|okt|nov|dec|dez)/i, beside = [n.data.slice(0, a).trim().split(/\s+/).at(-1), n.data.slice(b).trim().split(/\s+/)[0]];
    if (/^\d{1,2}$/.test(w) && beside.some((x) => MONTH.test(x || ""))) return null;
    return x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3 && /^[-+−~≈]?\p{Sc}?[-−]?\d[\d.,]*(%|\p{Sc}|[kKmMhx]|bn|mln)?$/u.test(w) && !/^(19|20)\d\d$/.test(w) ? w : null;
  }
  function data(id) {
    id = String(id);
    if (trial) return tried(id);
    if (reading) reading.ids.add(id);
    if (calcs.has(id)) { if (tracking) tracking.add(id); return watched(id, calcResult(id)); }
    if (!datasets[id]) return { status: "missing", data: [], columns: [], message: `no source ${id}`, refreshing: false, truncated: false };
    if (tracking) tracking.add(id);
    request(id);
    return watched(id, results.get(id)) || loadingResult();
  }

  // A calc's value, worked out again when an input changed, or something else its fn read: the filters, or a source it
  // doesn't name in its inputs.
  // Each run gets lists of its own, so sorting one moves nothing for anybody else. The rows in them are the rows
  // themselves: a calc may pick one and another look for it. Rows it changes are remembered as they were (c.was), and
  // its next run starts from that.
  const isRow = (v) => { if (!v || typeof v !== "object" || Array.isArray(v)) return false; const p = Object.getPrototypeOf(v); return p === null || Object.getPrototypeOf(p) === null; };
  const differs = (a, b) => { const k = Object.keys(a); return k.length !== Object.keys(b).length || k.some((x) => !Object.is(a[x], b[x])); };
  function runFresh(c, key) {
    const was = (c.was ||= new WeakMap()), before = [];
    const given = key.map((v) => (Array.isArray(v) ? v.map((x) => { if (!isRow(x)) return x; if (was.has(x)) return { ...was.get(x) }; before.push([x, { ...x }]); return x; }) : v));
    try { return c.fn(...given); } finally { for (const [x, old] of before) if (differs(x, old)) was.set(x, old); }
  }
  const titleOf = (id) => calcs.get(id)?.title || datasets[id]?.title || id;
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
      // what is worked out from a source that failed says which one that was, not each step in between
      const why = (i, r) => (r.cause ? r.message : `${titleOf(i)} ${calcs.has(i) ? "didn't work out" : "didn't load"}${r.message ? `: ${r.message}` : ""}`);
      const off = ins.findIndex((r) => r.status === "error" || r.status === "missing");
      if (off >= 0) { ranAgain(by); return { ...bad(why(c.inputs[off], ins[off])), cause: true }; }
      if (ins.some((r) => r.status !== "ok")) return { status: "loading", data: null, columns: [], message: null, refreshing: false, truncated: false };
      const key = ins.map((r) => r.data);
      const same = c.key && c.key.length === key.length && c.key.every((v, i) => Object.is(v, key[i])) && (c.filters === null || c.filters === filterKey()) && c.reads.every(sameRead);
      if (!same) {
        ranAgain(by);
        reading = { filters: false, ids: new Set() };
        try {
          const v = runFresh(c, key);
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
      inside++;
      try { return c.cache.status === "ok" ? { ...c.cache, refreshing: ins.some((r) => !!r.refreshing), truncated: ins.some((r) => !!r.truncated) } : c.cache; } finally { inside--; }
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
  let scheduled = false, again = false, paged = false;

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
    reader.beforeDraw?.(el);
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
    if (!started || paged) return;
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
  // A value in data-where or data-key may be percent-encoded, or written as it is ("100% cotton").
  const decoded = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  // region=EMEA;year=2026 as [["region", "EMEA"], ["year", "2026"]]; a ; or & with no name= after it is part of the value (R&D)
  const whereOfRow = (where) => where.split(/[;&](?=[^=;&]+=)/).map((p) => { const k = p.indexOf("="); return k > 0 ? [p.slice(0, k).trim(), p.slice(k + 1).trim()] : null; }).filter(Boolean);
  const holds = (r, conds) => conds.every(([c, v]) => { const x = String(r[c] ?? "").trim(); return x === v || x === decoded(v); });
  function rowIndex(el, rows) {
    const where = el.getAttribute("data-where"), row = el.getAttribute("data-row");
    if (row != null && row !== "") { const i = Number(row); return Number.isInteger(i) && i >= 0 && i < rows.length ? i : -1; }
    if (where) {
      const conds = whereOfRow(where);
      return rows.findIndex((r) => holds(r, conds));
    }
    return rows.length === 1 ? 0 : -1;
  }
  const fitting = (el, rows) => { const conds = el.getAttribute("data-row") ? [] : whereOfRow(el.getAttribute("data-where") || ""); return conds.length ? rows.filter((r) => holds(r, conds)).length : 0; };
  const isFigure = (el) => el.hasAttribute("data-field") || (!["TABLE", "TBODY", "THEAD", "TR", "UL", "OL", "SELECT", "svg"].includes(el.tagName) && !el.querySelector("svg, canvas, table, div, p, li, tr"));

  // A marked table's cells: each <td> under a <th data-field> in a row whose key is one row's of the data, as the data
  // has it or as a person reads it (Mar 5, 2024). Rows that share a key are told apart by what their cells show.
  const tableCells = new WeakMap();   // td -> {source, field, row, key, th}
  const TWINS = 200;                  // rows of one key looked through for a match
  const keyText = (v) => String(v ?? "").replace(/\s+/g, " ").trim();
  // The rows of a source by key, one lookup per redraw: take(key, cells) gives the row a table's row shows, or -1.
  function rowFinder(rows, keyCols) {
    const byKey = new Map();
    const add = (k, i) => { const l = byKey.get(k); if (l) l.push(i); else byKey.set(k, [i]); };
    rows.forEach((r, i) => add(JSON.stringify(keyCols.map((k) => keyText(r && r[k]))), i));
    // A key written another way than the data's: the row after the last one found, else every row that reads the same,
    // as far as the looks go.
    let last = -1, looks = 200000;
    const reads = (key, i) => rows[i] && keyCols.every((k, j) => agrees(key[j], rows[i][k]));
    // a key that shows a day looks only at the rows of that day and month
    const days = new Map();   // key column -> "month-day" -> rows
    const onDay = (key) => {
      const j = key.findIndex((k) => { const r = readDates(clean(k)); return r && r.dates.every((c) => c.m && c.d); });
      if (j < 0) return null;
      let by = days.get(j);
      if (!by) {
        days.set(j, (by = new Map()));
        rows.forEach((r, i) => { for (const at of new Set(daysOf(r && r[keyCols[j]]).map((c) => `${c.m}-${c.d ?? 1}`))) { const l = by.get(at); if (l) l.push(i); else by.set(at, [i]); } });
      }
      return [...new Set(readDates(clean(key[j])).dates.flatMap((c) => c.d.flatMap((d) => by.get(`${c.m}-${d}`) || [])))].sort((a, b) => a - b);
    };
    const asRead = (key) => { const from = onDay(key), n = from ? from.length : rows.length, l = []; for (let k = 0; k < n && looks-- > 0; k++) { const i = from ? from[k] : k; if (reads(key, i)) l.push(i); } return l; };
    return (keys, fit) => {
      const whole = keys.filter((key) => key.length && key.every((k) => k != null)).map((key) => key.map(keyText)), id = (key) => JSON.stringify(key);
      let left = whole.map((key) => byKey.get(id(key))).find((l) => l && l.length);
      if (!left) for (const key of whole) {
        for (const i of [last + 1, last - 1]) if (reads(key, i) && fit(rows[i]) === Infinity) return (last = i);
        if (!byKey.has(id(key))) byKey.set(id(key), asRead(key));
        if ((left = byKey.get(id(key))).length) break;
      }
      if (!left || !left.length) return -1;
      if (left.length === 1) return (last = left[0]);
      let best = 0, most = -1;
      const near = Math.min(left.length, TWINS);
      for (let k = 0; k < near; k++) { const n = fit(rows[left[k]]); if (n > most) { most = n; best = k; } if (n === Infinity) break; }
      if (most !== Infinity && left.length > TWINS) return -1;
      return (last = left.splice(best, 1)[0]);   // the next row of this key is another one
    };
  }
  // A table's headings by column: with more than one line of them, or a cell across several, the lowest that names a
  // field, else the lowest.
  function headsOf(t) {
    const heads = Array.from(t.querySelectorAll("thead th, tr:first-child th")), lines = Array.from(t.querySelectorAll("thead tr"));
    const span = (c, a) => Math.max(1, Math.min(1000, Number(c.getAttribute(a)) || 1));
    if (lines.length < 2 && !heads.some((h) => span(h, "colspan") > 1)) return heads;
    const grid = [];   // line -> column -> its cell
    (lines.length ? lines : [heads[0].parentElement]).forEach((tr, y) => {
      let x = 0;
      for (const c of Array.from(tr.children)) {
        while (grid[y]?.[x]) x++;
        for (let j = 0; j < span(c, "rowspan") && y + j < (lines.length || 1); j++) for (let i = 0; i < span(c, "colspan"); i++) (grid[y + j] ||= [])[x + i] = c;
        x += span(c, "colspan");
      }
    });
    return Array.from({ length: Math.max(...grid.map((l) => l.length)) }, (_, x) => { const col = grid.map((l) => l[x]).filter(Boolean).reverse(); return col.find((c) => c.getAttribute("data-field")) || col[0]; });
  }
  function markTables() {
    for (const t of document.querySelectorAll("#dash-root table[data-source]")) {
      if (!visible(t)) continue;
      const src = sourceOf(t);
      const keyCols = (t.getAttribute("data-row-key") || "").split(",").map((s) => s.trim()).filter(Boolean);
      const fields = headsOf(t).map((th) => ({ th, field: th?.getAttribute("data-field"), source: th?.getAttribute("data-source") || src }));
      const found = new Map();   // source -> {rows, take}
      const finder = (source) => { let f = found.get(source); if (!f) { const rows = rowsOf(data(source)); found.set(source, (f = { rows, take: keyCols.length ? rowFinder(rows, keyCols) : () => -1 })); } return f; };
      for (const tr of t.querySelectorAll("tbody tr")) {
        const cells = Array.from(tr.children);
        const attr = tr.getAttribute("data-key");
        const keys = attr == null ? [keyCols.map((k) => { const i = fields.findIndex((f) => f.field === k); return i >= 0 && cells[i] ? cells[i].textContent.trim() : null; })]
          : keyCols.length === 1 ? [[attr], [decoded(attr)]] : [attr.split(","), attr.split(",").map(decoded)].filter((k) => k.length === keyCols.length);
        const rowIn = new Map();   // source -> the row this table row shows
        const marked = cells.map((td, i) => { const f = fields[i]; return f && f.field && td.tagName === "TD" ? f : null; });
        const rowFor = (source) => {
          if (!rowIn.has(source)) {
            const { rows, take } = finder(source);
            const its = cells.filter((td, i) => marked[i] && marked[i].source === source).map((td) => [td, fields[cells.indexOf(td)]]);
            rowIn.set(source, take(keys, (row) => { const n = its.filter(([td, f]) => blankIsDrawn(td) || fits(td, shownOf(td), row[f.field], { rows, source, field: f.field, th: f.th })).length; return n === its.length ? Infinity : n; }));
          }
          return rowIn.get(source);
        };
        cells.forEach((td, i) => {
          const f = marked[i];
          if (!f) { td.removeAttribute("data-oa-field"); return; }
          const idx = rowFor(f.source);
          if (idx < 0) { td.removeAttribute("data-oa-field"); tableCells.delete(td); return; }
          td.setAttribute("data-oa-field", f.field);
          tableCells.set(td, { source: f.source, field: f.field, row: idx, key: keys[keys.length - 1], th: f.th, named: attr != null && keyCols.includes(f.field) });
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
    if (sel) {
      // what is picked says what it says now, without asking for the panel again; drawn anew (the panel that opens beside
      // the page makes it narrower), it is the same cell or figure in the new drawing
      if (!sel.el.isConnected) sel.el = drawnAgain(sel.info) || sel.el;
      const info = sel.el.isConnected ? infoOf(sel.el) : null;
      if (!info || ["value", "shown", "row", "off"].some((k) => info[k] !== sel.info[k])) { if (info) sel.info = info; post({ t: "repick", info }); }
    }
    placeSel();
    if (mode === "pencil") markEditable();
    reader.drawn?.();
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
    reader.chose?.(changedNames, false);
    holdStatic();
    rerunAll();
  }
  function resetParams() { const names = Object.keys(setVals); setVals = dict({}); post({ t: "params", params: {}, names }); reader.chose?.(names, true); holdStatic(); rerunAll(); }

  // A downloaded copy has each source's rows for the filters it was saved with (INIT.filters: the names each source
  // uses). With another value the source says so, as a source that didn't load does, until the value is back.
  const savedWith = copyOf({ ...defaults, ...setVals });
  const held = new Set();
  const asText = (v) => (Array.isArray(v) ? v.map(asText) : v == null ? null : String(v));   // a picker gives 2024 as "2024"
  function holdStatic() {
    if (!STATIC) return;
    const now = { ...defaults, ...setVals };
    for (const [id, names] of Object.entries(INIT.filters || {})) {
      const off = names.filter((n) => JSON.stringify(asText(now[n])) !== JSON.stringify(asText(savedWith[n])));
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
    describe: (el, chart, d) => reader.describe?.(el, chart, d) || "",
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
    settleTimer = setTimeout(() => { if (busy()) { settleSoon(); return; } report(); reader.settled?.(); }, 350);
  }

  // ---------------------------------------------------------------- reading what a figure shows

  // A figure agrees with its data when a common way of reading it gives the data's value, as precisely as it is shown.
  // readNumbers and readDates turn a text into the ways it can be read; where a form leaves two open (1.234, 500m,
  // 3/5/2024) either may match, unless the language of the page and the browser settles it.

  // One spelling for look-alikes: plain spaces and digits, - for every dash but the long one, ' for every apostrophe;
  // the marks that only set the writing direction go.
  const clean = (s) => String(s).normalize("NFKC").replace(/[\u061c\u200b\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, "").replace(/\u066a/g, "%").replace(/[\u0660-\u0669\u06f0-\u06f9]/g, (c) => String(c.charCodeAt(0) & 15)).replace(/\u066c/g, ",").replace(/\u066b/g, ".")
    .replace(/[\u2010-\u2013\u2212]/g, "-").replace(/[\u2018\u2019\u02bc`\u00b4]/g, "'").replace(/\s+/g, " ").trim();
  const NONE = /^(?:[-—]*|n\/a|n\.?a\.?|none|unknown|no data|not available)$/i;
  const ZERO = /^(?:[-—]+|none|nil|zero|no\b.*)$/i;
  const JUNK = /\bNaN\b|\bundefined\b|\bInfinity\b|\[object |Invalid Date|^null$/;

  // Reading needs a pattern that looks back. A browser without it draws the page all the same, and says no figure is wrong.
  let READS = true;
  const rx = (source, flags) => { try { return new RegExp(source, flags); } catch { READS = false; return null; } };

  // What a text was read as is kept: a table shows the same texts again on every run.
  const kept = (fn) => { const m = new Map(); return (s) => { let v = m.get(s); if (v === undefined) { if (m.size > 20000) m.clear(); m.set(s, (v = fn(s))); } return v; }; };

  // What the page's language, the one it writes numbers in (data-numbers) and the browser's bring: whether a comma can be the decimal sign, the short words for
  // thousands and millions, and the names of months and weekdays. A page that names no language leaves the comma open.
  let LANG = null;
  function lang() {
    if (LANG) return LANG;
    const page = document.documentElement.getAttribute("lang"), list = [...new Set([page, document.documentElement.getAttribute("data-numbers"), window.navigator && window.navigator.language].filter(Boolean))];
    LANG = { list, comma: !list.length, scales: new Map(), months: new Map(), days: new Map() };
    const word = (s) => clean(s).toLowerCase().replace(/[.\u0970]$/, "");
    const name = (map, s, i) => { const w = word(s); if (w && !/\d/.test(w) && !map.has(w)) map.set(w, i); };
    for (const l of new Set(["en", ...list])) {
      try {
        const part = (parts, type) => { const p = parts.find((x) => x.type === type); return p ? p.value : ""; };
        if (part(new Intl.NumberFormat(l).formatToParts(1.5), "decimal") === ",") LANG.comma = true;
        for (const compactDisplay of ["short", "long"]) {
          const nf = new Intl.NumberFormat(l, { notation: "compact", compactDisplay });
          // 1, 1.5, 2 and 5 of each, as the word changes with the number
          for (let e = 3; e < 15; e++) for (const k of [1, 1.5, 2, 5]) {
            const parts = nf.formatToParts(k * 10 ** e), w = word(part(parts, "compact")), n = Number(clean(`${part(parts, "integer")}.${part(parts, "fraction") || 0}`));
            if (!w || !n) continue;
            const by = Math.round((k * 10 ** e) / n), all = LANG.scales.get(w) || [];
            if (!all.includes(by)) LANG.scales.set(w, [...all, by]);
          }
        }
        for (const style of ["long", "short"]) {
          const months = [{}, { day: "numeric" }, { year: "numeric" }].map((o) => new Intl.DateTimeFormat(l, { ...o, month: style, timeZone: "UTC" })), day = new Intl.DateTimeFormat(l, { weekday: style, timeZone: "UTC" });
          for (let i = 0; i < 12; i++) { const d = new Date(Date.UTC(2023, i, 2)); for (const f of months) name(LANG.months, part(f.formatToParts(d), "month"), i + 1); }
          for (let i = 0; i < 7; i++) name(LANG.days, day.format(new Date(Date.UTC(2023, 0, 1 + i))), i);
        }
      } catch {}
    }
    LANG.months.set("sept", 9);
    const any = (m) => [...m.keys()].sort((a, b) => b.length - a.length).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
    LANG.M = `(?<!\\p{L})(${any(LANG.months)})(?!\\p{L})\\.?`;
    LANG.W = rx(`(?<![\\p{L}\\d])(${any(LANG.days)})(?!\\p{L})\\.?,?`, "u");
    return LANG;
  }

  // ---------- numbers

  // What the word after a number multiplies it by. 1 beside another factor: the data may hold the number as shown
  // (12 min in minutes, in seconds or in hours).
  const SCALES = {
    k: 1e3, K: 1e3, M: 1e6, B: 1e9, b: 1e9, G: 1e9, T: 1e12, P: 1e15, E: 1e18, "μ": 1e-6, n: 1e-9,
    thousand: 1e3, thousands: 1e3, tsd: 1e3, million: 1e6, millions: 1e6, mn: 1e6, mln: 1e6, mio: 1e6, billion: 1e9, billions: 1e9, bn: 1e9, mrd: 1e9, mld: 1e9, md: 1e9,
    trillion: 1e12, trillions: 1e12, tn: 1e12, trn: 1e12, lakh: 1e5, lac: 1e5, lakhs: 1e5, cr: 1e7, crore: 1e7, crores: 1e7,
  };
  const TIMES = { ms: 1e-3, s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, d: 86400, day: 86400, days: 86400, w: 604800, wk: 604800, week: 604800, weeks: 604800 };
  const PREFIX = { k: 1e3, K: 1e3, M: 1e6, G: 1e9, T: 1e12, P: 1e15, m: 1e-3, c: 1e-2, "μ": 1e-6 };
  const SI = /^([kKMGTPmcμ])(i?B|b|bit|bps|Wh?|Hz|g|m|L|l|V|J|A|t|cal|Pa)$/;
  // {by: factors, size, pct, length read} of the unit a text starts with, or null
  function unitOf(text, money) {
    const skip = /^\s*(?:in\s+)?(?:\p{Sc}\s*)?/u.exec(text)[0].length, rest = text.slice(skip);
    const at = (by, n, more = {}) => ({ by, length: skip + n, ...more });
    let m;
    if ((m = /^(?:%|percent\b|per cent\b|pct\b|procent\b|prozent\b)(?!\s*-?points?)/i.exec(rest))) return at([0.01], m[0].length, { pct: true });
    if ((m = /^‰/.exec(rest))) return at([1e-3, 1], 1);
    if ((m = /^(?:pp|ppts?|p\.p\.|pts?|(?:%|percentage)\s*-?points?|points?)(?!\p{L})/iu.exec(rest))) return at([1, 0.01], m[0].length);
    if ((m = /^(?:bps?|basis points?)(?!\p{L})/iu.exec(rest))) return at([1, 1e-4], m[0].length);
    m = /^[\p{L}\p{M}]+(?: [\p{L}\p{M}]+)?/u.exec(rest);
    if (!m) return null;
    const { scales } = lang();
    for (const w of [m[0], m[0].split(" ")[0]]) {
      const low = w.toLowerCase(), own = scales.get(low) || [], size = (by, ...also) => at([by, ...also, ...own], w.length, { size: by });
      if (w === "m") return money ? size(1e6, 1e-3) : size(1e6, 1e-3, 1, ...per(60));
      if (low === "mm") return money ? size(1e6) : at([1, 1e-3], 2);
      if (w === "t") return money ? size(1e12) : size(1e12, 1);
      if (w === "L") return money ? size(1e5) : size(1e5, 1);
      if (w === "p") return size(1e-12, 1);
      if (Object.hasOwn(SCALES, w)) return size(SCALES[w]);
      if (Object.hasOwn(TIMES, low)) return at([1, ...per(TIMES[low])], w.length);
      if (w.length > 1 && Object.hasOwn(SCALES, low)) return size(SCALES[low]);
      const by = /^([kmgtp])i?b$/i.exec(w);
      if (by) { const e = "kmgtp".indexOf(by[1].toLowerCase()) + 1; return at([1, 1e3 ** e, 1024 ** e], w.length); }
      const si = SI.exec(w);
      if (si) return at([1, PREFIX[si[1]]], w.length);
      if (own.length) return size(own[0]);
    }
    // a language that writes no space after it: 1.2万円
    const run = /^[\u3000-\u9fff\uac00-\ud7af]/.test(rest) && [...scales.keys()].find((w) => rest.startsWith(w));
    return run ? at(scales.get(run), run.length, { size: scales.get(run)[0] }) : null;
  }
  // a time in seconds, as data in milliseconds, seconds, minutes, hours or days would have it
  function per(sec) { return [1e-3, 1, 60, 3600, 86400].map((u) => sec / u); }

  // The values the digits can stand for: [{n, half}], half being half of the last place shown.
  function amounts(body, comma) {
    const [num, exp = "0"] = body.toLowerCase().split("e"), spaced = /[ '_]/.test(num), b = num.replace(/[ '_]/g, "");
    const value = (int, frac) => ({ n: Number(`${int.replace(/[.,]/g, "") || 0}.${frac || 0}e${exp}`), half: 0.5 * 10 ** (Number(exp) - frac.length) });
    const seps = b.match(/[.,]/g) || [];
    if (!seps.length) return [value(b, "")];
    const last = seps[seps.length - 1], i = b.lastIndexOf(last), int = b.slice(0, i), frac = b.slice(i + 1);
    const grouped = (t) => /^\d{1,3}(?:[.,]\d{2,3})*[.,]\d{3}$/.test(t);
    if (seps.some((c) => c !== last)) return seps.filter((c) => c === last).length === 1 && grouped(int) ? [value(int, frac)] : [];
    if (seps.length > 1) return grouped(b) ? [value(b, "")] : [];
    if (spaced || frac.length !== 3 || !/^[1-9]\d{0,2}$/.test(int)) return [value(int, frac)];
    // 1,234 or 1.234: a thousand or a decimal. English reads the comma as thousands, and so does d3.format on any page.
    const both = [value(b, ""), value(int, frac)];
    return comma ? both : [both[last === "," ? 0 : 1]];
  }

  const FIGURE = rx(String.raw`(?<![\d.,])(?:\d{1,3}(?:[ '_]\d{3})+(?!\d)(?:[.,]\d+)?|\d+(?:[.,]\d+)*|[.,]\d+)(?:e[+-]?\d+(?![\p{L}\d]))?`, "giu");
  const MONEY = rx(String.raw`(?:(?<!\p{L})[A-Z]{0,3}\p{Sc}|(?<!\p{L})(?:[A-Z]{3}|Rs\.?|[Kk]r\.?|Fr\.?|R|zł))\s*$`, "u");
  const LESS = rx(String.raw`(?<!\p{L})(?:down|lower|fewer|less|below|under|behind|fell|drop|dropped|decrease|decreased|decline|declined|loss|lost|short|minus|minder|lager|omlaag|gedaald|weniger|niedriger|gesunken|moins|baisse|menos|baja)(?!\p{L})`, "iu");
  const ABOUT = rx(String.raw`(?:[~≈≃]|(?<!\p{L})(?:about|around|roughly|approx\.?|circa|ca\.?|ongeveer|rond|etwa|rund|environ))\s*$`, "iu");
  const OVER = rx(String.raw`(?:[>≥]|(?<!\p{L})(?:over|more than|at least|above))\s*$`, "iu");
  const UNDER = rx(String.raw`(?:[<≤]|(?<!\p{L})(?:under|less than|nearly|almost|below|up to))\s*$`, "iu");

  // The number a text shows: its first, past labels like Q3 and "Week 12:". Each reading is {amounts, signs, by, pct,
  // size, lo, hi, alone}: lo and hi are how far below and above what is shown the value may be, alone that the text
  // holds nothing but the number, its sign, currency and unit.
  function readNumber(t, comma) {
    const all = [...t.matchAll(FIGURE)];
    if (!all.length) return null;
    const label = (m) => { const b = t.slice(0, m.index); return /\p{L}-?$/u.test(b) && !MONEY.test(b); };
    const m = all.find((x) => !label(x)) || all[0];
    const ns = amounts(m[0], comma || /^,-/.test(t.slice(m.index + m[0].length)));   // 1.234,- is a whole amount
    if (!ns.length) return null;
    let pre = t.slice(0, m.index), post = t.slice(m.index + m[0].length), money = /^\s*(?:\p{Sc}|(?:EUR|USD|GBP|CHF|kr|zł)(?!\p{L}))/u.test(post);
    const only = all.length === 1;
    const sign = /([-+±])(\s*)$/;
    let sg = sign.exec(pre);
    if (sg) pre = pre.slice(0, sg.index);
    if (MONEY.test(pre)) { money = true; pre = pre.replace(MONEY, ""); if (!sg && (sg = sign.exec(pre))) pre = pre.slice(0, sg.index); }
    // %45, as Turkish writes it
    const ahead = /%\s*$/.test(pre) && !/\d\s*%\s*$/.test(pre), unit = ahead ? { by: [0.01], length: 0, pct: true } : unitOf(post, money);
    if (ahead) { pre = pre.replace(/%\s*$/, ""); if (!sg && (sg = sign.exec(pre))) pre = pre.slice(0, sg.index); }
    post = post.slice(unit ? unit.length : 0);
    let signs = [1];
    const inside = /\(\s*$/.test(pre) && /^[^()\d]*\)/.test(post);
    if (sg) {
      if (sg[1] === "-") signs = /[\p{L}\d]$/u.test(pre) ? [1] : sg[2] && pre.trim() ? [1, -1] : [-1];
    } else if (inside) {
      // brackets are a minus in accounts, and just brackets round a count or a share
      const before = pre.replace(/\(\s*$/, "").replace(MONEY, "").trim();
      signs = before || unit?.pct || (!money && !/\D/.test(m[0])) ? [1, -1] : [-1];
      if (!before && MONEY.test(pre.replace(/\(\s*$/, ""))) signs = [-1];
    } else if (/[▼↓⬇↘🔻]/u.test(pre) || (only && /[▼↓⬇↘🔻]/u.test(post))) signs = [-1];
    else if (/[▾]/.test(t) || LESS.test(t)) signs = [1, -1];
    // a round number after "about" or "over", or before a +, is right to its last digit that isn't 0
    const digits = /[.,]/.test(m[0]) && ns[0].half < 0.5 ? 0 : (/0*$/.exec(m[0].replace(/\D/g, ""))[0].length);
    const near = ABOUT.test(pre), over = OVER.test(pre) || /^\s*\+(?!\s*\d)/.test(post), under = UNDER.test(pre);
    // 120k can be 123,456 to two figures, as d3's .2s has it
    const whole = String(Math.round(ns[0].n)).length, figures = unit && unit.size >= 1e3 && ns[0].half === 0.5 ? Math.max(0, Math.min(digits, whole - 2)) : 0;
    const room = ns.map(({ n, half: last }) => {
      const half = last * 10 ** figures; const step = 2 * last * 10 ** (n ? digits : 0);
      return { n, lo: under ? step : near ? step / 2 : half, hi: over ? step : near ? step / 2 : half };
    });
    const left = (pre + post).replace(/[()▲▼△↑↓⬆⬇↗↘🔺🔻▴▾\s.,+-]/gu, "").replace(/\p{Sc}/gu, "").replace(/^(?:EUR|USD|GBP|CHF|kr|zł)$/, "");
    return { amounts: room, signs, by: unit ? unit.by : [1], pct: !!unit?.pct, size: unit?.size || 0, alone: only && !left };
  }
  const readNumbers = kept((t) => {
    const { comma } = lang(), i = t.search(/: \S/), parts = i > 0 ? [t.slice(0, i), t.slice(i + 2)] : [t];
    return parts.map((p) => readNumber(p, comma)).filter(Boolean);
  });

  // A length of time in parts: 1h 23m, 2 days 3 hours, 1:23:45, 3:45. {sec: the lengths it can be, step: its last part}
  const PARTS = "(\\d+(?:\\.\\d+)?)\\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)(?![a-z])";
  const CLOCK = rx(String.raw`(?<![\d:])(\d+):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?![\d:]|\s*[ap]\.?m)`, "i");
  const readLength = kept((t) => {
    const many = new RegExp(`${PARTS}(?:[\\s,]*(?:and )?${PARTS})+`, "i").exec(t);
    if (many) {
      const ps = [...many[0].matchAll(new RegExp(PARTS, "gi"))].map((m) => [Number(m[1]), TIMES[m[2].toLowerCase()]]);
      return { sec: [ps.reduce((s, [n, u]) => s + n * u, 0)], step: ps[ps.length - 1][1] };
    }
    const c = CLOCK.exec(t);
    if (!c) return null;
    const [a, b, d] = [Number(c[1]), Number(c[2]), Number(c[3])];
    return c[3] ? { sec: [a * 3600 + b * 60 + d], step: 1 } : { sec: [a * 60 + b, (a * 60 + b) * 60], step: 1 };
  });

  // The unit a field's name gives its numbers: revenue_mln, popThousands.
  const nameUnit = kept((name) => {
    const m = /(?:^|[^a-z])(k|thousands?|mm?|mn|mln|millions?|bn?|billions?|tn?|trillions?)(?![a-z])/.exec(name.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase());
    return m ? { k: 1e3, t: m[1].startsWith("th") ? 1e3 : 1e12, m: 1e6, b: 1e9 }[m[1][0]] : 0;
  });

  // The unit a name says outright, as its last word: revenue_k, sales_mln. Not distance_m, which may be metres, nor
  // 401k. A value too big to be in that unit (5,000,000 in sales_mln) is taken as it stands.
  const inUnitBelow = kept((name) => {
    const m = /(?:^|[^a-z\d])(k|thousands?|mln|millions?|bn|billions?)$/.exec(name.replace(/([a-z\d])([A-Z])/g, "$1_$2").toLowerCase());
    return m ? { k: 1e4, t: 1e4, m: 1e6, b: 1e9 }[m[1][0]] : 0;
  });

  // Whether a number is what one of the readings says. about: {name, wide()}, wide being whether its column has values
  // past 1: a share is kept as 0.34 or as 34, so 0.45% is right for 0.45 only where the column is in percents.
  function isNumber(reads, value, about) {
    const unit = about.name ? nameUnit(about.name) : 0, outright = about.name && Math.abs(value) < inUnitBelow(about.name);
    const percents = /pct|perc/i.test(about.name || "");
    const is = ({ n, lo, hi }, x) => { const eps = 1e-9 * Math.abs(x) + 1e-15; return x >= n - lo - eps && x <= n + hi + eps; };
    return reads.some((r) => {
      const by = !r.pct ? r.by : percents && (Math.abs(value) > 1 || (about.wide && about.wide())) ? [1] : Math.abs(value) >= 1 || percents || (about.wide && about.wide()) ? [...r.by, 1] : r.by;
      const values = unit && r.size >= 1e3 ? (outright ? [value * unit] : [value, value * unit]) : [value];
      return values.some((v) => by.some((f) => r.signs.some((s) => r.amounts.some((a) => is(a, (s * v) / f)))));
    });
  }

  // ---------- dates

  const civil = (y, m, d, more = {}) => ({ y, m, d, ...more });
  const utcOf = (ms) => { const x = new Date(ms); return civil(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), { h: x.getUTCHours(), min: x.getUTCMinutes(), ms }); };
  const hereOf = (ms) => { const x = new Date(ms); return civil(x.getFullYear(), x.getMonth() + 1, x.getDate(), { h: x.getHours(), min: x.getMinutes(), ms }); };
  const weekdayOf = (c) => new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay();
  // the numbers a day's week can have: ISO, and counted from the year's first Sunday or Monday
  function weeksOf(c) {
    const day = Math.round((Date.UTC(c.y, c.m - 1, c.d) - Date.UTC(c.y, 0, 1)) / 864e5), wd = weekdayOf(c);
    const th = new Date(Date.UTC(c.y, c.m - 1, c.d + 3 - ((wd + 6) % 7))), iso = 1 + Math.floor((th - Date.UTC(th.getUTCFullYear(), 0, 1)) / 864e5 / 7);
    return [iso, Math.floor((day + 7 - wd) / 7), Math.floor((day + 7 - ((wd + 6) % 7)) / 7)];
  }

  // The dates a text can be: [{y, m, d: [first, last of a range], q, w, wd, h, min, pm, ago}], with only what it shows;
  // y under 100 is the year's last two digits. rest is what the text holds besides, loose that its form is also that of
  // a plain number. null when it shows no date.
  const TIME = rx(String.raw`(?<![\d:])(\d{1,2}):(\d\d)(?::\d\d(?:\.\d+)?)?\s*(?:([ap])\.?m\b\.?)?(?:\s*(?:z|utc|gmt)\b)?(?:\s*[+-]\d\d:?\d\d)?|(?<!\d)(\d{1,2})\s*([ap])\.?m\b\.?`, "");
  const readDates = kept((text) => {
    if (!READS) return null;
    const { M, W, months, days } = lang();
    let t = clean(text).toLowerCase(), m, loose = false;
    const cut = (x) => { t = `${t.slice(0, x.index)} ${t.slice(x.index + x[0].length)}`.trim(); };
    const also = {};
    const DAY = 864e5, UNIT = { second: 1e3, sec: 1e3, s: 1e3, minute: 6e4, min: 6e4, m: 6e4, hour: 36e5, hr: 36e5, h: 36e5, day: DAY, d: DAY, week: 7 * DAY, w: 7 * DAY, month: 30.4 * DAY, mo: 30.4 * DAY, year: 365.25 * DAY, y: 365.25 * DAY };
    const span = "(\\d+|an?|one)\\s*(second|sec|s|minute|min|m|hour|hr|h|day|d|week|w|month|mo|year|y)s?";
    if ((m = new RegExp(`(?<!\\p{L})(?:${span} ago|(in) ${span}|(today|yesterday|tomorrow|just now))(?!\\p{L})`, "u").exec(t))) {
      const n = (x) => (/^\d/.test(x) ? Number(x) : 1);
      const ago = m[6] ? { n: { yesterday: 1, tomorrow: -1 }[m[6]] || 0, unit: m[6] === "just now" ? 6e4 : DAY } : m[3] ? { n: -n(m[4]), unit: UNIT[m[5]] } : { n: n(m[1]), unit: UNIT[m[2]] };
      return { dates: [{ ago }], rest: "", loose: false };
    }
    t = t.replace(/(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]/, "$1-$2-$3").replace(/(\d{4})\s*[年년]\s*(\d{1,2})\s*[月월]/, "$1-$2").replace(/(\d{1,2})\s*[月월]\s*(\d{1,2})\s*[日일]/, "$1/$2").replace(/(\d)t(\d)/, "$1 $2").replace(/(\d\.) (?=\d)/g, "$1");
    if ((m = TIME.exec(t))) {
      also.h = Number(m[1] ?? m[4]); also.min = m[2] === undefined ? undefined : Number(m[2]);
      if (m[3] || m[5]) also.pm = (m[3] || m[5]) === "p";
      cut(m);
    }
    const first = (...res) => res.map(([re, of]) => { const x = new RegExp(re, "u").exec(t); return x && { x, of }; }).filter(Boolean).sort((a, b) => a.x.index - b.x.index)[0];
    const n = (x) => Number(String(x).replace("'", "")), year = (x) => (x === undefined ? {} : { y: n(x) });
    const range = (a, b) => (b === undefined ? [n(a)] : [n(a), n(b)]);
    const TH = "(?:st|nd|rd|th|er|[.ºª])?", Y = "'?\\d{2}|\\d{4}";
    const shapes = [
      [["(?<!\\d)(\\d{4})([-/.])(\\d{1,2})\\2(\\d{1,2})(?!\\d)", (x) => [{ y: n(x[1]), m: n(x[3]), d: [n(x[4])] }]]],
      [["(?<!\\d)(\\d{1,2})([-/.])(\\d{1,2})\\2(\\d{4}|\\d{2})(?!\\d)", (x) => [{ m: n(x[1]), d: [n(x[3])], y: n(x[4]) }, { d: [n(x[1])], m: n(x[3]), y: n(x[4]) }, ...(x[4].length === 2 ? [{ y: n(x[1]), m: n(x[3]), d: [n(x[4])] }] : [])]]],
      [["(?<!\\d)(\\d{4})[\\s-]*q([1-4])(?!\\d)", (x) => [{ y: n(x[1]), q: n(x[2]) }]], [`(?<!\\p{L})q([1-4])(?!\\d)(?:[\\s,/-]*(\\d{4}|'?\\d{2})(?!\\d))?`, (x) => [{ q: n(x[1]), ...year(x[2]) }]]],
      [["(?<!\\d)(\\d{4})[\\s-]*w(\\d{1,2})(?!\\d)", (x) => [{ y: n(x[1]), w: n(x[2]) }]], ["(?<!\\p{L})(?:week|wk|kw|w)\\s*(\\d{1,2})(?!\\d)(?:[\\s,/-]+(\\d{4}))?", (x) => [{ w: n(x[1]), ...year(x[2]) }]]],
      [
        [`(?<!\\d)(\\d{4})[\\s./,-]*${M}(?:[\\s./-]*(\\d{1,2})${TH}(?!\\d))?`, (x) => [{ y: n(x[1]), m: months.get(x[2]), ...(x[3] ? { d: [n(x[3])] } : {}) }]],
        [`${M}[\\s./-]*(\\d{1,2})${TH}(?![\\d:])(?:\\s*[-—]\\s*(\\d{1,2})${TH}(?!\\d))?(?:,?\\s*('\\d{2}|\\d{4})(?!\\d))?`, (x) => [{ m: months.get(x[1]), d: range(x[2], x[3]), ...year(x[4]) }, ...(x[3] || x[4] ? [] : [{ m: months.get(x[1]), y: n(x[2]), monthly: true }])]],
        [`${M},?(?:\\s+(?:de|of))?[\\s./-]*(\\d{4}|'\\d{2})(?!\\d)`, (x) => [{ m: months.get(x[1]), y: n(x[2]) }]],
        [`(?<!\\d)(\\d{1,2})${TH}(?:\\s*[-—]\\s*(\\d{1,2})${TH})?(?:\\s+(?:of|de))?[\\s./-]*${M}(?:,?(?:\\s+(?:de|of))?[\\s./-]*(${Y})(?!\\d))?`, (x) => [{ d: range(x[1], x[2]), m: months.get(x[3]), ...year(x[4]) }]],
        [M, (x) => [{ m: months.get(x[1]) }]],
      ],
      // 5 maart 2024 on a page that isn't in Dutch: the day and the year
      [["(?<!\\d)(\\d{1,2})\\.?\\s+\\p{L}+\\.?\\s+(\\d{4})(?!\\d)", (x) => [{ d: [n(x[1])], y: n(x[2]) }]]],
      [["(?<!\\d)(\\d{4})[-/.](\\d{1,2})(?![\\d])", (x) => [{ y: n(x[1]), m: n(x[2]) }]], ["(?<!\\d)(\\d{1,2})[-/.](\\d{4})(?!\\d)", (x) => [{ m: n(x[1]), y: n(x[2]) }]]],
      [["(?<!\\d)(\\d{1,2})[-/.](\\d{1,2})\\.?(?!\\d)", (x) => ((loose = true), [{ m: n(x[1]), d: [n(x[2])] }, { d: [n(x[1])], m: n(x[2]) }])]],
      [["(?<![\\d.,])(1[89]\\d{2}|2[01]\\d{2})(?![\\d.,]\\d|\\d)", (x) => ((loose = true), [{ y: n(x[1]) }])]],
      [["^(\\d{1,2})(?:st|nd|rd|th|\\.)?$", (x) => ((loose = true), [{ d: [n(x[1])] }])]],
    ];
    let dates = [{}], weak = true;
    for (const s of shapes) {
      const hit = first(...s);
      if (!hit) continue;
      dates = hit.of(hit.x).filter((c) => (c.m === undefined || (c.m >= 1 && c.m <= 12)) && (!c.d || c.d.every((d) => d >= 1 && d <= 31)) && (c.w === undefined || c.w <= 53));
      weak = dates.every((c) => Object.keys(c).length === 1);
      cut(hit.x);
      break;
    }
    if ((m = W.exec(t))) { also.wd = days.get(m[1]); cut(m); }
    // a year, a month or a weekday beside digits that were not understood is not all the text says
    if (weak && /\d/.test(t)) return null;
    dates = dates.map((c) => ({ ...c, ...also })).filter((c) => Object.values(c).some((v) => v !== undefined));
    return dates.length ? { dates, rest: t.replace(/[^\p{L}\p{N}]+/gu, ""), loose } : null;
  });

  // The days the data's own date stands for: one for a plain date; for a moment, its day as written, in UTC and here.
  // null when the data holds no date.
  const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d\d)(?::\d\d(?:\.\d+)?)?\s*(Z|UTC|GMT|[+-]\d\d(?::?\d\d)?)?)?$/i;
  const datesIn = kept((s) => {
    const m = ISO.exec(s);
    if (m) {
      const [y, mo, d, h, min] = m.slice(1, 6).map((x) => (x === undefined ? undefined : Number(x)));
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      const own = civil(y, mo, d, { h, min, ms: new Date(y, mo - 1, d, h || 0, min || 0).getTime() });
      if (!m[6]) return [own];
      const off = /^[+-]/.test(m[6]) ? (m[6][0] === "-" ? -1 : 1) * (Number(m[6].slice(1, 3)) * 60 + Number(m[6].slice(3).replace(":", "") || 0)) : 0;
      const ms = Date.UTC(y, mo - 1, d, h, min) - off * 6e4;
      return [{ ...own, ms }, utcOf(ms), hereOf(ms)];
    }
    if (s.length > 40) return null;
    const r = readDates(s);
    if (!r || r.loose || r.rest || r.dates[0].ago) return null;
    const zoned = /(?:z|utc|gmt|[+-]\d\d:?\d\d)\)?$/i.test(s) ? Date.parse(s) : NaN;
    return [...r.dates.flatMap((c) => {
      const y = c.y !== undefined && c.y < 100 ? 2000 + c.y : c.y;
      if (c.w === undefined) return [{ ...c, y, d: c.d && c.d[0], ...(c.pm === undefined ? {} : { h: (c.h % 12) + (c.pm ? 12 : 0) }) }];
      // a week is its Monday, or the Sunday before it
      const jan4 = new Date(Date.UTC(y || 2024, 0, 4)), mon = 4 - ((jan4.getUTCDay() + 6) % 7) + (c.w - 1) * 7;
      return [mon, mon - 1].map((d) => { const x = new Date(Date.UTC(y || 2024, 0, d)); return { ...civil(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate()), w: c.w, wy: y }; });
    }), ...(isNaN(zoned) ? [] : [utcOf(zoned), hereOf(zoned)])];
  });
  // a number that holds a date: milliseconds or seconds since 1970, 20240305, 202403; or just a month, a weekday, an hour
  function datesOfNumber(v) {
    const out = [], whole = Number.isInteger(v), a = Math.abs(v);
    if (a >= 1e11 && a < 8.64e15) out.push(utcOf(v), hereOf(v));
    else if (a >= 1e8) out.push(utcOf(v * 1e3), hereOf(v * 1e3));
    if (whole && v >= 18000101 && v <= 21991231) out.push(civil(Math.floor(v / 1e4), Math.floor(v / 100) % 100, v % 100));
    if (whole && v >= 180001 && v <= 219912) out.push(civil(Math.floor(v / 100), v % 100, undefined));
    if (whole && v >= 1 && v <= 12) out.push({ m: v });
    if (whole && v >= 0 && v <= 7) out.push({ wd: v % 7 });
    if (whole && v >= 0 && v <= 24) out.push({ h: v % 24, min: 0 });
    return out;
  }
  function daysOf(v) {
    const time = v && typeof v.getTime === "function" ? v.getTime() : null;
    return time !== null ? (isNaN(time) ? [] : [utcOf(time), hereOf(time)]) : typeof v === "number" ? datesOfNumber(v) : datesIn(clean(v ?? "")) || [];
  }
  function isDate(read, days) {
    const same = (c, o) => {
      if (c.ago) return o.ms !== undefined && Math.abs((Date.now() - o.ms) / c.ago.unit - c.ago.n) <= 1.5;
      const full = o.y !== undefined && o.m !== undefined && o.d !== undefined;
      if (c.y !== undefined && o.y !== undefined && (c.y < 100 ? o.y % 100 !== c.y : o.y !== c.y && !(c.w !== undefined && Math.abs(o.y - c.y) === 1))) return false;
      if (c.m !== undefined && (o.m === undefined ? o.q !== undefined && Math.ceil(c.m / 3) !== o.q : o.m !== c.m)) return false;
      if (c.m !== undefined && o.m === undefined && o.q === undefined && o.y === undefined) return false;
      // Mar 24 is March of 2024 only beside data by the month
      if (c.monthly && (o.d ?? 1) !== 1) return false;
      // a month as data is its first day
      if (c.d && !c.d.includes(o.d === undefined && c.m !== undefined ? 1 : o.d)) return false;
      if (c.q !== undefined && c.q !== (o.q ?? (o.m === undefined ? -1 : Math.ceil(o.m / 3)))) return false;
      if (c.w !== undefined && !(o.w !== undefined ? o.w === c.w : full && weeksOf(o).includes(c.w))) return false;
      if (c.wd !== undefined && c.wd !== (full ? weekdayOf(o) : o.wd ?? c.wd)) return false;
      if (c.h !== undefined) {
        // a time beside a plain date says nothing the data can deny; a time alone has to be the data's
        if (o.h === undefined) return c.d !== undefined;
        if (c.pm === undefined ? o.h % 12 !== c.h % 12 || (c.h > 12 && o.h !== c.h) : o.h !== (c.h % 12) + (c.pm ? 12 : 0)) return false;
        if (c.min !== undefined && o.min !== undefined && c.min !== o.min) return false;
      }
      return c.wd === undefined || full || o.wd !== undefined || Object.keys(c).length > 1;
    };
    return read.dates.some((c) => days.some((o) => same(c, o)));
  }

  // How the page's and the browser's language write a day, for the forms readDates doesn't know.
  const STYLES = [{}, ...["short", "medium", "long", "full"].flatMap((dateStyle) => [{ dateStyle }, { dateStyle, timeStyle: "short" }]), ...["short", "long"].flatMap((month) => [{ month }, { month, day: "numeric" }, { month, year: "numeric" }, { month, day: "numeric", weekday: "short" }])];
  let FORMS = null;
  const forms = kept((at) => {
    if (!FORMS) FORMS = lang().list.filter((l) => !/^en\b/i.test(l)).flatMap((l) => STYLES.map((o) => { try { return new Intl.DateTimeFormat(l, { ...o, timeZone: "UTC" }); } catch { return null; } })).filter(Boolean);
    return new Set(FORMS.map((f) => clean(f.format(Number(at)))));
  });
  // plain: a form that is also that of a number (3.5, 1952) may be a date
  const isDay = (shown, days, plain = true) => { const r = readDates(shown); return (!!r && (plain || !r.loose) && isDate(r, days)) || days.some((o) => o.y !== undefined && o.m !== undefined && forms(String(Date.UTC(o.y, o.m - 1, o.d ?? 1, o.h || 0, o.min || 0))).has(shown)); };

  // ---------- words

  const NOT = /^(?:not|no|non|never|without|un|partly|partially|isn|aren|wasn|don|doesn|didn|niet|geen|nicht|kein|keine|ohne|pas|sans|sin|não)$/;
  // The same words, or some of them (a name cut short, a word beside it), as long as what differs isn't a "not".
  function sameWords(shown, text) {
    const words = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").replace(/(^| )v(?=\d)/g, "$1").trim(), a = words(shown), b = words(text);
    if (!a || !b) return false;
    if (a === b) return true;
    if (shown.includes("...")) { const [head, ...tail] = shown.split("...").map(words); if (b.startsWith(head) && b.endsWith(tail.join(" "))) return true; }
    const [long, part] = a.length > b.length ? [a, b] : [b, a], at = ` ${long} `.indexOf(` ${part} `);
    return at >= 0 && !`${long.slice(0, at)} ${long.slice(at + part.length)}`.split(" ").some((w) => NOT.test(w));
  }

  function agrees(shown, value, about = {}) {
    if (!READS) return true;
    shown = clean(shown);
    const nothing = value == null || (typeof value === "number" && !Number.isFinite(value));
    if (nothing) return NONE.test(shown) || (/^[-+]?∞$/.test(shown) && Math.abs(value) === Infinity);
    if (Array.isArray(value)) value = value.join(", ");
    if (typeof value === "object" && typeof value.getTime === "function") { return isNaN(value) ? NONE.test(shown) : isDay(shown, daysOf(value)); }
    if (typeof value === "object") return Object.values(value).some((v) => v !== null && agrees(shown, v, about));
    const text = clean(value);
    if (!text) return NONE.test(shown);
    if (shown === text || shown.toLowerCase() === text.toLowerCase()) return true;
    if (!shown || JUNK.test(shown)) return false;
    if (/^(?:true|false)$/i.test(text) && (/^true$/i.test(text) ? /^(?:yes|y|on|1|[✓✔✅☑]|ja|oui|sí)\ufe0f?$/i : /^(?:no|n|off|0|[✗✘✕❌×-]|nee|nein|non)\ufe0f?$/i).test(shown)) return true;
    const data = typeof value === "number" ? [value] : numbersIn(text);
    if (data) {
      if (ZERO.test(shown)) return data.includes(0);
      const long = readLength(shown);
      if (!long && data.some((v) => isNumber(readNumbers(shown), v, about))) return true;
      if (long && data.some((v) => long.sec.some((s) => [1e-3, 1, 60, 3600, 86400].some((u) => Math.abs(s - Math.abs(v) * u) <= long.step * (1 + 1e-9))))) return true;
      return isDay(shown, data.flatMap(datesOfNumber), false);
    }
    if (NONE.test(shown)) return false;
    const days = datesIn(text);
    if (days) return isDay(shown, days);
    return sameWords(shown, text);
  }
  // the values a text of the data holds when it is nothing but a number (1.234,50 €, 45%, (1,200)), else null
  const numbersIn = kept((t) => {
    if (datesIn(t)) return null;
    const r = readNumber(t, true);
    if (!r || !r.alone) return null;
    const by = r.pct ? [0.01, 1] : r.size ? [r.size] : [1];
    return by.flatMap((f) => r.signs.flatMap((s) => r.amounts.map((a) => s * a.n * f)));
  });

  // ---------- a mark on the page

  const shownOf = (el) => el.textContent.replace(/\s+/g, " ").trim();
  const NO_TEXT = new Set(["INPUT", "TEXTAREA", "SELECT", "PROGRESS", "METER", "IMG", "VIDEO"]);
  // Nothing written, but something drawn: a bar, a dot, an icon. Only a mark with nothing to it counts as empty.
  function blankIsDrawn(el) {
    if (el.children.length) return true;
    const was = JSON.parse(el.getAttribute("data-oa-own") || "{}");      // null: only the reader put it there
    const plain = (a) => a.name === "id" || was[a.name] === null || a.name.startsWith("data-") || (a.name === "class" && (el.tagName === "TD" || el.classList.contains("dash-skeleton") || a.value.split(/\s+/).every((c) => !c || c.startsWith("oa-"))));
    return !Array.from(el.attributes).every(plain);
  }
  const said = (v) => { const s = typeof v === "number" ? String(v) : JSON.stringify(v) ?? String(v); return s.length > 200 ? `${s.slice(0, 200)}…` : s; };
  const wideOf = new WeakMap();   // rows -> field -> whether it holds numbers past 1
  function wide(rows, field) {
    let f = wideOf.get(rows);
    if (!f) wideOf.set(rows, (f = new Map()));
    if (!f.has(field)) f.set(field, rows.some((r) => r && r[field] !== "" && Math.abs(Number(r[field])) > 1));
    return f.get(field);
  }
  // Whether a mark shows its value. The unit may stand outside the mark: in the text right after it, or in its column's
  // heading ("Share (%)").
  function fits(el, shown, value, { rows, source, field, th }) {
    if (shown === String(value) && !JUNK.test(shown)) return true;
    const about = { name: field || source, wide: rows && field ? () => wide(rows, field) : null };
    if (agrees(shown, value, about)) return true;
    if (!/\d\)?$/.test(shown)) return false;
    const next = th ? (/[([]\s*([^)\]]+)[)\]]\s*$|(%)\s*$/.exec(shownOf(th)) || []).slice(1).find(Boolean) : el.nextSibling && el.nextSibling.textContent.trim().slice(0, 20);
    return !!next && /^[^\d\s]/.test(next) && !!unitOf(clean(next), false) && agrees(`${shown} ${next}`, value, about);
  }

  function markProblems() {
    const out = [];
    const root = rootEl();
    if (!root) return out;
    for (const el of root.querySelectorAll("[data-source]")) {
      if (!visible(el) || el.tagName === "TH" || el.closest(".oa-ui")) continue;
      const src = sourceOf(el);
      if (!datasets[src] && !calcs.has(src)) { out.push({ where: whereOf(el), problem: `data-source="${src}" names no dataset or calc; there are ${[...Object.keys(datasets), ...calcs.keys()].slice(0, 12).join(", ") || "none"}`, source: src }); continue; }
      if (el.tagName === "TABLE") continue;
      const r = calcs.has(src) ? calcResult(src) : results.get(src);
      if (!r || r.status !== "ok") continue;
      const field = el.getAttribute("data-field");
      const shown = shownOf(el);
      if (el.querySelector("svg, canvas") || NO_TEXT.has(el.tagName)) continue;
      const none = !shown || NONE.test(clean(shown));
      let value, rows = null;
      if (field == null) {
        if (!isFigure(el) || Array.isArray(r.data)) continue;
        if (isRow(r.data) && calcs.has(src)) {
          const one = readNumbers(clean(shown));
          if (one.length === 1 && one[0].alone && !fits(el, shown, r.data, { source: src })) out.push({ where: whereOf(el), problem: `shows "${shown.slice(0, 60)}" and none of ${src}'s values is that: name the one it shows with data-field`, source: src });
        }
        if (r.data && typeof r.data === "object") continue;
        value = r.data;
      } else {
        rows = rowsOf(r);
        const i = rowIndex(el, rows);
        // nothing shown where there is no row or no such field is right
        if (none && (i < 0 || !(field in rows[i]))) continue;
        if (i < 0) { out.push({ where: whereOf(el), problem: `${src} has no row for ${el.getAttribute("data-where") || (el.hasAttribute("data-row") ? `data-row="${el.getAttribute("data-row")}"` : "this mark (give data-row or data-where)")}`, source: src }); continue; }
        if (!Object.hasOwn(rows[i], field)) { out.push({ where: whereOf(el), problem: `${src} has no field ${field}; it has ${Object.keys(rows[i]).slice(0, 12).join(", ")}`, source: src }); continue; }
        value = rows[i][field];
      }
      if (!shown && blankIsDrawn(el)) continue;
      const of = field == null ? 0 : fitting(el, rows);
      if (!fits(el, shown, value, { rows, source: src, field })) out.push({ where: whereOf(el), problem: `shows ${shown ? `"${shown.slice(0, 60)}"` : "nothing"} but ${src}${field ? `.${field}` : ""} is ${said(value)}${of > 1 ? ` (the first of ${of} rows with ${el.getAttribute("data-where")})` : ""}`, source: src, field, shown, value, el });
    }
    const rowsIn = new Map();   // source -> its rows
    for (const td of root.querySelectorAll("td[data-oa-field]")) {
      const c = tableCells.get(td);
      if (!c) continue;
      if (!rowsIn.has(c.source)) rowsIn.set(c.source, rowsOf(calcs.has(c.source) ? calcResult(c.source) : results.get(c.source)));
      const rows = rowsIn.get(c.source), row = rows[c.row];
      if (!row) continue;
      const shown = shownOf(td);
      if ((!shown && blankIsDrawn(td)) || c.named) continue;   // a row with data-key may show its key under another name
      if (!fits(td, shown, row[c.field], { ...c, rows })) out.push({ where: whereOf(td), problem: `a cell shows ${shown ? `"${shown.slice(0, 60)}"` : "nothing"} but ${c.source}.${c.field} for ${c.key.join(", ")} is ${said(row[c.field])}`, source: c.source, field: c.field, shown, value: row[c.field], el: td });
    }
    for (const t of root.querySelectorAll("table[data-source][data-row-key]")) {
      if (!visible(t)) continue;
      const heads = headsOf(t).map((th) => th?.getAttribute("data-field"));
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
    reader.bare?.(clone);
    clone.querySelectorAll("script, style, link, template, noscript, .oa-ui").forEach((n) => n.remove());
    clone.querySelectorAll("svg, canvas, img, picture, video").forEach((n) => { const img = document.createElement("img"); const l = n.closest("[data-oa-says]")?.getAttribute("data-oa-says") || n.getAttribute("aria-label") || n.getAttribute("alt"); if (l) img.setAttribute("aria-label", l); n.replaceWith(img); });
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
    const sources = dict({});
    for (const id of requested) {
      const r = results.get(id);
      sources[id] = { status: r ? r.status : "loading", rows: r && Array.isArray(r.data) ? r.data.length : r && r.status === "ok" ? 1 : 0, ...(r && r.message ? { message: r.message } : {}), ...(r && r.value !== undefined && !(r.data && r.data.length) ? { value: true } : {}) };
      if (r && r.status === "ok" && r.value !== undefined && !loaders.has(id) && !valueRead.has(id)) problems.push({ what: `the source ${id} came back as a value, not rows, and nothing reads it: make rows of it with dash.loader('${id}', {fn})`, where: `datasets/${id}` });
      if (r && r.status === "ok" && r.truncated && !cutRead) problems.push({ what: `the source ${id} has more rows than the ${(Array.isArray(r.data) ? r.data.length : 0).toLocaleString("en-US")} that came, so a total of them is too low: ask it for fewer rows, or say on the page that some are missing (dash.data('${id}').truncated)`, where: `datasets/${id}` });
      if (r && r.status === "error") problems.push({ what: `the source ${id} didn't load: ${r.message || "no message"}`, where: `datasets/${id}` });
    }
    for (const [id, c] of calcs) { sources[id] = sources[id] || { status: c.cache ? c.cache.status : "unused", calc: true, ...(c.cache && c.cache.message ? { message: c.cache.message } : {}) }; }
    const marks = flagOff(markProblems());
    for (const m of marks) problems.push({ what: m.problem, where: m.where });
    // the formats' markup (a Visual short's chapters and captions, a Scrollyteller's steps, data-read): viewer/dash-formats.js
    try { for (const e of (window.__oaFormatChecks ? window.__oaFormatChecks() : [])) problems.push({ what: e.what, where: e.where }); } catch {}
    const st = state || (loadingIds.length ? "still_loading" : problems.length ? "failed" : "passed");
    // what is right, but could say more to whoever can't see it
    let hints = []; try { hints = dedupe(reader.hints?.() || []).slice(0, 20); } catch {}
    const check = { state: st, page: dedupe(problems).slice(0, 60), ...(hints.length ? { hints } : {}), at, ...(loadingIds.length ? { loading: loadingIds } : {}) };
    const runs = st === "passed" ? null : { sources, errors: dedupe(errors).slice(0, 40).map(({ what, where }) => ({ what, where })), marks: marks.slice(0, 60), at };
    const pg = pageHtml();
    const filters = {};
    for (const [k, v] of Object.entries(setVals)) if (JSON.stringify(v) !== JSON.stringify(defaults[k])) filters[k] = v;
    const page = { at, width: window.innerWidth, filters, html: pg.html, ...(pg.truncated ? { truncated: true } : {}) };
    const sig = JSON.stringify([check.state, check.page, hints, runs && runs.sources, page.html, filters]);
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
      if (typeof m.value === "string" && m.value.length > 500) m.value = `${m.value.slice(0, 500)}…`;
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
    source: '<path d="M12 4 4 8l8 4 8-4-8-4zM4 12l8 4 8-4M4 16l8 4 8-4"/>',
    kind: '<path d="M5 19v-7M12 19V5M19 19v-10"/>',
    menu: '<g fill="currentColor" stroke="none"><circle cx="5.5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18.5" cy="12" r="1.6"/></g>',
    ask: '<path d="M12 4.5c.6 3.6 1.9 5.9 6.5 7.5-4.6 1.6-5.9 3.9-6.5 7.5-.6-3.6-1.9-5.9-6.5-7.5 4.6-1.6 5.9-3.9 6.5-7.5z"/>',
    bold: '<path d="M7.5 5h5.25a3.25 3.25 0 0 1 0 6.5H7.5zM7.5 11.5h6a3.5 3.5 0 0 1 0 7h-6z"/>',
    italic: '<path d="M10 5h8M6 19h8M14.5 5l-5 14"/>',
    source: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>',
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
  // at: the press, {x, y, hit}: which mark of a drawing it was on, or which number in words that nothing ties to the data
  function infoOf(el, at = null) {
    const info = whatIs(el);
    if (!at?.hit || !el.contains(at.hit)) return info;
    if (info.kind === "chart") { const mark = markAt(at.hit, el); if (mark) return { ...info, mark }; }
    // (a sentence that names a record of ten numbers names none of them)
    const record = info.kind === "figure" && !info.field && isRow(resultOf(info.source)?.data);
    if (info.value != null && info.kind !== "chart" && !record) return info;
    const drawn = at.hit.closest("[data-draw]"), ids = [...new Set([info.source, ...depsOf(at.hit)].filter(Boolean))], n = numberAt(at, at.hit), of = n && ids.length ? fieldOf(n, at.hit, ids, info.source) : null;
    if (of) return { ...info, kind: "figure", untied: undefined, key: null, shown: n, ...of };
    if (record || (n && drawn && !info.source && ids.length)) return { ...info, kind: "figure", source: info.source || ids[0], field: null, row: null, value: null, shown: n || info.text, untied: true };
    return n && !(drawn && ids.length) && !at.hit.closest("h1, h2, h3, h4, h5, h6") ? { ...info, loose: n } : info;
  }
  function whatIs(el) {
    const idEl = el.closest("[id]:not(#dash-root)");
    const part = movableOf(el);
    // block: the heading over it, as the page has it: a chart and a table beside each other can be of the same numbers
    const block = String(reader.nameOf?.(el.tagName === "TD" && tableCells.has(el) ? el.closest("table") : el) || "").slice(0, 100);
    const base = { elId: idEl ? idEl.id : null, ...(part ? { part: part.id } : {}), ...(block ? { block } : {}), text: el.textContent.replace(/\s+/g, " ").trim().slice(0, 140) };
    if (el.tagName === "TD" && tableCells.has(el)) {
      const c = tableCells.get(el);
      const rows = rowsOf(calcs.has(c.source) ? calcResult(c.source) : results.get(c.source));
      const raw = rows[c.row] && rows[c.row][c.field];
      return { ...base, kind: "cell", source: c.source, field: c.field, row: c.row, key: c.key, value: valueText(raw), shown: base.text, ...(rows[c.row] && !c.named && !(!base.text && blankIsDrawn(el)) && !fits(el, shownOf(el), raw, { ...c, rows }) ? { off: true } : {}) };
    }
    const src = sourceOf(el);
    if (src && isFigure(el)) {
      const field = el.getAttribute("data-field");
      const r = calcs.has(src) ? calcResult(src) : results.get(src);
      let value = null, row = null, key = null, off = false;   // no value: nothing in the data is tied to it
      if (r && r.status === "ok") {
        if (field) { const rows = rowsOf(r); row = rowIndex(el, rows); if (row >= 0 && Object.hasOwn(rows[row], field)) { value = valueText(rows[row][field]); off = !!base.text && !fits(el, shownOf(el), rows[row][field], { rows, source: src, field }); } }
        else if (!Array.isArray(r.data)) { value = valueText(r.data); off = !!base.text && !(r.data && typeof r.data === "object") && !fits(el, shownOf(el), r.data, { source: src }); }
      }
      const at = el.getAttribute("data-where") ? whereOfRow(el.getAttribute("data-where")).map(([c, v]) => [c, decoded(v)]) : null;
      if (at) key = at.map(([, v]) => v);
      return { ...base, kind: "figure", source: src, field: field || null, row, key, ...(at ? { where: Object.fromEntries(at) } : {}), value, shown: base.text, ...(value == null && r && r.status === "ok" ? { untied: true } : {}), ...(off ? { off: true } : {}) };
    }
    // a chart: which drawing it is, for Show as (the page changes its kind by hand: dash.js setKind)
    if (src) return { ...base, kind: el.tagName === "TABLE" ? "table" : "chart", source: src, field: null, value: null, ...(el.tagName !== "TABLE" && el.getAttribute("data-draw") ? { draw: el.getAttribute("data-draw") } : {}) };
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

  // The cell or the figure a new drawing has in place of the one that was picked.
  function drawnAgain(was) {
    const same = (el) => { const now = infoOf(el); return now.kind === was.kind && now.elId === was.elId && now.source === was.source && now.field === was.field && JSON.stringify(now.key ?? null) === JSON.stringify(was.key ?? null) && (was.key?.length || now.row === was.row); };
    if (was.kind === "cell") return [...rootEl().querySelectorAll("td[data-oa-field]")].find((el) => tableCells.has(el) && tableCells.get(el).field === was.field && same(el)) || null;
    if (was.kind === "figure") return [...rootEl().querySelectorAll(".oa-fig")].find((el) => sourceOf(el) === was.source && same(el)) || null;
    return null;
  }

  // key: picked with the keyboard, where the bar leads to the source too (a click opens it by itself)
  function select(el, { quiet = false, key = false, at = null } = {}) {
    sel = el ? { el, info: infoOf(el, at), key } : null;
    placeSel();
    if (!quiet) post({ t: "pick", info: sel ? { ...sel.info, rect: rectOf(sel.el) } : null });
  }
  function rectOf(el) { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }
  const barButton = (a, name, text) => `<button type="button" data-a="${a}" ${text ? 'class="wide"' : `aria-label="${name}" title="${name}"`}>${svgI(a === "thread" ? "comment" : a)}${text ? `<span>${name}</span>` : ""}</button>`;
  let barHtml = "";
  function placeSel() {
    if (!sel || !sel.el.isConnected) { selBox.hidden = true; bar.hidden = true; if (sel && !sel.el.isConnected) sel = null; return; }
    const r = sel.el.getBoundingClientRect();
    const sx = window.scrollX, sy = window.scrollY;
    selBox.hidden = false;
    Object.assign(selBox.style, { left: `${r.left + sx - 2}px`, top: `${r.top + sy - 2}px`, width: `${r.width + 4}px`, height: `${r.height + 4}px` });
    // (the pencil on words the page writes from the numbers, which typing doesn't change: said, and the agent offered)
    const own = mode === "pencil" && !!sel.el.closest && (!sel.el.closest(".oa-edit") || !!sel.el.closest("[data-draw]"));
    const html = own ? `<span class="oa-said">These words follow the numbers</span>` + barButton("comment", "Comment") + barButton("ask", "Ask agent", true)
      : mode === "pencil" ? barButton("bold", "Bold") + barButton("italic", "Italic") + barButton("comment", "Comment")
      // (a phone: its source covers the page, so it waits to be asked for; by keyboard it is asked for too)
      : (sel.info.loose ? `<span class="oa-said">${sel.info.loose} isn't tied to any data</span>` : "") + ((sel.key || window.innerWidth <= 640) && sel.info.source && !sel.info.loose ? barButton("source", "Source", true) : "") + (sel.key && threadOn(sel) ? barButton("thread", "Open the comment", true) : "") + (sel.info.kind === "chart" && sel.info.draw ? barButton("kind", "Show as", true) : "") + barButton("comment", "Comment") + barButton("ask", "Ask agent", true)
        // (no right click by hand on a phone: what its menu has, a picture of the part to save too)
        + (window.innerWidth <= 640 ? barButton("menu", "More") : "");
    if (html !== barHtml) bar.innerHTML = barHtml = html;      // the same buttons stay: one of them may have the focus
    bar.hidden = false;
    const bw = bar.offsetWidth || 160, bh = bar.offsetHeight || 34;
    let top = r.bottom + sy + 8;
    if (r.bottom + bh + 12 > window.innerHeight && r.top > bh + 12) top = r.top + sy - bh - 8;
    let left = mode === "pencil" || sel.info.kind === "figure" || sel.info.kind === "cell" ? r.left + sx + (sel.info.kind === "cell" ? r.width + 8 : -2) : r.left + sx + r.width / 2 - bw / 2;
    if (sel.info.kind === "cell") top = r.top + sy + r.height + 4;
    left = Math.max(sx + 6, Math.min(left, sx + window.innerWidth - bw - 6));
    Object.assign(bar.style, { left: `${left}px`, top: `${top}px` });
  }
  const threadOn = ({ info }) => (info.elId ? pins.find((t) => t.el === info.elId) : null);
  bar.addEventListener("mousedown", (e) => e.preventDefault());
  bar.addEventListener("click", (e) => {
    const b = e.target.closest("button[data-a]");
    if (!b || !sel) return;
    const a = b.dataset.a;
    if (a === "bold" || a === "italic") { document.execCommand(a); queueSave(sel.el); return; }
    const info = { ...sel.info, rect: rectOf(sel.el) }, key = sel.key ? { key: true } : {};
    if (a === "source") post({ t: "pick", key: true, info });
    else if (a === "thread") post({ t: "openthread", key: true, id: threadOn(sel).id });
    else post({ t: "bar", action: a, ...key, info });
  });

  // what a click or a tap on the page picks: true when it did
  function pickAt(e) {
    if (!started) return false;
    if (e.target.closest && e.target.closest(".oa-ui")) return false;
    if (mode === "pencil") {
      const ed = e.target.closest && e.target.closest(".oa-edit"), drawn = e.target.closest && e.target.closest("[data-draw]");
      // (words drawn from the numbers inside words to type: those are picked, and the bar says so)
      if (ed && !(drawn && ed.contains(drawn))) { if (!sel || sel.el !== ed) select(ed); return true; }
      if (drawn) { select(drawn); return true; }
      select(pickTarget(e.target));
      return true;
    }
    if (e.target.closest && e.target.closest("input, select, textarea, button, a[href], label, summary, [contenteditable='true']")) return false;
    select(pickTarget(e.target), { at: { x: e.clientX, y: e.clientY, hit: e.target } });
    return true;
  }
  // A tap on a phone: Safari on an iPhone sends no click for a tap on what isn't made to be clicked (a figure, a heading,
  // a chart, a cell), so a short touch that didn't move picks by itself, and the click that may come after is let go.
  let touch = null, tapped = 0;
  const touchy = (e) => e.pointerType === "touch" || e.pointerType === "pen";
  document.addEventListener("pointerdown", (e) => { touch = touchy(e) && e.isPrimary !== false ? { x: e.clientX, y: e.clientY, t: Date.now() } : null; }, true);
  document.addEventListener("pointercancel", () => { touch = null; }, true);
  document.addEventListener("pointerup", (e) => {
    const d = touch; touch = null;
    if (!d || !touchy(e) || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || Date.now() - d.t > 700) return;
    if (pickAt(e)) tapped = Date.now();
  }, true);
  document.addEventListener("click", (e) => {
    if (liftedAt && Date.now() - liftedAt < 400) { liftedAt = 0; e.preventDefault(); e.stopPropagation(); return; }
    if (tapped && Date.now() - tapped < 1000) { tapped = 0; return; }
    pickAt(e);
  }, true);
  // Right-click on a part of the page: the page's menu for it (Show as for a chart, Source, Comment, Ask agent), not the
  // browser's. In a field, a link, or with the pencil, the browser's stays.
  document.addEventListener("contextmenu", (e) => {
    if (lift || hold || sizing) { e.preventDefault(); return; }
    if (!started || mode === "pencil" || (e.target.closest && e.target.closest(".oa-ui, input, select, textarea, a[href], [contenteditable='true']"))) return;
    const el = pickTarget(e.target);
    if (!el) return;
    e.preventDefault();
    select(el, { quiet: true });
    post({ t: "bar", action: "menu", info: { ...sel.info, rect: rectOf(el), at: { x: e.clientX, y: e.clientY } } });
  });
  window.addEventListener("scroll", () => placeSel(), { passive: true });
  window.addEventListener("scroll", () => placeGrips(), { passive: true });
  window.addEventListener("resize", () => { placeSel(); placeGrips(); rerunAll(); });

  // ---------------------------------------------------------------- arranging by hand: a part dragged to another place,
  // or made wider or narrower by its edge (dash.js arrange, size, one step for Undo). A part is a card the page places in a
  // grid or a row of others. The pointer over one shows a grip on its top edge and, in a grid, one on its right edge; a
  // press held still on its heading (or on a touch screen, on its chart) lifts it too. A press that moves at once picks
  // words, as ever.
  let arrangeOn = false, hover = null, lift = null, hold = null, sizing = null, liftedAt = 0;
  const grip = document.createElement("div"), edge = document.createElement("div");
  grip.className = "oa-ui oa-grip"; grip.hidden = true; grip.title = "Drag to move"; grip.setAttribute("aria-hidden", "true");
  grip.innerHTML = '<svg width="16" height="8" viewBox="0 0 16 8" fill="currentColor"><circle cx="3" cy="2" r="1.3"/><circle cx="8" cy="2" r="1.3"/><circle cx="13" cy="2" r="1.3"/><circle cx="3" cy="6" r="1.3"/><circle cx="8" cy="6" r="1.3"/><circle cx="13" cy="6" r="1.3"/></svg>';
  edge.className = "oa-ui oa-edge"; edge.hidden = true; edge.title = "Drag to make it wider or narrower"; edge.setAttribute("aria-hidden", "true");
  function movableOf(t) {
    const root = rootEl();
    if (!root || !t || !t.closest || t.closest(".oa-ui")) return null;
    for (let el = t.closest("[id]"); el && el !== root && root.contains(el); el = el.parentElement && el.parentElement.closest("[id]")) {
      if (/^(SECTION|ARTICLE)$/.test(el.tagName) || (el.tagName === "DIV" && el.classList.contains("card"))) {
        if (/grid|flex/.test(getComputedStyle(el.parentElement).display)) return el;
      }
    }
    return null;
  }
  // its grid: how many columns, how wide; auto: the page fits as many as there is room for (repeat(auto-fit, ...)), so a
  // part is one column wide or the whole row, never a number of columns a narrower screen hasn't got
  function gridOf(el) {
    const p = el.parentElement, cs = getComputedStyle(p);
    if (!/grid/.test(cs.display)) return null;
    const tracks = cs.gridTemplateColumns.split(" ").map(parseFloat).filter((n) => n > 0);
    let auto = /auto-f/.test(p.style.gridTemplateColumns);
    for (const sh of document.styleSheets) {
      let rules = [];
      try { rules = sh.cssRules || []; } catch {}
      for (const r of rules) try { if (r.style && /auto-f/.test(r.style.gridTemplateColumns || "") && r.selectorText && p.matches(r.selectorText)) auto = true; } catch {}
    }
    return { cols: tracks.length, track: tracks[0] || 0, gap: parseFloat(cs.columnGap) || 0, auto };
  }
  const wholeRow = (el) => /^1\s*\/\s*-1$/.test(el.style.gridColumn.trim());
  function placeGrips() {
    const el = hover;
    if (!arrangeOn || !started || !el || !el.isConnected || mode === "pencil" || lift || sizing) { grip.hidden = true; edge.hidden = true; return; }
    const r = el.getBoundingClientRect(), sx = window.scrollX, sy = window.scrollY;
    grip.hidden = false;
    Object.assign(grip.style, { left: `${r.left + sx + r.width / 2 - 14}px`, top: `${r.top + sy - 7}px` });
    const g = gridOf(el);
    edge.hidden = !g || (g.cols < 2 && !wholeRow(el));
    if (!edge.hidden) Object.assign(edge.style, { left: `${r.right + sx - 6}px`, top: `${r.top + sy}px`, height: `${r.height}px` });
  }
  function startLift(el, e) {
    try { window.getSelection().removeAllRanges(); } catch {}
    lift = { el, parent: el.parentElement, next: el.nextElementSibling, ghost: document.createElement("div") };
    lift.ghost.className = "oa-ui oa-ghost";
    lift.ghost.textContent = ((el.querySelector("h1, h2, h3, h4, h5, h6") || el).textContent || "").replace(/\s+/g, " ").trim().slice(0, 60) || "This part";
    document.body.append(lift.ghost);
    el.classList.add("oa-lifted");
    document.documentElement.classList.add("oa-lifting");
    select(null, { quiet: true });
    placeGrips();
    post({ t: "lift", on: true });
    liftMove(e, true);
  }
  function liftMove(e, first = false) {
    Object.assign(lift.ghost.style, { left: `${e.clientX + window.scrollX + 14}px`, top: `${e.clientY + window.scrollY + 10}px` });
    if (first) return;
    if (e.clientY < 36) window.scrollBy(0, -14); else if (e.clientY > window.innerHeight - 36) window.scrollBy(0, 14);
    const t = movableOf(document.elementFromPoint(e.clientX, e.clientY));
    if (!t || t === lift.el || lift.el.contains(t) || t.contains(lift.el)) return;
    const r = t.getBoundingClientRect(), g = gridOf(t), across = g && g.cols > 1 && !wholeRow(t);
    const after = across ? e.clientX > r.left + r.width / 2 : e.clientY > r.top + r.height / 2;
    if (after ? t.nextElementSibling === lift.el : t.previousElementSibling === lift.el) return;
    // the others make room: each slides from where it was
    const root = rootEl(), others = [...root.querySelectorAll("section[id], article[id], div.card[id]")].filter((x) => x !== lift.el);
    const was = new Map(others.map((x) => [x, x.getBoundingClientRect()]));
    t.parentElement.insertBefore(lift.el, after ? t.nextSibling : t);
    for (const [x, a] of was) {
      const b = x.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
      if (!dx && !dy) continue;
      x.style.transition = "none"; x.style.transform = `translate(${dx}px, ${dy}px)`;
      requestAnimationFrame(() => { x.style.transition = "transform .16s ease"; x.style.transform = ""; setTimeout(() => { x.style.transition = ""; if (!x.getAttribute("style")) x.removeAttribute("style"); }, 200); });
    }
  }
  function endLift(cancel) {
    const l = lift;
    lift = null; liftedAt = Date.now();
    l.ghost.remove();
    l.el.classList.remove("oa-lifted");
    document.documentElement.classList.remove("oa-lifting");
    const moved = l.el.parentElement !== l.parent || l.el.nextElementSibling !== l.next;
    if (cancel || !moved) { if (moved) l.parent.insertBefore(l.el, l.next); post({ t: "lift", on: false }); placeGrips(); return; }
    // where it is now, by what has an id on either side of it (what the page's file can find)
    const near = (dir) => { for (let x = l.el[dir]; x; x = x[dir]) if (x.id && !x.classList.contains("oa-ui")) return x.id; return null; };
    post({ t: "arrange", id: l.el.id, before: near("nextElementSibling"), after: near("previousElementSibling") });
  }
  function startSize(el) {
    const g = gridOf(el);
    if (!g) return;
    sizing = { el, g, was: el.style.gridColumn, left: el.getBoundingClientRect().left };
    document.documentElement.classList.add("oa-sizing");
    select(null, { quiet: true });
    post({ t: "lift", on: true });
  }
  // the column steps the grid has: a part one column wide up to the whole row; where the page fits as many columns as
  // there is room for, one column or the whole row
  function sizeMove(e) {
    const s = sizing, { g } = s, step = g.track + g.gap, w = e.clientX - s.left;
    let n = Math.max(1, Math.min(g.cols, Math.round((w + g.gap) / step)));
    if (g.auto) n = w > (step * (1 + g.cols)) / 2 - g.gap ? g.cols : 1;
    const v = n >= g.cols && g.cols > 1 ? "1 / -1" : n > 1 ? `span ${n}` : "";
    if (v !== s.el.style.gridColumn) { s.el.style.gridColumn = v; if (!s.el.getAttribute("style")) s.el.removeAttribute("style"); placeGrips(); }
    s.span = v === "1 / -1" ? "full" : n;
  }
  function endSize(cancel) {
    const s = sizing;
    sizing = null; liftedAt = Date.now();
    document.documentElement.classList.remove("oa-sizing");
    if (cancel || s.span == null || s.el.style.gridColumn === s.was) { s.el.style.gridColumn = s.was; if (!s.el.getAttribute("style")) s.el.removeAttribute("style"); post({ t: "lift", on: false }); placeGrips(); return; }
    post({ t: "size", id: s.el.id, span: s.span });
  }
  const pressOk = (e) => arrangeOn && started && mode !== "pencil" && (e.button === 0 || e.button == null);
  document.addEventListener("pointerdown", (e) => {
    if (!pressOk(e)) return;
    if (e.target === grip || grip.contains(e.target)) { if (hover) { e.preventDefault(); e.stopPropagation(); startLift(hover, e); } return; }
    if (e.target === edge) { if (hover) { e.preventDefault(); e.stopPropagation(); startSize(hover); } return; }
    const part = movableOf(e.target);
    if (!part || (e.target.closest && e.target.closest("input, select, textarea, button, a[href], [contenteditable='true']"))) return;
    const head = e.target.closest("h1, h2, h3, h4, h5, h6"), drawn = e.target.closest("svg, canvas");
    if (!(head && part.contains(head)) && !(drawn && part.contains(drawn) && e.pointerType !== "mouse")) return;
    const at = { clientX: e.clientX, clientY: e.clientY };
    hold = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { if (!hold) return; hold = null; startLift(part, at); try { navigator.vibrate && navigator.vibrate(8); } catch {} }, 420) };
  }, true);
  document.addEventListener("pointermove", (e) => {
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 6) { clearTimeout(hold.timer); hold = null; }
    if (lift) { e.preventDefault(); liftMove(e); return; }
    if (sizing) { e.preventDefault(); sizeMove(e); return; }
    if (e.pointerType === "mouse" && !e.buttons && arrangeOn) {
      const p = e.target === grip || grip.contains(e.target) || e.target === edge ? hover : movableOf(e.target);
      if (p !== hover) hover = p;
      placeGrips();
    }
  }, true);
  const letGo = (cancel) => { if (hold) { clearTimeout(hold.timer); hold = null; } if (lift) endLift(cancel); if (sizing) endSize(cancel); };
  document.addEventListener("pointerup", () => letGo(false), true);
  document.addEventListener("pointercancel", () => letGo(true), true);
  // a finger that lifted a part moves it, not the page
  document.addEventListener("touchmove", (e) => { if (lift || sizing) e.preventDefault(); }, { passive: false, capture: true });
  document.addEventListener("keydown", (e) => {
    if ((lift || sizing) && e.key === "Escape") { e.preventDefault(); letGo(true); return; }
    // Delete or Backspace on a picked part: it goes, one step for Undo (dash.js removePart)
    if (!arrangeOn || mode === "pencil" || !sel || !(e.key === "Delete" || e.key === "Backspace") || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest && e.target.closest("input, select, textarea, [contenteditable='true']")) return;
    const p = movableOf(sel.el) || (sel.el.matches && sel.el.matches("section[id], article[id], div.card[id]") ? sel.el : null);
    if (!p) return;
    e.preventDefault();
    post({ t: "bar", action: "delete", info: { ...sel.info, part: p.id, rect: rectOf(p) } });
  }, true);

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
  // An element inside an editable one that is as it was when the pencil came goes back as it is stored: what a script put
  // there isn't words of the page. Once touched, it is written out every time.
  const asMarked = new WeakMap();
  const untouched = (el) => { if (asMarked.get(el) === el.innerHTML) return true; asMarked.delete(el); return false; };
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
      // a box of words, to a screen reader; one with a role or a name of its own keeps that
      if (!el.hasAttribute("role") && !el.hasAttribute("aria-label")) { el.setAttribute("role", "textbox"); el.setAttribute("aria-multiline", "true"); el.setAttribute("aria-label", /^H[1-6]$/.test(el.tagName) ? "Heading" : el.tagName === "LI" ? "List item" : "Text"); el.setAttribute("data-oa-own", '{"role":null,"aria-multiline":null,"aria-label":null}'); }
      for (const d of el.querySelectorAll("[data-draw]")) d.setAttribute("contenteditable", "false");
      for (const c of el.querySelectorAll("[data-oa-n]")) asMarked.set(c, c.innerHTML);
    }
  }
  function unmarkEditable() {
    for (const el of document.querySelectorAll(".oa-edit")) { el.classList.remove("oa-edit"); el.removeAttribute("contenteditable"); el.removeAttribute("spellcheck"); if (el.hasAttribute("data-oa-own")) for (const k of ["role", "aria-multiline", "aria-label", "data-oa-own"]) el.removeAttribute(k); }
    for (const d of document.querySelectorAll("[data-draw][contenteditable]")) d.removeAttribute("contenteditable");
  }
  const escT = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  function serialize(el) {
    const ser = (node) => {
      if (node.nodeType === 3) return escT(node.data);
      if (node.nodeType === 8) return `<!--${node.data}-->`;
      if (node.nodeType !== 1 || node.classList.contains("oa-ui")) return "";
      const n = node.getAttribute("data-oa-n");
      if (n != null && (node.hasAttribute("data-draw") || untouched(node))) return `<oa-keep n="${n}"></oa-keep>`;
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
  function queueSave(el) { if (!el || !el.hasAttribute("data-oa-n")) return; if (!dirty.size) post({ t: "typing" }); dirty.add(el); clearTimeout(saveTimer); saveTimer = setTimeout(saveNow, 500); }
  function saveNow() {
    clearTimeout(saveTimer);
    if (!dirty.size) return;
    const edits = [...dirty].filter((el) => el.isConnected).map((el) => ({ n: Number(el.getAttribute("data-oa-n")), inner: serialize(el) }));
    dirty.clear();
    if (edits.length) post({ t: "pencil", edits });
  }
  // A file dropped on the dashboard goes to the app page, which adds it or keeps it aside; the browser doesn't open it in
  // place of the dashboard. A page that takes drops itself (it stops them first) keeps them.
  if (parentWin && !STATIC) {
    const files = (e) => !e.defaultPrevented && Array.from((e.dataTransfer && e.dataTransfer.types) || []).indexOf("Files") >= 0;
    window.addEventListener("dragover", (e) => { if (files(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    window.addEventListener("drop", (e) => { if (!files(e)) return; e.preventDefault(); post({ t: "drop", files: Array.from(e.dataTransfer.files) }); });
    // A link dragged in from another page: not opened (in a new tab, over the dashboard); the app page says to paste it.
    let dragHere = false;
    document.addEventListener("dragstart", () => { dragHere = true; }, true);
    document.addEventListener("dragend", () => { dragHere = false; }, true);
    const link = (e) => { const t = Array.from((e.dataTransfer && e.dataTransfer.types) || []); return !e.defaultPrevented && !dragHere && t.indexOf("text/uri-list") >= 0 && t.indexOf("Files") < 0; };
    window.addEventListener("dragover", (e) => { if (link(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    window.addEventListener("drop", (e) => { if (!link(e)) return; e.preventDefault(); post({ t: "link-drop" }); });
  }
  document.addEventListener("input", (e) => { const ed = e.target.closest && e.target.closest(".oa-edit"); if (ed && mode === "pencil") { queueSave(ed); placeSel(); } });
  document.addEventListener("keydown", (e) => {
    const ed = e.target.closest && e.target.closest(".oa-edit");
    if (!ed || mode !== "pencil") return;
    if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); ed.blur(); saveNow(); post({ t: "pencil", edits: [], done: true }); }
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
    if (m === "pencil" || prev === "pencil") reader.mode?.();
    document.documentElement.classList.toggle("oa-sources", m === "sources");
    document.documentElement.classList.toggle("oa-pencil", m === "pencil");
    markSideways();   // the pencil works on the page as it was written
    if (m === "pencil") markEditable();
    if (sel && (m === "pencil" || prev === "pencil")) select(null, { quiet: true });
    else placeSel();
  }

  // ---------------------------------------------------------------- print, embed, look

  // Paper, laid out here: the page prints as one tall frame, which a browser cuts wherever a sheet of paper ends, through a
  // line of words or a row. So what would be cut moves to the next page, with the heading over it.
  //   tall: how high a page is, in the frame's pixels. undo: what to put back afterwards.
  //   paged: laid out, and nothing is drawn again until it is printed: a frame made as tall as its pages is a resize, and the
  //   redraw that brings took the page breaks out of every table a script draws.
  const undo = [], unhidden = [];
  let printFoot = null;
  function styled(el, prop, value) {
    const was = el.style.getPropertyValue(prop), how = el.style.getPropertyPriority(prop);
    el.style.setProperty(prop, value, "important");
    undo.push(() => { if (was) el.style.setProperty(prop, was, how); else el.style.removeProperty(prop); });
  }
  // A blurred shadow and a see-through gradient go into a PDF as a mask that Preview, Mail and every iPhone draw as a grey
  // block (as viewer/print-soft.js says of slides): a line instead of the shadow, and the gradient as a picture.
  const FADES = /rgba\([^)]*, *0?(?:\.\d+)?\)|\/ *0?(?:\.\d+)? *\)|transparent/;
  const blurred = (v) => v && v !== "none" && v.split(/,(?![^(]*\))/).some((s) => parseFloat((s.replace(/[a-z-]+\([^)]*\)/gi, "").match(/-?[\d.]+px/g) || [])[2]) > 0);
  function flatten() {
    for (const el of rootEl().querySelectorAll("*")) {
      if (el.ownerSVGElement) continue;
      if (el.localName === "svg") {
        if ([...el.querySelectorAll("stop")].some((s) => { const c = getComputedStyle(s); return +c.stopOpacity < 1 || FADES.test(c.stopColor); })) styled(el, "filter", "opacity(0.999)");
        continue;
      }
      const c = getComputedStyle(el);
      if (blurred(c.boxShadow)) styled(el, "box-shadow", parseFloat(c.borderTopWidth) > 0 ? "none" : "0 0 0 1px rgba(0,0,0,.13)");
      if (blurred(c.textShadow)) styled(el, "text-shadow", "none");
      if (/gradient\(/.test(c.backgroundImage) && FADES.test(c.backgroundImage)) styled(el, "filter", "opacity(0.999)");
    }
  }
  const ONE_PIECE = "tr,li,p,h1,h2,h3,h4,h5,h6,img,svg,canvas,video,figure,pre,blockquote,button,input,select,label,dt,dd", HEADING = /^h[1-6]$/;
  function toPages(tall) {
    const root = rootEl(), stuck = new Set(), box = (el) => el.getBoundingClientRect(), y0 = scrollY;
    const top = (el) => box(el).top + y0;
    // Wider than the paper (a fixed chart, a broad table): smaller, so nothing is cut off at the side.
    const room = document.documentElement.clientWidth, wide = () => document.documentElement.scrollWidth;
    let zoom = 1;
    for (let i = 0; i < 4 && wide() > room && zoom > 0.4; i++) styled(root, "zoom", String(zoom = Math.max(0.4, (zoom * (room - 4)) / wide())));
    function crossing(el, y) {
      for (const c of el.children) {
        if (/^(script|style|template|link|meta)$/.test(c.localName)) continue;
        const r = box(c), t = r.top + y0, b = t + r.height;
        if (!r.height || t >= y - 0.6 || b <= y + 0.6) continue;
        const d = getComputedStyle(c).display, small = c.localName !== "tbody" && c.localName !== "thead" && !d.startsWith("inline") && r.height <= tall * 0.45;
        if (!stuck.has(c) && r.height <= tall && (small || c.matches(ONE_PIECE) || (!c.children.length && !d.startsWith("inline")))) return c;
        if (c.localName === "svg") continue;
        const deeper = crossing(c, y);
        if (deeper) return deeper;
      }
      return null;
    }
    // What goes along: the heading just over it, and the box or the table it stands at the very top of.
    function withHead(el, y) {
      for (let on = true; on;) {
        on = false;
        const t = top(el), p = el.previousElementSibling, up = el.parentElement;
        if (p && HEADING.test(p.localName) && box(p).bottom + y0 <= t + 1 && top(p) > y - tall + 1) { el = p; on = true; }
        else if (up && up !== root && root.contains(up) && !stuck.has(up) && t - top(up) < 90 && top(up) > y - tall + 1) { el = up; on = true; }
      }
      return el;
    }
    function down(el, y) {
      const by = () => y - top(el);
      if (el.localName === "tr") {
        const gap = document.createElement("tr"), cell = gap.insertCell(), head = el.closest("table")?.tHead;
        cell.colSpan = 99;
        cell.style.cssText = `padding:0!important;border:0!important;height:${by() / zoom}px`;
        const more = [gap, ...(head && !head.contains(el) && box(head).height < tall / 6 ? [...head.rows].map((r) => r.cloneNode(true)) : [])];
        el.before(...more);
        undo.push(() => more.forEach((x) => x.remove()));
        return;
      }
      const was = el.style.getPropertyValue("margin-top"), how = el.style.getPropertyPriority("margin-top");
      undo.push(() => el.style.setProperty("margin-top", was, how));
      for (let i = 0; i < 3 && Math.abs(by()) > 0.6; i++) el.style.setProperty("margin-top", `${(parseFloat(getComputedStyle(el).marginTop) || 0) + by() / zoom}px`, "important");
      if (by() > 0.6) stuck.add(el);
    }
    const end = () => Math.max(top(root) + box(root).height, document.body.getBoundingClientRect().bottom + y0);
    let n = 1;
    for (; n < 500 && n * tall < end(); n++) for (let i = 0, el; i < 60 && (el = crossing(root, n * tall)); i++) {
      const all = withHead(el, n * tall);
      down(all, n * tall);
      if (top(el) < n * tall - 0.6) stuck.add(el);
    }
    // Nothing but the room under the last words on the last page: no page for that.
    const height = end();
    let last = 0;
    for (const el of root.querySelectorAll("*")) {
      const r = box(el);
      if (r.height && (/^(svg|img|canvas|video)$/.test(el.localName) || (!el.firstElementChild && el.textContent.trim()))) last = Math.max(last, r.bottom + y0);
    }
    return last && n > 1 && last <= (n - 1) * tall + 1 ? (n - 1) * tall : height;
  }
  function printOn(tall) {
    document.documentElement.classList.add("oa-print");
    select(null, { quiet: true });
    reader.mode?.();
    for (const s of document.querySelectorAll("#dash-root section[hidden], #dash-root [role='tabpanel'][hidden]")) { s.removeAttribute("hidden"); unhidden.push(s); }
    try { window.dispatchEvent(new Event("beforeprint")); } catch {}
    printFoot = document.createElement("div");
    printFoot.className = "oa-ui oa-print-foot";
    // (a sheet's or a file's rows are as old as its last change, whenever they were loaded)
    const all = [...raws.values()], times = (k, l) => l.map((x) => Date.parse(x?.[k])).filter((x) => !Number.isNaN(x)), read = times("at", all.filter((x) => !x?.came)), came = times("came", all);
    printFoot.textContent = `Printed ${new Date().toLocaleString()}.${came.length ? ` Data last changed ${new Date(Math.max(...came)).toLocaleString()}.` : ""}${read.length ? ` Data loaded ${new Date(Math.min(...read)).toLocaleString()}.` : ""}`;
    rootEl()?.append(printFoot);
    rerunAll();
    const t0 = Date.now();
    const wait = () => { if (busy() && Date.now() - t0 < 20000) { setTimeout(wait, 120); return; } setTimeout(() => {
      let height = 0;
      paged = true;
      try { flatten(); if (tall > 0) height = toPages(tall); } catch (e) { console.warn("The pages couldn't be laid out:", e); }
      post({ t: "printready", height: Math.floor(height || document.documentElement.scrollHeight) });
    }, 150); };
    setTimeout(wait, 100);
  }
  function printOff() {
    document.documentElement.classList.remove("oa-print");
    for (const back of undo.splice(0).reverse()) back();
    for (const s of unhidden.splice(0)) s.setAttribute("hidden", "");
    printFoot?.remove(); printFoot = null;
    try { window.dispatchEvent(new Event("afterprint")); } catch {}
    paged = false;
    rerunAll();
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
  // The app's toolbar floats over the end of the page: one longer than its frame goes on that far. Not on paper.
  let room = 0;
  const endRoom = () => {
    const d = document.documentElement, on = room > 0 && d.scrollHeight - (d.hasAttribute("data-oa-room") && !d.classList.contains("oa-print") ? room : 0) > d.clientHeight + 1;
    if (on !== d.hasAttribute("data-oa-room")) d.toggleAttribute("data-oa-room", on);
  };
  function setRoom(px) {
    if (px === room) return;
    let st = document.getElementById("dash-room");
    if (!st) {
      document.head.append(st = Object.assign(document.createElement("style"), { id: "dash-room" }));
      if (globalThis.ResizeObserver) { const ro = new ResizeObserver(() => endRoom()); ro.observe(document.body); ro.observe(document.documentElement); }
    }
    room = px; st.textContent = `@media screen{html[data-oa-room]:not(.oa-print){padding-bottom:${px}px!important}}`;
    endRoom();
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
  // ---- a comment on an area: a rectangle drawn over the page, kept on the part with an id it lies on (or the page), in
  // shares of that part's box, with the words inside it for whoever reads the comment.
  const partOf = (t) => (t === "page" ? document.getElementById("dash-root") : t ? document.getElementById(t) : null);
  function areaMode() {
    if (document.querySelector(".oa-area-layer")) return;
    select(null, { quiet: true });
    const layer = document.createElement("div"), box = document.createElement("div");
    layer.className = "oa-ui oa-area-layer"; box.className = "oa-ui oa-area";
    layer.setAttribute("aria-label", "Drag over what the comment is about. Escape to stop.");
    document.body.append(layer);
    let x0 = 0, y0 = 0, id = null;
    const end = (keep = false) => { layer.remove(); if (!keep) box.remove(); removeEventListener("keydown", esc, true); };
    const esc = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); end(); post({ t: "area-off" }); } };
    addEventListener("keydown", esc, true);
    layer.addEventListener("pointerdown", (e) => {
      if (e.button) return;
      e.preventDefault(); id = e.pointerId; x0 = e.clientX; y0 = e.clientY;
      try { layer.setPointerCapture(id); } catch {}
      document.body.append(box);
      Object.assign(box.style, { left: x0 + "px", top: y0 + "px", width: "0px", height: "0px" });
    });
    layer.addEventListener("pointermove", (e) => {
      if (e.pointerId !== id) return;
      Object.assign(box.style, { left: Math.min(x0, e.clientX) + "px", top: Math.min(y0, e.clientY) + "px", width: Math.abs(e.clientX - x0) + "px", height: Math.abs(e.clientY - y0) + "px" });
    });
    const up = (e) => {
      if (e.pointerId !== id) return;
      id = null;
      const r = { x: Math.min(x0, e.clientX), y: Math.min(y0, e.clientY), w: Math.abs(e.clientX - x0), h: Math.abs(e.clientY - y0) };
      const ok = e.type !== "pointercancel" && r.w >= 8 && r.h >= 8;
      end(ok);
      if (!ok) { post({ t: "area-off" }); return; }
      // it stays on the page while the comment is written, where it is when the page scrolls
      for (const d of document.querySelectorAll(".oa-area.draft")) if (d !== box) d.remove();
      box.classList.add("draft");
      Object.assign(box.style, { position: "absolute", left: r.x + window.scrollX + "px", top: r.y + window.scrollY + "px" });
      post({ t: "area", info: areaInfo(r) });
    };
    layer.addEventListener("pointerup", up);
    layer.addEventListener("pointercancel", up);
  }
  // r in the frame's window: the smallest part with an id that holds most of it, the rectangle in its shares, the words in it
  function areaInfo(r) {
    const root = document.getElementById("dash-root"), cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    let part = null;
    for (const el of document.elementsFromPoint(cx, cy)) {
      if (el.closest(".oa-ui")) continue;
      for (let n = el; n && n !== root && root?.contains(n); n = n.parentElement) {
        if (!n.id) continue;
        const b = n.getBoundingClientRect(), over = Math.max(0, Math.min(b.right, r.x + r.w) - Math.max(b.left, r.x)) * Math.max(0, Math.min(b.bottom, r.y + r.h) - Math.max(b.top, r.y));
        if (over >= 0.6 * r.w * r.h) { part = n; break; }
      }
      if (part) break;
    }
    const on = part || root, b = on.getBoundingClientRect(), W = Math.max(1, b.width), H = Math.max(1, b.height);
    const area = { x: (r.x - b.left) / W, y: (r.y - b.top) / H, w: r.w / W, h: r.h / H };
    const words = [], walker = document.createTreeWalker(root || document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n && words.length < 40; n = walker.nextNode()) {
      const t = n.textContent.replace(/\s+/g, " ").trim();
      if (!t || n.parentElement?.closest(".oa-ui, script, style")) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const q = rg.getBoundingClientRect();
      if (q.width && q.left + q.width / 2 >= r.x && q.left + q.width / 2 <= r.x + r.w && q.top + q.height / 2 >= r.y && q.top + q.height / 2 <= r.y + r.h) words.push(t);
    }
    return { elId: part ? part.id : "page", area, shown: words.join(" · ").slice(0, 200), rect: r };
  }
  // The box of a comment's area on the page, or null.
  function areaBox(t) {
    const el = partOf(t.el);
    if (!el || !t.area) return null;
    const b = el.getBoundingClientRect();
    return { left: b.left + window.scrollX + t.area.x * b.width, top: b.top + window.scrollY + t.area.y * b.height, width: t.area.w * b.width, height: t.area.h * b.height };
  }
  let shownArea = null;
  function threadMarks(list) {
    for (const el of document.querySelectorAll(".oa-pin, .oa-area.kept")) el.remove();
    for (const t of list || []) {
      const el = t.area ? partOf(t.el) : t.el ? document.getElementById(t.el) : null;
      if (!el) continue;
      const ab = t.area ? areaBox(t) : null;
      if (ab && t.id === shownArea) { const o = document.createElement("div"); o.className = "oa-ui oa-area kept"; Object.assign(o.style, { position: "absolute", left: ab.left + "px", top: ab.top + "px", width: ab.width + "px", height: ab.height + "px" }); document.body.append(o); }
      const pin = document.createElement("button");
      pin.type = "button";
      pin.className = "oa-ui oa-pin" + (t.asks ? " agent asks" : t.agent ? " agent" : "");
      pin.title = t.label || "Comment";
      pin.setAttribute("aria-label", t.label || "Comment");
      pin.innerHTML = svgI("comment");
      pin.addEventListener("click", (e) => { e.stopPropagation(); post({ t: "openthread", id: t.id, ...(e.detail ? {} : { key: true }) }); });
      document.body.append(pin);
      if (ab) { Object.assign(pin.style, { left: `${ab.left + ab.width - 12}px`, top: `${ab.top - 10}px` }); continue; }
      const r = el.getBoundingClientRect();
      Object.assign(pin.style, { left: `${r.right + window.scrollX - 12}px`, top: `${r.top + window.scrollY - 10}px` });
    }
  }
  let pins = [];

  // Whether somebody is filling something in: words typed in a field a moment ago, or a form begun and not sent. The page
  // asks before it loads the sources again by itself.
  const FIELD = "input:not([type=button]):not([type=submit]):not([type=reset]):not([type=hidden]), textarea";
  let typedAt = 0;
  document.addEventListener("input", () => { typedAt = Date.now(); }, true);
  function beingFilled() {
    const a = document.activeElement;
    if (Date.now() - typedAt < 60000 && a && a.matches && a.matches(`${FIELD}, [contenteditable]`)) return true;
    return Array.from(document.querySelectorAll("form")).some((form) => Array.from(form.querySelectorAll(FIELD)).some((x) =>
      (x.type === "checkbox" || x.type === "radio" ? x.checked !== x.defaultChecked : String(x.value || "") !== String(x.defaultValue || ""))));
  }

  // ---------------------------------------------------------------- the page, or one part of it, as a picture

  // What the page shows, drawn again by this browser inside an <svg> and read off a canvas: no server is needed, and nothing
  // is fetched for it. id: that part alone. fonts: @font-face rules with the fonts in them. -> a PNG, twice the size.
  async function picture(id, fonts) {
    const doc = document.documentElement, part = id ? document.getElementById(id) : null;
    if (id && !part) throw new Error("that part isn't on the page any more");
    // (a page shorter than its window ends where its last part does)
    const root = rootEl(), pad = root ? parseFloat(getComputedStyle(root).paddingBottom) || 0 : 0, foot = root ? Math.ceil(Math.max(0, ...[...root.children].map((el) => el.getBoundingClientRect().bottom)) + window.scrollY + Math.max(pad, 20)) : 0;
    const W = doc.clientWidth, H = Math.max(foot ? Math.min(doc.scrollHeight, foot) : doc.scrollHeight, 1), copy = doc.cloneNode(true), LIVE = "canvas, input, textarea, select, details";
    const now = [...copy.querySelectorAll(LIVE)];
    // A copy has no drawing on its canvases and nothing that was typed or picked.
    [...doc.querySelectorAll(LIVE)].forEach((el, i) => {
      const to = now[i];
      if (el.tagName === "CANVAS") {
        const img = document.createElement("img"), s = getComputedStyle(el);
        for (const a of el.attributes) if (!/^(width|height)$/.test(a.name)) img.setAttribute(a.name, a.value);
        img.style.width = s.width; img.style.height = s.height;
        try { img.src = el.toDataURL("image/png"); } catch {}
        to.replaceWith(img);
      } else if (el.tagName === "SELECT") [...el.options].forEach((o, k) => to.options[k]?.toggleAttribute("selected", o.selected));
      else if (el.tagName === "TEXTAREA") to.textContent = el.value;
      else if (el.tagName === "INPUT") { if (/^(checkbox|radio)$/.test(el.type)) to.toggleAttribute("checked", el.checked); else if (!/^(file|password)$/.test(el.type)) to.setAttribute("value", el.value); }
    });
    for (const el of copy.querySelectorAll("script, noscript, template, link, meta, title, iframe, video, audio, object, embed, .oa-ui")) el.remove();
    const own = document.createElement("style");
    // (a drawing that comes in stands where it ends up)
    own.textContent = `${fonts || ""}\n*, *::before, *::after { animation-duration: 0s !important; animation-delay: 0s !important; animation-fill-mode: forwards !important; transition: none !important; caret-color: transparent !important }`;
    copy.querySelector("head").append(own);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), room = document.createElementNS("http://www.w3.org/2000/svg", "foreignObject");
    // The page's :root is the drawing itself now, so it has the root's marks and its size of letters.
    for (const a of copy.attributes) if (/^(class|style|lang|dir|data-[\w-]+)$/.test(a.name)) svg.setAttribute(a.name, a.value);
    for (const el of [svg, copy]) el.classList.remove("oa-sources", "oa-pencil", "oa-print");
    svg.style.fontSize = getComputedStyle(doc).fontSize;
    for (const el of [svg, room]) { el.setAttribute("width", W); el.setAttribute("height", H); }
    room.append(copy); svg.append(room);
    const img = new Image();
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ""))}`;
    await img.decode();
    const b = part ? part.getBoundingClientRect() : null, box = b ? { x: Math.floor(b.left + window.scrollX), y: Math.floor(b.top + window.scrollY), w: Math.ceil(b.width) + 1, h: Math.ceil(b.height) + 1 } : { x: 0, y: 0, w: W, h: H };
    const k = Math.min(2, 16000 / box.w, 16000 / box.h, Math.sqrt(120e6 / (box.w * box.h)));
    const cv = document.createElement("canvas"), c = cv.getContext("2d");
    cv.width = Math.round(box.w * k); cv.height = Math.round(box.h * k);
    const ground = [document.body, doc].map((el) => getComputedStyle(el).backgroundColor).find((v) => v && v !== "transparent" && !/,\s*0\)$/.test(v));
    c.fillStyle = ground || "#ffffff"; c.fillRect(0, 0, cv.width, cv.height);
    c.scale(k, k); c.drawImage(img, -box.x, -box.y, W, H);
    return new Promise((ok, no) => cv.toBlob((x) => (x ? ok(x) : no(new Error("the picture came out empty"))), "image/png"));
  }

  // ---------------------------------------------------------------- messages from the app page

  window.addEventListener("message", (e) => {
    if (e.source !== parentWin) return;
    const m = e.data;
    if (!m || m.oa !== "dash") return;
    reader.message?.(m);
    switch (m.t) {
      case "data": for (const [id, raw] of Object.entries(m.results || {})) receive(id, raw); break;
      case "params": setVals = dict(copyOf(m.params || {})); rerunAll(); break;
      case "mode": setMode(m.mode); if ("arrange" in m) { arrangeOn = !!m.arrange; placeGrips(); } break;
      case "room": setRoom(Number(m.px) || 0); break;
      case "look": setLook(m.css, m.theme); setTimeout(() => { threadMarks(pins); markSideways(true); }, 50); break;
      case "clear": select(null, { quiet: true }); break;
      case "trace": traced(m.info).catch((err) => ({ unknown: String(err && err.message || err) })).then((trace) => post({ t: "traced", n: m.n, trace })); break;
      case "select": { const el = m.el ? document.getElementById(m.el) : null; if (el) { el.scrollIntoView({ block: "center" }); select(el); } break; }
      case "hl": hl(m.source); break;
      case "agent": agentMarks(m); break;
      case "show-off": { const el = document.querySelector(`[data-oa-wrong="${Number(m.k)}"]`); if (el) { el.scrollIntoView({ block: "center" }); select(el); } break; }
      case "threads": pins = m.list || []; threadMarks(pins); break;
      case "area-mode": areaMode(); break;
      case "show-area": { for (const d of document.querySelectorAll(".oa-area.draft")) d.remove(); shownArea = m.id || null; threadMarks(pins); const t = pins.find((x) => x.id === shownArea), ab = t && areaBox(t); if (ab) window.scrollTo({ top: Math.max(0, ab.top - innerHeight / 3), behavior: "instant" }); break; }
      case "print": printOn(Number(m.tall) || 0); break;
      // what the page shows, for Turn into (viewer/dash-take.js, put in only then)
      case "take": window.__oaTake?.(busy).then((page) => post({ t: "taken", page }), (e) => post({ t: "taken", error: String(e && e.message || e) })); break;
      case "afterprint": printOff(); break;
      case "picture": picture(m.part, m.fonts).then((png) => post({ t: "pictured", n: m.n, png }), (e) => post({ t: "pictured", n: m.n, error: String(e && e.message || e) })); break;
      case "embed": embed(m.part); break;
      case "rpc": { const r = rpcs.get(m.id); if (r) { rpcs.delete(m.id); m.ok ? r.resolve(m.result || {}) : r.reject(new Error(m.error || "not saved")); } break; }
      case "save": saveNow(); post({ t: "saved" }); break;
      case "busy": post({ t: "busy", on: beingFilled() }); break;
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
    document.body.append(selBox, bar, grip, edge);
    reader.start?.();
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

  // For viewer/dash-read.js, which comes right after this file and takes it away.
  const resultOf = (id) => (calcs.has(id) ? calcResult(id) : results.get(id));
  // the sources a part of the page reads: the one it names, then those its drawing asked for
  function depsOf(el) {
    const out = new Set(), src = el.closest("[data-source]");
    if (src && rootEl().contains(src)) out.add(sourceOf(src));
    for (let n = el.closest("[data-draw]"); n; n = n.parentElement && n.parentElement.closest("[data-draw]")) for (const i of draws.get(n.getAttribute("data-draw"))?.els.get(n)?.deps || []) out.add(i);
    return [...out].filter((i) => datasets[i] || calcs.has(i));
  }
  // ---------------------------------------------------------------- what goes on to the side
  // A box that scrolls sideways (a wide table on a phone) fades at the edge where more of it is, so a person sees that
  // it goes on; the fade follows as it is scrolled. The column with the rows' names stays at the left meanwhile, so a
  // number far to the right can still be read with its row.
  const SIDE_CSS = ".dash-more-r{-webkit-mask-image:linear-gradient(to right,#000 calc(100% - 48px),transparent);mask-image:linear-gradient(to right,#000 calc(100% - 48px),transparent)}"
    + ".dash-more-l{-webkit-mask-image:linear-gradient(to right,transparent,#000 48px);mask-image:linear-gradient(to right,transparent,#000 48px)}"
    + ".dash-more-l.dash-more-r{-webkit-mask-image:linear-gradient(to right,transparent,#000 48px,#000 calc(100% - 48px),transparent);mask-image:linear-gradient(to right,transparent,#000 48px,#000 calc(100% - 48px),transparent)}"
    + ".dash-hold{position:sticky!important;left:0;z-index:3}"
    + ".dash-more-l[style*='--dash-held']{--dash-l:#000 var(--dash-held),transparent var(--dash-held),#000 calc(var(--dash-held) + 24px);-webkit-mask-image:linear-gradient(to right,var(--dash-l));mask-image:linear-gradient(to right,var(--dash-l))}"
    + ".dash-more-l.dash-more-r[style*='--dash-held']{-webkit-mask-image:linear-gradient(to right,var(--dash-l),#000 calc(100% - 48px),transparent);mask-image:linear-gradient(to right,var(--dash-l),#000 calc(100% - 48px),transparent)}";
  const sideways = new WeakSet();
  const clear = (c) => c === "transparent" || /^rgba\(.*, 0\)$/.test(c);
  const seeThrough = (c) => clear(c) || /^rgba\(|\/ 0?\./.test(c);
  // The names: the column of the row's key, else the first. Not where one of them stands for several rows, nor when they
  // would take half the width.
  function holdNames(t, el, again) {
    const held = [...t.querySelectorAll(".dash-hold")], bare = (n, a) => { if (n.getAttribute(a) === "") n.removeAttribute(a); };
    const letGo = () => { for (const c of held) { c.classList.remove("dash-hold"); c.style.removeProperty("background"); bare(c, "class"); bare(c, "style"); } if (held.length) { el.style.removeProperty("--dash-held"); bare(el, "style"); } };
    if (again) { letGo(); held.length = 0; }
    if (mode === "pencil" || el.scrollWidth - el.clientWidth <= 2) return letGo();
    const key = t.getAttribute("data-row-key"), th = key && [...t.querySelectorAll("th[data-field]")].find((h) => h.getAttribute("data-field") === key), at = th ? th.cellIndex : 0;
    const rows = [...t.rows].filter((row) => row.cells.length), cells = rows.map((row) => row.cells[at]), wide = Math.max(0, ...cells.filter((c) => c?.colSpan === 1).map((c) => c.offsetWidth));
    if (cells.length < 2 || !wide || wide > el.clientWidth / 2 || cells.some((c, i) => !c || c.rowSpan > 1 || (at && rows[i].cells.length !== rows[0].cells.length))) return letGo();
    if (cells.every((c) => c.classList.contains("dash-hold")) && el.style.getPropertyValue("--dash-held") === `${wide}px`) return;
    if (!held.length && cells.some((c) => { const g = getComputedStyle(c); return g.position === "sticky" && g.left !== "auto"; })) return;   // the page does it itself
    for (const c of cells) {
      if (c.classList.contains("dash-hold")) continue;
      const own = [];   // what is painted under the cell, the nearest first, down to one that covers
      for (let n = c; n; n = n.parentElement) { const g = getComputedStyle(n).backgroundColor; if (!clear(g)) own.push(g); if (own.length && !seeThrough(own[own.length - 1])) break; }
      const ground = own.length && !seeThrough(own[own.length - 1]) ? own.pop() : "Canvas";
      c.style.setProperty("background", [...own.map((g) => `linear-gradient(${g},${g})`), ground].join(","));
      c.classList.add("dash-hold");
    }
    el.style.setProperty("--dash-held", `${wide}px`);
  }
  function sideEdges(el) {
    const over = el.scrollWidth - el.clientWidth > 2;
    el.classList.toggle("dash-more-r", over && el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
    el.classList.toggle("dash-more-l", over && el.scrollLeft > 2);
  }
  function markSideways(again) {   // again: the page's colours changed
    const root = rootEl();
    if (!root) return;
    if (!document.getElementById("dash-side")) document.head.append(Object.assign(document.createElement("style"), { id: "dash-side", textContent: SIDE_CSS }));
    for (const t of root.querySelectorAll("table")) {
      let el = t.parentElement;
      while (el && el !== root && !/^(auto|scroll)$/.test(getComputedStyle(el).overflowX)) el = el.parentElement;
      if (!el || el === root) continue;
      if (!sideways.has(el)) { sideways.add(el); el.addEventListener("scroll", () => sideEdges(el), { passive: true }); }
      holdNames(t, el, again === true);
      sideEdges(el);
    }
  }
  let sideTimer = 0;
  const sideSoon = () => { clearTimeout(sideTimer); sideTimer = setTimeout(markSideways, 120); };
  if (typeof MutationObserver === "function") {
    const start = () => { const root = rootEl(); if (root) { new MutationObserver(sideSoon).observe(root, { childList: true, subtree: true }); sideSoon(); } };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
    window.addEventListener("resize", sideSoon);
  }

  window.__oaPage = {
    INIT, STATIC, post, reader, datasets, calcs, results, resultOf, rowsOf, isRow, titleOf, depsOf, root: rootEl, visible, sourceOf, isFigure, infoOf, shownOf, tableCells, headsOf, whereOf, rectOf, params, settleSoon,
    isNone: (s) => !String(s ?? "").trim() || NONE.test(clean(s)), bar, select, selected: () => sel, mode: () => mode, pins: () => pins,
  };

  // For tests in Node: the parts that need no page.
  window.__dashTest = { dash, receive, flush: () => flush(), errors, report: () => report(), markProblems, agrees, setMode, serialize, start };
})();
