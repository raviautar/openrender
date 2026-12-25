// The hosted site: a deck's PowerPoint come back while he changed the deck too, over instances: 40 random slides (300 with FULL=1)
// (test/fixtures/deck-two.mjs: from PowerPoint, from another app, onto an export from before places were kept) made on
// one instance, her file brought in on Your renders of a second, read and taken on a third (the page's way), read again
// on a fourth. Judged from what she and he did alone: nothing dropped before he looks, nothing of his written over,
// nothing in the wrong line, what can't be taken still waits in the row. Made-up content (test/fake-supabase.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { hosted as setup } from "./fake-supabase.mjs";
import { deckTwo } from "./fixtures/deck-two.mjs";

test("hosted: a PowerPoint of random slides back while he changed the deck, over four instances: nothing dropped, nothing written over, what isn't sure still waits", { timeout: 600000 }, async (t) => {
  const w = setup(t), ann = w.person("ann");
  const hosts = { import: w.newHost(), look: w.newHost(), again: w.newHost() };
  const api = {
    call: (method, p, body, where) => ann.call(method, p, body, where ? hosts[where] : undefined),
    // it went out as a PowerPoint on some instance: what it said is in the row (pptx/back.json, as the export keeps it)
    async sent(id, json) { const row = w.row(id); row.content.files["pptx/back.json"] = JSON.stringify(json) + "\n"; row.rev += 1; },
  };
  // 40 slides in a normal run (each save writes the instance's folder); FULL=1 for 300
  const k = process.env.FULL ? 300 : 40;
  const r = await deckTwo(api, { seed: Number(process.env.DECK_SEED) || 2519, modes: [...Array(Math.round(k * 2 / 3)).fill("keyed"), ...Array(Math.round(k / 6)).fill("ids lost"), ...Array(k - Math.round(k * 2 / 3) - Math.round(k / 6)).fill("old")] });
  assert.deepEqual(r.bad.slice(0, 12), [], `${r.bad.length} wrong`);
  assert.ok(r.taken > k / 5 && r.waited > k / 2, JSON.stringify({ taken: r.taken, apart: r.apart, waited: r.waited }));
  // what stayed on the line is in the row: a fourth instance has it, all of it apart
  assert.ok(r.still.length > k / 10 && r.still.every((x) => x.edits.every((e) => e.apart)), JSON.stringify(r.still.slice(0, 2)));
});
