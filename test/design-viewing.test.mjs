// Where the person is on a design, for the agent: the page says which page and which boards are in view, the one in the
// middle first (viewer/design-where.js, /viewing), and get_canvas and list_comments say it, so "this one" or "the one
// with the map" lands on the board he is looking at. Zoomed out over many boards, none is meant more than another. An
// agent's request never counts as where the person is. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { boardsInView, tellWhere } from "../viewer/design-where.js";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

const post = (p, b, h = {}) => fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) });
const get = async (p) => (await fetch(S.url + p)).json();

test("the boards in view, the one under the middle first; a sliver at the edge is not one", () => {
  const row = [0, 1, 2, 3, 4].map((i) => ({ file: `b${i}.dc.html`, x: i * 470, y: 0, w: 390, h: 844 }));
  // 1440 x 900 at 100%, the middle on b2
  const v = boardsInView(row, { z: 1, tx: -(2 * 470 + 195) + 720, ty: -422 + 450, w: 1440, h: 900 });
  assert.equal(v.boards[0], "b2.dc.html");
  assert.deepEqual(v.boards.slice(1).sort(), ["b1.dc.html", "b3.dc.html"]);
  assert.equal(v.shown, 3);
  // zoomed out: all five, the middle one first
  const all = boardsInView(row, { z: 0.25, tx: 720 - (2 * 470 + 195) * 0.25, ty: 450 - 422 * 0.25, w: 1440, h: 900 });
  assert.equal(all.shown, 5);
  assert.equal(all.boards[0], "b2.dc.html");
});

test("the page says it once the view rests and it changed, and not again while nothing changes", async () => {
  const sent = [];
  let now = { page: "p1", boards: ["a.dc.html"], shown: 1 };
  const w = tellWhere({ id: "d", now: () => now, send: (b) => sent.push(b), doc: { hidden: false }, win: null, hold: 5, every: 100000 });
  w.say(); await new Promise((r) => setTimeout(r, 30));
  w.say(); await new Promise((r) => setTimeout(r, 30));
  assert.deepEqual(sent, [{ page: "p1", boards: ["a.dc.html"], shown: 1 }]);
  now = { page: "p1", boards: ["b.dc.html", "a.dc.html"], shown: 2 };
  w.say(); await new Promise((r) => setTimeout(r, 30));
  assert.equal(sent.length, 2);
  w.stop();
  assert.deepEqual(tellWhere({ id: "d", readOnly: true, now: () => now, send: () => { throw new Error("sent"); } }).say(), undefined);
});

test("the board in the middle of his view: said by the page, read in get_canvas and list_comments; zoomed out, any", async () => {
  const D = (await (await post("/api/artifacts", { type: "design", title: "Shed" })).json()).id;
  const add = (file, x, title) => ({ op: "board.add", file, entry: { x, y: 0, w: 390, h: 844, title }, html: `<p>${title}</p>` });
  await post(`/api/artifacts/${D}/canvas/ops`, { ops: [add("near.dc.html", 0, "1.4 Nearby"), add("tool.dc.html", 470, "1.5 Tool"), add("late.dc.html", 940, "1.6 Late")] });
  const page = (await get(`/api/artifacts/${D}/canvas`)).canvas.pages[0];
  assert.deepEqual(await get(`/api/artifacts/${D}/viewing`), {});
  assert.equal(JSON.parse(await T.call("get_canvas", { id: D })).looking, undefined);
  assert.equal((await post(`/api/artifacts/${D}/viewing`, { page: page.id, boards: ["near.dc.html", "tool.dc.html"], shown: 2 })).status, 200);
  const v = await get(`/api/artifacts/${D}/viewing`);
  assert.equal(v.pageName, page.name);
  assert.deepEqual(v.boards.map((b) => b.title), ["1.4 Nearby", "1.5 Tool"]);
  const c = JSON.parse(await T.call("get_canvas", { id: D }));
  assert.match(c.looking, new RegExp(`^The user has page "${page.name}", board 1\\.4 Nearby \\(near\\.dc\\.html\\) in the middle, beside it 1\\.5 Tool \\(tool\\.dc\\.html\\) of ${D} in view now\\. .*most likely means board 1\\.4 Nearby`));
  const l = (await T.run("list_comments", { id: D })).map((x) => x.text).join("\n");
  assert.match(l, /board 1\.4 Nearby \(near\.dc\.html\) in the middle/);
  // zoomed out over the page: no board more than another
  await post(`/api/artifacts/${D}/viewing`, { page: page.id, boards: ["tool.dc.html", "near.dc.html", "late.dc.html"], shown: 12 });
  assert.match(JSON.parse(await T.call("get_canvas", { id: D })).looking, /zoomed out over 12 boards .*may mean any board on that page/);
  // a board taken out since: not named
  await post(`/api/artifacts/${D}/canvas/ops`, { ops: [{ op: "board.remove", file: "near.dc.html" }] });
  await post(`/api/artifacts/${D}/viewing`, { page: page.id, boards: ["near.dc.html", "tool.dc.html"], shown: 2 });
  assert.match(JSON.parse(await T.call("get_canvas", { id: D })).looking, /board 1\.5 Tool \(tool\.dc\.html\) in the middle/);
  // an agent's request is never where he is; a page id that can't be is refused
  assert.equal((await post(`/api/artifacts/${D}/viewing`, { page: page.id, boards: ["late.dc.html"] }, { "x-openrender-session": "s-mcp-v" })).status, 403);
  assert.equal((await post(`/api/artifacts/${D}/viewing`, { page: "../x" })).status, 400);
  // a window only saying it is still open elsewhere doesn't take it from where he moved
  await post(`/api/artifacts/${D}/viewing`, { page: page.id, boards: ["late.dc.html"], shown: 1, keep: true });
  assert.equal((await get(`/api/artifacts/${D}/viewing`)).boards[0].file, "tool.dc.html");
});
