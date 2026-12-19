// The dashboard check's reading of what a figure shows (viewer/dash-runtime.js): numbers with units, currencies,
// arrows, brackets, compact forms and decimal commas, dates in every common form and in four time zones, words, and a
// table's cells matched to their rows. A right figure passes, a wrong one is said.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeWindow } from "./fake-dom.mjs";
import { ROOT } from "./helpers.mjs";

const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
const ok = (rows) => ({ status: "ok", rows, columns: Object.keys(rows[0] || {}) });
function page(html, { lang = null, datasets = ["t"] } = {}) {
  const dom = makeWindow({ html, init: { datasets: Object.fromEntries(datasets.map((k) => [k, { title: k }])), defaults: {}, params: {}, user: "you", theme: "light", mode: "select", scripts: [] } });
  if (lang) dom.document.documentElement.setAttribute("lang", lang);
  dom.load(path.join(ROOT, "viewer", "dash-runtime.js"));
  return dom;
}
const readIn = (lang) => page("<p></p>", { lang }).win.__dashTest.agrees;
function table(cases, agrees, label = "") {
  const wrong = cases.filter(([shown, value, want]) => agrees(shown, value) !== want).map(([shown, value, want]) => `${label}${JSON.stringify(shown)} for ${typeof value === "number" ? value : JSON.stringify(value)} should ${want ? "pass" : "be said"}`);
  assert.deepEqual(wrong, []);
}
async function marks(html, rows, opts) {
  const dom = page(html, opts);
  await tick();
  dom.win.send({ t: "data", results: { t: ok(rows) } });
  let r;
  for (let t = 0; t < 400 && !(r = dom.posted.find((m) => m.t === "report")); t++) await tick(25);
  assert.ok(r, "the page reports");
  return r.check.page.map((p) => p.what);
}

test("numbers: units, currencies, arrows, brackets and compact forms", () => {
  table([
    ["1,234", 1234, true], ["1,234 orders", 1234, true], ["1 234", 1234, true], ["1’234", 1234, true], ["1,23,456", 123456, true], ["1235", 1234, false], ["12.3 days", 12.3456, true], ["12.4 days", 12.3456, false],
    ["112 orders", 12, false], ["15 orders", 5, false], ["$15 off 5", 5, false], ["12.9 units", 12, false], ["12 of 40", 12, true], ["12 of 40", 40, false],
    ["$1,234.50", 1234.5, true], ["CHF 1,200", 1200, true], ["CHF1,200", 1200, true], ["₹1,200", 1200, true], ["R$ 1,200", 1200, true], ["1,200 kr", 1200, true], ["€ 1.234,-", 1234, true], ["US$1.2M", 1.2e6, true], ["CHF 1,300", 1200, false],
    // signs
    ["-12 units", 12, false], ["12 units", -12, false], ["–5%", -0.05, true], ["−$1.2M", -1.2e6, true], ["$-5", -5, true], ["-$5", 5, false], ["- 5", -5, true], ["Covid-19", 19, true],
    ["▲ 12.4%", 0.1239, true], ["▲ 12.4%", -0.1239, false], ["▼ 5%", -0.05, true], ["▼ 5%", 0.05, false], ["5% ▼", -0.05, true], ["1,234 ▼ 5%", 1234, true], ["Down 5%", -0.05, true], ["5% lower", -0.05, true], ["Up 5%", -0.05, false],
    ["+12.4% vs last month", 0.1239, true], ["+12.4%", -0.124, false], ["+12.4% (was 11.1%)", 0.111, false],
    ["($1,234)", -1234, true], ["($1,234)", 1234, false], ["(1,234)", -1234, true], ["(1,234)", 1234, false], ["(12)", 12, true], ["(12%)", 0.12, true], ["(-5%)", -0.05, true], ["Open (12)", 12, true], ["Open (12)", 13, false],
    // compact
    ["1.2K", 1234, true], ["2M", 1.6e6, true], ["2M", 1.4e6, false], ["$4.2B", 4.2e9, true], ["$4.2B", 4.2e6, false], ["4.2G", 4.2e9, true], ["500m", 0.5, true], ["$500m", 5e8, true], ["$1.2bn", 1.2e9, true], ["1.2 million", 1.2e6, true], ["₹3.5 Cr", 3.5e7, true], ["₹2 lakh", 2e5, true], ["1.2K", 1.2, false], ["950K", 950, false], ["120k", 123456, true], ["130k", 123456, false], ["120", 118, false],
    // percentages: a share of 1, or a number of percents
    ["45%", 0.45, true], ["45%", 45, true], ["0.45%", 0.45, false], ["0%", 0.45, false], ["1%", 0.6, false], ["12 percent", 0.12, true], ["2.1 pp", 2.1, true], ["2.1 pp", 0.021, true], ["45 bps", 0.0045, true], ["34%", "34%", true], ["0.34", "34%", true],
    // about, more than, less than
    ["~1,200", 1234, true], ["~1,200", 1334, false], ["1,200+", 1234, true], ["<1%", 0.004, true], ["<1%", 0.04, false], [">99%", 0.9987, true], ["over 1,200", 1150, false],
    // lengths and sizes
    ["1h 23m", 83, true], ["1h 23m", 4980, true], ["1h 23m", 84.5, false], ["3h 20m", 200, true], ["1:23:45", 5025, true], ["3:45", 225, true], ["3:45", 3, false], ["12 min", 720, true], ["250 ms", 0.25, true], ["12 min", 13, false], ["1.2 GB", 1.2e9, true], ["1 KB", 1024, true], ["1.2 km", 1200, true], ["3.4x", 3.4, true],
    // a label before the number
    ["Q3 1,234", 1234, true], ["Week 12: 40", 40, true], ["Week 12: 41", 40, false], ["1st", 1, true],
    // what isn't a figure at all
    ["NaN", NaN, false], ["$NaN", NaN, false], ["NaN%", 0.4, false], ["Infinity%", Infinity, false], ["undefined", null, false], ["null", null, false], ["0", null, false], ["$0", null, false], ["—", null, true], ["n/a", NaN, true], ["", null, true], ["—", 500, false], ["", 500, false], ["–", 0, true], ["None", 0, true], ["None", 4, false],
    ["-0.0%", -0.0004, true], ["1e-7", 1e-7, true], ["1.2345678e+21", 1.2345678e21, true], ["0.0", 0.00001, true], ["1,234", "1234", true], ["1235", "1234", false], ["5", "05", true], ["2", "12", false], ["$1,234", "$1,234.00", true],
  ], readIn("en"));
});

test("a decimal comma: the page's language settles 1.234, a page without one leaves it open", () => {
  const always = [["12,5 %", 0.125, true], ["1.234,50 €", 1234.5, true], ["1 234,5", 1234.5, true], ["1,234.5", 1234.5, true], ["1.5", "1,5", true], ["1,5", "1,5", true], ["€1,5", "1,5", true], ["15", "1,5", false], ["1,234.5", "1.234,5", true], ["1.2.3", "1.2.4", false], ["1.2.3", 123, false]];
  for (const lang of ["en", "nl", "de", "fr", null]) table(always, readIn(lang), `${lang}: `);
  table([["1.234", 1234, false], ["1.234", 1.234, true], ["1,234", 1.234, false], ["1,234", 1234, true]], readIn("en"));
  for (const lang of ["nl", "de", null]) table([["1.234", 1234, true], ["1,234", 1.234, true], ["1,234", 1234, true], ["1.234", 1235, false], ["1,234", 12.34, false]], readIn(lang), `${lang}: `);
  table([["1,2 Mio. €", 1.2e6, true], ["3,4 Mrd.", 3.4e9, true], ["12 Tsd.", 12000, true], ["5% weniger", -0.05, true], ["1,3 Mio. €", 1.2e6, false]], readIn("de"));
  table([["1,2 mln", 1.2e6, true], ["3 mld.", 3e9, true]], readIn("nl"));
  table([["12 t", 12000, true], ["1,2 mio.", 1.2e6, true]], readIn("da"));
  table([["12 B", 12000, true], ["%45,5", 0.455, true], ["%46", 0.45, false]], readIn("tr"));
  table([["1,5 miliona", 1.5e6, true], ["7,5 tysiąca", 7500, true], ["7,5 tysiąca", 8500, false]], readIn("pl"));
  table([["1.2万", 12000, true], ["1.2万円", 12000, true], ["1.3万円", 12000, false]], readIn("ja"));
});

const DATES = [
  ["Mar 5, 2024", "2024-03-05", true], ["Mar 4, 2024", "2024-03-05", false], ["Mar 6, 2024", "2024-03-05", false], ["Mar 5, 2023", "2024-03-05", false],
  ["Mar 5", "2024-03-05", true], ["Mar 05", "2024-03-05", true], ["5 Mar 2024", "2024-03-05", true], ["5 March", "2024-03-05", true], ["05-Mar-24", "2024-03-05", true], ["2024 Mar 5", "2024-03-05", true], ["March 5th, 2024", "2024-03-05", true], ["Mar 5 '24", "2024-03-05", true],
  ["Feb 29", "2024-02-29", true], ["Feb 29, 2024", "2024-02-29", true], ["Feb 28", "2024-02-29", false], ["Dec 31, 2023", "2024-01-01", false], ["Jan 1, 2025", "2024-12-31", false],
  ["3/5/2024", "2024-03-05", true], ["05/03/2024", "2024-03-05", true], ["05.03.2024", "2024-03-05", true], ["3/5/24", "2024-03-05", true], ["3/5", "2024-03-05", true], ["3/4/2024", "2024-03-05", false], ["2024/03/05", "2024-03-05", true], ["2024-03-04", "2024-03-05", false],
  ["Mar 2024", "2024-03", true], ["March 2024", "2024-03-01", true], ["Mar 2024", "2024-03-05", true], ["Mar '24", "2024-03", true], ["Mar 24", "2024-03", true], ["Mar", "2024-03", true], ["03/2024", "2024-03", true], ["Feb 2024", "2024-03-01", false], ["Mar 2023", "2024-03", false], ["Mar 1, 2024", "2024-03", true], ["Mar 5, 2024", "2024-03", false],
  ["Q1 2024", "2024-01-01", true], ["Q2 2024", "2024-01-01", false], ["Q3 '24", "2024-Q3", true], ["2024", "2024-03-05", true], ["2023", "2024-03-05", false], ["W10", "2024-03-04", true], ["Week 10", "2024-W10", true], ["Week 11", "2024-W10", false], ["Mar 4, 2024", "2024-W10", true],
  ["Tue, Mar 5", "2024-03-05", true], ["Mon, Mar 5", "2024-03-05", false], ["Tuesday", "2024-03-05", true], ["Wed", "2024-03-05", false], ["Mar 4–10", "2024-03-04", true], ["Feb 26 – Mar 3", "2024-02-26", true], ["Feb 26 – Mar 3", "2024-02-27", false],
  ["Mar 5, 2024", "3/5/2024", true], ["2024-03-05", "Mar 5, 2024", true], ["Mar 6, 2024", "3/5/2024", false], ["Jan", "January", true], ["Feb", "January", false], ["Mar", 3, true], ["Apr", 3, false], ["Mar 5, 2024", 20240305, true],
  ["Mar 5, 2024", "2024-03-05T12:00:00Z", true], ["Mar 7, 2024", "2024-03-05T12:00:00Z", false], ["Mar 5, 2024, 9:00 AM", "2024-03-05T09:00:00", true], ["Mar 5, 2024, 10:00 AM", "2024-03-05T09:00:00", false], ["Mar 5, 2024, 9:00 PM", "2024-03-05T09:00:00", false], ["21:30", "2024-03-05 21:30", true], ["9:30 PM", "2024-03-05 21:30", true],
  ["Mar 5, 2024", 1709640000000, true], ["Mar 5, 2024", 1709640000, true], ["Mar 8, 2024", 1709640000000, false], ["9 PM", 21, true], ["—", "2024-03-05", false], ["Invalid Date", "2024-03-05", false], ["12", "2024-03-05", false],
  ["5 maart 2024", "2024-03-05", true], ["4 maart 2024", "2024-03-05", false], ["Mar 24", "2024-03-05", false],
];
test("dates: the same day in any common form, never the day before or after, in every time zone", () => {
  const was = process.env.TZ;
  try {
    for (const [zone, offset] of [["UTC", 0], ["America/Los_Angeles", 480], ["Asia/Kolkata", -330], ["Europe/Amsterdam", -60]]) {
      process.env.TZ = zone;
      assert.equal(new Date(2024, 0, 15).getTimezoneOffset(), offset, zone);
      const agrees = readIn("en");
      table(DATES, agrees, `${zone}: `);
      // a moment shown in the reader's own zone, or in UTC
      for (const at of ["2024-03-05T02:00:00Z", "2024-03-05T22:00:00Z", "2024-03-05T23:30:00+05:30"]) for (const timeZone of [undefined, "UTC"]) {
        const shown = new Date(at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short", timeZone });
        assert.equal(agrees(shown, at), true, `${zone}: ${shown} for ${at}`);
      }
      assert.equal(agrees(new Date(2024, 2, 5).toLocaleDateString("en-US"), new Date(2024, 2, 5)), true);
      table([["5 maart 2024", "2024-03-05", true], ["5 mrt", "2024-03-05", true], ["di 5 maart", "2024-03-05", true], ["wo 5 maart", "2024-03-05", false], ["6 maart 2024", "2024-03-05", false]], readIn("nl"), `${zone}: `);
      table([["5. 3. 2024", "2024-03-05", true], ["4. 3. 2024", "2024-03-05", false]], readIn("cs"), `${zone}: `);
      table([["5 thg 3, 2024", "2024-03-05", true], ["4 thg 3, 2024", "2024-03-05", false]], readIn("vi"), `${zone}: `);
      table([["2024年3月5日", "2024-03-05", true], ["3月5日", "2024-03-05", true], ["3月6日", "2024-03-05", false], ["2024年3月", "2024-03", true]], readIn("ja"), `${zone}: `);
    }
  } finally { if (was === undefined) delete process.env.TZ; else process.env.TZ = was; }
});

test("dates said from now: 3 days ago, yesterday", () => {
  const ago = (days) => new Date(Date.now() - days * 864e5).toISOString();
  table([["3 days ago", ago(3), true], ["3 days ago", ago(9), false], ["yesterday", ago(1), true], ["yesterday", ago(5), false], ["2h ago", ago(2 / 24), true], ["in 2 days", ago(-2), true]], readIn("en"));
});

test("words: the same ones, some of them, never their opposite", () => {
  table([
    ["Shipped", "shipped", true], ["In progress", "in_progress", true], ["Shipped ✓", "Shipped", true], ["Not shipped", "Shipped", false], ["Shipped", "Not shipped", false], ["Inactive", "Active", false], ["Unpaid", "Paid", false],
    ["Northwind", "Northwind Trading", true], ["A very long na…", "A very long name indeed", true], ["Region: EMEA", "EMEA", true], ["APAC", "EMEA", false], ["Yes", true, true], ["No", true, false], ["✓", true, true],
    ["a, b", ["a", "b"], true], ["v1.2.3", "1.2.3", true], ["Route 66", "Route 67", false],
  ], readIn("en"));
});

test("a percent under 1 is right where its column is in percents, a unit may stand beside the mark", async () => {
  const cell = (shown, v) => `<b data-source="t" data-field="${v}" data-row="0">${shown}</b>`;
  assert.deepEqual(await marks(cell("0.4%", "growth"), [{ growth: 0.4 }, { growth: 3.1 }]), []);
  assert.deepEqual(await marks(cell("0.4%", "growth"), [{ growth: 0.4 }, { growth: 0.9 }]), ['shows "0.4%" but t.growth is 0.4']);
  assert.deepEqual(await marks(cell("0.4%", "growth_pct"), [{ growth_pct: 0.4 }]), []);
  assert.deepEqual(await marks(cell("$1.2M", "revenue_mln"), [{ revenue_mln: 1.2 }]), []);
  assert.deepEqual(await marks(`<p>${cell("45", "share")}% of orders</p>`, [{ share: 0.45 }]), []);
  assert.deepEqual(await marks(`<p>${cell("45", "share")} of orders</p>`, [{ share: 0.45 }]), ['shows "45" but t.share is 0.45']);
  assert.deepEqual(await marks(`<table data-source="t" data-row-key="k"><thead><tr><th data-field="k">K</th><th data-field="s">Share (%)</th><th data-field="r">Revenue ($M)</th></tr></thead><tbody><tr><td>a</td><td>45</td><td>1.2</td></tr></tbody></table>`, [{ k: "a", s: 0.45, r: 1.2e6 }]), []);
});

test("a figure that stays empty or on its dash while its data is there is said; a drawn one isn't", async () => {
  const mark = (inner, more = "") => `<b id="x" data-source="t" data-field="n" data-row="0"${more}>${inner}</b>`;
  assert.deepEqual(await marks(mark(""), [{ n: 500 }]), ["shows nothing but t.n is 500"]);
  assert.deepEqual(await marks(mark("—", ` class="dash-skeleton"`), [{ n: 500 }]), ['shows "—" but t.n is 500']);
  assert.deepEqual(await marks(mark("—"), [{ n: null }]), []);
  assert.deepEqual(await marks(mark("—"), []), []);
  assert.deepEqual(await marks(mark("", ` style="width:50%"`), [{ n: 500 }]), []);
  assert.deepEqual(await marks(mark("<i></i>"), [{ n: 500 }]), []);
});

test("a % or an & in data-where and data-key is read as it is written, and encoded", async () => {
  const rows = [{ p: "Ops", n: 1 }, { p: "100% cotton", n: 5 }, { p: "R&D", n: 6 }, { p: "Smith, Ann", n: 7 }];
  const b = (where, n) => `<b data-source="t" data-field="n" data-where="${where}">${n}</b>`;
  assert.deepEqual(await marks(b("p=100% cotton", 5) + b("p=100%25%20cotton", 5) + b("p=R&amp;D", 6) + b("p=R%26D;n=6", 6) + b("p=Ops&amp;n=1", 1), rows), []);
  assert.deepEqual(await marks(b("p=100% cotton", 6), rows), ['shows "6" but t.n is 5']);
  const t = (key, n) => `<table data-source="t" data-row-key="p"><thead><tr><th data-field="n">N</th></tr></thead><tbody><tr data-key="${key}"><td>${n}</td></tr></tbody></table>`;
  for (const key of ["100% cotton", "100%25%20cotton"]) assert.deepEqual(await marks(t(key, 9), rows), ['a cell shows "9" but t.n for 100% cotton is 5']);
  assert.deepEqual(await marks(t("Smith, Ann", 9), rows), ['a cell shows "9" but t.n for Smith, Ann is 7']);
});

const tableOf = (rows, fields) => `<table data-source="t" data-row-key="${fields[0]}"><thead><tr>${fields.map((f) => `<th data-field="${f}">${f}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
test("a table's rows are found by a key written another way, twins are told apart, and every cell is checked", async () => {
  const days = [{ day: "2024-03-05", n: 7 }, { day: "2023-03-05", n: 8 }, { day: "2024-03-06", n: 9 }];
  assert.deepEqual(await marks(tableOf([["Mar 6, 2024", 9], ["Mar 5, 2024", 7], ["Mar 5, 2023", 8]], ["day", "n"]), days), []);
  assert.deepEqual(await marks(tableOf([["Mar 6, 2024", 9], ["Mar 5, 2024", 999]], ["day", "n"]), days), ['a cell shows "999" but t.n for Mar 5, 2024 is 7']);
  const twins = [{ r: "EMEA", n: 1 }, { r: "EMEA", n: 2 }, { r: "EMEA", n: 3 }];
  assert.deepEqual(await marks(tableOf([["EMEA", 3], ["EMEA", 1], ["EMEA", 2]], ["r", "n"]), twins), []);
  assert.deepEqual(await marks(tableOf([["EMEA", 3], ["EMEA", 1], ["EMEA", 5]], ["r", "n"]), twins), ['a cell shows "5" but t.n for EMEA is 2']);
  assert.deepEqual(await marks(tableOf([["EMEA", 1], ["Total", 6]], ["r", "n"]), twins), [], "a total row is no row of the data");
  const many = Array.from({ length: 450 }, (_, i) => ({ k: `k${i}`, n: i }));
  assert.deepEqual(await marks(tableOf(many.map((r) => [r.k, r.n === 440 ? 99999 : r.n]), ["k", "n"]), many), ['a cell shows "99999" but t.n for k440 is 440']);
});

test("a big table looks its rows up, however they are sorted and written", async () => {
  // a row is looked at a handful of times for each time the page draws, not once for every other row
  const n = 1500, day = (i) => new Date(Date.UTC(2015, 0, 1 + i));
  let looks = 0;
  const raw = Array.from({ length: n }, (_, i) => ({ day: day(i).toISOString().slice(0, 10), n: i }));
  const dom = page(tableOf(raw.map((_, i) => (i * 7919) % n).map((i) => [day(i).toLocaleDateString("en-US", { dateStyle: "medium", timeZone: "UTC" }), i]), ["day", "n"]));
  await tick();
  const rows = raw.map((r) => new Proxy(r, { get: (o, k) => { if (k === "day") looks++; return o[k]; } }));
  dom.win.send({ t: "data", results: { t: { status: "ok", rows, columns: ["day", "n"] } } });
  dom.win.__dashTest.flush();
  assert.equal(dom.document.querySelectorAll("td[data-oa-field]").length, n * 2, "every cell has its row");
  assert.ok(looks < n * 40, `${looks} looks for ${n} rows`);
  assert.equal(dom.win.__dashTest.markProblems().length, 0);
});

test("a browser whose patterns can't look back still runs the page, and says no figure is wrong", async () => {
  const dom = makeWindow({ html: `<b data-source="t" data-field="n" data-row="0">9</b><p data-draw="p"></p>`, init: { datasets: { t: {} }, mode: "select" } });
  dom.run(`RegExp = new Proxy(RegExp, { construct(R, [s, f]) { if (String(s).includes('(?<!')) throw new SyntaxError('invalid group specifier name'); return new R(s, f); } });`);
  const code = (await import("node:fs")).readFileSync(path.join(ROOT, "viewer", "dash-runtime.js"), "utf8");
  assert.equal(code.split("\n").some((l) => /(^|[=(,]\s*)\/[^/`]*\(\?<[!=]/.test(l)), false, "a pattern written out that looks back stops the whole file there");
  dom.load(path.join(ROOT, "viewer", "dash-runtime.js"));
  dom.run(`dash.draw('p', (el) => { el.textContent = 'drawn'; });`);
  await tick();
  dom.win.send({ t: "data", results: { t: ok([{ n: 1 }]) } });
  dom.win.__dashTest.flush();
  assert.equal(dom.document.querySelector("p").textContent, "drawn");
  assert.equal(dom.win.__dashTest.markProblems().length, 0);
});
