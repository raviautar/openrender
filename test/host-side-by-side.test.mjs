// The hosted site: writes sent side by side, each answered by an instance of its own (an agent's calls, a person's save
// beside them), all end up in the render, and each that is said to be in is.
import test from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";

test("six stickies added at once through six instances are all there, and all said so", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("whiteboard", "Stalls"), hosts = [w.host(), ...Array.from({ length: 5 }, () => w.newHost())];
  w.db.H.wait = () => new Promise((r) => setTimeout(r, 5 + Math.random() * 25));      // the database is a few ms away, as it is there
  const add = (host, i) => a.call("POST", `/api/artifacts/${id}/board/ops`, { client: `c${i}`, ops: [{ op: "item.add", item: { id: `sticky${i}`, kind: "sticky", x: i * 200, y: 0, w: 180, h: 180, text: `Stall ${i}` } }] }, host);
  const got = await Promise.all(hosts.map(add));
  assert.deepEqual(got.map((r) => r.status), hosts.map(() => 200), JSON.stringify(got.find((r) => r.status !== 200)?.body));
  const { items } = (await a.call("GET", `/api/artifacts/${id}/board`, null, w.newHost())).body.board;
  assert.deepEqual(Object.values(items).map((x) => x.text).sort(), hosts.map((_, i) => `Stall ${i}`));
});
