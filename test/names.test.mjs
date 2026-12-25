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

test("a name that still waits when the page is closed is there at the next visit, with the one before it; one that got in isn't", async () => {
  const kept = new Map(), was = globalThis.localStorage;
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  try {
    await names.nameLeft("/a/9", () => assert.fail("nothing was left"));      // (its part is in)
    answers = ["away", "away"]; sent = [];
    names.saveName("/a/9", { title: "Autumn" }, { was: "Summer" });
    await tick();
    assert.equal(kept.size, 1);
    const [k, v] = [...kept][0];
    kept.clear(); kept.set(`${k}-gone`, v);      // (that window is closed)
    const left = [];
    await names.nameLeft("/a/8", (x) => { left.push(x); });
    await names.nameLeft("/a/9", (x) => { left.push(x); });
    await names.nameLeft("/a/9", (x) => { left.push(x); });
    assert.deepEqual(left, [{ title: "Autumn", was: "Summer" }], "for its own render, once");
    answers = ["away", "away"];
    names.saveName("/a/6", { title: "Autumn" }, { was: "Summer" });
    await tick();
    names.saveName("/a/6", { title: "Winter" }, { was: "Autumn" });
    await tick();
    assert.deepEqual([...kept].filter(([k]) => /a\/6/.test(k)).map(([, v]) => JSON.parse(v).value).pop(), { title: "Winter", was: "Summer" }, "named twice meanwhile: the server still has the first");
    answers = ["away", "ok"];
    const saving = names.saveName("/a/7", { title: "Spring" }, { was: "Summer" });
    await tick();
    assert.equal([...kept.keys()].filter((x) => /a\/7/.test(x)).length, 1);
    await tryNow();
    await saving;
    assert.equal([...kept.keys()].filter((x) => /a\/7/.test(x)).length, 0, "saved: nothing is kept");
  } finally { globalThis.localStorage = was; }
});
