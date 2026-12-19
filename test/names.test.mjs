// A name typed while the server can't be reached (viewer/names.js): kept, shown and sent again until it is in.
import { test, before } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

let names, answers = [], sent = [];
before(async () => {
  const { document } = makeWindow();
  globalThis.document = document;
  const timer = setTimeout;
  globalThis.setTimeout = (fn, ms, ...a) => { const t = timer(fn, ms, ...a); if (ms > 600) t.unref(); return t; };
  globalThis.fetch = async (url, o) => {
    const body = JSON.parse(o.body), a = answers.shift();
    sent.push(Object.values(body)[0]);
    if (a === "away") throw new TypeError("Failed to fetch");
    return { ok: !a?.status, status: a?.status || 200, statusText: "", json: async () => (a?.status ? { error: a.error } : { id: "x", ...body }) };
  };
  names = await import("../viewer/names.js");
});
const toasts = () => document.querySelectorAll(".toast").map((t) => t.textContent);
const tick = () => new Promise((r) => setTimeout(r, 5));
const tryNow = async () => { const b = document.querySelector(".toast button"); b.dispatchEvent({ type: "click" }); await tick(); };

test("a name the server can't be told of waits, is laid over what is read, and goes in when it is back", async () => {
  answers = ["away", { status: 502, error: "bad gateway" }, "ok"]; sent = [];
  const saving = names.saveName("/a/1", { title: "New" });
  await tick();
  assert.deepEqual(names.withName("/a/1", { id: 1, title: "Old" }), { id: 1, title: "New" });
  assert.deepEqual(names.withName("/a/2", { title: "Other" }), { title: "Other" });
  assert.match(toasts()[0], /can't be reached\. Your changes are kept here/);
  await tryNow();
  await tryNow();
  assert.deepEqual(await saving, { id: "x", title: "New" });
  assert.deepEqual(sent, ["New", "New", "New"]);
  assert.deepEqual(names.withName("/a/1", { title: "Since" }), { title: "Since" });
});

test("a newer name takes its place; a no is thrown, and so is a name for what is gone", async () => {
  answers = ["away", "ok", "ok"]; sent = [];
  const one = names.saveName("/a/1", { title: "One" });
  await tick();
  const two = await names.saveName("/a/1", { title: "Two" });
  assert.equal(two.title, "Two");
  await tryNow();
  assert.equal(await one, null);
  assert.deepEqual(sent, ["One", "Two"]);
  for (const no of [{ status: 403, error: "it is read-only" }, { status: 404, error: "no artifact 1" }]) {
    answers = [no];
    await assert.rejects(names.saveName("/a/1", { title: "x" }), new RegExp(no.error));
    assert.deepEqual(names.withName("/a/1", { title: "Old" }), { title: "Old" });
  }
});
