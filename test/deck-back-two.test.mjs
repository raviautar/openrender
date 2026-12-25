// A deck's PowerPoint come back while he changed the deck too: 80 random slides (400 with FULL=1), the whole way through a computer's
// OpenRender (test/fixtures/deck-two.mjs): nothing she changed is dropped before he looks, Take it never writes over
// his words or changes a line nobody changed, and what can't be taken says so. Made-up words.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { deckTwo } from "./fixtures/deck-two.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

test("a PowerPoint of random slides (400 with FULL=1) back while he changed the deck: nothing dropped, nothing written over, nothing in the wrong line", { timeout: 600000 }, async () => {
  const api = {
    async call(method, p, body) {
      const bytes = Buffer.isBuffer(body);
      const r = await fetch(S.url + p, { method, headers: body == null ? {} : { "content-type": bytes ? "application/octet-stream" : "application/json" }, body: body == null ? undefined : bytes ? body : JSON.stringify(body) });
      const t = await r.text();
      let j = t; try { j = JSON.parse(t); } catch {}
      return { status: r.status, body: j };
    },
    async sent(id, json) { const f = path.join(S.app.store.rootOf(id), "pptx/back.json"); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(json) + "\n"); },
  };
  // 80 slides in a normal run; FULL=1 for 400
  const k = process.env.FULL ? 400 : 80;
  const r = await deckTwo(api, { seed: Number(process.env.DECK_SEED) || 2026, modes: [...Array(k * 5 / 8).fill("keyed"), ...Array(k * 3 / 16).fill("ids lost"), ...Array(k * 3 / 16).fill("old")] });
  assert.deepEqual(r.bad.slice(0, 12), [], `${r.bad.length} wrong`);
  assert.ok(r.taken > k / 3 && r.waited > k * 3 / 4, JSON.stringify({ taken: r.taken, apart: r.apart, waited: r.waited }));
  if (process.env.DECK_FUZZ_SAY) console.log(JSON.stringify({ taken: r.taken, apart: r.apart, waited: r.waited, still: r.still.length }));
});
