// What agents changed, from the agent's side: list_changes and undo_change (MCP), openrender changes and undo (CLI),
// and the MCP server telling two agents of one name apart.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T, client, name = "Claude";
let clock = Date.parse("2026-12-19T09:00:00Z");
before(async () => {
  S = await startServer({ watch: false, versionClock: () => clock });
  client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : Buffer.isBuffer(body) ? body : JSON.stringify(body) });
      if (raw && res.ok) return Buffer.from(await res.arrayBuffer());
      const j = await res.json();
      if (!res.ok) throw Object.assign(new ToolError(j?.error), { data: j });
      return j;
    },
  };
  T = makeTools({ client, link: (p) => "http://localhost:4398" + p, agent: () => name });
});
after(async () => { await S?.stop(); });

const tool = async (n, args) => { const t = await T.call(n, args); try { return JSON.parse(t); } catch { return t; } };
const http = async (method, p, body) => (await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined })).json();
const cli = (args) => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Claude" } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out, err }));
  p.stdin.end();
});
const text = async (id) => (await http("GET", `/api/artifacts/${id}/doc/tabs/t1`)).markdown;
const type = async (id, f) => http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: f(await text(id)) });

async function doc() {
  const { id } = await http("POST", "/api/artifacts", { type: "doc", title: "Plan" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Intro.\n\nMiddle.\n\nEnd.\n" });
  clock += 10 * 60000;
  await T.call("edit_doc", { id, edits: [{ find: "Middle.", replace: "The agent's middle." }, { find: "End.", replace: "The agent's end." }] });
  return id;
}

test("an agent lists what it changed and takes it back alone, then takes that undo back", async () => {
  const id = await doc();
  await type(id, (m) => m.replace("Intro.", "Intro, by the person."));
  const [c] = await tool("list_changes", { id });
  assert.equal(c.by, "Claude");
  assert.equal(c.what, "2 paragraphs changed");
  const full = await tool("list_changes", { id, change: c.change });
  assert.deepEqual(full.parts.map((p) => [p.before, p.after]), [["Middle.", "The agent's middle."], ["End.", "The agent's end."]]);
  const r = await tool("undo_change", { id });
  assert.equal(await text(id), "Intro, by the person.\n\nMiddle.\n\nEnd.\n");
  assert.ok(r.version && r.change);
  assert.match((await tool("list_changes", { id })).find((x) => x.change === c.change).undone, /by Claude/);
  await tool("undo_change", { id, change: r.change });
  assert.equal(await text(id), "Intro, by the person.\n\nThe agent's middle.\n\nThe agent's end.\n");
});

test("where the person edited the same words the agent is told, nothing is undone, and it calls again with what they chose", async () => {
  const id = await doc();
  await type(id, (m) => m.replace("The agent's middle.", "The agent's good middle."));
  const before = await text(id);
  const e = await T.call("undo_change", { id }).then(() => null, (x) => x);
  assert.ok(e instanceof ToolError);
  assert.match(e.message, /Nothing was undone/);
  assert.match(e.message, /it says now: .*good middle/);
  const change = /change: "(c[0-9a-f]+)"/.exec(e.message)?.[1], key = /^- (\S+): /m.exec(e.message)?.[1];
  assert.ok(change, `it names the change: ${e.message}`);
  assert.equal(await text(id), before);
  await tool("undo_change", { id, change, overlaps: { [key]: "keep" } });
  assert.equal(await text(id), "Intro.\n\nThe agent's good middle.\n\nEnd.\n");
});

test("an agent undoes its own latest change, not another agent's", async () => {
  const id = await doc();
  name = "Codex";
  try {
    await assert.rejects(T.call("undo_change", { id }), /You have no change here to undo\. list_changes/);
    clock += 1000;
    await T.call("edit_doc", { id, edits: [{ find: "Intro.", replace: "Intro by Codex." }] });
    await tool("undo_change", { id });
  } finally { name = "Claude"; }
  assert.equal(await text(id), "Intro.\n\nThe agent's middle.\n\nThe agent's end.\n");
});

test("the CLI: openrender changes and openrender undo, with --keep where someone edited since", async () => {
  const id = await doc();
  const list = await cli(["changes", id]);
  assert.equal(list.code, 0, list.err);
  assert.match(list.out, /^c[0-9a-f]+\t.*Claude.*2 paragraphs changed/m);
  await type(id, (m) => m.replace("The agent's end.", "The agent's end, longer."));
  const no = await cli(["undo", id]);
  assert.equal(no.code, 1);
  assert.match(no.err, /Nothing was undone/);
  assert.match(no.err, /--keep/);
  const yes = await cli(["undo", id, "--keep"]);
  assert.equal(yes.code, 0, yes.err);
  assert.equal(await text(id), "Intro.\n\nMiddle.\n\nThe agent's end, longer.\n");
});

test("the MCP server sends its own session, so two agents of one name keep apart", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "doc", title: "Two" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "One.\n\nTwo.\n" });
  clock += 10 * 60000;
  const server = () => {
    const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Claude" } });
    let buf = "", n = 0;
    const waits = new Map();
    p.stdout.on("data", (d) => { buf += d; let i; while ((i = buf.indexOf("\n")) >= 0) { const l = buf.slice(0, i); buf = buf.slice(i + 1); if (!l.trim()) continue; const m = JSON.parse(l); waits.get(m.id)?.(m); } });
    const send = (method, params) => new Promise((r) => { const k = ++n; waits.set(k, r); p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id: k, method, params }) + "\n"); });
    return { call: async (t, args) => (await send("tools/call", { name: t, arguments: args })).result, start: () => send("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } }), stop: () => p.kill() };
  };
  const a = server(), b = server();
  try {
    await a.start(); await b.start();
    const w = await a.call("edit_doc", { id, edits: [{ find: "One.", replace: "One by A." }] });
    assert.ok(!w.isError, JSON.stringify(w));
    await b.call("edit_doc", { id, edits: [{ find: "Two.", replace: "Two by B." }] });
    assert.equal((await tool("list_changes", { id })).length, 2);
    const u = await a.call("undo_change", { id });
    assert.ok(!u.isError, JSON.stringify(u));
    assert.equal(await text(id), "One.\n\nTwo by B.\n");
  } finally { a.stop(); b.stop(); }
});

test("writes a moment apart are one change, and an agent can take back only its last one, in every kind", async () => {
  // a design: two boards made, then a headline changed, all within a minute
  const { id } = await http("POST", "/api/artifacts", { type: "design", title: "Site" });
  clock += 10 * 60000;
  const read = async (f) => (await T.call("read_file", { id, path: `project/${f}.dc.html` }));
  const h = { html: "<h1>First words</h1>", w: 390, h: 844 };
  for (const name of ["Home", "About"]) { await T.call("add_board", { id, name, ...h }); clock += 1000; }
  await T.call("update_board", { id, name: "Home", html: "<h1>Other words</h1>" });
  let [c] = await tool("list_changes", { id });
  assert.deepEqual([c.writes, c.what, c.lastWrite], [3, "2 artboards added", "1 artboard changed"]);
  assert.deepEqual((await tool("list_changes", { id, change: c.change })).lastWrites, ["1 artboard changed", "1 artboard added", "1 artboard added"]);
  const r = await tool("undo_change", { id, writes: 1 });
  assert.deepEqual([r.what, r.writes], ["1 artboard changed", 1]);
  assert.match(await read("Home"), /First words/);
  assert.match(await read("About"), /First words/);
  // the rest is a change still, and goes whole; the undo of the last write can be taken back
  const left = (await tool("list_changes", { id })).filter((x) => !x.undoes && !x.undone);
  assert.deepEqual(left.map((x) => [x.what, x.writes]), [["2 artboards added", 2]]);
  await tool("undo_change", { id, change: r.change });
  assert.match(await read("Home"), /Other words/);
  await assert.rejects(T.call("undo_change", { id, change: c.change, writes: 0 }), /from 1/);

  // a sheet, whose undo is ops
  const s = (await http("POST", "/api/artifacts", { type: "sheet" })).id;
  clock += 10 * 60000;
  await T.call("set_cells", { id: s, at: "A1", values: [["Tea", 1], ["Milk", 2]] });
  await T.call("set_cells", { id: s, at: "B1", values: [[10], [20]] });
  await T.call("set_cells", { id: s, at: "A3", values: [["Bread"]] });
  await tool("undo_change", { id: s, writes: 2 });
  const shown = await T.call("get_sheet", { id: s });
  assert.match(shown, /Tea +\| 1[\s\S]*Milk \| 2/);
  assert.doesNotMatch(shown, /Bread|10|20/);
  await tool("undo_change", { id: s });
  assert.doesNotMatch(await T.call("get_sheet", { id: s }), /Tea/);
});

test("a plain undo takes back the last tool call, all it wrote, and says what still stands", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "doc" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "One.\n\nTwo.\n" });
  clock += 10 * 60000;
  await T.call("edit_doc", { id, edits: [{ find: "One.", replace: "Uno." }] });
  clock += 1000;
  // A tab made and filled is two writes of the server's, and one call.
  await T.call("write_doc", { id, tab: "new", title: "More", markdown: "More words.\n" });
  clock += 1000;
  await T.call("edit_doc", { id, edits: [{ find: "Two.", replace: "Due." }] });
  const tabs = async () => (await http("GET", `/api/artifacts/${id}/doc`)).tabs.length;
  assert.equal((await tool("list_changes", { id }))[0].writes, 3);
  // The user's own, in between.
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: `${await text(id)}\nMine.\n` });
  const one = await tool("undo_change", { id });
  assert.equal(await text(id), "Uno.\n\nTwo.\n\nMine.\n");
  assert.match(one.stillThere, /^2 earlier writes of yours, .*1\. .*; 2\. .*change: "c\w+" takes back all 2; only id again the newest of them/);
  assert.equal(await tabs(), 2);
  const two = await tool("undo_change", { id });
  assert.equal(await tabs(), 1);
  assert.match(two.stillThere, /^One earlier write of yours/);
  const three = await tool("undo_change", { id, change: /change: "(\w+)"/.exec(two.stillThere)[1] });
  assert.equal(three.stillThere, undefined);
  assert.equal(await text(id), "One.\n\nTwo.\n\nMine.\n");
});

test("many writes in one change: the last ones come apart, the whole still goes back to how it was", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "doc" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "Line 0.\n" });
  clock += 10 * 60000;
  for (let i = 1; i <= 20; i++) { await T.call("edit_doc", { id, edits: [{ find: `Line ${i - 1}.`, replace: `Line ${i}.` }] }); clock += 500; }
  await assert.rejects(T.call("undo_change", { id, writes: 15 }), /Only the last 12 writes/);
  await tool("undo_change", { id, writes: 3 });
  assert.equal(await text(id), "Line 17.\n");
  const { change } = (await tool("list_changes", { id })).find((x) => !x.undoes && !x.undone);
  await tool("undo_change", { id, change });
  assert.equal(await text(id), "Line 0.\n");
});

test("what was put back on the way isn't counted as changed", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "doc" });
  await http("PUT", `/api/artifacts/${id}/doc/tabs/t1`, { markdown: "One.\n\nTwo.\n" });
  clock += 10 * 60000;
  const edit = (find, replace) => T.call("edit_doc", { id, edits: [{ find, replace }] });
  await edit("One.", "Uno."); await edit("Two.", "Due."); await edit("Uno.", "One.");
  const [c] = await tool("list_changes", { id });
  assert.deepEqual([c.what, c.writes], ["1 paragraph changed", 3]);
  assert.deepEqual((await tool("list_changes", { id, change: c.change })).parts.map((p) => [p.before, p.after]), [["Two.", "Due."]]);
  await edit("Due.", "Two.");
  assert.match((await tool("list_changes", { id }))[0].what, /back as it was/);
});

test("one board, one sticky or one slide of a change goes back, and the rest of it stays", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "design", title: "App" });
  clock += 10 * 60000;
  const html = (w) => `<h1>${w}</h1>`, read = (f) => T.call("read_file", { id, path: `project/${f}.dc.html` });
  for (const name of ["Home", "Plans", "Menu"]) await T.call("add_board", { id, name, html: html(`${name} one`), w: 390, h: 844 });
  clock += 10 * 60000;
  await T.call("update_board", { id, name: "Home", html: html("Home two"), title: "Start" });
  await T.call("update_board", { id, name: "Plans", html: html("Plans two"), h: 900 });
  await T.call("add_board", { id, name: "Logged", html: html("Logged"), w: 390, h: 844 });
  const [c] = await tool("list_changes", { id });
  assert.deepEqual((await tool("list_changes", { id, change: c.change })).parts.map((p) => p.place).sort(), ["Home.dc.html", "Logged.dc.html", "Plans.dc.html"]);
  await assert.rejects(T.call("undo_change", { id, only: ["Nope"] }), /"Nope" isn't in that change; its places are .*Plans\.dc\.html/);
  const r = await tool("undo_change", { id, only: ["Plans"] });
  assert.equal(r.what, "1 artboard changed");
  const canvas = async () => JSON.parse((await T.call("get_canvas", { id })).replace(/\nbase:.*$/s, ""));
  assert.match(await read("Plans"), /Plans one/);
  assert.equal((await canvas()).boards["Plans.dc.html"].h, 844);
  assert.match(await read("Home"), /Home two/);
  assert.equal((await canvas()).boards["Home.dc.html"].title, "Start");
  assert.match(await read("Logged"), /Logged/);
  // the undo can be taken back, and what is left of the change still goes whole: the new board too
  await tool("undo_change", { id, change: r.change });
  assert.match(await read("Plans"), /Plans two/);
  await tool("undo_change", { id, change: c.change });
  assert.match(await read("Home"), /Home one/);
  assert.match(await read("Plans"), /Plans two/);
  assert.equal((await canvas()).boards["Logged.dc.html"], undefined);

  const w = (await http("POST", "/api/artifacts", { type: "whiteboard" })).id;
  clock += 10 * 60000;
  const made = (await tool("add_items", { id: w, items: [{ kind: "sticky", text: "one" }, { kind: "sticky", text: "two" }] })).added.map((x) => x.id);
  await tool("undo_change", { id: w, only: [made[0]] });
  const board = await T.call("get_whiteboard", { id: w });
  assert.doesNotMatch(board, /"one"/); assert.match(board, /"two"/);

  const k = (await http("POST", "/api/artifacts", { type: "slides" })).id;
  clock += 10 * 60000;
  for (const t of ["A", "B", "C"]) await T.call("add_slide", { id: k, layout: "title", text: { title: `${t} one` } });
  clock += 10 * 60000;
  await T.call("update_slide", { id: k, slide: "2", notes: "Say B" }); await T.call("remove_slide", { id: k, slide: "3" });
  await tool("undo_change", { id: k, only: ["2"] });
  const deck = await T.call("get_deck", { id: k });
  assert.doesNotMatch(deck, /Say B/); assert.doesNotMatch(deck, /C one/);

  const doc = (await http("POST", "/api/artifacts", { type: "doc" })).id;
  clock += 10 * 60000;
  await T.call("write_doc", { id: doc, markdown: "# Plan\n\nOne.\n\nTwo.\n\nThree.\n" });
  clock += 10 * 60000;
  // One paragraph of a doc's change (a row of What changed): that one goes back, the rest of the change and what the
  // person typed since stay.
  await T.call("edit_doc", { id: doc, edits: [{ find: "One.", replace: "One, shorter." }, { find: "Two.", replace: "Two, longer now." }, { find: "Three.", replace: "Three!" }] });
  await T.call("edit_doc", { id: doc, edits: [{ append: "Four." }] });
  const t = await http("GET", `/api/artifacts/${doc}/doc/tabs/t1`);
  await http("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: t.markdown.replace("Three!", "Three! Mine."), base: t.hash });
  await assert.rejects(T.call("undo_change", { id: doc, only: ["Nope"] }), /"Nope" isn't in that change; its places are .*Two, longer now\./);
  await tool("undo_change", { id: doc, only: ["Two, longer now."] });
  assert.equal((await http("GET", `/api/artifacts/${doc}/doc/tabs/t1`)).markdown, "# Plan\n\nOne, shorter.\n\nTwo.\n\nThree! Mine.\n\nFour.\n");
  // The rest is still one change, undone as one.
  await tool("undo_change", { id: doc });
  assert.equal((await http("GET", `/api/artifacts/${doc}/doc/tabs/t1`)).markdown, "# Plan\n\nOne.\n\nTwo.\n\nThree. Mine.\n");

  // Two places of one change that read the same (two lines put in) are two rows: undoing one leaves the other, and the
  // name they share is asked about rather than taking both.
  clock += 10 * 60000;
  const was = await http("GET", `/api/artifacts/${doc}/doc/tabs/t1`);
  await http("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "# Plan\n\nIntro.\n\nMiddle.\n\nEnd.\n", base: was.hash });
  clock += 10 * 60000;
  await T.call("edit_doc", { id: doc, edits: [{ find: "Intro.", replace: "Intro.\n\n---" }, { find: "End.", replace: "End.\n\n---" }, { find: "Middle.", replace: "Middle, better." }] });
  const [latest] = await tool("list_changes", { id: doc });
  const keys = (await http("GET", `/api/artifacts/${doc}/agent/changes/${latest.change}`)).parts.map((p) => p.key);
  assert.deepEqual(keys.filter((k) => /a line/.test(k)), ["t1:a line", "t1:a line (2)"]);
  await assert.rejects(T.call("undo_change", { id: doc, only: ["a line"] }), /"a line" is the name of 2 places/);
  await tool("undo_change", { id: doc, only: ["t1:a line (2)"] });
  assert.equal((await http("GET", `/api/artifacts/${doc}/doc/tabs/t1`)).markdown, "# Plan\n\nIntro.\n\n---\n\nMiddle, better.\n\nEnd.\n");
});

test("everything an agent did today is one call, and comments another agent is busy with are said", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "design", title: "Shared" });
  clock = Date.now();
  await T.call("add_board", { id, name: "Home", html: "<h1>One</h1>", w: 390, h: 844 });
  const all = await tool("list_changes", {});
  assert.deepEqual(all.filter((a) => a.id === id).map((a) => a.changes.map((c) => c.what)), [["1 artboard added"]]);
  await http("POST", `/api/artifacts/${id}/comments`, { text: "Bigger", anchor: { board: "Home.dc.html", x: 1, y: 1, cx: 1, cy: 1 }, page: "p1" });
  assert.ok(Array.isArray(await tool("list_comments", { id })), "its own work isn't another's");
  const other = makeTools({ client, link: (p) => p, agent: () => "Helper" });
  const said = (await other.run("list_comments", { id })).map((c) => c.text);
  assert.match(said[1], /is changing .* too \(1 artboard added/);
  // The same agent after a reconnect (another connection of the same name), once that one has stopped writing: its own
  // earlier work, not another's. A person's change since is still said.
  clock += 60000;
  const again = makeTools({ client, link: (p) => p, agent: () => name });
  const back = (await again.run("list_comments", { id })).map((c) => c.text).join("\n");
  assert.doesNotMatch(back, /is changing/, back);
  await http("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.update", file: "Home.dc.html", set: { title: "Start" } }] });
  const now = (await again.run("list_comments", { id })).map((c) => c.text).join("\n");
  assert.match(now, /The user changed .* s ago \(.*\): read what you change again first/, now);
  // Once this agent has changed it after the person, on another connection, the person's change is old news to it.
  clock += 1000;
  await T.call("add_board", { id, name: "After", html: "<h1>A</h1>", w: 390, h: 844 });
  clock += 10000;
  const third = (await makeTools({ client, link: (p) => p, agent: () => name }).run("list_comments", { id })).map((c) => c.text).join("\n");
  assert.doesNotMatch(third, /The user changed|is changing/, third);
  await assert.rejects(other.call("add_board", { id, name: "home", html: "x", w: 1, h: 1 }), /it is somebody's: look at it first/);
  // edits that no longer fit say why
  const path = "project/Home.dc.html";
  await other.call("read_file", { id, path });
  await T.call("edit_file", { id, path, edits: [{ find: "One", replace: "Two" }] });
  await assert.rejects(other.call("edit_file", { id, path, edits: [{ find: "One", replace: "Three" }] }), /Somebody changed the file after you read it/);
  assert.equal(JSON.parse(await other.call("duplicate_artifact", { id, title: "Next year" })).title, "Next year");
});

test("a part of a change goes back whole or not at all: nothing hangs on what is gone, a name of two places is asked about, and a refused undo can be asked again", async () => {
  const post = (id, p, body) => http("POST", `/api/artifacts/${id}/${p}`, body), made = async (type) => { const { id } = await http("POST", "/api/artifacts", { type }); clock += 10 * 60000; return id; };
  // a whiteboard: the section and a sticky an arrow joins go, the rest can still be moved and recoloured
  const w = await made("whiteboard");
  const ids = (await tool("add_items", { id: w, items: [{ ref: "s", kind: "section", title: "S", x: 0, y: 0, w: 600, h: 400 }, { ref: "k", kind: "sticky", text: "k", section: "s", x: 40, y: 60 }, { ref: "z", kind: "sticky", text: "z", x: 900, y: 60 }, { kind: "connector", from: "k", to: "z" }] })).added.map((x) => x.id);
  await tool("undo_change", { id: w, only: [ids[0], ids[2]] });
  const left = (await http("GET", `/api/artifacts/${w}/board`)).board.items;
  assert.deepEqual([left[ids[0]], left[ids[2]], left[ids[1]].parent], [undefined, undefined, undefined]);
  assert.equal(typeof left[ids[3]].to.x, "number");
  for (const ops of [[{ op: "item.update", id: ids[1], set: { x: 50 } }], [{ op: "item.update", id: ids[3], set: { color: "blue" } }]]) assert.equal((await post(w, "board/ops", { ops, client: "page" })).error, undefined);
  // a design: a board taken back with its page
  const d = await made("design"), html = (t) => `<h1>${t}</h1>`;
  const page = (await tool("add_page", { id: d, name: "Second" })), pid = page.id || page.page?.id || page.page;
  for (const n of ["Home", "Other"]) await T.call("add_board", { id: d, page: pid, name: n, html: html(n), w: 390, h: 844 });
  clock += 10 * 60000;
  await T.call("remove_page", { id: d, page: pid, force: true });
  await tool("undo_change", { id: d, only: ["Home"] });
  const c = (await http("GET", `/api/artifacts/${d}/canvas`)).canvas;
  assert.ok(c.pages.some((p) => p.id === c.boards["Home.dc.html"].page), "the page is there again");
  assert.equal(c.boards["Other.dc.html"], undefined);
  assert.equal((await post(d, "canvas/ops", { ops: [{ op: "board.update", file: "Home.dc.html", set: { x: 70 } }], client: "page" })).error, undefined);
  // a name two places have
  const e = await made("design");
  await T.call("add_board", { id: e, name: "Landing", title: "Home", html: html("L"), w: 390, h: 844 });
  await T.call("add_board", { id: e, name: "Home", title: "Start", html: html("H"), w: 390, h: 844 });
  await assert.rejects(T.call("undo_change", { id: e, only: ["Home"] }), /the name of 2 places .*"b:Landing\.dc\.html".*"b:Home\.dc\.html"/);
  await assert.rejects(T.call("undo_change", { id: e, only: [] }), /only is a list/);
  await tool("undo_change", { id: e, only: ["b:Home.dc.html"] });
  assert.deepEqual(Object.keys((await http("GET", `/api/artifacts/${e}/canvas`)).canvas.boards), ["Landing.dc.html"]);
  // refused because the person edited it since: the same words asked again mean the same write
  const n = await made("design");
  const notes = []; for (const t of ["one", "two", "three"]) { const r = await tool("add_note", { id: n, kind: "sticky", x: notes.length * 300, y: 0, text: t }); notes.push(r.id || r.note); }
  await post(n, "canvas/ops", { ops: [{ op: "note.update", id: notes[2], set: { text: "three by PERSON" } }], client: "page" });
  const [ch] = await tool("list_changes", { id: n });
  await assert.rejects(T.call("undo_change", { id: n, change: ch.change, writes: 1 }), /with change: "[^"]+", writes: 1 and overlaps/);
  assert.equal((await tool("list_changes", { id: n })).length, 1, "the change is whole again");
  const undone = await tool("undo_change", { id: n, change: ch.change, writes: 1, overlaps: "keep" });
  assert.equal(undone.places.length, 1, "the answer names what went back");
  const texts = async () => Object.values((await http("GET", `/api/artifacts/${n}/canvas`)).canvas.notes).map((x) => x.text).sort();
  assert.deepEqual(await texts(), ["one", "three by PERSON", "two"]);
});

test("what changed says what looks different, once for all the artboards it is on; a shared stylesheet and what only moved too", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "design", title: "Club app" });
  const page = (w) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><helmet><link rel="stylesheet" href="../assets/app.css"><style>.b{border-radius:999px;color:#111}</style></helmet><h1 style="font-size:44px">${w}</h1><a class="b" href="One.dc.html">Next</a></x-dc></body></html>`;
  await tool("write_file", { id, path: "assets/app.css", content: `/* ${"long ".repeat(400)} */\n.btn{background:purple;min-height:56px}\n.row{padding:9px}` });
  await tool("design_ops", { id, ops: [["One", "Joining"], ["Two", "Paying"], ["Three", "Leaving"]].map(([name, w]) => ({ op: "board.add", name, title: w, w: 390, h: 844, html: page(w) })).concat([{ op: "note.add", note: { kind: "sticky", x: 0, y: 900, text: "First you join" } }]) });
  clock += 10 * 60000;
  for (const n of ["One", "Two", "Three"]) await tool("edit_file", { id, path: `project/${n}.dc.html`, edits: [{ find: "border-radius:999px", replace: "border-radius:10px" }] });
  await tool("edit_file", { id, path: "project/Three.dc.html", edits: [{ find: "font-size:44px", replace: "font-size:38px" }, { find: 'href="One.dc.html"', replace: 'href="Two.dc.html"' }] });
  await tool("edit_file", { id, path: "assets/app.css", edits: [{ find: "background:purple;min-height:56px", replace: "background:green;min-height:64px" }] });
  let [c] = await tool("list_changes", { id }), { parts } = await tool("list_changes", { id, change: c.change });
  const of = (what) => parts.find((p) => p.what === what);
  assert.deepEqual(of("2 artboards changed"), { what: "2 artboards changed", where: ["Joining (One)", "Paying (Two)"], look: [".b: border-radius 999px → 10px"] });
  assert.deepEqual(of("artboard changed").look, [".b: border-radius 999px → 10px", "h1 “Leaving”: font-size 44px → 38px", "a “Next”: href One.dc.html → Two.dc.html"]);
  assert.deepEqual(of("file changed").look, [".btn: background purple → green, min-height 56px → 64px"]);
  // to another page: one line for the artboards, one for the notes, with the page's name
  clock += 10 * 60000;
  const p = JSON.parse(await T.call("add_page", { id, name: "Ready to build" })).page, note = Object.keys((await http("GET", `/api/artifacts/${id}/canvas`)).canvas.notes)[0];
  await tool("design_ops", { id, ops: [{ op: "board.update", file: "One", set: { page: p.id ?? p } }, { op: "board.update", file: "Two", set: { page: p.id ?? p, x: 470 } }, { op: "note.update", id: note, set: { page: p.id ?? p } }] });
  [c] = await tool("list_changes", { id }); ({ parts } = await tool("list_changes", { id, change: c.change }));
  assert.deepEqual(of("2 artboards moved to the page Ready to build").where, ["Joining (One)", "Paying (Two)"]);
  assert.equal(of("note moved to the page Ready to build").where, "First you join");
});

test("a comment is said on the page its artboard is on now", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "design", title: "Moved" });
  await tool("design_ops", { id, ops: [{ op: "board.add", name: "Home", w: 390, h: 844, html: "<h1>Home</h1>" }] });
  const first = (await http("GET", `/api/artifacts/${id}/canvas`)).canvas.pages[0].id;
  await http("POST", `/api/artifacts/${id}/comments`, { text: "bigger", anchor: { board: "Home.dc.html", x: 10, y: 10 }, page: first });
  const p = JSON.parse(await T.call("add_page", { id, name: "Ready to build" })).page;
  await tool("design_ops", { id, ops: [{ op: "board.update", file: "Home", set: { page: p.id ?? p } }] });
  const list = await tool("list_comments", { id }), t = (list.threads || list.comments || list)[0];
  assert.equal(t.page.name, "Ready to build");
});

test("an agent lays a shape behind the artboards, and takes it out again; behind is true or false", async () => {
  const { id } = await http("POST", "/api/artifacts", { type: "design", title: "Ferry" });
  await T.call("design_ops", { id, ops: [{ op: "note.add", id: "ground", note: { kind: "rect", x: 0, y: 0, w: 900, h: 600, fill: "#eef4ea", behind: true } }] });
  const at = async () => (await http("GET", `/api/artifacts/${id}/canvas`)).canvas.notes.ground.behind;
  assert.equal(await at(), true);
  await assert.rejects(T.call("design_ops", { id, ops: [{ op: "note.update", id: "ground", set: { behind: "yes" } }] }), /behind must be true or false/);
  await T.call("design_ops", { id, ops: [{ op: "note.update", id: "ground", set: { behind: false } }] });
  assert.ok(!(await at()));
});
