// Deleting for good in the local Trash, which can't be undone: exactly the renders the question named (one restored, or
// restored and deleted again, or deleted while the question is open, stays), and after it the page says what is gone and
// what is still there, read from the Trash again, also when an answer is lost or fails.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { openHome, until, button } from "./home-harness.mjs";

let P;
const NAMES = ["One", "Two", "Three", "Four", "Five", "Six"];
before(async () => {
  globalThis.OA_LEAVING_MS = 0;      // (deleted for good at once: the few seconds of Undo are in trash-empty-undo-browser)
  P = await openHome("/trash", async (call) => {
    const made = [];
    for (const t of NAMES) { const a = await call("POST", "/api/artifacts", { type: "doc", title: t }); await call("DELETE", `/api/artifacts/${a.id}`); made.push(a); }
    return made;
  });
  await until(() => P.titles().length === NAMES.length, "the Trash");
});
after(() => P.stop());

const id = (t) => P.W.made.find((a) => a.title === t).id;
const trashIdOf = async (t) => (await P.call("GET", "/api/trash")).find((x) => x.id === id(t))?.trashId;
const lastToast = () => P.$$(".toast").pop()?.textContent || "";
const fire = () => P.W.es.forEach((x) => x.onmessage?.({ data: JSON.stringify({ type: "changed" }) }));

test("Empty trash deletes only what the question named: restored, restored and deleted again, or new ones stay", async () => {
  P.click(P.$("#empty-trash"));
  const d = P.$("dialog.oa-dialog");
  assert.match(d.textContent, /All 6 renders in it/);
  // While the question is open, another tab or an agent:
  await P.call("POST", `/api/trash/${await trashIdOf("One")}/restore`);                 // restores One
  await P.call("POST", `/api/trash/${await trashIdOf("Two")}/restore`);                 // restores Two...
  await new Promise((r) => setTimeout(r, 5));
  await P.call("DELETE", `/api/artifacts/${id("Two")}`);                                // ...and deletes it again
  const late = await P.call("POST", "/api/artifacts", { type: "doc", title: "Late" });
  await P.call("DELETE", `/api/artifacts/${late.id}`);                                  // a new one in the Trash
  fire();                                                                                // the page hears of it
  await new Promise((r) => setTimeout(r, 300));
  P.click(button(d, "Delete all 6"));
  await until(() => /for good|Nothing/.test(lastToast()), "the toast");
  const left = (await P.call("GET", "/api/trash")).map((x) => x.title).sort();
  assert.deepEqual(left, ["Late", "Two"], "the one deleted again and the new one stay");
  assert.ok((await P.call("GET", "/api/artifacts")).some((a) => a.id === id("One")), "the restored one is with the renders");
  assert.equal(lastToast(), "Deleted 4 renders for good. “One” was restored somewhere else meanwhile. 2 renders put in the Trash meanwhile stay.");
});

test("a failure halfway: what went is said as gone, what's still there by name; a lost answer of one that went counts as gone", async () => {
  for (const t of ["Alpha", "Bravo", "Charlie"]) { const a = await P.call("POST", "/api/artifacts", { type: "doc", title: t }); await P.call("DELETE", `/api/artifacts/${a.id}`); P.W.made.push(a); }
  fire();
  await until(() => P.titles().length === 5, "the Trash");
  const [b, c] = [await trashIdOf("Bravo"), await trashIdOf("Charlie")];
  const real = globalThis.fetch;
  globalThis.fetch = async (u, o) => {
    if (o?.method === "DELETE" && String(u).includes(b)) throw new TypeError("Failed to fetch");                 // never reached the server
    if (o?.method === "DELETE" && String(u).includes(c)) { await real(u, o); throw new TypeError("Failed to fetch"); } // went, answer lost
    return real(u, o);
  };
  try {
    for (const t of ["Alpha", "Bravo", "Charlie"]) P.click(P.$$("#results .pick").find((x) => x.getAttribute("aria-label") === `Select ${t}`));
    P.click(button(P.$("#pick-bar"), "Delete for good"));
    P.click(button(P.$("dialog.oa-dialog"), "Delete 3 for good"));
    await until(() => /still in the Trash/.test(lastToast()), "the toast");
  } finally { globalThis.fetch = real; }
  assert.equal(lastToast(), "Deleted 2 renders for good. “Bravo” is still in the Trash (OpenRender can't be reached).");
  assert.deepEqual((await P.call("GET", "/api/trash")).map((x) => x.title).sort(), ["Bravo", "Late", "Two"]);
  assert.ok(P.titles().includes("Bravo") && !P.titles().includes("Charlie"), "the page shows what's true");
});

test("on disk it leaves the Trash in one step: a half-removed one is never listed, and the next purge clears it", async () => {
  const trash = path.join(P.S.dataDir, "trash");
  assert.ok(fs.existsSync(trash), "the server's Trash folder");
  const stray = path.join(trash, ".going-Stray-1797984104039");
  fs.mkdirSync(stray, { recursive: true });
  fs.writeFileSync(path.join(stray, "artifact.json"), JSON.stringify({ id: "Stray", type: "doc", title: "Half gone" }));
  assert.ok(!(await P.call("GET", "/api/trash")).some((x) => x.title === "Half gone"));
  await P.call("DELETE", `/api/trash/${await trashIdOf("Two")}`);
  assert.ok(!fs.existsSync(stray), "swept by the next purge");
});
