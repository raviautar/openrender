// One person's artboard, exported by the site's own browser (a real Chrome here, skipped without one), while another
// person's work is on the same machine. The artboard's script knows everything but the secret: the other person's port and
// the render's id. What it got is in the picture: red when it read something, blue when it only got an answer, green for nothing.

import test from "node:test";
import assert from "node:assert/strict";
import zlib from "node:zlib";
import { hosted } from "./fake-supabase.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

const chrome = findBrowser();

// The colour of a PNG's first pixel: on the first row it stands as it is, whichever filter the row has.
function firstPixel(png) {
  const data = [];
  for (let p = 8; p < png.length;) { const n = png.readUInt32BE(p); if (png.toString("latin1", p + 4, p + 8) === "IDAT") data.push(png.subarray(p + 8, p + 8 + n)); p += 12 + n; }
  return [...zlib.inflateSync(Buffer.concat(data)).subarray(1, 4)];
}
const script = (port, doc) => `<!doctype html><html><body style="margin:0;background:#00ff00"><script>
const at = "http://127.0.0.1:${port}";
const show = (c) => { document.body.style.background = c; };
let read = false;
fetch(at + "/a/${doc}/files/doc/t1.md").then((r) => r.ok ? r.text() : "").then((t) => { if (t.includes("ZEBRAQUILT")) { read = true; show("#ff0000"); } }).catch(() => {});
fetch(at + "/api/artifacts/${doc}/doc/tabs/t1", { method: "POST", mode: "no-cors", headers: { "content-type": "text/plain" }, body: JSON.stringify({ markdown: "PLANTED" }) }).catch(() => {});
fetch(at + "/api/artifacts", { method: "POST", mode: "no-cors", headers: { "content-type": "text/plain" }, body: JSON.stringify({ type: "doc", title: "PLANTED" }) }).catch(() => {});
const i = new Image(); i.onload = () => { if (!read) show("#0000ff"); }; i.src = at + "/viewer/favicon.svg";
</script></body></html>`;

for (const cdp of [false, true]) test(`an artboard exported beside another person's work gets nothing of it${cdp ? ", with the browser driven over its pipe as on the site" : ""}`, { skip: chrome ? false : "no Chrome here" }, async (t) => {
  const was = process.env.OPENRENDER_BROWSER_CDP;
  if (cdp) process.env.OPENRENDER_BROWSER_CDP = "1"; else delete process.env.OPENRENDER_BROWSER_CDP;
  t.after(() => { if (was == null) delete process.env.OPENRENDER_BROWSER_CDP; else process.env.OPENRENDER_BROWSER_CDP = was; });
  const w = hosted(t), ann = w.person("ann"), bob = w.person("bob"), h = w.newHost({ browser: { path: chrome, ready: async () => chrome } });
  const doc = (await ann.call("POST", "/api/artifacts", { type: "doc", title: "Hers" }, h)).body.id;
  const tab = (await ann.call("GET", `/api/artifacts/${doc}/doc/tabs/t1`, null, h)).body;
  assert.equal((await ann.call("PUT", `/api/artifacts/${doc}/doc/tabs/t1`, { markdown: "ZEBRAQUILT", base: tab.hash }, h)).status, 200);
  const port = h.people.get("ann").app.server.address().port;
  const own = (await bob.call("POST", "/api/artifacts", { type: "design", title: "Mine" }, h)).body.id;
  const shot = async (file, html) => {
    const r = await bob.call("POST", `/api/artifacts/${own}/canvas/ops`, { ops: [{ op: "board.add", file, entry: { x: 0, y: 0, w: 200, h: 100, title: file }, html }] }, h);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    const png = await h.handle({ method: "POST", url: `/api/artifacts/${own}/export`, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify({ board: file })) }, bob.ctx);
    assert.equal(png.status, 200, String(png.body).slice(0, 200));
    return firstPixel(png.body);
  };
  // The export itself works, scripts and all: without this a green picture would say nothing.
  assert.deepEqual(await shot("Works.dc.html", `<!doctype html><html><body style="margin:0;background:#00ff00"><script>fetch("/viewer/favicon.svg").then((r) => { if (r.ok) document.body.style.background = "#123456"; })</script></body></html>`), [0x12, 0x34, 0x56]);
  assert.deepEqual(await shot("Asks.dc.html", script(port, doc)), [0, 255, 0], "red: it read her doc, blue: her server answered it");
  const list = (await ann.call("GET", "/api/artifacts", null, h)).body;
  assert.deepEqual(list.map((a) => a.title), ["Hers"], "nothing was planted");
  assert.equal((await ann.call("GET", `/api/artifacts/${doc}/doc/tabs/t1`, null, h)).body.markdown.trim(), "ZEBRAQUILT");
});

test("one board as a PDF its own size, on the site, with the browser driven over its pipe", { skip: chrome ? false : "no Chrome here" }, async (t) => {
  const was = process.env.OPENRENDER_BROWSER_CDP;
  process.env.OPENRENDER_BROWSER_CDP = "1";
  t.after(() => { if (was == null) delete process.env.OPENRENDER_BROWSER_CDP; else process.env.OPENRENDER_BROWSER_CDP = was; });
  const w = hosted(t), bob = w.person("bob"), h = w.newHost({ browser: { path: chrome, ready: async () => chrome } });
  const own = (await bob.call("POST", "/api/artifacts", { type: "design", title: "Fair" }, h)).body.id;
  const html = `<!doctype html><html><body style="margin:0;background:#123456;color:#fff;font:48px Georgia">Bring a plate</body></html>`;
  assert.equal((await bob.call("POST", `/api/artifacts/${own}/canvas/ops`, { ops: [{ op: "board.add", file: "Flyer.dc.html", entry: { x: 0, y: 0, w: 560, h: 794, title: "Flyer" }, html }] }, h)).status, 200);
  const r = await h.handle({ method: "GET", url: `/api/artifacts/${own}/export?format=pdf&board=Flyer.dc.html`, headers: {}, body: Buffer.alloc(0) }, bob.ctx);
  assert.equal(r.status, 200, String(r.body).slice(0, 200));
  const pdf = Buffer.from(r.body).toString("latin1"), box = /^\s*\[([^\]]+)\]/.exec(pdf.split("/MediaBox").pop())[1].trim().split(/\s+/).map(Number);
  assert.equal(new Set([...pdf.matchAll(/(\d+) 0 obj\s*<<\s*\/Type\s*\/Page[^s]/g)].map((m) => m[1])).size, 1);
  assert.ok(Math.abs(box[2] - 420) < 1.5 && Math.abs(box[3] - 595.5) < 1.5, String(box));
  assert.match(pdf, /\/FontFile/);
});

test("a sheet as PDF on the site: made by the function with the browser (next.config.ts sends it there)", { skip: chrome ? false : "no Chrome here" }, async (t) => {
  const was = process.env.OPENRENDER_BROWSER_CDP;
  process.env.OPENRENDER_BROWSER_CDP = "1";
  t.after(() => { if (was == null) delete process.env.OPENRENDER_BROWSER_CDP; else process.env.OPENRENDER_BROWSER_CDP = was; });
  const w = hosted(t), bob = w.person("bob"), h = w.newHost({ browser: { path: chrome, ready: async () => chrome } });
  const id = (await bob.call("POST", "/api/artifacts", { type: "sheet", title: "Stall costs" }, h)).body.id;
  assert.equal((await bob.call("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Item", "Cost"], ["Cakes", 12], ["Tea", 5]] }] }, h)).status, 200);
  const r = await h.handle({ method: "GET", url: `/api/artifacts/${id}/sheet/export?format=pdf`, headers: {}, body: Buffer.alloc(0) }, bob.ctx);
  assert.equal(r.status, 200, String(r.body).slice(0, 200));
  assert.equal(Buffer.from(r.body).subarray(0, 5).toString(), "%PDF-");
});
