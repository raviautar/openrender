// A board's small picture is of what the board shows, never of the white before it: a board draws in a frame in a process
// of its own, whose page can come late and which draws in its own time (lib/cdp.mjs framesTime, lib/thumbs.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { captureIn, openCdp } from "../lib/cdp.mjs";
import { pixels } from "../lib/png.mjs";

const chrome = findBrowser({ PATH: process.env.PATH }), skip = !chrome && "no Chrome here";

test("a frame of its own: its page comes late, holds another frame and draws after three seconds; the picture has it all", { skip }, async () => {
  const late = (body) => `<body style="margin:0;background:#f00"><script>setTimeout(() => { document.body.style.background = "#0a0"; }, 3000)</script>${body}`;
  const srv = http.createServer((q, r) => {
    r.setHeader("content-type", "text/html");
    if (q.url === "/") return r.end(`<body style="margin:0"><iframe sandbox="allow-scripts" src="/in" width="200" height="100" style="border:0;display:block"></iframe>`);
    setTimeout(() => r.end(late(q.url === "/in" ? `<iframe sandbox="allow-scripts" src="/deep" width="50" height="50" style="border:0;display:block;margin-left:150px"></iframe>` : "")), 350);
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-frame-"));
  const b = openCdp(chrome, ["--headless", "--disable-gpu", "--no-first-run", "--use-mock-keychain", `--user-data-dir=${dir}`]);
  try {
    for (let k = 0; k < 3; k++) {
      const p = pixels(await captureIn(b, { url: `http://127.0.0.1:${srv.address().port}/`, width: 200, height: 100, budget: 5000, frames: true, settle: 80, close: true }));
      const at = (x, y) => [...p.px.subarray((y * p.w + x) * 4, (y * p.w + x) * 4 + 3)];
      assert.deepEqual([at(20, 80), at(175, 25)], [[0, 170, 0], [0, 170, 0]], `picture ${k + 1}: the frame, and the one in it`);
    }
  } finally { b.close(); srv.close(); await new Promise((r) => setTimeout(r, 1200)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
});

test("the small pictures of twelve boards that draw their words after a second: none is white", { skip }, async () => {
  const was = process.env.OPENRENDER_BROWSER; process.env.OPENRENDER_BROWSER = chrome;
  const s = await startServer({ watch: false });
  try {
    const call = async (method, p, body) => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();
    const { id } = await call("POST", "/api/artifacts", { type: "design", title: "Twelve boards" }), n = 12;
    await call("POST", `/api/artifacts/${id}/canvas/ops`, { ops: Array.from({ length: n }, (_, i) => ({ op: "board.add", file: `b${i}.dc.html`, entry: { x: i * 1500, y: 0, w: 1280, h: 800, title: `Screen ${i}` }, html: `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc><div id="a"></div></x-dc><script>setTimeout(() => { document.body.innerHTML = "<h1>Words of board ${i}, drawn late, in large letters</h1>".repeat(14); }, 1000)</script></body></html>` })) });
    let j = {};
    for (const end = Date.now() + 60000; Date.now() < end && Object.keys(j.thumbs || {}).length < n; await new Promise((r) => setTimeout(r, 300))) j = await call("GET", `/api/artifacts/${id}/thumbs`);
    assert.equal(Object.keys(j.thumbs).length, n);
    const sizes = await Promise.all(Object.values(j.thumbs).map(async (u) => (await (await fetch(s.url + u)).arrayBuffer()).byteLength));
    assert.ok(Math.min(...sizes) > 6000, `each picture has its board's words: ${sizes.join(" ")}`);
  } finally { await s.stop(); if (was === undefined) delete process.env.OPENRENDER_BROWSER; else process.env.OPENRENDER_BROWSER = was; }
});
