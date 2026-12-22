// A doc in a real Chrome, for what only a browser shows: what a folded heading hides is really out of sight (lists and
// subheadings too, whose own display rule once won over the fold), and the ⌘K search box neither drops letters typed
// before its code has come nor leaves the doc without a caret when it closes. Needs Chrome (skipped without it);
// OPENRENDER_TEST_BROWSER=0 skips it too.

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
const MOD = process.platform === "darwin" ? 4 : 2;                 // ⌘ on a Mac, Ctrl elsewhere (CDP's modifier bits)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const MD = "# Plan\n\nWords at the top.\n\n## Costs\n\nWhat it costs.\n\n- Seeds\n- Soil\n\n1. First\n\n- [ ] Buy pots\n\n> A quote.\n\n### Pots\n\nClay ones.\n\n## After\n\nThe end.\n";

async function withDoc(fn) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-keys-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body, method = "POST") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "doc", title: "Keys" });
    await post(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD }, "PUT");
    const { sessionId } = await b.page(1280, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expression, what) => { for (let i = 0; i < 100; i++) { if (await run(expression)) return; await sleep(50); } throw new Error(`waited for ${what}`); };
    const mouse = async (x, y) => { for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: type === "mouseMoved" ? 0 : 1 }, sessionId); };
    const key = async (k, { code = k.length === 1 ? `Key${k.toUpperCase()}` : k, vk = k.length === 1 ? k.toUpperCase().charCodeAt(0) : { Escape: 27, Enter: 13 }[k], modifiers = 0, text } = {}) => {
      await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(text ? { text, unmodifiedText: text } : {}) }, sessionId);
      await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers }, sessionId);
    };
    const letter = (c) => key(c, { text: c, code: /\d/.test(c) ? `Digit${c}` : `Key${c.toUpperCase()}` });
    await fn({ b, sessionId, run, until, mouse, key, letter, url: `${s.url}/a/${a.id}` });
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
}

// Where the end of a line's words is, to click there.
const endOf = (words) => `(() => { const b = [...document.querySelectorAll('.doc-editor .blk')].find((x) => x.textContent === ${JSON.stringify(words)}); const r = b.querySelector('.tx').getBoundingClientRect(); return { x: r.right - 2, y: r.y + r.height / 2 }; })()`;

test("a folded section hides every line under it, lists, quotes and subheadings too", { skip, timeout: 60000 }, async () => {
  await withDoc(async ({ b, sessionId, run, until, mouse, key, url }) => {
    await b.load(sessionId, url, { settle: 0 });
    await until("document.querySelectorAll('.doc-editor .blk').length > 10", "the doc");
    const shown = () => run(`[...document.querySelectorAll('.doc-editor .blk')].filter((x) => getComputedStyle(x).display !== 'none').map((x) => x.textContent.replace(/^\\d+\\./, '').trim())`);
    assert.ok((await shown()).includes("Seeds"));
    // ⌥⌘↵ with the caret in the heading folds its section.
    const at = await run(endOf("Costs"));
    await mouse(at.x, at.y);
    await until("getSelection().anchorNode?.parentElement?.closest('.blk')?.textContent === 'Costs'", "the caret in the heading");
    await key("Enter", { modifiers: MOD | 1 });
    await until("document.querySelector('.doc-editor .blk.folded')", "the fold");
    assert.deepEqual(await shown(), ["Plan", "Words at the top.", "Costs", "After", "The end."]);
  });
});

test("letters typed right after ⇧⌘K go into the search box, and after Esc typing goes on in the doc where it was", { skip, timeout: 60000 }, async () => {
  await withDoc(async ({ b, sessionId, run, until, mouse, key, letter, url }) => {
    // The search box's code is slow to come, as on a slow line: whatever is typed meanwhile must not be lost.
    await b.send("Fetch.enable", { patterns: [{ urlPattern: "*palette.js*" }] }, sessionId);
    const held = new Set();
    const onPaused = async (m) => { if (held.has(m.requestId)) return; held.add(m.requestId); await sleep(400); b.send("Fetch.continueRequest", { requestId: m.requestId }, sessionId).catch(() => {}); };
    const listen = async () => { for (;;) { const m = await b.once("Fetch.requestPaused", sessionId); onPaused(m); } };
    listen().catch(() => {});
    {
      await b.load(sessionId, url, { settle: 0 });
      await until("document.querySelectorAll('.doc-editor .blk').length > 10", "the doc");
      const at = await run(endOf("The end."));
      await mouse(at.x, at.y);
      await until("getSelection().anchorNode && getSelection().anchorNode.parentElement.closest('.blk')?.textContent === 'The end.'", "the caret in the last line");
      await key("k", { modifiers: MOD | 8 });
      for (const c of "Cos") await letter(c);
      await until("document.querySelector('dialog.palette[open] input')", "the search box");
      await until("document.querySelector('dialog.palette input').value === 'Cos'", `"Cos" in the search box, not "${await run("document.querySelector('dialog.palette input')?.value")}"`);
      assert.equal(await run("[...document.querySelectorAll('.doc-editor .blk')].at(-1).textContent"), "The end.", "nothing typed into the doc under it");
      await key("Escape");
      await until("!document.querySelector('dialog.palette')", "the search box closed");
      for (const c of "ok") await letter(c);
      await until("[...document.querySelectorAll('.doc-editor .blk')].at(-1).textContent === 'The end.ok'", `typing on at the caret, not "${await run("[...document.querySelectorAll('.doc-editor .blk')].map((x) => x.textContent).join(' | ')")}"`);
    }
  });
});

test("the / menu stays next to its line while the letters typed after / narrow it, also when it opened above the line", { skip, timeout: 60000 }, async () => {
  await withDoc(async ({ b, sessionId, run, until, mouse, key, letter, url }) => {
    await b.load(sessionId, url, { settle: 0 });
    await until("document.querySelectorAll('.doc-editor .blk').length > 10", "the doc");
    // The last line near the bottom of the window, so the whole list has no room under it.
    await run(`(() => { const x = [...document.querySelectorAll('.doc-editor .blk')].at(-1); window.scrollBy(0, x.getBoundingClientRect().bottom - innerHeight + 90); })()`);
    const at = await run(endOf("The end."));
    await mouse(at.x, at.y);
    await key("Enter", { text: "\r" });
    await letter("/");
    await until("document.querySelector('.doc-slash')", "the menu");
    const gap = `(() => { const m = document.querySelector('.doc-slash').getBoundingClientRect(), c = getSelection().getRangeAt(0).getBoundingClientRect(); return m.top > c.top ? m.top - c.bottom : c.top - m.bottom; })()`;
    assert.ok((await run(gap)) < 20, `opened ${await run(gap)}px from its line`);
    for (const c of "cha") await letter(c);
    await until("document.querySelectorAll('.doc-slash button').length && document.querySelectorAll('.doc-slash button').length < 4", "the list narrowed");
    assert.ok((await run(gap)) < 20, `${await run(gap)}px from its line after "/cha"`);
  });
});
