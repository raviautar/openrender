// Agents' changes: caught as they are written, grouped into one, shown, and taken back without touching what anyone
// else did since.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, collectEvents } from "./helpers.mjs";
import { zip } from "../lib/zip.mjs";
import { createApp } from "../lib/http.mjs";
import { ROOT } from "./helpers.mjs";

let S, clock = Date.now();
before(async () => { S = await startServer({ watch: false, browser: null, versionClock: () => clock }); });
after(async () => { await S.app.close(); await S.stop().catch(() => {}); });

async function j(method, p, body, headers = {}) {
  const r = await fetch(S.url + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  const t = await r.text();
  let v; try { v = JSON.parse(t); } catch { v = t; }
  return { status: r.status, v };
}
async function ok(method, p, body, headers) { const r = await j(method, p, body, headers); assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(r.v).slice(0, 400)}`); return r.v; }
const AG = { as: "agent", name: "Claude" };
const make = async (type) => { const a = await ok("POST", "/api/artifacts", { type, title: `T ${type}` }); clock += 10 * 60000; return { id: a.id, at: `/api/artifacts/${a.id}` }; };
const changes = async (A) => (await ok("GET", `${A.at}/agent`)).changes;
const undo = (A, c = "latest", body = {}) => j("POST", `${A.at}/agent/changes/${c}/undo`, body);

// ---------- docs

const tab = async (A, t = "t1") => (await ok("GET", `${A.at}/doc/tabs/${t}`)).markdown;
const put = async (A, markdown, who = {}, t = "t1") => ok("PUT", `${A.at}/doc/tabs/${t}`, { markdown, ...who });
const edit = (A, edits, who = AG, headers) => ok("POST", `${A.at}/doc/tabs/t1/edits`, { edits, ...who }, headers);

test("a doc: the agent's burst is one change; undo takes it back and keeps what the person wrote in between and after", async () => {
  const A = await make("doc");
  await put(A, "# Plan\n\nIntro by me.\n\n## Risks\n\nNone yet.\n");
  await edit(A, [{ after_heading: "Risks", insert: "The supplier may be late." }]);
  await put(A, (await tab(A)).replace("Intro by me.", "Intro by me, longer now."));
  clock += 20000;
  await edit(A, [{ find: "None yet.", replace: "Two of them." }]);
  await put(A, (await tab(A)) + "\nMy closing words.\n");
  const list = await changes(A);
  assert.equal(list.length, 1);
  assert.equal(list[0].agent.name, "Claude");
  assert.equal(list[0].writes, 2);
  const full = await ok("GET", `${A.at}/agent/changes/${list[0].id}`);
  assert.deepEqual(full.overlaps, []);
  assert.ok(full.parts.some((p) => p.after === "Two of them." && p.before === "None yet."), JSON.stringify(full.parts));
  const before = (await ok("GET", `${A.at}/versions`)).length;
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.equal(await tab(A), "# Plan\n\nIntro by me, longer now.\n\n## Risks\n\nNone yet.\n\nMy closing words.\n");
  const vs = await ok("GET", `${A.at}/versions`);
  assert.equal(vs.length, before + 1);
  assert.equal(vs[0].undoOf, list[0].id);
  assert.equal(vs[0].undid, "Claude");
  assert.equal((await undo(A, list[0].id)).status, 409);
});

test("a doc: an edit on the agent's own words is asked about, nothing written; keep and undo both do what they say", async () => {
  for (const choice of ["keep", "undo"]) {
    const A = await make("doc");
    await put(A, "First.\n\nLast.\n");
    await edit(A, [{ find: "First.", replace: "First.\n\nThe agent wrote this line here." }, { find: "Last.", replace: "Last one." }]);
    const mine = (await tab(A)).replace("wrote this line here", "wrote this fine line here");
    await put(A, mine);
    const r = await undo(A);
    assert.equal(r.status, 409);
    assert.equal(r.v.overlaps.length, 1);
    assert.match(r.v.overlaps[0].now, /fine line/);
    assert.equal(await tab(A), mine);
    const d = await undo(A, "latest", { overlaps: { [r.v.overlaps[0].key]: choice } });
    assert.equal(d.status, 200, JSON.stringify(d.v));
    assert.equal(await tab(A), choice === "keep" ? "First.\n\nThe agent wrote this fine line here.\n\nLast.\n" : "First.\n\nLast.\n");
  }
});

test("an answer given to words that changed after it is not used: it is asked again", async () => {
  const A = await make("doc");
  await put(A, "First.\n");
  await edit(A, [{ append: "The agent wrote this line here." }]);
  await put(A, (await tab(A)).replace("this line", "this one line"));
  const a = await undo(A);
  await put(A, (await tab(A)).replace("this one line", "this very precious line"));
  const b = await undo(A, "latest", { overlaps: { [a.v.overlaps[0].key]: "undo" } });
  assert.equal(b.status, 409);
  assert.match(await tab(A), /very precious/);
});

test("an undo can be taken back too, and then the change undone again", async () => {
  const A = await make("doc");
  await put(A, "One.\n");
  await edit(A, [{ append: "Two, by the agent." }]);
  const u = await undo(A);
  assert.equal(await tab(A), "One.\n");
  const back = await undo(A, u.v.change);
  assert.equal(back.status, 200, JSON.stringify(back.v));
  assert.equal(await tab(A), "One.\n\nTwo, by the agent.\n");
  const c = (await changes(A))[0];
  assert.equal(c.agent.name, "Claude");
  assert.equal(c.id, back.v.change);
  assert.equal((await ok("GET", `${A.at}/versions`))[0].putBack, "Claude");
  const again = await undo(A);
  assert.equal(again.status, 200, JSON.stringify(again.v));
  assert.equal(await tab(A), "One.\n");
});

test("two agents, and two of one name in different sessions, are changes of their own", async () => {
  const A = await make("doc");
  await put(A, "Start.\n");
  await edit(A, [{ append: "From Claude." }]);
  await edit(A, [{ append: "From Codex." }], { as: "agent", name: "Codex" });
  await edit(A, [{ append: "More from Claude." }]);
  await edit(A, [{ append: "From the other Claude." }], AG, { "x-openrender-session": "other-1" });
  const list = await changes(A);
  assert.equal(list.length, 3);
  const first = list.find((c) => c.agent.name === "Claude" && c.writes === 2);
  assert.equal((await undo(A, first.id)).status, 200);
  assert.equal(await tab(A), "Start.\n\nFrom Codex.\n\nFrom the other Claude.\n");
  // latest, asked by an agent, is its own.
  const mine = await undo(A, "latest", { as: "agent", name: "Codex" });
  assert.equal(mine.status, 200);
  assert.equal(await tab(A), "Start.\n\nFrom the other Claude.\n");
});

test("a write a minute later is another change", async () => {
  const A = await make("doc");
  await edit(A, [{ append: "One." }]);
  clock += 61000;
  await edit(A, [{ append: "Two." }]);
  assert.equal((await changes(A)).length, 2);
});

test("tabs: one the agent added goes with the undo, unless someone wrote in it", async () => {
  const A = await make("doc");
  await put(A, "Home.\n");
  const n = await ok("POST", `${A.at}/doc/tabs`, { title: "Extra", ...AG });
  await put(A, "By the agent.\n", AG, n.tab);
  assert.equal((await undo(A)).status, 200);
  assert.deepEqual((await ok("GET", `${A.at}/doc`)).tabs.map((t) => t.id), ["t1"]);
  const m = await ok("POST", `${A.at}/doc/tabs`, { title: "Extra", ...AG });
  await put(A, "By the agent.\n", AG, m.tab);
  await put(A, "By the agent.\n\nAnd by me.\n", {}, m.tab);
  const r = await undo(A);
  assert.equal(r.status, 409);
  assert.equal((await undo(A, "latest", { overlaps: "keep" })).status, 200);
  assert.equal(await tab(A, m.tab), "By the agent.\n\nAnd by me.\n");
});

test("the person's own writes are never a change, and an event tells the open pages who wrote and where", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  assert.deepEqual(await changes(A), []);
  const { events } = await collectEvents(S.url, (es) => es.some((e) => e.type === "agent"));
  await edit(A, [{ append: "Theirs." }]);
  const es = await events, i = es.findIndex((e) => e.type === "agent");
  assert.ok(es.findIndex((e) => e.type === "changed") < i, "the change itself comes first");
  assert.equal(es[i].agent.name, "Claude");
  assert.equal(es[i].places[0].words, "Theirs.");
  assert.equal(es[i].places[0].tab, "t1");
  const now = await ok("GET", `${A.at}/agent`);
  assert.equal(now.writing.length, 1);
  clock += 7000;
  assert.equal((await ok("GET", `${A.at}/agent`)).writing.length, 0);
});

// ---------- designs

const canvas = async (A) => (await ok("GET", `${A.at}/canvas`)).canvas;
const cops = (A, ops, who = {}) => ok("POST", `${A.at}/canvas/ops`, { ops, ...who });
const file = async (A, f) => { const r = await fetch(`${S.url}${A.at}/files/project/${f}`); return r.status === 200 ? r.text() : null; };
const H = (inner) => `<!doctype html>\n<html><body><x-dc>\n${inner}\n</x-dc></body></html>\n`;

test("a design: artboards, notes and markup go back; the person's note, move and words stay", async () => {
  const A = await make("design");
  const page = (await canvas(A)).pages[0].id;
  await cops(A, [{ op: "board.add", file: "home.dc.html", entry: { page, x: 0, y: 0, w: 400, h: 800, title: "Home" }, html: H('<h1 style="color: #111111; left: 10px">Hello there</h1>\n<p>Second line of text</p>') }]);
  clock += 2000;
  await cops(A, [
    { op: "board.html", file: "home.dc.html", html: H('<h1 style="color: #ff0000; left: 10px">Hello there</h1>\n<p>Second line of text</p>\n<p>Added by the agent</p>') },
    { op: "board.add", file: "about.dc.html", entry: { page, x: 500, y: 0, w: 400, h: 800, title: "About" }, html: H("<p>About</p>") },
    { op: "note.add", id: "ag", note: { page, x: 0, y: 900, w: 200, text: "Agent says" } },
  ], AG);
  await cops(A, [
    { op: "board.update", file: "home.dc.html", set: { x: 40 } },
    { op: "note.add", id: "me", note: { page, x: 300, y: 900, w: 200, text: "I say" } },
    { op: "board.html", file: "home.dc.html", html: H('<h1 style="color: #ff0000; left: 24px">Hello there</h1>\n<p>Second line of my text</p>\n<p>Added by the agent</p>') },
  ]);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const c = await canvas(A);
  assert.deepEqual(Object.keys(c.boards), ["home.dc.html"]);
  assert.equal(c.boards["home.dc.html"].x, 40);
  assert.deepEqual(Object.keys(c.notes), ["me"]);
  assert.equal(await file(A, "about.dc.html"), null);
  assert.equal(await file(A, "home.dc.html"), H('<h1 style="color: #111111; left: 24px">Hello there</h1>\n<p>Second line of my text</p>'));
});

test("a design: an artboard the agent took out comes back; one the person worked in is asked about", async () => {
  const A = await make("design");
  const page = (await canvas(A)).pages[0].id;
  await cops(A, [{ op: "board.add", file: "a.dc.html", entry: { page, x: 0, y: 0, w: 400, h: 800, title: "A" }, html: H("<p>Mine</p>") }]);
  await cops(A, [{ op: "board.remove", file: "a.dc.html" }, { op: "board.add", file: "b.dc.html", entry: { page, x: 0, y: 0, w: 400, h: 800, title: "B" }, html: H("<p>Theirs</p>") }], AG);
  await cops(A, [{ op: "board.html", file: "b.dc.html", html: H("<p>Theirs and mine</p>") }]);
  const r = await undo(A);
  assert.equal(r.status, 409);
  assert.equal(r.v.overlaps.length, 1);
  assert.equal(r.v.overlaps[0].label, "“B”");
  assert.equal((await undo(A, "latest", { overlaps: "keep" })).status, 200);
  assert.deepEqual(Object.keys((await canvas(A)).boards).sort(), ["a.dc.html", "b.dc.html"]);
  assert.equal(await file(A, "a.dc.html"), H("<p>Mine</p>"));
  assert.equal(await file(A, "b.dc.html"), H("<p>Theirs and mine</p>"));
});

test("a design: a page the agent made stays while something of the person's is on it", async () => {
  const A = await make("design");
  await cops(A, [{ op: "page.add", page: { id: "p9", name: "New" } }, { op: "note.add", id: "ag", note: { page: "p9", x: 0, y: 0, text: "Agent" } }], AG);
  await cops(A, [{ op: "note.add", id: "me", note: { page: "p9", x: 0, y: 200, text: "Me" } }]);
  const r = await undo(A);
  assert.equal(r.status, 200);
  assert.match(r.v.notes[0], /stays/);
  const c = await canvas(A);
  assert.deepEqual(Object.keys(c.notes), ["me"]);
  assert.ok(c.pages.some((p) => p.id === "p9"));
});

// ---------- whiteboards

test("a whiteboard: the agent's items go, the person's arrow to one keeps its place", async () => {
  const A = await make("whiteboard");
  const bops = (ops, who = {}) => ok("POST", `${A.at}/board/ops`, { ops, ...who });
  await bops([{ op: "item.add", id: "mine", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Mine" } }]);
  await bops([{ op: "item.add", id: "theirs", item: { kind: "sticky", x: 400, y: 0, w: 180, h: 180, text: "Theirs" } }, { op: "item.update", id: "mine", set: { fill: "blue" } }], AG);
  await bops([{ op: "item.add", id: "arrow", item: { kind: "connector", from: { item: "mine", side: "right" }, to: { item: "theirs", side: "left" } } }, { op: "item.update", id: "mine", set: { text: "Mine, longer" } }]);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const b = (await ok("GET", `${A.at}/board`)).board;
  assert.deepEqual(Object.keys(b.items).sort(), ["arrow", "mine"]);
  assert.equal(b.items.mine.fill, undefined);
  assert.equal(b.items.mine.text, "Mine, longer");
  assert.deepEqual(b.items.arrow.to, { x: 400, y: 90 });
  await bops([{ op: "item.update", id: "arrow", set: { dash: true } }]);
});

// ---------- slides

test("slides: an added slide goes, a removed one comes back in its place, notes the person wrote stay", async () => {
  const A = await make("slides");
  const dops = (ops, who = {}) => ok("POST", `${A.at}/deck/ops`, { ops, ...who });
  const deck = async () => (await ok("GET", `${A.at}/deck`)).deck;
  await dops([{ op: "slide.add", id: "a", layout: "title" }, { op: "slide.add", id: "b", layout: "title" }, { op: "slide.add", id: "c", layout: "title" }]);
  const start = (await deck()).slides.map((s) => s.id);
  await dops([{ op: "slide.remove", slide: "b" }, { op: "slide.add", id: "x", html: "<h1>By the agent</h1>", after: "a" }, { op: "slide.update", slide: "c", notes: "Agent notes" }, { op: "slide.move", slide: "c", index: 0 }], AG);
  await dops([{ op: "slide.update", slide: "a", notes: "My notes" }, { op: "slide.add", id: "y", html: "<h1>Mine</h1>" }]);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const d = await deck();
  assert.deepEqual(d.slides.map((s) => s.id).filter((s) => s !== "y"), start);
  assert.ok(d.slides.some((s) => s.id === "y"));
  assert.equal(d.slides.find((s) => s.id === "a").notes, "My notes");
  assert.equal(d.slides.find((s) => s.id === "c").notes, "");
  for (const s of d.slides) assert.ok(await file(A, s.file), s.file);
});

// ---------- sheets

const sops = (A, ops, who = {}) => ok("POST", `${A.at}/sheet/ops`, { ops, ...who });
const rows = async (A, range = "A1:F12") => (await ok("GET", `${A.at}/sheet/values?range=${range}`)).rows;
const trim = (rs) => { const out = rs.map((r) => { r = r.slice(); while (r.length && r.at(-1) === "") r.pop(); return r; }); while (out.length && !out.at(-1).length) out.pop(); return out; };

test("a sheet: cells go back where they are now, after rows put in above them; the person's cells stay", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Rent", 100], ["Food", 50], ["Sum", "=SUM(B2:B3)"]] }]);
  await sops(A, [{ op: "cells.set", at: "B3", values: [[75]] }, { op: "cells.format", range: "A1:B1", style: { b: true } }], AG);
  await sops(A, [{ op: "rows.insert", at: 2, count: 2 }, { op: "cells.set", at: "A2", values: [["Mine", 1]] }, { op: "cells.set", at: "C5", values: [["note"]] }]);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  assert.deepEqual(trim(await rows(A)), [["Item", "Cost"], ["Mine", "1"], [], ["Rent", "100"], ["Food", "50", "note"], ["Sum", "150"]]);
  assert.equal((await ok("GET", `${A.at}/versions`))[0].undid, "Claude");
});

test("a sheet: rows the agent put in stay when the person typed in them and says so", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [["a"], ["b"], ["c"]] }]);
  await sops(A, [{ op: "cells.set", at: "A3", values: [["C"]] }, { op: "rows.insert", at: 2, count: 2 }, { op: "cells.set", at: "A2", values: [["agent 1"], ["agent 2"]] }], AG);
  await sops(A, [{ op: "cells.set", at: "B3", values: [["mine"]] }, { op: "rows.insert", at: 1 }]);
  const r = await undo(A);
  assert.equal(r.status, 409, JSON.stringify(r.v));
  assert.match(r.v.overlaps[0].now, /mine/);
  assert.equal((await undo(A, "latest", { overlaps: "keep" })).status, 200);
  assert.deepEqual(trim(await rows(A)), [[], ["a"], [], ["", "mine"], ["b"], ["c"]]);
});

test("a sheet: the same cell changed since is asked about; undoing it anyway puts the first value back", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [[1], [2]] }]);
  await sops(A, [{ op: "cells.set", at: "A1", values: [[10], [20]] }], AG);
  await sops(A, [{ op: "cells.set", at: "A2", values: [[22]] }]);
  const r = await undo(A);
  assert.equal(r.status, 409);
  assert.deepEqual(r.v.overlaps[0].ranges, ["A2"]);
  assert.equal((await undo(A, "latest", { overlaps: "undo" })).status, 200);
  assert.deepEqual(trim(await rows(A)), [["1"], ["2"]]);
});

test("a sheet put back to an earlier version, or written past the server, can't have one change taken back blindly", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [[1]] }]);
  await sops(A, [{ op: "cells.set", at: "A1", values: [[2]] }], AG);
  const f = path.join(S.dataDir, "artifacts", A.id, "project/sheets/s1.json");
  const s = JSON.parse(fs.readFileSync(f, "utf8"));
  s.cells = { A2: s.cells.A1 };
  fs.writeFileSync(f, JSON.stringify(s));
  const r = await undo(A);
  assert.equal(r.status, 409);
  assert.match(r.v.error, /outside OpenRender/);
});

// ---------- dashboards, design systems

test("a dashboard: datasets and the page go back, the person's title stays", async () => {
  const A = await make("data");
  const w = (writes, who = {}) => ok("POST", `${A.at}/dash/write`, { writes, ...who });
  await w([{ op: "set", path: "files/index.html", data: { text: "<h1>One</h1>\n<p>Two</p>\n<p>Three</p>\n<p>Four</p>\n" } }]);
  await w([{ op: "set", path: "files/index.html", data: { text: "<h1>One</h1>\n<p>Agent two</p>\n<p>Three</p>\n<p>Four</p>\n" } }, { op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "store", path: "data/sales" } } }], AG);
  await w([{ op: "set", path: "files/index.html", data: { text: "<h1>One</h1>\n<p>Agent two</p>\n<p>Three</p>\n<p>My four</p>\n" } }, { op: "update", path: "dash/meta", data: { title: "My title" } }]);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const d = await ok("GET", `${A.at}/dash`);
  assert.equal(d.files["index.html"], "<h1>One</h1>\n<p>Two</p>\n<p>Three</p>\n<p>My four</p>\n");
  assert.deepEqual(Object.keys(d.datasets), []);
  assert.equal(d.meta.title, "My title");
});

test("a design system: a token goes back, another the person changed stays", async () => {
  const A = await make("design-system");
  const t = (c) => JSON.stringify({ color: { themes: ["light"], tokens: c } }, null, 2) + "\n";
  const w = (files, who = {}) => ok("POST", `${A.at}/ds/files`, { files, ...who });
  await w({ "tokens.json": t([{ name: "ink", value: "#111111" }, { name: "paper", value: "#ffffff" }]), "README.md": "# Brand\n\nWarm and plain.\n" });
  await w({ "tokens.json": t([{ name: "ink", value: "#222222" }, { name: "paper", value: "#ffffff" }]), "README.md": "# Brand\n\nCold and plain.\n" }, AG);
  await w({ "tokens.json": t([{ name: "ink", value: "#222222" }, { name: "paper", value: "#fafafa" }]) });
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const read = async (p) => (await fetch(`${S.url}${A.at}/ds/file?path=${p}`)).text();
  assert.equal(await read("tokens.json"), t([{ name: "ink", value: "#111111" }, { name: "paper", value: "#fafafa" }]));
  assert.match(await read("README.md"), /^# Brand\n\nWarm and plain\.\n\n---\n/);
});

// ---------- the server stops

test("after a restart the change is still there, goes on in the same minute, and can be undone", async () => {
  const A = await make("doc");
  await put(A, "Mine.\n");
  await edit(A, [{ append: "Agent one." }]);
  await S.app.close();
  const app = createApp({ root: ROOT, dataDir: S.dataDir, canvasesDir: S.canvasesDir, watch: false, browser: null, versionClock: () => clock });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  S.app = app; S.url = `http://127.0.0.1:${app.server.address().port}`;
  await put(A, "Mine, more.\n\nAgent one.\n");
  await edit(A, [{ append: "Agent two." }]);
  assert.equal((await changes(A)).length, 1);
  assert.equal((await undo(A)).status, 200);
  assert.equal(await tab(A), "Mine, more.\n");
});

test("a copy carries no changes of the original, and its folder says Versions in Storage", async () => {
  const A = await make("doc");
  await edit(A, [{ append: "Agent." }]);
  const st = await ok("GET", `${A.at}/storage`);
  assert.ok(st.parts.some((p) => p.label === "Versions"));
  const c = await ok("POST", `${A.at}/duplicate`, {});
  assert.deepEqual((await ok("GET", `/api/artifacts/${c.id}/agent`)).changes, []);
});

test("a design an agent brings in from a file is new, not a change: no card, and the agent's first edit of it is", async () => {
  const canvas = { v: 2, pages: [{ id: "p1", name: "Page 1" }], boards: { "A.dc.html": { page: "p1", x: 0, y: 0, w: 400, h: 300 }, "B.dc.html": { page: "p1", x: 500, y: 0, w: 400, h: 300 } }, notes: {} };
  const html = "<!doctype html><html><head></head><body><p>Hello</p></body></html>";
  const body = zip([{ name: "project/canvas.json", data: JSON.stringify(canvas) }, { name: "project/A.dc.html", data: html }, { name: "project/B.dc.html", data: html }]);
  const r = await fetch(`${S.url}/api/artifacts/import?as=agent&name=Claude`, { method: "POST", body }), made = await r.json();
  assert.equal(r.status, 201, JSON.stringify(made));
  const A = { id: made.id, at: `/api/artifacts/${made.id}` };
  assert.deepEqual(await changes(A), []);
  await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "note.add", id: "n1", note: { page: "p1", x: 0, y: 400, w: 200, h: 100, text: "by the agent" } }], ...AG });
  assert.equal((await changes(A)).length, 1);
  assert.equal((await undo(A)).status, 200);
  const c = await ok("GET", `${A.at}/canvas`);
  assert.deepEqual([Object.keys((c.canvas || c).boards).sort(), Object.keys((c.canvas || c).notes)], [["A.dc.html", "B.dc.html"], []]);
});

test("a deck an agent turns into a doc or a design is new too: the copy has no card", async () => {
  const A = await make("slides");
  await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title" }] });
  for (const to of ["doc", "design"]) {
    const made = await ok("POST", `${A.at}/turn-into`, { to, ...AG });
    assert.deepEqual((await ok("GET", `/api/artifacts/${made.id}/agent`)).changes, [], to);
  }
});

test("pictures on a design: the agent's go with its undo, a person's stays, and so does the file when a person's artboard shows it by then", async () => {
  const A = await make("design");
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const src = "assets/0123456789abcdef0123456789abcdef.png", file = `${S.url}${A.at}/files/${src}`;
  const canvas = async () => { const c = await ok("GET", `${A.at}/canvas`); return c.canvas || c; };
  const page = (await canvas()).pages[0].id;
  const pic = (id, x, alt) => ({ op: "note.add", id, note: { kind: "image", src, page, x, y: 0, w: 100, h: 80, ...(alt ? { alt } : {}) } });
  assert.ok((await fetch(`${file}?as=agent&name=Claude`, { method: "PUT", body: png })).ok);
  await ok("POST", `${A.at}/canvas/ops`, { ops: [pic("theirs", 200, "A red dot"), pic("plain", 400)], ...AG });
  await ok("POST", `${A.at}/canvas/ops`, { ops: [pic("mine", 0), { op: "board.add", file: "M.dc.html", html: `<!doctype html><html><head></head><body><img src="${src}"></body></html>`, entry: { page, x: 0, y: 300, w: 200, h: 200 } }] });
  const [c] = await changes(A);
  assert.deepEqual(c.places.filter((p) => p.note).map((p) => p.label).sort(), ["a picture", "the picture “A red dot”"]);
  const r = await undo(A);
  assert.equal(r.status, 200, JSON.stringify(r.v));
  const now = await canvas();
  assert.deepEqual([Object.keys(now.notes), Object.keys(now.boards)], [["mine"], ["M.dc.html"]]);
  assert.ok(png.equals(Buffer.from(await (await fetch(file)).arrayBuffer())), "the file is still there");
});

test("a picture the agent replaced comes back on undo, where the person moved it to since", async () => {
  const A = await make("design");
  const c0 = await ok("GET", `${A.at}/canvas`), page = (c0.canvas || c0).pages[0].id;
  await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "note.add", id: "p", note: { kind: "image", src: "assets/one.png", alt: "One", page, x: 0, y: 0, w: 100, h: 80 } }] });
  await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "note.update", id: "p", set: { src: "assets/two.png", alt: "Two" } }], ...AG });
  await ok("POST", `${A.at}/canvas/ops`, { ops: [{ op: "note.update", id: "p", set: { x: 300 } }] });
  assert.equal((await undo(A)).status, 200);
  const c = await ok("GET", `${A.at}/canvas`), n = (c.canvas || c).notes.p;
  assert.deepEqual([n.src, n.alt, n.x], ["assets/one.png", "One", 300]);
});

// ---------- the list names places where they are now

test("after a sort, an agent's change names its cells where they are now", async () => {
  const A = await make("sheet");
  await sops(A, [{ op: "cells.set", at: "A1", values: [["Name", "Score", "Note"], ["Cara", 30, "c"], ["Anna", 10, "a"], ["Bob", 20, "b"], ["Dirk", 40, "d"]] }]);
  await sops(A, [{ op: "cells.set", at: "C2", values: [["agent-c"], ["agent-a"]] }], AG);
  assert.equal((await changes(A))[0].places[0].label, "C2:C3");
  await sops(A, [{ op: "sort", range: "A1:C5", by: [{ col: "A" }], header: true }]);
  await sops(A, [{ op: "sort", range: "A1:C5", by: [{ col: "B", desc: true }], header: true }]);
  // Dirk 40, Cara 30, Bob 20, Anna 10: Cara's note is in C3 and Anna's in C5.
  const c = (await changes(A))[0];
  assert.deepEqual(c.places.map((p) => p.label), ["C3, C5"]);
  const u = await undo(A, c.id);
  assert.equal(u.status, 200, JSON.stringify(u.v));
  assert.deepEqual(u.v.places.map((p) => p.label), ["C3, C5"]);
  assert.deepEqual(trim(await rows(A, "A1:C5")).map((r) => r[2]), ["Note", "d", "c", "b", "a"]);
});

test("after a slide is put in before it, an agent's change names its slide by the number it has now", async () => {
  const A = await make("slides");
  await ok("POST", `${A.at}/deck/ops`, { ops: [1, 2, 3].map((n) => ({ op: "slide.add", id: `s${n}`, html: `<h1>Slide ${n}</h1>` })) });
  await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.html", slide: "s2", html: "<h1>Rewritten</h1>" }], ...AG });
  assert.deepEqual((await changes(A))[0].places.map((p) => p.label), ["Slide 2"]);
  await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.add", id: "s0", html: "<h1>New first</h1>", index: 0 }] });
  assert.deepEqual((await changes(A))[0].places.map((p) => p.label), ["Slide 3"]);
  const u = await undo(A);
  assert.equal(u.status, 200, JSON.stringify(u.v));
  assert.deepEqual(u.v.places.map((p) => p.label), ["Slide 3"]);
});

test("after the person moves slides, an agent's change says them by the numbers they have now: its line, its parts and its undo", async () => {
  const A = await make("slides");
  await ok("POST", `${A.at}/deck/ops`, { ops: [1, 2, 3, 4].map((n) => ({ op: "slide.add", id: `s${n}`, html: `<h1>Slide ${n}</h1>` })) });
  await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.update", slide: "s2", notes: "Two minutes on the costs" }], ...AG });
  const c = (await changes(A))[0];
  assert.deepEqual(c.places.map((p) => p.label), ["Slide 2"]);
  // he moves slide 4 to the front: the agent's slide is the third now
  await ok("POST", `${A.at}/deck/ops`, { ops: [{ op: "slide.move", slide: "s4", index: 0 }] });
  const now = (await changes(A))[0];
  assert.deepEqual(now.places.map((p) => p.label), ["Slide 3"]);
  const d = await ok("GET", `${A.at}/agent/changes/${c.id}`);
  assert.deepEqual(d.parts.map((p) => p.label), ["Slide 3"]);
  const u = await undo(A, c.id, { only: [d.parts[0].key] });
  assert.equal(u.status, 200, JSON.stringify(u.v));
  assert.deepEqual(u.v.places.map((p) => p.label), ["Slide 3"]);
});
