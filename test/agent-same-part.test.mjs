// The same piece on many boards in one step (design_ops board.same, viewer/same-part.js): an agent told "same header
// everywhere" changes it on every board where it stands, found by what it is, each board keeping its own title; the
// answer says which boards were left alone and why; one undo_change takes it all back.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { contentHash } from "../lib/base.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

const connect = (name) => {
  const session = `same-part-${process.pid}-${name}`;
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: { "x-openrender-session": session, "x-openrender-agent": encodeURIComponent(name), ...(body == null ? {} : { "content-type": type || "application/json" }) }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  return makeTools({ client, link: (p) => p, agent: () => name });
};
const file = async (id, f) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/${f}.dc.html`)).text();
const screen = (title, cls = "bar") => `<div class="screen"><header class="${cls}"><span class="logo">Tidepool</span><h1>${title}</h1></header><main><p>${title}</p><button class="btn primary">Go</button></main></div>`;

test("same header on every board in one op: each keeps its title, the left-alone ones are said, one undo takes it back", async () => {
  const t = connect("Claude");
  const { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Pool" }));
  const add = (name, html) => ({ op: "board.add", name, html, w: 390, h: 844 });
  await t.call("design_ops", { id, ops: [add("Home", screen("Home")), add("Swim", screen("Swim times")), add("Me", screen("My account", "top")), add("Map", `<div class="screen"><main><p>Map</p></main></div>`), add("Kept", screen("Kept"))] });
  await t.call("design_ops", { id, ops: [{ op: "board.update", file: "Kept", set: { locked: true } }] });
  const before = { Home: await file(id, "Home"), Swim: await file(id, "Swim"), Me: await file(id, "Me"), Map: await file(id, "Map") };

  const r = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", board: "Home", find: "header", html: `<header class="bar dark"><span class="logo">Tidepool</span><h1>Home</h1><button class="icon">Help</button></header>` }] }));
  assert.equal(r.same.length, 1);
  assert.deepEqual(r.same[0].changed.sort(), ["Home.dc.html", "Me.dc.html", "Swim.dc.html"]);
  assert.deepEqual(r.same[0].left.sort(), ["Kept.dc.html: locked", "Map.dc.html: none like it"]);
  assert.match(await file(id, "Swim"), /<header class="bar dark"><span class="logo">Tidepool<\/span><h1>Swim times<\/h1><button class="icon">Help<\/button><\/header>/);
  assert.match(await file(id, "Me"), /<h1>My account<\/h1><button class="icon">Help/);
  assert.equal(await file(id, "Map"), before.Map);
  // what it wrote is its own: the next board.html on Swim needs no read
  await t.call("design_ops", { id, ops: [{ op: "board.html", file: "Swim", html: (await file(id, "Swim")).replace("Swim times", "Swim") }] });
  await t.call("undo_change", { id });
  await t.call("undo_change", { id });
  for (const f of ["Home", "Swim", "Me"]) assert.equal(await file(id, f), before[f], f);

  // put: the board without one gets it, where it stands; a style on the button everywhere
  const p = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header", html: `<header class="bar"><span class="logo">Tidepool</span><h1>Home</h1></header>`, put: true }, { op: "board.same", file: "Home", find: "button.primary", set: { style: { background: "#0a7" } } }] }));
  assert.ok(p.same[0].changed.includes("Map.dc.html (put in)"), JSON.stringify(p.same[0]));
  assert.match(await file(id, "Map"), /<div class="screen"><header class="bar"><span class="logo">Tidepool<\/span><h1>Home<\/h1><\/header><main>/);
  assert.deepEqual(p.same[1].changed.sort(), ["Home.dc.html", "Me.dc.html", "Swim.dc.html"]);
  assert.match(await file(id, "Me"), /<button class="btn primary" style="background: #0a7">Go<\/button>/);

  // what can't be picked is refused before anything is sent, and says why
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "main *", set: { style: { color: "red" } } }] }), /2 match main/);
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header" }] }), /html, what goes in its place, or set/);
});

test("page keeps it to one page", async () => {
  const t = connect("Claude");
  const { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Pages" }));
  await t.call("design_ops", { id, ops: [{ op: "page.add", page: { name: "Two" } }] });
  await t.call("design_ops", { id, ops: [{ op: "board.add", name: "A", html: screen("A"), w: 390, h: 844 }, { op: "board.add", name: "B", html: screen("B"), w: 390, h: 844 }, { op: "board.add", name: "C", html: screen("C"), w: 390, h: 844, page: "Two" }] });
  const r = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", file: "A", find: "header", html: `<header class="bar"><span class="logo">Pool</span><h1>A</h1></header>`, page: "Page 1" }] }));
  assert.deepEqual(r.same[0].changed.sort(), ["A.dc.html", "B.dc.html"]);
  assert.match(await file(id, "C"), /logo">Tidepool</);
});

test("board.same on a board the user changed since: the agent's next whole board from what it knew before is refused, his words stay", async () => {
  const t = connect("Claude");
  const { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Words" }));
  await t.call("design_ops", { id, ops: [{ op: "board.add", name: "Home", html: screen("Home"), w: 390, h: 844 }, { op: "board.add", name: "Swim", html: screen("Swim times"), w: 390, h: 844 }] });
  const mine = await file(id, "Swim");
  // he changes words on Swim by hand
  await fetch(`${S.url}/api/artifacts/${id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "board.html", file: "Swim.dc.html", html: mine.replace("<p>Swim times</p>", "<p>Lanes open at six</p>") }] }) });
  const r = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header", html: `<header class="bar dark"><span class="logo">Tidepool</span><h1>Home</h1></header>` }] }));
  assert.ok(r.same[0].changed.includes("Swim.dc.html"));
  assert.ok(!r.bases["Swim.dc.html"], "no base for a board it changed on words it hasn't read");
  assert.match(await file(id, "Swim"), /Lanes open at six/);
  // its whole Swim from before: refused, his words still there
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.html", file: "Swim", html: mine.replace("Swim times", "Swim") }] }), (e) => e instanceof ToolError);
  assert.match(await file(id, "Swim"), /Lanes open at six/);
  // a board it never read, changed by board.same: a whole write without a read is held back too
  const other = connect("Claude 2");
  await other.call("read_file", { id, path: "project/Home.dc.html" });
  await other.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header", html: `<header class="bar"><span class="logo">Pool</span><h1>Home</h1></header>` }] });
  await assert.rejects(other.call("design_ops", { id, ops: [{ op: "board.html", file: "Swim", html: "<p>Over</p>" }] }), /board\.same changed it/);
  assert.match(await file(id, "Swim"), /Lanes open at six/);
});

test("a board that would lose something of its own is left alone, said under left; word for word (keep: false) it goes", async () => {
  const t = connect("Claude");
  const { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Own" }));
  const add = (name, html) => ({ op: "board.add", name, html, w: 390, h: 844 });
  const tabs = (more = "") => `<div class="screen"><main><p>x</p></main><nav class="tabs"><a href="Home.dc.html" class="tab">Home</a><a href="Swim.dc.html" class="tab">Swim</a>${more}</nav></div>`;
  await t.call("design_ops", { id, ops: [add("Home", tabs()), add("Swim", tabs()), add("Me", tabs('<a href="Me.dc.html" class="tab" onclick="out()">Log out</a>'))] });
  const me = await file(id, "Me");
  const r = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "nav.tabs", html: `<nav class="tabs pill"><a href="Home.dc.html" class="tab">Home</a><a href="Swim.dc.html" class="tab">Swim</a></nav>` }] }));
  assert.deepEqual(r.same[0].changed.sort(), ["Home.dc.html", "Swim.dc.html"]);
  assert.equal(r.same[0].left.length, 1);
  assert.match(r.same[0].left[0], /^Me\.dc\.html: its own words “Log out” and what a press on it does \(onclick\) would go; change it on its own if it should$/);
  assert.equal(await file(id, "Me"), me);
  const w = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "nav.tabs", html: `<nav class="tabs pill"><a href="Home.dc.html" class="tab">Home</a><a href="Swim.dc.html" class="tab">Swim</a></nav>`, keep: false }] }));
  assert.ok(w.same[0].changed.includes("Me.dc.html"), JSON.stringify(w.same[0]));
});

test("board.same with html on the board it is picked from, read before he changed it: refused, his words stay", async () => {
  const t = connect("Claude");
  const { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Source" }));
  const head = (w) => `<div class="screen"><header class="bar"><span class="logo">Tidepool</span><a class="cta" href="#">${w}</a></header><main><p>x</p></main></div>`;
  await t.call("design_ops", { id, ops: [{ op: "board.add", name: "Home", html: head("Book a lane"), w: 390, h: 844 }, { op: "board.add", name: "Swim", html: head("Book a lane"), w: 390, h: 844 }] });
  const home = await file(id, "Home");
  await fetch(`${S.url}/api/artifacts/${id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "board.html", file: "Home.dc.html", html: home.replace("Book a lane", "Reserve your lane") }] }) });
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header", html: `<header class="bar dark"><span class="logo">Tidepool</span><a class="cta" href="#">Book a lane</a></header>` }] }), /changed since you read it/);
  assert.match(await file(id, "Home"), /Reserve your lane/);
  // read again (a second state of it: the base that read prints goes on the op): it goes
  await t.call("read_file", { id, path: "project/Home.dc.html" });
  const base = contentHash(await file(id, "Home"));
  const r = JSON.parse(await t.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header", base, html: `<header class="bar dark"><span class="logo">Tidepool</span><a class="cta" href="#">Reserve your lane</a></header>` }] }));
  assert.deepEqual(r.same[0].changed.sort(), ["Home.dc.html", "Swim.dc.html"]);
  assert.ok(r.bases["Home.dc.html"], "what it wrote there is its own");
  // never read by this one: refused before anything goes
  const other = connect("Claude 3");
  await assert.rejects(other.call("design_ops", { id, ops: [{ op: "board.same", file: "Home", find: "header", html: `<header class="bar"><span class="logo">Pool</span><a class="cta" href="#">Go</a></header>` }] }), (e) => e instanceof ToolError);
  assert.match(await file(id, "Home"), /Reserve your lane/);
});
