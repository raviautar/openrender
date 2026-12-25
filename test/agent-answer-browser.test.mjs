// An agent's answer to a comment, come in while the page is open, is said with its words, and Open goes to the comment;
// what was there when the page opened isn't said again, nor is an answer to the comment open on the screen. In a real
// Chrome. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { makeTools } from "../mcp/tools.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("an agent's answer that comes in while the page is open is said, with Open", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-agent-answer-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || String(r.status));
      return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
    },
  };
  const T = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const ok = async (name, args) => { const r = await T.call(name, args); try { return JSON.parse(r); } catch { return r; } };
  const person = async (id, body) => (await fetch(`${s.url}/api/artifacts/${id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const { id } = await ok("create_artifact", { type: "design", title: "Bakery" });
    await ok("design_ops", { id, ops: [{ op: "board.add", name: "Home", html: "<h1>Crumb</h1>", w: 800, h: 500 }] });
    const one = await person(id, { text: "Bigger button, please.", anchor: { board: "Home.dc.html", x: 100, y: 100 } });
    const two = await person(id, { text: "Warmer colours?", anchor: { board: "Home.dc.html", x: 400, y: 300 } });
    await ok("reply_to_comment", { id, thread: one.id, text: "Answered before the page opened." });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const toasts = () => run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ")`);
    await b.load(sessionId, `${s.url}/a/${id}`, { settle: 500 });
    for (let i = 0; i < 100 && !(await run("document.querySelectorAll('.pin').length === 2")); i++) await wait(100);
    await wait(800);
    assert.equal(await toasts(), "", "what was there when the page opened isn't said");
    await ok("design_ops", { id, ops: [{ op: "board.html", file: "Home.dc.html", html: "<h1 style=\"color:#c60\">Crumb</h1>" }] });
    await ok("reply_to_comment", { id, thread: two.id, text: "Done: the oranges are warmer now." });
    let said = "";
    for (let i = 0; i < 100 && !/warmer now/.test(said); i++) { said = await toasts(); await wait(100); }
    assert.match(said, /^Builder answered: “Done: the oranges are warmer now\.”Open$/);
    await run(`[...document.querySelectorAll(".toast .toast-action")].find((x) => x.textContent === "Open").click()`);
    let card = "";
    for (let i = 0; i < 50 && !/warmer now/.test(card); i++) { card = await run(`document.querySelector(".c-thread")?.innerText || ""`); await wait(100); }
    assert.match(card, /Warmer colours\?[\s\S]*warmer now/, "Open shows the comment with the answer");
    // what the answer changed on its artboard, one press away: the change, at that artboard
    let see = false;
    for (let i = 0; i < 50 && !see; i++) { see = await run(`!!document.querySelector(".c-thread .c-see")`); await wait(100); }
    assert.ok(see, "See what changed under the answer");
    await run(`document.querySelector(".c-thread .c-see").click()`);
    let focus = "";
    for (let i = 0; i < 50 && !focus; i++) { focus = await run(`document.querySelector("dialog.al-look[open] .al-focus strong")?.textContent || ""`); await wait(100); }
    assert.equal(focus, "Home", "the change opens at the comment's artboard");
    await run(`document.querySelector("dialog.al-look")?.close()`);
    assert.equal(await run(`[...document.querySelectorAll(".c-thread .c-msg")].filter((m) => !m.classList.contains("agent")).some((m) => m.querySelector(".c-see"))`), false, "his own words have none");
    // An answer to the comment open on the screen shows there: nothing more is said.
    await run(`document.querySelectorAll(".toast").forEach((t) => t.remove())`);
    await ok("reply_to_comment", { id, thread: two.id, text: "And the button is rounder." });
    for (let i = 0; i < 50 && !/rounder/.test(card); i++) { card = await run(`document.querySelector(".c-thread")?.innerText || ""`); await wait(100); }
    assert.match(card, /rounder/);
    await wait(300);
    assert.equal(await toasts(), "", "an answer to the open comment isn't said again");
    // An agent working through several, one a second: one toast that counts them, and how many ask him.
    await run(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
    const more = [];
    for (const [i, text] of ["Rounder corners", "Bigger logo", "Which font?"].entries()) more.push(await person(id, { text, anchor: { board: "Home.dc.html", x: 150 + i * 120, y: 200 } }));
    await wait(1500);
    await run(`document.querySelectorAll(".toast").forEach((t) => t.remove())`);
    for (const [i, text] of ["Corners are 12 px now.", "The logo is 64 px now.", "Serif or sans for the headings?"].entries()) { await ok("reply_to_comment", { id, thread: more[i].id, text }); await wait(1300); }
    for (let i = 0; i < 50 && !/3 comments/.test(said); i++) { said = await toasts(); await wait(100); }
    assert.equal(said, "Builder answered 3 comments; 1 asks youSee them", "one toast for the run of answers");
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});

// A comment left on an artboard an agent changed after it, not on words still there (a point on a picture, on nothing):
// its card says so, and Before and after opens that change at that artboard. One on words still there says nothing.
test("a comment whose artboard an agent changed after it says so, with Before and after", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-agent-since-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || String(r.status));
      return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
    },
  };
  const T = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const ok = async (name, args) => { const r = await T.call(name, args); try { return JSON.parse(r); } catch { return r; } };
  const person = async (id, body) => (await fetch(`${s.url}/api/artifacts/${id}/comments`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const sun = `<div style="margin:200px 0 0 40px;width:300px;height:200px;background:#fc3" role="img" aria-label="Sun"></div>`;
  try {
    const { id } = await ok("create_artifact", { type: "design", title: "Weather" });
    await ok("design_ops", { id, ops: [{ op: "board.add", name: "Home", html: `<h1 style="margin:40px">Today</h1>${sun}`, w: 800, h: 500 }] });
    const pic = await person(id, { text: "Make the sun bigger", anchor: { board: "Home.dc.html", x: 600, y: 300 } });
    const words = await person(id, { text: "Say the date", anchor: { board: "Home.dc.html", x: 60, y: 60, words: "Today", ex: 20, ey: 20 } });
    await wait(1200);
    await ok("get_artifact", { id }).catch(() => {});
    await ok("design_ops", { id, ops: [{ op: "board.html", file: "Home.dc.html", html: `<h1 style="margin:40px">Today</h1><div style="margin:40px;width:600px;height:300px;background:#38f" role="img" aria-label="Rain"></div>` }] });
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    await b.load(sessionId, `${s.url}/a/${id}`, { settle: 800 });
    for (let i = 0; i < 100 && !(await run("document.querySelectorAll('.pin[data-thread]').length === 2")); i++) await wait(100);
    const open = async (tid) => { await run(`document.querySelector('.pin[data-thread="${tid}"]').click()`); let c = ""; for (let i = 0; i < 50 && !c; i++) { c = await run(`document.querySelector(".c-thread")?.innerText || ""`); await wait(100); } return c; };
    const status = async () => { let st = ""; for (let i = 0; i < 40 && !st; i++) { st = await run(`(() => { const s = document.querySelector(".c-thread .c-status"); return s && !s.hidden ? s.innerText : ""; })()`); await wait(100); } return st; };
    assert.match(await open(pic.id), /Make the sun bigger/);
    assert.match(await status(), /^An agent changed this artboard after the comment was left: what it is on may look different now\.\s*Before and after$/);
    await run(`document.querySelector(".c-thread .c-see-since").click()`);
    let focus = "";
    for (let i = 0; i < 50 && !focus; i++) { focus = await run(`document.querySelector("dialog.al-look[open] .al-focus strong")?.textContent || ""`); await wait(100); }
    assert.equal(focus, "Home", "the change opens at the comment's artboard");
    await run(`document.querySelector("dialog.al-look")?.close()`);
    await run(`document.querySelector(".c-thread .c-close")?.click()`);
    await wait(300);
    assert.match(await open(words.id), /Say the date/);
    await wait(1500);
    assert.equal(await run(`(() => { const s = document.querySelector(".c-thread .c-status"); return s && !s.hidden ? s.innerText : ""; })()`), "", "on words still there: nothing said");
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
