// A page's small questions end by themselves when nobody answers (viewer/patience.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { patient } from "../viewer/patience.js";

const never = (url, o) => new Promise((_, no) => o?.signal?.addEventListener("abort", () => no(new Error("given up"))));
const outcome = (p) => Promise.race([p.then(() => "answered", (e) => e.message), new Promise((r) => setTimeout(() => r("waits"), 80))]);

test("a question nobody answers is given up, so it doesn't keep the page's next ones from going out", async () => {
  const fetch = patient(never, 20);
  for (const [url, o] of [["/a/x/files/project/home.dc.html", { cache: "no-store" }], ["/api/artifacts/x/thumbs"], ["/api/artifacts/x/selected", { method: "PUT", body: "{}" }], ["/api/artifacts/x/viewing", { method: "POST", body: "{}" }]]) assert.equal(await outcome(fetch(url, o)), "given up", url);
});

test("what is written, what takes its time and what has an end of its own are left to it", async () => {
  const fetch = patient(never, 20);
  for (const [url, o] of [["/api/artifacts/x/canvas/ops", { method: "POST", body: "{}" }], ["/api/artifacts/x/export?as=pdf"], ["/api/artifacts/x/word"], ["/api/artifacts/x/deck", { signal: new AbortController().signal }]]) assert.equal(await outcome(fetch(url, o)), "waits", url);
});

test("an answer that takes long to come down is read whole", async () => {
  const slow = async (url, o) => new Response(new ReadableStream({ async start(c) { for (const x of ["a", "b", "c"]) { await new Promise((r) => setTimeout(r, 25)); if (o.signal.aborted) return c.error(new Error("cut")); c.enqueue(new TextEncoder().encode(x)); } c.close(); } }));
  assert.equal(await (await patient(slow, 30)("/a/x/files/project/long.html")).text(), "abc");
});
