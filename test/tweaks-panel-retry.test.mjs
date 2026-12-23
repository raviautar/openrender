// The Tweaks panel of a design (viewer/panel.js) when the site couldn't answer just now (a 502 or 503 on a hosted
// site's first open): it asks again a little later and shows the design's tweaks, instead of saying it has none.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { openDesign, until } from "./deck-page.mjs";

let s = null, page = null, asked = 0;
const $ = (q) => page.document.querySelector(q);
const call = async (method, url, body) => { const r = await fetch(s.url + url, { method, headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) }), j = await r.json(); assert.ok(r.ok, JSON.stringify(j)); return j; };

before(async () => {
  s = await startServer({ watch: false });
  const { id } = await call("POST", "/api/artifacts", { type: "design", title: "T" });
  await call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: [{ op: "board.add", file: "A.dc.html", entry: { x: 0, y: 0, w: 400, h: 300, title: "First" }, html: "<!doctype html><p>Hi</p>" }] });
  await call("PUT", `/api/artifacts/${id}/tweaks`, { tweaks: [{ id: "accent", type: "color", value: "#2f6bff" }] });
  // The first ask for the tweaks: the site can't answer.
  page = await openDesign(s.url, id, { net: (req) => (/\/tweaks$/.test(req.url) && req.method === "GET" && asked++ === 0 ? "broken" : "up") });
  const { initPanel } = await import("../viewer/panel.js");
  page.in(() => initPanel({ kind: "design", D: page.D }, {}));
  await page.in(() => page.click($("#panel-btn")));
  await page.in(() => page.click($('[data-tab="tweaks"]')));
});
after(async () => { await s.stop(); setTimeout(() => process.exit(), 50); });

test("after a 503 the panel asks again and shows the tweaks; it never says there are none", async () => {
  const said = [];
  await until(() => { said.push($("#sp-body")?.textContent || ""); return $(".sp-tweaks"); }, "the tweaks", 8000);
  assert.ok(asked >= 2, `asked again (${asked})`);
  assert.ok(!said.some((t) => /No tweaks yet/.test(t)), "never said it had none");
});
