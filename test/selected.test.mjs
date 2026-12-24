// What the person has selected in the open page reaches the agent: the page sends it in words (PUT /selected), and
// get_whiteboard and get_canvas say it, so "those two" are the two picked. Nothing is said once it is cleared.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, T;
before(async () => {
  S = await startServer({ watch: false, browser: null });
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
});
after(async () => { await S.stop(); });

const post = async (p, body) => (await fetch(S.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
const pick = (id, items) => fetch(`${S.url}/api/artifacts/${id}/selected`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ items }) }).then((r) => r.json());

test("the stickies he has selected are in get_whiteboard's answer, and gone from it once he lets go", async () => {
  const w = await post("/api/artifacts", { type: "whiteboard", title: "Selected" });
  assert.equal((await T.call("get_whiteboard", { id: w.id })).includes('"selected"'), false);
  await pick(w.id, ["the sticky “Fees?” (i1)", "the sticky “Kids bikes” (i2)"]);
  const said = await T.call("get_whiteboard", { id: w.id });
  assert.match(said, /"selected": "the sticky “Fees\?” \(i1\), the sticky “Kids bikes” \(i2\): picked in the open page \d+ s ago/);
  // list_comments, which an agent reads anyway, says it too
  assert.match(JSON.stringify(await T.run("list_comments", { id: w.id })), /Selected on [\w-]+: the sticky “Fees\?” \(i1\)/);
  await pick(w.id, []);
  assert.equal((await T.call("get_whiteboard", { id: w.id })).includes('"selected"'), false);
});

test("an element picked in an artboard is in get_canvas's answer; what isn't words is left out", async () => {
  const d = await post("/api/artifacts", { type: "design", title: "Selected" });
  const r = await pick(d.id, ['Button "Book" in the artboard Home (Home.dc.html)', 42, "", null]);
  assert.deepEqual(r.items, ['Button "Book" in the artboard Home (Home.dc.html)']);
  assert.match(await T.call("get_canvas", { id: d.id }), /"selected": "Button \\"Book\\" in the artboard Home \(Home\.dc\.html\): picked/);
  assert.equal((await fetch(`${S.url}/api/artifacts/nope/selected`)).status, 404);
});

test("the cells he has selected in the open sheet are in get_sheet's answer: \"add vat here\"", async () => {
  const r = await fetch(`${S.url}/api/artifacts/import?file=till.csv&title=Till`, { method: "POST", body: "Item,Net\nRye,4.5\nRent,1200\n" }).then((x) => x.json());
  assert.equal((await T.call("get_sheet", { id: r.id })).includes("Selected:"), false);
  await pick(r.id, ["the cells A3:B3 on “Sheet1” (s1)"]);
  assert.match(await T.call("get_sheet", { id: r.id }), /\nSelected: the cells A3:B3 on “Sheet1” \(s1\): picked in the open page \d+ s ago\. "This", "these", "those" mean them\.\n/);
});
