// What an open page says once another account is signed in in another tab of the browser (viewer/artifact.js reloadMeta).
// artifact.js starts a whole page when imported: its own text is run here.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

test("another account signed in in another tab: the page says whose, not that the render was deleted, and goes on when the first is back", async () => {
  const src = fs.readFileSync(new URL("../viewer/artifact.js", import.meta.url), "utf8");
  const at = src.indexOf("let otherAccount = false;"), text = src.slice(at, src.indexOf("\n}\n", at) + 3);
  const said = [], gone = { hidden: true };
  let who = { id: "ann", email: "ann@example.com" }, there = true;
  const api = { get: async () => { if (who?.id === "ann" && there) return { title: "Plan" }; throw new Error(who ? "no artifact x1" : "You're signed out."); } };
  const make = (OPENED_AS) => new Function("A", "id", "api", "$", "renderBar", "showGone", "fetch", "HOSTED", "page", "OPENED_AS", "nameAt", "withName", `${text}\nreturn reloadMeta;`)(
    {}, "x1", api, () => gone, () => {}, (...a) => { said.push(a); gone.hidden = false; }, async () => new Response(JSON.stringify(who ? { hosted: true, user: who } : { error: "signed out" }), { status: who ? 200 : 401 }), true, { deleting: false }, OPENED_AS, "", (_url, x) => x);
  const read = make(who);
  who = null;
  await read();
  assert.deepEqual(said, [], "signed out: nothing is said to be gone");
  who = { id: "bo", email: "bo@example.com" };
  await read();
  await read();
  assert.equal(said.length, 1, "said once");
  assert.equal(said[0][0], "Another account is signed in");
  assert.match(said[0][1], /open as ann@example\.com.*signed in as bo@example\.com/);
  assert.ok(!said[0][2], "no Bring it back");
  who = { id: "ann", email: "ann@example.com" };
  await read();
  assert.equal(gone.hidden, true, "the page goes on");
  there = false;
  await read();
  assert.equal(said[1][0], "This render was deleted");
  assert.equal(said[1][2], true);
});
