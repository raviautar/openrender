// An agent sees its own work: a picture of any render (lib/look.mjs), what is wrong on it to the eye, and a dashboard or a
// code render run by the server's own browser when nobody has it open.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const skip = !findBrowser();
let S, T;
const clientOf = (s) => ({
  async call(method, p, body, { raw = false, type } = {}) {
    const res = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
    return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
  },
});
before(async () => { S = await startServer({ watch: false }); T = makeTools({ client: clientOf(S), link: (p) => p, agent: () => "Tester" }); });
after(async () => { await S.stop(); });
const ok = async (name, args) => { const s = await T.call(name, args); try { return JSON.parse(s); } catch { return s; } };
const make = async (type, more = {}) => (await ok("create_artifact", { type, ...more })).id;
// A JPEG's size, from its frame header.
function jpeg(b64) {
  const b = Buffer.from(b64, "base64");
  assert.equal(b.readUInt16BE(0), 0xffd8);
  for (let i = 2; i < b.length;) { const m = b[i + 1], n = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc3) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) }; i += 2 + n; }
}

test("an artboard and a slide as pictures, with the words nobody can read", { skip, timeout: 120000 }, async () => {
  const d = await make("design");
  await ok("add_board", { id: d, name: "Home", w: 390, h: 600, html: `<h1 style="margin:20px">Fine heading</h1>
    <div style="position:absolute;left:20px;top:200px;font-size:20px">First label here</div><div style="position:absolute;left:24px;top:204px;font-size:20px">Second label here</div>
    <div style="position:absolute;top:300px;left:300px;white-space:nowrap;font-size:20px">Runs out of the screen</div>
    <div style="position:absolute;top:400px;left:20px;width:100px;height:20px;overflow:hidden;font-size:18px;line-height:20px">Cut by its own box, sadly</div>
    <div style="position:absolute;top:480px;left:20px;width:120px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Shortened on purpose here</div>` });
  const parts = await T.run("look_at", { id: d, board: "Home" });
  assert.deepEqual([parts[0].type, parts[0].mimeType], ["image", "image/jpeg"]);
  assert.deepEqual(jpeg(parts[0].data), { w: 390, h: 600 });
  const said = parts[1].text;
  assert.match(said, /“First label here” and “Second label here” are on top of each other/);
  assert.match(said, /“Runs out of the screen” runs past the right edge/);
  assert.match(said, /“Cut by its own box, sadly” is cut off/);
  assert.doesNotMatch(said, /Shortened on purpose|Fine heading/);
  await assert.rejects(T.run("look_at", { id: d, board: "Nope" }), /no board Nope\.dc\.html; the boards are Home\.dc\.html/);

  const s = await make("slides");
  await ok("add_slide", { id: s, layout: "title-body", text: { title: "One line", body: "And a short one." } });
  await ok("add_slide", { id: s, layout: "title", text: { title: "Centred", subtitle: "With air around it" } });
  assert.match((await T.run("look_at", { id: s, slide: 1 }))[1].text, /nothing is on the lower \d+% of the slide/);
  assert.doesNotMatch((await T.run("look_at", { id: s, slide: "2" }))[1].text, /To put right/);
});

test("the picture's words: no false alarms from tight lines, links that lead nowhere, and a tweak at another value", { skip, timeout: 180000 }, async () => {
  const d = await make("design");
  const html = `<style>body{margin:0;font-family:sans-serif;background:var(--accent, #ffffff)}</style>
    <div style="position:absolute;left:20px;top:20px;font-size:11px;line-height:13px">Sat</div><div style="position:absolute;left:20px;top:31px;font-size:22px;line-height:26px">16</div>
    <div style="position:absolute;left:20px;top:100px;height:40px;overflow:hidden;font-size:44px;line-height:40px">wordmark</div>
    <a style="position:absolute;top:200px;left:20px" href="./Detail.dc.html#top">Detail</a><a style="position:absolute;top:240px;left:20px" href="Gone.dc.html">Gone</a><a style="position:absolute;top:280px;left:20px" href="https://example.com/x.dc.html">Out</a>`;
  await ok("add_board", { id: d, name: "Home", w: 390, h: 400, html });
  await ok("add_board", { id: d, name: "Detail", w: 390, h: 400, html: "<h1>Detail</h1>" });
  const [was, said] = await T.run("look_at", { id: d, board: "Home" });
  assert.equal(said.text.split("To put right:")[1].trim(), "- Home.dc.html links to Gone.dc.html, which isn't there");
  assert.match((await T.run("look_at", { id: d }))[1].text, /Home\.dc\.html links to Gone\.dc\.html/);
  await ok("set_tweaks", { id: d, tweaks: [{ id: "accent", label: "Accent", type: "color", value: "#ffffff" }] });
  const [now] = await T.run("look_at", { id: d, board: "Home", tweaks: { accent: "#112233" } });
  assert.notEqual(now.data, was.data);
  assert.equal((await T.run("look_at", { id: d, board: "Home" }))[0].data, was.data, "the design itself stays as it was");
  await assert.rejects(T.run("look_at", { id: d, board: "Home", tweaks: { nope: 1 } }), /no tweak "nope"; the tweaks are accent/);
});

test("a sheet's picture has its charts on it, by the tab's name", { skip, timeout: 120000 }, async () => {
  const id = await make("sheet");
  await ok("set_cells", { id, at: "A1", values: [["Month", "Sold"], ["Jan", 3], ["Feb", 5]] });
  await ok("edit_sheet", { id, ops: [{ op: "sheet.rename", sheet: "Sheet1", name: "Sales" }, { op: "chart.add", sheet: "Sales", type: "bar", range: "A1:B3", at: "M2", w: 600, h: 300 }] });
  const [pic, text] = await T.run("look_at", { id, sheet: "sales" });
  assert.match(text.text, /The sheet Sales/);
  assert.ok(jpeg(pic.data).w > 1280, "as wide as its chart needs");
  await assert.rejects(T.run("look_at", { id, sheet: "Nope" }), /the sheets are s1 \(Sales\)/);
});

test("a dashboard nobody has open is run by OpenRender itself, and its report says so", { skip, timeout: 180000 }, async () => {
  const id = await make("dashboard");
  const page = (n) => `<div id="dash-root"><h1>Sales</h1><p id="n" data-source="sales" data-field="total"></p></div><script>${n}</script>`;
  await ok("edit_dashboard", { id, writes: [{ op: "set", path: "files/index.html", data: { text: page("throw new Error('broken on purpose');") } }] });
  const text = await ok("get_dashboard_report", { id, wait_s: 20, page: false });
  assert.match(text, /check: failed at .*run in OpenRender's own browser \(nobody has the page open\)/);
  assert.match(text, /broken on purpose/);
  // it isn't counted as somebody looking
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${id}/dash/report`)).json()).open, false);
  const [pic] = await T.run("look_at", { id, width: 390 });
  assert.equal(jpeg(pic.data).w, 390);
});

test("a web page nobody has open is run too: without errors, or with them", { skip, timeout: 180000 }, async () => {
  const good = await ok("create_code", { kind: "html", title: "Good", code: "<!doctype html><h1>Hello</h1><script>document.title = 'x'</script>" });
  const bad = await ok("create_code", { kind: "html", title: "Bad", code: "<!doctype html><h1>Hello</h1>\n<script>nope()</script>" });
  const g = await ok("check_code", { id: good.id }), b = await ok("check_code", { id: bad.id });
  assert.deepEqual([g.ran, g.ok], [true, true]);
  assert.match(g.note, /in OpenRender's own browser/);
  assert.deepEqual([b.ran, b.ok], [true, false]);
  assert.match(b.errors.join(" "), /nope/);
  const chart = await ok("create_code", { kind: "mermaid", title: "Steps", code: "flowchart LR\n  A[Start] --> B[Done]" });
  const [, said] = await T.run("look_at", { id: chart.id });
  assert.doesNotMatch(said.text, /still drawing/);
  const file = await ok("create_code", { kind: "code", language: "python", title: "F", code: "print(1)" });
  await assert.rejects(T.run("look_at", { id: file.id }), /shown as text: get_code reads it/);
});

test("with no browser on the computer it is said plainly", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const t = makeTools({ client: clientOf(s), link: (p) => p, agent: () => "Tester" });
    const { id } = JSON.parse(await t.call("create_artifact", { type: "dashboard" }));
    await assert.rejects(t.run("look_at", { id }), /needs Google Chrome or Chromium/);
    assert.match(await t.call("get_dashboard_report", { id, wait_s: 1 }), /No report: nobody has the page open/);
  } finally { await s.stop(); }
});

const cli = (args, stdin = "") => new Promise((resolve) => {
  const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Shell" } });
  let out = "", err = "";
  p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
  p.on("close", (code) => resolve({ code, out: out.trim(), err }));
  p.stdin.end(stdin);
});

test("the shell has the same: every op in --help, any tool, a part of a file, a design system to use", async () => {
  for (const [cmd, word] of [["ops", "board.update"], ["board-ops", "item.add"], ["deck-ops", "slide.layout"], ["sheet-ops", "pivot.add"]]) {
    const r = await cli([cmd, "--help"]);
    assert.equal(r.code, 0);
    assert.match(r.out, new RegExp(`openrender ${cmd} <id>[\\s\\S]*${word.replace(".", "\\.")}`));
  }
  assert.match((await cli(["nope", "--help"])).err, /no command nope/);
  assert.match((await cli(["tools"])).out, /^look_at\t/m);
  const made = JSON.parse((await cli(["tool", "create_artifact", '{"type": "design", "name": "Shell made"}'])).out);
  assert.equal(made.title, "Shell made");
  await cli(["tool", "add_board", "-"], JSON.stringify({ id: made.id, name: "Home", html: "<h1>Old words</h1>", w: 390, h: 844 }));
  assert.equal((await cli(["edit", made.id, "project/Home.dc.html"], '[{"find": "Old words", "replace": "New words"}]')).code, 0);
  assert.match((await cli(["get", made.id, "project/Home.dc.html"])).out, /New words/);
  const ds = (await cli(["new", "design-system", "Brand"])).out.split("\n")[0];
  assert.equal((await cli(["ds-use", made.id, ds])).code, 0);
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${made.id}`)).json()).designSystem, ds);
  assert.match((await cli(["list", "--type", "design-system"])).out, /^\S+\tdesign-system\t[^\n]*Brand$/);
});

test("a new design system's first cut lands in one or more calls: its own starter file is nobody's work", async () => {
  const id = await make("design-system");
  await ok("write_design_system", { id, files: { "tokens.json": JSON.stringify({ name: "X", color: { themes: ["light"], accent: "#112233" } }) } });
  assert.match(await ok("write_design_system", { id, files: { "README.md": "# X\n", "design-system.json": JSON.stringify({ v: 1, layout: "files", title: "X", groups: ["Logo"] }) } }), /Wrote 2 files/);
  // a style's capitals reach the CSS, and what a style can't hold is said
  const said = await ok("write_design_system", { id, files: { "tokens.json": JSON.stringify({ name: "X", type: { families: { sans: "Inter" }, groups: [{ name: "Text", family: "sans", styles: [{ name: "label", fontSize: 12, textTransform: "uppercase", wordSpacing: "2px" }] }] } }) } });
  assert.match(said, /wordSpacing isn't used/);
  assert.match(await ok("read_design_system_file", { id, path: "tokens.css" }), /\.label \{[^}]*text-transform: uppercase/);
  assert.match(await ok("write_design_system", { id, files: { "components/Cover/preview.html": "<!-- @dsCard height=520 -->\n<h1>Cover</h1>" } }), /cover is shown 240 to 360 high: its 520 became 360/);
  // now there is something in it
  const t = makeTools({ client: clientOf(S), link: (p) => p, agent: () => "Other" });
  await assert.rejects(t.call("write_design_system", { id, files: { "design-system.json": JSON.stringify({ v: 1, title: "Y" }) } }), /already something in design-system\.json/);
});
