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
  // a footer and a slide number at the bottom don't fill it (25 Dec 2026: an agent's deck from a PowerPoint's look was never told)
  await ok("add_slide", { id: s, html: `<h2 class="t-h2">One line</h2><p class="t-body">And a short one.</p><p data-oa-ph="ftr" style="position:absolute;left:600px;top:1000px;margin:0">The café</p><p data-oa-ph="sldNum" style="position:absolute;left:1700px;top:1000px;margin:0">3</p>` });
  assert.match((await T.run("look_at", { id: s, slide: 3 }))[1].text, /nothing is on the lower \d+% of the slide/);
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

test("a board that asks, never ends or is very tall, a page by its name, and a caller who left", { skip, timeout: 240000 }, async () => {
  const d = await make("design"), board = (name, html, h = 400) => ok("add_board", { id: d, name, w: 390, h, html });
  await board("Asks", "<h1>Asks</h1><script>alert(1);confirm('x')</script>");
  await board("Loops", "<h1>Loops</h1><script>setTimeout(() => { for (;;); }, 0)</script>");
  await board("Tall", "<h1>Tall</h1>", 20000);
  assert.equal((await T.run("look_at", { id: d, board: "Asks" }))[0].type, "image");
  // whoever asked has left: its browser stops, and the next one has its turn
  const t0 = Date.now(), c = new AbortController(), one = fetch(`${S.url}/api/artifacts/${d}/look?board=Loops`, { signal: c.signal }).catch(() => null);
  await assert.rejects(T.run("look_at", { id: d, board: "Loops" }), /its script never ends/);
  c.abort(); await one;
  assert.ok(Date.now() - t0 < 60000);
  assert.match((await T.run("look_at", { id: d, board: "Tall" }))[1].text, /20000 px tall; only the first 14000/);
  const w = await make("whiteboard");
  await ok("add_items", { id: w, items: [{ kind: "sticky", text: "First" }] });
  await assert.rejects(T.run("look_at", { id: w, page: "nope" }), /no page "nope"; the pages are p1 \(Page 1\)/);
  assert.match((await T.run("look_at", { id: w, page: "page 1" }))[1].text, /Page 1/);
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

test("a report asked for right after a write is of that write, also when the run of an older one isn't over; a copy has none", { skip, timeout: 180000 }, async () => {
  const id = await make("dashboard");
  const write = (text) => ok("edit_dashboard", { id, writes: [{ op: "set", path: "files/index.html", data: { text } }] });
  await write("<h1>One</h1>");
  // the browser isn't done with the first text yet when its report is in and the second is written
  assert.match(await ok("get_dashboard_report", { id }), /check: passed/);
  await write("<h1>Two</h1><script>throw new Error('second text')</script>");
  const t0 = Date.now(), text = await ok("get_dashboard_report", { id });
  assert.match(text, /check: failed/);
  assert.match(text, /second text/);
  assert.ok(Date.now() - t0 < 40000, "no waiting for a report nobody sends");
  assert.doesNotMatch(text, /<h1>Two/, "the markup only when asked for");
  assert.match(await ok("get_dashboard_report", { id, page: true }), /<h1>Two<\/h1>/);
  const copy = await (await fetch(`${S.url}/api/artifacts/${id}/duplicate`, { method: "POST" })).json();
  assert.equal((await (await fetch(`${S.url}/api/artifacts/${copy.id}/dash`)).json()).report.check, undefined);
  assert.doesNotMatch(await ok("get_dashboard", { id: copy.id }), /Last report/);
});

test("a dashboard with other filters: its picture and its report, which isn't kept as its own", { skip, timeout: 180000 }, async () => {
  const id = await make("dashboard");
  await ok("edit_dashboard", { id, writes: [{ op: "set", path: "dash/params", data: { region: "All" } },
    { op: "set", path: "files/index.html", data: { text: "<div data-draw=\"x\" style=\"font-size:60px\"></div><script>dash.draw('x', (el) => { const r = dash.params().region; el.textContent = r; if (r === 'APAC') throw new Error('nothing for ' + r); });</script>" } }] });
  assert.match(await ok("get_dashboard_report", { id }), /check: passed/);
  const other = await ok("get_dashboard_report", { id, params: { region: "APAC" } });
  assert.match(other, /check: failed .*with \{"region":"APAC"\}/);
  assert.match(other, /nothing for APAC/);
  assert.match(await ok("get_dashboard_report", { id }), /check: passed/, "its own report stays");
  const [was] = await T.run("look_at", { id }), [now, said] = await T.run("look_at", { id, params: { region: "EMEA" } });
  assert.match(said.text, /The dashboard with \{"region":"EMEA"\}/);
  assert.notEqual(now.data, was.data);
  // a draft, in the page's place: what it shows and how it runs, with nothing about the dashboard itself changed
  const made = await ok("edit_dashboard", { id, new_draft: { kind: "scrollyteller" }, writes: [{ op: "set", path: "files/index.html", data: { text: "<div data-draw=\"y\"></div><script>dash.draw('y', () => { throw new Error('only in the draft ' + dash.params().region); });</script>" } }] });
  const draft = JSON.stringify(made).match(/drafts\/([A-Za-z0-9_-]+)/)[1];
  const ran = await ok("get_dashboard_report", { id, draft });
  assert.match(ran, new RegExp(`check of drafts/${draft}: failed`));
  assert.match(ran, /only in the draft All/);
  assert.match((await T.run("look_at", { id, draft }))[1].text, new RegExp(`The dashboard's drafts/${draft}`));
  assert.doesNotMatch((await ok("get_dashboard", { id })).match(/check: .*/)[0], /failed/, "the draft's run isn't the dashboard's");
  await assert.rejects(T.run("look_at", { id, draft: "nope" }), /no draft nope; the drafts are/);
  await assert.rejects(T.run("look_at", { id, params: { regoin: "EMEA" } }), /no filter "regoin"; the filters are region/);
  // Its page changed by its path is run again: broken, then put right. A column's name in it is no filter.
  const path = "project/files/index.html", find = "const r = dash.params().region;", bad = "const r = rows.Region;";
  await ok("read_file", { id, path });
  await ok("edit_file", { id, path, old_string: find, new_string: bad });
  assert.match(await ok("get_dashboard_report", { id }), /check: failed/);
  await assert.rejects(T.run("get_dashboard_report", { id, params: { Region: "EMEA" } }), /no filter "Region"; the filters are region/);
  await ok("edit_file", { id, path, old_string: bad, new_string: find });
  assert.match(await ok("get_dashboard_report", { id }), /check: passed/);
});

test("how high what is on a board is, a table past its slide's margin, and dark where there is none", { skip, timeout: 240000 }, async () => {
  const d = await make("design");
  const board = async (name, h, html) => { await ok("add_board", { id: d, name, w: 390, h, html: `<style>body{margin:0}</style>${html}` }); return (await T.run("look_at", { id: d, board: name }))[1].text; };
  const long = await board("Long", 800, `<div style="height:1000px;background:#eee">Top</div><p style="margin:0;height:100px">Below it all</p>`);
  assert.match(long, /- what is on it is 1100 high, the board 800: from “Below it all” on it is below the edge/);
  assert.match(await board("Cut", 800, `<div style="height:800px;overflow:hidden"><div style="height:900px">Top</div><p style="margin:0;line-height:40px">Below it all</p></div>`), /what is on it is 9\d\d high, the board 800/);
  assert.match(await board("Short", 1000, `<div style="height:400px;background:#eee">Top</div>`), /- what is on it is 400 high, the board 1000: its lower 60% is empty/);
  assert.doesNotMatch(await board("Full", 1000, `<div style="height:400px">Top</div><div style="position:absolute;bottom:0;height:60px">Bar</div>`), /what is on it/);
  assert.doesNotMatch(await board("Middle", 1000, `<div style="position:absolute;top:470px">Alone in the middle</div>`), /what is on it/);

  const s = await make("slides"), cells = (n, w) => `<table style="width:${w}px"><tr>${"<td>Cell</td>".repeat(n)}</tr></table>`;
  await ok("add_slide", { id: s, html: `<h2>Wide</h2>${cells(4, 1750)}<p>x</p>` });
  await ok("add_slide", { id: s, html: `<h2>Fits</h2>${cells(4, 1600)}<p>x</p>` });
  assert.match((await T.run("look_at", { id: s, slide: 1 }))[1].text, /the table from “Cell” runs 86 px past the slide's right margin: it is 1750 wide, the room for it 1664/);
  assert.doesNotMatch((await T.run("look_at", { id: s, slide: 2 }))[1].text, /the table/);
  // Four bars with no numbers on them, and the target as one more bar; with values and the target a line, nothing.
  const chart = (c) => `<h2>Sales</h2><svg data-oa-chart="${JSON.stringify(c).replace(/"/g, "&quot;")}" style="width:1200px;height:600px"></svg>`;
  await ok("add_slide", { id: s, html: chart({ type: "column", title: "Sales", labels: ["Q1", "Q2"], series: [{ name: "Sold", values: [3, 4] }, { name: "Target", values: [5, 5] }] }) });
  await ok("add_slide", { id: s, html: chart({ type: "column", title: "Sales", values: true, labels: ["Q1", "Q2"], series: [{ name: "Sold", values: [3, 4] }, { name: "Target", values: [5, 5], line: true }] }) });
  const bare = (await T.run("look_at", { id: s, slide: 3 }))[1].text;
  assert.match(bare, /the chart “Sales” has no numbers on its bars: "values": true writes them/);
  assert.match(bare, /in the chart “Sales”, “Target” is one more bar: a target is a line over the bars/);
  assert.doesNotMatch((await T.run("look_at", { id: s, slide: 4 }))[1].text, /the chart/);

  assert.match((await T.run("look_at", { id: s, dark: true }))[1].text, /dark did nothing: only a dashboard/);
  const ds = await make("design-system");
  const system = (themes) => ok("write_design_system", { id: ds, files: { "tokens.json": JSON.stringify({ name: "X", color: { themes: themes.map((id) => ({ id, name: id })), tokens: [{ name: "ground", value: themes.length > 1 ? { light: "#ffffff", dark: "#101010" } : "#ffffff" }] } }), "components/Button/preview.html": "<!-- @dsCard height=120 --><body style=\"background:var(--ground)\"><button>Go</button>" } });
  await system(["light"]);
  assert.match((await T.run("look_at", { id: ds, dark: true }))[1].text, /this design system has one theme/);
  await system(["light", "dark"]);
  const [light] = await T.run("look_at", { id: ds }), [dark, said] = await T.run("look_at", { id: ds, dark: true });
  assert.doesNotMatch(said.text, /did nothing/);
  assert.notEqual(dark.data, light.data);
  // A second theme by any other name is seen the same way, and named: it couldn't be looked at (25 Dec 2026).
  await ok("write_design_system", { id: ds, files: { "tokens.json": JSON.stringify({ name: "X", color: { themes: [{ id: "paper", name: "Paper" }, { id: "photocopy", name: "Photocopy" }], tokens: [{ name: "ground", value: { paper: "#ffffff", photocopy: "#d01060" } }] } }) } });
  const [copy, named] = await T.run("look_at", { id: ds, dark: true });
  assert.match(named.text, /in its theme "Photocopy"/);
  assert.notEqual(copy.data, light.data);
  await assert.rejects(T.run("look_at", { id: ds, steps: [{ click: "Photocopy" }] }), /dark: true shows its second theme/);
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
    await assert.rejects(t.run("look_at", { id }), /needs Chrome or Chromium/);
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
  assert.match((await cli(["list", "--type", "design-system"])).out, /^\S+\tdesign-system\t[^\n]*Brand$/m);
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

const html = (code, title = "Page") => ok("create_code", { kind: "html", title, code: `<!doctype html><body>${code}` });
const saved = async (id) => (await (await fetch(`${S.url}/api/artifacts/${id}/runtime/storage?scope=personal`)).json()).keys;

test("a check watches a render for a few seconds, so an error after it loaded counts", { skip, timeout: 180000 }, async () => {
  const late = await html("<p>Menu</p><script>setTimeout(() => { throw new Error('AT-100'); }, 100);</script>");
  const r = await ok("check_code", { id: late.id });
  assert.deepEqual([r.ran, r.ok], [true, false]);
  assert.match(r.errors.join(" "), /AT-100/);
  const later = await html("<p>Menu</p><script>setTimeout(() => { throw new Error('AT-4000'); }, 4000);</script>");
  const three = await ok("check_code", { id: later.id });
  assert.equal(three.ok, true);
  assert.match(three.note, /watched for 3 seconds/);
  const six = await ok("check_code", { id: later.id, wait: 6 });
  assert.match(six.errors.join(" "), /AT-4000/);
});

// A busy machine: the page hears late that the render has loaded (here the render keeps its frame busy right after
// it loaded). The seconds are the render's own, from when it loaded, so an error 4 s in is never inside 3 s of watching.
test("a check's seconds are counted from when the render loaded, however late its page hears of it", { skip, timeout: 180000 }, async () => {
  const slow = await html("<p>Menu</p><script>setTimeout(() => { throw new Error('AT-4000'); }, 4000); addEventListener('load', () => { const t = Date.now(); while (Date.now() - t < 1600); });</script>");
  const three = await ok("check_code", { id: slow.id });
  assert.equal(three.ok, true, three.errors?.join(" "));
  assert.match(three.note, /watched for 3 seconds/);
  assert.match((await ok("check_code", { id: slow.id, wait: 6 })).errors.join(" "), /AT-4000/);
});

test("a check right after another, with the text changed between, runs the new text", { skip, timeout: 180000 }, async () => {
  let w = await html("<script>throw new Error('ONE')</script>");
  for (const [was, now] of [["ONE", "TWO"], ["TWO", "THREE"]]) {
    assert.match((await ok("check_code", { id: w.id })).errors.join(" "), new RegExp(was));
    w = await ok("edit_code", { id: w.id, edits: [{ find: was, replace: now }] });
  }
  assert.match((await ok("check_code", { id: w.id })).errors.join(" "), /THREE/);
});

test("a run that can't be made just now isn't taken for a computer with no browser", { timeout: 60000 }, async () => {
  const s = await startServer({ watch: false, browser: "/usr/bin/false" });
  try {
    const t = makeTools({ client: clientOf(s), link: (p) => p, agent: () => "Tester" });
    const { id } = JSON.parse(await t.call("create_code", { kind: "html", code: "<!doctype html><p>x" }));
    const r = JSON.parse(await t.call("check_code", { id }));
    assert.equal(r.ran, false);
    assert.match(r.note, /couldn't be run just now, because .*stopped.*Try again/);
  } finally { await s.stop(); }
});

test("in OpenRender's own browser storage answers, and what it saves reaches nobody", { skip, timeout: 180000 }, async () => {
  // it says what it read in an error, so the check brings it back
  const say = "(async () => { const s = window.storage, at = performance.now(); const was = await s.get('n').then((r) => r.value, (e) => e.code);"
    + "await s.set('n', 'changed'); await s.set('more', 'x'); await s.delete('old'); const now = (await s.get('n')).value, gone = await s.get('old').catch((e) => e.code), bad = await s.set('a b', 'x').catch((e) => e.code);"
    + "const claude = await window.claude.complete('hi').catch((e) => e.code);"
    + "throw new Error([was, now, gone, bad, claude, (await s.list()).keys.join('+')].join(' ') + (performance.now() - at < 2500 ? ' soon' : ' late')); })();";
  const { id } = await html(`<script>${say}</script>`);
  await ok("set_render_storage", { id, entries: { n: "7", old: "y" } });
  const r = await ok("check_code", { id });
  assert.match(r.errors.join(" "), /7 changed no_key bad_key not_here more\+n soon/);
  await T.run("look_at", { id });
  assert.deepEqual(await saved(id), ["n", "old"]);
  assert.equal(await ok("get_render_storage", { id, key: "n" }), 7);
});

test("a picture for someone elsewhere doesn't show what the person saved", { skip, timeout: 120000 }, async () => {
  const { id } = await html("<script>storage.get('n').then((r) => { document.body.style.background = r.value; }, () => {});</script>");
  const look = async (headers = {}) => (await (await fetch(`${S.url}/api/artifacts/${id}/look?width=390`, { headers })).json()).image;
  const plain = await look();
  await ok("set_render_storage", { id, entries: { n: "rgb(255, 0, 0)" } });
  assert.notEqual(await look(), plain, "the person's own agent sees it");
  assert.equal(await look({ "x-forwarded-for": "203.0.113.9" }), plain);
});

test("a tall render is shown in parts, whether its page or a part of it scrolls", { skip, timeout: 180000 }, async () => {
  const rows = Array.from({ length: 23 }, (_, i) => `<div style="height:100px;background:hsl(${i * 15} 80% 50%)">Row ${i + 1}</div>`).join("");
  const page = await html(`<style>body{margin:0}</style>${rows}`);
  const [one, said] = await T.run("look_at", { id: page.id, width: 390 });
  assert.match(said.text, /The render \(2300 px tall\), part 1 of 2, 390 × 1400/);
  const [two, then] = await T.run("look_at", { id: page.id, width: 390, part: 2 });
  assert.match(then.text, /part 2 of 2, 390 × 1400/);
  assert.notEqual(one.data, two.data);
  const app = await html(`<style>body{margin:0}</style><div style="height:100vh;display:flex;flex-direction:column"><header style="height:60px">Bar</header><main style="flex:1;overflow:auto">${rows}</main></div>`);
  assert.match((await T.run("look_at", { id: app.id, width: 390 }))[1].text, /The render \(2360 px tall\), part 1 of 2/);
  const short = await html("<p>Hi");
  assert.match((await T.run("look_at", { id: short.id, width: 390 }))[1].text, /^The render, 390 × 1400/);
});

test("a Mermaid diagram may start with an init line", { skip, timeout: 60000 }, async () => {
  const d = await ok("create_code", { code: '%%{init: {"flowchart": {"wrappingWidth": 400}}}%%\nflowchart LR\n  A["A label that is long enough to wrap at two hundred pixels"] --> B\n' });
  assert.equal(d.kind, "mermaid");
  assert.doesNotMatch(d.next, /open page/);
  assert.equal((await ok("check_code", { id: d.id })).ok, true);
});

test("a whole deck in one picture: every slide small, with what is wrong on each by its number, in parts of 12", { skip, timeout: 180000 }, async () => {
  const s = await make("slides");
  for (let i = 1; i <= 14; i++) await ok("add_slide", { id: s, layout: "title-body", text: { title: `Slide ${i}`, body: i === 3 ? "" : "Words." } });
  await ok("add_slide", { id: s, html: `<h2>Wide</h2><table style="width:1750px"><tr>${"<td>Cell</td>".repeat(4)}</tr></table>` });
  const [pic, said] = await T.run("look_at", { id: s, slide: "all" });
  assert.equal(pic.type, "image");
  const size = jpeg(pic.data);
  assert.ok(size.w <= 1568 && size.w > 1400, JSON.stringify(size));
  assert.match(said.text, /^Slides 1 to 12 of 15, part 1 of 2, 1568 × \d+/);
  assert.match(said.text, /- slide 1: nothing is on the lower \d+%/);
  const [, rest] = await T.run("look_at", { id: s, slide: "all", part: 2 });
  assert.match(rest.text, /^Slides 13 to 15 of 15, part 2 of 2/);
  assert.match(rest.text, /- slide 15: the table from “Cell” runs \d+ px past the slide's right margin/);
  assert.doesNotMatch(rest.text, /slide [1-9]:/);
});

test("a big page of a design is too small to read whole: it says so, and part 1, 2... are pieces of it at a size that reads", { skip, timeout: 180000 }, async () => {
  const d = await make("design");
  const ops = [];
  for (let r = 0; r < 2; r++) for (let i = 0; i < 9; i++) ops.push({ op: "board.add", name: `s${r}-${i}`, w: 390, h: 845, x: i * 700, y: r * 1500, html: `<h1>Screen ${r}.${i}</h1>` });
  ops.push({ op: "note.add", note: { x: 0, y: 900, text: "Prices show before any details", fill: "yellow" } });
  await ok("design_ops", { id: d, ops });
  const whole = await T.run("look_at", { id: d });
  const n = Number(/part 1 to (\d+) shows it in (\d+) × (\d+) pieces/.exec(whole[1].text)?.[1]);
  assert.ok(n >= 4, whole[1].text);
  assert.ok(Math.max(...Object.values(jpeg(whole[0].data))) <= 1568);
  const two = await T.run("look_at", { id: d, part: 2 });
  assert.match(two[1].text, new RegExp(`part 2 of ${n}`));
  const [, x0, x1, y0] = /This part is the canvas from x (-?\d+) to (-?\d+), y (-?\d+) to (-?\d+), at (\d+)%/.exec(two[1].text).map(Number);
  assert.ok(x0 > 1000 && x1 > x0 && y0 < 100, two[1].text);
  assert.ok(Number(/at (\d+)%\.$/m.exec(two[1].text)[1]) >= 55, "it reads at 55% or more");
  const size = jpeg(two[0].data);
  assert.ok(size.w <= 1568 && size.h <= 1568 && size.w > 1000, JSON.stringify(size));
  // a page that reads whole has no parts
  const small = await make("design");
  await ok("design_ops", { id: small, ops: [{ op: "board.add", name: "one", w: 390, h: 845, html: "<h1>One</h1>" }] });
  assert.doesNotMatch((await T.run("look_at", { id: small }))[1].text, /part|pieces/);
});

test("a dashboard's list in a box of its own: the picture shows part of it, and look says how many of its rows", { skip, timeout: 180000 }, async () => {
  const id = await make("dashboard");
  const rows = Array.from({ length: 19 }, (_, i) => `<tr><td>Order ${i + 1}</td><td>${(i + 1) * 10}</td></tr>`).join("");
  await ok("edit_dashboard", { id, writes: [{ op: "set", path: "files/index.html", data: { text: `<div id="dash-root"><h1>Orders</h1><section class="card"><h3>Every row</h3><div style="overflow:auto;max-height:300px"><table><tbody>${rows}</tbody></table></div></section></div>` } }] });
  const parts = await T.run("look_at", { id });
  const words = parts.filter((p) => p.type === "text").map((p) => p.text).join("\n");
  assert.match(words, /“Every row” shows \d+ of its 19 rows; the rest scroll inside its box on the page/);
});
