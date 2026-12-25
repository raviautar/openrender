// Several comments in a row on words picked in code, in a page's files: each marked on its words, nothing moving under
// him, one count of what waits for the agent across the page and its files, and the line to give it. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("comments on picked words in a page's files: in a row, marked, counted once for the agent", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-batch-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); assert.ok(r.ok, `${method} ${p}`); return r.json(); };
  const make = async (kind, title, text, language) => { const a = await call("POST", "/api/artifacts", { type: "code", kind, title, ...(language ? { language } : {}) }); await call("PUT", `/api/artifacts/${a.id}/code`, { text }); return a.id; };
  try {
    const page = await make("html", "Tip splitter", `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><p>Tip</p><script src="app.js" defer></script></body></html>`);
    const css = await make("code", "style.css", "body { background: #123456; }\np { font-size: 18px; }\n", "css");
    const js = await make("code", "app.js", "const tip = 0.15;\n", "javascript");
    await call("POST", "/api/folders", { name: "Tip", renders: [page, css, js] });

    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 60; i++) { if (await run(expr)) return; await wait(100); } assert.fail(`never: ${what}`); };
    await b.load(sessionId, `${s.url}/a/${css}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-code .cm-content")`, "the editor");
    // He picks words as a mouse would (the editor reads the page's selection), and presses Comment by them.
    const pickAndSay = async (words, text) => {
      await run(`(() => { const c = document.querySelector(".cv-code .cm-content"); c.focus(); const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) { const i = n.data.indexOf(${JSON.stringify(words)}); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + ${words.length}); getSelection().removeAllRanges(); getSelection().addRange(r); return true; } } return false; })()`);
      await wait(150);
      await run(`document.querySelector(".cv-code").dispatchEvent(new MouseEvent("mouseup", { bubbles: true }))`);
      await until(`!document.querySelector(".cv-pick").hidden`, "the Comment button by the words");
      await run(`document.querySelector(".cv-pick [data-p=comment]").click()`);
      await until(`document.activeElement?.tagName === "TEXTAREA"`, "the new comment's box");
      await b.send("Input.insertText", { text }, sessionId);
      await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }, sessionId);
      await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, sessionId);
    };
    const scroll0 = await run(`document.querySelector(".cv-code .cm-scroller").scrollTop`);
    await pickAndSay("#123456", "a warmer green");
    await until(`document.querySelector(".c-for-agent")?.textContent === "1 for your agent"`, "one for the agent");
    await pickAndSay("18px", "bigger");
    await until(`document.querySelector(".c-for-agent")?.textContent === "2 for your agent"`, "two for the agent");
    const after = await run(`({ scroll: document.querySelector(".cv-code .cm-scroller").scrollTop, mode: document.querySelector("#comments-btn").getAttribute("aria-pressed"), marks: document.querySelectorAll(".cv-marks > i").length, pins: document.querySelectorAll("#pins .pin:not(.draft)").length, text: document.querySelector(".cv-code .cm-content").textContent })`);
    assert.equal(after.scroll, scroll0, "the code didn't move");
    assert.equal(after.mode, "false", "comment mode stays off, so the next words can be picked");
    assert.equal(after.marks, 2, "each one's words are marked");
    assert.equal(after.pins, 2);
    assert.ok(after.text.includes("#123456") && after.text.includes("18px"), "the words typed went into the comments, not the code");

    // The agent reads which words, and where, in one call.
    const open = await call("GET", "/api/comments?status=open");
    assert.deepEqual(open.map((t) => [t.artifact.id, t.anchor.line, t.anchor.words, t.messages[0].text]).sort(), [[css, 1, "#123456", "a warmer green"], [css, 2, "18px", "bigger"]]);

    // On the page, one more on a spot of the preview; the count is the page's and its files' together.
    await call("POST", `/api/artifacts/${page}/comments`, { text: "and the title?", anchor: { board: "preview", x: 20, y: 20 }, page: "preview" });
    await b.load(sessionId, `${s.url}/a/${page}`, { settle: 800 });
    await until(`document.querySelector(".c-for-agent")?.textContent === "3 for your agent"`, "three for the agent on the page");
    assert.equal(await run(`document.querySelector(".c-for-agent").dataset.words`), "Answer my comments on ‘Tip splitter’ and ‘style.css’ in OpenRender.");
    assert.deepEqual(await run(`[...document.querySelectorAll(".cv-files a")].map((a) => a.textContent)`), ["style.css", "app.js"]);
    // On a phone the count is a number, and Comment, Share and the ··· menu stay on the screen beside it.
    const phone = (await b.page(390, 844)).sessionId, there = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true }, phone)).result?.value;
    await b.load(phone, `${s.url}/a/${css}`, { settle: 1200 });
    for (let i = 0; i < 60 && !(await there(`document.querySelector(".c-for-agent")?.hidden === false`)); i++) await wait(100);
    const bar = await there(`(() => { const r = (x) => { const b = document.querySelector(x).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right)]; }; return { count: document.querySelector(".c-for-agent").innerText.trim(), comment: r("#comments-btn"), share: r("#share-btn"), wide: document.documentElement.scrollWidth, name: document.querySelector(".c-for-agent").getAttribute("aria-label") }; })()`);
    assert.equal(bar.count, "2");
    assert.match(bar.name, /^2 for your agent/);
    assert.ok(bar.comment[1] <= 390 && bar.share[1] <= 390 && bar.wide <= 390, JSON.stringify(bar));
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
