// The MCP slide tools over stdio: make a deck, add slides from layouts and html, read it, write a slide (and be
// refused when it changed meanwhile), notes, skip, transitions, sections, move, remove, size and background.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "", next = 1, stderr = "";
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  p.stderr.on("data", (d) => (stderr += d));
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    const t = setTimeout(() => reject(new Error(`no answer to ${method}; stderr: ${stderr}`)), 8000);
    waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) }) + "\n");
  });
  return {
    request,
    notify(method) { p.stdin.write(JSON.stringify({ jsonrpc: "2.0", method }) + "\n"); },
    async tool(name, args) {
      const m = await request("tools/call", { name, arguments: args });
      assert.ok(m.result, JSON.stringify(m));
      return { isError: m.result.isError, text: m.result.content[0].text };
    },
    async ok(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, false, `${name}: ${r.text}`);
      try { return JSON.parse(r.text); } catch { return r.text; }
    },
    end() { p.stdin.end(); return exited; },
  };
}

let S, C, id;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_DATA: S.dataDir, OPENRENDER_AGENT_NAME: "Test agent" });
  await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } });
  C.notify("notifications/initialized");
});
after(async () => { await C.end(); await S.stop(); });

test("the slide tools are listed, and create_artifact makes a deck", async () => {
  const list = await C.request("tools/list");
  const names = list.result.tools.map((t) => t.name);
  for (const n of ["get_deck", "add_slide", "write_slide", "update_slide", "move_slide", "remove_slide", "set_deck"]) assert.ok(names.includes(n), n);
  const made = await C.ok("create_artifact", { type: "slides", title: "Agent deck" });
  assert.equal(made.type, "slides");
  id = made.id;
  const d = await C.ok("get_deck", { id });
  assert.equal(d.slides.length, 0);
  assert.match(d.tip, /add_slide/);
  assert.match(d.size, /16:9 \(1920 × 1080\)/);
});

test("add_slide fills a layout, takes html, and goes after a slide", async () => {
  const a = await C.ok("add_slide", { id, layout: "title", text: { title: "Q3 in one line", subtitle: "For the board" }, notes: "Open with the number." });
  assert.equal(a.number, 1);
  const b = await C.ok("add_slide", { id, layout: "bullets", text: { title: "What changed", points: ["Revenue up", "Churn down"] } });
  const c = await C.ok("add_slide", { id, html: '<h2 class="t-h2">Own markup</h2><p class="t-body">Made by hand.</p>', after: "1", transition: "fade" });
  assert.equal(c.number, 2);
  const d = await C.ok("get_deck", { id });
  assert.deepEqual(d.slides.map((s) => s.id), [a.added, c.added, b.added]);
  assert.deepEqual(d.slides[0].words, ["Q3 in one line", "For the board"]);
  assert.equal(d.slides[0].notes, "Open with the number.");
  assert.equal(d.slides[0].layout, "title");
  assert.deepEqual(d.slides[2].words, ["What changed", "Revenue up", "Churn down"]);
  assert.equal(d.slides[1].transition, "fade");
  // A placeholder left empty reads as one.
  await C.ok("add_slide", { id, layout: "quote" });
  const q = (await C.ok("get_deck", { id, slide: "4" })).slides[0];
  assert.deepEqual(q.words, ["[placeholder: “A line worth remembering.”]", "[placeholder: Who said it]"]);
  const bad = await C.tool("add_slide", { id, layout: "nope" });
  assert.equal(bad.isError, true);
});

test("write_slide writes the file, and is refused when the user changed it since it was read", async () => {
  const d = await C.ok("get_deck", { id, slide: "1", html: true });
  const s = d.slides[0];
  assert.match(s.html, /<link rel="stylesheet" href=".\/theme.css">/);
  const w = await C.ok("write_slide", { id, slide: s.id, html: s.html.replace("Q3 in one line", "Q3 in a word") });
  assert.equal(w.written, s.id);
  // Read again, then the user changes the slide, then the agent writes: refused.
  const again = (await C.ok("get_deck", { id, slide: s.id, html: true })).slides[0];
  const text = await (await fetch(`${S.url}/api/artifacts/${id}/files/project/${s.file}`)).text();
  const res = await fetch(`${S.url}/api/artifacts/${id}/deck/ops`, { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ ops: [{ op: "slide.html", slide: s.id, html: text.replace("For the board", "For the team") }] }) });
  assert.equal(res.status, 200);
  const refused = await C.tool("write_slide", { id, slide: s.id, html: again.html.replace("Q3 in a word", "Lost") });
  assert.equal(refused.isError, true);
  assert.match(refused.text, /Nothing was written: slide \w+ changed since you read it/);
  const now = (await C.ok("get_deck", { id, slide: s.id })).slides[0];
  assert.deepEqual(now.words, ["Q3 in a word", "For the team"]);
});

test("update_slide, move_slide, remove_slide and set_deck", async () => {
  const u = await C.ok("update_slide", { id, slide: "3", notes: "Two points only.", skip: true, transition: "magic", section: "Results" });
  assert.ok(u.new_section);
  let d = await C.ok("get_deck", { id });
  assert.equal(d.slides[2].skip, true);
  assert.equal(d.slides[2].transition, "magic");
  assert.equal(d.slides[2].section, "Results");
  assert.deepEqual(d.sections, ["Results"]);
  const moved = d.slides[2].id;
  await C.ok("move_slide", { id, slide: moved, to: 1 });
  d = await C.ok("get_deck", { id });
  assert.equal(d.slides[0].id, moved);
  await C.ok("move_slide", { id, slide: moved, after: "2" });
  d = await C.ok("get_deck", { id });
  assert.equal(d.slides[1].id, moved);
  const r = await C.ok("remove_slide", { id, slide: "4" });
  assert.equal(r.left, 3);
  const set = await C.ok("set_deck", { id, size: "4:3", background: "#fafaf7" });
  assert.equal(set.size, "4:3");
  assert.equal(set.background, "#fafaf7");
  d = await C.ok("get_deck", { id });
  assert.match(d.size, /1440 × 1080/);
  await C.ok("set_deck", { id, theme_css: ":root { --ink: #000; }\n.t-h2 { font-size: 60px; }\n" });
  const css = await (await fetch(`${S.url}/api/artifacts/${id}/files/project/theme.css`)).text();
  assert.match(css, /font-size: 60px/);
  const wrongType = await C.tool("get_deck", { id: (await C.ok("create_artifact", { type: "doc" })).id });
  assert.equal(wrongType.isError, true);
});

test("a slide written as markup for its body keeps its layout; a <body> of its own says another, or none", async () => {
  const deck = (await C.ok("create_artifact", { type: "slides" })).id;
  const s = (await C.ok("add_slide", { id: deck, layout: "title", text: { title: "Orders" } })).added;
  const bodyOf = async () => /<body[^>]*>/.exec((await C.ok("get_deck", { id: deck, html: true, slide: s })).slides[0].html)[0];
  await C.ok("write_slide", { id: deck, slide: s, html: "<p class=\"t-eyebrow\">May</p><h1 class=\"t-display\">Orders fell</h1>" });
  assert.equal(await bodyOf(), '<body class="slide layout-title">');
  await C.ok("write_slide", { id: deck, slide: s, html: "<body class=\"slide layout-quote\"><h1>Orders fell</h1></body>" });
  assert.equal(await bodyOf(), '<body class="slide layout-quote">');
  await C.ok("write_slide", { id: deck, slide: s, html: "<body><h1>Orders fell</h1></body>" });
  assert.equal(await bodyOf(), '<body class="slide">');
});
