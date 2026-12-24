// A Markdown file is read as a page: Preview draws it as a doc is drawn (headings, lists, to-dos, tables, code, links that
// run a script left as words) and Code changes it; a change from elsewhere draws again. Other code files keep Code only.
// In a real Chrome. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a Markdown file opens as a page, a script's link stays words, and an outside change draws again", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-md-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (method, p, body) => { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); assert.ok(r.ok, `${method} ${p} ${r.status}`); return r.json(); };
  const text = "# Garden club\n\nSee [the list](https://example.com/list) and [x](javascript:alert(1)).\n\n- [x] Seeds\n- [ ] Tools\n\n| Bed | Crop |\n| --- | --- |\n| 1 | Beans |\n\n```sh\nnpm start\n```\n\n> Meets in May.\n";
  try {
    const make = async (language, title, words) => { const a = await call("POST", "/api/artifacts", { type: "code", kind: "code", language, title }); const c = await call("GET", `/api/artifacts/${a.id}/code`); await call("PUT", `/api/artifacts/${a.id}/code`, { text: words, base: c.hash }); return a; };
    const md = await make("markdown", "README.md", text);
    const py = await make("python", "run.py", "print('hi')\n");
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 60; i++) { if (await run(expr)) return; await wait(100); } assert.fail(`waited for ${what}`); };
    await b.load(sessionId, `${s.url}/a/${md.id}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-md h1")`, "the page");
    const seen = await run(`(() => { const a = document.querySelector(".cv-md"); return { views: [...document.querySelectorAll(".cv-seg [data-view]")].map((x) => x.dataset.view + ":" + x.getAttribute("aria-pressed")), h1: a.querySelector("h1").textContent, links: [...a.querySelectorAll("a")].map((x) => x.getAttribute("href")), words: a.textContent.includes("[x](javascript:alert(1))"), todos: [...a.querySelectorAll("input[type=checkbox]")].map((x) => x.checked), cell: a.querySelector("td + td")?.textContent, code: a.querySelector("pre code")?.textContent, frames: document.querySelectorAll("iframe.cv-frame").length }; })()`);
    assert.deepEqual(seen, { views: ["preview:true", "code:false"], h1: "Garden club", links: ["https://example.com/list"], words: true, todos: [true, false], cell: "Beans", code: "npm start", frames: 0 });
    // changed elsewhere: drawn again in place
    const now = await call("GET", `/api/artifacts/${md.id}/code`);
    await call("PUT", `/api/artifacts/${md.id}/code`, { text: text.replace("May", "June"), base: now.hash });
    await until(`document.querySelector(".cv-md blockquote")?.textContent.includes("June")`, "the change");
    // Code shows the text to change; another code file has no page
    await run(`document.querySelector('.cv-seg [data-view="code"]').click()`);
    await until(`!!document.querySelector(".cv-code .cm-content")`, "the editor");
    await b.load(sessionId, `${s.url}/a/${py.id}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-code .cm-content")`, "the python file's editor");
    assert.deepEqual(await run(`[...document.querySelectorAll(".cv-seg [data-view]")].map((x) => x.dataset.view)`), ["code"]);
    // a big file: the page is its first megabyte, and says so; a script in it stays words
    const big = Array.from({ length: 16000 }, (_, i) => `## Part ${i}\n\nSome words in **bold** and <img src=x onerror="window.__ran=1">.`).join("\n\n");
    const large = await make("markdown", "BIG.md", big);
    await b.load(sessionId, `${s.url}/a/${large.id}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-md h2")`, "the big page");
    const got = await run(`({ parts: document.querySelectorAll(".cv-md h2").length, note: document.querySelector(".cv-md > .cv-md-empty:last-child")?.textContent, ran: window.__ran ?? 0, imgs: document.querySelectorAll(".cv-md img").length })`);
    assert.ok(got.parts > 5000 && got.parts < 16000, String(got.parts));
    assert.match(got.note, /^The page shows the first 1 MB of 1\.\d MB\. Code has all of it\.$/);
    assert.deepEqual([got.ran, got.imgs], [0, 0]);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
