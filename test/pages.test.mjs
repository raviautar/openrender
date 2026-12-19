// Pages that nest and link, and an artifact's Details: subpages on whiteboards (add, move, delete with them,
// cycles refused), duplicating a page (whiteboards and designs), mentions, links and page cards (their stored
// forms, renames and deleted pages), views and storage counted by the server, and the agent tools for all of it.

import { openActivity, KEEP_VIEWERS } from "../lib/activity.mjs";
import fs from "node:fs";
import os from "node:os";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { applyBoardOps, invertBoardOps, normalize, emptyBoard, duplicatePageOps, pageTree } from "../viewer/board-ops.js";
import { applyOps, duplicatePageOps as duplicateDesignPage } from "../viewer/canvas-ops.js";
import { parseRefs, renameRefs, plainRefs, describeRefs, storeRefs, refIds, mention, pageLink, DELETED } from "../viewer/page-refs.js";

let S;
before(async () => { S = await startServer(); });
after(async () => { await S.stop(); });

async function call(method, p, body, headers = {}) {
  const res = await fetch(S.url + p, {
    method, headers: body == null ? headers : { "content-type": "application/json", ...headers },
    body: body == null ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}
const make = async (type) => (await call("POST", "/api/artifacts", { type })).json.id;

// A board with pages A > B > C and D, an item on each of A and C.
function tree() {
  let b = emptyBoard();
  b = applyBoardOps(b, [
    { op: "page.update", id: "p1", set: { name: "A" } },
    { op: "page.add", page: { id: "pb", name: "B", parent: "p1" } },
    { op: "page.add", page: { id: "pc", name: "C", parent: "pb" } },
    { op: "page.add", page: { id: "pd", name: "D" } },
    { op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "on A", page: "p1" } },
    { op: "item.add", id: "s2", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "on C", page: "pc" } },
  ]).board;
  return b;
}
const names = (b) => pageTree(b.pages).map(({ page, depth }) => "  ".repeat(depth) + page.name);

test("subpages: added under their parent, kept in tree order; a missing parent is refused", () => {
  const b = tree();
  assert.deepEqual(names(b), ["A", "  B", "    C", "D"]);
  // A second subpage of A goes after B's subtree.
  const b2 = applyBoardOps(b, [{ op: "page.add", page: { id: "pe", name: "E", parent: "p1" } }]).board;
  assert.deepEqual(names(b2), ["A", "  B", "    C", "  E", "D"]);
  assert.deepEqual(b2.pages.map((p) => p.id), ["p1", "pb", "pc", "pe", "pd"]);
  assert.throws(() => applyBoardOps(b, [{ op: "page.add", page: { name: "X", parent: "nope" } }]), /parent: no page/);
});

test("old boards (no parent anywhere) read and write exactly as before", () => {
  const old = { v: 2, pages: [{ id: "p2", name: "Two" }, { id: "p1", name: "One" }], items: {}, order: [] };
  assert.deepEqual(normalize(structuredClone(old)).pages, old.pages);
  const b = applyBoardOps(old, [{ op: "page.add", page: { id: "p3", name: "Three" } }]).board;
  assert.deepEqual(b.pages, [...old.pages, { id: "p3", name: "Three" }]);
});

test("moving a page keeps its subtree with it, among its siblings; undo puts it back", () => {
  const b = tree();
  const moved = applyBoardOps(b, [{ op: "page.move", id: "p1", at: 1 }]).board;
  assert.deepEqual(names(moved), ["D", "A", "  B", "    C"]);
  const undo = invertBoardOps(b, [{ op: "page.move", id: "p1", at: 1 }]);
  assert.deepEqual(applyBoardOps(moved, undo).board.pages, b.pages);
  // A new parent: last among its new siblings, subpages along.
  const op = { op: "page.update", id: "pb", set: { parent: "pd" } };
  const re = applyBoardOps(b, [op]).board;
  assert.deepEqual(names(re), ["A", "D", "  B", "    C"]);
  assert.deepEqual(applyBoardOps(re, invertBoardOps(b, [op])).board.pages, b.pages);
  // Back to the top level.
  const top = applyBoardOps(b, [{ op: "page.update", id: "pc", set: { parent: null } }]).board;
  assert.deepEqual(names(top), ["A", "  B", "D", "C"]);
});

test("a page can't go under itself or its own subpage", () => {
  const b = tree();
  assert.throws(() => applyBoardOps(b, [{ op: "page.update", id: "p1", set: { parent: "p1" } }]), /its own parent/);
  assert.throws(() => applyBoardOps(b, [{ op: "page.update", id: "p1", set: { parent: "pc" } }]), /its own subpage/);
  assert.throws(() => applyBoardOps(b, [{ op: "page.update", id: "pb", set: { parent: "pc" } }]), /its own subpage/);
  // A file that holds a loop anyway still opens, each page once; a dangling parent puts a page at the top.
  const looped = [{ id: "x", name: "X", parent: "y" }, { id: "y", name: "Y", parent: "x" }, { id: "z", name: "Z", parent: "gone" }];
  const rows = pageTree(looped);
  assert.deepEqual(rows.map((r) => r.page.id).sort(), ["x", "y", "z"]);
  assert.equal(rows.find((r) => r.page.id === "z").depth, 0);
});

test("deleting a page with subpages asks for force, takes them and their items, and undo brings all back", () => {
  const b = tree();
  assert.throws(() => applyBoardOps(b, [{ op: "page.remove", id: "pb" }]), /1 subpage and 1 item; pass force/);
  const op = { op: "page.remove", id: "pb", force: true };
  const { board: after, results } = applyBoardOps(b, [op]);
  assert.deepEqual(results[0], { id: "pb", removed: 1, pages: 2 });
  assert.deepEqual(names(after), ["A", "D"]);
  assert.equal(after.items.s2, undefined);
  const back = applyBoardOps(after, invertBoardOps(b, [op])).board;
  assert.deepEqual(back.pages, b.pages);
  assert.deepEqual(back.items.s2, b.items.s2);
  // The last page tree can't go.
  const one = applyBoardOps(emptyBoard(), [{ op: "page.add", page: { id: "k", name: "Kid", parent: "p1" } }]).board;
  assert.throws(() => applyBoardOps(one, [{ op: "page.remove", id: "p1", force: true }]), /at least one page/);
});

test("mention and link forms: parse, rename, read, and an agent's forms stored", () => {
  const pg = { id: "pb", name: "Research" };
  assert.equal(mention(pg), "@[Research](page:pb)");
  assert.equal(pageLink(pg), "[Research](page:pb)");
  assert.equal(mention({ id: "x", name: "A [b]\nc" }), "@[A b c](page:x)");
  assert.equal(storeRefs("see @Plan (old) (page px)", [{ id: "px", name: "Plan (old)" }]), "see @[Plan (old)](page:px)", "a name with brackets comes back as it was read");
  const t = "See @[Research](page:pb) and [Plan](page:pd), [not a ref](http://x)";
  assert.deepEqual(parseRefs(t), [
    { text: "See " }, { ref: "mention", name: "Research", id: "pb" }, { text: " and " },
    { ref: "link", name: "Plan", id: "pd" }, { text: ", [not a ref](http://x)" },
  ]);
  assert.deepEqual([...refIds(t)], ["pb", "pd"]);
  assert.equal(renameRefs(t, "pb", "Studies"), "See @[Studies](page:pb) and [Plan](page:pd), [not a ref](http://x)");
  const nameOf = (id) => ({ pb: "Studies" })[id] ?? null;
  assert.equal(plainRefs(t, nameOf), `See Studies and ${DELETED}, [not a ref](http://x)`);
  assert.equal(describeRefs(t, nameOf), `See @Studies (page pb) and [${DELETED}] (page pd), [not a ref](http://x)`);
  const pages = [{ id: "pb", name: "Studies" }, { id: "pd", name: "Plan" }];
  assert.equal(storeRefs("Read @Studies (page pb) then [Plan] (page pd), not @X (page zz)", pages),
    "Read @[Studies](page:pb) then [Plan](page:pd), not @X (page zz)");
  assert.equal(storeRefs("@[Plan](page:pd) as is", pages), "@[Plan](page:pd) as is");
});

test("renaming a page renames every mention, link and table cell that points at it; undo too", () => {
  let b = tree();
  b = applyBoardOps(b, [
    { op: "item.update", id: "s1", set: { text: "See @[B](page:pb) and [C](page:pc)" } },
    { op: "item.add", id: "t1", item: { kind: "table", x: 0, y: 300, w: 120, h: 72, rows: [["Where"], ["[B](page:pb)"]] } },
  ]).board;
  const op = { op: "page.update", id: "pb", set: { name: "Studies" } };
  const after = applyBoardOps(b, [op]).board;
  assert.equal(after.items.s1.text, "See @[Studies](page:pb) and [C](page:pc)");
  assert.deepEqual(after.items.t1.rows[1], ["[Studies](page:pb)"]);
  const back = applyBoardOps(after, invertBoardOps(b, [op])).board;
  assert.equal(back.items.s1.text, b.items.s1.text);
  // A deleted page leaves its refs in place, for the page to show as deleted.
  const gone = applyBoardOps(after, [{ op: "page.remove", id: "pb", force: true }]).board;
  assert.equal(gone.items.s1.text, "See @[Studies](page:pb) and [C](page:pc)");
  assert.equal(plainRefs(gone.items.s1.text, (id) => gone.pages.find((p) => p.id === id)?.name ?? null), `See ${DELETED} and ${DELETED}`);
});

test("page cards: a box that needs a page that is there", () => {
  const b = tree();
  const ok = applyBoardOps(b, [{ op: "item.add", id: "c1", item: { kind: "pagecard", x: 10, y: 20, w: 240, h: 180, target: "pc" } }]).board;
  assert.deepEqual(ok.items.c1, { kind: "pagecard", x: 10, y: 20, w: 240, h: 180, target: "pc", page: "p1" });
  assert.throws(() => applyBoardOps(b, [{ op: "item.add", item: { kind: "pagecard", x: 0, y: 0, w: 240, h: 180, target: "nope" } }]), /page/);
  assert.throws(() => applyBoardOps(b, [{ op: "item.add", item: { kind: "pagecard", x: 0, y: 0, w: 240, h: 180 } }]), /target/);
  assert.throws(() => applyBoardOps(ok, [{ op: "item.update", id: "c1", set: { target: "nope" } }]), /page/);
  // Its page deleted, the card stays (and shows "Deleted page").
  const gone = applyBoardOps(ok, [{ op: "page.remove", id: "pc", force: true }]).board;
  assert.equal(gone.items.c1.target, "pc");
});

test("duplicating a whiteboard page: a copy after it, items under new ids, its own refs pointing at the copy", () => {
  let b = tree();
  b = applyBoardOps(b, [
    { op: "item.add", id: "sh", item: { kind: "shape", shape: "rect", x: 300, y: 0, w: 160, h: 80, text: "Back to @[A](page:p1), on to [D](page:pd)" } },
    { op: "item.add", id: "cn", item: { kind: "connector", from: { item: "s1" }, to: { item: "sh" } } },
    { op: "item.add", id: "cd", item: { kind: "pagecard", x: 0, y: 300, w: 240, h: 180, target: "p1" } },
    { op: "item.add", id: "sec", item: { kind: "section", x: -50, y: -50, w: 600, h: 600, title: "Box" } },
    { op: "item.update", id: "s1", set: { parent: "sec" } },
  ]).board;
  let n = 0;
  const { ops, page } = duplicatePageOps(b, "p1", { pageIdOf: () => "pcopy", itemIdOf: () => "n" + ++n });
  assert.equal(page, "pcopy");
  const after = applyBoardOps(b, ops).board;
  assert.deepEqual(names(after), ["A", "  B", "    C", "A copy", "D"]);
  const copies = Object.entries(after.items).filter(([, it]) => it.page === "pcopy");
  assert.equal(copies.length, 5);
  const byKind = Object.fromEntries(copies.map(([k, it]) => [it.kind || "sticky", { k, it }]));
  assert.equal(byKind.shape.it.text, "Back to @[A](page:pcopy), on to [D](page:pd)");
  assert.equal(byKind.pagecard.it.target, "pcopy");
  assert.equal(byKind.connector.it.from.item, byKind.sticky.k);
  assert.equal(byKind.connector.it.to.item, byKind.shape.k);
  assert.equal(byKind.sticky.it.parent, byKind.section.k);
  // The originals are untouched; a second copy is "A copy 2".
  assert.equal(after.items.sh.text, b.items.sh.text);
  const again = duplicatePageOps(after, "p1", { pageIdOf: () => "pcopy2" });
  assert.equal(again.ops[0].page.name, "A copy 2");
  // A subpage's copy keeps its parent.
  assert.equal(duplicatePageOps(b, "pb").ops[0].page.parent, "p1");
});

test("duplicating a design page: boards under new files that link to each other, notes copied", () => {
  const c = {
    title: "D", pages: [{ id: "p1", name: "Screens" }, { id: "p2", name: "Other" }],
    boards: { "home.dc.html": { page: "p1", x: 0, y: 0, w: 390, h: 844 }, "detail.dc.html": { page: "p1", x: 470, y: 0, w: 390, h: 844 } },
    order: ["home.dc.html", "detail.dc.html"], notes: { n1: { page: "p1", x: 0, y: 900, w: 240, text: "Note" } },
  };
  const htmls = { "home.dc.html": '<a href="detail.dc.html">Go</a>', "detail.dc.html": '<a href="home.dc.html">Back</a>' };
  const { ops, page } = duplicateDesignPage(c, "p1", htmls, { pageIdOf: () => "pcopy", noteIdOf: () => "ncopy" });
  const { canvas, files } = applyOps(c, ops);
  assert.deepEqual(canvas.pages.map((p) => p.name), ["Screens", "Screens copy", "Other"]);
  assert.equal(canvas.boards["home-copy.dc.html"].page, page);
  assert.equal(canvas.boards["detail-copy.dc.html"].page, page);
  assert.equal(files.write.get("home-copy.dc.html"), '<a href="detail-copy.dc.html">Go</a>');
  assert.equal(files.write.get("detail-copy.dc.html"), '<a href="home-copy.dc.html">Back</a>');
  assert.deepEqual(canvas.notes.ncopy, { ...c.notes.n1, page: "pcopy" });
  // And page.move on a design.
  const moved = applyOps(canvas, [{ op: "page.move", id: "p1", at: 2 }]).canvas;
  assert.deepEqual(moved.pages.map((p) => p.name), ["Screens copy", "Other", "Screens"]);
});

test("Activity: views and viewers counted by the server, by day; agent reads don't count", async () => {
  const id = await make("whiteboard");
  const empty = (await call("GET", `/api/artifacts/${id}/activity`)).json;
  assert.equal(empty.views, 0);
  assert.equal(empty.days.length, 30);
  await call("POST", `/api/artifacts/${id}/opened`, { viewer: "Ada", visitor: "a1" });
  await call("POST", `/api/artifacts/${id}/opened`, { viewer: "Ada", visitor: "a1" });
  await call("POST", `/api/artifacts/${id}/opened`, { viewer: "Bo", visitor: "b2" });
  // Reads as an agent makes them.
  await call("GET", `/api/artifacts/${id}`);
  await call("GET", `/api/artifacts/${id}/board`);
  const a = (await call("GET", `/api/artifacts/${id}/activity`)).json;
  assert.equal(a.views, 3);
  assert.equal(a.viewers, 2);
  assert.deepEqual(a.people.map((p) => [p.name, p.views]), [["Ada", 2], ["Bo", 1]]);
  assert.equal(a.days.at(-1).views, 3);
  assert.equal(a.days.reduce((s, d) => s + d.views, 0), 3);
  // On the share link (the public address), each browser is a viewer.
  const keep = process.env.OPENRENDER_PUBLIC_URL;
  process.env.OPENRENDER_PUBLIC_URL = "https://share.example.invalid";
  try {
    await call("POST", `/api/artifacts/${id}/opened`, { visitor: "zz9" }, { host: "share.example.invalid" });
    await call("POST", `/api/artifacts/${id}/opened`, { visitor: "zz9" }, { host: "share.example.invalid" });
  } finally {
    if (keep === undefined) delete process.env.OPENRENDER_PUBLIC_URL; else process.env.OPENRENDER_PUBLIC_URL = keep;
  }
  const b = (await call("GET", `/api/artifacts/${id}/activity`)).json;
  assert.equal(b.views, 5);
  assert.equal(b.viewers, 3);
  assert.equal((await call("GET", `/api/artifacts/nope/activity`)).status, 404);
});

test("Storage: the folder's size, by part", async () => {
  const id = await make("whiteboard");
  const s = (await call("GET", `/api/artifacts/${id}/storage`)).json;
  assert.ok(s.total > 0);
  assert.ok(s.parts.length >= 1);
  assert.equal(s.parts.reduce((n, p) => n + p.bytes, 0), s.total);
  for (const p of s.parts) assert.equal(typeof p.label, "string");
});

// ---------- the agent tools, over stdio

function mcp(env) {
  const p = spawn(process.execPath, [path.join(ROOT, "mcp", "server.mjs")], {
    env: { ...process.env, OPENRENDER_PUBLIC_URL: "", ...env }, stdio: ["pipe", "pipe", "pipe"],
  });
  let buf = "", next = 1;
  const waiting = new Map();
  p.stdout.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\n")) >= 0) {
      const msg = JSON.parse(buf.slice(0, i));
      buf = buf.slice(i + 1);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  const exited = new Promise((r) => p.on("exit", r));
  const request = (method, params) => new Promise((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    p.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
  });
  return {
    request,
    async tool(name, args) {
      const m = await request("tools/call", { name, arguments: args });
      return { isError: m.result.isError, text: m.result.content[0].text };
    },
    async ok(name, args) {
      const r = await this.tool(name, args);
      assert.equal(r.isError, false, `${name}: ${r.text}`);
      try { return JSON.parse(r.text); } catch { return r.text; }
    },
    end() { p.stdin.end(); return exited; },
  };
}

test("MCP: a subpage, a sticky that mentions it and a card, read back; move_page; designs refuse parent", async () => {
  const C = mcp({ OPENRENDER_URL: S.url, OPENRENDER_AGENT: "Tester" });
  try {
    await C.request("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    const { tools } = (await C.request("tools/list")).result;
    assert.ok(tools.some((t) => t.name === "rename_page"));
    const id = await make("whiteboard");
    const sub = await C.ok("add_page", { id, name: "Notes", parent: "p1" });
    assert.equal(sub.parent, "p1");
    assert.equal(sub.mention, `@Notes (page ${sub.page})`, "in the one form the tools and the skill name");
    await C.ok("add_items", { id, page: "p1", items: [
      { kind: "sticky", x: 0, y: 0, text: `Read @Notes (page ${sub.page}) and [Notes] (page ${sub.page})` },
      { kind: "pagecard", x: 300, y: 0, target: sub.page },
    ] });
    const raw = (await call("GET", `/api/artifacts/${id}/board`)).json.board;
    const sticky = Object.values(raw.items).find((it) => it.kind === "sticky");
    assert.equal(sticky.text, `Read @[Notes](page:${sub.page}) and [Notes](page:${sub.page})`);
    const card = Object.values(raw.items).find((it) => it.kind === "pagecard");
    assert.deepEqual([card.w, card.h], [240, 180]);

    await C.ok("rename_page", { id, page: sub.page, name: "Field notes" });
    const r = await C.ok("get_whiteboard", { id, page: "p1" });
    assert.deepEqual(r.pages.map((p) => [p.name, p.parent ?? null]), [["Page 1", null], ["Field notes", "p1"]]);
    const read = r.items.find((it) => it.kind === "sticky");
    assert.equal(read.text, `Read @Field notes (page ${sub.page}) and [Field notes] (page ${sub.page})`);
    const rc = r.items.find((it) => it.kind === "pagecard");
    assert.equal(rc.target, sub.page);
    assert.equal(rc.targetName, "Field notes");

    // move_page: to the top level, then first.
    await C.ok("move_page", { id, page: sub.page, parent: null });
    await C.ok("move_page", { id, page: sub.page, at: 0 });
    const r2 = await C.ok("get_whiteboard", { id, page: "p1" });
    assert.deepEqual(r2.pages.map((p) => p.name), ["Field notes", "Page 1"]);
    const cyc = await C.tool("move_page", { id, page: "p1", parent: "p1" });
    assert.equal(cyc.isError, true);

    const design = await make("design");
    const refused = await C.tool("add_page", { id: design, name: "Sub", parent: "p1" });
    assert.equal(refused.isError, true);
    const dp = await C.ok("add_page", { id: design, name: "Second" });
    await C.ok("move_page", { id: design, page: dp.page, at: 0 });
    const canvas = (await call("GET", `/api/artifacts/${design}/canvas`)).json;
    assert.equal((canvas.canvas || canvas).pages[0].name, "Second");
  } finally {
    await C.end();
  }
});

test("duplicating a page renames links to its own boards only, never part of another board's name", () => {
  const canvas = {
    pages: [{ id: "p2", name: "Two" }, { id: "p3", name: "Three" }],
    boards: {
      "a.dc.html": { x: 0, y: 0, w: 100, h: 100, page: "p2" },
      "data.dc.html": { x: 0, y: 0, w: 100, h: 100, page: "p3" },
    },
    notes: {},
  };
  const html = '<a href="data.dc.html">Data</a> <a href="a.dc.html">Me</a>';
  const { ops } = duplicateDesignPage(canvas, "p2", { "a.dc.html": html }, { pageIdOf: () => "pcopy" });
  const add = ops.find((o) => o.op === "board.add");
  assert.equal(add.file, "a-copy.dc.html");
  assert.equal(add.html, '<a href="data.dc.html">Data</a> <a href="a-copy.dc.html">Me</a>');
});

test("a #play-<file> link on a duplicated page points at the copy", () => {
  const canvas = { pages: [{ id: "p2", name: "Two" }], boards: {
    "a.dc.html": { x: 0, y: 0, w: 100, h: 100, page: "p2" }, "b.dc.html": { x: 200, y: 0, w: 100, h: 100, page: "p2" } }, notes: {} };
  const { ops } = duplicateDesignPage(canvas, "p2", { "a.dc.html": '<a href="#play-b.dc.html">Next</a>' }, { pageIdOf: () => "pc" });
  assert.equal(ops.find((o) => o.file === "a-copy.dc.html").html, '<a href="#play-b-copy.dc.html">Next</a>');
});

test("boards pasted together link to each other's copies", async () => {
  const { relinkNames } = await import("../viewer/canvas-ops.js");
  const renamed = new Map([["Detail.dc.html", "Detail-copy.dc.html"], ["a.dc.html", "a-copy.dc.html"]]);
  const html = '<a href="Detail.dc.html">x</a><a href="#play-Detail.dc.html">y</a><a href="data.dc.html">z</a><a href="a.dc.html">w</a>';
  assert.equal(relinkNames(html, renamed),
    '<a href="Detail-copy.dc.html">x</a><a href="#play-Detail-copy.dc.html">y</a><a href="data.dc.html">z</a><a href="a-copy.dc.html">w</a>');
});

test("undoing the delete of the page a design opens on makes it the opening page again", async () => {
  const { applyOps, invertOps } = await import("../viewer/canvas-ops.js");
  const c0 = { pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }], launch: { page: "p1" }, boards: {}, order: [], notes: {}, noteOrder: [] };
  const ops = [{ op: "page.remove", id: "p1" }];
  const inv = invertOps(c0, ops);
  const c1 = applyOps(c0, ops).canvas;
  assert.equal(c1.launch.page, "p2");
  const back = applyOps(c1, inv).canvas;
  assert.equal(back.launch.page, "p1");
  assert.deepEqual(back.pages.map((p) => p.id), ["p1", "p2"]);
});

test("a duplicated page: undo works with locked things on it, its arrows stick to the copies, its groups are its own", async () => {
  const O = await import("../viewer/canvas-ops.js");
  const c = {
    boards: { "a.dc.html": { x: 0, y: 0, w: 100, h: 100, page: "p1", locked: true, group: "g1" }, "b.dc.html": { x: 300, y: 0, w: 100, h: 100, page: "p1" } },
    notes: { n1: { kind: "arrow", x: 100, y: 50, x2: 300, y2: 50, from: "b:a.dc.html", to: "b:b.dc.html", page: "p1" }, n2: { text: "s", x: 0, y: 200, page: "p1", group: "g1", locked: true } },
    order: ["a.dc.html", "b.dc.html"], noteOrder: ["n1", "n2"], pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }],
  };
  const d = O.duplicatePageOps(c, "p1", {}, {});
  const out = O.applyOps(c, d.ops, {});
  const back = O.applyOps(out.canvas, O.invertOps(c, d.ops, () => undefined), {}).canvas;
  assert.deepEqual(back.pages, c.pages);
  assert.deepEqual(Object.keys(back.boards).sort(), ["a.dc.html", "b.dc.html"]);
  const arrow = d.ops.find((o) => o.op === "note.add" && o.note.kind === "arrow").note;
  assert.deepEqual([arrow.from, arrow.to], ["b:a-copy.dc.html", "b:b-copy.dc.html"]);
  const g = d.ops.find((o) => o.op === "board.add" && o.file === "a-copy.dc.html").entry.group;
  assert.notEqual(g, "g1");
  assert.equal(d.ops.find((o) => o.op === "note.add" && o.note.text === "s").note.group, g);
});

test("undoing the delete of a note that named no page puts it back on the first page, not the one being looked at", async () => {
  const O = await import("../viewer/canvas-ops.js");
  const c = { boards: {}, notes: { n3: { text: "loose", x: 0, y: 0 } }, order: [], noteOrder: ["n3"], pages: [{ id: "p1", name: "One" }, { id: "p2", name: "Two" }] };
  const inv = O.invertOps(c, [{ op: "note.remove", id: "n3" }], () => undefined);
  assert.equal(inv[0].note.page, "p1");
});

test("views: made-up visitors can't grow the file without end; the totals stay whole", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-activity-"));
  const A = openActivity({ dataDir: dir, store: { get: () => ({}) } });
  A.record("x", { viewer: "Ann" }, 1);
  for (let i = 0; i < KEEP_VIEWERS + 40; i++) A.record("x", { shared: true, visitor: `v${i}`, viewer: "n".repeat(500) }, 1000 + i);
  const s = A.summary("x");
  assert.equal(s.viewers, KEEP_VIEWERS + 41);
  assert.equal(s.views, KEEP_VIEWERS + 41);
  assert.equal(s.people.length, KEEP_VIEWERS);
  assert.ok(s.people.some((p) => p.name === "Ann"), "a person by name outlasts them");
  assert.ok(fs.statSync(path.join(dir, "activity", "x.json")).size < 200 * KEEP_VIEWERS + 2000);
  fs.rmSync(dir, { recursive: true, force: true });
});
