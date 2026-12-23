// Picking several renders on the hosted site's Your renders and Trash: the plain rules the pages use, and the one route
// per render each batch calls (no new route, no change to the database).

import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { pickToggle, pickRange, eachOf, postFor, said, many } from "../site/app/(app)/renders/picks.mjs";

test("hosted picks: toggle, a range either way from the last one picked, none from a gone one", () => {
  const order = ["a", "b", "c", "d", "e"];
  assert.deepEqual(pickToggle([], "b"), ["b"]);
  assert.deepEqual(pickToggle(["b", "c"], "b"), ["c"]);
  assert.deepEqual(pickRange(["d"], order, "d", "b").sort(), ["b", "c", "d"]);
  assert.deepEqual(pickRange(["a"], order, "a", "c"), ["a", "b", "c"]);
  assert.deepEqual(pickRange([], order, "zz", "c"), ["c"]);
  assert.deepEqual(pickRange(["a"], order, "a", "zz"), ["a"]);
});

test("hosted batch: each render through its own route, a few at a time; one that fails or is gone doesn't stop the rest", async () => {
  const asked = [];
  let open = 0, most = 0;
  const fake = async (u, o) => {
    asked.push([o.method, u, o.headers.accept]);
    open++; most = Math.max(most, open);
    await new Promise((r) => setTimeout(r, 5));
    open--;
    if (u.includes("/r3/")) return { ok: false, status: 404, json: async () => ({}) };
    if (u.includes("/r4/")) return { ok: false, status: 400, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
  const ids = ["r1", "r2", "r3", "r4", "r5", "r6"];
  const r = await eachOf(ids, (id) => postFor(id, "purge", fake));
  assert.deepEqual(r.done.map((x) => x.item), ["r1", "r2", "r5", "r6"]);
  assert.equal(r.failed.length, 2);
  assert.ok(r.failed.find((x) => x.item === "r3").error.gone, "a 404 says it was already gone");
  assert.ok(most <= 4, `at most 4 at once (${most})`);
  assert.ok(asked.every(([m, u, a]) => m === "POST" && /^\/api\/renders\/r\d\/purge$/.test(u) && a === "application/json"));
  assert.equal(said("Deleted", r, " for good").text, "Deleted 4 of 6 for good. 2 weren't: it was put back in the Trash or restored meanwhile.");
  assert.equal(said("Restored", { done: [{}, {}], failed: [] }).text, "Restored 2 renders.");
  assert.equal(many(1), "1 render");
});

test("hosted pages: Your renders and the Trash use the routes there are, ask once before anything goes for good, and need no new table", () => {
  const read = (p) => fs.readFileSync(path.join(ROOT, "site", "app", "(app)", p), "utf8");
  const list = read("renders/renders-list.tsx"), trash = read("trash/trash-list.tsx");
  assert.match(list, /postFor\(x\.id, "delete"\)/);
  assert.match(list, /postFor\(x\.id, "restore"\)/);
  assert.match(list, /label: "Select", run: \(\) => picks\.add\(r\.id\)/);
  assert.match(trash, /Restore all/);
  assert.match(trash, /sure=\{`Sure\? Delete all \$\{items\.length\} for good`\}/);
  assert.match(trash, /sure=\{`Sure\? Delete \$\{many\(picks\.size\)\} for good`\}/);
  assert.ok(!/fetch\([^)]*\/api\/renders\/(bulk|many)/.test(list + trash), "no batch route");
  // The Trash reads itself again after a batch from /api/trash, which host.mjs answers: the site needs its route.
  assert.match(trash, /fetch\("\/api\/trash"\)/);
  assert.match(fs.readFileSync(path.join(ROOT, "site", "app", "api", "trash", "[[...path]]", "route.ts"), "utf8"), /export const GET = serve/);
});
