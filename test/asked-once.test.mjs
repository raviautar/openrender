// A file imported again because no answer came (viewer/design-files.js, asked-once.js): the same request, not a second one.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";

const kept = new Map(), sent = [];
globalThis.document = makeWindow().document;
globalThis.window = { addEventListener() {}, removeEventListener() {} };
globalThis.location = { href: "/", pathname: "/", origin: "http://x", hash: "", search: "" };
globalThis.sessionStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k) };
let answer = null;
const real = globalThis.fetch;
globalThis.fetch = async (u) => { sent.push(new URL(u, "http://x").searchParams); return answer(); };
after(() => setTimeout(() => process.exit(), 50));       // the toasts' own clocks

test("no answer: it says the file may be in, and the next try is the same request; refused or done, the one after is new", async () => {
  const { importFile } = await import("../viewer/design-files.js");
  const said = () => document.querySelectorAll(".toast").map((t) => t.textContent).join("\n"), file = { name: "Plan.pptx", size: 10, lastModified: 5, type: "" };
  answer = () => { throw new TypeError("Failed to fetch"); };
  await importFile(file, { folder: "f1" });
  assert.match(said(), /it isn't made twice/);
  answer = () => new Response("{}", { status: 502 });
  await importFile(file);
  answer = () => new Response(JSON.stringify({ url: "/a/n", skipped: [] }), { status: 201 });
  await importFile(file);
  assert.equal(location.href, "/a/n");
  answer = () => new Response(JSON.stringify({ error: "Can't read this file" }), { status: 400 });
  await importFile(file);
  await importFile(file);
  const mids = sent.map((q) => q.get("mid"));
  assert.deepEqual([mids[0] === mids[1], mids[1] === mids[2], mids[2] === mids[3], mids[3] === mids[4]], [true, true, false, false]);
  assert.equal(sent[0].get("folder"), "f1");
});

test("New and Duplicate whose answer was lost make one when done again; answered, the next makes another", async () => {
  const { api } = await import("../viewer/ui.js"), s = await startServer({ watch: false, browser: null }), was = globalThis.fetch;
  let lose = true;
  globalThis.fetch = async (u, o = {}) => { const r = await real(new URL(u, s.url), { ...o, headers: { ...o.headers, connection: "close" } }); if (lose && o.method === "POST") { await r.arrayBuffer(); throw new TypeError("Failed to fetch"); } return r; };
  const twice = async (make) => { lose = true; await assert.rejects(make()); lose = false; return make(); };
  try {
    const n = async () => (await api.list()).length, start = await n();
    const doc = await twice(() => api.create("doc"));
    assert.equal(await n(), start + 1);
    assert.notEqual((await api.create("doc")).id, doc.id);
    const copy = await twice(() => api.duplicate(doc.id));
    assert.equal(copy.title, `${doc.title} (copy)`);
    assert.equal(await n(), start + 3);
    // The original was changed since the copy whose answer was lost: that one isn't what is asked for now.
    lose = true;
    await assert.rejects(api.duplicate(doc.id));
    lose = false;
    await new Promise((r) => setTimeout(r, 5));
    await api.patch(doc.id, { title: "Changed" });
    assert.equal((await api.duplicate(doc.id)).title, "Changed (copy)");
  } finally { globalThis.fetch = was; await s.stop(); }
});
