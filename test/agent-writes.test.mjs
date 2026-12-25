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
  // Read in two states on this connection (a helper agent may have done the second read): the write says which.
  const now = baseOf(await A.ok("get_doc", { id }));
  await A.refused("write_doc", { id, markdown: "# Agent's plan\n" }, /call write_doc again with the base that read printed/);
  const w = await A.ok("write_doc", { id, markdown: "# Plan\n\nMine, tidied.\n\nTyped meanwhile.\n", base: now });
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
  const B = connect();
  await B.ok("get_doc", { id });
  await B.ok("edit_doc", { id, edits: [{ find: "Two.", replace: "Dos." }] });
  await B.ok("write_doc", { id, markdown: "Uno.\n\nDos.\n\nThree, by hand.\n\nEnd.\n" });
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
  // Text that isn't UTF-8 comes back as its bytes, and goes back the same way.
  const latin = Buffer.from([0x63, 0x61, 0x66, 0xe9]);
  await api("PUT", `/api/artifacts/${id}/files/notes/l.txt`, latin, "text/plain");
  const [bin, bnote] = await connect().run("read_file", { id, path: "notes/l.txt" });
  assert.match(bin.text, /^\(binary, 4 bytes, base64\)\nY2Fm6Q==/);
  await connect().ok("write_file", { id, path: "notes/l.txt", content: "café", base: baseOf(bnote.text) });
  assert.equal((await fetch(`${S.url}/api/artifacts/${id}/files/notes/l.txt`, { method: "PUT", headers: { "if-match": "*" }, body: "x" })).status, 200);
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
  const C = connect();
  await C.ok("read_file", { id, path: "project/Home.dc.html" });
  await C.ok("update_board", { id, name: "Home", html: "<p>Three</p>" });
  // The same name to a Mac's disk, and a file that is there though not on the canvas.
  await C.refused("add_board", { id, name: "HOME", w: 10, h: 10, html: "<p>x</p>" }, /Home\.dc\.html is already there/);
  await api("PUT", `/api/artifacts/${id}/files/project/Loose.dc.html`, "<p>By hand</p>", "text/html");
  await C.refused("add_board", { id, name: "Loose", w: 10, h: 10, html: "<p>x</p>" }, /already there, though not on the canvas/);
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

test("write_slide: a slide drawn without words is not an empty one", async () => {
  const id = await make("slides"), A = connect();
  for (const body of ["<svg><text>By hand</text></svg>", '<div style="background:url(a.png)"></div>', "<canvas></canvas><script>draw()</script>"]) {
    const s = (await A.ok("add_slide", { id, layout: "blank" })).added;
    const file = JSON.parse(disk(id, "project/deck.json")).slides.find((x) => x.id === s).file;
    await connect().ok("write_slide", { id, slide: s, html: disk(id, `project/${file}`) });
    await api("POST", `/api/artifacts/${id}/deck/ops`, { ops: [{ op: "slide.html", slide: s, html: disk(id, `project/${file}`).replace("</body>", body + "</body>") }] });
    await connect().refused("write_slide", { id, slide: s, html: "<h1>Agent</h1>" }, UNREAD);
  }
});

test("reads and writes sent side by side, and two agents on one connection, don't vouch for each other", async () => {
  const id = await make("doc"), A = connect();
  await person.tab(id, "One.\n");
  const [, w] = await Promise.allSettled([A.ok("get_doc", { id }), A.ok("write_doc", { id, markdown: "Agent.\n" })]);
  assert.equal(w.status, "rejected");
  const main = connect();
  await main.ok("get_doc", { id });
  await person.tab(id, "One, by hand.\n");
  await main.ok("get_doc", { id });              // the helper's read
  await main.refused("write_doc", { id, markdown: "From the first read.\n" }, UNREAD);
  assert.equal(disk(id, "doc/t1.md"), "One, by hand.\n");
});

test("what a person did in the last minute can always be brought back after an agent's write or removal", async () => {
  const at = (id, rel) => path.join(S.dataDir, "artifacts", id, rel);
  const holds = (id, words) => fs.readdirSync(at(id, ""), { recursive: true, withFileTypes: true }).some((e) => e.isFile() && fs.readFileSync(path.join(e.parentPath ?? e.path, e.name)).includes(words));
  const agent = { as: "agent", name: "Tester" };
  const A = connect();
  // a design: a board and a note
  const d = await make("design");
  await api("POST", `/api/artifacts/${d}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 0, y: 0, w: 10, h: 10 }, html: "<p>BOARDWORDS</p>" }, { op: "note.add", id: "n", note: { x: 0, y: 0, text: "NOTEWORDS" } }] });
  await A.ok("update_note", { id: d, note: "n", text: "Agent" });
  assert.ok(holds(d, "NOTEWORDS"));
  await A.ok("remove_board", { id: d, name: "A" });
  assert.ok(holds(d, "BOARDWORDS"));
  // an older client with no base, not even saying it is an agent
  const d2 = await make("design");
  await api("POST", `/api/artifacts/${d2}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 0, y: 0, w: 10, h: 10 }, html: "<p>BOARDWORDS</p>" }] });
  await api("POST", `/api/artifacts/${d2}/canvas/ops`, { ops: [{ op: "board.html", file: "A.dc.html", html: "<p>x</p>" }] });
  assert.ok(holds(d2, "BOARDWORDS"));
  const doc = await make("doc");
  await person.tab(doc, "TABWORDS\n");
  await api("PUT", `/api/artifacts/${doc}/files/doc/t1.md`, "x", "text/plain");
  assert.ok(holds(doc, "TABWORDS"));
  await person.tab(doc, "MOREWORDS\n", hashText("x"));
  await A.ok("edit_doc", { id: doc, edits: [{ find: "MOREWORDS", replace: "" }] });
  assert.ok(holds(doc, "MOREWORDS"));
  // a whiteboard, a deck, a design system
  const w = await make("whiteboard");
  await api("POST", `/api/artifacts/${w}/board/ops`, { ops: [{ op: "item.add", id: "a", item: { kind: "sticky", x: 0, y: 0, w: 10, h: 10, text: "STICKYWORDS" } }] });
  await api("POST", `/api/artifacts/${w}/board/ops`, { ops: [{ op: "item.update", id: "a", set: { text: "Agent" } }], ...agent });
  assert.ok(holds(w, "STICKYWORDS"));
  const s = await make("slides");
  const r = await api("POST", `/api/artifacts/${s}/deck/ops`, { ops: [{ op: "slide.add", html: "<h1>SLIDEWORDS</h1>", notes: "NOTESWORDS" }] });
  await api("POST", `/api/artifacts/${s}/deck/ops`, { ops: [{ op: "slide.update", slide: r.body.results[0].id, notes: "x" }], ...agent });
  assert.ok(holds(s, "NOTESWORDS"));
  await A.ok("remove_slide", { id: s, slide: r.body.results[0].id });
  assert.ok(holds(s, "SLIDEWORDS"));
  const ds = await make("design-system");
  await api("POST", `/api/artifacts/${ds}/ds/files`, { files: { "voice.md": "VOICEWORDS\n" } });
  await connect().refused("write_design_system", { id: ds, files: { "voice.md": null } }, UNREAD);
  await api("POST", `/api/artifacts/${ds}/ds/files`, { files: { "voice.md": null }, ...agent });
  assert.ok(holds(ds, "VOICEWORDS"));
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
  await A.refused("write_file", { id, path: "comments.json", content: "{}" }, /list_comments.*reply_to_comment.*resolve|hasn't read it/);
  await A.ok("read_file", { id, path: "comments.json" });
  await A.refused("write_file", { id, path: "comments.json", content: "{}" }, /list_comments.*reply_to_comment.*resolve/);
  const doc = await make("doc");
  assert.match((await api("PUT", `/api/artifacts/${doc}/files/doc/suggestions.json`, "{}", "text/plain")).body.error, /edit_doc \(suggest: true\)/);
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
  for (const bad of ['{"v":2,"pages":[null]}', '{"v":2,"items":{"a":null}}']) assert.ok(whyNotWrite("whiteboard", "whiteboard.json", bad), bad);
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
  // Kept up to 50 MB, the newest always.
  const big = Buffer.alloc(12 << 20, 1);
  for (let i = 0; i < 7; i++) { big[0] = i; await api("PUT", `/api/artifacts/${id}/files/assets/big.bin`, big, "application/octet-stream"); }
  const held = (await api("GET", `/api/artifacts/${id}/files?kept=1`)).body;
  assert.ok(held.reduce((n, k) => n + k.size, 0) <= 50 * 1048576 && held[0].path === "assets/big.bin");
  assert.ok((await api("GET", `/api/artifacts/${id}/storage`)).body.parts.some((p) => p.label === "Kept files"));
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
  // Reading broken suggestions makes no copies of them; writing them again keeps one.
  fs.writeFileSync(path.join(root, "doc/suggestions.json"), "[{");
  const copies = () => fs.readdirSync(path.join(root, "doc")).filter((n) => n.startsWith(".suggestions.json.unreadable-")).length;
  for (let i = 0; i < 3; i++) await api("GET", `/api/artifacts/${id}/doc/suggestions`);
  assert.equal(copies(), 0);
  await api("POST", `/api/artifacts/${id}/doc/tabs/t1/edits`, { edits: [{ find: "Two", replace: "Deux" }], suggest: true, as: "agent" });
  assert.equal(copies(), 1);
  fs.writeFileSync(path.join(root, "doc.json"), '{"tabs": [{"id": "t1", "title": "My Plan"');
  await api("POST", `/api/artifacts/${id}/doc/tabs`, { title: "More" });
  const tabs = fs.readdirSync(root).find((n) => n.startsWith(".doc.json.unreadable-"));
  assert.match(fs.readFileSync(path.join(root, tabs), "utf8"), /My Plan/);
  // A design system's history and a sheet's: their newest version is the files themselves.
  const ds = await make("design-system"), dw = (t) => api("POST", `/api/artifacts/${ds}/ds/files`, { files: { "voice.md": t } });
  await dw("ONE\n");
  const hist = path.join(S.dataDir, "artifacts", ds, ".ds-history");
  const ix = JSON.parse(fs.readFileSync(path.join(hist, "index.json"), "utf8"));
  for (const v of ix) v.at = v.startedAt = new Date(Date.now() - 3600e3).toISOString();
  fs.writeFileSync(path.join(hist, "index.json"), JSON.stringify(ix));
  await dw("TWO\n");
  fs.writeFileSync(path.join(hist, "index.json"), "[{");
  const list = (await api("GET", `/api/artifacts/${ds}/ds/versions`)).body;
  assert.equal(list.length, 2);
  await dw("THREE\n");
  const back = await api("POST", `/api/artifacts/${ds}/ds/versions/${list[1].id}/restore`, {});
  assert.equal(back.status, 200, back.text);
  assert.equal(disk(ds, "project/voice.md"), "ONE\n");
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
  await A.refused("write_file", { id, path: `../../${other}/files/notes.txt`, content: "x" }, /a path starts at assets\/ or project\//);
  await A.refused("read_file", { id: "..", path: "x" }, /a path starts at assets\/ or project\//);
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

test("the CLI: an empty --base is refused, and ops that write a board or notes over say what they read", async () => {
  const id = await make("design");
  await api("PUT", `/api/artifacts/${id}/files/notes.txt`, "By hand", "text/plain");
  let r = await cli(["put", id, "notes.txt", "--base", ""], { input: "agent" });
  assert.match(r.err, /--base needs a value \(it came in empty\)/);
  assert.equal(disk(id, "notes.txt"), "By hand");
  await cli(["ops", id], { input: JSON.stringify([{ op: "board.add", file: "A.dc.html", entry: { page: "p1", x: 0, y: 0, w: 10, h: 10 }, html: "<p>1</p>" }]) });
  const op = { op: "board.html", file: "A.dc.html", html: "<p>2</p>" };
  r = await cli(["ops", id], { input: JSON.stringify([op]) });
  assert.match(r.err, /nothing was written: A\.dc\.html.*"base"/);
  r = await cli(["ops", id], { input: JSON.stringify([{ ...op, base: contentHash("<p>1</p>") }]) });
  assert.equal(r.code, 0, r.err);
  const s = await make("slides");
  const made = await api("POST", `/api/artifacts/${s}/deck/ops`, { ops: [{ op: "slide.add", layout: "title", notes: "By hand" }] });
  const upd = { op: "slide.update", slide: made.body.results[0].id, notes: "x" };
  r = await cli(["deck-ops", s], { input: JSON.stringify([upd]) });
  const notesBase = /"notesBase": "(\w+)"/.exec(r.err)[1];
  assert.equal((await cli(["deck-ops", s], { input: JSON.stringify([{ ...upd, notesBase }]) })).code, 0);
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

test("several suggestions in one sentence are accepted one after another, in any order", async () => {
  let seed = 5;
  const R = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
  const { anchorIn } = await import("../viewer/doc-edits.js");
  const { parseDoc } = await import("../viewer/doc-md.js");
  const id = await make("doc"), base = "to be or to be or to be";
  for (let run = 0; run < 40; run++) {
    await person.tab(id, base + "\n");
    const blocks = parseDoc(base + "\n"), cuts = [...new Set(Array.from({ length: 6 }, () => R(base.length + 1)))].sort((a, b) => a - b), made = [];
    for (let k = 0; k + 1 < cuts.length; k += 2) {
      const [a, b] = [cuts[k], R(3) ? cuts[k + 1] : cuts[k]], text = a === b ? "new" : ["", "X", "to"][R(3)];
      const r = await api("POST", `/api/artifacts/${id}/doc/suggestions`, { tab: "t1", kind: "text", ...anchorIn(blocks, 0, a, b), text });
      made.push({ id: r.body.id, a, b, text });
    }
    let want = base;
    for (const m of [...made].reverse()) want = want.slice(0, m.a) + m.text + want.slice(m.b);
    while (made.length) {
      const m = made.splice(R(made.length), 1)[0];
      const r = await api("POST", `/api/artifacts/${id}/doc/suggestions/${m.id}/accept`, {});
      assert.equal(r.status, 200, `run ${run}: ${r.text}`);
    }
    assert.equal(disk(id, "doc/t1.md").trim().replace(/\s+/g, " "), want.trim().replace(/\s+/g, " "), `run ${run}`);
  }
});
