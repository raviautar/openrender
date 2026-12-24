// The whiteboard page, the design page or the artboard he is on, deleted in another window or by an agent: the page
// says so, with the way back (Version history), as docs and slides do. One he deletes himself says nothing.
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
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><x-dc>${body}</x-dc></body></html>`;

test("a page or a played artboard deleted somewhere else is said, with Version history; one deleted here is not", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-canvas-gone-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const until = async (fn, what, ms = 10000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(80); } };
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const toasts = () => run(`[...document.querySelectorAll(".toast")].map((e) => e.textContent).join(" | ")`);

    for (const type of ["whiteboard", "design"]) {
      const a = await post("/api/artifacts", { type, title: `Gone ${type}` });
      const ops = `/api/artifacts/${a.id}/${type === "design" ? "canvas" : "board"}/ops`;
      await post(ops, { ops: [{ op: "page.add", page: { id: "p2", name: "Second ideas" } }, { op: "page.add", page: { id: "p3", name: "Third" } }] });
      await b.load(S, `${s.url}/a/${a.id}#page-p2`, { settle: 1200 });
      await until(() => run(`window.openRender?.view?.page === "p2"`), `${type}: open on the second page`);
      await post(ops, { ops: [{ op: "page.remove", id: "p2", force: true }] });
      await until(async () => /“Second ideas” was deleted somewhere else\. Version history has it\./.test(await toasts()), `${type}: said`);
      assert.notEqual(await run("window.openRender.view.page"), "p2");
      // its button opens Version history
      await run(`[...document.querySelectorAll(".toast button")].find((e) => /Version history/.test(e.textContent)).click()`);
      await until(() => run(`!!document.querySelector(".versions, #versions, [aria-label*=ersion]")`), `${type}: Version history open`);
      // one he deletes here (the page list's Delete, an empty page): nothing said
      await b.load(S, `${s.url}/a/${a.id}#page-p3`, { settle: 1200 });
      await until(() => run(`window.openRender?.view?.page === "p3"`), `${type}: open on the third page`);
      await run(`document.querySelector("#page-button").click()`);
      await until(() => run(`!!document.querySelector('li[data-page="p3"] .pmore')`), `${type}: the page list`);
      await run(`document.querySelector('li[data-page="p3"] .pmore').click()`);
      await until(() => run(`!![...document.querySelectorAll(".menu [role=menuitem]")].find((e) => /Delete page/.test(e.textContent))`), `${type}: the page's menu`);
      await run(`[...document.querySelectorAll(".menu [role=menuitem]")].find((e) => /Delete page/.test(e.textContent)).click()`);
      await until(async () => (await (await fetch(`${s.url}${ops.replace(/\/ops$/, "")}`)).json())[type === "design" ? "canvas" : "board"].pages.every((p) => p.id !== "p3"), `${type}: deleted here`);
      await wait(600);
      assert.doesNotMatch(await toasts(), /“Third” was deleted somewhere else/);
    }

    // An artboard being played, deleted somewhere else
    const d = await post("/api/artifacts", { type: "design", title: "Gone board" });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "h.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Home screen" }, html: page("<p>Hi</p>") }, { op: "board.add", file: "k.dc.html", entry: { x: 470, y: 0, w: 390, h: 844, title: "Keep" }, html: page("<p>Keep</p>") }] });
    await b.load(S, `${s.url}/a/${d.id}#play-h.dc.html`, { settle: 1500 });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.remove", file: "h.dc.html" }] });
    await until(async () => /“Home screen” was deleted somewhere else/.test(await toasts()), "the played artboard: said");
  } finally {
    b.close();
    await s.stop();
    await wait(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
