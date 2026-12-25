// An agent makes room in free space, never by moving what the person put down (lib/http.mjs roomFirst): a write that moves
// a board, a note or a whiteboard item of his and puts one of the agent's where it was is refused, nothing written; its own
// move, his moved alone (he asked it to tidy) go, and asked by him the same again with confirm goes. The agent's tools say
// so, and a board it adds without x and y lands where nothing is.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools } from "../mcp/tools.mjs";

let S, n = 0;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

const call = async (method, p, body, head = {}, raw = false) => {
  const res = await fetch(S.url + p, { method, headers: { ...head, ...(body == null ? {} : { "content-type": "application/json" }) }, body: body == null ? undefined : JSON.stringify(body) });
  if (raw && res.ok) return { status: res.status, body: Buffer.from(await res.arrayBuffer()) };
  const j = await res.json().catch(() => null);
  return { status: res.status, body: j };
};
const agentHead = () => ({ "x-openrender-session": `room-${process.pid}-${++n}`, "x-openrender-agent": "Claude" });
const page = (t) => `<!doctype html><html><body><h1>${t}</h1></body></html>`;

test("a design: his board and note aren't moved to make room for the agent's; moving his alone, or asked, goes", async () => {
  const d = (await call("POST", "/api/artifacts", { type: "design", title: "Shop" })).body;
  const ops = (list, head = {}, q = "") => call("POST", `/api/artifacts/${d.id}/canvas/ops${q}`, head["x-openrender-session"] ? { ops: list, client: "mcp", as: "agent", name: "Claude" } : { ops: list }, head);
  const ok = async (list, head, q) => { const r = await ops(list, head, q); assert.equal(r.status, 200, JSON.stringify(r.body)); };
  // his: a board and a sticky, put down on the page
  await ok([{ op: "board.add", file: "home.dc.html", html: page("Home"), entry: { x: 0, y: 0, w: 400, h: 300, title: "Home" } }, { op: "note.add", id: "s1", note: { x: 0, y: 400, w: 200, h: 200, text: "Mine" } }]);
  const A = agentHead();
  await call("GET", `/api/artifacts/${d.id}/canvas?read=1`, null, A);
  await ok([{ op: "board.add", file: "cart.dc.html", html: page("Cart"), entry: { x: 480, y: 0, w: 400, h: 300, title: "Cart" } }], A);
  // his pushed aside so its own goes where his was: refused, nothing moved
  const no = await ops([{ op: "board.update", file: "home.dc.html", set: { x: 1000 } }, { op: "board.update", file: "cart.dc.html", set: { x: 0 } }], A);
  assert.equal(no.status, 409, JSON.stringify(no.body));
  assert.match(no.body.error, /^Nothing was moved: the user put Home where it is, and yours would go in its place. Make room in free space instead/);
  assert.match(no.body.confirm || "", /^room-[0-9a-f]{12}$/);
  let c = (await call("GET", `/api/artifacts/${d.id}/canvas`)).body.canvas;
  assert.deepEqual([c.boards["home.dc.html"].x, c.boards["cart.dc.html"].x], [0, 480]);
  // a new board of its own where his sticky was, the sticky moved down: refused too
  const note = await ops([{ op: "note.update", id: "s1", set: { y: 900 } }, { op: "board.add", file: "pay.dc.html", html: page("Pay"), entry: { x: 0, y: 400, w: 400, h: 300, title: "Pay" } }], A);
  assert.equal(note.status, 409, JSON.stringify(note.body));
  // in free space: goes, his stay
  await ok([{ op: "board.add", file: "pay.dc.html", html: page("Pay"), entry: { x: 960, y: 0, w: 400, h: 300, title: "Pay" } }], A);
  // its own moved, his words changed in place, his moved alone (he asked it to tidy): all go
  await ok([{ op: "board.update", file: "cart.dc.html", set: { x: 480, y: 40 } }], A);
  await ok([{ op: "board.update", file: "home.dc.html", set: { title: "Welcome" } }], A);
  await ok([{ op: "note.update", id: "s1", set: { x: 40 } }], A);
  // he asked for exactly that: the same with confirm; a confirm for another of his isn't this one
  assert.equal((await ops([{ op: "board.update", file: "home.dc.html", set: { x: 1400 } }, { op: "board.update", file: "cart.dc.html", set: { x: 0 } }], A, `?confirm=${note.body.confirm}`)).status, 409);
  const ask = (await ops([{ op: "board.update", file: "home.dc.html", set: { x: 1400 } }, { op: "board.update", file: "cart.dc.html", set: { x: 0 } }], A)).body.confirm;
  await ok([{ op: "board.update", file: "home.dc.html", set: { x: 1400 } }, { op: "board.update", file: "cart.dc.html", set: { x: 0 } }], A, `?confirm=${ask}`);
  // he moves his own as ever, onto anything
  await ok([{ op: "note.update", id: "s1", set: { x: 0, y: 0 } }]);
  c = (await call("GET", `/api/artifacts/${d.id}/canvas`)).body.canvas;
  assert.deepEqual([c.boards["home.dc.html"].x, c.boards["cart.dc.html"].x, c.boards["pay.dc.html"].x, c.notes.s1.y], [1400, 0, 960, 0]);
});

test("a whiteboard: his sticky isn't moved to make room for the agent's; moving his alone goes", async () => {
  const w = (await call("POST", "/api/artifacts", { type: "whiteboard", title: "Plan" })).body;
  const ops = (list, head = {}, q = "") => call("POST", `/api/artifacts/${w.id}/board/ops${q}`, head["x-openrender-session"] ? { ops: list, client: "mcp", as: "agent", name: "Claude" } : { ops: list }, head);
  const ok = async (list, head, q) => { const r = await ops(list, head, q); assert.equal(r.status, 200, JSON.stringify(r.body)); };
  await ok([{ op: "item.add", item: { kind: "sticky", x: 0, y: 0, w: 160, h: 160, text: "His" } }]);
  const A = agentHead();
  await ok([{ op: "item.add", item: { kind: "sticky", x: 300, y: 0, w: 160, h: 160, text: "Its" } }], A);
  const items = (await call("GET", `/api/artifacts/${w.id}/board?read=1`, null, A)).body.board.items, idOf = (t) => Object.keys(items).find((k) => items[k].text === t);
  const his1 = idOf("His"), its1 = idOf("Its");
  const no = await ops([{ op: "item.update", id: his1, set: { x: 600 } }, { op: "item.add", item: { kind: "sticky", x: 20, y: 20, w: 160, h: 160, text: "New" } }], A);
  assert.equal(no.status, 409, JSON.stringify(no.body));
  assert.match(no.body.error, new RegExp(`the user put ${his1} where it is`));
  await ok([{ op: "item.update", id: its1, set: { x: 600 } }], A);
  await ok([{ op: "item.update", id: his1, set: { text: "His, longer" } }], A);
  await ok([{ op: "item.update", id: his1, set: { y: 300 } }], A);
  const b = (await call("GET", `/api/artifacts/${w.id}/board`)).body.board;
  assert.deepEqual([b.items[his1].x, b.items[his1].y, b.items[its1].x, Object.keys(b.items).length], [0, 300, 600, 2]);
});

test("the agent's tools: design_ops is told to make room in free space and how to confirm; a board without x and y lands on nothing", async () => {
  const d = (await call("POST", "/api/artifacts", { type: "design", title: "Club" })).body;
  await call("POST", `/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", html: page("Home"), entry: { x: 0, y: 0, w: 400, h: 300, title: "Home" } }] });
  const head = agentHead();
  const T = makeTools({ client: { call: async (m, p, b, o = {}) => { const r = await call(m, p, b, head, !!o.raw); if (r.status >= 400) throw Object.assign(new Error(r.body?.error || String(r.status)), { status: r.status, data: r.body }); return r.body; } }, link: (p) => p, agent: () => "Claude" });
  await T.call("get_canvas", { id: d.id });
  const said = await T.call("design_ops", { id: d.id, ops: [{ op: "board.update", file: "home.dc.html", set: { x: 2000 } }, { op: "board.add", name: "Cart", html: "<h1>Cart</h1>", w: 400, h: 300, x: 0, y: 0 }] }).then((x) => assert.fail(`went through: ${x}`), (e) => e.message);
  assert.match(said, /Nothing was moved: the user put Home where it is, and yours would go in its place\. Make room in free space instead[\s\S]*call design_ops again as before, with confirm: "room-[0-9a-f]{12}"/);
  await T.call("design_ops", { id: d.id, ops: [{ op: "board.add", name: "Cart", html: "<h1>Cart</h1>", w: 400, h: 300 }] });
  const c = (await call("GET", `/api/artifacts/${d.id}/canvas`)).body.canvas;
  assert.equal(c.boards["home.dc.html"].x, 0);
  assert.ok(c.boards["Cart.dc.html"].x >= 400, `beside his, not on it: ${c.boards["Cart.dc.html"].x}`);
});

test("a design: the agent's new or moved board never goes over his open comments on the canvas; beside them goes", async () => {
  const d = (await call("POST", "/api/artifacts", { type: "design", title: "Pins" })).body;
  const ops = (list, head = {}) => call("POST", `/api/artifacts/${d.id}/canvas/ops`, head["x-openrender-session"] ? { ops: list, client: "mcp", as: "agent", name: "Claude" } : { ops: list }, head);
  await ops([{ op: "board.add", file: "home.dc.html", html: page("Home"), entry: { x: 0, y: 0, w: 400, h: 300, title: "Home" } }]);
  // his: a pin on empty canvas right of Home, one resolved further on, an area under Home
  const pin = (await call("POST", `/api/artifacts/${d.id}/comments`, { text: "A settings screen here", anchor: { x: 700, y: 120 } })).body;
  const gone = (await call("POST", `/api/artifacts/${d.id}/comments`, { text: "Old idea", anchor: { x: 1400, y: 120 } })).body;
  await call("PATCH", `/api/artifacts/${d.id}/comments/${gone.id}`, { resolved: true });
  await call("POST", `/api/artifacts/${d.id}/comments`, { text: "Room for a footer", anchor: { x: 0, y: 400, w: 400, h: 100 } });
  const A = agentHead();
  await call("GET", `/api/artifacts/${d.id}/canvas?read=1`, null, A);
  const over = await ops([{ op: "board.add", file: "settings.dc.html", html: page("Settings"), entry: { x: 600, y: 0, w: 390, h: 844, title: "Settings" } }], A);
  assert.equal(over.status, 409, JSON.stringify(over.body));
  assert.match(over.body.error, /^Nothing was placed: yours would cover the user's comment “A settings screen here” at x 700, y 120\. Put it beside it instead/);
  assert.equal(over.body.confirm, undefined, "no confirm: never over his comment");
  assert.equal((await call("GET", `/api/artifacts/${d.id}/canvas`)).body.canvas.boards["settings.dc.html"], undefined);
  // the spot it names is clear; the resolved one is no obstacle
  const x = Number(over.body.error.match(/\(x (\d+), y/)[1]);
  assert.ok(x >= 728);
  assert.equal((await ops([{ op: "board.add", file: "settings.dc.html", html: page("Settings"), entry: { x, y: 0, w: 390, h: 844, title: "Settings" } }], A)).status, 200);
  // over the resolved one: goes; its own board moved over his open pin: refused too
  assert.equal((await ops([{ op: "board.add", file: "old.dc.html", html: page("Old"), entry: { x: 1300, y: 0, w: 300, h: 300, title: "Old" } }], A)).status, 200);
  assert.equal((await ops([{ op: "board.update", file: "old.dc.html", set: { x: 500, y: 0 } }], A)).status, 409);
  // over his area comment: refused; he can put his own board anywhere
  assert.equal((await ops([{ op: "board.add", file: "foot.dc.html", html: page("Footer"), entry: { x: 100, y: 420, w: 200, h: 60, title: "Footer" } }], A)).status, 409);
  assert.equal((await ops([{ op: "board.add", file: "his.dc.html", html: page("His"), entry: { x: 650, y: 100, w: 100, h: 100, title: "His" } }])).status, 200);
});
