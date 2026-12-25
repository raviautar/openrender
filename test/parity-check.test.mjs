// Where features built apart meet: undo, copies, versions, search and Turn into on what the others added.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, collectEvents, ROOT } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";
import { contentHash } from "../lib/base.mjs";

let S, clock = Date.now();
before(async () => { S = await startServer({ watch: false, browser: null, versionClock: () => clock }); });
after(async () => { await S.stop().catch(() => {}); });

async function j(method, p, body) {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
async function ok(method, p, body) { const r = await j(method, p, body); assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(r.v).slice(0, 400)}`); return r.v; }
const AG = { as: "agent", name: "Claude" };
const make = async (type, more = {}) => { const a = await ok("POST", "/api/artifacts", { type, title: `T ${type}`, ...more }); clock += 10 * 60000; return { id: a.id, at: `/api/artifacts/${a.id}` }; };
const undo = (A, c = "latest", body = {}) => j("POST", `${A.at}/agent/changes/${c}/undo`, body);
const changes = async (A) => (await ok("GET", `${A.at}/agent`)).changes;
const file = (A, rel) => { try { return fs.readFileSync(path.join(S.app.store.rootOf(A.id), rel), "utf8"); } catch { return null; } };
const turn = async (A, to) => { const r = await ok("POST", `${A.at}/turn-into`, { to }); return { id: r.id, at: `/api/artifacts/${r.id}`, left: r.left }; };
const docText = async (A) => (await ok("GET", `${A.at}/doc/tabs/t1`)).markdown;
const deck = async (A) => { const d = (await ok("GET", `${A.at}/deck`)).deck; return d.slides.map((s) => ({ html: file(A, `project/${s.file}`), notes: s.notes || "", skip: !!s.skip })); };
const find = async (q) => (await ok("GET", `/api/search?q=${encodeURIComponent(q)}`)).results.flatMap((r) => r.hits.map((h) => ({ id: r.id, text: h.text })));

// ---------- undo

test("undo of an agent's new tab: a tab the person added stays without a question, and the next tab gets an id of its own", async () => {
  const A = await make("doc");
  await ok("POST", `${A.at}/doc/tabs`, { title: "Theirs", ...AG });
  await ok("PUT", `${A.at}/doc/tabs/t2`, { markdown: "The agent's words.\n", ...AG });
  clock += 120000;
  await ok("POST", `${A.at}/doc/tabs`, { title: "Mine" });
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.deepEqual((await ok("GET", `${A.at}/doc`)).tabs.map((t) => t.title), ["Tab 1", "Mine"]);
});

test("a tab's id isn't given out again after an undo, and Put back brings the agent's tab back", async () => {
  const A = await make("doc");
  await ok("POST", `${A.at}/doc/tabs`, { title: "Theirs", ...AG });
  await ok("PUT", `${A.at}/doc/tabs/t2`, { markdown: "The agent's words.\n", ...AG });
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  clock += 120000;
  const mine = await ok("POST", `${A.at}/doc/tabs`, { title: "Mine" });
  assert.notEqual(mine.tab ?? mine.id, "t2");
  assert.ok(!(await ok("GET", `${A.at}/doc`)).tabs.some((t) => t.id === "t2"));
  const back = await undo(A, r.v.change);
  assert.equal(back.status, 200, JSON.stringify(back.v));
  assert.ok(!back.v.unchanged);
  assert.equal((await ok("GET", `${A.at}/doc/tabs/t2`)).markdown, "The agent's words.\n");
  assert.deepEqual((await ok("GET", `${A.at}/doc`)).tabs.map((t) => t.title).sort(), ["Mine", "Tab 1", "Theirs"]);
});

test("a code render the person made another language since: the agent's line goes back where the code is now", async () => {
  const A = await make("code", { kind: "code", language: "python" });
  const code = () => ok("GET", `${A.at}/code`);
  await ok("PUT", `${A.at}/code`, { text: "a = 1\nb = 2\n", base: (await code()).hash });
  clock += 120000;
  await ok("POST", `${A.at}/code/edits`, { edits: [{ find: "a = 1", replace: "a = 'agent'" }], base: (await code()).hash, ...AG });
  const old = (await code()).file;
  clock += 120000;
  await ok("PUT", `${A.at}/code`, { language: "javascript", base: (await code()).hash });
  assert.notEqual((await code()).file, old);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal((await code()).text, "a = 1\nb = 2\n");
  assert.equal(file(A, `project/${old}`), null, "no second file beside it");
});

test("undo of an agent's tweaks, and a version restored without them: they go, and an open page is told", async () => {
  const tweak = { tweaks: [{ id: "c", label: "Colour", type: "color", value: "#ff0000" }] };
  for (const how of ["undo", "restore"]) {
    const A = await make("design");
    await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "note.add", note: { x: 0, y: 0, text: "x" } }] });
    const v = (await ok("GET", `${A.at}/versions`))[0].id;
    clock += 120000;
    await ok("PUT", `${A.at}/tweaks`, { ...tweak, ...AG });
    const heard = await collectEvents(S.url, (evts) => evts.some((e) => e.id === A.id && e.path === "project/tweaks.json"), 3000);
    if (how === "undo") { const r = await undo(A); assert.equal(r.status, 200, JSON.stringify(r.v)); } else {
      const r = await ok("POST", `${A.at}/versions/${v}/restore`);
      assert.deepEqual(r.removed, ["project/tweaks.json"]);
    }
    assert.deepEqual((await ok("GET", `${A.at}/tweaks`)).tweaks, [], how);
    assert.ok((await heard.events).some((e) => e.id === A.id && e.path === "project/tweaks.json"), how);
  }
});

// ---------- copies and search

test("a copy of a dashboard has the shared rows, nobody's own; search finds nobody's own either", async () => {
  const A = await make("data");
  await ok("POST", `${A.at}/dash/rows`, { op: "set", path: "data/shared/one", data: { text: "sharedquokka" } });
  await ok("POST", `${A.at}/dash/rows`, { op: "set", path: "data/users/me/notes/one", data: { text: "privatequokka" } });
  await ok("POST", `${A.at}/dash/rows`, { op: "set", path: "data/users/me/notes/two", data: { text: "annasquokka" }, as: "agent", name: "Anna" });
  const C = await ok("POST", `${A.at}/duplicate`);
  assert.equal(fs.existsSync(path.join(S.app.store.rootOf(C.id), "project/rows/data/users")), false);
  assert.match(file(C, "project/rows/data/shared/one.json"), /sharedquokka/);
  assert.ok((await find("sharedquokka")).length >= 1);
  assert.deepEqual(await find("privatequokka"), []);
  assert.deepEqual(await find("annasquokka"), []);
});

test("a copy of a design keeps its cover and starts no timer", async () => {
  const A = await make("design");
  await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "board.add", file: "One.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 844 }, html: "<p>One</p>" }, { op: "board.add", file: "Two.dc.html", entry: { page: "p1", x: 500, y: 0, w: 390, h: 844 }, html: "<p>Two</p>" }] });
  await ok("PATCH", A.at, { thumbnail: "Two.dc.html" });
  await ok("POST", `${A.at}/timer`, { action: "set", ms: 300000 });
  await ok("POST", `${A.at}/timer`, { action: "start" });
  const C = await ok("POST", `${A.at}/duplicate`);
  assert.equal(S.app.store.get(C.id).thumbnail, "Two.dc.html");
  assert.equal(file(C, "timer.json"), null);
});

test("search reads a page that holds a big picture, and an SVG's words as they read", async () => {
  const A = await make("code", { kind: "html" });
  const png = "A".repeat(2.3 * 1048576);
  await ok("PUT", `${A.at}/code`, { text: `<!doctype html><img src="data:image/png;base64,${png}"><p>Wombatpage words</p>`, base: (await ok("GET", `${A.at}/code`)).hash });
  assert.equal((await find("wombatpage")).length, 1);
  const B = await make("code", { kind: "svg" });
  await ok("PUT", `${B.at}/code`, { text: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><text>Tomwombat &amp; Co</text></svg>`, base: (await ok("GET", `${B.at}/code`)).hash });
  assert.equal((await find("tomwombat"))[0].text, "Tomwombat & Co");
});

// ---------- Turn into: nothing goes missing without a word

test("a whiteboard's table, page card and video with arrows to them keep their words in the doc and on the slides; votes are told on a text and a table", async () => {
  const A = await make("whiteboard");
  await ok("POST", `${A.at}/board/ops`, { ops: [
    { op: "page.add", page: { id: "p2", name: "Budget page" } },
    { op: "item.add", id: "s", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Costs" } },
    { op: "item.add", id: "t", item: { kind: "table", x: 400, y: 0, w: 400, h: 120, rows: [["Place", "Price"], ["Harbour", "180"]] } },
    { op: "item.add", id: "g", item: { kind: "pagecard", x: 400, y: 300, w: 240, h: 160, target: "p2" } },
    { op: "item.add", id: "c1", item: { kind: "connector", from: { item: "s" }, to: { item: "t" } } },
    { op: "item.add", id: "c2", item: { kind: "connector", from: { item: "s" }, to: { item: "g" } } },
    { op: "item.add", id: "w", item: { kind: "text", x: 0, y: 900, w: 400, text: "A plain line to vote on" } },
    { op: "item.add", id: "v1", item: { kind: "sticker", x: 20, y: 905, size: 20, name: "heart" } },
    { op: "item.add", id: "v2", item: { kind: "sticker", x: 500, y: 40, size: 20, name: "star" } },
  ] });
  const md = await docText(await turn(A, "doc"));
  for (const w of [/\| Harbour \| 180 \|/, /Budget page/, /1 heart/, /1 star/]) assert.match(md, w);
  assert.doesNotMatch(md, /an empty shape/);
  const slides = (await deck(await turn(A, "slides"))).map((s) => s.html + s.notes).join("\n");
  for (const w of [/Harbour/, /180/, /Budget page/, /1 heart/, /1 star/]) assert.match(slides, w);
  assert.doesNotMatch(slides, /an empty shape/);
});

test("slides into a design: the notes are stickies under their boards, rows make room for them, a skipped slide says so", async () => {
  const A = await make("slides");
  const ops = Array.from({ length: 5 }, (_, i) => ({ op: "slide.add", html: `<div><h1>Number ${i + 1}</h1></div>`, ...(i === 0 ? { notes: "Say this.\n\n" + "A long sentence to say out loud. ".repeat(40) } : {}), ...(i === 4 ? { skip: true, notes: "Kept back" } : {}) }));
  const first = (await ok("GET", `${A.at}/deck`)).deck.slides.map((s) => ({ op: "slide.remove", slide: s.id }));
  await ok("POST", `${A.at}/deck/ops`, { ops: [...ops, ...first] });
  const { canvas } = await ok("GET", `${(await turn(A, "design")).at}/canvas`);
  const notes = Object.values(canvas.notes), b = (n) => canvas.boards[`Slide-${n}.dc.html`];
  assert.equal(notes.length, 2);
  const one = notes.find((n) => /Say this/.test(n.text));
  assert.ok(one.y > b(1).y + b(1).h && one.x === b(1).x);
  assert.ok(b(5).y > one.y + 100, "the next row starts under the notes");
  assert.match(b(5).title, /\(skipped\)/);
  assert.ok(notes.some((n) => n.text === "Kept back"));
});

test("a doc into slides: footnotes on the title and beside a picture are in the notes, a toggle's chart is drawn, a picture inside a line is named", async () => {
  const A = await make("doc");
  const long = "Long footnote words, " + "and more of them ".repeat(15) + "to the very end.";
  fs.mkdirSync(path.join(S.app.store.rootOf(A.id), "assets"), { recursive: true });
  fs.writeFileSync(path.join(S.app.store.rootOf(A.id), "assets", "p.png"), Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  await ok("PUT", `${A.at}/doc/tabs/t1`, { markdown: `# Plan\n\nThe first line.[^a]\n\n## Beside\n\nA short text.[^b]\n\n![Big](assets/p.png)\n\n## Long\n\nOne more.[^c]\n\nWith a ![](assets/p.png) inside.\n\n## Folded\n\n<details><summary>Open me</summary>\n\n\`\`\`chart\ntype: bar\ntitle: Foldedchart\n\nQuarter,2025\nQ1,12\nQ2,15\n\`\`\`\n\n</details>\n\n[^a]: The title's footnote.\n[^b]: The footnote beside.\n[^c]: ${long}\n` });
  const T = await turn(A, "slides"), all = await deck(T), words = all.map((s) => s.html + "\n" + s.notes).join("\n");
  for (const w of ["The title's footnote.", "The footnote beside.", "to the very end."]) assert.ok(words.includes(w) || words.includes(w.replace("'", "&#39;")), w);
  assert.ok(all.some((s) => /<svg[\s\S]*Foldedchart/.test(s.html)), "the chart in the toggle is drawn");
  assert.ok(T.left.some((x) => /picture inside a line/.test(x)), JSON.stringify(T.left));
});

test("slides into a doc: code keeps its lines", async () => {
  const A = await make("slides");
  await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.add", html: "<div><h1>Code</h1><pre>def f(x):\n    return x &lt; 1\n\nprint(f(2))</pre></div>" }] });
  assert.match(await docText(await turn(A, "doc")), /```\ndef f\(x\):\n    return x < 1\n\nprint\(f\(2\)\)\n```/);
});

test("a dashboard made from a sheet still reads it after its tab is renamed", async () => {
  const A = await make("sheet");
  await ok("POST", `${A.at}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Sales"], ["Jan", 10], ["Feb", 20], ["Mar", 30]] }] });
  const T = await turn(A, "data");
  const name = (await ok("GET", `${A.at}/sheet`)).book.sheets[0].name;
  await ok("POST", `${A.at}/sheet/ops`, { ops: [{ op: "sheet.rename", sheet: name, name: "Renamed" }] });
  const sets = Object.keys((await ok("GET", `${T.at}/dash`)).datasets);
  assert.ok(sets.length);
  for (const d of sets) {
    const r = await ok("GET", `${T.at}/dash/source/${d}`);
    assert.ok(r.rows?.length, JSON.stringify(r).slice(0, 300));
  }
});

test("a title cut where an emoji stands keeps whole letters, and a code render is called by its name", async () => {
  const A = await make("doc");
  await ok("PATCH", A.at, { title: "x".repeat(178) + "🎉" + "y".repeat(10) });
  await ok("PUT", `${A.at}/doc/tabs/t1`, { markdown: "Some words.\n" });
  const T = await turn(A, "slides"), title = S.app.store.get(T.id).title;
  assert.ok(title.isWellFormed ? title.isWellFormed() : encodeURIComponent(title));
  const B = await make("code", { kind: "html" });
  assert.match((await j("POST", `${B.at}/turn-into`, { to: "doc" })).v.error, /^A code render can't be turned into/);
});

// ---------- the agent's tools

const mcp = (name) => {
  const session = `session-of-${name}`;
  const client = { base: S.url, call: async (m, p, b) => {
    const r = await fetch(S.url + p, { method: m, headers: { ...(b ? { "content-type": "application/json" } : {}), "x-openrender-session": session }, body: b ? JSON.stringify(b) : undefined });
    const v = await r.json();
    if (!r.ok) throw new Error(v.error);
    return v;
  } };
  return makeTools({ client, link: (p) => S.url + p, agent: () => "Claude" });
};
const cli = (args, stdin = "") => new Promise((done) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin/openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url } });
  let out = "", err = "";
  p.stdout.on("data", (d) => { out += d; }); p.stderr.on("data", (d) => { err += d; });
  p.on("close", (code) => done({ code, out, err }));
  p.stdin.end(stdin);
});

test("an agent can't write over saved data the person changed since, or that it never read; a render's own code writes as before", async () => {
  const A = await make("code", { kind: "html" }), T = mcp("one");
  const at = `${A.at}/runtime/storage`, value = async () => (await ok("GET", `${at}?key=todos`)).value;
  const set = (v) => T.call("set_render_storage", { id: A.id, entries: { todos: v } });
  await set("[1]");
  await set("[1,2]");
  await ok("PUT", at, { key: "todos", value: "mine, newer" });
  await assert.rejects(set("[1,2,3]"), /changed since you read it.*render_storage \{key\}/);
  await assert.rejects(set(null), /changed since you read it/);
  assert.equal(await value(), "mine, newer");
  await assert.rejects(mcp("two").call("set_render_storage", { id: A.id, entries: { todos: "x" } }), /haven't read/);
  assert.equal(await T.call("get_render_storage", { id: A.id, key: "todos" }), "mine, newer");
  await set("mine, newer, and 3");
  assert.equal(await value(), "mine, newer, and 3");

  const no = await cli(["storage-set", A.id, "todos"], "blind");
  assert.notEqual(no.code, 0);
  assert.match(no.err, /holds something already/);
  assert.notEqual((await cli(["storage-set", A.id, "todos", "--force"], "")).code, 0, "nothing on stdin empties nothing");
  assert.equal(await value(), "mine, newer, and 3");
  const b = /base ([^\s:)]+)/.exec((await cli(["storage", A.id, "todos"])).err)[1];
  assert.equal((await cli(["storage-set", A.id, "todos", "--base", b], "by hand")).code, 0);
  assert.equal(await value(), "by hand");
});

test("code-write with nothing on stdin empties nothing; an agent that came back is told where its change is; a sheet turns into a dashboard by that name", async () => {
  const A = await make("code", { kind: "html" });
  await ok("PUT", `${A.at}/code`, { text: "<p>Words</p>", base: (await ok("GET", `${A.at}/code`)).hash });
  const hash = (await ok("GET", `${A.at}/code`)).hash;
  assert.notEqual((await cli(["code-write", A.id, "--base", hash], "")).code, 0);
  assert.equal((await ok("GET", `${A.at}/code`)).text, "<p>Words</p>");

  const D = await make("doc");
  await ok("PUT", `${D.at}/doc/tabs/t1`, { markdown: "One.\n" });
  await mcp("one").call("edit_doc", { id: D.id, edits: [{ find: "One.", replace: "Two." }] });
  await assert.rejects(mcp("two").call("undo_change", { id: D.id }), /since (it|you) connected\. (Its|Your|The) last .*: .*undo_change with change: "/);

  const B = await make("sheet");
  await ok("POST", `${B.at}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Sales"], ["Jan", 10], ["Feb", 20]] }] });
  assert.equal(JSON.parse(await mcp("one").call("turn_into", { id: B.id, to: "dashboard" })).type, "data");
});

// ---------- PowerPoint in, design systems from code, and the page as sent

test("a PowerPoint deck turned into a doc or a design keeps what couldn't be drawn, and a merged cell keeps its columns", async () => {
  const r = await fetch(`${S.url}/api/artifacts/import?title=Deck`, { method: "POST", body: fs.readFileSync(path.join(ROOT, "test/fixtures/every-kind.pptx")) });
  const a = await r.json(), A = { id: a.id, at: `/api/artifacts/${a.id}` };
  assert.ok(r.status < 300, JSON.stringify(a));
  const md = await docText(await turn(A, "doc"));
  assert.match(md, /Surface chart: OpenRender has no surface chart/);
  assert.match(md, /\| North \| 12\.5 \| 14 \|/);
  const row = md.split("\n").find((l) => /^\| \**All/.test(l)).split("|").slice(1, -1).map((x) => x.replace(/\*/g, "").trim());
  assert.equal(row.length, 4);
  assert.equal(row[1], "", JSON.stringify(row));
  const D = await turn(A, "design");
  assert.match(file(D, "project/Slide-6.dc.html"), />Surface chart: OpenRender has no surface chart<\/div>/);
});

test("undoing the sync that made a design system takes its mark too, so the next sync brings everything back", async (t) => {
  const { syncFolder } = await import("../mcp/ds-sync.mjs");
  const dir = fs.mkdtempSync(path.join(path.dirname(S.dataDir), "code-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "quay-ui" }));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --accent: #3d6df2; --ink: #111827; }\n");
  const call = (m, p, b) => ok(m, p, b), sync = (more = {}) => syncFolder({ call, folder: dir, who: AG, ...more });
  const s = await sync(), A = { id: s.id, at: `/api/artifacts/${s.id}` };
  const tokens = async () => JSON.stringify(JSON.parse(file(A, "project/tokens.json")));
  assert.match(await tokens(), /3d6df2/i);
  const r = await undo(A, "latest", { overlaps: "undo" });
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal(JSON.parse(file(A, "project/design-system.json")).source, undefined);
  await sync({ id: s.id, edits: "code" });
  assert.match(await tokens(), /3d6df2/i);
});

test("the page as sent says nothing that isn't for show: skipped slides, stickies, saved rows, code", async () => {
  const words = async (A) => /<meta name="description" content="([^"]*)">/.exec(await (await fetch(`${S.url}/a/${A.id}`)).text())[1];
  const P = await make("slides");
  await ok("POST", `${P.at}/deck/ops`, { ops: [{ op: "slide.add", html: "<div><h1>HIDDEN numbers</h1></div>", skip: true, index: 0 }, { op: "slide.add", html: "<div><h1>Public title</h1></div>" }] });
  assert.match(await words(P), /Public title/);
  assert.doesNotMatch(await words(P), /HIDDEN/);
  const D = await make("design");
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "note.add", note: { x: 0, y: 0, text: "Don't send this" } }, { op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300 }, html: "<p>Welcome aboard</p>" }] });
  assert.match(await words(D), /Welcome aboard/);
  assert.doesNotMatch(await words(D), /send this/);
  const C = await make("code", { kind: "code", language: "python" });
  await ok("PUT", `${C.at}/code`, { text: "API_KEY = 'sk-test'\n", base: (await ok("GET", `${C.at}/code`)).hash });
  assert.doesNotMatch(await words(C), /sk-test/);
  assert.equal((await find("sk-test")).length, 1, "search still finds it");
});

test("a copy, an import and a render turned into another go back to how they were made, also after an edit right away", async () => {
  const W = await make("whiteboard");
  await ok("POST", `${W.at}/board/ops`, { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Blue teapot" } }] });
  const c = await ok("POST", `${W.at}/duplicate`, {}), C = { id: c.id, at: `/api/artifacts/${c.id}` };
  await ok("POST", `${C.at}/board/ops`, { ops: [{ op: "item.remove", id: "s1" }] });
  let list = await ok("GET", `${C.at}/versions`);
  assert.equal(list.length, 2);
  await ok("POST", `${C.at}/versions/${list.at(-1).id}/restore`, {});
  assert.match(JSON.stringify((await ok("GET", `${C.at}/board`)).board.items), /Blue teapot/);

  const d = await make("doc");
  await ok("PUT", `${d.at}/doc/tabs/t1`, { markdown: "Blue teapot\n" });
  const e = await ok("POST", `${d.at}/duplicate`, {}), E = { id: e.id, at: `/api/artifacts/${e.id}` };
  await ok("PUT", `${E.at}/doc/tabs/t1`, { markdown: "Red\n" });
  list = await ok("GET", `${E.at}/versions`);
  assert.equal((await ok("GET", `${E.at}/versions/${list.at(-1).id}`)).md.t1, "Blue teapot\n");

  const r = await fetch(`${S.url}/api/artifacts/import?title=Deck`, { method: "POST", body: fs.readFileSync(path.join(ROOT, "test/fixtures/every-kind.pptx")) });
  const i = await r.json(), I = { id: i.id, at: `/api/artifacts/${i.id}` };
  for (const A of [I, await turn(I, "design")]) {
    assert.equal((await ok("GET", `${A.at}/versions`)).length, 1);
    if (A === I) {
      const slide = (await ok("GET", `${A.at}/deck`)).deck.slides[0].id;
      await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.remove", slide }] });
    } else await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "board.remove", file: "Slide-1.dc.html" }] });
    assert.equal((await ok("GET", `${A.at}/versions`)).length, 2);
  }
});

// ---------- an agent's writes over something newer, and what can be taken back

test("a doc's fonts, width and a tab's name set by an agent are a change of its own that undo takes back", async () => {
  const A = await make("doc"), q = `${A.at}/doc`;
  await ok("PUT", `${q}/tabs/t1`, { markdown: "Tea\n" });
  await ok("PUT", `${q}/tabs/t1`, { markdown: "Tea, by the agent\n", ...AG });
  let { changes } = await ok("GET", `${A.at}/agent`);
  const edit = changes[0].id;
  // Another agent, so it is a change of its own.
  const other = { as: "agent", name: "Other" };
  await ok("PATCH", q, { wide: true, fonts: { body: "mono" }, ...other });
  await ok("PATCH", `${q}/tabs/t1`, { title: "Pots", ...other });
  changes = (await ok("GET", `${A.at}/agent`)).changes;
  assert.notEqual(changes[0].id, edit);
  assert.match(changes[0].summary, /page width changed/);
  assert.match(changes[0].summary, /tab renamed/);
  const r = await ok("POST", `${A.at}/agent/changes/${changes[0].id}/undo`, other);
  assert.match(r.what, /page width changed/);
  const d = await ok("GET", q);
  assert.equal(!!d.wide, false); assert.notEqual(d.fonts?.body, "mono"); assert.notEqual(d.tabs[0].title, "Pots");
  assert.equal(await docText(A), "Tea, by the agent\n", "the edit before it stays");
  // The person's own settings are nobody's change.
  await ok("PATCH", q, { wide: true });
  assert.equal((await ok("GET", `${A.at}/agent`)).changes.length, changes.length + 1, "only the undo came");
});

test("openrender dash-write doesn't write over a page or a dataset nobody read", async () => {
  const A = await make("data"), w = (writes, ...more) => cli(["dash-write", A.id, "-", ...more], JSON.stringify(writes));
  const page = (t) => [{ op: "set", path: "files/index.html", data: { text: `<p>${t}</p>` } }];
  assert.equal((await w(page("one"))).code, 0, "the page a new one starts with is nobody's");
  await ok("POST", `${A.at}/dash/write`, { writes: page("mine") });
  const no = await w(page("two"));
  assert.equal(no.code, 1);
  assert.match(no.err, /nothing was written: files\/index\.html is there already/);
  const d = JSON.parse((await cli(["dash", A.id, "--json"])).out);
  assert.match(d.files["index.html"], /mine/);
  const base = d.bases["files/index.html"];
  await ok("POST", `${A.at}/dash/write`, { writes: page("mine, later") });
  assert.equal((await w([{ ...page("two")[0], base }])).code, 1, "a base that is out of date");
  assert.equal((await w(page("three"), "--force")).code, 0);
});

test("a logo or a font in a design system isn't replaced by an agent that never saw it", async () => {
  const { ToolError } = await import("../mcp/tools.mjs");
  const client = { call: async (m, p, b, { raw = false, type } = {}) => {
    const res = await fetch(S.url + p, { method: m, headers: b == null ? {} : { "content-type": type || "application/json" }, body: b == null ? undefined : type ? b : JSON.stringify(b) });
    const buf = Buffer.from(await res.arrayBuffer());
    if (!res.ok) { const data = JSON.parse(buf); throw Object.assign(new ToolError(data.error), { status: res.status, data }); }
    return raw ? buf : JSON.parse(buf);
  } };
  const tools = makeTools({ client, link: (p) => S.url + p, agent: () => "Agent" });
  const A = await make("design-system"), png = (n) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]), at = "assets/Logos/mark.png";
  const put = (n, more = {}) => tools.call("upload_design_system_asset", { id: A.id, path: at, base64: png(n).toString("base64"), ...more });
  const here = () => fs.readFileSync(path.join(S.dataDir, "artifacts", A.id, "project", at)).at(-1);
  const says = (r) => (typeof r === "string" ? r : JSON.stringify(r));
  const refused = async (p, re) => { let r; try { r = await p; } catch (e) { r = { isError: true, e: e.message }; } assert.equal(r.isError, true, says(r)); assert.match(says(r), re); return says(r); };
  await put(1);
  await put(2);      // its own, so it may
  assert.equal(here(), 2);
  assert.ok((await fetch(`${S.url}${A.at}/ds/upload?path=${at}`, { method: "POST", body: png(3) })).ok);
  await refused(put(4), /changed since you read it/);
  assert.equal(here(), 3);
  const fresh = makeTools({ client, link: (p) => S.url + p, agent: () => "Agent" });
  const said = await refused(fresh.call("upload_design_system_asset", { id: A.id, path: at, base64: png(5).toString("base64") }), /is there already/);
  await refused(fresh.call("write_design_system", { id: A.id, files: { [at]: { base64: png(5).toString("base64") } } }), /is there already/);
  assert.equal(here(), 3);
  await fresh.call("upload_design_system_asset", { id: A.id, path: at, base64: png(5).toString("base64"), base: /base ([0-9a-f]{12})/.exec(said)[1] });
  assert.equal(here(), 5);
  // The command line the same.
  const f = path.join(S.base, "mark.png");
  fs.writeFileSync(f, png(6));
  const no = await cli(["ds-upload", A.id, f, at]);
  assert.equal(no.code, 1); assert.match(no.err, /nothing was written/);
  assert.equal((await cli(["ds-write", A.id, "-"], JSON.stringify({ [at]: { base64: png(6).toString("base64") } }))).code, 1);
  assert.equal(here(), 5);
  assert.equal((await cli(["ds-upload", A.id, f, at, "--force"])).code, 0);
  assert.equal(here(), 6);
});

test("an artboard or a slide the person changed since the agent read it isn't removed", async () => {
  const D = await make("design");
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 0, y: 0, w: 390, h: 300 }, html: "<p>One</p>" }] });
  const base = contentHash(file(D, "project/A.dc.html"));
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "board.html", file: "A.dc.html", html: "<p>Mine</p>" }] });
  const no = await j("POST", `${D.at}/canvas/ops`, { ops: [{ op: "board.remove", file: "A.dc.html", base }], ...AG });
  assert.equal(no.status, 409, JSON.stringify(no.v));
  assert.match(file(D, "project/A.dc.html"), /Mine/);
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "board.remove", file: "A.dc.html", base: contentHash(file(D, "project/A.dc.html")) }], ...AG });
  assert.equal(file(D, "project/A.dc.html"), null);
  const P = await make("slides");
  await ok("POST", `${P.at}/deck/ops`, { ops: [{ op: "slide.add", html: "<div><h1>One</h1></div>" }] });
  const s = (await ok("GET", `${P.at}/deck`)).deck.slides.at(-1), was = contentHash(file(P, `project/${s.file}`));
  await ok("POST", `${P.at}/deck/ops`, { ops: [{ op: "slide.html", slide: s.id, html: "<div><h1>Mine</h1></div>" }] });
  assert.equal((await j("POST", `${P.at}/deck/ops`, { ops: [{ op: "slide.remove", slide: s.id, base: was }], ...AG })).status, 409);
  assert.match(file(P, `project/${s.file}`), /Mine/);
});

test("a base counts however the op names its slide, and words in a set are the slide's notes", async () => {
  const P = await make("slides");
  await ok("POST", `${P.at}/deck/ops`, { ops: [{ op: "slide.add", html: "<div><h1>One</h1></div><aside>Old words</aside>", notes: "Old words" }] });
  const s = (await ok("GET", `${P.at}/deck`)).deck.slides.at(-1), was = contentHash(file(P, `project/${s.file}`)), notes = contentHash(s.notes);
  await ok("POST", `${P.at}/deck/ops`, { ops: [{ op: "slide.html", slide: s.id, html: "<div><h1>Mine</h1></div>" }, { op: "slide.update", slide: s.id, notes: "My words" }] });
  const refused = async (op) => assert.equal((await j("POST", `${P.at}/deck/ops`, { ops: [op], ...AG })).status, 409, JSON.stringify(op));
  await refused({ op: "slide.remove", id: s.id, base: was });
  await refused({ op: "slide.html", id: s.id, html: "<p>Theirs</p>", base: was });
  await refused({ op: "slide.update", id: s.id, set: { notes: "Theirs", notesBase: notes } });
  assert.match(file(P, `project/${s.file}`), /Mine/);
  assert.equal((await deck(P)).at(-1).notes, "My words");
});

test("a design system's file deleted by its path is in a version, and a file that has no place there is refused", async () => {
  const A = await make("design-system"), at = `${A.at}/files/project/assets/Logos/m.svg`, svg = '<svg xmlns="http://www.w3.org/2000/svg"><path d="M1 2"/></svg>';
  const put = (p, body) => fetch(S.url + p, { method: "PUT", body });
  assert.equal((await put(at, svg)).status, 200);
  const r = await fetch(S.url + at, { method: "DELETE" });      // the same person, the same minute
  assert.equal(r.status, 200);
  assert.equal(file(A, "project/assets/Logos/m.svg"), null);
  const list = await ok("GET", `${A.at}/versions`), with_ = [];
  for (const v of list) { await ok("POST", `${A.at}/versions/${v.id}/restore`, {}); if (file(A, "project/assets/Logos/m.svg")) with_.push(v.id); }
  assert.ok(with_.length, "a version still has the logo");
  const no = await put(`${A.at}/files/project/SKILL.md`, "# Mine");
  assert.equal(no.status, 400);
  assert.match((await no.json()).error, /the type.s own file/);
  assert.equal(file(A, "project/SKILL.md"), null);
  // a file that can be kept with a remark is kept, and its answer is the base of the next write
  const js = await put(`${A.at}/files/project/components/bundle.js`, "var a = '</script>';");
  assert.equal(js.status, 200, "kept, with a remark");
  const idx = `${A.at}/files/project/design-system.json`, was = await (await fetch(S.url + idx)).json();
  const one = await (await put(idx, JSON.stringify({ ...was, title: "Two" }))).json();
  assert.equal((await put(`${idx}?base=${one.hash}`, JSON.stringify({ ...was, title: "Three" }))).status, 200);
});

test("undo of an agent's change of kind asks about the kind, not the same text twice", async () => {
  const A = await make("code", { kind: "html" }), text = "<p>Tea</p>\n";
  const hash = async () => (await ok("GET", `${A.at}/code`)).hash;
  await ok("PUT", `${A.at}/code`, { text, base: await hash() });
  clock += 120000;
  await ok("PUT", `${A.at}/code`, { text, kind: "code", language: "python", base: await hash(), ...AG });
  clock += 120000;
  await ok("PUT", `${A.at}/code`, { text: "<p>Mine</p>\n", base: await hash() });
  const r = await undo(A);
  assert.equal(r.status, 409, JSON.stringify(r.v));
  const o = r.v.overlaps[0];
  assert.match(o.label, /change from Web page to Code file \(Python\)/);
  assert.equal(o.before, "Web page"); assert.equal(o.agent, "Code file (Python)"); assert.match(o.now, /Mine/);
});

test("a comment's pin stays where its artboard or sticky was when an undo or an old version takes that away", async () => {
  const D = await make("design");
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "note.add", note: { x: 0, y: 0, text: "Keep" } }] });
  clock += 120000;
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 100, y: 100, w: 390, h: 300 }, html: "<p>One</p>" }], ...AG });
  const t = await ok("POST", `${D.at}/comments`, { anchor: { board: "A.dc.html", x: 10, y: 20, cx: 110, cy: 120 }, page: "p1", text: "Here" });
  clock += 120000;
  await ok("POST", `${D.at}/canvas/ops`, { ops: [{ op: "board.update", file: "A.dc.html", set: { x: 900, y: 500 } }] });
  const pin = async () => (await ok("GET", `${D.at}/comments`)).threads.find((x) => x.id === t.id).anchor;
  const list = await ok("GET", `${D.at}/versions`);
  await ok("POST", `${D.at}/versions/${list.at(-1).id}/restore`, {});
  let an = await pin();
  assert.deepEqual([an.cx, an.cy], [910, 520]);
  // An undo the same, on a whiteboard.
  const W = await make("whiteboard");
  await ok("POST", `${W.at}/board/ops`, { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Tea" } }], ...AG });
  const c = await ok("POST", `${W.at}/comments`, { anchor: { item: "s1", x: 5, y: 5, cx: 5, cy: 5 }, text: "Here" });
  clock += 120000;
  await ok("POST", `${W.at}/board/ops`, { ops: [{ op: "item.update", id: "s1", set: { x: 300, y: 400 } }] });
  const r = await undo(W, "latest", { overlaps: "undo" });
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal((await ok("GET", `${W.at}/board`)).board.items.s1, undefined);
  an = (await ok("GET", `${W.at}/comments`)).threads.find((x) => x.id === c.id).anchor;
  assert.deepEqual([an.cx, an.cy], [305, 405]);
});

test("an old version of a doc shows its picture as it was, and restoring it brings that picture back", async () => {
  const A = await make("doc"), png = (n) => Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
  const put = (n) => fetch(`${S.url}${A.at}/files/assets/cat.png`, { method: "PUT", body: png(n) }).then((r) => assert.ok(r.ok));
  const now = () => fs.readFileSync(path.join(S.app.store.rootOf(A.id), "assets/cat.png")).at(-1);
  await put(1);
  await ok("PUT", `${A.at}/doc/tabs/t1`, { markdown: "![A cat](assets/cat.png)\n" });
  await new Promise((r) => setTimeout(r, 5));
  await put(2);
  const first = (await ok("GET", `${A.at}/doc/versions`))[0];
  assert.equal((await ok("GET", `${A.at}/doc/versions/${first.id}`)).pictures, undefined, "the current one shows what is there");
  await ok("POST", `${A.at}/doc/versions/${first.id}/restore`, {});
  assert.equal(now(), 2, "the current one put back changes no picture");
  const v = await ok("GET", `${A.at}/doc/versions/${first.id}`);
  assert.ok(v.pictures["assets/cat.png"]);
  const r = await fetch(`${S.url}${A.at}/doc/versions/${first.id}/picture?path=assets/cat.png`);
  assert.equal(r.headers.get("content-type"), "image/png");
  assert.equal(Buffer.from(await r.arrayBuffer()).at(-1), 1);
  assert.equal((await fetch(`${S.url}${A.at}/doc/versions/${first.id}/picture?path=doc.json`)).status, 404);
  await ok("POST", `${A.at}/doc/versions/${first.id}/restore`, {});
  assert.equal(now(), 1);
});

test("a design system's file written by its path: tokens.css follows, and it is a version", async () => {
  const A = await make("design-system"), q = `${A.at}/files/project/tokens.json`;
  const before = (await ok("GET", `${A.at}/ds/versions`)).length;
  const t = JSON.parse(file(A, "project/tokens.json"));
  t.color.tokens.push({ name: "accent", value: "#3d6df2" });
  const r = await fetch(S.url + q, { method: "PUT", body: JSON.stringify(t) });
  assert.ok(r.ok);
  assert.equal((await r.json()).hash, contentHash(file(A, "project/tokens.json")));
  assert.match(file(A, "project/tokens.css"), /#3d6df2/i);
  assert.ok((await ok("GET", `${A.at}/ds/versions`)).length > before);
  const stale = await fetch(`${S.url}${q}?base=000000000000`, { method: "PUT", body: "{}" });
  assert.equal(stale.status, 409);
  assert.ok((await fetch(`${S.url}${A.at}/files/project/notes.md`, { method: "PUT", body: "# Notes\n" })).ok);
  assert.ok((await fetch(`${S.url}${A.at}/files/project/notes.md`, { method: "DELETE" })).ok);
  assert.equal(file(A, "project/notes.md"), null);
});

test("a copy of a synced design system says nothing of the code folder, and the next sync goes to the original", async (t) => {
  const { syncFolder } = await import("../mcp/ds-sync.mjs");
  const dir = fs.mkdtempSync(path.join(path.dirname(S.dataDir), "code-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --accent: #3d6df2; }\n");
  const s = await syncFolder({ call: (m, p, b) => ok(m, p, b), folder: dir, who: AG });
  const c = await ok("POST", `/api/artifacts/${s.id}/duplicate`, {});
  assert.equal(JSON.parse(file(c, "project/design-system.json")).source, undefined);
  assert.ok(JSON.parse(file(s, "project/design-system.json")).source);
  // The original deleted: the sync makes a new one and leaves the copy alone.
  await ok("DELETE", `/api/artifacts/${s.id}`);
  const again = await syncFolder({ call: (m, p, b) => ok(m, p, b), folder: dir, who: AG });
  assert.notEqual(again.id, c.id);
});

test("a design imported with its design system: that system isn't synced from the code folder of the first", async (t) => {
  const { syncFolder } = await import("../mcp/ds-sync.mjs");
  const dir = fs.mkdtempSync(path.join(path.dirname(S.dataDir), "code-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, "tokens.css"), ":root { --accent: #3d6df2; }\n");
  const s = await syncFolder({ call: (m, p, b) => ok(m, p, b), folder: dir, who: AG });
  const D = await make("design", { designSystem: s.id });
  const zip = Buffer.from(await (await fetch(`${S.url}${D.at}/export?format=source`)).arrayBuffer());
  await ok("DELETE", `/api/artifacts/${s.id}`);
  const r = await fetch(`${S.url}/api/artifacts/import`, { method: "POST", body: zip }), v = await r.json();
  assert.ok(r.ok, JSON.stringify(v));
  assert.ok(v.designSystem && v.designSystem !== s.id);
  const index = JSON.parse(file({ id: v.designSystem }, "project/design-system.json"));
  assert.equal(index.source, undefined);
  assert.match(file({ id: v.designSystem }, "project/tokens.json"), /3d6df2/i);
});
