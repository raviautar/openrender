// An agent and a person working on the same thing: the agent's write says what it last read (lib/base.mjs), and is
// refused when the person changed it since, also after the agent's connection restarted. Files OpenRender keeps itself
// can't be written over, what a path write replaces is kept, and a write is never half done or done twice.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { contentHash, sameBase } from "../lib/base.mjs";
import { writeAtomic, writeAll } from "../lib/atomic.mjs";
import { whyNotWrite } from "../lib/owned.mjs";
import { textHash } from "../viewer/board-source.js";
import { hashText } from "../viewer/doc-md.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

// The tools as one connection has them: a new one knows nothing of what an earlier one read.
function connect() {
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw new ToolError(j?.error || String(res.status)); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  const t = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  return {
    run: t.run, has: t.has,
    ok: async (name, args) => { const s = await t.call(name, args); try { return JSON.parse(s); } catch { return s; } },
    refused: async (name, args, re) => { await assert.rejects(t.call(name, args), (e) => { assert.ok(e instanceof ToolError, e.stack); assert.match(e.message, re); return true; }); },
  };
}
const api = async (method, p, body, type) => {
  const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
  const text = await res.text();
  let j = text;
  try { j = JSON.parse(text); } catch {}
  return { status: res.status, body: j, text };
};
const make = async (type) => (await api("POST", "/api/artifacts", { type })).body.id;
const disk = (id, rel) => fs.readFileSync(path.join(S.dataDir, "artifacts", id, rel), "utf8");
const person = { tab: (id, md, base) => api("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: md, ...(base ? { base } : {}) }) };
const baseOf = (text) => /^base: (\S+)$/m.exec(text)[1];

const UNREAD = /^Nothing was written: there is already something in .*hasn't read it/;
const STALE = /^Nothing was written: .* changed since you read it/;

test("a base is any of the hashes OpenRender hands out, and 'none' is nothing there", () => {
  const v = "Grüße \n";
  for (const h of [contentHash(v), contentHash(Buffer.from(v)), textHash(v), hashText(v), `"${contentHash(v)}"`]) assert.ok(sameBase(h, v), h);
  for (const h of [contentHash(v), textHash(v), hashText(v), "none", ""]) assert.ok(!sameBase(h, "Gruesse\n"), h);
  assert.ok(sameBase("none", null) && !sameBase("none", "") && sameBase(contentHash(null), null));
});

// ---------- a doc's tab

test("write_doc: what the person typed after the agent read is never written over", async () => {
  const id = await make("doc"), A = connect();
  await person.tab(id, "# Plan\n\nMine.\n");
  await A.ok("get_doc", { id });
  await person.tab(id, "# Plan\n\nMine.\n\nTyped meanwhile.\n");
  await A.refused("write_doc", { id, markdown: "# Agent's plan\n" }, STALE);
  await A.refused("write_doc", { id, markdown: "# Agent's plan\n" }, /get_doc \(tab: "t1"\).*edit_doc/);
  assert.equal(disk(id, "doc/t1.md"), "# Plan\n\nMine.\n\nTyped meanwhile.\n");
  await A.ok("get_doc", { id });
  const w = await A.ok("write_doc", { id, markdown: "# Plan\n\nMine, tidied.\n\nTyped meanwhile.\n" });
  assert.equal(w.written, true);
  // Its own write is what it read last: a second one needs no read between.
  await A.ok("write_doc", { id, markdown: "# Plan 2\n" });
  assert.equal(disk(id, "doc/t1.md"), "# Plan 2\n");
});

test("write_doc after a reconnect: refused without the base, done with it, refused with an old one", async () => {
  const id = await make("doc");
  await person.tab(id, "First.\n");
  const base = baseOf(await connect().ok("get_doc", { id }));
  await connect().refused("write_doc", { id, markdown: "Agent.\n" }, UNREAD);
  assert.equal(disk(id, "doc/t1.md"), "First.\n");
  await connect().ok("write_doc", { id, markdown: "Agent.\n", base });
  assert.equal(disk(id, "doc/t1.md"), "Agent.\n");
  await connect().refused("write_doc", { id, markdown: "Again.\n", base }, STALE);
  // An empty tab holds nothing to lose.
  const empty = await make("doc");
  await connect().ok("write_doc", { id: empty, markdown: "New.\n" });
});

test("edit_doc works on the latest text, and doesn't count as having read what it didn't", async () => {
  const id = await make("doc"), A = connect();
  await person.tab(id, "One.\n\nTwo.\n");
  await A.ok("get_doc", { id });
  await person.tab(id, "One.\n\nTwo.\n\nThree, by hand.\n");
  await A.ok("edit_doc", { id, edits: [{ find: "One.", replace: "Uno." }] });
  assert.match(disk(id, "doc/t1.md"), /Uno\.[\s\S]*Three, by hand/);
  await A.refused("write_doc", { id, markdown: "Uno.\n\nTwo.\n" }, STALE);
  // Read, edited, written: nothing came between, so it goes through.
  await A.ok("get_doc", { id });
  await A.ok("edit_doc", { id, edits: [{ find: "Two.", replace: "Dos." }] });
  await A.ok("write_doc", { id, markdown: "Uno.\n\nDos.\n\nThree, by hand.\n\nEnd.\n" });
});

test("a person's words from the last minute stay a version of their own when an agent writes the whole tab", async () => {
  const id = await make("doc");
  await person.tab(id, "Typed a moment ago.\n");
  // An older client: no base, still accepted.
  const r = await api("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Agent's.\n", as: "agent", name: "Old" });
  assert.equal(r.status, 200);
  const list = (await api("GET", `/api/artifacts/${id}/doc/versions`)).body;
  const texts = await Promise.all(list.map(async (v) => (await api("GET", `/api/artifacts/${id}/doc/versions/${v.id}`)).body.md.t1));
  assert.ok(texts.includes("Typed a moment ago.\n"), JSON.stringify(texts));
  // The tab written by its path goes the same way: a version, and a base that is checked.
  await person.tab(id, "Back again.\n");
  assert.equal((await api("PUT", `/api/artifacts/${id}/files/doc/t1.md?base=${contentHash("Agent's.\n")}`, "x\n", "text/plain")).status, 409);
  assert.equal((await api("PUT", `/api/artifacts/${id}/files/doc/t1.md?as=agent`, "By path.\n", "text/plain")).status, 200);
  const after = (await api("GET", `/api/artifacts/${id}/doc/versions`)).body;
  const texts2 = await Promise.all(after.map(async (v) => (await api("GET", `/api/artifacts/${id}/doc/versions/${v.id}`)).body.md.t1));
  assert.ok(texts2.includes("Back again.\n") && texts2[0] === "By path.\n", JSON.stringify(texts2));
});

// ---------- files and boards

test("write_file: refused over a file it hasn't read or that changed, at the API too", async () => {
  const id = await make("design"), A = connect();
  await A.ok("write_file", { id, path: "notes/a.txt", content: "one" });
  await A.ok("write_file", { id, path: "notes/a.txt", content: "two" });
  await api("PUT", `/api/artifacts/${id}/files/notes/a.txt`, "by hand", "text/plain");
  await A.refused("write_file", { id, path: "notes/a.txt", content: "three" }, STALE);
  await connect().refused("write_file", { id, path: "notes/a.txt", content: "three" }, UNREAD);
  assert.equal(disk(id, "notes/a.txt"), "by hand");
  const B = connect();
  const [text, note] = await B.run("read_file", { id, path: "notes/a.txt" });
  assert.equal(text.text, "by hand", "the text is the file, nothing added");
  await connect().ok("write_file", { id, path: "notes/a.txt", content: "three", base: baseOf(note.text) });
  // Made by someone in between: the new file isn't written over either.
  const r = await api("PUT", `/api/artifacts/${id}/files/notes/a.txt?base=none`, "x", "text/plain");
  assert.equal(r.status, 409);
  assert.equal(r.body.hash, contentHash("three"));
  const im = await fetch(`${S.url}/api/artifacts/${id}/files/notes/a.txt`, { method: "PUT", headers: { "if-match": `"${contentHash("nope")}"` }, body: "x" });
  assert.equal(im.status, 409);
});

test("write_file: an encoding or base64 that isn't one is refused, not stored as a broken picture", async () => {
  const id = await make("design"), A = connect();
  await A.refused("write_file", { id, path: "assets/a.png", content: "aGk", encoding: "base64url" }, /encoding is utf8 or base64/);
  await A.refused("write_file", { id, path: "assets/a.png", content: "not, base64!", encoding: "base64" }, /not base64/);
  await A.ok("write_file", { id, path: "assets/a.png", content: "-_-_", encoding: "base64" });
  assert.deepEqual([...fs.readFileSync(path.join(S.dataDir, "artifacts", id, "assets/a.png"))], [...Buffer.from("-_-_", "base64url")]);
});

test("update_board: html over a board the person edited is refused", async () => {
  const id = await make("design"), A = connect();
  await A.ok("add_board", { id, name: "Home", w: 100, h: 100, html: "<p>One</p>" });
  await A.ok("update_board", { id, name: "Home", html: "<p>Two</p>" });
  const edited = disk(id, "project/Home.dc.html").replace("Two", "Two, by hand");
  await api("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: "Home.dc.html", html: edited }] });
  await A.refused("update_board", { id, name: "Home", html: "<p>Three</p>", title: "Never" }, STALE);
  await connect().refused("update_board", { id, name: "Home", html: "<p>Three</p>" }, UNREAD);
  assert.equal(disk(id, "project/Home.dc.html"), edited);
  assert.equal(JSON.parse(disk(id, "project/canvas.json")).boards["Home.dc.html"].title, "Home", "nothing of it was done");
  await connect().ok("update_board", { id, name: "Home", x: 40 });
  await A.ok("read_file", { id, path: "project/Home.dc.html" });
  await A.ok("update_board", { id, name: "Home", html: "<p>Three</p>" });
});

// ---------- slides

test("write_slide, a slide's notes and the theme: each says what it read", async () => {
  const id = await make("slides"), A = connect();
  const s = (await A.ok("add_slide", { id, layout: "title", text: { title: "Mine" }, notes: "Say hi." })).added;
  const file = () => JSON.parse(disk(id, "project/deck.json")).slides[0];
  await A.ok("update_slide", { id, slide: s, notes: "Say hi, then wait." });
  const ops = (list) => api("POST", `/api/artifacts/${id}/deck/ops`, { ops: list });
  await ops([{ op: "slide.update", slide: s, notes: "Say hi, then wait. (by hand)" }]);
  await A.refused("update_slide", { id, slide: s, notes: "Short.", section: "New part" }, STALE);
  assert.equal(file().notes, "Say hi, then wait. (by hand)");
  assert.deepEqual(JSON.parse(disk(id, "project/deck.json")).sections, [], "no empty section left behind");
  await connect().refused("update_slide", { id, slide: s, notes: "Short." }, UNREAD);
  const seen = (await connect().ok("get_deck", { id })).slides[0];
  await connect().ok("update_slide", { id, slide: s, notes: "Short.", notes_base: seen.notes_base });
  // Plain get_deck shows the words, not the file: not enough to write the file over.
  const B = connect();
  await B.ok("get_deck", { id });
  await B.refused("write_slide", { id, slide: s, html: "<h1>B</h1>" }, UNREAD);
  const full = (await B.ok("get_deck", { id, html: true })).slides[0];
  await connect().ok("write_slide", { id, slide: s, html: full.html.replace("Mine", "Ours") + "<aside>And a joke.</aside>", base: full.base });
  assert.equal(file().notes, "Short.\n\nAnd a joke.", "notes written in the slide go after the ones there");
  await B.refused("write_slide", { id, slide: s, html: full.html }, STALE);

  const theme = "project/theme.css";
  await A.ok("set_deck", { id, theme_css: ":root{--ink:#111}" });
  await api("PUT", `/api/artifacts/${id}/files/${theme}`, ":root{--ink:#222}", "text/css");
  await A.refused("set_deck", { id, theme_css: ":root{--ink:#333}", size: "4:3" }, STALE);
  assert.equal(JSON.parse(disk(id, "project/deck.json")).size, "16:9", "refused before anything changed");
  await connect().refused("set_deck", { id, theme_css: ":root{--ink:#333}" }, UNREAD);
  const C = connect();
  const [, note] = await C.run("read_file", { id, path: theme });
  await connect().ok("set_deck", { id, theme_css: ":root{--ink:#333}", theme_base: baseOf(note.text) });
  assert.equal(disk(id, theme), ":root{--ink:#333}");
});

// ---------- a design system's files

test("write_design_system: a file the person changed refuses the whole write; the agent's own saves don't", async () => {
  const id = await make("design-system"), A = connect();
  await A.ok("write_design_system", { id, files: { "README.md": "# Brand\n\nCalm.\n", "voice.md": "# Voice\n\nPlain.\n" } });
  // Its README gets generated parts on a save, also one of other files: still the agent's own.
  await A.ok("write_design_system", { id, files: { "components/Tag/README.md": "A tag names a thing.\n" } });
  await A.ok("write_design_system", { id, files: { "README.md": "# Brand\n\nCalm and plain.\n" } });
  await api("POST", `/api/artifacts/${id}/ds/files`, { files: { "voice.md": "# Voice\n\nPlain, by hand.\n" } });
  await A.refused("write_design_system", { id, files: { "README.md": "# Gone\n", "voice.md": "# Gone\n" } }, /voice\.md changed since you read it[\s\S]*None of the files were written/);
  assert.match(disk(id, "project/README.md"), /Calm and plain/);
  await connect().refused("write_design_system", { id, files: { "voice.md": "# Gone\n" } }, UNREAD);
  const [, note] = await connect().run("read_design_system_file", { id, path: "voice.md" });
  await connect().ok("write_design_system", { id, files: { "voice.md": "# Voice\n\nPlain, by hand, always.\n" }, bases: { "voice.md": baseOf(note.text) } });
});

// ---------- what OpenRender keeps itself

test("comments and the other files OpenRender keeps can't be written or deleted by path", async () => {
  const id = await make("design"), A = connect();
  await api("POST", `/api/artifacts/${id}/comments`, { text: "Keep me", anchor: { x: 1, y: 1 }, page: "p1" });
  await api("POST", `/api/artifacts/${id}/timer`, { action: "set", ms: 60000 });
  const comments = disk(id, "comments.json");
  for (const name of ["comments.json", "Comments.JSON", "commentſ.json", "timer.json", "artifact.json"]) {
    for (const method of ["PUT", "DELETE"]) {
      const r = await api(method, `/api/artifacts/${id}/files/${encodeURIComponent(name)}`, method === "PUT" ? "{}" : null, method === "PUT" ? "application/octet-stream" : undefined);
      assert.equal(r.status, 400, `${method} ${name}: ${r.text}`);
    }
  }
  assert.equal(disk(id, "comments.json"), comments);
  await A.refused("write_file", { id, path: "comments.json", content: "{}" }, /list_comments.*reply_to_comment.*resolve_comment|hasn't read it/);
  await A.ok("read_file", { id, path: "comments.json" });
  await A.refused("write_file", { id, path: "comments.json", content: "{}" }, /list_comments.*reply_to_comment.*resolve_comment/);
  const doc = await make("doc");
  assert.match((await api("PUT", `/api/artifacts/${doc}/files/doc/suggestions.json`, "{}", "text/plain")).body.error, /suggest_doc/);
});

test("a canvas, deck, board or sheet file that isn't one is refused, and can't be deleted", async () => {
  const files = { design: "project/canvas.json", whiteboard: "whiteboard.json", slides: "project/deck.json", sheet: "project/sheet.json", doc: "doc.json", "design-system": "project/tokens.json" };
  for (const [type, rel] of Object.entries(files)) {
    const id = await make(type);
    const was = disk(id, rel);
    for (const bad of ["{", "[]", "null", ""]) assert.equal((await api("PUT", `/api/artifacts/${id}/files/${rel}`, bad || Buffer.alloc(0), "text/plain")).status, 400, `${rel} ${bad}`);
    assert.equal((await api("DELETE", `/api/artifacts/${id}/files/${rel}`)).status, 400, rel);
    assert.equal(disk(id, rel), was);
    assert.equal((await api("PUT", `/api/artifacts/${id}/files/${rel}`, was, "text/plain")).status, 200, rel);
  }
  assert.match(whyNotWrite("design", "project/canvas.json", '{"pages": [{"name": "no id"}]}').message, /every page has an id/);
  assert.equal(whyNotWrite("doc", "project/canvas.json", "anything"), null, "only where it means something");
});

// ---------- kept copies

test("a file replaced or deleted by its path comes back", async () => {
  const id = await make("sheet");
  const put = (text, q = "") => api("PUT", `/api/artifacts/${id}/files/notes/list.txt${q}`, text, "text/plain");
  await put("one");
  await put("two");
  const del = await api("DELETE", `/api/artifacts/${id}/files/notes/list.txt`);
  assert.equal(del.body.deleted, true);
  const kept = (await api("GET", `/api/artifacts/${id}/files?kept=1`)).body;
  assert.deepEqual(kept.map((k) => [k.path, k.why]).sort(), [["notes/list.txt", "deleted"], ["notes/list.txt", "replaced"]]);
  const back = await api("POST", `/api/artifacts/${id}/files?restore=${del.body.kept}`);
  assert.equal(back.status, 200, back.text);
  assert.equal(disk(id, "notes/list.txt"), "two");
  assert.equal((await api("POST", `/api/artifacts/${id}/files?restore=../../x`)).status, 404);
  const list = (await api("GET", `/api/artifacts/${id}/files`)).body.map((f) => f.path);
  assert.ok(!list.some((p) => p.includes(".kept")), "they aren't the artifact's files");
  const copy = (await api("POST", `/api/artifacts/${id}/duplicate`)).body.id;
  assert.deepEqual((await api("GET", `/api/artifacts/${copy}/files?kept=1`)).body, []);
  // A delete says what it read too.
  assert.equal((await api("DELETE", `/api/artifacts/${id}/files/notes/list.txt?base=${contentHash("one")}`)).status, 409);
});

// ---------- all of it or none

test("writeAtomic and writeAll leave nothing half done and no temporary file", () => {
  const dir = path.join(S.base, "atomic");
  const f = (n) => path.join(dir, n), text = (n) => fs.readFileSync(f(n), "utf8");
  writeAtomic(f("a"), "a1");
  writeAtomic(f("b"), "b1");
  writeAll([{ file: f("a"), data: "a2" }, { file: f("c"), data: "c2" }, { file: f("b"), data: null }]);
  assert.deepEqual(fs.readdirSync(dir).sort(), ["a", "c"]);
  // The last one can't take its place (a folder is in the way): the first ones go back.
  fs.mkdirSync(path.join(dir, "d", "x"), { recursive: true });
  assert.throws(() => writeAll([{ file: f("a"), data: "a3" }, { file: f("new"), data: "n" }, { file: f("c"), data: null }, { file: f("d"), data: "d" }]));
  assert.equal(text("a"), "a2");
  assert.equal(text("c"), "c2");
  // One that can't even be written out (its folder is a file): nothing has changed yet.
  assert.throws(() => writeAll([{ file: f("a"), data: "a3" }, { file: path.join(dir, "c", "under", "y"), data: "y" }]));
  assert.throws(() => writeAtomic(f("d"), "d"));
  assert.equal(text("a"), "a2");
  assert.deepEqual(fs.readdirSync(dir).sort(), ["a", "c", "d"]);
});

test("design and deck ops that can't all be written change nothing", async () => {
  const id = await make("design");
  const root = path.join(S.dataDir, "artifacts", id, "project");
  const entry = { page: "p1", x: 0, y: 0, w: 10, h: 10 };
  await api("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry, html: "<p>A</p>" }] });
  const canvas = disk(id, "project/canvas.json");
  fs.mkdirSync(path.join(root, "B.dc.html", "x"), { recursive: true });
  const r = await api("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.html", file: "A.dc.html", html: "<p>A2</p>" }, { op: "board.add", file: "B.dc.html", entry, html: "<p>B</p>" }] });
  assert.equal(r.status, 500);
  assert.equal(disk(id, "project/A.dc.html"), "<p>A</p>");
  assert.equal(disk(id, "project/canvas.json"), canvas);
  const deck = await make("slides"), A = connect();
  const s = await A.ok("add_slide", { id: deck, layout: "title", text: { title: "T" } });
  const d = JSON.parse(disk(deck, "project/deck.json")), file = d.slides[0].file, was = disk(deck, `project/${file}`);
  const other = await A.ok("add_slide", { id: deck, layout: "blank" });
  const two = JSON.parse(disk(deck, "project/deck.json"));
  const f2 = two.slides.find((x) => x.id === other.added).file;
  fs.rmSync(path.join(S.dataDir, "artifacts", deck, "project", f2));
  fs.mkdirSync(path.join(S.dataDir, "artifacts", deck, "project", f2, "x"), { recursive: true });
  const r2 = await api("POST", `/api/artifacts/${deck}/deck/ops`, { ops: [{ op: "slide.html", slide: s.added, html: "<h1>New</h1>" }, { op: "slide.html", slide: other.added, html: "<h1>New</h1>" }] });
  assert.equal(r2.status, 500);
  assert.equal(disk(deck, `project/${file}`), was);
  assert.deepEqual(JSON.parse(disk(deck, "project/deck.json")), two);
});

test("a file that can't be read is never taken for an empty one and written over", async () => {
  const id = await make("doc"), root = path.join(S.dataDir, "artifacts", id);
  const post = (text) => api("POST", `/api/artifacts/${id}/comments`, { text, anchor: { tab: "t1", quote: "One" }, page: "t1" });
  await person.tab(id, "One.\n");
  await post("First");
  // Comments broken by a hand edit: the next comment sets them aside, whole.
  const broken = disk(id, "comments.json").slice(0, -5);
  fs.writeFileSync(path.join(root, "comments.json"), broken);
  assert.equal((await post("Second")).status, 201);
  const aside = fs.readdirSync(root).find((n) => n.startsWith(".comments.json.unreadable-"));
  assert.equal(fs.readFileSync(path.join(root, aside), "utf8"), broken);
  // The history's list broken: the versions are still there.
  const r = await api("GET", `/api/artifacts/${id}/doc/versions`);
  fs.writeFileSync(path.join(root, "doc/.history/index.json"), "[{");
  await person.tab(id, "Two.\n");
  const now = (await api("GET", `/api/artifacts/${id}/doc/versions`)).body.map((v) => v.id);
  for (const v of r.body) assert.ok(now.includes(v.id), `${v.id} in ${now}`);
  // A tab that can't be read is an error, not "" (which the open page would merge in as "everything was deleted").
  if (process.getuid?.() !== 0) {
    const f = path.join(root, "doc/t1.md");
    fs.chmodSync(f, 0);
    try {
      assert.equal((await api("GET", `/api/artifacts/${id}/doc/tabs/t1`)).status, 500);
      assert.equal((await person.tab(id, "Three.\n", hashText("Two.\n"))).status, 500);
    } finally { fs.chmodSync(f, 0o644); }
    const w = await make("whiteboard"), wf = path.join(S.dataDir, "artifacts", w, "whiteboard.json");
    const was = fs.readFileSync(wf, "utf8");
    fs.chmodSync(wf, 0);
    const b = await api("POST", `/api/artifacts/${w}/board/ops`, { ops: [{ op: "item.add", id: "a", item: { kind: "sticky", x: 0, y: 0, w: 10, h: 10, text: "x" } }] });
    fs.chmodSync(wf, 0o644);
    assert.equal(b.status, 500);
    assert.equal(fs.readFileSync(wf, "utf8"), was);
  }
});

// ---------- the MCP server over a bad connection

test("a write that may have been made is not sent again, a hung server is said so, a read is tried again", async () => {
  const hits = [];
  let mode = "ok";
  const fake = http.createServer((req, res) => {
    const u = req.url.split("?")[0];
    const json = (v) => { res.setHeader("content-type", "application/json"); res.end(JSON.stringify(v)); };
    if (u === "/api/artifacts" && req.method === "GET") return json([]);
    if (req.method === "POST") {
      hits.push(u);
      req.resume();
      // Applied, then the connection breaks before the answer; or no answer at all.
      if (mode === "break") return void req.on("end", () => req.socket.destroy());
      return;
    }
    hits.push("GET " + u);
    if (mode === "break" && hits.filter((h) => h === "GET " + u).length === 1) return req.socket.destroy();
    json([]);
  });
  await new Promise((r) => fake.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${fake.address().port}`;
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_URL: url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_CALL_MS: "700", OPENRENDER_DATA: path.join(S.base, "fake") }, stdio: ["pipe", "pipe", "ignore"] });
  let buf = "", n = 0;
  const waiting = new Map();
  p.stdout.on("data", (d) => { buf += d; for (let i; (i = buf.indexOf("\n")) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiting.get(m.id)?.(m); } });
  const tool = (name, args) => new Promise((r) => { const id = ++n; waiting.set(id, (m) => r(m.result || m.error)); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } }) + "\n"); });
  try {
    await tool("list_artifacts", {});
    mode = "break";
    const r = await tool("create_artifact", { type: "doc" });
    assert.equal(r.isError, true);
    assert.match(r.content[0].text, /may or may not have been made/);
    assert.equal(hits.filter((h) => h === "/api/artifacts").length, 1, "sent once");
    const l = await tool("list_files", { id: "x" });
    assert.equal(l.isError, false, l.content[0].text);
    mode = "hang";
    const t = Date.now();
    const h = await tool("create_artifact", { type: "doc" });
    assert.match(h.content[0].text, /gave no answer in/);
    assert.ok(Date.now() - t < 5000);
    assert.equal((await tool("constructor", {})).code, -32602, "only tools are tools");
  } finally { p.kill(); fake.closeAllConnections(); fake.close(); }
});

test("an id or a path with .. never reaches another artifact", async () => {
  const id = await make("design"), other = await make("design"), A = connect();
  await A.refused("write_file", { id, path: `../../${other}/files/notes.txt`, content: "x" }, /no "\." or "\.\." parts/);
  await A.refused("read_file", { id: "..", path: "x" }, /no "\." or "\.\." parts/);
  assert.ok(!fs.existsSync(path.join(S.dataDir, "artifacts", other, "notes.txt")));
});

// ---------- the CLI

function cli(args, { input } = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { cwd: S.base, env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "" } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
    p.stdin.end(input ?? "");
  });
}

test("the CLI: doc-write and put say what they read, and never write nothing by accident", async () => {
  const id = await make("doc");
  await person.tab(id, "Mine.\n");
  const read = await cli(["doc", id]);
  assert.equal(read.out, "Mine.\n");
  const base = /\(base (\w+):/.exec(read.err)[1];
  let r = await cli(["doc-write", id], { input: "Agent.\n" });
  assert.equal(r.code, 1);
  assert.match(r.err, /openrender doc .* t1.*--base/);
  r = await cli(["doc-write", id, "--base", base], { input: "" });
  assert.match(r.err, /nothing came in on stdin/);
  await person.tab(id, "Mine, more.\n");
  r = await cli(["doc-write", id, "--base", base], { input: "Agent.\n" });
  assert.match(r.err, /changed since it was read/);
  assert.equal(disk(id, "doc/t1.md"), "Mine, more.\n");
  r = await cli(["doc-write", id, "--force"], { input: "Agent.\n" });
  assert.equal(r.code, 0, r.err);
  assert.equal(disk(id, "doc/t1.md"), "Agent.\n");
  assert.equal((await cli(["put", id, "notes.txt"], { input: "" })).code, 1);
  assert.equal((await cli(["put", id, "notes.txt", "--empty"], { input: "" })).code, 0);
  assert.equal((await cli(["put", id, "notes.txt"], { input: "a" })).code, 0, "nothing was in it");
  assert.equal((await cli(["put", id, "notes.txt"], { input: "b" })).code, 1);
  assert.equal((await cli(["put", id, "notes.txt", "--force"], { input: "b" })).code, 0);
  const kept = await cli(["kept", id]);
  const key = kept.out.split("\n").find((l) => l.endsWith("notes.txt\t1")).split("\t")[0];
  assert.equal((await cli(["kept", id, key])).code, 0);
  assert.equal(disk(id, "notes.txt"), "a");
  r = await cli(["put", id, "../../other/files/x"], { input: "a" });
  assert.match(r.err, /no "\." or "\.\." parts/);
});

test("the CLI: one word after doc-write is a tab or a file, never a guess", async () => {
  const id = await make("doc");
  await api("POST", `/api/artifacts/${id}/doc/tabs`, { title: "README.md" });
  fs.writeFileSync(path.join(S.base, "README.md"), "From the file.\n");
  fs.writeFileSync(path.join(S.base, "notes.md"), "Notes.\n");
  let r = await cli(["doc-write", id, "README.md"], { input: "From stdin.\n" });
  assert.match(r.err, /is a tab of this doc and a file here/);
  r = await cli(["doc-write", id, "raedme.md"], { input: "x\n" });
  assert.match(r.err, /neither a tab of this doc nor a file here/);
  r = await cli(["doc-write", id, "notes.md"]);
  assert.match(r.err, /which tab does notes\.md go in/);
  assert.equal(disk(id, "doc/t1.md"), "");
  assert.equal((await cli(["doc-write", id, "--tab", "README.md", "README.md"])).code, 0);
  assert.equal(disk(id, "doc/t2.md"), "From the file.\n");
  assert.equal((await cli(["doc-write", id, "t1", "notes.md"])).code, 0);
  assert.equal(disk(id, "doc/t1.md"), "Notes.\n");
});

test("a dashboard's saved row an agent replaces or deletes is kept", async () => {
  const id = await make("data");
  const write = (op, data, extra = {}) => api("POST", `/api/artifacts/${id}/dash/write`, { writes: [{ op, path: "data/notes/a", ...(data ? { data } : {}) }], ...extra });
  const agent = { as: "agent", name: "Tester" };
  await write("set", { text: "By hand" });
  assert.equal((await write("set", { text: "Agent" }, agent)).status, 200);
  assert.equal((await write("delete", null, agent)).status, 200);
  const kept = (await api("GET", `/api/artifacts/${id}/files?kept=1`)).body;
  assert.deepEqual(kept.map((k) => k.why).sort(), ["deleted", "replaced"]);
  await api("POST", `/api/artifacts/${id}/files?restore=${kept.find((k) => k.why === "replaced").key}`);
  assert.match(disk(id, kept[0].path), /By hand/);
});
