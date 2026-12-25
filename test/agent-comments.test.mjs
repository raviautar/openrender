// What an agent does with comments beyond answering them: puts one on a thing of any type, where the page finds it
// again; changes, deletes and brings back its own, and never anyone else's. And the trash: what is in it, and back out.

import { test, before, after } from "node:test";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { placesOf } from "../mcp/comment-tools.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { PIECE } from "./fixtures/motion.mjs";

let S, T, other;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  other = makeTools({ client, link: (p) => p, agent: () => "Someone" });
});
after(async () => { await S.stop(); });

const ok = async (name, args, t = T) => { const s = await t.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const person = async (id, thread, text) => (await fetch(`${S.url}/api/artifacts/${id}/comments/${thread}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text }) })).json();
// Where a new comment came to sit, as list_comments says it.
const sits = async (id, on) => { const r = await ok("add_comment", { id, text: "Is this right?", on }); return (await ok("list_comments", { id, status: "all" })).find((t) => t.thread === r.thread); };

test("a comment on an element of an animation, on one in a group, and on a spot at a time", async () => {
  const { id } = await ok("create_artifact", { type: "motion", title: "Launch", motion: PIECE() });
  let t = await sits(id, { element: "headline" });
  assert.deepEqual([t.anchor.scene ?? t.anchor.board, t.anchor.x, t.anchor.y], ["hook", 960, 500], JSON.stringify(t.anchor));
  assert.match(JSON.stringify(t.anchor), /Ship the idea/);
  t = await sits(id, { element: "dot2" });                                   // its group's place counts
  assert.deepEqual([t.anchor.scene ?? t.anchor.board, t.anchor.x, t.anchor.y], ["proof", 1060, 900]);
  t = await sits(id, { time: 5, x: 100, y: 200 });                           // the second scene starts at 4
  const raw = (await (await fetch(`${S.url}/api/artifacts/${id}/comments`)).json()).threads.find((x) => x.id === t.thread);
  assert.deepEqual([raw.anchor.board, raw.anchor.x, raw.anchor.y, raw.anchor.t], ["proof", 100, 200, 1]);
  await refused("add_comment", { id, text: "x", on: { element: "hedline" } }, /no element "hedline"/);
  await refused("add_comment", { id, text: "x", on: { time: 1, x: 5000, y: 2 } }, /outside the frame, which is 1920 × 1080/);
  await refused("add_comment", { id, text: "x", on: { cell: "B4" } }, /on has no cell for/);
  await refused("add_comment", { id, text: "x", on: { x: 4, y: 4 } }, /\{element: its id\} or \{scene, time: seconds into it, x, y\}; the scenes are hook and proof/);
});

test("a comment on an element of a web page: by its id or its words, on the line it is on", async () => {
  const { id } = await ok("create_artifact", { type: "code", title: "Shop", kind: "html" });
  await ok("write_code", { id, code: '<main>\n<h1 id="top">Seed shop</h1>\n<p>Open from May.</p>\n<p>Open on Sundays.</p>\n</main>\n' });
  const line = async (on) => { return (await sits(id, on)).anchor; };
  assert.deepEqual(await line({ element: "top" }), { line: 2, text: '<h1 id="top">Seed shop</h1>' });
  assert.equal((await line({ element: "#top" })).line, 2);
  assert.equal((await line({ element: "from May" })).line, 3);
  await refused("add_comment", { id, text: "x", on: { element: "Open" } }, /"Open" is on 2 lines of the code; give \{line\}/);
  await refused("add_comment", { id, text: "x", on: { element: "Closed" } }, /"Closed" is on no line of the code/);
});

test("a comment on a board, a note, a spot and an area of a design", async () => {
  const { id } = await ok("create_artifact", { type: "design", title: "App" });
  await ok("add_board", { id, name: "Home", html: "<h1>Hello</h1>", w: 390, h: 844, title: "The home" });
  const n = await ok("add_note", { id, kind: "sticky", x: 500, y: 0, text: "Why?" });
  let t = await sits(id, { board: "Home", x: 40, y: 60 });
  assert.deepEqual([t.anchor.board, t.anchor.x, t.anchor.y, t.anchor.gone], ["Home.dc.html", 40, 60, undefined]);
  assert.equal(t.status, "asked");       // the agent opened it with a question: it waits on the person, not on the agent
  assert.equal(t.messages[0].from, "Tester");
  t = await sits(id, { board: "the home", x: 0, y: 0, w: 390, h: 200 });
  assert.deepEqual(t.anchor.area, { w: 390, h: 200 });
  const nid = n.note || n.id;
  assert.equal((await sits(id, { note: nid })).anchor.note, nid);
  assert.equal((await sits(id, { x: 900, y: 100 })).anchor.canvas, true);
  await refused("add_comment", { id, text: "x", on: { board: "Hme" } }, /no board "Hme"/, /did you mean Home/);
  await refused("add_comment", { id, text: "x", on: { board: "Home", x: 4000, y: 2 } }, /outside Home.dc.html, which is 390 × 844/);
  await refused("add_comment", { id, text: "x", on: { cell: "B4" } }, /on has no cell for a design; it takes board/);
  await refused("add_comment", { id, text: "x", on: { board: "Home", w: 10, h: 10 } }, /an area is x, y, w and h/);
});

test("a comment on words of a doc, also over two blocks and through Markdown marks, and on a chart", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Plan" });
  await ok("write_doc", { id, markdown: "# Plan\n\nWe ship in **March**, not in May.\n\nMarch is busy.\n\n```chart\ntype: bar\ntitle: Sales\nid: sold\n\n| m | n |\n|---|---|\n| a | 1 |\n| b | 2 |\n```\n" });
  let t = await sits(id, { quote: "ship in **March**" });
  assert.equal(t.anchor.quote, "ship in March");
  assert.equal(t.anchor.section, "Plan");
  assert.ok(!t.anchor.gone);
  t = await sits(id, { quote: "not in May.\n\nMarch is" });
  assert.equal(t.anchor.quote, "not in May.\nMarch is");
  assert.ok(!t.anchor.gone);
  t = await sits(id, { chart: "Sales" });
  assert.equal(t.anchor.on, "chart");
  assert.equal((await sits(id, { chart: "sold" })).anchor.on, "chart");
  await refused("add_comment", { id, text: "x", on: { quote: "March" } }, /is in the doc 2 times; quote more/);
  await refused("add_comment", { id, text: "x", on: { quote: "April" } }, /isn't in the doc's words/);
  await refused("add_comment", { id, text: "x", on: { chart: "Costs" } }, /there is Sales/);
  // A picture: by its description or its file name.
  await ok("write_doc", { id, markdown: "# Plan\n\nWords.\n\n![The route](assets/route.png)\n" });
  t = await sits(id, { picture: "the route" });
  assert.equal(t.anchor.on, "picture");
  assert.equal(t.anchor.quote, "The route");
  assert.equal((await sits(id, { picture: "route.png" })).anchor.on, "picture");
  await refused("add_comment", { id, text: "x", on: { picture: "The hill" } }, /no picture "The hill"; there is The route/);
  await refused("add_comment", { id, text: "x", on: { picture: "x", quote: "Words" } }, /on is \{quote/);
});

test("a comment on a slide, a cell, a whiteboard item, a line of code, a dashboard's element and a colour", async () => {
  const deck = await ok("create_artifact", { type: "slides", title: "Deck" });
  await ok("add_slide", { id: deck.id, layout: "title", text: { title: "Hi" } });
  const { slides } = (await (await fetch(`${S.url}/api/artifacts/${deck.id}/deck`)).json()).deck;
  let t = await sits(deck.id, { slide: slides.length, x: 100, y: 100 });
  assert.equal(t.anchor.slide, slides.length);
  assert.equal(t.page.id, slides.at(-1).id);
  t = await sits(deck.id, { slide: 1, x: 100, y: 100, w: 300, h: 200 });
  assert.deepEqual(t.anchor.area, { w: 300, h: 200 }, "an area, as a person draws one");
  await refused("add_comment", { id: deck.id, text: "x", on: { slide: 99 } }, /no slide 99; there (are|is)/);

  const sheet = await ok("create_artifact", { type: "sheet", title: "Budget" });
  await ok("set_cells", { id: sheet.id, at: "A1", values: [["Rent", 1200]] });
  t = await sits(sheet.id, { cell: "$b$1" });
  assert.deepEqual([t.anchor.cell, String(t.anchor.value)], ["B1", "1200"]);
  await refused("add_comment", { id: sheet.id, text: "x", on: { cell: "B1", sheet: "Nope" } }, /no sheet "Nope"/);
  t = await sits(sheet.id, { cell: "c3:b1" });
  assert.deepEqual([t.anchor.cell, t.anchor.to, t.anchor.range], ["B1", "C3", "B1:C3"], "a range of cells, by its corners");
  await refused("add_comment", { id: sheet.id, text: "x", on: { cell: "B1:" } }, /on is \{cell: "B4"/);

  const wb = await ok("create_artifact", { type: "whiteboard", title: "Ideas" });
  const made = await T.call("add_items", { id: wb.id, items: [{ kind: "sticky", text: "Boats", x: 10, y: 10 }] });
  const item = Object.keys((await (await fetch(`${S.url}/api/artifacts/${wb.id}/board`)).json()).board.items)[0];
  assert.ok(made.includes(item));
  t = await sits(wb.id, { item });
  assert.equal(t.anchor.text, "Boats");

  const code = await ok("create_code", { kind: "html", title: "Page", code: "<!doctype html>\n<h1>Hello</h1>\n" });
  t = await sits(code.id, { line: 2 });
  assert.deepEqual([t.anchor.line, t.anchor.text], [2, "<h1>Hello</h1>"]);
  await refused("add_comment", { id: code.id, text: "x", on: { line: 9 } }, /from 1 to/);
  assert.equal((await sits(code.id, { x: 20, y: 30 })).anchor.preview, true);

  const data = await ok("create_artifact", { type: "dashboard", title: "Sales" });
  await ok("edit_dashboard", { id: data.id, writes: [{ op: "set", path: "files/index.html", data: { text: "<main><section id=\"top\"><h1>Sales</h1></section></main>" } }] });
  assert.equal((await sits(data.id, { element: "top" })).anchor.element, "top");
  await refused("add_comment", { id: data.id, text: "x", on: { element: "nope" } }, /there is top/);

  const ds = await ok("create_artifact", { type: "design-system", title: "Brand" });
  assert.equal((await sits(ds.id, { section: "Colors" })).anchor.section, "colors");
  await refused("add_comment", { id: ds.id, text: "x", on: { section: "paint" } }, /the sections are readme, colors/);
});

test("without a place it is a message in the chat", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Chat" });
  const r = await ok("add_comment", { id, text: "The draft is ready to read." });
  assert.equal(r.kind, "chat");
  const [t] = await ok("list_comments", { id, status: "all" });
  assert.deepEqual([t.kind, t.messages[0].from], ["chat", "Tester"]);
  await refused("add_comment", { id, text: "  " }, /text is needed/);
});

test("an agent changes, deletes and brings back its own words, and never anyone else's", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Own" });
  const { thread } = await ok("add_comment", { id, text: "Is it 12?", on: { quote: "Own" } }).catch(async () => { await ok("write_doc", { id, markdown: "# Own\n" }); return ok("add_comment", { id, text: "Is it 12?", on: { quote: "Own" } }); });
  const said = async () => (await ok("list_comments", { id, status: "all" })).find((t) => t.thread === thread)?.messages.map((m) => m.text);
  await ok("edit_comment", { id, thread, text: "Is it 14?" });
  assert.deepEqual(await said(), ["Is it 14?"]);
  // nobody answered: it can go, and come back
  assert.match(await T.call("edit_comment", { id, thread, deleted: true }), /deleted: false\} brings it back/);
  assert.equal(await said(), undefined);
  await ok("edit_comment", { id, thread, deleted: false });
  assert.deepEqual(await said(), ["Is it 14?"]);
  // the person answered: their words stay, and so does what they answered
  const p = await person(id, thread, "Yes, 14."), mid = p.messages[1].id;
  await refused("edit_comment", { id, thread, deleted: true }, /others answered under this comment/, /resolve it instead/);
  await refused("edit_comment", { id, thread, message: mid, text: "No." }, /only its author/);
  await refused("edit_comment", { id, thread, message: mid, deleted: true }, /only its author/);
  await assert.rejects(other.call("edit_comment", { id, thread, text: "x" }), /nothing in thread .* was written by you \(Someone\)/);
  // its own reply goes and comes back in its place
  await ok("reply_to_comment", { id, thread, text: "Thanks." });
  await person(id, thread, "Done?");
  await T.call("edit_comment", { id, thread, deleted: true, message: (await ok("list_comments", { id, status: "all" })).find((t) => t.thread === thread).messages[2].id });
  assert.deepEqual(await said(), ["Is it 14?", "Yes, 14.", "Done?"]);
  await assert.rejects(other.call("edit_comment", { id, thread, deleted: false }), /nothing of yours to bring back/);
  await ok("edit_comment", { id, thread, deleted: false });
  assert.deepEqual(await said(), ["Is it 14?", "Yes, 14.", "Thanks.", "Done?"]);
  await refused("edit_comment", { id, thread, deleted: false }, /nothing of yours to bring back/);
  await refused("edit_comment", { id, thread }, /give text to change it, or deleted/);
  // nothing is left of it in the file once it is back
  assert.equal(JSON.parse(fs.readFileSync(path.join(S.dataDir, "artifacts", id, "comments.json"), "utf8")).removed, undefined);
});

test("a thread is resolved and opened again", async () => {
  const { id } = await ok("create_artifact", { type: "sheet", title: "R" });
  const { thread } = await ok("add_comment", { id, text: "Check", on: { cell: "A1" } });
  const state = async () => (await ok("list_comments", { id, status: "all" }))[0].status;
  assert.match(await T.call("resolve_comment", { id, thread }), /^Resolved/);
  assert.equal(await state(), "resolved");
  assert.match(await T.call("resolve_comment", { id, thread, resolved: false }), /^Opened .* again/);
  assert.equal(await state(), "asked");      // (the agent opened it: the user's turn)
});

test("the trash: what is in it, and back out of it, with no way to delete for good", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Old plan" });
  await ok("write_doc", { id, markdown: "Keep me.\n" });
  assert.match(await T.call("delete_artifact", { id }), new RegExp(`restore_artifact \\{id: "${id}"\\}`));
  await refused("get_doc", { id }, /no artifact/);
  assert.ok((await ok("restore_artifact", {})).some((x) => x.id === id && x.title === "Old plan"));
  assert.equal((await ok("restore_artifact", { id })).id, id);
  assert.match(await T.call("get_doc", { id }), /Keep me\./);
  await refused("restore_artifact", { id }, /isn't in the trash: it's on the home page/);
  await refused("restore_artifact", { id: "nope" }, /nothing in the trash has the id nope/);
  assert.ok(!T.list.some((t) => /purge|for_good|empty_trash/.test(t.name)));
});

test("words are found across blocks, spaces and all", () => {
  const b = parseDoc("# A title\n\nOne two.\n\n- three four\n- five\n");
  assert.deepEqual(placesOf(b, "two. three"), [[1, 4, 2, 5]]);
  assert.deepEqual(placesOf(b, "A title"), [[0, 0, 0, 7]]);
  assert.deepEqual(placesOf(b, "six"), []);
});

test("small things around an artifact: what it was called, a folder back with what was in it, only the language of a code file, another type's tool", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "One" });
  assert.equal((await ok("rename_artifact", { id, title: "Two" })).was, "One");
  const f = await ok("edit_folder", { action: "create", name: "Trips", artifacts: [id] });
  assert.equal((await ok("organize_artifact", { id, pinned: true })).was.pinned, false);
  const said = await T.call("edit_folder", { action: "delete", folder: f.id });
  await ok("edit_folder", JSON.parse(/To undo: edit_folder (\{.*\})\.$/.exec(said)[1]));
  assert.equal((await ok("list_folders", {})).find((x) => x.name === "Trips").renders, 1);
  const c = await ok("create_code", { kind: "code", language: "text", title: "x", code: "a = 1\n" });
  const w = await ok("write_code", { id: c.id, language: "python" });
  assert.deepEqual([w.language, w.lines], ["python", 1]);
  await refused("write_code", { id: c.id }, /code is needed/);
  await refused("get_doc", { id: c.id }, /is a code render; this tool works on docs. get_code reads it/);
  const d = await ok("create_artifact", { type: "dashboard", title: "x" });
  await refused("get_canvas", { id: d.id }, /is a dashboard; .*get_dashboard reads it/);
});

// ---------- the same from a shell

const ROOT = path.resolve(import.meta.dirname, "..");
const cli = (...args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Shell" } });
  let out = "", err = "";
  p.stdout.on("data", (d) => { out += d; });
  p.stderr.on("data", (d) => { err += d; });
  p.on("close", (code) => resolve({ out, err, code }));
});

test("the shell: a comment put, changed, deleted and brought back, a thread opened again, and the trash", async () => {
  const { id } = await ok("create_artifact", { type: "doc", title: "Shell" });
  await ok("write_doc", { id, markdown: "We ship in May.\n" });
  const { thread } = JSON.parse((await cli("comment", id, "Sure?", "--on", JSON.stringify({ quote: "in May" }))).out);
  const now = async () => (await ok("list_comments", { id, status: "all" })).find((t) => t.thread === thread);
  assert.equal((await now()).messages[0].text, "Sure?");
  await cli("comment-edit", id, thread, "Is May right?");
  assert.equal((await now()).messages[0].text, "Is May right?");
  await cli("resolve", id, thread);
  assert.equal((await now()).status, "resolved");
  await cli("resolve", id, thread, "--open");
  assert.notEqual((await now()).status, "resolved");
  await cli("comment-edit", id, thread, "--delete");
  assert.equal(await now().catch(() => undefined), undefined);
  await cli("comment-edit", id, thread, "--undelete");
  assert.equal((await now()).messages[0].text, "Is May right?");
  await cli("rm", id);
  assert.match((await cli("trash")).out, new RegExp(id));
  assert.match((await cli("trash", id)).out, /Shell/);
  assert.equal((await ok("get_artifact", { id })).title, "Shell");
  assert.notEqual((await cli("trash", "nope")).code, 0);
});
