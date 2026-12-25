// An agent at work, on the page (viewer/agent-live.js): what shows when, the outlines, the card and its Undo. The page
// runs on fake-dom.mjs against a real server: its requests go out, the server's events come in.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";

let S, clock = Date.now();
// The server's events as they come, as the page's EventSource hands them over.
const ev = { events: [], stop: new AbortController() };
async function listen() {
  const r = (await realFetch(S.url + "/api/events", { signal: ev.stop.signal })).body.getReader();
  (async () => {
    let buf = "";
    try { for (;;) { const { value, done } = await r.read(); if (done) return; buf += Buffer.from(value).toString("utf8"); let i; while ((i = buf.indexOf("\n\n")) >= 0) { const d = /^data: (.*)$/m.exec(buf.slice(0, i))?.[1]; buf = buf.slice(i + 2); if (d) try { ev.events.push(JSON.parse(d)); } catch {} } } } catch {}
  })();
}
const realFetch = globalThis.fetch;
before(async () => { S = await startServer({ watch: false, browser: null, versionClock: () => clock }); await listen(); });
after(async () => { ev.stop.abort(); await S.stop(); });

const { openDoc, fire, tick } = await import("./doc-dom.mjs");
const { createLive, initAgentLive, outliner, middle, blockAt, partsChanged, whereOf, WRITING_MS } = await import("../viewer/agent-live.js");
globalThis.fetch = (u, o) => realFetch(String(u).startsWith("/") ? S.url + u : u, o);
// Dialogs, which the fake elements lack.
const Elem = Object.getPrototypeOf(document.body);
Elem.showModal = function () { this.setAttribute("open", ""); };
Elem.close = function () { if (!this.hasAttribute("open")) return; this.removeAttribute("open"); this.dispatchEvent({ type: "close", bubbles: false, target: this }); };
document.visibilityState = "visible";

const at = (ms) => new Date(1e12 + ms).toISOString();
const change = (id, ms, more = {}) => ({ id, agent: { name: "Claude", kind: "agent" }, at: at(ms), startedAt: at(ms), writes: 1, summary: "1 paragraph changed", places: [{ key: "k", section: "Risks", label: "None yet.", block: 1 }], ...more });

// ---------- what is shown when

function live(start = 0) {
  let t = 1e12 + start, kept = null;
  const seen = { get: () => kept, set: (v) => { kept = JSON.parse(JSON.stringify(v)); } };
  const make = () => createLive({ now: () => t, seen });
  return { L: make(), make, go: (ms) => { t += ms; }, get t() { return t - 1e12; } };
}

test("while the writes arrive the sign names the agent and the place; the card comes once they stop, also when the agent dies midway", () => {
  const X = live(), { L } = X;
  L.load({ now: at(0), writing: [], changes: [] });
  L.event({ state: "wrote", agent: { name: "Claude" }, change: change("c1", 0), places: [{ section: "Risks", label: "None yet." }] });
  assert.deepEqual([L.view().writing.names, L.view().writing.where, L.view().card], [["Claude"], "Risks", null]);
  X.go(4000);
  L.event({ state: "wrote", agent: { name: "Claude" }, change: change("c1", 4000, { writes: 2 }), places: [{ label: "Costs" }] });
  X.go(4000);
  assert.equal(L.view().writing.where, "Costs");
  assert.equal(L.next(), WRITING_MS - 4000);
  X.go(WRITING_MS - 4000);                       // nothing more ever comes
  assert.equal(L.view().writing, null);
  assert.equal(L.view().card.id, "c1");
  assert.equal(L.next(), null);
});

test("two agents at once are both named, and each gets its card when it is done", () => {
  const X = live(), { L } = X;
  L.load({ now: at(0), writing: [], changes: [] });
  L.event({ state: "wrote", agent: { name: "Claude" }, change: change("c1", 0) });
  X.go(3000);
  L.event({ state: "wrote", agent: { name: "Codex" }, change: change("c2", 3000, { agent: { name: "Codex", kind: "agent" } }) });
  assert.deepEqual(L.view().writing.names, ["Claude", "Codex"]);
  X.go(3500);
  assert.deepEqual([L.view().writing.names, L.view().card.id, L.view().more], [["Codex"], "c1", 0]);
  X.go(3500);
  assert.deepEqual([L.view().card.id, L.view().more], ["c2", 1]);
});

test("a closed card stays away after a reload, and comes back when that change grows; an old or undone one gets none", () => {
  const X = live(), list = (...changes) => ({ now: at(X.t), writing: [], changes });
  X.L.load(list(change("c1", 0)));
  assert.equal(X.L.view().card.id, "c1");
  X.L.dismiss();
  assert.equal(X.L.view().card, null);
  const L2 = X.make();
  L2.load(list(change("c1", 0)));
  assert.equal(L2.view().card, null);
  L2.event({ state: "wrote", agent: { name: "Claude" }, change: change("c1", 5000) });
  X.go(20000);
  assert.equal(L2.view().card.id, "c1");
  const L3 = X.make();
  X.go(2 * 24 * 3600 * 1000);
  L3.load(list(change("c9", 100)));
  assert.equal(L3.view().card, null, "older than a day");
  L3.load(list(change("c10", X.t, { undone: { by: { name: "Me" }, at: at(X.t) } }), change("c11", X.t, { undoes: "c10", agent: { name: "Me", kind: "person" } })));
  assert.equal(L3.view().card, null);
});

test("a card that was seen doesn't come again on the next open; one never seen does, and a change that grew is new", () => {
  const X = live(), list = (ms = 0) => ({ now: at(X.t), writing: [], changes: [change("c1", ms)] });
  X.L.load(list());
  const unseen = X.make(); X.go(60000); unseen.load(list());
  assert.equal(unseen.view().card?.id, "c1", "not seen yet: it comes again");
  X.L.shown(["c1"]);
  assert.equal(X.L.view().card?.id, "c1", "seen, it stays for this visit");
  X.L.load(list());
  assert.equal(X.L.view().card?.id, "c1", "also when this page reads again");
  const again = X.make(); X.go(1000); again.load(list());
  assert.equal(again.view().card, null, "opened again a moment later: gone");
  const grew = X.make(); X.go(1000); grew.load(list(5000));
  assert.equal(grew.view().card?.id, "c1", "the agent changed more since: new");
});

test("a page that hears no events learns from what it reads: who writes now, and what to outline", () => {
  const X = live(), { L } = X;
  const w = (ms) => ({ now: at(X.t), writing: [{ agent: { name: "Claude" }, change: "c1", places: [{ key: "k", block: 2, label: "x" }], ago: 1000 }], changes: [change("c1", ms)] });
  assert.deepEqual(L.load({ now: at(0), writing: [], changes: [] }), []);
  X.go(5000);
  assert.deepEqual(L.load(w(4000)).map((p) => p.block), [2]);
  assert.deepEqual(L.view().writing.names, ["Claude"]);
  assert.deepEqual(L.load(w(4000)), [], "the same write is outlined once");
});

test("an undo shows with a way back, and the change put back gets its card again", () => {
  const X = live(), { L } = X;
  L.load({ now: at(0), writing: [], changes: [change("c1", 0)] });
  L.event({ state: "undone", by: { name: "Me", kind: "person" }, change: change("c1", 0, { undone: { by: { name: "Me" }, at: at(1), change: "c2" } }) }, { mine: true });
  assert.equal(L.view().card, null);
  assert.deepEqual([L.view().undone.mine, L.view().undone.change.undone.change], [true, "c2"]);
  L.event({ state: "again", agent: { name: "Claude" }, change: change("c3", 10, { again: "c2" }) });
  assert.equal(L.view().undone, null);
  assert.equal(L.view().card.id, "c3");
});

// ---------- small parts

test("the difference between two texts, and the block a place names once others moved it", () => {
  assert.deepEqual(middle("The cat sat down", "The dog sat down"), ["The ", "cat", "dog", " sat down"]);
  assert.deepEqual(middle("same", "same"), ["same", "", "", ""]);
  assert.deepEqual(middle("a a", "a a a"), ["a a", "", " a", ""]);
  const p = { block: 1, words: "The supplier" };
  assert.equal(blockAt(["Intro", "The supplier may be late"], p), 1);
  assert.equal(blockAt(["New", "Intro", "The supplier may be late"], p), 2);
  assert.equal(blockAt(["Intro", "Gone"], p), -1);
  assert.equal(whereOf([{ label: "B2:D4" }]), "B2:D4");
  assert.equal(whereOf([]), "");
});

test("the parts of a dashboard that changed: the innermost ones, or the page when none holds it", () => {
  const doc = (html) => { const { document } = makeWindow(); const d = document.createElement("div"); d.innerHTML = html; return d; };
  const page = (n, title = "Sales") => `<h1>${title}</h1><section id="top"><div id="kpi"><b data-source="rev">${n}</b></div><div id="other">1</div></section>`;
  assert.deepEqual(partsChanged(page(1), page(2), doc), { ids: [], sources: ["rev"] });
  assert.deepEqual(partsChanged(page(1), page(1).replace('id="other">1', 'id="other">2'), doc), { ids: ["other"], sources: [] });
  assert.equal(partsChanged(page(1), page(1, "Profit"), doc), null);
  assert.deepEqual(partsChanged(page(1), page(1), doc), { ids: [], sources: [] });
});

// ---------- the page itself

const post = (p, body, method = "POST") => realFetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then(async (r) => { const j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; });
const until = async (ok, what = "it", ms = 4000) => { const end = Date.now() + ms; for (;;) { const v = ok(); if (v) return v; if (Date.now() > end) throw new Error(`waited too long for ${what}`); await tick(20); } };

async function page({ readOnly = false } = {}) {
  const a = await post("/api/artifacts", { type: "doc", title: "Plan" });
  const base = `/api/artifacts/${a.id}`;
  const text = async () => (await (await realFetch(`${S.url}${base}/doc/tabs/t1`)).json()).markdown;
  await post(`${base}/doc/tabs/t1`, { markdown: "# Plan\n\nIntro.\n\nRisks to come.\n" }, "PUT");
  clock += 10 * 60000;
  const d = openDoc(await text());
  const bar = document.createElement("header"); bar.className = "topbar"; bar.innerHTML = '<div class="spacer"></div>';
  document.body.append(bar);
  let flushed = 0, unsaved = false;
  const design = { E: d.E, currentTab: () => "t1", flush: async () => { flushed++; }, unsaved: () => unsaved };
  const L = initAgentLive({ id: a.id, type: "doc", readOnly }, { design });
  let from = ev.events.length;
  const pump = () => { for (; from < ev.events.length; from++) { const e = ev.events[from]; if (e.id === a.id && e.type === "agent") L.onEvent(e); } };
  const agent = async (find, replace, name = "Claude") => { await post(`${base}/doc/tabs/t1/edits`, { edits: [{ find, replace }], as: "agent", name }); };
  const card = () => document.querySelector(".al-card");
  const press = (act, root = document) => { const b = root.querySelectorAll(`[data-al="${act}"], [data-do="${act}"]`)[0]; assert.ok(b, `a ${act} button in ${card()?.outerHTML}`); fire(b, "click"); };
  return { a, base, text, d, L, pump, agent, card, press, sign: () => document.querySelector(".al-sign"), get flushed() { return flushed; }, set unsaved(v) { unsaved = v; } };
}
const cardShows = async (P) => { P.L._live.load({ now: new Date().toISOString(), writing: [], changes: P.L._live.changes }); P.L.onEvent({ state: "noop", change: null }); await tick(); };

test("on a doc: the sign while the agent writes, the line it changed outlined, the card, and Undo of just that", async () => {
  const P = await page();
  await until(() => P.L._live, "the page");
  await P.agent("Risks to come.", "The supplier may be late.");
  await until(() => ev.events.some((e) => e.type === "agent" && e.id === P.a.id), "the event");
  P.pump();
  assert.equal(P.sign().hidden, false);
  assert.match(P.sign().textContent, /Claude.*is writing in/);
  assert.equal(P.card().hidden, true, "no card while it writes");
  // the doc page takes the text in a moment later: the outline waits for it
  P.d.E.setBlocks((await import("../viewer/doc-md.js")).parseDoc(await P.text()));
  await until(() => document.querySelectorAll(".al-mark").length, "the outline");
  assert.equal(document.querySelector(".al-mark").textContent.includes("supplier"), true);
  assert.equal(document.querySelectorAll(".al-mark").length, 1);
  await cardShows(P);
  assert.equal(P.card().hidden, false);
  assert.match(P.card().textContent, /Claude changed this/);
  assert.match(P.card().textContent, /1 paragraph changed/);
  // the person writes elsewhere; Undo keeps it
  await post(`${P.base}/doc/tabs/t1`, { markdown: (await P.text()).replace("Intro.", "Intro by me.") }, "PUT");
  P.press("undo");
  await until(() => /You undid Claude/.test((P.pump(), P.card().textContent)), "the undo");
  assert.equal(P.flushed, 1, "what the person typed was saved first");
  assert.equal(await P.text(), "# Plan\n\nIntro by me.\n\nRisks to come.\n");
  P.press("back");
  await until(() => /change is back/.test((P.pump(), P.card().textContent)), "put back");
  assert.equal(await P.text(), "# Plan\n\nIntro by me.\n\nThe supplier may be late.\n");
});

test("Undo where the person edited the same line asks first; Cancel changes nothing, each answer does what it says", async () => {
  const P = await page();
  await P.agent("Intro.", "An intro by the agent.");
  await P.agent("Risks to come.", "Two risks.");
  const mine = (await P.text()).replace("An intro by the agent.", "A fine intro by the agent.");
  await post(`${P.base}/doc/tabs/t1`, { markdown: mine }, "PUT");
  await P.L.load(); await cardShows(P);
  P.press("undo");
  const ask = await until(() => document.querySelector("dialog.al-dialog"), "the question");
  assert.match(ask.textContent, /Some of this was edited after Claude/);
  assert.match(ask.textContent, /A fine intro by the agent\./);
  fire(ask.querySelector("[data-no]"), "click");
  await until(() => !document.querySelector("dialog.al-dialog"));
  await tick(30);
  assert.equal(await P.text(), mine, "cancelled: nothing is written");
  await cardShows(P);
  P.press("undo");
  const d2 = await until(() => document.querySelector("dialog.al-dialog"), "the question again");
  const pick = d2.querySelector('input[value="keep"]'); pick.checked = true; d2.querySelector('input[value="undo"]').checked = false;
  fire(d2.querySelector("form"), "submit");
  await until(() => (P.pump(), /You undid/.test(P.card().textContent)), "the undo");
  assert.equal(await P.text(), "# Plan\n\nA fine intro by the agent.\n\nRisks to come.\n");
});

test("with edits of this page not saved yet nothing is undone, and it says so", async () => {
  const P = await page();
  await P.agent("Intro.", "Theirs.");
  await P.L.load(); await cardShows(P);
  P.unsaved = true;
  P.press("undo");
  await until(() => /aren't saved yet/.test(document.querySelector(".toasts")?.textContent || ""), "the message");
  assert.match(await P.text(), /Theirs/);
});

test("See what changed: each part with what was there before and after; a read-only page has no Undo; names are text", async () => {
  const P = await page({ readOnly: true });
  await P.agent("Intro.", "Intro <b>longer</b>.", '<img src=x onerror="1">');
  await P.L.load(); await cardShows(P);
  assert.equal(P.card().querySelectorAll('[data-al="undo"]').length, 0);
  assert.equal(P.card().querySelectorAll("img").length, 0);
  P.press("look");
  const d = await until(() => { const x = document.querySelector("dialog.al-look"); return x?.querySelector(".al-text") && x; }, "the list");
  assert.match(d.querySelector(".al-text").textContent, /Intro/);
  assert.ok(d.querySelector("ins"), "what was added is marked");
  assert.equal(d.querySelectorAll("img").length, 0);
  assert.equal(d.querySelectorAll('[data-do="undo"]').length, 0);
  fire(d.querySelector('[data-do="close"]'), "click");
  await until(() => !document.querySelector("dialog.al-look"));
});

test("See what changed in a doc shows the words as they read, not their Markdown; a change of look only says so", async () => {
  const P = await page();
  await P.agent("Intro.", "Intro with **bold** words.");
  await P.L.load(); await cardShows(P);
  P.press("look");
  let d = await until(() => { const x = document.querySelector("dialog.al-look"); return x?.querySelector(".al-text") && x; }, "the list");
  assert.doesNotMatch(d.textContent, /\*\*/, d.querySelector(".al-text").textContent);
  assert.match(d.querySelector(".al-text").textContent, /Intro with bold words\./);
  fire(d.querySelector('[data-do="close"]'), "click");
  await until(() => !document.querySelector("dialog.al-look"));
  // Two writes of one agent are one change: what was there before the first.
  await P.agent("Intro with **bold** words.", "Intro with **bold** words, two.");
  await P.L.load(); await cardShows(P);
  P.press("look");
  d = await until(() => { const x = document.querySelector("dialog.al-look"); return x?.querySelector(".al-text") && x; }, "the list");
  assert.equal(d.querySelector(".al-text").textContent, "Intro with bold words, two.");
  assert.equal(d.querySelector(".al-text ins")?.textContent, " with bold words, two", "against the words before the first write");
  fire(d.querySelector('[data-do="close"]'), "click");
  await until(() => !document.querySelector("dialog.al-look"));
  await P.agent("Intro with **bold** words, two.", "Intro with *bold* words, two.", "Another agent");
  await P.L.load(); await cardShows(P);
  P.press("look");
  d = await until(() => { const x = document.querySelector("dialog.al-look"); return x?.querySelector(".al-text") && x; }, "the list");
  assert.match(d.textContent, /Only how it looks changed/);
  fire(d.querySelector('[data-do="close"]'), "click");
  await until(() => !document.querySelector("dialog.al-look"));
});

// ---------- the other kinds: where the outlines go

test("a design or a whiteboard: a box over each thing on this page, moved along with the view", () => {
  document.body.textContent = "";
  const ov = document.createElement("div"); ov.id = "overlay"; document.body.append(ov);
  const fns = []; let z = 1, pageId = "p1";
  const host = { onView: (f) => fns.push(f), onRender: (f) => fns.push(f), toScreen: (x, y) => ({ x: x * z, y: y * z }), z: () => z, pageId: () => pageId, focusOpen: () => false, item: (i) => (i === "a" ? { box: { x: 10, y: 20, w: 100, h: 50 }, page: "p1" } : null) };
  const O = outliner("whiteboard", { commentHost: () => host, saving: () => false });
  assert.equal(O.mark([{ item: "zz", what: "changed" }]), false, "not on the board yet: asked again");
  assert.equal(O.mark([{ item: "a", what: "added" }]), true);
  const b = ov.querySelector(".al-box");
  assert.deepEqual([b.style.left, b.style.width, b.hidden], ["7px", "106px", false]);
  z = 2; fns.forEach((f) => f());
  assert.deepEqual([b.style.left, b.style.width], ["17px", "206px"]);
  pageId = "p2"; fns.forEach((f) => f());
  assert.equal(b.hidden, true);
  assert.equal(O.can({ item: "a", what: "removed" }), false);
});

test("a sheet: the cells on this tab get boxes, another tab is marked in the bar", () => {
  document.body.textContent = "";
  const over = document.createElement("div"), tab = document.createElement("button"); document.body.append(over, tab);
  const V = { over, onDraw: () => {}, sid: () => "s1", has: () => true, range: (t) => (t === "B2:C3" ? { r1: 1, c1: 1, r2: 2, c2: 2 } : null), box: () => ({ x: 50, y: 60, w: 200, h: 44 }), tab: (s) => (s === "s2" ? tab : null), settled: async () => true };
  const O = outliner("sheet", { agentView: V });
  O.mark([{ sheet: "s1", ranges: ["B2:C3"] }, { sheet: "s2", ranges: ["A1"] }]);
  assert.equal(over.querySelectorAll(".al-box").length, 1);
  assert.equal(tab.classList.contains("al-mark"), true);
});

test("a dashboard: the frame is told which figures and parts changed, once the new page is in", () => {
  const sent = [], S2 = { docs: { files: { "index.html": "a" } }, next: null, frame: { ready: true, el: { contentWindow: { postMessage: (m) => sent.push(m) } } } };
  const O = outliner("data", { _state: S2 });
  const was = O.ready(), pg = [{ path: "project/files/index.html" }];
  assert.equal(O.mark(pg, was), false, "still the page from before");
  S2.docs = { files: { "index.html": "b" } }; S2.next = {};
  assert.equal(O.mark(pg, was), false, "the new frame still loads");
  S2.next = null;
  assert.equal(O.mark(pg, was), true);
  assert.equal(sent[0].t, "agent");
  O.mark([{ path: "project/datasets/rev.json", source: "rev" }], O.ready());
  assert.deepEqual(sent[1].sources, ["rev"]);
});

test("in the dashboard's own page the changed figure is outlined, and the outline goes", async () => {
  const w = makeWindow({ init: { datasets: {}, params: {} }, html: '<div id="kpi"><b data-source="rev">1</b></div>' });
  try { w.load(new URL("../viewer/dash-runtime.js", import.meta.url).pathname); } catch (e) { assert.fail(e); }
  w.win.send({ t: "agent", sources: ["rev"], ms: 60 });
  assert.equal(w.document.querySelector("[data-source]").classList.contains("oa-agent"), true);
  for (let i = 0; i < 100 && w.document.querySelector("[data-source]").classList.contains("oa-agent"); i++) await tick(30);
  assert.equal(w.document.querySelector("[data-source]").classList.contains("oa-agent"), false);
});

test("See what changed on a deck: each slide of a change has its own Undo, which takes back that slide alone", async () => {
  const a = await post("/api/artifacts", { type: "slides", title: "Talk" });
  const base = `/api/artifacts/${a.id}`;
  const r = await post(`${base}/deck/ops`, { ops: [{ op: "slide.add", html: "<h1>One</h1>" }, { op: "slide.add", html: "<h1>Two</h1>" }] });
  const [s1, s2] = r.deck.slides.slice(-2);
  clock += 10 * 60000;
  await post(`${base}/deck/ops`, { ops: [{ op: "slide.html", slide: s1.id, html: "<h1>One by the agent</h1>" }, { op: "slide.html", slide: s2.id, html: "<h1>Two by the agent</h1>" }], as: "agent", name: "Claude" });
  const words = async (s) => (await (await realFetch(`${S.url}${base}/files/project/${s.file}`)).text()).match(/<h1>([^<]*)<\/h1>/)[1];
  for (const x of document.querySelectorAll(".al-card, dialog")) x.remove();
  const L = initAgentLive({ id: a.id, type: "slides" });
  await until(() => L._live, "the page");
  await L.load();
  L._live.load({ now: new Date().toISOString(), writing: [], changes: L._live.changes }); L.onEvent({ state: "noop", change: null }); await tick();
  fire(await until(() => document.querySelector('.al-card [data-al="look"]'), "the card"), "click");
  const d = await until(() => { const x = document.querySelector("dialog.al-look"); return x?.querySelector("[data-part]") && x; }, "the list");
  const parts = [...d.querySelectorAll("[data-part]")];
  assert.equal(parts.length, 2, d.innerHTML);
  assert.ok(parts.every((b) => / only$/.test(b.getAttribute("aria-label"))));
  fire(parts[1], "click");
  for (let i = 0; i < 100 && (await words(s2)) !== "Two"; i++) await tick(30);
  assert.deepEqual([await words(s1), await words(s2)], ["One by the agent", "Two"]);
});

test("asked and stopped by hand (no done comes): its card comes once it has been quiet two minutes; another agent's card isn't held for it", () => {
  const X = live(), { L } = X, claude = { name: "Claude", kind: "agent" }, codex = { name: "Codex", kind: "agent" };
  L.load({ now: at(0), writing: [], changes: [] });
  L.event({ state: "asked", agent: claude });
  X.go(5000);
  L.event({ state: "wrote", agent: claude, change: change("c1", 5000), places: [{ label: "Title" }] });
  X.go(WRITING_MS);
  assert.equal(L.view().card, null, "at work: its card waits");
  // meanwhile another agent finishes: its card comes as usual
  L.event({ state: "wrote", agent: codex, change: { ...change("c2", X.t), agent: codex }, places: [{ label: "Body" }] });
  X.go(WRITING_MS);
  assert.equal(L.view().card?.id, "c2", "another agent's card isn't held");
  // nothing more from Claude: by two minutes after it was last heard its card comes too, not ten minutes later
  X.go(120000 - 2 * WRITING_MS - 2000);
  assert.equal(L.view().more, 0, "a little under two minutes: Claude's still waits");
  X.go(3000);
  assert.equal(L.view().more, 1, "two minutes quiet: Claude's card is there too");
  assert.equal(L.view().reading, null, "and it isn't said to be working any more");
});
