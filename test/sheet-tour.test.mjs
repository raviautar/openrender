// A guided tour of a sheet, given by an agent: a chat message carries it and nothing goes into the sheet. What it says is
// held against the sheet, its cells go along when rows move, and an agent that reads the sheet is told that it can.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { whyNot } from "../viewer/sheet-tour.js";
import { readTour } from "../lib/sheet-tour.mjs";
import { emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";

process.env.OPENRENDER_FSYNC ??= "0";
let S, T, id;
const call = async (method, p, body, { raw = false, type } = {}) => {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
  return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
};
const ops = (list) => call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: list });
const threads = async () => (await call("GET", `/api/artifacts/${id}/comments`)).threads;
const tour = (steps, text = "The tour") => T.call("add_comment", { id, text, on: { tour: steps } }).then(JSON.parse);
const refused = (steps, ...res) => assert.rejects(tour(steps), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const step = (more) => ({ title: "Costs", text: "What it costs.", cells: "Costs!A1:B4", ...more });

before(async () => {
  S = await startServer({ watch: false, browser: null });
  T = makeTools({ client: { call }, link: (p) => p, agent: () => "Tester" });
  id = (await call("POST", "/api/artifacts", { type: "sheet", title: "Trip" })).id;
  await ops([
    { op: "sheet.rename", sheet: "s1", name: "Costs" }, { op: "sheet.add", id: "s2", name: "My rates, 2027" },
    { op: "cells.set", sheet: "s1", at: "A1", values: [["Item", "Euro"], ["Train", 80], ["Hotel", "='My rates, 2027'!B2*3"], ["Total", "=SUM(B2:B3)"]] },
    { op: "cells.set", sheet: "s2", at: "A1", values: [["Room", "A night"], ["Twin", 90]] },
    { op: "chart.add", sheet: "s1", id: "c7", type: "bar", range: "A1:B3", at: "E2", title: "Euro" },
  ]);
});
after(async () => { await S.stop(); });

test("a tour is a chat message with its steps, each on the cells it names, and the sheet stays as it was", async () => {
  const was = await call("GET", `/api/artifacts/${id}/sheet`);
  const r = await tour([
    step({ title: "What the **trip** costs", from: "'My rates, 2027'!A1:B2", change: "B2" }),
    { title: "The rates", text: "One night, by room.", cells: "My rates, 2027", change: "'My rates, 2027'!B2" },
    { title: "The chart", text: "Both items.", cells: "c7" },
    { title: "The column", text: "All of it.", cells: "costs!B:B", from: ["c7", "'My rates, 2027'!B2"] },
  ]);
  assert.equal(r.steps, 4);
  assert.match(r.link, new RegExp(`/a/${id}#tour=${r.thread}$`));
  const t = (await threads()).find((x) => x.id === r.thread), [a, b, c, d] = t.messages[0].tour.steps;
  assert.deepEqual([t.kind, t.anchor, t.messages[0].author.kind], ["chat", null, "agent"]);
  assert.deepEqual(a, { title: "What the trip costs", text: "What it costs.", at: { sheet: "s1", cell: "A1", to: "B4" }, change: [{ sheet: "s1", cell: "B2" }], from: [{ sheet: "s2", cell: "A1", to: "B2" }] });
  assert.deepEqual([b.at, c.at, d.at], [{ sheet: "s2", cell: "A1", to: "B2" }, { sheet: "s1", cell: "E2", chart: "c7" }, { sheet: "s1", cell: "B1", to: "B4" }]);
  assert.equal(d.from.length, 2);
  assert.deepEqual((await call("GET", `/api/artifacts/${id}/sheet`)).sheets, was.sheets, "nothing went into the sheet");
  const said = JSON.parse((await T.call("list_comments", { id, status: "all" })).text ?? await T.call("list_comments", { id, status: "all" })).find((x) => x.thread === r.thread);
  assert.equal(said.messages[0].tour, "4 steps: What the trip costs; The rates; The chart; The column");
});

test("what isn't so in the sheet is refused, every wrong step at once, and nothing is written", async () => {
  const n = (await threads()).length;
  await refused([step(), step({ change: "B2:B4" }), step({ cells: "Costs!H1:J9" }), step({ cells: "Rates!A1" })],
    /^Step 2: change: B3, B4 in Costs!B2:B4 hold formulas/m, /^Step 3: cells: Costs!H1:J9 is empty/m, /^Step 4: no tab "Rates"; the tabs are "Costs", "My rates, 2027"/m);
  await refused([step({ from: "'My rates, 2027'!D1:D9" })], /from: 'My rates, 2027'!D1:D9 is empty/);
  await refused([step({ cells: "A1:B4" })], /doesn't say on which tab; write "Costs!A1:B4"/);
  await refused([step({ text: "" })], /text is missing; a step is \{title, text \(at most 500 characters\), cells/);
  await refused([step({ text: "x".repeat(501) })], /501 characters; at most 500/);
  await refused([step({ range: "A1" })], /a step has no range/);
  await refused([step({ change: "c7" })], /is a chart/);
  await refused([], /a list of steps/);
  await refused(Array.from({ length: 21 }, () => step()), /at most 20 steps; there are 21/);
  await assert.rejects(T.call("add_comment", { id, text: "x", on: { tour: [step()], cell: "B2" } }), /on is \{tour\} alone/);
  await ops([{ op: "protect.range", sheet: "s1", range: "B2" }]);
  await refused([step({ change: "B2" })], /Costs!B2 is protected/);
  await ops([{ op: "protect.range", sheet: "s1", range: "B2", on: false }]);
  assert.equal((await threads()).length, n);
  const doc = (await call("POST", "/api/artifacts", { type: "doc", title: "Doc" })).id;
  await assert.rejects(call("POST", `/api/artifacts/${doc}/comments`, { kind: "chat", text: "x", tour: [step()], as: "agent" }), /only a sheet has one/);
});

test("a block takes in the cells to type in that stick out of it, and the tabs its formulas read are named when the agent leaves one out", async () => {
  const at = async (s) => { const r = await tour([s]); return (await threads()).find((x) => x.id === r.thread).messages[0].tour.steps[0]; };
  assert.deepEqual((await at(step({ cells: "Costs!A1:B2", change: "Costs!A2:A4" }))).at, { sheet: "s1", cell: "A1", to: "B4" });
  assert.deepEqual((await at(step())).from, [{ sheet: "s2", cell: "B2" }], "B3 reads the rate");
  assert.deepEqual((await at(step({ from: "'My rates, 2027'!A1:B2" }))).from, [{ sheet: "s2", cell: "A1", to: "B2" }], "named already");
  assert.equal((await at(step({ cells: "Costs!A1:B2" }))).from, undefined);
  // many places on one tab: the block around them
  await ops([{ op: "cells.set", sheet: "s1", at: "J1", values: [["='My rates, 2027'!A1"], ["='My rates, 2027'!B1"], ["=SUM('My rates, 2027'!B:B)"]] }]);
  assert.deepEqual((await at(step({ cells: "Costs!J1:J3" }))).from, [{ sheet: "s2", cell: "A1", to: "B2" }]);
  assert.equal((await at(step({ title: "1. Costs" }))).title, "Costs", "the card counts by itself");
  assert.equal((await at(step({ title: "2027. A year" }))).title, "2027. A year");
});

test("cells to fill in may be empty, and a place where only a chart stands is something to show", async () => {
  const r = await tour([step({ cells: "Costs!A5:B9", change: "Costs!A5:B9" }), step({ cells: "Costs!E1:K12" })]);
  assert.equal(r.steps, 2);
});

test("its cells go along when rows are put in, and are said to be gone when their rows go; an undo brings them back", async () => {
  const r = await tour([step({ change: "B2", from: "'My rates, 2027'!B2" })]), at = async () => (await threads()).find((x) => x.id === r.thread).messages[0].tour.steps[0];
  await ops([{ op: "rows.insert", sheet: "s1", at: 2, count: 2 }]);
  assert.deepEqual([(await at()).at, (await at()).change[0]], [{ sheet: "s1", cell: "A1", to: "B6" }, { sheet: "s1", cell: "B4" }]);
  await ops([{ op: "rows.delete", sheet: "s1", at: 4, count: 1, id: "d1" }]);
  assert.ok((await at()).change[0].gone, JSON.stringify(await at()));
  assert.deepEqual([(await at()).at.to, (await at()).from[0]], ["B5", { sheet: "s2", cell: "B2" }]);
  await ops([{ op: "undo.shift", sheet: "s1", axis: "rows", at: 3, count: 1, id: "d1" }]);
  assert.deepEqual((await at()).change[0], { sheet: "s1", cell: "B4" });
});

test("a step about a chart is still shown when the row under the chart's corner goes, and says so when the chart itself went", () => {
  const model = { book: { sheets: [{ id: "s1", name: "Costs" }] }, sheets: { s1: { charts: [{ id: "c1" }] } } }, gone = { rows: { by: "d1", off: 0 } };
  assert.equal(whyNot({ sheet: "s1", cell: "E3", gone, chart: "c1" }, model), null);
  assert.match(whyNot({ sheet: "s1", cell: "E3", gone, chart: "c2" }, model), /chart of this step was deleted/);
  assert.match(whyNot({ sheet: "s1", cell: "E3", gone }, model), /cells of this step were deleted/);
});

test("an agent that reads a sheet of more than one tab is told how to walk the user through it; one that asks for a few cells isn't", async () => {
  assert.match(await T.call("get_sheet", { id }), /To walk the user through this sheet.*add_comment with on: \{tour: \[\{title, text, cells/);
  assert.doesNotMatch(await T.call("get_sheet", { id, range: "A1:B2" }), /walk the user/);
  const small = (await call("POST", "/api/artifacts", { type: "sheet", title: "Small" })).id;
  assert.doesNotMatch(await T.call("get_sheet", { id: small }), /walk the user/);
});

test("on the hosted site: a server that never read the sheet holds a tour against it, and another's rows take its cells along", async (t) => {
  const w = hosted(t), A = w.host(), ann = w.person("ann"), sid = await ann.make("sheet"), at = `/api/artifacts/${sid}`;
  const put = async (list) => { const r = await ann.call("POST", `${at}/sheet/ops`, { ops: list }, A); assert.equal(r.status, 200, JSON.stringify(r.body)); };
  await put([{ op: "cells.set", at: "A1", values: [["Item", "Euro"], ["Train", 80], ["Total", "=SUM(B2:B2)"]] }]);
  const give = (change) => ann.call("POST", `${at}/comments`, { kind: "chat", text: "The tour", as: "agent", name: "Claude", tour: [{ title: "Costs", text: "What it costs.", cells: "A1:B3", change }] }, w.newHost());
  const no = await give("B2:B3");
  assert.equal(no.status, 400);
  assert.match(JSON.stringify(no.body), /B3 in \S*!B2:B3 holds a formula/);
  const yes = await give("B2");
  assert.equal(yes.status, 201, JSON.stringify(yes.body));
  await put([{ op: "rows.insert", at: 1, count: 1 }]);
  const now = (await ann.call("GET", `${at}/comments`, null, w.newHost())).body.threads[0].messages[0].tour.steps[0];
  assert.deepEqual([now.at.cell, now.at.to, now.change[0].cell], ["A2", "B4", "B3"]);
});

// ---------- a tour can't hold the server up

const small = (cells) => { const model = { book: emptyBook(), sheets: { s1: { ...emptySheet(), cells } } }; return { model, engine: createEngine(model), placeOf: () => { throw Object.assign(new Error("no place"), { status: 400 }); } }; };
const timed = (fn) => { const t = Date.now(); let said = ""; try { fn(); } catch (e) { said = e.message; } return { ms: Date.now() - t, said }; };

test("a tour of the empty middle of a sheet with a far corner is refused at once, not after every cell of it", () => {
  const on = small({ A1: { v: "Total" }, XFD1048576: { v: "x" } }), one = { title: "Look", text: "Here.", cells: "B2:XFD1048575", from: Array(8).fill("C3:XFC1048000").join() };
  const { ms, said } = timed(() => readTour(Array(20).fill(one), on));
  assert.ok(ms < 1500, `${ms} ms`);
  assert.match(said, /Step 1: cells: Sheet1!B2:XFD1048575 is empty[\s\S]*Step 20: /);
  // the whole tab shows something, and so does what a formula spills there
  assert.equal(readTour([{ title: "All", text: "Here.", cells: "Sheet1" }], on).steps.length, 1);
  const spilt = small({ A1: { f: "=SEQUENCE(4,3)" }, Z90000: { v: 1 } });
  assert.equal(readTour([{ title: "Spilt", text: "Here.", cells: "C2:Y80000" }], spilt).steps.length, 1);
  assert.match(timed(() => readTour([{ title: "Under it", text: "Here.", cells: "C5:Y80000" }], spilt)).said, /is empty/);
});

test("a tour through a long sheet stays short work: its cells are gone through once, and a place is a few words", () => {
  const cells = {};
  for (let r = 1; r <= 60000; r++) { cells[`A${r}`] = { s: { fill: "#ffffff" } }; cells[`B${r}`] = { f: `=Sheet1!A${r}` }; }
  cells.D70000 = { v: "end" };
  const on = small(cells), step1 = { title: "Look", text: "Here.", cells: "A1:B60000", change: Array(8).fill("A1:A60000").join() };
  const a = timed(() => readTour(Array(20).fill(step1), on));
  assert.ok(a.ms < 15000, `${a.ms} ms for 20 steps with 8 places each`);
  const b = timed(() => readTour([{ title: "Look", text: "Here.", cells: "A1", change: "A1,".repeat(300000) }], on));
  assert.ok(b.ms < 300, `${b.ms} ms`);
  assert.match(b.said, /too long to be places in a sheet/);
});
