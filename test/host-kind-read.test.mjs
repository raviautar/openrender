// An agent reads a design, a whiteboard and a deck on the hosted site, in an instance that hasn't had them yet: none of
// their old versions come down from the bucket for that, and how many there are is still said.
import { test } from "node:test";
import assert from "node:assert/strict";
import { hosted } from "./fake-supabase.mjs";
import { ROOT } from "./helpers.mjs";
import { createMcp } from "../site/lib/supabase/agent.mjs";

const big = (i) => `Words of version ${i} that make it a big one, so that it is kept in the bucket. `.repeat(3500);
const KINDS = {
  design: { read: "get_canvas", write: (id, i) => [`/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: `s${i}.dc.html`, entry: { x: i * 500, y: 0, w: 390, h: 844, title: `Screen ${i}` }, html: `<!doctype html><h1>Shop ${i}</h1><p>${big(i).repeat(3)}</p>` }] }] },
  whiteboard: { read: "get_whiteboard", write: (id, i) => [`/api/artifacts/${id}/board/ops`, { ops: Array.from({ length: 40 }, (_, k) => ({ op: "item.add", item: { kind: "sticky", x: k * 220, y: i * 220, w: 200, h: 200, text: big(i).slice(0, 9000) } })) }] },
  slides: { read: "get_deck", write: (id, i) => [`/api/artifacts/${id}/deck/ops`, { ops: [0, 1, 2].map((k) => ({ op: "slide.add", slide: { file: `s${i}${k}` }, html: `<section><h1>Talk ${i}.${k}</h1><p>${big(i)}</p></section>` })) }] },
};
for (const [kind, k] of Object.entries(KINDS)) test(`reading a ${kind} brings no old version of it down`, async (t) => {
  const H = hosted(t), ann = H.person("ann"), id = await ann.make(kind, "Plan");
  for (let i = 0; i < 5; i++) {
    const [u, b] = k.write(id, i), r = await ann.call("POST", u, b);
    assert.ok(r.status < 300, `${u}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
    const vs = (await ann.call("GET", `/api/artifacts/${id}/versions`)).body, now = (vs.versions || vs)[0];
    const n = await ann.call("PATCH", `/api/artifacts/${id}/versions/${now.id}`, { name: `Draft ${i}` });
    assert.ok(n.status < 300, `named: ${n.status} ${JSON.stringify(n.body).slice(0, 200)}`);
  }
  H.row(id).opened_at = new Date(Date.now() + 1000).toISOString();      // opened after the last change
  const asked = []; H.db.H.wait = async (i) => { if (i.op === "download") asked.push(i.p.split("/").slice(2).join("/")); };
  const mcp = createMcp({ host: H.newHost(), repoRoot: ROOT, siteUrl: "https://site.example" }), ctx = { ...ann.ctx, agent: { name: "Claude", session: "a".repeat(16) } };
  const r = await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: k.read, arguments: { id } } }, ctx), { content, isError } = r.json.result;
  assert.ok(!isError, content[0].text);
  const old = Object.entries(H.row(id).content.blobs || {}).filter(([f]) => /^\.(versions|kept)\//.test(f)), said = content[0].text;
  const now = Object.entries(H.row(id).content.blobs || {}).filter(([f]) => !f.startsWith(".")).map(([, x]) => x.hash);      // (a big board as it is now is the newest version's too)
  assert.ok(old.length >= 3, `old versions are in the bucket: ${old.length}`);
  assert.deepEqual(asked.filter((f) => old.some(([rel, x]) => !now.includes(x.hash) && (f === rel || f.includes(x.hash)))), [], "none came down");
  assert.equal(Number(/"versions": ?(\d+)/.exec(said)?.[1]), (await ann.call("GET", `/api/artifacts/${id}/versions`)).body.length, said.slice(0, 200));
  if (kind === "design") assert.match(said, /"changedSince": ?"nothing"/);
});
