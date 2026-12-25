// An artboard on a phone: its own buttons (···, open full window) can be pressed where they are seen, though its name is
// a larger place to press than it looks (viewer/artifact.css .board-label::after); a double tap on its words brings the
// keyboard, a tap in them moves the caret, and their size goes in steps. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

// A phone (390 x 844, touch) with one artboard "Party" of these elements open.
async function phone(html, fn) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-phone-menu-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Invite" });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 390, h: 500, title: "Party" },
      html: `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><x-dc>${html}</x-dc></body></html>` }] });
    const { sessionId: S } = await b.page(390, 844);
    // (one device pixel: at an emulated 2 Chrome lays an artboard's page out at half its width, a real 2 doesn't)
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (e, what) => { for (let i = 0; i < 80; i++) { const v = await run(e).catch(() => null); if (v) return v; await wait(100); } assert.fail(`never: ${what}`); };
    const tap = async ([x, y]) => { await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, S); await wait(50); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, S); await wait(400); };
    await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
    await until("!!window.openRender?.view?.page && matchMedia('(pointer: coarse)').matches", "the design on a touch screen");
    const quick = async ([x, y]) => { for (let i = 0; i < 2; i++) { await b.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }, S); await wait(30); await b.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }, S); await wait(80); } await wait(500); };
    const middle = (sel) => `(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r?.width && [r.left + r.width / 2, r.top + r.height / 2]; })()`;
    const file = async (f = "a.dc.html") => (await fetch(`${s.url}/api/artifacts/${d.id}/files/project/${f}`)).text();
    await fn({ s, d, b, S, wait, run, until, tap, quick, middle, file });
  } finally { await b.close?.(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
}

test("an artboard's buttons take the press on a touch screen, and its background is one press from its menu", { skip, timeout: 120000 }, () => phone(`<h1 style="font-size: 32px">Party</h1>`, async ({ s, d, b, S, wait, run, until, tap, quick, middle, file }) => {
  // its words, a size at a time: the menu stays open between the presses
  const words = await until(`(() => { const r = document.querySelector('.board[data-file="a.dc.html"]')?.getBoundingClientRect(); return r?.width > 100 && [r.left + r.width * 0.12, r.top + r.height * 0.09]; })()`, "the artboard");
  await quick(words);      // typing in them
  await until(`document.activeElement?.className === "kb-catcher" && !!document.querySelector(".inspect-editing")`, "the keyboard, raised in the double tap");
  await wait(300);
  await run(`document.execCommand("insertText", false, "Picnic")`);
  await wait(200);
  await tap([words[0] - 6, words[1]]);      // in the words: the caret goes there and the typing goes on
  assert.ok(await run(`document.activeElement?.className === "kb-catcher" && !!document.querySelector(".inspect-editing")`), "still typing");
  await run("document.activeElement.blur()");      // the keyboard's Done
  await tap(await until(middle('#el-bar [data-b="textstyle"]'), "the bar of the words"));
  for (let i = 0; i < 2; i++) { await tap(await until(middle('.pop .size-row [data-d="1"]'), "the press for bigger")); await wait(300); }
  const size = async () => /<h1[^>]*font-size: ?(\d+)px/.exec(await (await fetch(`${s.url}/api/artifacts/${d.id}/files/project/a.dc.html`)).text())?.[1];
  for (let i = 0; i < 60 && (await size()) !== "40"; i++) await wait(100);
  assert.equal(await size(), "40", "32, 36, 40");
  assert.match(await (await fetch(`${s.url}/api/artifacts/${d.id}/files/project/a.dc.html`)).text(), />Picnic</);
  await b.load(S, `${s.url}${d.url}`, { settle: 1200 });
  const label = await until(`(() => { const r = document.querySelector(".board-label").getBoundingClientRect(); return r.width && [r.left + 12, r.top + r.height / 2]; })()`, "the artboard's name");
  await tap(label);
  // each button of the name's row is what is under its own middle
  const under = JSON.parse(await until(`(() => { const all = [...document.querySelectorAll(".board-label button")].filter((x) => x.getBoundingClientRect().width); return all.length && JSON.stringify(all.map((x) => { const r = x.getBoundingClientRect(), at = [r.left + r.width / 2, r.top + r.height / 2]; return { name: x.getAttribute("aria-label") || x.className, at, hit: x.contains(document.elementFromPoint(...at)) }; })); })()`, "its buttons"));
  assert.deepEqual(under.filter((x) => !x.hit).map((x) => x.name), [], "covered by the name's larger place to press");
  await tap(under.find((x) => x.name === "Artboard options").at);
  const row = await until(`(() => { const x = [...document.querySelectorAll("[role=menuitem]")].find((x) => /Size and background/.test(x.textContent)); if (!x) return null; const r = x.getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`, "the menu's row");
  await tap(row);
  await until(`/Background/.test(document.querySelector(".doc-panel, #panel, .panel:not([hidden])")?.textContent || document.body.innerText)`, "the artboard's background in its properties");
}));

const CARD = `<div style="padding:120px 24px 0"><button style="display:block;width:340px;height:60px;border:0;border-radius:30px;background:#b4441c;color:#fff;font-size:18px">Order</button><div style="margin-top:20px;height:120px;background:#fff;border:1px solid #ccc"><p style="margin:12px">Rye</p><p style="margin:12px">Oats</p></div></div>`;
test("on a phone: a button's fill in its bar with a palette that fits, a delete with its Undo, a new artboard beside the one tapped, and words typed on it", { skip, timeout: 120000 }, () => phone(CARD, async ({ s, d, wait, run, until, tap, quick, middle, file }) => {
  const at = (x, y) => until(`(() => { const r = document.querySelector('.board[data-file="a.dc.html"]')?.getBoundingClientRect(); return r?.width > 100 && [r.left + r.width * ${x / 390}, r.top + r.height * ${y / 500}]; })()`, "the artboard");
  // the button: the colour of its words is a letter on its fill, the fill itself beside it
  await quick(await at(50, 150));
  await until(`!!document.querySelector(".inspect-editing")`, "typing in the button");
  await wait(300);
  await run("document.activeElement.blur()");
  await tap(await until(middle('#el-bar [data-b="fill"]'), "Fill in the button's bar"));
  assert.equal(await run(`document.querySelector('#el-bar [data-b="color"]').textContent`), "A");
  const out = JSON.parse(await until(`(() => { const p = document.querySelector(".pop.colors")?.getBoundingClientRect(); return p && JSON.stringify([...document.querySelectorAll(".pop.colors .sw")].map((x) => x.getBoundingClientRect()).filter((r) => r.left < p.left || r.right > p.right || r.right > innerWidth).length); })()`, "the palette"));
  assert.equal(out, 0, "every colour is inside the palette and on the screen");
  await tap(await until(middle('.pop.colors [data-c="#0d9488"], .pop.colors .sw:last-child'), "the last colour"));
  for (let i = 0; i < 60 && /#b4441c/.test(await file()); i++) await wait(100);
  assert.doesNotMatch(await file(), /#b4441c/, "the button has another fill");
  assert.match(await file(), /color: ?#fff/, "its words keep their colour");
  // Link opens at its first press, with its own window (it loads after the page)
  await tap(await until(middle('#el-bar [data-b="link"]'), "Link in the bar"));
  await until(`!!document.querySelector('.pop input[type="url"]')`, "the address to type");
  await tap(await until(middle('#el-bar [data-b="link"]'), "Link again"));
  await until(`!document.querySelector(".pop")`, "closed by its second press");
  // the card: picked, deleted from its bar's menu; it says so and Undo brings it back
  await tap([20, 780]);      // (beside the artboard: nothing picked, no bar over the card)
  await quick(await at(200, 300));
  await until(`!!document.querySelector('#el-bar [data-b="fill"]') && !document.querySelector('#el-bar [data-b="color"]')`, "the card's bar: its fill, no words");
  await run(`document.querySelector("#stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Delete", bubbles: true, cancelable: true }))`);
  await until(`/Deleted 1 layer/.test(document.querySelector(".toasts")?.textContent || "")`, "it says that it went");
  for (let i = 0; i < 60 && /1px solid/.test(await file()); i++) await wait(100);
  await tap(await until(`(() => { const r = [...document.querySelectorAll(".toasts button")].find((x) => x.textContent === "Undo")?.getBoundingClientRect(); return r?.width && [r.left + r.width / 2, r.top + r.height / 2]; })()`, "Undo on it"));
  for (let i = 0; i < 60 && !/1px solid/.test(await file()); i++) await wait(100);
  assert.match(await file(), /1px solid/, "the card is back");
  // the artboard tool, tapped on this artboard: a new one beside it, as large, in view, and nothing else picked
  await tap(await until(middle('.toolbar [aria-label="Add"]'), "the +"));
  await tap(await until(middle('.toolbar [data-tool="artboard"]'), "the artboard tool"));
  await tap(await at(200, 400));
  const made = JSON.parse(await until(`(() => { const x = [...document.querySelectorAll(".board")].find((y) => y.dataset.file !== "a.dc.html"), r = x?.getBoundingClientRect(); return r?.width > 50 && r.left >= 0 && r.right <= innerWidth && JSON.stringify({ file: x.dataset.file, x: r.left, y: r.top, w: r.width, h: r.height }); })()`, "the new artboard, in view"));
  await until(`!document.querySelector(".in-box") && !document.querySelector("#el-bar")`, "nothing else is picked");
  const { boards } = (await (await fetch(`${s.url}/api/artifacts/${d.id}/canvas`)).json()).canvas, one = boards["a.dc.html"], two = boards[made.file];
  assert.deepEqual([two.w, two.h, two.y], [390, 500, 0], "as large, in its row");
  assert.ok(two.x >= one.x + one.w, "beside it, not over it");
  // words on it: the keyboard comes with the tap that places them
  await tap(await until(middle('.toolbar [data-tool="text"]'), "the text tool"));
  await tap([made.x + 40, made.y + made.h - 60]);
  await until(`document.activeElement?.className === "kb-catcher"`, "the keyboard, from that tap");
  await run(`document.execCommand("insertText", false, "Pick up at eight")`);
  await until(`!!document.querySelector(".inspect-softkeys")`, "typed in");
  await wait(400);
  await run("document.activeElement.blur()");
  for (let i = 0; i < 60 && !/Pick up at eight/.test(await file(made.file)); i++) await wait(100);
  assert.match(await file(made.file), />Pick up at eight</);
}));

test("an empty design's first artboard on a phone: the keyboard comes with the tap, and the first letters replace the word there", { skip, timeout: 120000 }, () => phone("", async ({ s, b, S, wait, run, until, tap, middle }) => {
  const { id } = await (await fetch(`${s.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "design" }) })).json();
  await b.load(S, `${s.url}/a/${id}`, { settle: 1200 });
  await tap(await until(middle('.first-boards button[data-i="2"]'), "the first artboards"));
  assert.equal(await run("document.activeElement?.className"), "kb-catcher", "the keyboard, from that tap");
  await until(`!!document.querySelector(".inspect-softkeys")`, "typing in its heading");
  await wait(300);
  await run(`document.execCommand("insertText", false, "Garden lunch")`);
  await wait(300);
  await run("document.activeElement.blur()");      // the keyboard's Done
  const words = async () => { const { boards } = (await (await fetch(`${s.url}/api/artifacts/${id}/canvas`)).json()).canvas || {}; const f = Object.keys(boards || {})[0]; return f ? (await fetch(`${s.url}/api/artifacts/${id}/files/project/${f}`)).text() : ""; };
  for (let i = 0; i < 60 && !/Garden lunch/.test(await words()); i++) await wait(100);
  assert.match(await words(), /<h1[^>]*>Garden lunch<\/h1>/);
  // let go of, it is still the one that Export means: the page has no other
  await run(`window.openRender.select?.([])`);
  await tap([20, 90]);
  await run(`document.querySelector("#share-btn").click()`);
  const named = (re) => `[...document.querySelectorAll("dialog button, .menu button")].find((x) => x.offsetWidth && ${re}.test(x.textContent.trim()))`;
  await until(`!!(${named("/^Export$/")})`, "Export in the Share window");
  await run(`(${named("/^Export$/")}).click()`);
  // (this server has no Chrome to draw a PNG with: the row for its HTML file says the same)
  const row = named("/^One HTML file: (This|Selected) artboard/");
  await until(`!!(${row})`, "its rows");
  assert.deepEqual(await run(`[/: This artboard/.test((${row}).textContent), (${row}).disabled || (${row}).getAttribute("aria-disabled") === "true"]`), [true, false]);
}));
