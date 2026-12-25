// Two windows on one doc press Enter in the same line at the same moment (LOG 0w13a5: the rest of the line was kept in
// both halves): at the same place, at two places, and each typing on at once. The rest of the line is there once, on the
// server and in both windows, and nothing typed is lost. A real Chrome, two pages; made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const L = "We have two ovens and one cashier.";

test("two windows split one line at once: the rest of the line once, in both and on the server", { skip, timeout: 150000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-split-twice-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const j = async (m, p, body) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
  try {
    let pages = [];
    const run = async (S, expression) => { const r = await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
    const lines = (S) => run(S, `[...document.querySelectorAll(".doc-editor .blk")].map((x) => x.textContent.trim()).filter(Boolean).join(" | ")`);
    const enter = (S) => b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }, S).then(() => b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, S));
    for (const [name, at, typed] of [["same place", ["ovens", "ovens"], null], ["two places", ["ovens", "and"], null], ["each typing on", ["ovens", "and"], ["So ", "Also "]]]) {
      const a = await j("POST", "/api/artifacts", { type: "doc", title: `Split ${name}` });
      await j("PUT", `/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: `Opening hours.\n\n${L}\n\nThe end.\n` });
      pages = [(await b.page(1100, 800)).sessionId, (await b.page(1100, 800)).sessionId];
      for (const S of pages) {
        await b.load(S, `${s.url}${a.url}`, { settle: 800 });
        await run(S, `(async () => { for (let i = 0; i < 60 && !document.querySelector(".doc-editor .blk"); i++) await new Promise((r) => setTimeout(r, 100)); })()`);
      }
      for (const [k, S] of pages.entries()) {
        const pt = await run(S, `(() => { const tx = [...document.querySelectorAll(".doc-editor .blk .tx")].find((t) => t.textContent.includes("cashier")); const w = document.createTreeWalker(tx, NodeFilter.SHOW_TEXT); const n = w.nextNode(); const i = n.data.indexOf(${JSON.stringify(at[k])}) + ${at[k].length}; const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i); const q = r.getBoundingClientRect(); return [q.left, q.top + q.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: pt[0], y: pt[1], button: "left", clickCount: 1 }, S);
        await wait(150);
      }
      await Promise.all(pages.map(enter));
      if (typed) await Promise.all(pages.map((S, k) => b.send("Input.insertText", { text: typed[k] }, S)));
      // Both windows settle on the server's text.
      let md = "", shown = [];
      for (let i = 0; i < 60; i++) {
        await wait(250);
        md = (await j("GET", `/api/artifacts/${a.id}/doc/tabs/t1`)).markdown;
        shown = await Promise.all(pages.map(lines));
        const flat = md.split("\n\n").map((x) => x.replace(/\s+/g, " ").trim()).filter(Boolean).join(" | ");
        if (shown.every((x) => x.replace(/\s+/g, " ") === flat)) break;
      }
      if (process.env.SPLIT_LOG) console.log(name, JSON.stringify(md), JSON.stringify(shown));
      const words = md.replace(/\s+/g, " ");
      for (const w of ["cashier", "ovens", "one", "two"]) assert.equal(words.split(w).length - 1, 1, `${name}: "${w}" once on the server (${JSON.stringify(md)})`);
      for (const t of typed || []) assert.ok(words.includes(t.trim()), `${name}: "${t.trim()}" kept`);
      for (const x of shown) assert.equal(x.split("cashier").length - 1, 1, `${name}: once in each window (${x})`);
    }
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
