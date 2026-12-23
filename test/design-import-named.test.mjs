// A design's .zip brought in next to the design it came from says it is the import: "(imported)" after the name inside
// it, "(imported 2)" the time after; a title asked for is kept as it is. On a computer and on the hosted site, where the
// host tells the app (it holds only the renders a request needs). Made-up names.
import { test } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../lib/zip.mjs";
import { startServer } from "./helpers.mjs";
import { hosted } from "./fake-supabase.mjs";

const source = (title) => zip([
  { name: "openrender.json", data: JSON.stringify({ openrender: 1, type: "design", title }) },
  { name: "project/canvas.json", data: JSON.stringify({ title, v: 1, pages: [{ id: "p1", name: "Page 1" }], boards: { "Home.dc.html": { page: "p1", x: 0, y: 0, w: 390, h: 844, title: "Home" } }, order: ["Home.dc.html"], notes: {}, noteOrder: [] }) },
  { name: "project/Home.dc.html", data: "<!doctype html><html><body><h1>Ride</h1></body></html>" },
]);

test("on a computer: next to the design of its name it is '(imported)', then '(imported 2)'; a title asked for stays", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const bring = async (q = "") => (await (await fetch(`${s.url}/api/artifacts/import?file=App%20screens.zip${q}`, { method: "POST", headers: { "content-type": "application/zip" }, body: source("Pedal bike app") })).json()).title;
    assert.equal(await bring(), "Pedal bike app", "nothing of that name yet");
    assert.equal(await bring(), "Pedal bike app (imported)");
    assert.equal(await bring(), "Pedal bike app (imported 2)");
    assert.equal(await bring("&title=Pedal%20bike%20app"), "Pedal bike app");
  } finally { await s.stop(); }
});

test("on the hosted site: the host finds the name among the person's renders with one small read, and the app says it", async (t) => {
  const H = hosted(t), me = H.person("ana");
  const first = await me.call("POST", "/api/artifacts/import?file=App%20screens.zip", source("Pedal bike app"));
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.equal(first.body.title, "Pedal bike app");
  // A fresh instance holds none of her renders, so only the host's read can tell.
  const again = await me.call("POST", "/api/artifacts/import?file=App%20screens.zip", source("Pedal bike app"), H.newHost());
  assert.equal(again.body.title, "Pedal bike app (imported)");
  // Somebody else's design of that name doesn't count.
  const bo = H.person("bo");
  assert.equal((await bo.call("POST", "/api/artifacts/import?file=x.zip", source("Pedal bike app"))).body.title, "Pedal bike app");
});
