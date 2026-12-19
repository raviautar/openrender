// A computer's clock set back (a flat battery, a wrong time zone fixed): what is edited after it is a version of its own,
// in every kind of render, not part of the last one for as long as that one lies ahead.
import test from "node:test";
import assert from "node:assert/strict";
import { createApp } from "../lib/http.mjs";
import { ROOT, tempDirs } from "./helpers.mjs";

const YEAR = 365 * 24 * 3600 * 1000;
test("an edit made after the clock went back starts a version", async () => {
  const dirs = tempDirs(), realNow = Date.now, RealDate = Date;
  let off = 0;
  globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(realNow() + off); } static now() { return realNow() + off; } };
  const app = createApp({ root: ROOT, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, watch: false });
  await new Promise((r) => app.server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${app.server.address().port}/api/artifacts`;
  const call = async (p, body, method = body ? "POST" : "GET") => { const r = await fetch(base + p, { method, headers: { "content-type": "application/json", connection: "close" }, ...(body ? { body: JSON.stringify(body) } : {}) }); const j = await r.json(); assert.ok(r.ok, `${p}: ${JSON.stringify(j)}`); return j; };
  const edits = {
    sheet: (id, n) => call(`/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [[n]] }] }),
    design: (id, n) => call(`/${id}/canvas/ops`, { ops: [{ op: "note.add", id: `n${n}`, note: { text: String(n), x: n, y: 0 } }] }),
  };
  try {
    for (const type of ["sheet", "design"]) {
      const { id } = await call("", { type, title: "T" });
      const count = async () => { const j = await call(`/${id}/${type === "sheet" ? "sheet/" : ""}versions`); return (j.versions || j).length; };
      off = 0;
      await edits[type](id, 1);
      const before = await count();
      off = -YEAR;
      await edits[type](id, 2);
      assert.equal(await count(), before + 1, type);
      await edits[type](id, 3);
      assert.equal(await count(), before + 1, `${type}: and the next one goes with it`);
    }
  } finally { globalThis.Date = RealDate; app.server.closeAllConnections?.(); await app.close(); dirs.cleanup(); }
});
