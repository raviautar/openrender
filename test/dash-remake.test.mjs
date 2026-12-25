// A dashboard made from a sheet before its total rows were left out (test/fixtures/old-sheet-dashboard.json, as that
// OpenRender wrote it): it says its totals may be too high, changes nothing by itself, and one press makes the numbers
// again in its place, with Undo.
import { test, before, after, afterEach } from "node:test";
import { keptBefore, KEPT_MARK } from "../lib/turn-sheet.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { useServer, openPage, closePages, until, api } from "./dash-page-dom.mjs";
import { oldSheet } from "../lib/dash.mjs";

const OLD = fs.readFileSync(path.join(ROOT, "test", "fixtures", "old-sheet-dashboard.json"), "utf8");
let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => S.stop());
const VALUES = [["Region", "Shop", "Sales"], ["North", "A", 100], ["North", "B", 200], ["North total", null, 300], ["South", "A", 300], ["South", "B", 400], ["South total", null, 700], ["Grand total", null, 1000]];
async function old(more = []) {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Sales" });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: VALUES }] });
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Sales (dashboard)" }), d = JSON.parse(OLD.replaceAll("SHEET", sh.id)), b = `/api/artifacts/${a.id}/dash`;
  await api("POST", `${b}/write`, { writes: [{ op: "set", path: "dash/params", data: d.params }, ...Object.entries(d.datasets).map(([k, x]) => ({ op: "set", path: `datasets/${k}`, data: x })),
    { op: "set", path: "files/parts.js", data: { text: d.parts } }, { op: "set", path: "files/index.html", data: { text: d.page } }, ...more] });
  return { a, b, sheet: sh.id, get: () => api("GET", b) };
}

test("which dashboards are old ones", async () => {
  const d = await old(), now = await d.get();
  assert.deepEqual(now.old, { sheet: d.sheet, title: "Sales" });
  assert.equal(oldSheet({ files: {}, datasets: now.datasets }), null, "an agent's page that reads a sheet");
  assert.equal(oldSheet({ files: { ...now.files, "index.html": "<p>Written anew</p>" }, datasets: now.datasets }), null, "its page was written anew, without the parts");
  const made = await api("POST", `/api/artifacts/${d.sheet}/turn-into`, { to: "data" });
  assert.equal((await api("GET", `/api/artifacts/${made.id}/dash`)).old, undefined, "one made now");
  await assert.rejects(api("POST", `/api/artifacts/${made.id}/dash/remake`, {}), { status: 409 });
});

test("it says so, stays as it is, and one press makes the numbers again; Undo brings the page back", async () => {
  const d = await old([{ op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } }]), was = await d.get();
  const p = await openPage(d);
  const bar = () => p.q(".dx-oldbar");
  assert.equal(bar().hidden, false);
  assert.match(bar().textContent, /The totals here may be too high\. An older OpenRender made this page from “Sales” and could count its total rows twice\./);
  await until(() => p.text("[data-draw=figure0]") === "2,000", "the old total");
  assert.deepEqual((await d.get()).files, was.files, "nothing is changed by itself");
  bar().querySelector(".dx-again").click();
  await until(() => p.text("[data-draw=figure0]") === "1,000", "the right total");
  assert.equal(bar().hidden, true);
  const now = await d.get();
  assert.equal(now.old, undefined);
  assert.deepEqual(now.datasets.notes.source, { kind: "store", path: "notes" }, "what isn't the sheet's stays");
  p.all(".toast").find((t) => /Numbers made again from “Sales”/.test(t.textContent)).querySelector("button").click();
  await until(async () => (await d.get()).old, "the old page again");
  await until(() => bar().hidden === false, "and it says so again");
  assert.deepEqual((await d.get()).files, was.files);
  const list = await api("GET", `${d.b}/versions`);
  assert.ok(list.some((v) => v.remade === d.sheet), "the history names it");
  p.close();
});

test("Not now puts it away until the page opens again; a sheet that is gone and a changed page are said", async () => {
  const d = await old();
  let p = await openPage(d);
  p.q(".dx-later").click();
  assert.equal(p.q(".dx-oldbar").hidden, true);
  p.close();
  p = await openPage(d);
  assert.equal(p.q(".dx-oldbar").hidden, false);
  p.close();
  await api("DELETE", `/api/artifacts/${d.sheet}`);
  assert.equal((await d.get()).old.gone, true);
  await assert.rejects(api("POST", `${d.b}/remake`, {}), { status: 404 });
  p = await openPage(d);
  assert.match(p.q(".dx-oldbar").textContent, /The sheet is gone, so they can’t be made again/);
  assert.equal(p.q(".dx-again"), null);
  p.close();
});

// ---------- made before 22 Dec 2026: totals typed above their rows counted, and groups after an empty row left out

const KEPT_BEFORE = fs.readFileSync(path.join(ROOT, "test", "fixtures", "kept-before-22-dec.js"), "utf8").replace(/^\/\/.*\n/, "");
// a dashboard made now from these values, then given the counting it had before 22 Dec, and the until it had then
// first: the table's first block, when that was all a page made then read
async function before22(values, { title = "Regions", edit = null, first = null } = {}) {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values }] });
  const made = await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" }), b = `/api/artifacts/${made.id}/dash`, now = await api("GET", b);
  const parts = now.files["parts.js"], at = parts.indexOf("\nfunction kept(rows, ") + 1, end = parts.indexOf("\n}\n", at) + 2;
  const writes = [{ op: "set", path: "files/parts.js", data: { text: parts.slice(0, at) + KEPT_BEFORE.trim() + parts.slice(end) } }];
  for (const [k, x] of Object.entries(now.datasets)) if (x.source?.until === "gaps" || (first && x.source?.kind === "sheet")) writes.push({ op: "set", path: `datasets/${k}`, data: { ...x, source: { ...x.source, ...(first ? { range: first } : {}), until: "gap" } } });
  if (edit) writes.push({ op: "set", path: "files/index.html", data: { text: edit(now.files["index.html"]) } });
  await api("POST", `${b}/write`, { writes });
  return { a: made, b, sheet: sh.id, get: () => api("GET", b) };
}
const ON_TOP = [["Region", "Rep", "Sales"], ["Grand total", null, 1000], ["North total", null, 300], ["North", "Anna", 120], ["North", "Bram", 180], ["South total", null, 400], ["South", "Cees", 150], ["South", "Dirk", 250], ["East total", null, 300], ["East", "Eva", 100], ["East", "Femke", 200]];
const GAPS = [["Region", "Rep", "Sales"], ["North", "Anna", 120], ["North", "Bram", 180], ["North subtotal", null, "=SUM(C2:C3)"], [], ["South", "Cees", 150], ["South", "Dirk", 250], ["South subtotal", null, "=SUM(C6:C7)"], [], ["East", "Eva", 100], ["East", "Femke", 200], ["East subtotal", null, "=SUM(C10:C11)"], [], ["Grand total", null, "=C4+C8+C12"]];

test("a dashboard from before 22 Dec says its totals are off only when they are, and Count again keeps the page's own changes", async () => {
  // a sheet whose numbers come out the same either way: nothing is said
  assert.equal((await (await before22([["Region", "Sales"], ["North", 100], ["South", 300], ["Total", "=SUM(B2:B3)"]])).get()).old, undefined);
  for (const [values, first] of [[ON_TOP], [GAPS, "A1:C4"]]) {
    const d = await before22(values, { first, edit: (html) => html.replace(/<h1([^>]*)>[^<]*<\/h1>/, "<h1$1>Our regions, checked by Ann</h1>") }), was = await d.get();
    assert.deepEqual(was.old, { sheet: d.sheet, title: "Regions", recount: true });
    const p = await openPage(d), bar = () => p.q(".dx-oldbar");
    assert.equal(bar().hidden, false);
    assert.match(bar().textContent, /The totals here are off: this page counts “Regions” the way OpenRender did when it was made\. Counting again keeps the page as it is\./);
    await until(() => p.text("#lede").includes("in all"), "the page drawn");
    assert.doesNotMatch(p.text("#lede"), /1,000 in all/, "the old count");
    assert.deepEqual((await d.get()).files, was.files, "nothing is changed by itself");
    bar().querySelector(".dx-again").click();
    await until(() => /Sales come to 1,000 in all/.test(p.text("#lede")), "the right total");
    const now = await d.get();
    assert.equal(now.old, undefined);
    assert.equal(now.files["index.html"], was.files["index.html"], "the page and its edit stay");
    assert.match(now.files["index.html"], /Our regions, checked by Ann/);
    assert.equal(bar().hidden, true);
    p.close();
  }
});

test("a dashboard made on 22 Dec counts typed Q1 and Q2 rows as months: it says so, Count again leaves them out, and then it says nothing", async () => {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Half year" });
  const rows = [["Month", "North", "South"], ["Jan", 100, 50], ["Feb", 120, 60], ["Mar", 90, 40], ["Q1", 310, 150], ["Apr", 80, 70], ["May", 110, 65], ["Jun", 130, 75], ["Q2", 320, 210], ["Total", 630, 360]];
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: rows }, { op: "table.add", range: "A1:C10", name: "Sales" }] });
  const made = await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" }), b = `/api/artifacts/${made.id}/dash`, now = await api("GET", b);
  assert.equal(now.old, undefined, "made today: counted right");
  // as a page made on 22 Dec has it: totals over their rows, no parts of the year
  const parts = now.files["parts.js"];
  assert.ok(parts.includes(KEPT_MARK));
  // its kept() as it was that day, put in the page's place
  const at = parts.indexOf("\nfunction kept(rows, "), end = parts.indexOf("\n}\n", at);
  const before = String(keptBefore).replace("function keptBefore(", "function kept(").replace("part = parts && said.some((t) => PART.test(t.trim()))", "part = false");
  await api("POST", `${b}/write`, { writes: [{ op: "set", path: "files/parts.js", data: { text: parts.slice(0, at + 1) + before + parts.slice(end + 2) } }] });
  assert.deepEqual((await api("GET", b)).old, { sheet: sh.id, title: "Half year", recount: true });
  await api("POST", `${b}/remake`, {});
  const again = await api("GET", b);
  assert.equal(again.old, undefined, "counted again: nothing more to say");
  assert.ok(again.files["parts.js"].includes(KEPT_MARK));
});

test("the other reading of a total, clicked on the page, is kept with the dashboard: a reload shows it, and the agent reads it", async () => {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Months" });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Sales", "Orders"], ["Jan", 120, 12], ["Feb", 210, 25], ["Mar", 270, 31], ["Total", 650, 68]] }] });
  const made = await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" }), b = `/api/artifacts/${made.id}/dash`;
  let p = await openPage({ a: made });
  // by hand: 120 + 210 + 270 = 600
  await until(() => /Sales come to 600 in all/.test(p.text("#lede") || ""), "the likely reading");
  p.el("#counted button.other").click();
  // 600 + 650 = 1,250, with Total a row
  await until(() => /Sales come to 1,250 in all/.test(p.text("#lede") || ""), "the other reading");
  await until(async () => JSON.stringify((await api("GET", b)).params?.other) === '["Total"]', "kept with the dashboard");
  p.close();
  p = await openPage({ a: made });
  await until(() => /Sales come to 1,250 in all/.test(p.text("#lede") || ""), "the other reading after a reload");
  assert.match(p.text("#counted"), /“Total” 650 is counted as a row\. Leave it out as a total/);
  // and back: the click again leaves it out, kept too
  p.el("#counted button.other").click();
  await until(() => /Sales come to 600 in all/.test(p.text("#lede") || ""), "the likely reading again");
  await until(async () => JSON.stringify((await api("GET", b)).params?.other) === "[]", "kept with the dashboard again");
  p.close();
});

// ---------- a sheet with a column for each month, and the next month's since

test("the next month's column says that the page hasn't it yet; Make it again puts it on the same page with its look, and Undo takes it off", async () => {
  const R = [["Rent", 900, 940, 940], ["Gas", 60, 72, 70], ["Bus", 45, 30, 41]];
  for (const [names, next, total, shown] of [[["Jan", "Feb", "Mar"], "Apr", true, "Apr"], [["Jan", "Feb", "Mar"], "Apr", false, "Apr"], [["2026-01-01", "2026-02-01", "2026-03-01"], "2026-04-01", true, "Apr 26"], [[2023, 2024, 2025], 2026, false, "2026"]]) {
    const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Budget" }), ops = (list) => api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: list });
    await ops([{ op: "cells.set", at: "A1", values: [["Post", ...names, ...(total ? ["Total"] : [])], ...R.map((r, i) => [...r, ...(total ? [`=SUM(B${i + 2}:D${i + 2})`] : [])])] }, ...(shown === "Apr 26" ? [{ op: "cells.format", range: "B1:D1", fmt: "mmm yy" }] : [])]);
    const made = await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" }), d = { a: made, b: `/api/artifacts/${made.id}/dash` }, get = () => api("GET", d.b);
    assert.equal((await get()).old, undefined, "it has every month there is");
    await api("POST", `${d.b}/write`, { writes: [{ op: "set", path: "dash/look", data: { tweaks: { accent: "#0a7d55" } } }] });
    if (total) await ops([{ op: "cols.insert", at: "E", widen: true }]);
    await ops([{ op: "cells.set", at: "E1", values: [[next]] }]); assert.equal((await get()).old, undefined, "a name with nothing under it yet");
    await ops([{ op: "cells.set", at: "E2", values: [[950], [51], [38]] }]);
    const was = await get(); assert.deepEqual(was.old, { sheet: sh.id, title: "Budget", months: [shown] }, shown);
    const p = await openPage(d), bar = () => p.q(".dx-oldbar"); assert.equal(bar().hidden, false);
    assert.match(bar().textContent, new RegExp(`“${shown}” isn’t on this page yet\\. It came into “Budget” after the page was made\\. Made again, the page keeps its colours; its charts may change\\.`)); assert.doesNotMatch(bar().textContent, /too high|go too/);
    assert.deepEqual((await get()).files, was.files, "nothing by itself");
    bar().querySelector(".dx-again").click();
    await until(() => bar().hidden, "the line goes");
    const now = await get(); assert.ok(Object.values(now.datasets).some((x) => x.source?.columns?.includes(shown))); assert.deepEqual(now.look, was.look, "its look stays");
    // Undo: the page as it was made, and nobody is told of changes nobody made; then made again once more
    p.all(".toast").find((t) => /Numbers made again/.test(t.textContent)).querySelector("button").click(); await until(async () => (await get()).old, "offered again");
    assert.deepEqual((await get()).old, was.old); assert.deepEqual((await get()).files, was.files); await until(() => bar().hidden === false, "the line is back"); assert.doesNotMatch(bar().textContent, /go too/);
    bar().querySelector(".dx-again").click(); await until(async () => !(await get()).old, "made again");
    p.close();
    // May after it is offered too, as a page nobody changed; one somebody changed says what goes
    if (next !== "Apr" || total) continue;
    await ops([{ op: "cells.set", at: "F1", values: [["May"], [960], [40], [39]] }]); assert.deepEqual((await get()).old, { sheet: sh.id, title: "Budget", months: ["May"] });
    await api("POST", `${d.b}/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: now.files["index.html"].replace(/<h1([^>]*)>[^<]*<\/h1>/, "<h1$1>Checked by Ann</h1>") } }] });
    assert.equal((await get()).old.edited, true); const q = await openPage(d); assert.match(q.q(".dx-oldbar").textContent, /Changes made to this page since go too; Version history keeps them\./); q.close();
  }
});

test("a column that is no next month is not spoken of: a remark, a total, another list beside it", async () => {
  for (const [head, rows] of [["Remark", [["paid"], ["late"], ["ok"]]], ["Budget", [[1], [2], [3]]], ["Jun", [[1], [2], [3]]]]) {
    const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Budget" }), ops = (list) => api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: list });
    await ops([{ op: "cells.set", at: "A1", values: [["Post", "Jan", "Feb", "Mar"], ["Rent", 900, 940, 940], ["Gas", 60, 72, 70], ["Bus", 45, 30, 41]] }]);
    const made = await api("POST", `/api/artifacts/${sh.id}/turn-into`, { to: "data" });
    await ops([{ op: "cells.set", at: "E1", values: [[head], ...rows] }]); assert.equal((await api("GET", `/api/artifacts/${made.id}/dash`)).old, undefined, head);
  }
});
