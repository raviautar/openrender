// OpenRender sheet page: the window that filters a table by one of its columns: its values with ticks and a field to look
// for them, or a condition. A column of forty thousand order numbers lists the first few hundred of what is looked for.
//
//   filterColumn(X, t, k, {si}) -> opens it for the k-th column of the table t
import { esc } from "./ui.js";
import { parseRange, colName } from "./sheet-formula.js";
import { isDateFormat, formatValue, parseDate, parseInput, todayIn } from "./sheet-format.js";
import { lastDataRow, totalRowsIn } from "./sheet-ops.js";

const MOST = 300;       // values listed at once
const TESTS = [["gt", "Is greater than", "Is after"], ["gte", "Is at least", "Is on or after"], ["lt", "Is less than", "Is before"], ["lte", "Is at most", "Is on or before"], ["eq", "Is equal to", "Is on"], ["ne", "Is not equal to", "Is not on"], ["between", "Is between", "Is between"], ["contains", "Text contains"], ["empty", "Is empty", "Is empty"], ["notEmpty", "Is not empty", "Is not empty"]];

// A condition as typed, for a column of dates (days: its cells' look, times: some of them have a time) or not, as the
// filter it is; null when a day was meant and can't be read. The whole of a day belongs to it, whatever the time.
export function typedTest(op, a, b, { days = false, times = false, locale = "en-US" } = {}) {
  if (op === "empty" || op === "notEmpty") return { op };
  if (op === "contains") return { op, value: a };
  const END = 1 - 1e-6;
  if (days) {
    const [x, y] = [a, b].map((s) => parseDate(String(s ?? "").trim(), locale)?.v);
    if (x == null || (op === "between" && y == null)) return null;
    const whole = times && Number.isInteger(x);
    if (op === "between") { const [lo, hi] = x <= y ? [x, y] : [y, x]; return { op, value: lo, value2: times && Number.isInteger(hi) ? hi + END : hi }; }
    if (whole && op === "eq") return { op: "between", value: x, value2: x + END };
    return { op, value: whole && (op === "gt" || op === "lte") ? x + END : x };
  }
  const num = (s) => { const t = String(s ?? "").trim(), v = t === "" ? null : parseInput(t.replace(/^[$€£¥]\s*/, ""), locale)?.v; return typeof v === "number" ? v : t; };
  return { op, value: num(a), ...(op === "between" ? { value2: num(b) } : {}) };
}

// The values of a column as its list has them, {text: value}: numbers and days by how much they are, however they are
// written (€ 120,00 before € 1.018,47; March before April), then words; what is empty stands first.
export function listOrder(seen) {
  const order = new Intl.Collator(undefined, { numeric: true }), rank = (t) => (t === "" ? 0 : typeof seen.get(t) === "number" ? 1 : 2);
  return [...seen.keys()].sort((a, b) => rank(a) - rank(b) || (rank(a) === 1 ? seen.get(a) - seen.get(b) : 0) || order.compare(a, b));
}

export function filterColumn(X, t, k, { si }) {
  const { G } = X, g = parseRange(t.range), c = g.c1 + k, r0 = g.r1 + (t.header !== false ? 1 : 0), locale = G.model.book.locale || "en-US";
  const counts = new Map(), seen = new Map();
  // a total row isn't one of the values (sheet-ops.js totalRowsIn)
  const last = lastDataRow(G.sheet(), g, r0), totals = totalRowsIn(G.sheet(), G.sid, g, r0, last, (sid, r, cc) => G.engine.show(sid, r, cc));
  let nums = 0, days = 0, times = false, fmt = null;
  for (let r = r0; r <= last; r++) {
    if (totals.has(r)) continue;
    const s = G.engine.show(G.sid, r, c), v = s.value;
    counts.set(s.text, (counts.get(s.text) || 0) + 1);
    if (!seen.has(s.text)) seen.set(s.text, v);
    if (typeof v !== "number") { if (v != null && v !== "") nums--; continue; }
    nums++;
    if (isDateFormat(s.fmt)) { days++; fmt ||= s.fmt; if (!Number.isInteger(v)) times = true; }
  }
  const dated = days > 0 && days * 2 > nums;
  const values = listOrder(seen), lower = values.map((v) => v.toLowerCase());
  const f = X.mine.seen(t).filters?.[colName(c)] || {};
  const on = new Set(f.values ? values.filter(((set) => (v) => set.has(v.toLowerCase()))(new Set(f.values.map((v) => String(v).toLowerCase())))) : values);
  const was = (v) => (v == null ? "" : dated && typeof v === "number" ? formatValue(Math.floor(v), "yyyy-mm-dd", locale).text : typeof v === "number" ? v.toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 10 }) : v);
  const d = document.createElement("dialog"), still = X.still(), $ = (s) => d.querySelector(s);
  d.className = "oa-dialog sx-filter";
  d.setAttribute("aria-label", "Filter");
  const title = (t.header !== false ? G.engine.show(G.sid, g.r1, c).text : "") || `Column ${colName(c)}`;
  // sorting by it, first, as from a column's menu in Sheets and Excel
  const [up, down] = dated ? ["Oldest first", "Newest first"] : nums > 0 ? ["Smallest first", "Largest first"] : ["A to Z", "Z to A"];
  // the conditions, one of which must hold: one, or as many as were joined by or
  const had = f.op === "either" ? f.tests : [f], MOST_TESTS = Math.max(4, had.length);
  const testRow = (f, i) => `<div class="sx-ftest">${i ? '<span class="sx-forw">or</span>' : ""}<select aria-label="Condition">${TESTS.filter((x) => !dated || x[2]).map(([v, l, day]) => `<option value="${v}" ${f.op === v ? "selected" : ""}>${dated ? day : l}</option>`).join("")}</select>
      <input class="v1" aria-label="Value" ${dated ? `placeholder="A day, like ${esc(formatValue(todayIn(G.model.book.timeZone), fmt && !/[hs]/i.test(fmt) ? fmt : "yyyy-mm-dd", locale).text)}"` : ""} value="${esc(was(f.value))}"><input class="v2" aria-label="And" placeholder="and" value="${esc(was(f.value2))}"></div>`;
  d.innerHTML = `<h2>Filter by ${esc(title)}</h2>${X.mine.switchHtml(X.mine.who(t))}
    <div class="sx-fsort"><button type="button" class="btn" data-sort="a">${si("sortUp")}Sort ${up}</button><button type="button" class="btn" data-sort="d">${si("sortDown")}Sort ${down}</button></div>
    <div class="dp-tabs" role="tablist"><button type="button" role="tab" data-t="values" aria-selected="${!f.op}">Values</button><button type="button" role="tab" data-t="cond" aria-selected="${!!f.op}">Condition</button></div>
    <div class="sx-fv" ${f.op ? "hidden" : ""}>${values.length > 8 ? `<input type="search" class="sx-ffind" placeholder="Find a value" aria-label="Find a value" autocomplete="off" spellcheck="false">` : ""}
      <div class="sx-fbtns"><button type="button" class="link-btn" data-all="1">Select all</button> · <button type="button" class="link-btn" data-all="0">Clear</button><span class="sx-fsay" role="status"></span></div>
      <div class="sx-vals"></div></div>
    <div class="sx-fc" ${f.op ? "" : "hidden"}><div class="sx-ftests">${had.map(testRow).join("")}</div><button type="button" class="link-btn sx-for" data-or>Or another condition</button><p class="sx-fbad" role="alert" hidden></p></div>
    <div class="actions"><button type="button" class="btn" value="clear">Clear filter</button><span class="grow"></span><button type="button" class="btn" value="no">Cancel</button><button type="button" class="btn primary" value="yes">Apply</button></div>`;
  document.body.append(d);
  X.mine.bindSwitch($(".sx-who"));

  // the values looked for (all without a word), the first of them drawn; ticks are kept in on, also of those not drawn
  let hits = [], touched = false;
  const find = () => ($(".sx-ffind")?.value || "").trim().toLowerCase();
  function list() {
    const w = find();
    hits = w ? values.map((_, i) => i).filter((i) => lower[i].includes(w)) : values.map((_, i) => i);
    $(".sx-vals").innerHTML = hits.slice(0, MOST).map((i) => `<label><input type="checkbox" data-i="${i}" ${on.has(values[i]) ? "checked" : ""}><span>${esc(values[i] || "(empty)")}</span><span class="n">${counts.get(values[i])}</span></label>`).join("");
    $(".sx-fsay").textContent = !hits.length ? "Nothing like that here" : hits.length > MOST ? `The first ${MOST} of ${hits.length.toLocaleString("en-US")}` : w ? `${hits.length} of ${values.length.toLocaleString("en-US")}` : "";
  }
  list();
  const tests = () => [...d.querySelectorAll(".sx-ftest")].map((row) => ({ op: row.querySelector("select"), v1: row.querySelector(".v1"), v2: row.querySelector(".v2") }));
  const sync = () => { for (const x of tests()) { x.v2.hidden = x.op.value !== "between"; x.v1.hidden = x.op.value === "empty" || x.op.value === "notEmpty"; } $(".sx-fbad").hidden = true; $("[data-or]").hidden = tests().length >= MOST_TESTS; };
  sync();
  $(".sx-ftests").addEventListener("change", sync);
  $(".sx-ffind")?.addEventListener("input", list);
  d.addEventListener("change", (e) => { const i = e.target.dataset?.i; if (i == null) return; touched = true; if (e.target.checked) on.add(values[i]); else on.delete(values[i]); });
  // Enter in a field is Apply
  d.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.isComposing || e.keyCode === 229) return; if (e.key === "Enter" && e.target.matches?.("input:not([type=checkbox])")) { e.preventDefault(); $('.actions [value="yes"]').click(); } });
  d.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-t]");
    if (tab) { d.querySelectorAll("[data-t]").forEach((x) => x.setAttribute("aria-selected", String(x === tab))); $(".sx-fv").hidden = tab.dataset.t !== "values"; $(".sx-fc").hidden = tab.dataset.t !== "cond"; return; }
    const so = e.target.closest("[data-sort]");
    if (so) { const w = X.mine.readSwitch(d); d.close(); if (still()) X.mine.set(t, { sort: [{ col: colName(c), ...(so.dataset.sort === "d" ? { desc: true } : {}) }] }, w); return; }
    const all = e.target.closest("[data-all]");
    if (all) { touched = true; for (const i of hits) if (all.dataset.all === "1") on.add(values[i]); else on.delete(values[i]); list(); return; }
    if (e.target.closest("[data-or]")) { const box = document.createElement("div"); box.innerHTML = testRow({}, 1); $(".sx-ftests").append(box.firstElementChild); sync(); tests().at(-1).op.focus(); return; }
    const b = e.target.closest(".actions button");
    if (!b) return;
    const w = X.mine.readSwitch(d), set = (filter) => { d.close(); if (still()) X.mine.set(t, { col: colName(c), filter }, w); };
    if (b.value === "no") { d.close(); return; }
    if (b.value === "clear") { set(null); return; }
    if (b.value !== "yes") return;
    if (!$(".sx-fc").hidden) {
      // (one added and left empty is none)
      const typed = tests().filter((x, i) => !i || x.v1.hidden || x.v1.value.trim() !== "").map((x) => typedTest(x.op.value, x.v1.value, x.v2.value, { days: dated, times, locale }));
      if (typed.some((x) => !x)) { const p = $(".sx-fbad"); p.textContent = "That isn't a day this sheet can read. Try 2026-03-01."; p.hidden = false; return; }
      const test = typed.length > 1 ? { op: "either", tests: typed } : typed[0];
      set(test);
      return;
    }
    // a word looked for and Enter: those with it, as in Excel, unless ticks were set by hand
    const word = find(), keep = word && !touched ? hits.map((i) => values[i]) : values.filter((v) => on.has(v));
    if (word && !keep.length) return;
    set(keep.length === values.length ? null : { values: keep });
  });
  d.addEventListener("close", () => { d.remove(); X.focusSink(); });
  d.showModal();
  if (!f.op && matchMedia?.("(pointer: fine)").matches) $(".sx-ffind")?.focus();
}
