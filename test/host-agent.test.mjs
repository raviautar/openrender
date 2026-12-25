// Agents on the hosted site (site/lib/supabase/agent.mjs), over the stand-in database: what they are told and offered,
// each signing with the name its person gave its token, and that one sees and checks what it made, with the browser that
// function carries.

import test from "node:test";
import assert from "node:assert/strict";
import { readXlsx, xlsx as toXlsx } from "../lib/xlsx.mjs";
import fs from "node:fs";
import http from "node:http";
import { register } from "node:module";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

// The site's own packages aren't installed for these tests: the one call made with a client of the site's own asks here.
const client = `data:text/javascript,${encodeURIComponent(`export const createClient = (url, key, o) => ({
  rpc: async (name) => { const r = await fetch(url + "/rest/v1/rpc/" + name, { method: "POST", headers: { apikey: key, ...o.global.headers } }); return { data: await r.json(), error: null }; },
});`)}`;
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (s, c, next) => (s === "@supabase/supabase-js" ? { url: ${JSON.stringify(client)}, shortCircuit: true } : next(s, c));`)}`);
const { createMcp, personForToken, newToken } = await import("../site/lib/supabase/agent.mjs");

// Two people's tokens and the two calls the site makes for one: whose it is (as the token), its name (as the service).
async function site(t, tokens) {
  const asked = { names: 0, whoami: 0 };
  const server = http.createServer((req, res) => {
    asked.whoami++;
    const known = tokens.some((x) => x.token === req.headers["x-openrender-token"]);
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(known ? [{ id: "ann", email: "ann@example.invalid" }] : []));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const service = { down: false, from: (table) => { assert.equal(table, "agent_tokens"); return { select: (c) => { assert.equal(c, "name"); return { eq: (k, hash) => { assert.equal(k, "token_hash"); return { maybeSingle: async () => { asked.names++; return service.down ? { data: null, error: { message: "gone" } } : { data: { name: tokens.find((x) => x.hash === hash)?.name }, error: null }; } }; } }; } }; } };
  const person = (token, o = { service }) => personForToken(`http://127.0.0.1:${server.address().port}`, "anon", token, o);
  return { asked, service, person };
}
const call = async (mcp, ctx, name, args, meta) => { const r = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args, ...(meta ? { _meta: meta } : {}) } }, ctx)).json; return { error: !!(r.error || r.result.isError), text: r.error?.message || r.result.content.map((c) => c.text).join("\n") }; };

test("each token's agent signs with the token's name, and two of one name are still two", async (t) => {
  const tokens = ["Claude Code", "Codex", "Codex"].map((name) => ({ name, ...newToken() })), s = await site(t, tokens), w = hosted(t), ann = w.person("ann");
  const mcp = createMcp({ host: { handle: (r, ctx) => w.host().handle(r, ctx) }, repoRoot: ROOT, siteUrl: "http://localhost" });
  const ctx = [];
  for (const x of tokens) ctx.push({ ...(await s.person(x.token)), supabase: ann.ctx.supabase });
  assert.deepEqual(ctx.map((c) => c.agent.name), ["Claude Code", "Codex", "Codex"]);
  assert.equal(new Set(ctx.map((c) => c.agent.session)).size, 3);
  for (const [i, x] of tokens.entries()) assert.ok(!x.hash.includes(ctx[i].agent.session) && !x.token.includes(ctx[i].agent.session));

  const id = await ann.doc("Notes", "One.\n\nTwo.\n\nThree.\n");
  for (const [i, word] of ["One", "Two", "Three"].entries()) { const r = await call(mcp, ctx[i], "edit_doc", { id, edits: [{ find: `${word}.`, replace: `${word} by ${i}.` }] }); assert.ok(!r.error, r.text); }
  const list = (await ann.call("GET", `/api/artifacts/${id}/agent`)).body.changes;
  assert.deepEqual(list.map((c) => c.agent.name), ["Codex", "Codex", "Claude Code"]);
  // "Your latest" is its own, also when another of the same name was later.
  const r = await call(mcp, ctx[1], "undo_change", { id });
  assert.ok(!r.error, r.text);
  const now = (await ann.call("GET", `/api/artifacts/${id}/doc/tabs/t1`)).body.markdown;
  assert.match(now, /One by 0\.[^]*Two\.[^]*Three by 2\./);
  // An agent that says its own name keeps it.
  await call(mcp, ctx[0], "edit_doc", { id, edits: [{ find: "Two.", replace: "Twice." }] }, { agent: "Reviewer" });
  assert.equal((await ann.call("GET", `/api/artifacts/${id}/agent`)).body.changes[0].agent.name, "Reviewer");
});

test("the name is asked for once; without it the agent works on as Agent, and a token that isn't valid is nobody", async (t) => {
  const tokens = ["Mine", "Other"].map((name) => ({ name, ...newToken() })), s = await site(t, tokens), err = console.error;
  console.error = () => {};
  t.after(() => { console.error = err; });
  for (let i = 0; i < 3; i++) assert.equal((await s.person(tokens[0].token)).agent.name, "Mine");
  assert.deepEqual(s.asked, { names: 1, whoami: 3 });
  s.service.down = true;
  const p = await s.person(tokens[1].token);
  assert.equal(p.agent.name, null);
  s.service.down = false;
  assert.equal((await s.person(tokens[1].token)).agent.name, "Other");
  assert.equal((await s.person(newToken().token)).user, null);
  assert.equal((await s.person(newToken().token, {})).user, null);
  const w = hosted(t), ann = w.person("ann"), id = await ann.doc("Notes", "One.\n"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "http://localhost" });
  await call(mcp, { ...p, supabase: ann.ctx.supabase }, "edit_doc", { id, edits: [{ find: "One.", replace: "Two." }] });
  assert.equal((await ann.call("GET", `/api/artifacts/${id}/agent`)).body.changes[0].agent.name, "Agent");
});

test("what agents are told is so, and nothing is offered that is always refused", async (t) => {
  const w = hosted(t), ann = w.person("ann"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const ask = async (method) => (await mcp.handle({ jsonrpc: "2.0", id: 1, method, params: {} }, ctx)).json.result;
  const list = (await ask("tools/list")).tools.map((x) => x.name), { instructions } = await ask("initialize");
  // Nothing that works only on the person's own computer is in the texts, and nothing is left over of what was taken out of them.
  const { tools } = await ask("tools/list"), texts = JSON.stringify(tools);
  assert.doesNotMatch(texts, /motion|animation|create_code|import_(?!file)|Mermaid diagram|MP4|on this computer/);
  assert.deepEqual(tools.find((x) => x.name === "create_artifact").inputSchema.properties.type.enum, ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "design-system"]);
  for (const no of ["get_motion", "edit_motion", "write_motion", "sync_design_system", "open_url", "create_code", "get_render_storage"]) {
    assert.ok(!list.includes(no), no);
    // Said in a sentence an agent can pass on, not "unknown tool": it may know the tool from OpenRender on a computer.
    const r = await call(mcp, ctx, no, {});
    assert.ok(r.error, no);
    assert.match(r.text, /^[A-Z].* works? in OpenRender on (your|their) own computer\. [^]*\.$/, `${no}: ${r.text}`);
  }
  for (const no of ["list_folders", "edit_folder"]) assert.deepEqual(await call(mcp, ctx, no, { name: "Work" }), { error: true, text: "Folders and the archive aren't on the hosted site yet." });
  assert.deepEqual(await call(mcp, ctx, "list_artifacts", { archived: true }), { error: true, text: "Folders and the archive aren't on the hosted site yet." });
  assert.match((await call(mcp, ctx, "no_such_tool", {})).text, /unknown tool/);
  for (const [, name] of instructions.matchAll(/\b([a-z]+_[a-z_]+)\b/g)) assert.ok(list.includes(name), `${name} is named and there`);
  // base: refused without it, taken with the one that was read, though nothing is remembered in between.
  const id = await ann.doc("Notes", "One.\n"), read = await call(mcp, ctx, "get_doc", { id }), base = /base: (\S+)/.exec(read.text)[1];
  const blind = await call(mcp, ctx, "write_doc", { id, markdown: "Two.\n" });
  assert.ok(blind.error, blind.text);
  const r = await call(mcp, ctx, "write_doc", { id, markdown: "Two.\n", base });
  assert.ok(!r.error, r.text);
  const file = await call(mcp, ctx, "export_artifact", { id, format: "md" });
  assert.match(file.text, /https:\/\/site\.example\/api\/artifacts\//);
});

// An agent there has only this server, no plugin and no skills: what create_artifact says about a type sent it to "the data
// skill", which it couldn't read, and it guessed how a dashboard's scripts get their rows.
test("an agent on the site can read how each type is built, and no answer sends it to a skill it hasn't got", async (t) => {
  const w = hosted(t), ann = w.person("ann"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const { tools } = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, ctx)).json.result, guides = tools.find((x) => x.name === "read_skill").inputSchema.properties.name.enum;
  for (const type of ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "design-system"]) {
    const made = await call(mcp, ctx, "create_artifact", { type, title: "One" });
    assert.ok(!made.error, made.text);
    const { how } = JSON.parse(made.text), names = [...how.matchAll(/read_skill ([a-z-]+)/g)].map((m) => m[1]);
    assert.doesNotMatch(how, /\b[a-z-]+ skill\b/i, type);
    assert.ok(names.includes("openrender") && names.length > 1, `${type}: ${names}`);
    for (const name of names) assert.ok(guides.includes(name), `${type}: ${name}`);
  }
  for (const name of guides) { const r = await call(mcp, ctx, "read_skill", { name }); assert.ok(!r.error && r.text.length > 4000, name); assert.match(r.text, /^On the hosted site: [^]*?\n\n# /); assert.doesNotMatch(r.text, /^description:/m); }
  assert.match((await call(mcp, ctx, "read_skill", { name: "../package" })).text, /name is one of/);
});

const agent = (t, opts) => {
  const site = hosted(t), ann = site.person("ann"), mcp = createMcp({ host: site.newHost(opts), repoRoot: ROOT, siteUrl: "https://site.example" });
  const rpc = async (method, params) => (await mcp.handle({ jsonrpc: "2.0", id: 1, method, params }, ann.ctx)).json.result;
  const raw = (name, args) => rpc("tools/call", { name, arguments: args });
  const call = async (name, args) => { const r = await raw(name, args), text = r.content.find((c) => c.type === "text").text; assert.ok(!r.isError, text); try { return JSON.parse(text); } catch { return text; } };
  return { rpc, raw, call };
};

test("hosted: a file comes in with the call: a CSV or an Excel file into a sheet, Markdown into a doc; a path is refused with how", async (t) => {
  const w = hosted(t), ann = w.person("ann"), mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "b".repeat(16) } };
  const { tools } = (await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, ctx)).json.result, it = tools.find((x) => x.name === "import_file");
  assert.ok(it && !it.inputSchema.properties.path && it.inputSchema.properties.content && it.inputSchema.properties.base64, "offered without path");
  const csv = "Region,Units\nNorth,12\nSouth,7\n";
  const made = await call(mcp, ctx, "import_file", { name: "units.csv", content: csv, title: "Units" });
  assert.ok(!made.error, made.text);
  const id = /\/a\/([\w-]{12})/.exec(made.text)[1];
  assert.match(made.text, /^Made the sheet "Units" \(\w+\) from units\.csv, 3 rows/);
  const read = await call(mcp, ctx, "get_sheet", { id });
  assert.match(read.text, /North[^]*12[^]*South[^]*7/);
  // An Excel file as bytes, into the same sheet as a tab of its own. (Not the sheet's own export as it is: that one names
  // the sheet, and comes back onto it as its changes, here none.)
  const own = (await ann.call("GET", `/api/artifacts/${id}/sheet/export?format=xlsx`)).body;
  assert.ok(Buffer.isBuffer(own) && own.length > 100, `an .xlsx to send: ${JSON.stringify(own).slice(0, 200)}`);
  const back = await call(mcp, ctx, "import_file", { name: "units.xlsx", base64: own.toString("base64") });
  assert.match(back.text, /nothing in its cells differs from the sheet as it was sent/, "its own export: onto it, nothing to take");
  const xlsx = toXlsx(readXlsx(own));
  const more = await call(mcp, ctx, "import_file", { name: "units.xlsx", base64: xlsx.toString("base64"), id });
  assert.ok(!more.error, more.text);
  assert.match(more.text, /^Added to "Units"/);
  const doc = await call(mcp, ctx, "import_file", { name: "plan.md", content: "# The plan\n\nBake on Friday.\n" });
  assert.ok(!doc.error, doc.text);
  assert.match(doc.text, /^Made the doc "The plan"/);
  // plain text: a doc of its words, or a sheet when its lines are plainly a table
  assert.match((await call(mcp, ctx, "import_file", { name: "Notes.txt", content: "Bake on Friday.\nCall Ann, she has the tins.\n" })).text, /^Made the doc "Notes"/);
  assert.match((await call(mcp, ctx, "import_file", { name: "Units.txt", content: csv })).text, /^Made the sheet "Units" \([\w-]+\) from Units\.txt, 3 rows/);
  // A path: an address to send that file to (test/host-upload.test.mjs); a site without its secret says how instead.
  assert.match((await call(mcp, ctx, "import_file", { path: "/Users/someone/units.csv" })).text, /can't take a file sent to it: send it in the call, as content [^]* or base64, with name/);
  for (const [args, said] of [[{ content: csv }, /name is the file's name with its ending/],
    [{ name: "units.csv", content: csv, base64: "AAAA" }, /not both/], [{ name: "a.png", base64: "AAAA" }, /takes \.pptx, \.md, \.txt, \.docx, \.xlsx/]]) {
    const r = await call(mcp, ctx, "import_file", args);
    assert.ok(r.error, JSON.stringify(args));
    assert.match(r.text, said);
  }
  // The old names still work, the same way.
  const old = await call(mcp, ctx, "import_sheet", { name: "u.tsv", content: "a\tb\n1\t2\n" });
  assert.ok(!old.error, old.text);
});

test("hosted: nothing is remembered between calls, so the tools ask for the base, and a write without it is told how", async (t) => {
  const { rpc, raw, call } = agent(t);
  const { tools } = await rpc("tools/list");
  const base = tools.find((x) => x.name === "write_doc").inputSchema.properties.base.description;
  assert.match(base, /Always give it/);
  assert.doesNotMatch(JSON.stringify(tools), /last reads?'s? when left out/);
  const { id } = await call("create_artifact", { type: "doc", title: "T" });
  const first = await call("write_doc", { id, markdown: "One.\n" });
  const r = await raw("write_doc", { id, markdown: "Two.\n" });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /call write_doc again with the base/);
  await call("write_doc", { id, markdown: "Two.\n", base: first.base });
  assert.equal((await call("undo_change", { id, writes: 1 })).writes, 1);
  assert.match(await call("get_doc", { id }), /One\./);
});

test("hosted: an agent's own words stay its own when its next call reaches another server", async (t) => {
  const w = hosted(t), ann = w.person("ann"), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const [one, two] = [w.host(), w.newHost()].map((host) => createMcp({ host, repoRoot: ROOT, siteUrl: "http://localhost" }));
  const id = await ann.doc("Notes", "Its own.\n");
  let r = await call(one, ctx, "edit_doc", { id, edits: [{ find: "Its own.", replace: "First words." }] });
  assert.ok(!r.error, r.text);
  for (const [mcp, from, to] of [[two, "First words.", "Second words."], [one, "Second words.", "Third words."]]) {
    r = await call(mcp, ctx, "edit_doc", { id, edits: [{ find: from, replace: to }] });
    assert.ok(!r.error, r.text);
    const read = await call(mcp, ctx, "get_doc", { id });
    r = await call(mcp === one ? two : one, ctx, "write_doc", { id, markdown: `${to}\n\nAnd more.\n`, base: /base: (\S+)/.exec(read.text)[1] });
    assert.ok(!r.error, r.text);
  }
  // A sheet's cells too.
  const sid = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Numbers" })).body.id;
  for (const [mcp, v] of [[one, "a"], [two, "b"], [one, "c"]]) { r = await call(mcp, ctx, "edit_sheet", { id: sid, ops: [{ op: "cells.set", sheet: "s1", at: "A1", values: [[v]] }] }); assert.ok(!r.error, r.text); }
  // Its own words aren't said as written over, nor as something it hadn't read. There is nothing a confirm would answer.
  assert.doesNotMatch(r.text, /wrote over|hadn't read/);
  const { tools } = (await one.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, ctx)).json.result;
  assert.deepEqual(tools.filter((x) => x.inputSchema.properties.confirm).map((x) => x.name), []);
});

test("hosted: a dashboard made from a sheet by an older OpenRender knows its sheet on a server that never opened it", async (t) => {
  const w = hosted(t), ann = w.person("ann"), two = w.newHost();
  const sheet = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Sales" })).body.id;
  await ann.call("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Region", "Shop", "Sales"], ["North", "A", 100], ["North", "B", 200], ["Total", null, 300]] }] });
  const id = (await ann.call("POST", "/api/artifacts", { type: "data", title: "Old" })).body.id, at = `/api/artifacts/${id}/dash`;
  const d = JSON.parse(fs.readFileSync(new URL("./fixtures/old-sheet-dashboard.json", import.meta.url), "utf8").replaceAll("SHEET", sheet));
  const made = await ann.call("POST", `${at}/write`, { writes: [{ op: "set", path: "dash/params", data: d.params }, ...Object.entries(d.datasets).map(([k, x]) => ({ op: "set", path: `datasets/${k}`, data: x })), { op: "set", path: "files/parts.js", data: { text: d.parts } }, { op: "set", path: "files/index.html", data: { text: d.page } }] });
  assert.equal(made.status, 200);
  assert.deepEqual((await ann.call("GET", at, null, two)).body.old, { sheet, title: "Sales" });
  const three = w.newHost(), r = await ann.call("POST", `${at}/remake`, {}, three);
  assert.equal(r.status, 200, JSON.stringify(r.body));
});

test("hosted: a dashboard of a sheet by month says the next month is in the sheet, and is made again with it, each on another server", async (t) => {
  const w = hosted(t), ann = w.person("ann");
  const sheet = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Budget" })).body.id, ops = (list, on) => ann.call("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: list }, on);
  await ops([{ op: "cells.set", at: "A1", values: [["Post", "Jan", "Feb", "Mar"], ["Rent", 900, 940, 940], ["Gas", 60, 72, 70], ["Bus", 45, 30, 41]] }]);
  const id = (await ann.call("POST", `/api/artifacts/${sheet}/turn-into`, { to: "data" })).body.id, at = `/api/artifacts/${id}/dash`;
  assert.equal((await ann.call("GET", at, null, w.newHost())).body.old, undefined);
  await ops([{ op: "cells.set", at: "E1", values: [["Apr"], [950], [51], [38]] }], w.newHost());
  assert.deepEqual((await ann.call("GET", at, null, w.newHost())).body.old, { sheet, title: "Budget", months: ["Apr"] });
  const r = await ann.call("POST", `${at}/remake`, {}, w.newHost()); assert.equal(r.status, 200, JSON.stringify(r.body));
  const now = (await ann.call("GET", at, null, w.newHost())).body; assert.equal(now.old, undefined); assert.ok(Object.values(now.datasets).some((x) => x.source.columns?.includes("Apr")));
});

test("hosted: an empty dashboard is drawn from a sheet, on a server that opened neither", async (t) => {
  const w = hosted(t), ann = w.person("ann");
  const sheet = (await ann.call("POST", "/api/artifacts", { type: "sheet", title: "Costs" })).body.id;
  await ann.call("POST", `/api/artifacts/${sheet}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Rent"], ["January", 900], ["February", 950]] }] });
  const id = (await ann.call("POST", "/api/artifacts", { type: "data" })).body.id, at = `/api/artifacts/${id}`;
  const r = await ann.call("POST", `${at}/dash/start`, { artifact: sheet }, w.newHost());
  assert.equal(r.status, 200, JSON.stringify(r.body));
  const three = w.newHost(), now = (await ann.call("GET", `${at}/dash`, null, three)).body;
  assert.ok(now.files["parts.js"]);
  assert.equal(Object.values(now.datasets)[0].source.artifact, sheet);
  assert.equal((await ann.call("GET", at, null, three)).body.title, "Costs (dashboard)");
  const bob = await w.person("bob").call("POST", "/api/artifacts", { type: "data" });
  assert.equal((await w.person("bob").call("POST", `/api/artifacts/${bob.body.id}/dash/start`, { artifact: sheet })).status, 404, "somebody else's sheet isn't there for them");
});

test("hosted: a new logo goes into a design system, and one that is there is asked about", async (t) => {
  const { raw, call } = agent(t), png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const { id } = await call("create_artifact", { type: "design-system", title: "House" }), at = { id, path: "assets/Logos/a.png" };
  await call("upload_design_system_asset", { ...at, base64: png.toString("base64") });
  const r = await raw("upload_design_system_asset", { ...at, base64: Buffer.concat([png, Buffer.from("x")]).toString("base64") });
  assert.ok(r.isError);
  assert.match(r.content[0].text, /is there already, and the user may have put it there/);
});

const browser = findBrowser();
test("hosted: look_at gives a picture, and a dashboard nobody has open is run", { skip: !browser, timeout: 180000 }, async (t) => {
  const { raw, call } = agent(t, { browser: { path: browser, ready: async () => {} } });
  const d = await call("create_artifact", { type: "design", title: "D" });
  await call("add_board", { id: d.id, name: "Home", html: "<h1>Hello</h1>", w: 390, h: 844 });
  const r = await raw("look_at", { id: d.id, board: "Home" });
  assert.deepEqual(r.content.map((c) => c.type), ["image", "text"]);
  const dash = await call("create_artifact", { type: "data", title: "N" });
  await call("edit_dashboard", { id: dash.id, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>x</h1><script>boom()</script>" } }] });
  assert.match(await call("get_dashboard_report", { id: dash.id, wait_s: 5 }), /failed[\s\S]*boom is not defined/);
});

test("hosted: comments of its own, the trash, a dashboard's draft and an older version", async (t) => {
  const { raw, call } = agent(t);
  const { id } = await call("create_artifact", { type: "doc", title: "T" });
  await call("write_doc", { id, markdown: "Some words here.\n" });
  const c = await call("add_comment", { id, text: "Which?", on: { quote: "Some words" } });
  await call("edit_comment", { id, thread: c.thread, text: "Which ones?" });
  await call("edit_comment", { id, thread: c.thread, deleted: true });
  await call("edit_comment", { id, thread: c.thread, deleted: false });
  assert.equal((await call("list_comments", { id, status: "all" }))[0].messages[0].text, "Which ones?");
  await call("delete_artifact", { id });
  assert.ok((await call("restore_artifact", {})).some((x) => x.id === id));
  assert.equal((await call("restore_artifact", { id })).id, id);
  assert.match(await call("get_doc", { id }), /Some words/);
  const d = await call("create_artifact", { type: "dashboard", title: "N" });
  await call("edit_dashboard", { id: d.id, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>x</h1>" } }] });
  const n = await call("edit_dashboard", { id: d.id, new_draft: { kind: "visual-short" }, writes: [{ op: "set", path: "files/index.html", data: { text: "<h1>y</h1>" } }] });
  assert.match(await call("get_dashboard", { id: d.id, draft: n.draft.split("/")[1] }), /<h1>y/);
  const r = await raw("undo_change", { id: d.id });
  assert.match(r.content[0].text, /your last write was in the draft/);
  const [v] = await call("list_versions", { id: d.id });
  assert.match(await call("get_dashboard", { id: d.id, version: v.version }), /as it was in version/);
  assert.match(await call("export_artifact", { id: d.id, format: "html" }), /https:\/\/site\.example\/api\/artifacts\/.*export\?format=html/);
});

test("hosted: an agent sets the design system new designs and decks start on, and the next one made elsewhere has it", async (t) => {
  const w = hosted(t), ann = w.person("ann"), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const [one, two] = [w.host(), w.newHost()].map((host) => createMcp({ host, repoRoot: ROOT, siteUrl: "http://localhost" }));
  const sys = (await ann.call("POST", "/api/artifacts", { type: "design-system", title: "Harbour" })).body.id;
  assert.match((await call(one, ctx, "use_design_system", {})).text, /no default design system/);
  assert.match((await call(one, ctx, "use_design_system", { system: sys })).text, /use the design system "Harbour"/);
  const made = await call(two, ctx, "create_artifact", { type: "design", title: "Poster" });
  assert.ok(!made.error, made.text);
  assert.match(made.text, new RegExp(sys));
  assert.match((await call(two, ctx, "set_default_design_system", { system: null })).text, /no default design system/);
  const { tools } = (await one.handle({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} }, ctx)).json.result;
  assert.match(tools.find((x) => x.name === "use_design_system").description, /Without id: the one new designs and decks start on/);
});

test("hosted: an export says what doesn't come along and what can't be exported, before the user has the link", async (t) => {
  const w = hosted(t), ann = w.person("ann"), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } }, mcp = createMcp({ host: w.host(), repoRoot: ROOT, siteUrl: "https://site.example" });
  const doc = await ann.doc("Plan", "One.\n");
  assert.equal((await ann.call("POST", `/api/artifacts/${doc}/doc/tabs`, { title: "Two" })).status < 300, true);
  const md = await call(mcp, ctx, "export_artifact", { id: doc, format: "md" });
  assert.match(md.text, /Give the user this link[^]*https:\/\/site\.example\/api\/artifacts\/[^]*What did not come along as it is:\n- .*tabs/);
  const deck = await ann.make("slides", "Talk");
  assert.match((await call(mcp, ctx, "export_artifact", { id: deck, format: "png" })).text, /Only the first slide/);
  const dash = await ann.make("data", "Week"), csv = await call(mcp, ctx, "export_artifact", { id: dash, format: "csv" });
  assert.ok(csv.error, csv.text);
  assert.doesNotMatch(csv.text, /Give the user/);
});
