// What somebody new asks first, and what an agent runs into making a first render: where is my file (its folder, said to
// whoever sits at this computer and to nobody else), a web page out as HTML, an artboard named with a space, and the
// CLI's times by this computer's clock.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { exportUrl, downloaded } from "../mcp/file-tools.mjs";
import { shortPath } from "../lib/short-path.mjs";

let S, client;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  client = {
    async call(method, p, body, { raw = false, file = false } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      if (file) return { body: Buffer.from(await res.arrayBuffer()), ...downloaded(res.headers) };
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
});
after(async () => { await S.stop(); });
const tools = (more = {}) => makeTools({ client, link: (p) => p, agent: () => "Tester", ...more });
const ok = async (name, args, t = tools()) => JSON.parse(await t.call(name, args));
// as another device's request comes in: through a proxy, or under another name
const ask = (p, headers) => new Promise((done, no) => http.get(S.url + p, { headers }, (res) => { let t = ""; res.on("data", (d) => { t += d; }).on("end", () => done({ status: res.statusCode, text: t })); }).on("error", no));

test("where a render's files are: said on this computer, and not to a request a proxy passed on", async () => {
  const { id } = await client.call("POST", "/api/artifacts", { type: "doc", title: "Packing list" });
  const { folder, total, parts } = await client.call("GET", `/api/artifacts/${id}/storage`);
  assert.equal(folder, shortPath(S.app.store.rootOf(id)));
  assert.ok(folder.endsWith(id) && total > 0 && parts.length);
  for (const h of [{ "x-forwarded-for": "10.0.0.7" }, { via: "1.1 box" }, { "x-real-ip": "10.0.0.7" }]) {
    const r = await ask(`/api/artifacts/${id}/storage`, h);
    assert.equal(r.status, 200);
    assert.equal(JSON.parse(r.text).folder, undefined, Object.keys(h)[0]);
    assert.ok(!r.text.includes(S.app.store.rootOf(id)));
  }
});

test("an agent knows the folder from the answer that made the render, of every kind; the hosted site's says nothing of one", async () => {
  for (const type of ["design", "whiteboard", "doc", "slides", "sheet", "dashboard", "design-system", "motion"]) {
    const r = await ok("create_artifact", { type, title: "First" });
    assert.equal(r.folder, shortPath(S.app.store.rootOf(r.id)), type);
    assert.match(r.tell, /Its files are in folder, if the user asks where it is; change them only with these tools\./, type);
  }
  const code = await ok("create_code", { kind: "html", title: "Tips", code: "<h1>Tips</h1>" });
  assert.equal(code.folder, shortPath(S.app.store.rootOf(code.id)));
  assert.match(code.tell, /Its files are in folder/);
  assert.equal((await ok("get_artifact", { id: code.id })).folder, code.folder);
  const there = await ok("create_artifact", { type: "doc", title: "On the site" }, tools({ platform: "hosted" }));
  assert.equal(there.folder, undefined);
  assert.doesNotMatch(there.tell, /folder/);
});

test("a web page goes out as html too, as the file it is; code that isn't one says what it goes out as", async () => {
  const { id } = await ok("create_code", { kind: "html", title: "Tip calculator", code: "<!doctype html><title>Tips</title><h1>Tips</h1>" });
  const get = (a, format) => { const x = exportUrl(a, { format }); return client.call("GET", x.url, null, { file: true }); };
  const [html, file] = [await get({ id, type: "code" }, "html"), await get({ id, type: "code" }, "file")];
  assert.equal(html.body.toString(), "<!doctype html><title>Tips</title><h1>Tips</h1>");
  assert.deepEqual([html.name, html.body.toString()], [file.name, file.body.toString()]);
  const py = await ok("create_code", { kind: "code", language: "python", title: "count.py", code: "print(1)" });
  await assert.rejects(get({ id: py.id, type: "code" }, "html"), /format file gives this one as it is/);
  await assert.rejects(get({ id, type: "code" }, "docx"), /format file gives this one as it is/);
});

test("artboards named as people name screens, with spaces: a file each, the name as the title, and the batch's links and arrows go there", async () => {
  const { id } = await ok("create_artifact", { type: "design", title: "Sign-up" });
  await ok("design_ops", { id, ops: [
    { op: "note.add", note: { kind: "arrow", x: 0, y: 0, x2: 9, y2: 9, from: "b:Code", to: "b:Wrong code" } },
    { op: "board.add", name: "Code", w: 390, h: 844, html: `<a href="Wrong code.dc.html">No</a><a href="Wrong%20code.dc.html#x">No</a><p>Wrong code</p>` },
    { op: "board.add", name: "Wrong code", w: 390, h: 844, html: `<a href="Code.dc.html">Again</a><a href="Café / 2.dc.html">Café</a>` },
    { op: "board.add", name: "Café / 2", w: 390, h: 844, html: "<p>2</p>" },
    { op: "board.update", file: "Wrong code.dc.html", set: { x: 900 } },
  ] });
  const c = (await client.call("GET", `/api/artifacts/${id}/canvas`)).canvas;
  assert.deepEqual(Object.entries(c.boards).map(([f, b]) => [f, b.title]).sort(), [["Cafe-2.dc.html", "Café / 2"], ["Code.dc.html", "Code"], ["Wrong-code.dc.html", "Wrong code"]]);
  assert.equal(c.boards["Wrong-code.dc.html"].x, 900);
  const arrow = Object.values(c.notes)[0];
  assert.deepEqual([arrow.from, arrow.to], ["b:Code.dc.html", "b:Wrong-code.dc.html"]);
  const read = async (f) => (await client.call("GET", `/api/artifacts/${id}/files/project/${f}`, null, { raw: true })).toString();
  const first = await read("Code.dc.html"), second = await read("Wrong-code.dc.html");
  assert.match(first, /href="Wrong-code\.dc\.html">No<\/a><a href="Wrong-code\.dc\.html#x">No<\/a><p>Wrong code<\/p>/);
  assert.match(second, /href="Code\.dc\.html">Again<\/a><a href="Cafe-2\.dc\.html">Café/);
  // the same screen again, and a name with nothing in it a file can have: said, and nothing is made
  await assert.rejects(tools().call("design_ops", { id, ops: [{ op: "board.add", name: "Wrong-code", w: 390, h: 844, html: "<p>x</p>" }] }), /Wrong-code\.dc\.html is already there/);
  await assert.rejects(tools().call("design_ops", { id, ops: [{ op: "board.add", name: "???", w: 390, h: 844, html: "<p>x</p>" }] }), /bad board name/);
  for (const name of ["../evil", "/etc/evil", "a/../../evil", "..\\evil"]) await assert.rejects(tools().call("design_ops", { id, ops: [{ op: "board.add", name, w: 390, h: 844, html: "<p>x</p>" }] }), /bad board name/, name);
});

test("the CLI: a render's folder in show, and times by this computer's clock", async () => {
  const { id } = await client.call("POST", "/api/artifacts", { type: "doc", title: "Clocked" });
  const cli = (TZ, ...a) => new Promise((done, no) => execFile(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...a], { env: { ...process.env, TZ, OPENRENDER_URL: S.url } }, (e, out) => (e ? no(e) : done(out))));
  const at = new Date((await client.call("GET", `/api/artifacts/${id}`)).updatedAt), there = (h) => new Date(+at + h * 3600000).toISOString().slice(0, 16).replace("T", " ");
  for (const [zone, h] of [["Asia/Tokyo", 9], ["UTC", 0], ["America/Phoenix", -7]]) assert.ok((await cli(zone, "list")).split("\n").find((l) => l.startsWith(id)).includes(`\t${there(h)}\t`), zone);
  assert.ok((await cli("UTC", "show", id)).includes(`folder    ${shortPath(S.app.store.rootOf(id))}\n`));
  assert.equal(JSON.parse(await cli("Asia/Tokyo", "list", "--json")).find((a) => a.id === id).updatedAt, at.toISOString());
});
