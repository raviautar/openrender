// Search inside every type's words, folders, the archive, "Based on", and the same over MCP and the CLI.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { snippetOf, wordsOf, fold, passagesOf, searchPassages } from "../lib/search.mjs";

let S;
before(async () => { S = await startServer(); });
after(async () => { await S.stop(); });

const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error), { status: r.status });
  return j;
};
const make = (type, title) => call("POST", "/api/artifacts", { type, title });
const find = (q, more = "") => call("GET", `/api/search?q=${encodeURIComponent(q)}${more}`);
const marked = (h) => h.marks.map(([s, e]) => h.text.slice(s, e));
const only = (r, id) => { assert.deepEqual(r.results.map((x) => x.id), [id]); return r.results[0]; };

test("a snippet marks the words as written, accents and case aside, and keeps to a line", () => {
  assert.equal(fold("Émoji ÅNGSTRÖM"), "emoji angstrom");
  assert.deepEqual(wordsOf("  Big  big PLAN "), ["big", "plan"]);
  const s = snippetOf("Das Büro in Zürich", ["zurich"], "zurich");
  assert.deepEqual(marked(s), ["Zürich"]);
  // Letters written as two marks (e + accent), and an emoji before the match.
  const two = snippetOf("🎉 cafe\u0301 ole\u0301", ["ole"], "ole");
  assert.equal(marked(two)[0].normalize("NFC").startsWith("ol"), true);
  const long = snippetOf("word ".repeat(100) + "needle " + "tail ".repeat(100), ["needle"], "needle");
  assert.ok(long.text.length < 170 && long.text.startsWith("…") && long.text.endsWith("…"));
  assert.deepEqual(marked(long), ["needle"]);
  // A match at the end of a short paragraph, and at the very end of a long one: some 40 characters before it, so the
  // two lines a card shows have it.
  const short = snippetOf("The opening hours for the spring, written with the volunteers who run it on Saturdays. The colour of it is plum.", ["plum"], "plum");
  assert.ok(short.text.startsWith("…") && short.marks[0][0] <= 45, short.text);
  const end = snippetOf("word ".repeat(100) + "needle", ["needle"], "needle");
  assert.ok(end.marks[0][0] <= 45, end.text);
  // "day" where a word starts with it, not inside "Friday"; inside a word only when it starts none
  assert.deepEqual(marked(snippetOf("Kite day: order paint by Friday", ["kite", "day"], "kite day")), ["Kite day"]);
  assert.deepEqual(marked(snippetOf("Order paint by Friday", ["day"], "day")), ["day"]);
  // Two words that overlap are one mark.
  assert.deepEqual(marked(snippetOf("planning", ["plan", "lann"], "plan lann")), ["plann"]);
});

test("every type is searched inside, and each hit opens its place", async () => {
  const doc = await make("doc", "Trip notes");
  await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: "# Plan\n\nWe take the **quokka** ferry at nine.\n\n| Who | What |\n| --- | --- |\n| Ana | numbat tickets |\n" });
  let r = only(await find("QUOKKA"), doc.id);
  assert.equal(r.hits[0].text, "We take the quokka ferry at nine.");
  assert.deepEqual(marked(r.hits[0]), ["quokka"]);
  assert.equal(r.hits[0].url, `/a/${doc.id}?find=quokka#tab=t1`);
  assert.equal(only(await find("numbat"), doc.id).hits[0].text, "Ana · numbat tickets");

  const design = await make("design", "App screens");
  await call("POST", `/api/artifacts/${design.id}/canvas/ops`, { ops: [
    { op: "note.add", note: { x: 0, y: 0, text: "Ask about bilby colours" } },
    { op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 100, w: 390, h: 844, title: "Home" }, html: '<!doctype html><script src="./support.js"></script><x-dc><helmet><style>.potoroo{color:red}</style></helmet><div class="potoroo" data-x="potoroo"><h1>Wombat &amp; friends</h1><button>Save</button></div></x-dc><script>var potoroo = 1</script>' },
  ] });
  r = only(await find("bilby"), design.id);
  assert.equal(r.hits[0].where, "sticky");
  assert.equal(r.hits[0].url, `/a/${design.id}?find=bilby#page-p1`);
  r = only(await find("wombat"), design.id);
  assert.equal(r.hits[0].text, "Wombat & friends");
  assert.equal(r.hits[0].where, "Home");
  assert.equal(r.hits[0].url, `/a/${design.id}?find=Wombat#artboard-Home.dc.html`);
  // Markup, styles and scripts are no words.
  assert.equal((await find("potoroo")).total, 0);

  const wb = await make("whiteboard", "Ideas");
  await call("POST", `/api/artifacts/${wb.id}/board/ops`, { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Call the cassowary farm" } },
    { op: "item.add", id: "tb", item: { kind: "table", x: 0, y: 300, w: 200, h: 100, rows: [["Bird", "Count"], ["Brolga", "7"]] } }] });
  r = only(await find("cassowary"), wb.id);
  assert.equal(r.hits[0].url, `/a/${wb.id}#item-s1`);
  assert.equal(only(await find("brolga"), wb.id).hits[0].text, "Brolga · 7");

  const deck = await make("slides", "Pitch");
  const made = await call("POST", `/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", layout: "title", text: { title: "Dunnart growth" }, notes: "Mention the echidna fund" }] });
  const sid = made.results[0].id;
  r = only(await find("dunnart"), deck.id);
  assert.equal(r.hits[0].url, `/a/${deck.id}?find=Dunnart#slide-${sid}`);
  assert.equal(only(await find("echidna"), deck.id).hits[0].where, "Slide 1 · notes");

  const sheet = await make("sheet", "Budget");
  await call("POST", `/api/artifacts/${sheet.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Quoll boxes", 1200], ["Half", "=B2/2"]] }, { op: "cells.format", range: "B2:B3", fmt: "$#,##0.00" }] });
  r = only(await find("quoll"), sheet.id);
  assert.equal(r.hits[0].text, "Quoll boxes · $1,200.00");
  assert.equal(r.hits[0].where, "A2");
  assert.match(r.hits[0].url, /\?find=Quoll&cell=A2#sheet=s1$/);
  assert.equal(only(await find("$600.00"), sheet.id).hits[0].where, "B3", "a worked-out value is found");

  const dash = await make("dashboard", "Numbers");
  const up = await fetch(`${S.url}/api/artifacts/${dash.id}/dash/upload?name=a.csv`, { method: "POST", body: "region,total\nKowari Valley,12\n" }).then((x) => x.json());
  await call("POST", `/api/artifacts/${dash.id}/dash/write`, { writes: [
    { op: "set", path: "files/index.html", data: { text: "<h1>Pademelon report</h1><style>.x{}</style><p>Numbers</p>" } },
    { op: "set", path: "datasets/sales", data: { title: "Sales by region", source: { kind: "file", url: up.url, name: "a.csv", format: "csv" } } },
  ] });
  assert.equal(only(await find("pademelon"), dash.id).hits[0].text, "Pademelon report");
  r = only(await find("kowari"), dash.id);
  assert.equal(r.hits[0].text, "Kowari Valley · 12");
  assert.equal(r.hits[0].where, "Source · Sales by region");

  const ds = await make("design-system", "Harbor");
  await call("POST", `/api/artifacts/${ds.id}/ds/files`, { files: { "README.md": "# Harbor\n\nThe antechinus voice: short and warm.\n", "tokens.json": JSON.stringify({ name: "Harbor", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "phascogale", value: { light: "#112233" }, usage: "Links only" }] } }) } });
  assert.equal(only(await find("antechinus"), ds.id).hits[0].where, "Overview");
  assert.equal(only(await find("phascogale"), ds.id).hits[0].url, `/a/${ds.id}?find=phascogale#colors`);

  // A pulled canvas is found too, and a type by its name.
  assert.equal(only(await find("A note demo"), "demo").hits[0].text, "A note");
  assert.ok((await find("dashboard")).results.some((x) => x.id === dash.id));
  assert.deepEqual((await find("a", "&type=sheet,deck")).results.map((x) => x.type).sort(), ["sheet", "slides"]);
});

test("a comment is its own kind of hit, and isn't crowded out", async () => {
  const doc = await make("doc", "Crowd");
  await call("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown: Array.from({ length: 9 }, (_, i) => `Line ${i} platypus`).join("\n\n") });
  const t = await call("POST", `/api/artifacts/${doc.id}/comments`, { text: "Is the platypus <b>right</b>?", anchor: { tab: "t1", quote: "platypus" } });
  const r = only(await find("platypus"), doc.id);
  assert.equal(r.hits.length, 3);
  const c = r.hits.find((h) => h.kind === "comment");
  assert.equal(c.url, `/a/${doc.id}#comment-${t.id}`);
  assert.equal(c.where, "You");
  assert.equal(r.more, 7);
  await call("PATCH", `/api/artifacts/${doc.id}/comments/${t.id}`, { resolved: true });
  assert.equal(only(await find("platypus"), doc.id).hits.find((h) => h.kind === "comment").where, "You · resolved");
  await call("POST", `/api/artifacts/${doc.id}/comments`, { text: "Make it about a galah", kind: "chat" });
  assert.equal(only(await find("galah"), doc.id).hits[0].kind, "chat");
});

test("what's found keeps in step: edits, a file changed on disk, renames, the trash and back", async () => {
  const doc = await make("doc", "Moving");
  const put = (markdown) => call("PUT", `/api/artifacts/${doc.id}/doc/tabs/t1`, { markdown });
  await put("first kookaburra");
  only(await find("kookaburra"), doc.id);
  await put("now a lorikeet");
  assert.equal((await find("kookaburra")).total, 0);
  only(await find("lorikeet"), doc.id);
  await new Promise((r) => setTimeout(r, 1100));        // past the moment a change counts as the server's own
  fs.writeFileSync(path.join(S.dataDir, "artifacts", doc.id, "doc", "t1.md"), "written by hand: currawong\n");
  for (let i = 0; i < 40 && !(await find("currawong")).total; i++) await new Promise((r) => setTimeout(r, 50));
  only(await find("currawong"), doc.id);
  await call("PATCH", `/api/artifacts/${doc.id}`, { title: "Galloping" });
  const named = only(await find("gallop"), doc.id);
  assert.deepEqual(named.titleMarks, [[0, 6]]);
  // Words in the name and words inside together.
  only(await find("currawong galloping"), doc.id);
  const { trashId } = await call("DELETE", `/api/artifacts/${doc.id}`);
  assert.equal((await find("currawong")).total, 0);
  await call("POST", `/api/trash/${trashId}/restore`);
  only(await find("currawong"), doc.id);
  // An old version's words are gone with it.
  assert.equal((await find("lorikeet")).total, 0);
});

test("a search with nothing, or with odd characters, finds nothing and breaks nothing", async () => {
  for (const q of ["", "   ", "\u0000", "(((", "\\", "%", "a".repeat(5000)]) assert.equal(typeof (await find(q)).total, "number");
});

test("code renders are read by their kind", () => {
  const files = (kind, file, text) => ({ list: () => [], read: (p) => (p === "project/code.json" ? JSON.stringify({ v: 1, kind, file }) : p === `project/${file}` ? text : null) });
  const hits = (kind, file, text, q) => { const a = { id: "x", type: "code", kind, title: "T" }; return searchPassages(a, passagesOf(a, files(kind, file, text)), q)?.hits; };
  assert.equal(hits("html", "page.html", "<html><head><style>p{}</style></head><body><p class='zed'>Hello <b>moon</b></p><script>var sun</script></body></html>", "hello")[0].text.includes("<"), false);
  assert.equal(hits("html", "page.html", "<body><p>Hi</p><script>var sun</script></body>", "sun"), undefined);
  assert.equal(hits("svg", "image.svg", "<svg><title>Moon map</title><path d='M0'/></svg>", "moon")[0].text, "Moon map");
  const t = Date.now();
  assert.equal(hits("svg", "image.svg", `${"<text ".repeat(50000)}<title>Moon</title>`, "moon")[0].text, "Moon");
  assert.ok(Date.now() - t < 5000, "a picture full of open tags is read as fast as any");
  assert.equal(hits("mermaid", "diagram.mermaid", "graph TD\n  A[Start] --> B[Moonrise]", "moonrise")[0].where, "Line 2");
  assert.equal(hits("react", "component.jsx", "export default () =>\n  <p className='x'>Moon base</p>", "moon")[0].text, "Moon base");
});

test("folders: made, renamed, nested, filled, and deleting one never deletes what's in it", async () => {
  const a = await make("doc", "In a folder"), b = await make("design", "Deeper");
  const work = await call("POST", "/api/folders", { name: "  Work  things ", renders: [a.id] });
  assert.equal(work.name, "Work things");
  const sub = await call("POST", "/api/folders", { name: "2026", parent: work.id });
  await call("PATCH", `/api/artifacts/${b.id}`, { folder: "2026" });          // by name, an agent's way
  const before = await call("GET", `/api/artifacts/${b.id}`);
  assert.equal(before.folder, sub.id);
  assert.equal(before.updatedAt, b.updatedAt, "a move isn't an edit");
  assert.deepEqual((await call("GET", "/api/folders")).map((f) => [f.name, f.renders]), [["2026", 1], ["Work things", 1]]);
  await assert.rejects(call("POST", "/api/folders", { name: "work THINGS" }), { status: 409 });
  await assert.rejects(call("POST", "/api/folders", { name: " " }), { status: 400 });
  await assert.rejects(call("PATCH", `/api/folders/${work.id}`, { parent: sub.id }), { status: 400 });
  await assert.rejects(call("PATCH", `/api/artifacts/${a.id}`, { folder: "nowhere" }), { status: 404 });
  assert.equal((await call("PATCH", `/api/folders/${work.id}`, { name: "Work" })).name, "Work");
  // Search goes across every folder, or inside one.
  assert.equal((await find("deeper")).total, 1);
  assert.equal((await find("deeper", "&folder=Work")).total, 0);
  // A pulled canvas goes in one too, its own files untouched.
  await call("PATCH", "/api/artifacts/demo", { folder: work.id });
  assert.equal((await call("GET", "/api/artifacts/demo")).folder, work.id);
  // A copy lands beside its original.
  assert.equal((await call("POST", `/api/artifacts/${a.id}/duplicate`)).folder, work.id);

  const { trashId } = await call("DELETE", `/api/artifacts/${a.id}`);
  const gone = await call("DELETE", `/api/folders/${work.id}`);
  assert.equal(gone.renders.length, 2);
  assert.deepEqual(gone.folders, [sub.id]);
  const list = await call("GET", "/api/artifacts");
  assert.ok(list.some((x) => x.id === b.id && x.folder === sub.id), "the folder inside it stays, with what it holds");
  assert.ok(list.some((x) => x.id === "demo" && !x.folder));
  // Back from the trash, its folder is gone: it's in none.
  await call("POST", `/api/trash/${trashId}/restore`);
  assert.equal((await call("GET", `/api/artifacts/${a.id}`)).folder, undefined);
  // The undo of a delete: the same folder again.
  const back = await call("POST", "/api/folders", { id: gone.id, name: gone.name, renders: gone.renders });
  assert.equal(back.id, work.id);
  assert.equal((await call("GET", "/api/artifacts/demo")).folder, work.id);
});

test("the archive: out of the way, still found, and not an edit", async () => {
  const a = await make("doc", "Old thylacine plan");
  const r = await call("PATCH", `/api/artifacts/${a.id}`, { archived: true });
  assert.ok(r.archivedAt);
  assert.equal(r.updatedAt, a.updatedAt);
  assert.ok(only(await find("thylacine"), a.id).archivedAt);
  assert.equal((await find("thylacine", "&archived=false")).total, 0);
  assert.equal((await call("PATCH", `/api/artifacts/${a.id}`, { archived: false })).archivedAt, undefined);
  await assert.rejects(call("PATCH", `/api/artifacts/${a.id}`, { archived: "yes" }), { status: 400 });
});

test("a copy says what it's based on, with a link while that one is there", async () => {
  const a = await make("doc", "Original");
  const c = await call("POST", `/api/artifacts/${a.id}/duplicate`);
  const base = async () => (await call("GET", `/api/artifacts/${c.id}`)).basedOn;
  assert.deepEqual(await base(), { id: a.id, title: "Original", url: `/a/${a.id}` });
  await call("PATCH", `/api/artifacts/${a.id}`, { title: "Renamed" });
  assert.equal((await base()).title, "Renamed");
  const { trashId } = await call("DELETE", `/api/artifacts/${a.id}`);
  assert.deepEqual(await base(), { id: a.id, title: "Original", url: null });
  await call("DELETE", `/api/trash/${trashId}`);
  assert.equal((await base()).title, "Original");
  assert.equal((await call("GET", `/api/artifacts/${a.id}`).catch((e) => e)).status, 404);
  assert.equal((await make("doc", "Fresh")).basedOn, undefined);
});

test("a type is taken as people write it, and one there isn't is said", async () => {
  const a = await make("sheet", "Axolotl budget");
  for (const t of ["sheet", "Sheets", "spreadsheet", "doc, SHEETS"]) assert.equal((await find("axolotl", `&type=${encodeURIComponent(t)}`)).total, 1, t);
  await assert.rejects(find("axolotl", "&type=banana"), { status: 400, message: /unknown type "banana"; one of design/ });
  const r = await find("axolotl", "&type=doc");
  assert.deepEqual([r.total, r.all], [0, 1], "how many there are without the filter");
  assert.equal((await find("axolotl", "&pinned=1")).total, 0);
  assert.equal((await find("axolotl", `&since=${Date.now() - 60000}&mine=1`)).total, 1);
  assert.equal((await find("axolotl", `&since=${Date.now() + 60000}`)).total, 0);
  await call("DELETE", `/api/artifacts/${a.id}`);
});

test("a name the page's own find doesn't look at is opened without it", () => {
  const files = { list: () => ["doc.json"], read: (f) => (f === "doc.json" ? JSON.stringify({ tabs: [{ id: "t1", title: "Start" }, { id: "t2", title: "Pelican" }] }) : f === "doc/t1.md" ? "a pelican here" : "") };
  const r = searchPassages({ id: "d", type: "doc", title: "D" }, passagesOf({ id: "d", type: "doc", title: "D" }, files), "pelican");
  assert.deepEqual(r.hits.map((h) => h.url).sort(), ["/a/d#tab=t2", "/a/d?find=pelican&near=a%20pelican%20here#tab=t1"]);
});

test("words in quotes have to stand together; without quotes they may be anywhere", () => {
  assert.deepEqual(wordsOf('  pay “14  February” now'), ["pay", "14 february", "now"]);
  assert.deepEqual(wordsOf('a lone " quote'), ["a", "lone", "quote"]);
  const a = { id: "x", type: "code", kind: "code", title: "T" }, files = { list: () => [], read: (f) => (f.endsWith("code.json") ? JSON.stringify({ kind: "code", file: "a.txt" }) : "114 in February\nsent on 14 February\n") };
  const p = passagesOf(a, files);
  assert.equal(searchPassages(a, p, "14 february").hits.length, 2);
  assert.deepEqual(searchPassages(a, p, '"14 february"').hits.map((h) => h.text), ["sent on 14 February"]);
  assert.equal(searchPassages(a, p, '"february 14"'), null);
});

test("a sheet that takes long to work out doesn't hold the server up: its typed words are still found", () => {
  const cells = { A1: { v: "Kookaburra" } };
  for (let r = 2; r <= 6000; r++) { cells[`A${r}`] = { v: r }; cells[`B${r}`] = { f: `=SUM(A$2:A${r})` }; cells[`C${r}`] = { f: `=VLOOKUP(A${r},A$2:B$6000,2,FALSE)` }; }
  const files = { list: () => [], read: (f) => JSON.stringify(f.endsWith("sheet.json") ? { v: 1, sheets: [{ id: "s1", name: "Sheet1" }] } : { cells }) };
  const t = process.cpuUsage();               // its own time, not the waiting while other tests run
  const p = passagesOf({ id: "s", type: "sheet", title: "S" }, files);
  const took = process.cpuUsage(t).user / 1000;
  assert.ok(took < 1500, `${took} ms of work`);
  assert.equal(searchPassages({ id: "s", type: "sheet", title: "S" }, p, "kookaburra").hits.length, 1);
});

test("folders: a slash in a name, an id that isn't text, and an undo with a render gone meanwhile", async () => {
  const a = await make("doc", "One"), b = await make("doc", "Two");
  const f = await call("POST", "/api/folders", { name: "Q1/Q2", renders: [a.id, b.id] });
  const child = await call("POST", "/api/folders", { name: "Notes", parent: f.id });
  await call("POST", "/api/folders", { name: "Notes" });
  assert.equal((await call("PATCH", `/api/folders/${encodeURIComponent("Q1/Q2")}`, { name: "Q3/Q4" })).id, f.id);
  await assert.rejects(call("POST", "/api/folders", { name: "Num", id: 7 }), { status: 400 });
  const gone = await call("DELETE", `/api/folders/${encodeURIComponent("Q3/Q4")}`);
  assert.deepEqual(gone.names, { [child.id]: "Notes" });
  assert.equal((await call("GET", "/api/folders")).find((x) => x.id === child.id).name, "Notes 2");
  await call("DELETE", `/api/artifacts/${b.id}`);
  await call("POST", "/api/folders", { id: gone.id, name: gone.name, renders: gone.renders });
  assert.equal((await call("GET", `/api/artifacts/${a.id}`)).folder, f.id);
  assert.equal((await call("PATCH", `/api/folders/${child.id}`, { parent: f.id, name: gone.names[child.id] })).name, "Notes");
});

// "Our allotment app": the owner's word stood only in the line the agent had written when it made the drawing, and a new chat's search found nothing.
test("a render is found by the line its agent said it is about, after its own words, and that line is no part of its page", async () => {
  const headers = { "content-type": "application/json", "x-openrender-made-in": "s0123456789ab" };
  const make = async (title, about) => (await (await fetch(S.url + "/api/artifacts", { method: "POST", headers, body: JSON.stringify({ type: "doc", title, about }) })).json()).id;
  const id = await make("De Groene Hoek", "The allotment club's app: joining and everyday use");
  const r = only(await find("allotment app"), id);
  assert.deepEqual([r.hits[0].where, marked(r.hits[0]), r.hits[0].url], ["What it is about", ["allotment", "app"], `/a/${id}`]);
  const page = await (await fetch(`${S.url}/a/${id}`)).text();
  assert.doesNotMatch(page.match(/<head>[\s\S]*?<\/head>/)[0], /allotment/);
});
