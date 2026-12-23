// During a release a new page can talk to the server of the release before, which doesn't know the growing step
// (ranges.grow) and grows the ranges inside the write itself. The row typed is saved all the same, nothing says it
// wasn't, and the page ends up with what the server has.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, type, until, sleep, net } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

let p;
after(async () => { await p?.stop(); setTimeout(() => process.exit(), 50); });
const FRUIT = [["Item", "Qty"], ["Apples", 10], ["Pears", 20], ["Plums", 30], ["Figs", 40]];
const toasts = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent);

test("a row typed under the data against the server before: saved, nothing said against it, and the page holds what the server has", async () => {
  p = await openSheet([{ op: "cells.set", at: "A1", values: FRUIT }, { op: "cells.set", at: "E1", values: [["=SUM(B2:B5)"]] }]);
  const G = hooks.X.G, refusedSeen = [];
  // the server before: grow: false means nothing to it, and ranges.grow is an op it doesn't know
  net.gate = (url, o, go) => {
    if (!/\/sheet\/ops$/.test(url) || o.method !== "POST") return go();
    const body = JSON.parse(o.body);
    if (body.ops.some((x) => x.op === "ranges.grow")) {
      refusedSeen.push(body.ops.map((x) => x.op));
      return Promise.resolve(new Response(JSON.stringify({ error: 'unknown op "ranges.grow"; the ops are cells.set, cells.put' }), { status: 400, headers: { "content-type": "application/json" } }));
    }
    body.ops = body.ops.map(({ grow, ...x }) => x);
    return p.post(url, body).then((j) => new Response(JSON.stringify(j), { status: j.error ? 400 : 200, headers: { "content-type": "application/json" } }));
  };
  type("A6", "Kiwis");
  type("B6", "50");
  await sleep(300);
  await until(async () => { const c = await p.cells(); return c.A6 === "Kiwis" && c.B6 === 50; });
  await until(() => !G.model.sheets.s1 || G.model.sheets.s1.cells.E1?.f === "=SUM(B2:B6)");
  const c = await p.cells();
  assert.deepEqual([c.A6, c.B6, c.E1], ["Kiwis", 50, "=SUM(B2:B6)"], "the row and the growing, as the server before made it");
  assert.ok(refusedSeen.length > 0, "the page did send its growing step");
  assert.deepEqual(toasts().filter((t) => /Not saved/.test(t)), []);
  assert.equal(G.engine.value("s1", 0, 4), 150);
  net.gate = null;
});
