// write_file with a folder as from: its pictures and fonts go in with one call (an agent's 16 drawings took 16, 25 Dec
// 2026). Each as by itself: one that is there and wasn't read stays, a hidden or an odd file stays out, and is named.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, n = 0;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-folder-"));
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); fs.rmSync(dir, { recursive: true, force: true }); });
const connect = (platform) => {
  const session = `folder-${process.pid}-${++n}`;
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: { "x-openrender-session": session, "x-openrender-agent": "Claude", ...(body == null ? {} : { "content-type": type || "application/json" }) }, body: body == null ? undefined : type || Buffer.isBuffer(body) ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  return makeTools({ client, link: (p) => p, agent: () => "Claude", ...(platform ? { platform } : {}) });
};
const svg = (c) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><circle cx="4" cy="4" r="4" fill="${c}"/></svg>`;
const put = (d, files) => { const at = path.join(dir, d); fs.mkdirSync(at, { recursive: true }); for (const [f, t] of Object.entries(files)) fs.writeFileSync(path.join(at, f), t); return at; };
const file = async (id, p) => { const r = await fetch(`${S.url}/api/artifacts/${id}/files/${p}`); return r.ok ? r.text() : null; };

test("a folder of drawings in one call; what isn't a picture stays out and is named; a file there already isn't written over", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Lunch" }));
  const at = put("art", { "pasta.svg": svg("#d92"), "soup.svg": svg("#a31"), "peas.svg": svg("#4a3"), "make.py": "print(1)", ".DS_Store": "x" });
  await connect().call("write_file", { id, path: "assets/soup.svg", content: svg("#000") });
  const r = JSON.parse(await t.call("write_file", { id, path: "assets/", from: at }));
  assert.deepEqual([r.written, r.files], [2, ["pasta.svg", "peas.svg"]]);
  assert.match(r.not_written[0], /^soup\.svg: .*read/i);
  assert.match(r.left_out, /make\.py/);
  assert.equal(r.in_a_board, '<img src="../assets/<file>">');
  assert.equal(await file(id, "assets/pasta.svg"), svg("#d92"));
  assert.equal(await file(id, "assets/soup.svg"), svg("#000"));
  assert.equal(await file(id, "assets/make.py"), null);
  // once more, changed since: its own go over its own
  fs.writeFileSync(path.join(at, "peas.svg"), svg("#0f0"));
  assert.match(await t.call("write_file", { id, path: "assets", from: at }), /"written": 2/);
  assert.equal(await file(id, "assets/peas.svg"), svg("#0f0"));
});

test("a file's path with a folder, an empty folder and one with too many are refused, with what to do", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Slips" }));
  await assert.rejects(t.call("write_file", { id, path: "assets/a.svg", from: put("two", { "a.svg": svg("#111") }) }), /is a folder: give path as a folder too/);
  await assert.rejects(t.call("write_file", { id, path: "assets/", from: put("none", { "x.py": "1" }) }), /holds no picture.*x\.py/);
  await assert.rejects(t.call("write_file", { id, path: "assets/", from: put("many", Object.fromEntries(Array.from({ length: 61 }, (_, i) => [`p${i}.svg`, svg("#111")]))) }), /holds 61 pictures.*name the ones you mean/);
  await assert.rejects(connect("hosted").call("write_file", { id, path: "assets/", from: path.join(dir, "two") }), /can't be read from here/);
});

test("the second file from one folder: said once that the rest go in together", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "One by one" }));
  const at = put("three", { "a.svg": svg("#111"), "b.svg": svg("#222"), "c.svg": svg("#333") }), one = async (f) => JSON.parse(await t.call("write_file", { id, path: `assets/${f}`, from: path.join(at, f) }));
  assert.equal((await one("a.svg")).tip, undefined);
  assert.match((await one("b.svg")).tip, /the 3 pictures and fonts of that folder go in with one call: path "assets\/", from: ".*three/);
  assert.equal((await one("c.svg")).tip, undefined);
});
