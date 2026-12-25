// What the laptop can do, on the hosted site: start on a design system and a default, Turn into, PowerPoint in, a doc's
// diagrams drawn by the page that asks, comments on an area as an agent reads them, what agents changed on another
// instance, and a page with its title. Two people, and server instances that each begin with nothing in their hands.

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { UPLOADS } from "../site/lib/supabase/host.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { isArt } from "../viewer/doc-art.js";
import { writePng } from "../lib/png.mjs";
import { openZip, zip } from "../lib/zip.mjs";

const good = (r, what = "") => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const DOC = "# Plan\n\nIntro.\n\n## Flow\n\n```mermaid\nflowchart LR\n  A[Start] --> B[End]\n```\n\n## Numbers\n\n```chart\ntype: bar\ntitle: Sales\n\nQ, Sales\nQ1, 3\nQ2, 5\n```\n";
const CODE = "flowchart LR\n  A[Start] --> B[End]";
const svg = (words) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100" width="200" height="100"><text x="10" y="20">${words}</text></svg>`;
// The tools as the hosted MCP has them (site/lib/supabase/agent.mjs): their calls answered by a host for one person.
function toolsOf(p, host) {
  const client = { async call(method, url, body, { raw = false, type } = {}) {
    const r = await host.handle({ method, url: `https://or.example${url}`, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? null : Buffer.isBuffer(body) ? body : Buffer.from(type ? body : JSON.stringify(body)) }, p.ctx);
    if (r.status >= 400) { let data = null; try { data = JSON.parse(r.body.toString()); } catch {} throw Object.assign(new ToolError(data?.error || String(r.status)), { data }); }
    return raw ? r.body : JSON.parse(r.body.toString() || "null");
  } };
  const tools = makeTools({ client, link: (x) => `https://or.example${x}`, agent: () => "Claude", platform: "hosted", opener: () => {} });
  return async (name, args) => (await tools.run(name, args)).map((c) => c.text).join("\n");
}

// ---------- a design system to start on

test("a design and a deck start on the design system asked for, also on an instance that never opened it", async (t) => {
  const w = hosted(t), a = w.person("ann"), sys = await a.make("design-system", "Brand"), two = w.newHost();
  for (const type of ["design", "slides"]) {
    const r = good(await a.call("POST", "/api/artifacts", { type, title: "On it", designSystem: sys }, two), type);
    assert.equal(r.designSystem, sys);
    const seen = good(await a.call("GET", `/api/artifacts/${r.id}`, null, w.newHost()));
    assert.deepEqual(seen.uses, { id: sys, title: "Brand", url: `/a/${sys}` });
  }
  const n = w.db.rows.length;
  assert.match((await a.call("POST", "/api/artifacts", { type: "design", designSystem: "nope" }, two)).body.error, /no design system nope/);
  assert.match((await a.call("POST", "/api/artifacts", { type: "design-system", designSystem: sys }, two)).body.error, /goes with a design, slides, a doc, a sheet, a dashboard, a whiteboard, an animation or a web page/);
  assert.equal(w.db.rows.length, n, "nothing half made");
  assert.equal(good(await a.call("POST", "/api/artifacts", { type: "doc", title: "On it", designSystem: sys }, two)).designSystem, sys, "a doc too");
  const sheet = good(await a.call("POST", "/api/artifacts", { type: "sheet", title: "On it", designSystem: sys }, two));
  assert.equal(sheet.designSystem, sys, "and a sheet");
  assert.deepEqual(good(await a.call("GET", `/api/artifacts/${sheet.id}/system`, null, w.newHost())).sheet.follow, {});
  const dash = good(await a.call("POST", "/api/artifacts", { type: "data", title: "On it", designSystem: sys }, two));
  assert.equal(dash.designSystem, sys, "and a dashboard");
  assert.equal(good(await a.call("GET", `/api/artifacts/${dash.id}`, null, w.newHost())).uses.id, sys);
});

test("a default design system: for new designs and decks, seen at once on every instance, and taken away", async (t) => {
  const w = hosted(t), a = w.person("ann"), one = w.newHost(), two = w.newHost();
  const sys = await a.make("design-system", "Brand"), other = await a.make("design-system", "Other"), doc = await a.make("doc", "Doc");
  const get = async (h) => good(await a.call("GET", "/api/defaults", null, h)).designSystem, set = (id, h) => a.call("PUT", "/api/defaults", { designSystem: id }, h);
  const make = async (type, h, more = {}) => good(await a.call("POST", "/api/artifacts", { type, ...more }, h)).designSystem;
  assert.equal(await get(one), null);
  assert.equal(await make("design", one), undefined);
  assert.deepEqual(good(await set(sys, one)), { designSystem: { id: sys, title: "Brand" } });
  assert.deepEqual(await get(two), { id: sys, title: "Brand" });
  assert.equal(await make("design", two), sys);
  assert.equal(await make("slides", w.newHost()), sys);
  assert.equal(await make("design", two, { designSystem: null }), undefined, "none, said");
  assert.equal(await make("doc", two), undefined);
  // The site's own New button (POST /api/renders) makes it through the host directly.
  assert.equal((await two.create(a.ctx.supabase, a.ctx.user, { kind: "design" })).designSystem, sys);
  for (const bad of [doc, "nope", "", 7, {}]) assert.equal((await set(bad, two)).status, 400, String(bad));
  assert.match((await a.call("PUT", "/api/defaults", {}, two)).body.error, /is needed/);
  assert.deepEqual(await get(one), { id: sys, title: "Brand" }, "a refused one changes nothing");
  good(await set(other, two));
  assert.equal((await get(one)).id, other);
  // In the trash it doesn't count; back, it does.
  good(await a.call("DELETE", `/api/artifacts/${other}`, null, one));
  assert.equal(await get(two), null);
  assert.equal(await make("design", two), undefined);
  await one.restore(a.ctx.supabase, a.ctx.user, other);
  assert.equal((await get(two)).id, other);
  good(await set(null, one));
  assert.equal(await get(two), null);
  assert.equal(await make("design", two), undefined);
  assert.equal([...w.db.files.keys()].filter((f) => f.startsWith("ann/.defaults/")).length, 1, "older ones don't pile up");
});

test("a default set on a machine whose clock is behind still counts, and a bucket that doesn't answer holds up no new design", async (t) => {
  const w = hosted(t), a = w.person("ann"), sys = await a.make("design-system", "Brand"), other = await a.make("design-system", "Other");
  w.db.files.set(`ann/.defaults/system/${Date.now() + 3600000}-00000000-${Buffer.from(sys).toString("hex")}`, Buffer.from("1"));
  assert.equal(good(await a.call("GET", "/api/defaults")).designSystem.id, sys);
  good(await a.call("PUT", "/api/defaults", { designSystem: other }));
  assert.equal(good(await a.call("GET", "/api/defaults", null, w.newHost())).designSystem.id, other);
  w.db.H.before = (i) => (i.op === "list" ? "no answer" : null);
  assert.equal(good(await a.call("POST", "/api/artifacts", { type: "design" })).designSystem, undefined);
  assert.equal((await a.call("GET", "/api/defaults")).status, 502, "asked for by itself, it says so");
});

test("an agent sets the default and starts on it", async (t) => {
  const w = hosted(t), a = w.person("ann"), sys = await a.make("design-system", "Brand"), run = toolsOf(a, w.newHost());
  assert.match(await run("set_default_design_system", {}), /no default design system/);
  assert.match(await run("set_default_design_system", { system: sys }), /use the design system "Brand"/);
  const made = JSON.parse(await toolsOf(a, w.newHost())("create_artifact", { type: "slides", title: "Deck" }));
  assert.equal(made.designSystem, sys);
  assert.match(made.build_with, /the user's default/);
});

// ---------- Turn into

test("Turn into, every kind that needs no browser: made from a render this instance never opened, with a row of its own", async (t) => {
  const w = hosted(t), a = w.person("ann");
  const doc = await a.doc("Plan", DOC), board = await a.make("whiteboard", "Board"), sheet = await a.make("sheet", "Numbers");
  good(await a.call("POST", `/api/artifacts/${board}/board/ops`, { ops: [{ op: "item.add", item: { kind: "sticky", text: "An idea", x: 0, y: 0, w: 160, h: 160 } }] }));
  good(await a.call("POST", `/api/artifacts/${sheet}/sheet/import?format=csv`, Buffer.from("Name,Amount\nAda,1\nBo,2\nCy,4\n")));
  const made = {};
  for (const [id, to, kind] of [[doc, "slides"], [board, "doc"], [board, "slides"], [sheet, "data"]]) {
    const before = JSON.stringify(w.row(id).content), r = await a.call("POST", `/api/artifacts/${id}/turn-into`, { to }, w.newHost());
    assert.equal(r.status, 201, `${kind || ""}${to}: ${JSON.stringify(r.body)}`);
    made[`${id}${to}`] = r.body.id;
    assert.equal(w.row(r.body.id).kind, to);
    assert.equal(w.row(r.body.id).owner_id, "ann");
    assert.equal(JSON.stringify(w.row(id).content), before, "the original stays as it was");
    const seen = good(await a.call("GET", `/api/artifacts/${r.body.id}`, null, w.newHost()));
    assert.equal(seen.basedOn.id, id, "says what it is based on");
  }
  for (const to of ["doc", "design"]) assert.equal((await a.call("POST", `/api/artifacts/${made[`${doc}slides`]}/turn-into`, { to }, w.newHost())).status, 201, to);
  // The dashboard reads the sheet live, also where the sheet was never opened.
  const dash = made[`${sheet}data`], [name] = Object.keys(good(await a.call("GET", `/api/artifacts/${dash}/dash`, null, w.newHost())).datasets);
  const rows = good(await a.call("GET", `/api/artifacts/${dash}/dash/source/${name}`, null, w.newHost())).rows;
  assert.deepEqual(rows.map((r) => r.Amount), [1, 2, 4]);
});

test("Turn into on a dashboard is refused in plain words, for a person and for an agent, and nothing is made", async (t) => {
  const w = hosted(t), a = w.person("ann"), dash = await a.make("data", "Figures"), n = w.db.rows.length;
  for (const to of ["doc", "slides"]) {
    const r = await a.call("POST", `/api/artifacts/${dash}/turn-into`, { to }, w.newHost());
    assert.equal(r.status, 501);
    assert.match(r.body.error, /on the hosted site yet: that needs a browser/);
    assert.doesNotMatch(r.body.error, /Chrome/);
    await assert.rejects(toolsOf(a, w.newHost())("turn_into", { id: dash, to }), /hosted site yet/);
  }
  assert.match((await a.call("POST", `/api/artifacts/${dash}/turn-into`, { to: "sheet" })).body.error, /can be turned into a doc or slides, not a sheet/);
  assert.equal(w.db.rows.length, n);
});

// ---------- a doc's diagrams, drawn by the page that asks

const png = () => writePng(Buffer.alloc(4 * 4 * 4, 200), 4, 4).toString("base64");
const artText = (type) => parseDoc(DOC).find((b) => isArt(b) && b.type === type).text;

test("a doc as HTML, Word and slides has the diagrams the page drew; without them it says which went out as code", async (t) => {
  const w = hosted(t), a = w.person("ann"), doc = await a.doc("Plan", DOC), two = w.newHost();
  const ask = async (method, format, pictures) => {
    const r = await two.handle({ method, url: `/api/artifacts/${doc}/doc/export?format=${format}`, headers: { "content-type": "application/json" }, body: pictures ? Buffer.from(JSON.stringify({ pictures })) : null }, a.ctx);
    assert.equal(r.status, 200, String(r.body).slice(0, 200));
    return { body: r.body, left: JSON.parse(decodeURIComponent(r.headers["x-openrender-left-out"] || "%5B%5D")) };
  };
  const word = (b) => openZip(b).map((f) => [f.name, f.data ?? f.read?.()]);
  const bare = await ask("GET", "html");
  assert.match(String(bare.body), /<svg[^>]*role="img"/, "the chart is drawn without a browser");
  assert.match(String(bare.body), /This diagram isn't drawn here/);
  assert.equal(bare.left.length, 1);
  assert.match(bare.left[0].what, /Flowchart/);
  const html = await ask("POST", "html", [{ code: CODE, svg: svg("DRAWN"), w: 200, h: 100 }]);
  assert.match(String(html.body), /<img src="data:image\/svg\+xml[^"]*DRAWN/);
  assert.doesNotMatch(String(html.body), /isn't drawn here/);
  assert.deepEqual(html.left, []);
  const plain = await ask("GET", "docx");
  assert.equal(plain.left.length, 1);
  assert.equal(word(plain.body).filter(([n]) => /media\//.test(n)).length, 0);
  const docx = await ask("POST", "docx", [{ text: artText("diagram"), png: png(), w: 200, h: 100 }, { text: artText("chart"), png: png(), w: 200, h: 100 }]);
  assert.equal(word(docx.body).filter(([n]) => /media\//.test(n)).length, 2);
  assert.deepEqual(docx.left, []);

  const r = good(await a.call("POST", `/api/artifacts/${doc}/turn-into`, { to: "slides", pictures: [{ code: CODE, svg: svg("DRAWN"), w: 200, h: 100 }] }, two));
  assert.deepEqual(r.left, []);
  assert.ok(Object.entries(w.row(r.id).content.files).some(([rel, x]) => /^assets\/diagram-.*\.svg$/.test(rel) && x.includes("DRAWN")));
  assert.equal(good(await a.call("POST", `/api/artifacts/${doc}/turn-into`, { to: "slides" }, two)).left.length, 1);
});

test("pictures that aren't, or aren't of this doc, are left out of a file, and what is in one can't run", async (t) => {
  const w = hosted(t), a = w.person("ann"), doc = await a.doc("Plan", DOC);
  const html = async (pictures) => String((await a.call("POST", `/api/artifacts/${doc}/doc/export?format=html`, { pictures })).body);
  const evil = `<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(2)</script></svg>`;
  const out = await html([{ code: CODE, svg: evil, w: 10, h: 10 }]);
  assert.doesNotMatch(out, /<script|onload="alert/, "only as an image's address, where no script runs");
  for (const bad of [
    "x", {}, [null, 3, "x"], [{ code: "another diagram", svg: svg("STRAY"), w: 1, h: 1 }], [{ code: CODE, svg: `"><script>STRAY</script>`, w: 10, h: 10 }], [{ code: CODE, svg: svg("STRAY") + "<b>", w: 10, h: 10 }],
    [{ code: CODE, svg: svg("STRAY"), w: `1" onerror="x`, h: 10 }], [{ code: CODE, svg: svg("STRAY"), w: 1e9, h: 10 }], [{ code: CODE, svg: { a: "STRAY" }, w: 10, h: 10 }],
  ]) assert.doesNotMatch(await html(bad), /STRAY|onerror/, JSON.stringify(bad));
  for (const no of ["", "aGVsbG8=", png().slice(0, 40), 7, null]) {
    const r = await a.call("POST", `/api/artifacts/${doc}/doc/export?format=docx`, { pictures: [{ text: artText("diagram"), png: no, w: 10, h: 10 }] });
    assert.equal(r.status, 200);
    assert.ok(!openZip(Buffer.from(r.body)).some((f) => /media\//.test(f.name)), String(no));
  }
});

// ---------- PowerPoint in

const SAMPLE = fs.readFileSync(path.join(ROOT, "test", "fixtures", "every-kind.pptx"));
const withParts = (n) => zip([...openZip(SAMPLE).map((f) => ({ name: f.name, data: f.data ?? f.read() })), ...Array.from({ length: n }, (_, i) => ({ name: `ppt/extra/part${i}.xml`, data: Buffer.from("<a/>") }))]);

test("a PowerPoint file becomes a deck of one's own, whole on every instance", async (t) => {
  const w = hosted(t), a = w.person("ann");
  const r = good(await a.call("POST", "/api/artifacts/import?file=Q3%20plan.pptx", SAMPLE));
  assert.equal(r.title, "Q3 plan");
  assert.ok(Array.isArray(r.skipped) && r.slides > 1);
  const d = good(await a.call("GET", `/api/artifacts/${r.id}/deck`, null, w.newHost()));
  assert.equal(d.deck.slides.length, r.slides);
  const row = w.row(r.id), pics = Object.keys(row.content.blobs).filter((f) => f.startsWith("assets/"));
  assert.equal(row.kind, "slides");
  assert.ok(pics.length > 0);
  const two = w.newHost();
  for (const f of pics) assert.equal((await two.handle({ method: "GET", url: `/a/${r.id}/files/${f}`, headers: {}, body: null }, a.ctx)).status, 200, f);
});

test("a PowerPoint file with many parts is read as one, and one past the site's limits is refused in words with nothing left", async (t) => {
  const w = hosted(t), a = w.person("ann");
  good(await a.call("POST", "/api/artifacts/import?file=big.pptx", withParts(UPLOADS.zip.files + 100)), "more parts than a design may have files");
  const rows = w.db.rows.length, files = w.db.files.size, was = { ...UPLOADS.pptx };
  t.after(() => Object.assign(UPLOADS.pptx, was));
  for (const [limit, v, said] of [["files", 30, /files|parts/i], ["nodes", 50, /more in it than fits/], ["ms", -1, /too long to read/], ["html", 100, /more on its slides/]]) {
    Object.assign(UPLOADS.pptx, was, { [limit]: v });
    const h = w.newHost(), r = await a.call("POST", "/api/artifacts/import?file=x.pptx", SAMPLE, h);
    assert.equal(r.status, 400, limit);
    assert.match(r.body.error, said);
    assert.equal(w.db.rows.length, rows);
    assert.equal(w.db.files.size, files);
  }
  Object.assign(UPLOADS.pptx, was, { pictures: 0.5 });
  const r = await a.call("POST", "/api/artifacts/import?file=x.pptx", SAMPLE, w.newHost());
  assert.match(String(r.body.error || ""), /pictures and at most 0.5 fit/);
});

// ---------- comments on an area, for an agent

test("an agent reads a comment on an area with its size and what is in it, on an instance that never opened the render", async (t) => {
  const w = hosted(t), a = w.person("ann"), board = await a.make("whiteboard", "Board"), design = await a.make("design", "Shop");
  good(await a.call("POST", `/api/artifacts/${board}/board/ops`, { ops: [{ op: "item.add", item: { id: "s1", kind: "sticky", text: "Price first", x: 20, y: 20, w: 100, h: 100 } }, { op: "item.add", item: { id: "s2", kind: "sticky", text: "Far away", x: 2000, y: 20, w: 100, h: 100 } }] }));
  good(await a.call("POST", `/api/artifacts/${design}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 400, h: 300 }, html: "<html><body><h1>Home</h1></body></html>" }] }));
  good(await a.call("POST", `/api/artifacts/${board}/comments`, { text: "This part", anchor: { x: 0, y: 0, w: 300, h: 200 } }));
  good(await a.call("POST", `/api/artifacts/${design}/comments`, { text: "And this", anchor: { board: "Home.dc.html", x: 10, y: 10, w: 200, h: 80, inside: ['Heading "Home"'] } }));
  const said = await toolsOf(a, w.newHost())("list_comments", {});
  assert.match(said, /Price first/);
  assert.doesNotMatch(said, /Far away/);
  assert.match(said, /Heading \\?"Home/);
  assert.match(said, /300/);
});

// ---------- what agents changed

test("what an agent changed is listed, seen at work and taken back on another instance, and the person's words stay", async (t) => {
  const w = hosted(t), a = w.person("ann"), doc = await a.doc("Plan", "# Plan\n\nMine.\n\nSecond.\n"), run = toolsOf(a, w.newHost());
  await run("get_doc", { id: doc });
  await run("edit_doc", { id: doc, edits: [{ find: "Mine.", replace: "Agent's." }, { append: "[[pending: the costs]]" }] });
  const two = w.newHost(), at = `/api/artifacts/${doc}/agent`;
  const l = good(await a.call("GET", at, null, two));
  assert.equal(l.changes.length, 1);
  assert.equal(l.writing[0]?.agent.name, "Claude", "at work, as a page reading again sees it");
  assert.ok(l.writing[0].places.length > 0, "and where");
  const tab = () => a.call("GET", `/api/artifacts/${doc}/doc/tabs/t1`, null, w.newHost()).then((r) => good(r));
  let now = await tab();
  assert.match(now.markdown, /\[\[pending: the costs\]\]/);
  good(await a.call("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: now.markdown.replace("Second.", "Second, and mine."), base: now.hash }, two));
  good(await a.call("POST", `${at}/changes/${l.changes[0].id}/undo`, {}, w.newHost()));
  now = await tab();
  assert.match(now.markdown, /Mine\./);
  assert.match(now.markdown, /Second, and mine\./);
  assert.doesNotMatch(now.markdown, /Agent's|pending/);
});

// ---------- a render from before there were versions

test("a render with no version yet keeps itself before its first change, and a history is never begun anew", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.doc("Old", "Blue teapot\n"), at = `/api/artifacts/${id}`;
  const write = async (markdown, h) => {
    const tab = good(await a.call("GET", `${at}/doc/tabs/t1`, null, h));
    return good(await a.call("PUT", `${at}/doc/tabs/t1`, { markdown, base: tab.hash }, h));
  };
  const list = async () => good(await a.call("GET", `${at}/versions`, null, w.newHost()));
  // As a row from back then: its files, and no history.
  const c = w.row(id).content;
  for (const k of ["files", "blobs"]) for (const rel of Object.keys(c[k] || {})) if (/\.history\//.test(rel)) delete c[k][rel];
  assert.equal((await list()).length, 0);
  await write("Red\n", w.newHost());
  let l = await list();
  assert.deepEqual(l.map((v) => v.author.name), ["ann", "Earlier edits"]);
  const first = l[1].id;
  // Servers that each begin with nothing loaded: the history they didn't fetch is there all the same.
  await write("Green\n", w.newHost());
  l = await list();
  assert.deepEqual(l.filter((v) => v.author.name === "Earlier edits").map((v) => v.id), [first]);
  assert.equal(l.length, 2);
  good(await a.call("POST", `${at}/versions/${first}/restore`, {}, w.newHost()));
  assert.match(good(await a.call("GET", `${at}/doc/tabs/t1`, null, w.newHost())).markdown, /Blue teapot/);
});

// ---------- a page's title

test("a render's page is sent with its title and its kind's icon to its owner, and nothing of it to anybody else", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("bob"), id = await a.doc(`Pay <b>"review"</b> & $& more`, "# Secret plan\n\nSalaries.\n");
  for (const h of [undefined, w.newHost()]) {
    const r = String((await a.call("GET", `/a/${id}`, null, h)).body);
    assert.match(r, /<title>Pay &lt;b&gt;&quot;review&quot;&lt;\/b&gt; &amp; \$&amp; more · OpenRender<\/title>/);
    assert.match(r, /rel="icon" href="data:image\/svg/);
    assert.doesNotMatch(r.slice(0, r.indexOf("</head>")), /Salaries|og:image/, "nobody else opens it, so no words or picture for a link");
    assert.match(r.slice(r.indexOf('<div id="first-look"')), /^[^\n]*Salaries\./, "its owner has the first lines at once");
    for (const who of [b.ctx, { supabase: null, user: null }]) for (const [m, u] of [["GET", `/a/${id}`], ["HEAD", `/a/${id}`], ["GET", `/a/${id}?version=x`], ["GET", `/a/${id}/picture.jpg`]]) {
      const x = await (h || w.newHost()).handle({ method: m, url: u, headers: {}, body: null }, who);
      assert.ok([401, 404].includes(x.status), `${m} ${u} ${x.status}`);
      assert.doesNotMatch(JSON.stringify(x.headers) + x.body, /Pay|Salaries|doc\b/);
    }
  }
  good(await a.call("PATCH", `/api/artifacts/${id}`, { title: "Renamed" }));
  assert.match(String((await a.call("GET", `/a/${id}`, null, w.newHost())).body), /<title>Renamed · OpenRender/);
});

test("where the site has a browser, its owner's page of a render names its picture too, at an address only they get", async () => {
  const { openPageHead } = await import("../site/lib/supabase/host-page.mjs");
  const page = { status: 200, headers: { "content-type": "text/html" }, body: Buffer.from('<html><head><title>OpenRender</title><link rel="icon" href="x"></head><body></body></html>') };
  const row = { id: "r1", kind: "doc", title: "Bakery plan" };
  const with_ = String((await openPageHead({ repoRoot: ROOT, picture: true })(page, row, "https://site.example/a/r1")).body);
  assert.match(with_, /<title>Bakery plan · OpenRender<\/title>/);
  assert.match(with_, /<meta property="og:image" content="https:\/\/site\.example\/a\/r1\/picture\.jpg">/);
  assert.match(with_, /<meta property="og:title" content="Bakery plan">/);
  assert.doesNotMatch(String((await openPageHead({ repoRoot: ROOT })(page, row, "https://site.example/a/r1")).body), /og:image/, "no browser, no picture");
});

test("installed as an app: a render's page names its own manifest, a window that opens on it, for its owner only; the site's opens on Your renders", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("bob"), id = await a.doc("Bakery plan", "# Plan\n\nBread.\n");
  for (const h of [undefined, w.newHost()]) {
    const page = String((await a.call("GET", `/a/${id}`, null, h)).body);
    assert.match(page, new RegExp(`<link rel="manifest" crossorigin="use-credentials" href="/a/${id}/app.webmanifest">`));
    assert.match(page, /<link rel="apple-touch-icon" href="\/viewer\/icons\/doc-mask\.png">/);
    const r = await a.call("GET", `/a/${id}/app.webmanifest`, null, h);
    assert.equal(r.status, 200);
    assert.deepEqual({ id: r.body.id, name: r.body.name, start_url: r.body.start_url, scope: r.body.scope, display: r.body.display }, { id: `/a/${id}`, name: "Bakery plan", start_url: `/a/${id}`, scope: `/a/${id}`, display: "standalone" });
    assert.deepEqual(r.body.icons.map((i) => [i.src, i.sizes, i.purpose]), [["/viewer/icons/doc-192.png", "192x192", "any"], ["/viewer/icons/doc-512.png", "512x512", "any"], ["/viewer/icons/doc-mask.png", "512x512", "maskable"]]);
    for (const i of r.body.icons) assert.ok(fs.existsSync(path.join(ROOT, i.src)), i.src);
    // Nothing more than a window: no notifications, files, sharing or shortcuts.
    assert.deepEqual(Object.keys(r.body).filter((k) => /protocol|file_handlers|share_target|shortcuts|launch_handler|permissions/.test(k)), []);
    for (const who of [b.ctx, { supabase: null, user: null }]) {
      const x = await (h || w.host()).handle({ method: "GET", url: `/a/${id}/app.webmanifest`, headers: {}, body: null }, who);
      assert.ok([401, 404].includes(x.status), `${x.status}`);
      assert.doesNotMatch(String(x.body), /Bakery/);
    }
  }
  const site = JSON.parse(fs.readFileSync(path.join(ROOT, "site/app/manifest.webmanifest"), "utf8"));
  assert.deepEqual({ id: site.id, start_url: site.start_url, scope: site.scope, display: site.display }, { id: "/renders", start_url: "/renders", scope: "/", display: "standalone" });
  for (const i of site.icons) assert.ok(fs.existsSync(path.join(ROOT, "site/public", i.src)), i.src);
});

test("asked again because no answer came, an import and a Turn into are there once, whichever instance is asked", async (t) => {
  const w = hosted(t), a = w.person("ann"), b = w.person("bob"), file = fs.readFileSync(path.join(ROOT, "test", "fixtures", "every-kind.pptx"));
  const into = (p, mid) => p.call("POST", `/api/artifacts/import?file=x.pptx&mid=${mid}`, file, w.newHost());
  const made = () => { for (const r of w.db.rows) r.created_at = new Date().toISOString(); };      // the stand-in's clock is its own
  const first = good(await into(a, "t_import-1")); made();
  const again = good(await into(a, "t_import-1"));
  assert.equal(again.id, first.id);
  assert.notEqual(good(await into(a, "txImport-1")).id, first.id, "another one is another one");
  assert.notEqual(good(await into(b, "t_import-1")).id, first.id, "and so is somebody else's");
  const doc = await a.doc("Plan", "# Plan\n\nWords.\n"), turn = (mid, host = w.newHost()) => a.call("POST", `/api/artifacts/${doc}/turn-into`, { to: "slides", mid }, host);
  const deck = good(await turn("t_turn-0001")); made();
  assert.equal(good(await turn("t_turn-0001")).id, deck.id);
  assert.notEqual(good(await turn("t_turn-0002")).id, deck.id);
  assert.equal(w.db.rows.filter((r) => r.owner_id === "ann").length, 5);
});

test("a save that lands while its render is deleted for good leaves none of its files behind", async (t) => {
  for (const stop of ["upload", "update"]) {
    const w = hosted(t), a = w.person("ann"), id = await a.make("design", "Going"), one = w.newHost(), two = w.newHost();
    good(await a.call("GET", `/api/artifacts/${id}`, null, one));
    let go, there;
    const reached = new Promise((r) => { there = r; }), held = new Promise((r) => { go = r; });
    w.db.H.wait = async (i) => { if (i.op === stop && (stop === "upload" ? i.p.startsWith(`ann/${id}/`) : i.values?.content)) { there(); await held; } };
    const save = a.call("PUT", `/api/artifacts/${id}/files/assets/${"cd".repeat(16)}.png`, writePng(Buffer.alloc(64, 200), 4, 4), one);
    await reached;
    await two.purge(a.ctx.supabase, a.ctx.user, id);
    go();
    assert.equal((await save).status, 404, stop);
    assert.deepEqual([...w.db.files.keys()].filter((f) => f.startsWith(`ann/${id}/`)), [], stop);
    assert.equal(w.row(id), undefined);
  }
});
