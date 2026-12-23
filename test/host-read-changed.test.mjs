// The hosted site: a page following others' changes reads only the changed cells when this instance saw every write since
// its last read, and the whole tab when another instance wrote meanwhile or this one is new. Either way what the page
// then holds is what a whole read gives.
import test from "node:test";
import assert from "node:assert/strict";

const { hosted } = await import("./fake-supabase.mjs");
const good = (r, what) => { assert.ok(r.status < 300, `${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`); return r.body; };
const patched = (S, cells) => { const C = { ...S.cells }; for (const [a, c] of Object.entries(cells)) { if (c) C[a] = c; else delete C[a]; } return { ...S, cells: C }; };

test("hosted: changed cells from the instance that saw the writes, the whole tab from one that didn't, and the page holds what the server has", async (t) => {
  const w = hosted(t), a = w.person("ann"), id = await a.make("sheet", "Orders"), at = `/api/artifacts/${id}/sheet`, one = w.host(), two = w.newHost();
  good(await a.call("POST", `${at}/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Order", "Qty"], ...Array.from({ length: 300 }, (_, i) => [`O-${i + 1}`, i])] }] }), "filled");
  let page = good(await a.call("GET", at), "opened");
  // what a page does: read since its last read, take in what came, and check against a whole read
  const follow = async (host, what) => {
    const d = good(await a.call("GET", `${at}?since=${page.seq}&sheets=s1&cells=1`, null, host), what);
    const S = d.delta ? patched(page.sheets.s1, d.cells.s1 || {}) : d.sheets.s1;
    const whole = good(await a.call("GET", at, null, host), what + ", whole");
    assert.deepEqual(S.cells, whole.sheets.s1.cells, what);
    page = { ...whole, sheets: { s1: S } };
    return d.delta === true;
  };
  good(await a.call("POST", `${at}/ops`, { ops: [{ op: "cells.set", at: "B7", values: [[700]] }] }), "a cell");
  assert.equal(await follow(one, "the same instance"), true);
  good(await a.call("POST", `${at}/ops`, { ops: [{ op: "cells.set", at: "B8", values: [[800]] }] }, two), "on the other instance");
  assert.equal(await follow(one, "after the other instance wrote"), false);
  good(await a.call("POST", `${at}/ops`, { ops: [{ op: "cells.clear", range: "B9" }] }, two), "cleared there");
  assert.equal(await follow(two, "the other instance, which saw every write since the page's read"), true);
  good(await a.call("POST", `${at}/ops`, { ops: [{ op: "cells.set", at: "B10", values: [["ten"]] }] }, two), "again there");
  assert.equal(await follow(two, "the other instance, its own writes only"), true);
  const three = w.newHost();
  good(await a.call("POST", `${at}/ops`, { ops: [{ op: "cells.set", at: "B11", values: [[11]] }] }), "a cell");
  assert.equal(await follow(three, "a new instance"), false);
});
