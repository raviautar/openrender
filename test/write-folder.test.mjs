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

const TOKENS = JSON.stringify({ color: { themes: [{ id: "light", name: "Day" }], tokens: [{ name: "sea", value: "#1B4FB5", usage: "The sea" }] }, type: { families: { sans: "Futura, sans-serif" }, groups: [] } });
test("a design system's own tokens.json comes from a file; one that holds something else doesn't", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design-system", title: "Sails" })), at = put("sails", { "tokens.json": TOKENS });
  assert.match(await t.call("write_design_system", { id, files: { "tokens.json": { from: path.join(at, "tokens.json") } } }), /^Wrote 1 file[\s\S]*Nothing skipped/);
  assert.match(await file(id, "project/tokens.json"), /#1B4FB5/);
  for (const [n, text, why] of [["login", '{"access_token": "abc", "refresh_token": "def"}', /\{"color": \{"tokens"/], ["list", '["abc"]', /\{"color": /], ["torn", "abc,", /it isn't JSON/]]) {
    const other = put(n, { "tokens.json": text });
    await assert.rejects(t.call("write_design_system", { id, files: { "tokens.json": { from: path.join(other, "tokens.json") } } }), (e) => why.test(e.message) && /^Nothing was written: tokens\.json: that file isn't a design system's tokens\.json .* can hold keys/.test(e.message) && !/abc/.test(e.message));
  }
  const keys = put("keys", { "secrets.json": TOKENS });
  await assert.rejects(t.call("write_design_system", { id, files: { "tokens.json": { from: path.join(keys, "secrets.json") } } }), /looks like it holds keys/);
  assert.match(await file(id, "project/tokens.json"), /#1B4FB5/);
});

test("a design system made as a folder goes in as one: its folders too, with what isn't taken named", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design-system", title: "Whole" })), at = put("kit", { "tokens.json": TOKENS, "README.md": "# Sails\n\nThe sea is one big field.\n", "build.py": "print(1)", ".env": "A=1" });
  put("kit/components/Button", { "preview.html": '<!-- @dsCard group="Actions" height=88 -->\n<button class="btn">Book</button>' }); put("kit/assets/Flags", { "a.svg": svg("#111"), "b.svg": svg("#222"), "README.md": "The signal flags." }); put("kit/.git", { "x.svg": svg("#999") });
  fs.symlinkSync(put("elsewhere", { "own.svg": svg("#777") }) + "/own.svg", path.join(at, "assets/Flags/c.svg"));
  const said = await t.call("write_design_system", { id, files: { "./": { from: at } } });
  assert.match(said, /^Wrote 6 files/); assert.match(said, /not taken from the folder: build\.py/); assert.doesNotMatch(said, /\.env|\.git/);
  for (const p of ["tokens.json", "components/Button/preview.html", "assets/Flags/b.svg", "assets/Flags/README.md"]) assert.ok(await file(id, `project/${p}`), p);
  for (const p of ["build.py", ".env", "assets/Flags/c.svg"]) assert.equal(await file(id, `project/${p}`), null, p);
});

test("one folder of a design system: with write_design_system, and as an asset", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design-system", title: "Flags" })), at = put("flags", { "a.svg": svg("#111"), "b.svg": svg("#222") });
  assert.match(await t.call("write_design_system", { id, files: { "assets/Flags/": { from: at }, "README.md": "# Flags" } }), /^Wrote 3 files/);
  assert.match(await t.call("upload_design_system_asset", { id, path: "assets/Signals/", from: at }), /^Wrote 2 files/);
  assert.ok(await file(id, "project/assets/Signals/a.svg"));
  // one there that wasn't read stays, and nothing of the folder is written
  const next = put("flags-2", { "a.svg": svg("#999"), "z.svg": svg("#888") });
  await assert.rejects(connect().call("write_design_system", { id, files: { "assets/Flags/": { from: next } } }), /None of the files were written/);
  assert.match(await file(id, "project/assets/Flags/a.svg"), /#111/); assert.equal(await file(id, "project/assets/Flags/z.svg"), null);
  await assert.rejects(t.call("write_design_system", { id, files: { "assets/Flags/": { from: put("empty", {}) } } }), /empty holds nothing/);
  await assert.rejects(connect("hosted").call("write_design_system", { id, files: { "assets/Flags/": { from: at } } }), /can't be read from here/);
});

test("a design's boards drafted as files go in by folder; one that is on no canvas is said, and board.add without html takes it as it is", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Club app" }));
  const page = (w) => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><h1>${w}</h1></x-dc></body></html>`;
  await t.call("design_ops", { id, ops: [{ op: "board.add", name: "Join", title: "1.1 Join", w: 390, h: 844 }] });
  assert.match(await file(id, "project/Join.dc.html"), /Not drawn yet/);
  const r = JSON.parse(await t.call("write_file", { id, path: "project/", from: put("boards", { "Join.dc.html": page("Join"), "Wait.dc.html": page("Wait"), "gen.py": "1" }) }));
  assert.deepEqual([r.written, r.files], [2, ["Join.dc.html", "Wait.dc.html"]]);
  assert.match(r.not_on_the_canvas, /^Wait\.dc\.html: .*board\.add/);
  assert.equal(await file(id, "project/Join.dc.html"), page("Join"));
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.add", name: "Wait", w: 390, h: 844, html: "<p>other</p>" }] }), /leave html out and the board shows that file/);
  await t.call("design_ops", { id, ops: [{ op: "board.add", name: "Wait", title: "1.2 Wait", w: 390, h: 844 }] });
  assert.equal(await file(id, "project/Wait.dc.html"), page("Wait"));
  // boards somebody changed since stay, as one written by itself does
  await fetch(`${S.url}/api/artifacts/${id}/files/project/Join.dc.html`, { method: "PUT", headers: { "content-type": "text/html" }, body: page("By hand") });
  const again = JSON.parse(await t.call("write_file", { id, path: "project/", from: put("boards", { "Join.dc.html": page("Join 2"), "Wait.dc.html": page("Wait 2") }) }));
  assert.deepEqual(again.files, ["Wait.dc.html"]);
  assert.equal(await file(id, "project/Join.dc.html"), page("By hand"));
  // elsewhere than a design's project/ nothing is different
  await assert.rejects(t.call("write_file", { id, path: "assets/", from: put("only", { "A.dc.html": page("A") }) }), /holds no picture/);
});
