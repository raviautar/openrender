// Small pictures over the protocol (the hosted site's way, OPENRENDER_BROWSER_CDP=1; and here whenever the server found
// the browser itself; lib/thumbs.mjs): one browser kept running takes them all, each in a browser context of its own,
// instead of a browser started for every picture (a second or more and a burst of processes each time). Real Chrome.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

const chrome = findBrowser({ PATH: process.env.PATH });

const ENV = ["OPENRENDER_BROWSER_CDP", "OPENRENDER_BROWSER"];
async function threeBoards({ cdp, found }) {
  const was = Object.fromEntries(ENV.map((k) => [k, process.env[k]]));
  if (cdp) process.env.OPENRENDER_BROWSER_CDP = cdp; else delete process.env.OPENRENDER_BROWSER_CDP;
  // Chrome itself, behind a script that notes each start.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-warm-"));
  const log = path.join(dir, "starts.log"), wrap = path.join(dir, "chrome.sh");
  fs.writeFileSync(wrap, `#!/bin/sh\necho start >> '${log}'\nexec '${chrome}' "$@"\n`);
  fs.chmodSync(wrap, 0o755);
  if (found) process.env.OPENRENDER_BROWSER = wrap;
  const s = await startServer({ watch: false, ...(found ? {} : { browser: wrap }) });
  try {
    const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
    const { id } = await call("POST", "/api/artifacts", { type: "design", title: "Three boards" });
    const ops = [1, 2, 3].map((n) => ({ op: "board.add", file: `b${n}.dc.html`, entry: { x: n * 500, y: 0, w: 390, h: 844, title: `Screen ${n}` }, html: `<!doctype html><body style="margin:0;background:rgb(${n * 60},20,20)"><h1>Screen ${n}</h1></body>` }));
    await call("POST", `/api/artifacts/${id}/canvas/ops`, { ops });
    let j = await call("GET", `/api/artifacts/${id}/thumbs`);
    assert.equal(j.pending, 3);
    for (const end = Date.now() + 60000; Date.now() < end && Object.keys(j.thumbs).length < 3; await new Promise((r) => setTimeout(r, 300))) j = await call("GET", `/api/artifacts/${id}/thumbs?peek=1`);
    assert.deepEqual(Object.keys(j.thumbs).sort(), ["b1.dc.html", "b2.dc.html", "b3.dc.html"], "a picture of each board");
    for (const url of Object.values(j.thumbs)) {
      const r = await fetch(s.url + url);
      assert.equal(r.headers.get("content-type"), "image/jpeg");
      assert.ok((await r.arrayBuffer()).byteLength > 500, `${url} is a picture`);
    }
    assert.equal(fs.readFileSync(log, "utf8").trim().split("\n").length, 1, "one browser started for the three");
  } finally {
    await s.stop();
    for (const k of ENV) if (was[k] === undefined) delete process.env[k]; else process.env[k] = was[k];
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test("small pictures over the protocol: three boards, one browser started, a picture of each", { skip: !chrome && "no Chrome here" }, () => threeBoards({ cdp: "1" }));
test("the browser the server found itself takes its pictures that way too, with nothing set", { skip: !chrome && "no Chrome here" }, () => threeBoards({ found: true }));
