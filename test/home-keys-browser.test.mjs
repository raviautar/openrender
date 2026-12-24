// Your renders with the keyboard alone (viewer/home.js), in a real Chrome with real keys: arrows go from render to
// render; Return after Rename keeps the focus on that render; a render that leaves the list (restored from the Trash,
// deleted from the bar) hands the focus to the one in its place, never to the top of the page. Made-up names.
// Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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
const KEYS = { Tab: 9, Enter: 13, Escape: 27, " ": 32, End: 35, Home: 36, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, F10: 121 };

test("Your renders by keys: arrows, Return after Rename, a restored or deleted one hands the focus on", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-home-keys-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const ids = [];
    for (const title of ["Rye notes", "Spelt notes", "Oat notes", "Barley notes", "Millet notes", "Wheat notes"]) {
      const r = await fetch(`${s.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "doc", title }) });
      ids.push((await r.json()).id);
      await wait(15);
    }
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const key = async (k, modifiers = 0) => {
      const text = modifiers ? null : k === "Enter" ? "\r" : k.length === 1 ? k : null;
      await b.send("Input.dispatchKeyEvent", { type: text ? "keyDown" : "rawKeyDown", key: k, code: k === " " ? "Space" : k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0), modifiers, ...(text ? { text } : {}) }, sessionId);
      await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: k, windowsVirtualKeyCode: KEYS[k] ?? k.toUpperCase().charCodeAt(0), modifiers }, sessionId);
      await wait(60);
    };
    const type = async (text) => { await b.send("Input.insertText", { text }, sessionId); await wait(60); };
    const focus = () => run(`(() => { const e = document.activeElement; return [e.closest("[data-id]")?.querySelector(".card-title, .row-title, .rename-input")?.textContent || e.tagName, [".pick", ".more", ".restore", "a"].find((s) => e.matches(s)) || e.tagName]; })()`);
    const until = async (js, what) => { for (let i = 0; i < 60; i++) { if (await run(js)) return; await wait(100); } assert.fail(`waited for ${what}`); };

    await b.load(sessionId, `${s.url}/`, { settle: 0 });
    for (let i = 0; i < 50 && (await run(`document.querySelectorAll("#results > .card").length`)) < 6; i++) await wait(100);
    const names = await run(`[...document.querySelectorAll("#results .card-title")].map((t) => t.textContent)`);
    // the first render's name, then arrows
    await run(`document.querySelector("#results .card-link").focus()`);
    const first = names[0];
    assert.deepEqual(await focus(), [first, "a"]);
    await key("ArrowRight");
    assert.deepEqual(await focus(), [names[1], "a"], "→ is the next render");
    await key("ArrowDown");
    const cols = await run(`(() => { const c = [...document.querySelectorAll("#results > .card")]; return c.filter((x) => x.offsetTop === c[0].offsetTop).length; })()`);
    assert.deepEqual(await focus(), [names[Math.min(1 + cols, names.length - 1)], "a"], "↓ is the render under it");
    await key("Home");
    assert.deepEqual(await focus(), [first, "a"], "Home is the first");
    await key("End");
    assert.deepEqual(await focus(), [names.at(-1), "a"], "End is the last");

    // Rename from the menu (Shift+F10), Return: the focus stays on that render, and Tab goes on to its ···
    await key("Home");
    await key("F10", 8);
    await until(`!!document.querySelector(".menu [role^=menuitem]")`, "the render's menu");
    await run(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => b.textContent.trim() === "Rename").focus()`);
    await key("Enter");
    await until(`document.activeElement.matches(".rename-input")`, "the name to type in");
    await key("a", 4);
    await type("Rye trials");
    await key("Enter");
    await until(`[...document.querySelectorAll("#results .card-title")].some((t) => t.textContent === "Rye trials")`, "the new name");
    assert.deepEqual(await focus(), ["Rye trials", "a"], "Return leaves the focus on the renamed render");
    await key("Tab");
    assert.deepEqual(await focus(), ["Rye trials", ".more"], "and Tab goes on from it");

    // Two picked with Space, deleted from the bar: the focus is in the list, not at the top
    await run(`document.querySelectorAll("#results .pick")[1].focus()`);
    await key(" ");
    await key("ArrowRight");
    await key(" ");
    await run(`document.querySelector("#pick-bar [data-act=delete]").focus()`);
    await key("Enter");
    await until(`!!document.querySelector("dialog[open] button[value=yes]")`, "the question");
    await run(`document.querySelector("dialog[open] button[value=yes]").focus()`);
    await key("Enter");
    await until(`document.querySelectorAll("#results > .card").length === ${names.length - 2}`, "two in the Trash");
    await until(`document.activeElement !== document.body`, "the focus somewhere");
    assert.ok(await run(`document.querySelector("#results").contains(document.activeElement)`), "after a delete from the bar the focus is in the list");

    // Restore one from the Trash: the next one in the list has the focus
    await b.load(sessionId, `${s.url}/trash`, { settle: 0 });
    await until(`document.querySelectorAll("#results .restore").length === 2`, "two in the Trash");
    await run(`document.querySelector("#results .restore").focus()`);
    await key("Enter");
    await until(`document.querySelectorAll("#results .restore").length === 1`, "one restored");
    await until(`document.activeElement !== document.body`, "the focus somewhere");
    assert.equal(await run(`document.activeElement.matches("#results .restore")`), true, "the one left is focused, ready for Return");
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    await s.stop();
  }
});

test("New works again after Back from what it made (the page comes back as it was); a name half typed is kept when the page is left", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-home-new-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    const { sessionId } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (js, what) => { for (let i = 0; i < 80; i++) { if (await run(js)) return; await wait(100); } assert.fail(`waited for ${what}`); };
    const click = async (sel) => {
      const [x, y] = await run(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      for (const type of ["mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 }, sessionId);
    };
    await b.load(sessionId, `${s.url}/`, { settle: 0 });
    await until(`!!document.querySelector('[aria-label="New doc"]')`, "the New buttons");
    for (const kind of ["doc", "slides", "sheet"]) {
      await click(`[aria-label="New ${kind}"]`);
      await until(`location.pathname.startsWith("/a/")`, `the new ${kind} opened`);
      await run(`history.back()`);
      await until(`location.pathname === "/" && !!document.querySelector('[aria-label="New doc"]')`, "Your renders again");
      await wait(300);
    }
    const made = (await (await fetch(`${s.url}/api/artifacts`)).json()).filter((a) => /^Untitled/.test(a.title)).map((a) => a.type).sort();
    assert.deepEqual(made, ["doc", "sheet", "slides"], "each New made one, also after Back");
    // A name half typed when the page is left (here the Trash link) is kept, as leaving the field keeps it
    const doc = (await (await fetch(`${s.url}/api/artifacts`)).json()).find((a) => a.type === "doc" && /^Untitled/.test(a.title));
    await until(`!!document.querySelector('[data-id="${doc.id}"] .more')`, "the doc on the list");
    await run(`document.querySelector('[data-id="${doc.id}"] .more').click()`);
    await until(`[...document.querySelectorAll(".menu [role^=menuitem]")].some((b) => b.textContent.trim() === "Rename")`, "its menu");
    await run(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => b.textContent.trim() === "Rename").click()`);
    await until(`document.activeElement.matches(".rename-input")`, "the name field");
    await run(`document.activeElement.select()`);
    await b.send("Input.insertText", { text: "Proving times" }, sessionId);
    await run(`location.href = "/trash"`);
    let title = null;
    for (let i = 0; i < 40 && title !== "Proving times"; i++) { await wait(100); title = (await (await fetch(`${s.url}/api/artifacts/${doc.id}`)).json()).title; }
    assert.equal(title, "Proving times", "the name typed is kept when the page is left mid-way");
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    await s.stop();
  }
});
