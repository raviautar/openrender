// While a code render saves, "Saving…" and "Saved" sit beside Undo, never over it: in full on a computer, as a dot on a
// phone, where the words don't fit. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("the save state beside Undo in Code never covers it, wide or on a phone", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-code-bar-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? Buffer.from(await r.arrayBuffer()) : r.json(); } };
  const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  try {
    const made = JSON.parse(await agent.call("create_code", { kind: "html", title: "Bar", code: "<!doctype html><html><body><h1>Hi</h1></body></html>\n" }));
    for (const [w, h] of [[1280, 800], [390, 844]]) {
      const { sessionId } = await b.page(w, h);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}/a/${made.id}#view=code`, { settle: 800 });
      for (let i = 0; i < 50 && !(await run(`!!document.querySelector(".cv-code .cm-content")`)); i++) await wait(100);
      await run(`document.querySelector(".cv-code .cm-content").focus()`);
      const measure = () => run(`(() => { const st = document.querySelector(".cv-state"), u = document.querySelector("button[aria-label=Undo]"); const a = st.getBoundingClientRect(), c = u.getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(st); const words = r.getBoundingClientRect(); return { text: st.textContent, shown: a.width > 0 && getComputedStyle(st).display !== "none", right: Math.max(a.right, words.width ? words.right : 0), undo: c.left, fits: st.scrollWidth <= st.clientWidth + 1, w: a.width }; })()`);
      for (const ch of "x") await b.send("Input.dispatchKeyEvent", { type: "char", text: ch }, sessionId);
      const saving = await measure();
      assert.equal(saving.text, "Saving…", `at ${w} wide it says it's saving`);
      assert.ok(saving.shown, `at ${w} wide it shows`);
      assert.ok(saving.right <= saving.undo, `at ${w} wide it ends (${Math.round(saving.right)}) before Undo starts (${Math.round(saving.undo)})`);
      if (w > 640) assert.ok(saving.fits, "on a computer the words show in full");
      let saved;
      for (let i = 0; i < 40 && (saved = await measure()).text !== "Saved"; i++) await wait(100);
      assert.equal(saved.text, "Saved");
      assert.ok(saved.right <= saved.undo, `at ${w} wide Saved ends before Undo too`);
    }
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
