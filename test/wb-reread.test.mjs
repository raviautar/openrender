// The hosted site comes by every few seconds (viewer/artifact.js reread): a whiteboard reads its board again only once
// the render's updatedAt has moved on from the one it was last found up to date at, and a check put off by an edit in
// progress is made the next time (viewer/whiteboard.js refreshIfChanged).
import test from "node:test";
import assert from "node:assert/strict";
import { openBoard, theirs, shown, until, document } from "./wb-page.mjs";

const page = await openBoard({ v: 2, pages: [{ id: "p1", name: "Page 1" }], order: ["a"], items: { a: { kind: "sticky", page: "p1", x: 0, y: 0, w: 180, h: 180, text: "one" } } });
const real = globalThis.fetch;
let reads = 0;
globalThis.fetch = (url, o = {}) => { if (o.method !== "POST" && /\/board$/.test(String(url))) reads++; return real(url, o); };

test("the board is read again only when the render changed since, and not missed when an edit put it off", async () => {
  await until(() => shown()?.items?.a);
  await page.refreshIfChanged("t1");
  assert.equal(reads, 1, "the first time: is it up to date?");
  for (let i = 0; i < 5; i++) await page.refreshIfChanged("t1");
  assert.equal(reads, 1, "the same updatedAt: nothing read");
  theirs({ op: "item.add", id: "b", item: { kind: "sticky", page: "p1", x: 300, y: 0, w: 180, h: 180, text: "two" } });
  // typing in something: the check waits
  const input = document.createElement("input");
  Object.defineProperty(input, "tagName", { value: "INPUT" });
  document.activeElement = input;
  await page.refreshIfChanged("t2");
  assert.equal(reads, 1);
  document.activeElement = document.body;
  await page.refreshIfChanged("t2");
  await until(() => shown()?.items?.b);
  assert.ok(reads >= 2);
  const after = reads;
  await page.refreshIfChanged("t2");
  assert.equal(reads, after, "up to date at t2 now");
  // without an updatedAt (an agent at work, agent-live.js) it looks every time
  await page.refreshIfChanged();
  assert.equal(reads, after + 1);
  globalThis.fetch = real;
});
