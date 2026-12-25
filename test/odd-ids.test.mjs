// Ids, names and keys that are also words every object has (constructor, toString, __proto__): one that isn't there is
// refused like any other missing one, one that is there works, and nothing writes to Object.prototype.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { applyOps, invertOps } from "../viewer/canvas-ops.js";
import { applyEdits, undoOp } from "../viewer/canvas-undo.js";
import { applyBoardOps, invertBoardOps, pasteOps, duplicatePageOps as copyBoardPage } from "../viewer/board-ops.js";
import { readTweaksFile, cssOf } from "../viewer/tweaks.js";
import { backgroundOf } from "../lib/store.mjs";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { deepMerge } from "../lib/dash.mjs";
import { valuesFor, parseCsv, parseAs, toCsv } from "../lib/dash-sources.mjs";
import { parseTokens, compileCss, assetsOf } from "../viewer/ds-compile.js";
import { decode } from "../viewer/board-source.js";
import { safeHref } from "../viewer/links.js";
import { cssColor } from "../viewer/doc-md.js";
import { resolveLook } from "../viewer/dash-looks.js";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const WORDS = ["constructor", "toString", "hasOwnProperty", "valueOf", "isPrototypeOf"];      // ids the pages may give
const ALL = [...WORDS, "__proto__"];
const j = (v) => JSON.parse(JSON.stringify(v));
// A body with a key called __proto__, as it comes off the wire (an object written out in code would set the prototype).
const wire = (text) => JSON.parse(text);

let S;
before(async () => { S = await startServer({ watch: false }); });
after(() => S.stop());
const clean = Object.getOwnPropertyNames(Object.prototype).sort().join();
afterEach(() => assert.equal(Object.getOwnPropertyNames(Object.prototype).sort().join(), clean, "Object.prototype is as it was"));

async function api(method, url, body) {
  const r = await fetch(S.url + "/api/" + url, { method, ...(body !== undefined ? { headers: { "content-type": "application/json" }, body: typeof body === "string" ? body : JSON.stringify(body) } : {}) });
  const text = await r.text();
  let data = text;
  try { data = JSON.parse(text); } catch {}
  return { status: r.status, data };
}
const make = async (type) => (await api("POST", "artifacts", { type })).data.id;
const ok = (r, what = "") => { assert.ok(r.status < 300, `${what} ${r.status} ${JSON.stringify(r.data)}`); return r.data; };
const refused = (r, re, status = 400) => { assert.equal(r.status, status, JSON.stringify(r.data)); assert.match(r.data.error, re); };
const note = (text = "Hi") => ({ x: 0, y: 0, w: 200, text });
const sticky = (over = {}) => ({ kind: "sticky", x: 0, y: 0, w: 100, h: 100, text: "Hi", ...over });

// The last version in an index, made long enough ago that the next write starts one of its own.
function olderVersion(index) {
  const x = JSON.parse(fs.readFileSync(index, "utf8"));
  x.at(-1).at = x.at(-1).startedAt = new Date(Date.now() - 3600e3).toISOString();
  fs.writeFileSync(index, JSON.stringify(x));
}

// ---------- designs

test("a design: a note that isn't there is refused, whatever its id", async () => {
  const id = await make("design"), ops = (...list) => api("POST", `artifacts/${id}/canvas/ops`, { ops: list });
  for (const w of ALL) {
    refused(await ops({ op: "note.update", id: w, set: { text: "x" } }), /no note/);
    refused(await ops({ op: "note.remove", id: w }), /no note/);
    refused(await ops({ op: "board.update", file: w, set: { x: 1 } }), /bad board file/);
    refused(await ops({ op: "page.update", id: w, set: { name: "x" } }), /no page/);
    refused(await api("PATCH", `artifacts/${id}`, { thumbnail: w }), /thumbnail/);
    refused(await api("POST", `artifacts/${id}/export`, { board: w, format: "html" }), /no board/, 404);
  }
  refused(await ops({ op: "note.add", id: "__proto__", note: note() }), /bad note id/);
  ok(await ops({ op: "note.add", id: "n1", note: note() }, { op: "order.set", noteOrder: ["constructor", "n1"] }));
  assert.deepEqual((await api("GET", `artifacts/${id}/canvas`)).data.canvas.noteOrder, ["n1"], "a name that isn't there is skipped");
});

test("a design: a note and a page called constructor work, and their undo", async () => {
  const id = await make("design"), ops = (...list) => api("POST", `artifacts/${id}/canvas/ops`, { ops: list });
  const read = async () => (await api("GET", `artifacts/${id}/canvas`)).data.canvas;
  for (const w of WORDS) {
    const was = await read();
    ok(await ops({ op: "page.add", page: { id: w, name: "Odd" } }), w);
    const add = [{ op: "note.add", id: w, note: note() }];
    ok(await ops(...add), w);
    refused(await ops(...add), /already there/);
    ok(await ops({ op: "note.update", id: w, set: { text: "Changed", page: w } }), w);
    const now = await read();
    assert.equal(now.notes[w].text, "Changed");
    assert.ok(now.noteOrder.includes(w));
    // the step that removes it, taken back as a page does it
    const step = [{ op: "note.remove", id: w }];
    const back = undoOp(invertOps(now, step), step);
    ok(await ops(...step), w);
    assert.ok(!Object.hasOwn((await read()).notes, w));
    const un = await ops(back);
    ok(un, w);
    assert.equal(un.data.kept, undefined, "nothing kept it from coming back");
    assert.deepEqual((await read()).notes[w], now.notes[w]);
    ok(await ops({ op: "page.remove", id: w, force: true }), w);
    assert.deepEqual(Object.keys((await read()).notes), Object.keys(was.notes));
  }
});

test("a design: the fields of a note have names of their own", async () => {
  const id = await make("design"), ops = (...list) => api("POST", `artifacts/${id}/canvas/ops`, { ops: list });
  ok(await ops({ op: "note.add", id: "n1", note: note() }));
  for (const w of ALL) {
    refused(await ops(wire(`{"op":"note.update","id":"n1","set":{"${w}":"x"}}`)), new RegExp(`key named ${w}`));
    assert.throws(() => invertOps(applyOps({}, [{ op: "note.add", id: "n1", note: note() }]).canvas, [wire(`{"op":"note.update","id":"n1","set":{"${w}":"x"}}`)]), /key named/);
  }
});

test("a design: versions count a note called constructor as added", async () => {
  const id = await make("design"), ops = (...list) => api("POST", `artifacts/${id}/canvas/ops`, { ops: list });
  ok(await ops({ op: "note.add", id: "n1", note: note() }));
  olderVersion(path.join(S.dataDir, "artifacts", id, ".versions", "index.json"));
  ok(await ops({ op: "note.add", id: "constructor", note: note() }));
  assert.match(ok(await api("GET", `artifacts/${id}/versions`))[0].changes, /^1 note added/);
});

test("a design: a tweak called constructor has the value it is given", async () => {
  const id = await make("design"), tweaks = (method, body) => api(method, `artifacts/${id}/tweaks`, body);
  const list = (value) => [{ id: "constructor", type: "text", value }, { id: "valueOf", type: "toggle", value: true }, { id: "n", type: "number", value: 1 }];
  assert.deepEqual(ok(await tweaks("PUT", { tweaks: list("a") })).values, {});
  for (const w of ["toString", "hasOwnProperty", "__proto__"]) refused(await tweaks("PATCH", `{"values":{"${w}":"x"}}`), /no tweak/);
  const t = readTweaksFile({ tweaks: list("a") });
  assert.deepEqual([t.values, cssOf(t.tweaks, t.values).vars], [{}, { constructor: "a", valueOf: "1", n: "1" }]);
  ok(await tweaks("PATCH", { values: { constructor: "b" } }));
  assert.deepEqual(ok(await tweaks("PUT", { tweaks: list("a") })).values, { constructor: "b" }, "what the person turned stays");
  assert.equal(backgroundOf("<body><helmet><style>body{background:var(--constructor, #123456)}</style></helmet></body>", {}), "#123456");
});

// ---------- whiteboards

test("a whiteboard: what isn't there is refused", async () => {
  const id = await make("whiteboard"), ops = (...list) => api("POST", `artifacts/${id}/board/ops`, { ops: list });
  ok(await ops({ op: "item.add", id: "a", item: sticky() }));
  for (const w of ALL) {
    refused(await ops({ op: "item.update", id: w, set: { text: "x" } }), /no item/);
    refused(await ops({ op: "item.remove", id: w }), /no item/);
    refused(await ops({ op: "table.cells", id: w, cells: {} }), /no item/);
    refused(await ops({ op: "group", ids: ["a", w] }), /no item/);
    refused(await ops({ op: "ungroup", ids: [w] }), /no item/);
    refused(await ops({ op: "item.add", item: { kind: "connector", from: { item: "a" }, to: { item: w } } }), /no item/);
    refused(await ops({ op: "item.update", id: "a", set: { parent: w } }), /not a section/);
    refused(await ops(wire(`{"op":"item.update","id":"a","set":{"${w}":"x"}}`)), /key named/);
    refused(await ops(wire(`{"op":"undo.board","back":{"${w}":{"kind":"sticky","x":0,"y":0}}}`)), /place|bad id/);
  }
  ok(await ops({ op: "order.set", order: ["constructor", "a"] }));
  assert.deepEqual((await api("GET", `artifacts/${id}/board`)).data.board.order, ["a"]);
});

test("a whiteboard: an item and a page called constructor work, and their undo and redo", async () => {
  const id = await make("whiteboard"), ops = (...list) => api("POST", `artifacts/${id}/board/ops`, { ops: list });
  const read = async () => (await api("GET", `artifacts/${id}/board`)).data.board;
  for (const w of WORDS) {
    const was = await read();
    const add = [{ op: "page.add", page: { id: w, name: "Odd" } }, { op: "item.add", id: w, item: sticky({ page: w }) }, { op: "item.add", id: "z" + w, item: { kind: "connector", page: w, from: { item: w }, to: { x: 9, y: 9 } } }];
    const undo = invertBoardOps(was, add);
    ok(await ops(...add), w);
    ok(await ops({ op: "item.update", id: w, set: { text: "Changed" } }, { op: "item.update", id: w, set: { text: "Hi" } }), w);
    const now = await read();
    assert.equal(now.items[w].text, "Hi");
    const redo = invertBoardOps(now, undo);
    ok(await ops(...undo), w);
    assert.deepEqual(await read(), was, `${w} is undone`);
    ok(await ops(...redo), w);
    assert.deepEqual(await read(), now, `${w} is redone`);
    ok(await ops({ op: "item.remove", id: w }, { op: "page.remove", id: w, force: true }), w);
    assert.deepEqual(await read(), was);
  }
});

test("a whiteboard: copies of an item called constructor, and a file from before with one", () => {
  const b = applyBoardOps({}, [{ op: "item.add", id: "constructor", item: sticky() }]).board;
  const p = pasteOps(b, [{ id: "constructor", item: b.items.constructor }], { page: "p1", dx: 10, dy: 10 });
  assert.equal(applyBoardOps(b, p.ops).board.order.length, 2);
  assert.equal(Object.keys(applyBoardOps(b, copyBoardPage(b, "p1").ops).board.items).length, 2);
  const v1 = applyBoardOps({ v: 1, items: [{ id: "constructor", ...sticky() }] }, [{ op: "item.update", id: "constructor", set: { text: "Kept its id" } }]).board;
  assert.equal(v1.items.constructor.text, "Kept its id");
});

// ---------- comments, search, types

test("comments on a thing that isn't there say it is gone", async () => {
  const id = await make("design");
  const t = ok(await api("POST", `artifacts/${id}/comments`, { text: "Here", anchor: { x: 1, y: 1, note: "constructor" } }));
  const list = ok(await api("GET", `comments?id=${id}&status=all`));
  assert.equal(JSON.stringify(list).includes("[native code]"), false);
  assert.ok(t);
});

test("a type nobody has is refused by its name, and the word is searched for like any other", async () => {
  for (const w of ALL) refused(await api("POST", "artifacts", { type: w }), new RegExp(`unknown type "${w}"`));
  const id = await make("design");
  ok(await api("PATCH", `artifacts/${id}`, { title: "The constructor pattern" }));
  assert.ok(ok(await api("GET", "search?q=constructor")).results.some((r) => r.id === id));
  for (const q of ["toString", "constructor weeks ago", "valueOf last week"]) ok(await api("GET", `search?q=${encodeURIComponent(q)}`));
  assert.equal((await api("GET", "search?q=pattern&type=constructor")).status, (await api("GET", "search?q=pattern&type=nothing")).status);
});

// ---------- decks

test("a deck: a size is one of two, and slides and sections may be called constructor", async () => {
  const id = await make("slides"), ops = (...list) => api("POST", `artifacts/${id}/deck/ops`, { ops: list });
  for (const w of ALL) {
    refused(await ops({ op: "deck.update", size: w }), /size is/);
    refused(await ops({ op: "slide.update", slide: w, notes: "x" }), /no slide/);
  }
  for (const w of WORDS) {
    const r = ok(await ops({ op: "slide.add", id: w, undo: true }, { op: "section.add", id: w, name: "Part", slides: [w], undo: true }), w);
    assert.equal(ok(await api("GET", `artifacts/${id}/deck`)).deck.slides.find((s) => s.id === w).section, w);
    ok(await ops(...r.results[1].undo), w);
    const d = ok(await api("GET", `artifacts/${id}/deck`)).deck;
    assert.deepEqual([d.sections.length, d.slides.find((s) => s.id === w).section], [0, undefined], `${w} is undone`);
    ok(await ops(...r.results[0].undo), w);
  }
  fs.writeFileSync(path.join(S.dataDir, "artifacts", id, "project", "deck.json"), '{"v":1,"size":"constructor","slides":[]}');
  assert.equal(ok(await api("GET", `artifacts/${id}/deck`)).deck.size, "16:9");
});

// ---------- docs

test("a doc: a tab called constructor is written, kept in versions and restored", async () => {
  const id = await make("doc"), tab = `artifacts/${id}/doc/tabs/constructor`;
  refused(await api("PUT", tab, { markdown: "x" }), /no tab/, 404);
  fs.writeFileSync(path.join(S.dataDir, "artifacts", id, "doc", "constructor.md"), "First");
  ok(await api("PUT", tab, { markdown: "Second" }));
  ok(await api("PUT", tab, { markdown: "Third" }));
  assert.equal(ok(await api("GET", tab)).markdown, "Third");
  const [v] = ok(await api("GET", `artifacts/${id}/doc/versions`));
  assert.equal(ok(await api("GET", `artifacts/${id}/doc/versions/${v.id}`)).md.constructor, "Third");
});

// ---------- sheets

test("a sheet: no sheet, table, chart or function is called constructor unless there is one", async () => {
  const id = await make("sheet"), ops = (...list) => api("POST", `artifacts/${id}/sheet/ops`, { ops: list });
  for (const w of ALL) {
    refused(await ops({ op: "cells.put", sheet: w, cells: { A1: { v: 1 } } }), /no sheet/);
    refused(await ops({ op: "cells.set", sheet: w, at: "A1", values: [[1]] }), /no sheet/);
    refused(await ops({ op: "table.update", table: w }), /no table/);
    refused(await ops({ op: "chart.remove", chart: w }), /no chart/);
    refused(await ops({ op: "name.remove", name: w }), /no named range/);
    refused(await ops({ op: w }), /unknown op/);
    refused(await api("GET", `artifacts/${id}/sheet/values?sheet=${w}`), /no sheet/, 404);
  }
  ok(await ops({ op: "cells.set", at: "A1", values: [["=CONSTRUCTOR(1)", "=toString(1)", "=__PROTO__(1)", "=constructor", "=valueOf+1"]] }));
  assert.deepEqual(ok(await api("GET", `artifacts/${id}/sheet/values`)).rows, [["#NAME?", "#NAME?", "#NAME?", "#NAME?", "#NAME?"]]);
  ok(await ops({ op: "book.update", locale: "constructor" }, { op: "cells.set", at: "A2", values: [["1,234.5"]] }));
  assert.equal(ok(await api("GET", `artifacts/${id}/sheet/values?range=A2`)).rows[0][0], "1,234.5");
});

test("a sheet: a named range called constructor works, and its undo and redo", async () => {
  const id = await make("sheet"), ops = (...list) => api("POST", `artifacts/${id}/sheet/ops`, { ops: list });
  const value = async () => ok(await api("GET", `artifacts/${id}/sheet/values?range=B1`)).rows[0][0];
  refused(await ops({ op: "name.set", name: "__proto__", ref: "A1" }), /can't be a name/);
  for (const w of WORDS) {
    ok(await ops({ op: "cells.set", at: "A1", values: [[7, `=${w}+1`]] }, { op: "name.set", name: w, ref: "A1" }), w);
    assert.equal(await value(), "8");
    ok(await ops({ op: "rows.insert", at: 1 }, { op: "rows.delete", at: 1 }), w);
    assert.equal(await value(), "8", "it follows the rows");
    ok(await ops({ op: "name.remove", name: w }), w);
    assert.equal(await value(), "#NAME?");
    const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
    const one = applySheetOps(model, [{ op: "name.set", name: w, ref: "A1" }]);
    const two = applySheetOps(model, one.undo);
    assert.deepEqual(Object.keys(model.book.names), [], `${w} is undone`);
    applySheetOps(model, two.undo);
    assert.deepEqual(Object.keys(model.book.names), [w], `${w} is redone`);
  }
});

test("a sheet: undo of a cell whose style gained a field called toString", () => {
  const model = { book: emptyBook(), sheets: { s1: emptySheet() } };
  applySheetOps(model, [{ op: "cells.put", cells: { A1: { v: 1, s: { b: true } } } }]);
  const now = wire('{"cells":{"A1":{"v":1,"s":{"b":true,"toString":"x"}}}}');
  applySheetOps(model, [{ op: "undo.sheet", sheet: "s1", was: { cells: { A1: { v: 1, s: { b: true } } } }, now }]);
  assert.deepEqual(model.sheets.s1.cells.A1, { v: 1, s: { b: true } });
  const e = createEngine(model);
  assert.equal(e.value("s1", 0, 0), 1);
});

// ---------- dashboards

test("a dashboard: sources and drafts called constructor", async () => {
  const id = await make("data"), write = (...writes) => api("POST", `artifacts/${id}/dash/write`, { writes });
  for (const w of ALL) {
    assert.equal(ok(await api("GET", `artifacts/${id}/dash/source/${w}`)).status, "missing");
    refused(await api("POST", `artifacts/${id}/dash/drafts`, { kind: w }), /kind is one of/);
    refused(await api("POST", `artifacts/${id}/dash/drafts/${w}/save`, {}), /no draft|letters, digits/, w === "__proto__" ? 400 : 404);
    refused(await api("POST", `artifacts/${id}/dash/drafts/${w}/discard`, {}), /no draft|letters, digits/, w === "__proto__" ? 400 : 404);
  }
  refused(await write({ op: "set", path: "datasets/__proto__", data: { title: "Rows", source: { kind: "store", path: "data/notes" } } }), /a dataset id is/);
  refused(await write({ op: "set", path: "drafts/__proto__/files/index.html", data: { text: "x" } }), /a draft is/);
  for (const w of WORDS) {
    ok(await write({ op: "set", path: `datasets/${w}`, data: { title: "Rows", source: { kind: "store", path: "data/notes" } } }), w);
    const d = ok(await api("GET", `artifacts/${id}/dash`));
    assert.ok(Object.hasOwn(d.datasets, w), `${w} is listed`);
    assert.equal(d.datasets[w].title, "Rows");
    assert.equal(ok(await api("GET", `artifacts/${id}/dash/source/${w}`)).status, "ok");
    ok(await write({ op: "update", path: `datasets/${w}`, data: { title: "More" } }), w);
    ok(await write({ op: "delete", path: `datasets/${w}` }), w);
    assert.ok(!Object.hasOwn(ok(await api("GET", `artifacts/${id}/dash`)).datasets, w));
  }
});

test("a dashboard: a key called __proto__ is kept, not lost, and reaches nothing else", async () => {
  const id = await make("data");
  for (const op of ["set", "update"]) {
    ok(await api("POST", `artifacts/${id}/dash/write`, `{"writes":[{"op":"${op}","path":"dash/params","data":{"__proto__":"p","constructor":"c","region":"EMEA"}}]}`));
    const p = ok(await api("GET", `artifacts/${id}/dash`)).params;
    assert.deepEqual(Object.entries(p).sort(), [["__proto__", "p"], ["constructor", "c"], ["region", "EMEA"]], op);
  }
  const m = deepMerge({ a: 1 }, wire('{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'));
  assert.equal({}.polluted, undefined);
  assert.equal(Object.polluted, undefined);
  assert.ok(Object.hasOwn(m, "__proto__") && m.constructor.prototype.polluted);
});

test("a dashboard: columns and filters called constructor", () => {
  const csv = parseCsv("constructor,__proto__,toString\n1,2,3\n,,\n");
  assert.deepEqual(Object.entries(csv.rows[0]), [["constructor", "1"], ["__proto__", "2"], ["toString", "3"]]);
  const r = parseAs('[{"a":1},{"constructor":2,"__proto__":3}]', "json");
  assert.equal(toCsv(r.columns, r.rows), "a,constructor,__proto__\n1,,\n,2,3\n");
  const url = (n) => ({ kind: "url", url: `https://x.invalid/{{${n}}}` });
  for (const w of ALL) {
    assert.deepEqual(Object.entries(valuesFor(url(w))), [[w, ""]]);
    assert.deepEqual(Object.entries(valuesFor(url(w), wire(`{"${w}":"v"}`))), [[w, "v"]]);
    assert.throws(() => valuesFor(url(w), wire(`{"${w}":"'"}`)), /has no rule/);
  }
});

// ---------- design systems

test("a design system: themes, families, sets and files called constructor", async () => {
  const t = parseTokens({ color: { themes: ["light", "constructor"], tokens: [{ name: "ink", value: { light: "#111111" } }, { name: "ground", value: { light: "#ffffff", constructor: "#000000" } }, { name: "text", value: "{ink}" }] },
    type: { groups: [{ name: "Body", family: "constructor", styles: [{ name: "body", fontSize: "16px" }] }] } });
  const css = compileCss(t);
  assert.doesNotMatch(css, /undefined|native code/);
  assert.match(css, /\[data-theme="constructor"\] \{\n  --ground: #000000;/);
  assert.equal(parseTokens({ type: { families: { constructor: "Inter, sans-serif" } } }).type.families.constructor, "Inter, sans-serif");
  assert.deepEqual(assetsOf(["assets/Logos/a.svg"], { groups: ["constructor"], assetGroups: {} }).map((g) => g.name), ["Logos"]);

  const id = await make("design-system"), files = (f) => api("POST", `artifacts/${id}/ds/files`, `{"files":${f},"as":"agent","name":"A"}`);
  ok(await files('{"__proto__":{"base64":"AAEC"},"constructor":{"base64":"AAEC"},"notes.md":"# One"}'));
  olderVersion(path.join(S.dataDir, "artifacts", id, ".ds-history", "index.json"));
  ok(await files('{"__proto__":null,"toString":{"base64":"AAEC"}}'));
  const vs = ok(await api("GET", `artifacts/${id}/ds/versions`));
  ok(await api("POST", `artifacts/${id}/ds/versions/${vs[1].id}/restore`, {}));
  const there = ok(await api("GET", `artifacts/${id}/ds`)).files.map((f) => f.path);
  assert.ok(there.includes("__proto__") && there.includes("constructor"), "what the version held is back");
  assert.ok(!there.includes("toString"), "what it didn't hold is gone");
});

// ---------- looks, links and words in files

test("names in files that pick from a list of ours", () => {
  assert.equal(decode("&constructor; &amp;"), "&constructor; &");
  assert.equal(safeHref("/a/&constructor;"), "/a/&constructor;");
  assert.equal(cssColor("constructor"), "constructor");
  const look = resolveLook({ theme: { font: "constructor", pageColor: "constructor", chartColors: "constructor" } });
  assert.equal(look.font, "Public Sans");
  assert.deepEqual(j(look), j(resolveLook({ theme: {} })));
});

// ---------- the agent's tools

test("the tools: a note, an item, a draft that isn't there", async () => {
  const client = { async call(method, p, body, { raw = false } = {}) {
    const r = await fetch(S.url + p, { method, ...(body == null ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }) });
    if (!r.ok) throw new ToolError((await r.json()).error);
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  } };
  const tools = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  const call = (name, args) => tools.call(name, args);
  const d = await make("design"), b = await make("whiteboard"), dash = await make("data");
  for (const w of ALL) {
    for (const [name, args, re] of [
      ["update_note", { id: d, note: w, text: "x" }, /no note/], ["remove_note", { id: d, note: w }, /no note/],
      ["update_items", { id: b, items: [{ id: w, text: "x" }] }, /no item/], ["remove_items", { id: b, ids: [w] }, /no item/],
      ["connect", { id: b, from: w, to: { x: 1, y: 1 } }, /no item/], ["get_dashboard", { id: dash, draft: w }, /No draft/],
    ]) {
      let said;
      try { const r = await call(name, args); said = typeof r === "string" ? r : JSON.stringify(r); } catch (e) { said = e.message; }
      assert.match(said, re, `${name} ${w}`);
    }
  }
  ok(await api("POST", `artifacts/${d}/canvas/ops`, { ops: [{ op: "note.add", id: "constructor", note: note() }] }));
  await call("update_note", { id: d, note: "constructor", text: "By the agent" });
  assert.equal((await api("GET", `artifacts/${d}/canvas`)).data.canvas.notes.constructor.text, "By the agent");
});
