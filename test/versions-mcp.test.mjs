// The agent's side of versions, Turn into and play links: list_versions and restore_version on every type, the
// version counts in get_canvas, get_whiteboard and get_deck, turn_into both ways, open_url with play, and the CLI's
// openrender versions, openrender restore and openrender turn-into.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { spawn } from "node:child_process";
import { startServer, ROOT } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T;
let clock = Date.parse("2026-12-15T09:00:00Z");
const later = () => { clock += 61 * 1000; };
before(async () => {
  S = await startServer({ watch: false, versionClock: () => clock });
  const client = {
    async call(method, p, body, { raw, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (raw && res.ok) return Buffer.from(await res.arrayBuffer());
      const text = await res.text();
      let j = text;
      try { j = JSON.parse(text); } catch {}
      if (!res.ok) throw new ToolError(j?.error || text);
      return j;
    },
  };
  T = makeTools({ client, link: (p) => "http://localhost:4398" + p, agent: () => "Tester" });
});
after(async () => { await S?.stop(); });

const ok = async (name, args) => { const t = await T.call(name, args); try { return JSON.parse(t); } catch { return t; } };
const http = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  return r.json();
};

function oa(args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(ROOT, "bin", "openrender.mjs"), ...args], { env: { ...process.env, OPENRENDER_URL: S.url, OPENRENDER_PUBLIC_URL: "", OPENRENDER_AGENT: "Shell" } });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
    p.stdin.end();
  });
}

test("list_versions and restore_version on a design, a whiteboard and a deck, signed by the agent", async () => {
  // A design: two versions, the second restored.
  const d = (await ok("create_artifact", { type: "design" })).id;
  assert.equal((await ok("get_canvas", { id: d })).versions, 0);
  await ok("add_board", { id: d, name: "Home", html: "<h1>One</h1>", w: 390, h: 844 });
  later();
  await ok("update_board", { id: d, name: "Home", html: "<h1>Two</h1>" });
  let list = await ok("list_versions", { id: d });
  assert.equal(list.length, 2);
  assert.equal(list[0].current, true);
  assert.equal(list[0].by, "Tester (agent)");
  assert.equal((await ok("get_canvas", { id: d })).versions, 2);
  const r = await ok("restore_version", { id: d, version: list[1].version });
  assert.equal(r.restored, list[1].version);
  assert.ok(r.newVersion);
  assert.match(await T.call("read_file", { id: d, path: "project/Home.dc.html" }), /One/);
  list = await ok("list_versions", { id: d });
  assert.equal(list.length, 3);
  assert.equal(list[0].restoredFrom, list[2].version);

  // A whiteboard.
  const w = (await ok("create_artifact", { type: "whiteboard" })).id;
  await ok("add_items", { id: w, items: [{ kind: "sticky", text: "first" }] });
  later();
  await ok("add_items", { id: w, items: [{ kind: "sticky", text: "second" }] });
  assert.equal((await ok("get_whiteboard", { id: w })).versions, 2);
  const wl = await ok("list_versions", { id: w });
  await ok("restore_version", { id: w, version: wl[1].version });
  const items = (await ok("get_whiteboard", { id: w })).items;
  assert.deepEqual(items.map((i) => i.text), ["first"]);

  // A deck.
  const k = (await ok("create_artifact", { type: "slides" })).id;
  await ok("add_slide", { id: k, layout: "title", text: { title: "Hi" }, notes: "one" });
  later();
  await ok("update_slide", { id: k, slide: "1", notes: "two" });
  assert.equal((await ok("get_deck", { id: k })).versions, 2);
  const kl = await ok("list_versions", { id: k });
  await ok("restore_version", { id: k, version: kl[1].version });
  assert.equal((await ok("get_deck", { id: k })).slides[0].notes, "one");
  // The current one again changes nothing, and says so.
  const cur = (await ok("list_versions", { id: k }))[0].version;
  assert.match((await ok("restore_version", { id: k, version: cur })).note, /current/);
});

test("list_versions and restore_version still work on docs, sheets, dashboards and design systems", async () => {
  const doc = (await ok("create_artifact", { type: "doc" })).id;
  await ok("write_doc", { id: doc, markdown: "# One\n" });
  const dl = await ok("list_versions", { id: doc });
  assert.ok(dl.length >= 1);
  assert.ok(Array.isArray((await ok("restore_version", { id: doc, version: dl.at(-1).version })).tabs));
  const sheet = (await ok("create_artifact", { type: "sheet" })).id;
  await ok("set_cells", { id: sheet, at: "A1", values: [[1]] });
  const sl = await ok("list_versions", { id: sheet });
  assert.ok(sl.length >= 1);
  assert.ok((await ok("restore_version", { id: sheet, version: sl.at(-1).version })).newVersion !== undefined);
  const dash = (await ok("create_artifact", { type: "dashboard" })).id;
  await ok("edit_dashboard", { id: dash, writes: [{ op: "update", path: "dash/meta", data: { title: "Sales" } }] });
  assert.ok((await ok("list_versions", { id: dash })).length >= 1);
  const ds = (await ok("create_artifact", { type: "design-system" })).id;
  await ok("write_design_system", { id: ds, files: { "README.md": "# Brand\n" } });
  const dsl = await ok("list_versions", { id: ds });
  assert.ok(dsl.length >= 1);
  // A pulled canvas keeps none.
  await assert.rejects(T.call("list_versions", { id: "demo" }), /keeps no versions/);
});

test("turn_into makes a doc and a design beside the deck and leaves the deck as it was", async () => {
  const k = (await ok("create_artifact", { type: "slides", title: "Plan" })).id;
  await ok("add_slide", { id: k, layout: "title-body", text: { title: "Goals", body: "Ship it" }, notes: "Say it slowly" });
  await ok("add_slide", { id: k, layout: "title", text: { title: "Thanks" } });
  const before = await http("GET", `/api/artifacts/${k}/deck`);
  const doc = await ok("turn_into", { id: k, to: "doc" });
  assert.equal(doc.type, "doc");
  assert.equal(doc.title, "Plan (doc)");
  assert.match(doc.url, new RegExp(`/a/${doc.id}$`));
  const md = await T.call("get_doc", { id: doc.id });
  assert.match(md, /## Goals/);
  assert.match(md, /Ship it/);
  assert.match(md, /> Say it slowly/);
  const design = await ok("turn_into", { id: k, to: "design" });
  assert.equal(design.title, "Plan (design)");
  const c = await ok("get_canvas", { id: design.id });
  assert.deepEqual(Object.values(c.boards).map((b) => b.title), ["Slide 1: Goals", "Slide 2: Thanks"]);
  assert.ok(Object.values(c.boards).every((b) => b.w === 1920 && b.h === 1080));
  assert.ok(c.versions >= 1, "the new design starts its history");
  assert.deepEqual((await http("GET", `/api/artifacts/${k}/deck`)).hashes, before.hashes, "the deck is unchanged");
  await assert.rejects(T.call("turn_into", { id: k, to: "sheet" }), /a doc or a design/);
  await assert.rejects(T.call("turn_into", { id: doc.id, to: "design" }), /A doc can be turned into slides/);
});

test("open_url gives a play link for a board", async () => {
  const d = (await ok("create_artifact", { type: "design" })).id;
  await ok("add_board", { id: d, name: "Home", html: "<a href=\"Next.dc.html\">Next</a>", w: 390, h: 844, interactive: true });
  assert.match(await T.call("open_url", { id: d, board: "Home", play: true }), new RegExp(`/a/${d}#play-Home$`));
  assert.match(await T.call("open_url", { id: d, board: "Home.dc.html", play: true }), /#play-Home$/);
  assert.match(await T.call("open_url", { id: d, board: "Home" }), /#artboard-Home\.dc\.html$/);
  await assert.rejects(T.call("open_url", { id: d, play: true }), /needs a board/);
});

test("openrender versions, openrender restore and openrender turn-into", async () => {
  const k = (await ok("create_artifact", { type: "slides", title: "Shell deck" })).id;
  await ok("add_slide", { id: k, layout: "title", text: { title: "A" } });
  later();
  await ok("add_slide", { id: k, layout: "title", text: { title: "B" } });
  const v = await oa(["versions", k]);
  assert.equal(v.code, 0, v.err);
  const lines = v.out.trim().split("\n");
  assert.equal(lines.length, 2);
  assert.match(lines[0], /Tester \(agent\)\tcurrent$/);
  const old = lines[1].split("\t")[0];
  const r = await oa(["restore", k, old]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`restored ${old}: a new version v\\w+`));
  const after = await http("GET", `/api/artifacts/${k}/versions`);
  assert.equal(after[0].authors[0].name, "Shell");
  const t = await oa(["turn-into", k, "doc"]);
  assert.equal(t.code, 0, t.err);
  assert.match(t.out, /\tShell deck \(doc\)\thttp:\/\/localhost:\d+\/a\/\w+/);
  assert.equal((await oa(["turn-into", k, "pdf"])).code, 1);
});
