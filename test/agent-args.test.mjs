// What agents really send: other names for an argument, numbers and lists as text, one edit where a list goes, words
// for a placeholder a layout doesn't have. What has one plain meaning is done; the rest is refused before anything
// happens, saying everything that is wrong at once. Nothing is dropped without a word.

import { test, before, after } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError, TOOLS } from "../mcp/tools.mjs";
import { readArgs, nearest } from "../mcp/args.mjs";
import { gaveOut } from "../mcp/local-file.mjs";
import { layoutHtml } from "../viewer/slide-layouts.js";

let S, T, C;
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
  C = client;
});
after(async () => { await S.stop(); });

const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const refused = (name, args, ...res) => assert.rejects(T.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); for (const re of res) assert.match(e.message, re); return true; });
const def = (name) => TOOLS.find((t) => t.name === name);

test("another name for an argument is taken as meant when it can mean only one", async () => {
  const d = await ok("create_artifact", { type: "doc", name: "Trip plan" });
  assert.equal(d.title, "Trip plan");
  await ok("write_doc", { artifact_id: d.id, content: "# Trip\n\nLunch at noon.\n" });
  assert.match(await ok("get_doc", { docId: d.id }), /Lunch at noon/);
  // one edit, where a list of edits goes; a list as its JSON text
  await ok("edit_doc", { id: d.id, find: "noon", replace: "one" });
  await ok("edit_doc", { id: d.id, edits: JSON.stringify([{ find: "Lunch", replace: "Dinner" }]) });
  await ok("edit_doc", { id: d.id, edits: { append: "Bring a coat." } });
  assert.match(await ok("get_doc", { id: d.id }), /Dinner at one\.[\s\S]*Bring a coat/);
  const s = await ok("create_artifact", { type: "sheet" });
  await ok("set_cells", { id: s.id, range: "B2:C2", rows: [["a", 1]] });
  assert.match(await ok("get_sheet", { id: s.id }), /2 \|\s+\| a \| 1/);
  const b = await ok("create_artifact", { type: "design" });
  const bd = await ok("add_board", { id: b.id, name: "Home", html: "<h1>Hi</h1>", width: "390", height: "844px" });
  assert.deepEqual([bd.w, bd.h], [390, 844]);
});

test("an argument nobody knows is refused before anything happens, with every problem and what the tool takes", async () => {
  const before = (await ok("list_artifacts", {})).length;
  await refused("create_artifact", { type: "doc", colour: "red", langauge: "nl" }, /^Nothing was done: colour is not an argument; langauge is not an argument \(did you mean language\?\)/, /create_artifact takes type \(needed\), title/);
  await refused("create_artifact", { type: "doc", title: "A", name: "B" }, /both title and name were given/);
  await refused("add_board", { id: "x", nme: "Home", html: "<p>x</p>" }, /nme is not an argument \(did you mean name\?\); name is needed/);
  await refused("set_cells", { id: "x", at: "A1", values: 5 }, /values is a list/);
  assert.equal((await ok("list_artifacts", {})).length, before);
});

test("null still means what each tool makes of it, and a well-formed call is untouched", () => {
  assert.deepEqual(readArgs(def("format_cells"), { id: "a", range: "A1", fill: null, type: null }, ToolError), { id: "a", range: "A1", fill: null, type: null });
  assert.deepEqual(readArgs(def("update_slide"), { id: "a", slide: 2, notes: "7" }, ToolError), { id: "a", slide: "2", notes: "7" });
  const vals = { id: "a", at: "A1", values: [["12", 3, null, true]] };
  assert.deepEqual(readArgs(def("set_cells"), vals, ToolError), vals);
  assert.equal(nearest("titel", ["id", "title"]), "title");
  assert.equal(nearest("colour", ["id", "title"]), null);
});

test("list_artifacts takes a type, a folder and a limit", async () => {
  await ok("create_artifact", { type: "slides", title: "One deck" });
  const decks = await ok("list_artifacts", { type: "slides" });
  assert.ok(decks.length && decks.every((a) => a.type === "slides"));
  assert.equal((await ok("list_artifacts", { limit: 1 })).length, 1);
  await refused("list_artifacts", { type: "poster" }, /the types are design, whiteboard/);
  await refused("list_artifacts", { folder: "Nowhere" }, /no folder "Nowhere"/);
});

test("a slide's words reach its placeholders, or are refused with the keys the layout has", async () => {
  const d = await ok("create_artifact", { type: "slides" });
  await ok("add_slide", { id: d.id, layout: "bullets", text: { heading: "Where we are", body: "Built\nTested" } });
  const g = await ok("get_deck", { id: d.id });
  assert.deepEqual(g.slides[0].words, ["Where we are", "Built", "Tested"]);
  await refused("add_slide", { id: d.id, layout: "title", text: { title: "A", footer: "B" } }, /the layout title has no place for footer; its text takes title, subtitle/);
  await refused("add_slide", { id: d.id, html: "<h1>A</h1>", text: { title: "B" } }, /give one of them/);
  assert.equal((await ok("get_deck", { id: d.id })).slides.length, 1);
  // a list in a column is bullets, not words run together
  assert.equal(layoutHtml("two-columns", { title: "T", left: ["One", "Two"], right: "x" }).match(/oa-bullet[^>]*>(One|Two)</g).length, 2);
  assert.match(layoutHtml("two-columns", { left: "Body", left_title: "Head" }), /t-h3[^>]*>Head<[\s\S]*t-body[^>]*>Body</);
});

test("edit_file changes part of a board, a slide or a page, on the file as it is now", async () => {
  const d = await ok("create_artifact", { type: "design" });
  await ok("add_board", { id: d.id, name: "Home", html: "<h1>Old  words</h1>\n<p>Keep</p><p>x</p><p>x</p>", w: 390, h: 844 });
  const path = "project/Home.dc.html", read = () => ok("read_file", { id: d.id, path });
  // the user changes another part, unseen by the agent
  const was = await read();
  await fetch(`${S.url}/api/artifacts/${d.id}/files/${path}`, { method: "PUT", body: was.replace("Keep", "Kept by the user") });
  const r = await ok("edit_file", { id: d.id, path, edits: [{ find: "Old words", replace: "New words" }] });      // one space in find, two in the file
  assert.equal(r.url, `/a/${d.id}#artboard-Home.dc.html`);
  assert.match(await read(), /New words[\s\S]*Kept by the user/);
  await refused("edit_file", { id: d.id, path, edits: [{ find: "New words", replace: "a" }, { find: "<p>x</p>", replace: "y" }] }, /^Nothing was changed\. edit 2: .* 2 times: give more/);
  await refused("edit_file", { id: d.id, path, find: "gone", replace: "y" }, /isn't in project\/Home\.dc\.html as it is now.*read_file/);
  assert.match(await read(), /New words/);
  // nearly there: the answer says how it reads, so no read is needed
  await ok("edit_file", { id: d.id, path, edits: [{ find: "New words", replace: "Pay now for parking" }] });
  await refused("edit_file", { id: d.id, path, find: "Pay now for lunch", replace: "y" }, /The nearest there is "Pay now for parking/);
  await ok("edit_file", { id: d.id, path, edits: [{ find: "Pay now for parking", replace: "New words" }] });
  await refused("edit_file", { id: d.id, path: "project/Nope.dc.html", find: "a", replace: "b" }, /no file project\/Nope/);
  await refused("read_file", { id: d.id, path: "Home.dc.html" }, /did you mean project\/Home\.dc\.html\?/);
  const doc = await ok("create_artifact", { type: "doc" });
  await refused("edit_file", { id: doc.id, path: "doc/t1.md", find: "a", replace: "b" }, /edit_doc/);
});

test("what every chat pays for the tools stays small, and an answer's JSON takes few lines", async () => {
  const size = JSON.stringify(T.list).length;
  // (91 tools. 82 took 93,840 characters before they were cut short; a tool more should pay for itself in fewer words elsewhere.)
  assert.ok(size < 67000, `the tools take ${size} characters in every chat: say it in fewer words, or in a skill`);
  for (const t of T.list) assert.ok(t.inputSchema.type === "object" && t.description, t.name);
  const { say } = await import("../mcp/say.mjs");
  const v = { none: undefined, list: Array.from({ length: 30 }, (_, i) => ({ id: `s${i}`, text: `words "${i}"\n` })), at: new Date(0), gap: [undefined, null] };
  assert.deepEqual(JSON.parse(say(v)), JSON.parse(JSON.stringify(v)));
  assert.ok(say(v).split("\n").length < 40);
  assert.equal(say({ id: "x", ok: true }), '{"id": "x", "ok": true}');
});

test("the fields a tool names in words alone are read as its schema would have them", async () => {
  const b = await ok("create_artifact", { type: "whiteboard" }), one = (await ok("add_items", { id: b.id, items: [{ kind: "sticky", text: "x" }] })).added[0].id;
  assert.equal(T.list.find((t) => t.name === "update_items").reads, undefined);
  await ok("update_items", { id: b.id, items: JSON.stringify([{ id: one, x: "40", bold: "true" }]) });
  assert.match(await T.call("get_whiteboard", { id: b.id }), /40/);
  await ok("update_items", { id: b.id, items: { id: one, text: "y" } });
  const d = await ok("create_artifact", { type: "doc" });
  await ok("write_doc", { id: d.id, markdown: "Old words.\n" });
  assert.equal((await ok("suggest_doc", { id: d.id, find: "Old", replace: "New" })).suggestions.length, 1);
});

test("a picture, a font or a data file goes in by its path, and nothing else of the computer does", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-from-")), png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const put = (name, b) => { fs.writeFileSync(path.join(dir, name), b); return path.join(dir, name); };
  const d = await ok("create_artifact", { type: "design", title: "P" });
  const w = await ok("write_file", { id: d.id, path: "assets/a.png", from: put("a.png", png) });
  assert.ok(w.base);
  assert.equal(w.in_a_board, '<img src="../assets/a.png">', "a board is in project/: it names the picture one folder up");
  const shown = await T.run("read_file", { id: d.id, path: "assets/a.png" });
  assert.deepEqual([shown[0].type, shown[0].data], ["image", png.toString("base64")]);
  await refused("write_file", { id: d.id, path: "assets/k.txt", from: put("id_rsa", "secret") }, /takes a picture, a font/);
  // A page's own text too, written on this computer first: not typed out a second time. The same guards hold.
  const dash = await ok("create_artifact", { type: "dashboard", title: "Page" }), page = '<meta name="dash-one-writer"><h1>From a file</h1>';
  await T.call("get_dashboard", { id: dash.id });
  await ok("write_file", { id: dash.id, path: "project/files/index.html", from: put("index.html", page) });
  assert.match(await T.call("get_dashboard", { id: dash.id }), /<h1>From a file<\/h1>/);
  await refused("write_file", { id: d.id, path: "assets/app.ts", from: put("app.ts", "go()") }, /not app\.ts: give a text file of another kind as content/);
  await refused("write_file", { id: d.id, path: "assets/s.json", from: put("client-secret.json", "{}") }, /looks like it holds keys/);
  await refused("write_file", { id: d.id, path: "assets/s.js", from: put("app.env.js", "x") }, /looks like it holds keys/);
  await refused("write_file", { id: d.id, path: "assets/s.txt", from: put("latin.txt", Buffer.from([0x63, 0x61, 0x66, 0xe9])) }, /isn't text in UTF-8/);
  fs.mkdirSync(path.join(dir, ".config")); fs.writeFileSync(path.join(dir, ".config", "page.html"), page);
  await refused("write_file", { id: d.id, path: "assets/p.html", from: path.join(dir, ".config", "page.html") }, /hidden files or folders/);
  fs.mkdirSync(path.join(dir, ".ssh")); fs.writeFileSync(path.join(dir, ".ssh", "k.png"), "secret");
  await refused("write_file", { id: d.id, path: "assets/k.png", from: path.join(dir, ".ssh", "k.png") }, /hidden/);
  // A picture look_at gave the agent, kept by its client in a hidden folder of its own: those bytes, and only those, go in.
  fs.mkdirSync(path.join(dir, ".client", "tool-results"), { recursive: true });
  const kept = path.join(dir, ".client", "tool-results", "mcp-openrender-blob-1.png"), other = path.join(dir, ".client", "tool-results", "mcp-openrender-blob-2.png");
  fs.writeFileSync(kept, png); fs.writeFileSync(other, Buffer.concat([png, Buffer.from([0])]));
  await refused("write_file", { id: d.id, path: "assets/s.png", from: kept }, /hidden/);
  gaveOut(png.toString("base64"));
  assert.ok((await ok("write_file", { id: d.id, path: "assets/s.png", from: kept })).base);
  await refused("write_file", { id: d.id, path: "assets/o.png", from: other }, /hidden/);
  await refused("write_file", { id: d.id, path: "assets/k.png", from: path.join(dir, ".ssh", "k.png") }, /hidden/);
  fs.symlinkSync(path.join(dir, "id_rsa"), path.join(dir, "link.png"));
  await refused("write_file", { id: d.id, path: "assets/k.png", from: path.join(dir, "link.png") }, /takes a picture/);
  await refused("write_file", { id: d.id, path: "assets/k.png", from: path.join(dir, "none.png") }, /there is no file/);
  const h = await ok("create_artifact", { type: "data", title: "N" });
  const up = await ok("upload_dashboard_file", { id: h.id, from: put("sales.csv", "a,b\n1,2\n") });
  assert.equal(up.name, "sales.csv");
  const s = await ok("create_artifact", { type: "design-system", title: "S" });
  assert.match(await T.call("upload_design_system_asset", { id: s.id, path: "assets/Logos/a.png", from: path.join(dir, "a.png") }), /Stored assets\/Logos\/a\.png/);
  const hosted = makeTools({ client: T, link: (p) => p, platform: "hosted" });
  assert.ok(!hosted.list.find((t) => t.name === "write_file").inputSchema.properties.from);
  await assert.rejects(hosted.run("write_file", { id: d.id, path: "assets/k.png", from: path.join(dir, "a.png") }), /can't be read from here/);
  fs.rmSync(dir, { recursive: true, force: true });
});

test("part of a design system's file changed in place is a save: tokens.css follows, a wrong file is refused, and a colour is searched for in every file", async () => {
  const { id } = JSON.parse(await T.call("create_artifact", { type: "design-system", title: "Kelp" }));
  const tokens = { name: "Kelp", color: { themes: ["light", { id: "dark", name: "Night" }], tokens: [
    { name: "foam", value: { light: "#fbfada", dark: "#0c1f18" }, usage: "The page, and cards on it" },
    { name: "sand", value: { light: "#adbc9f", dark: "rgba(173,188,159,.3)" }, usage: "Hairlines" },
    { name: "ink", value: { light: "#12372a", dark: "#edf1e4" }, usage: "Text on sand" }, { name: "buoy", value: "#e4572e", usage: "The accent" } ] },
    type: { families: { display: "Fraunces, Georgia, serif", sans: "system-ui, sans-serif" } } };
  assert.match(await T.call("write_design_system", { id, files: { "tokens.json": JSON.stringify(tokens, null, 2) } }), /no font file here for Fraunces:/);
  assert.match(await T.call("search_artifacts", { id, query: "#E4572E" }), /project\/tokens\.css/);
  await T.call("edit_file", { id, path: "tokens.json", edits: [{ find: "#e4572e", replace: "#d94a1e" }] });
  assert.match(await T.call("read_file", { id, path: "tokens.css" }), /--buoy: #d94a1e/i);
  assert.match(await T.call("search_artifacts", { id, query: "#E4572E" }), /is nowhere in the \d+ files/);
  await assert.rejects(T.call("edit_file", { id, path: "project/tokens.json", edits: [{ find: "\"Kelp\",", replace: "\"Kelp\"" }] }), /is not (valid )?JSON/);
  assert.match(await T.call("read_file", { id, path: "project/tokens.json" }), /"name": "Kelp",/);
  await assert.rejects(T.call("edit_file", { id, path: "project/tokens.css", edits: [{ find: "#d94a1e", replace: "#000000" }] }), /generated on every save|writes? it itself|made from/);
  // the page's colour goes by what it is for, and what is see-through is read on it
  const vars = (await (await fetch(`${S.url}/api/artifacts/${id}/ds/look`)).json());
  assert.equal(vars.light.ground.toLowerCase(), "#fbfada");
  const { contrastBadge, parseTokens } = await import("../viewer/ds-compile.js"), m = parseTokens(JSON.stringify(tokens));
  assert.ok(contrastBadge(m, m.colors.find((c) => c.name === "ink"), "dark").ratio > 7);
});

test("what the review broke: ranges, titles, rows, text between spaces, long texts, loose files, keys", async () => {
  const sheet = (await ok("create_artifact", { type: "sheet", title: "R" })).id;
  await ok("set_cells", { id: sheet, at: "C1", values: [["PERSON"]] });
  await refused("set_cells", { id: sheet, range: "A1:B1", values: [["x", "y", "z"]] }, /1 row of 3, more than A1:B1 holds/);
  await ok("set_cells", { id: sheet, range: "A1:B1", values: [["x", "y"]] });
  const d = (await ok("create_artifact", { type: "design", title: "R" })).id;
  for (const [name, title] of [["Home", "Old landing"], ["Main", "Home"]]) await ok("add_board", { id: d, name, title, w: 390, h: 800, html: `<p>${name}</p>` });
  await refused("remove_board", { id: d, title: "Home" }, /title is not an argument/);
  // a file with other line ends, and a find that is there but for its spaces
  const file = "project/Home.dc.html", css = ".category { color: red }";
  await ok("edit_file", { id: d, path: file, edits: [{ old_string: "<p>Home</p>", new_string: `<style>${css}</style><p>one   cat\n here</p>` }] });
  await refused("edit_file", { id: d, path: file, edits: [{ find: " ego ", replace: " x " }] }, /isn't in/);
  await ok("edit_file", { id: d, path: file, edits: [{ find: " cat ", replace: " dog " }] });
  assert.match(await T.call("read_file", { id: d, path: file }), /\.category \{[\s\S]*one {1,3}dog here/);
  const long = Array.from({ length: 4000 }, (_, i) => `word${i}`).join(" ");
  await refused("edit_file", { id: d, path: file, edits: [{ find: long, replace: "x" }] }, /^(?=[\s\S]*isn't in)[\s\S]{0,1500}$/);
  // a page as a loose file
  assert.match(JSON.stringify(await ok("write_file", { id: d, path: "landing/index.html", content: "<h1>Hi</h1>" })), /isn't a board on the canvas/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-keys-")), dash = (await ok("create_artifact", { type: "dashboard", title: "K" })).id;
  for (const n of ["credentials.json", "private.pem.txt", "api_keys.csv"]) { fs.writeFileSync(path.join(dir, n), "a,b"); await refused("upload_dashboard_file", { id: dash, from: path.join(dir, n) }, /keys or passwords/); }
  fs.writeFileSync(path.join(dir, "monkeys.csv"), "a,b\n1,2\n"); await ok("upload_dashboard_file", { id: dash, from: path.join(dir, "monkeys.csv") });
});

test("on the hosted site, each call a connection of its own: a slide rewritten with the base get_deck printed goes through, and the list says to give it", async () => {
  const fresh = () => makeTools({ client: C, link: (p) => p, agent: () => "Tester", platform: "hosted" });
  assert.match(fresh().list.find((t) => t.name === "deck_ops").description, /slide\.html \{slide, html, base: get_deck's with html and slide\}/);
  const a = await (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "slides", title: "Shed" }) })).json();
  await fetch(`${S.url}/api/artifacts/${a.id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "slide.add", id: "one", html: "<h2>A shed</h2>" }] }) });
  const read = await fresh().call("get_deck", { id: a.id, html: true, slide: "one" });
  const base = /"base": "([^"]+)"/.exec(read)?.[1];
  assert.ok(base, read.slice(0, 300));
  await assert.rejects(fresh().call("deck_ops", { id: a.id, ops: [{ op: "slide.html", slide: "one", html: "<h2>No base</h2>" }] }), /isn't clear which state/);
  await fresh().call("deck_ops", { id: a.id, ops: [{ op: "slide.html", slide: "one", html: "<h2>A bigger shed</h2>", base }] });
  assert.match(await (await fetch(`${S.url}/api/artifacts/${a.id}/files/project/slide-one.html`)).text(), /A bigger shed/);
});
