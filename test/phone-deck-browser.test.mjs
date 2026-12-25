// On a phone (390 x 844, touch) in a real Chrome, a deck and what came new the last day: the agent's sign and the line of
// its last change don't lie over each other in the top bar; its card opens above the tool bar, not over the thumbnails
// and the notes; a PowerPoint come back shows a line as wide as its words with thumb-sized buttons, and the toast after
// Take it has its own Undo (a phone has no ⌘Z); presenting with notes, the pill stands above the notes with 44 px buttons;
// a dashboard's Ask agent is as big as the tools beside it. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0
// skips it too. Made-up words and people.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { pptx } from "../lib/pptx.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { openDeckBack } from "../lib/deck-back.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function phone(fn) {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-phone-deck-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body, headers = {}) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).json();
    const { sessionId } = await b.page(390, 844);
    const send = (m, p) => b.send(m, p, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
    const run = async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result?.value;
    const until = async (expression, what, n = 300) => { for (let i = 0; i < n; i++) { const v = await run(expression); if (v) return v; await sleep(50); } assert.fail(`still waiting for ${what}`); };
    const box = (sel) => run(`(() => { const e = ${sel.startsWith("[") || sel.includes("(") ? sel : `document.querySelector(${JSON.stringify(sel)})`}; if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, b: r.bottom, r: r.right }; })()`);
    const tap = async (sel) => { const r = await box(sel); assert.ok(r, `nothing to tap: ${sel}`); const x = r.x + r.w / 2, y = r.y + r.h / 2; await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] }); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(250); };
    // The finger rests before it lifts, so the page stops where it is and doesn't glide on to its end.
    const swipe = async (from, to) => { const at = (y) => [{ x: 195, y }]; await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: at(from) }); for (let i = 1; i <= 8; i++) { await send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: at(from + ((to - from) * i) / 8) }); await sleep(20); } await sleep(200); await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); };
    await fn({ s, post, send, open: (p) => b.load(sessionId, `${s.url}${p}`, { settle: 300 }), run, until, box, tap, swipe });
  } finally {
    b.close();
    await s.stop();
    setTimeout(() => fs.rm(dir, { recursive: true, force: true }, () => {}), 800).unref();
  }
}

async function deck(post) {
  const a = await post("/api/artifacts", { type: "slides", title: "Shed plan" });
  await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [
    { op: "slide.add", id: "one", html: `<h2 class="t-h2">A shed for six bikes</h2><p class="t-body">Paying from month 7</p>`, notes: "Say hello. Then the shed: six bikes under one roof, paid back from month seven. ".repeat(6) },
    { op: "slide.add", id: "two", html: `<h2 class="t-h2">Three risks</h2><p class="t-body">A builder is hard to find</p>`, notes: "The risks, one by one." },
  ] });
  return a.id;
}
const text = (t, y) => ({ kind: "text", x: 128, y, w: 1600, h: 80, paras: [{ runs: [{ text: t, size: 40, color: "#152038", font: "Arial" }] }] });

test("a deck on a phone: the agent's sign beside its last change's line, never over it; its card above the tool bar", { skip, timeout: 120000 }, () => phone(async ({ s, post, open, run, until, box, tap }) => {
  const id = await deck(post);
  const agent = { "x-openrender-session": "s-phone-agent", "x-openrender-agent": "Claude" };
  // he has the deck open at a slide (as a link opens it); the agent changes slide one
  await open(`/a/${id}#slide-one`);
  await until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the deck drawn");
  const file = (await (await fetch(`${s.url}/api/artifacts/${id}/files/project/slide-one.html`)).text()).replace("Paying from month 7", "First repayment in month 7");
  await fetch(`${s.url}/api/artifacts/${id}/files/project/slide-one.html?as=agent&name=Claude`, { method: "PUT", headers: { "content-type": "text/html", ...agent }, body: file });
  // done writing: opened at a slide, the card waits as a line in the top bar
  await until(`!document.querySelector('.al-chip').hidden`, "the line of its change in the top bar", 400);
  // it reads again: its sign comes, and the two don't lie over each other (the line waits while it works)
  await fetch(`${s.url}/api/artifacts/${id}/deck`, { headers: agent });
  await until(`!document.querySelector('.al-sign').hidden`, "the agent's sign");
  const sign = await box(".al-sign"), who = await box(".al-sign .al-who");
  assert.ok(who.r <= sign.r + 1, `the agent's name stays inside its sign (${JSON.stringify({ sign, who })})`);
  const chip = await box(".al-chip");
  assert.ok(chip.w === 0 || chip.x >= sign.r - 1 || chip.r <= sign.x + 1, `the line and the sign don't overlap (${JSON.stringify({ sign, chip })})`);
  // the line opens its card: above the tool bar, clear of the thumbnails and the notes
  await until(`document.querySelector('.al-sign').hidden`, "the sign gone after its read", 300);
  await until(`!document.querySelector('.al-chip').hidden`, "the line back");
  await tap(".al-chip");
  await until(`!document.querySelector('.al-card').hidden`, "its card");
  const card = await box(".al-card"), tools = await box("#toolbar"), strip = await box("#slide-strip");
  assert.ok(card.b <= tools.y + 1, `the card above the tool bar (${JSON.stringify({ card, tools })})`);
  assert.ok(card.b <= strip.y, "not over the thumbnails");
  assert.ok((await box(".al-card [data-al=undo]")).h >= 40, "its Undo takes a thumb");
  // a toast (the reload offered for a minute after an update): above the card and the tool bar, not over the notes, and
  // as wide as the screen lets it, not wrapped at half of it
  await run(`import("/viewer/ui.js").then((m) => { m.toast("OpenRender was updated while this page was open. Reload to use the new version.", { ms: 60000, action: { label: "Reload", onClick() {} } }); return 1; })`);
  await until(`!!document.querySelector('.toast')`, "the toast");
  const t = await box(".toast"), cardNow = await box(".al-card");
  assert.ok(t.b <= cardNow.y + 1, `the toast above the card (${JSON.stringify({ t, cardNow })})`);
  assert.ok(t.w > 300, `the toast as wide as the screen lets it (${t.w} px)`);
  assert.ok((await box(".toast button")).h >= 40, "its Reload takes a thumb");
  // one with a long name (a token's, on the hosted site) keeps inside it too, clear of the buttons beside it
  await fetch(`${s.url}/api/artifacts/${id}/deck`, { headers: { "x-openrender-session": "s-phone-long", "x-openrender-agent": "Claude on the office laptop" } });
  await until(`/office/.test(document.querySelector('.al-sign:not([hidden]) .al-who')?.textContent || "")`, "the sign with the long name");
  const long = await box(".al-sign"), its = await box(".al-sign .al-who");
  assert.ok(its.w > 30 && its.r <= long.r + 1, `a long name stays inside its sign (${JSON.stringify({ long, its })})`);
}));

test("a PowerPoint come back, on a phone: a line as wide as its words, thumb-sized buttons, Take it with Undo on its toast", { skip, timeout: 120000 }, () => phone(async ({ s, post, open, run, until, box, tap }) => {
  const id = await deck(post);
  const body = pptx({ title: "Shed plan", slides: [
    { id: "one", items: [text("A shed for six bikes", 100), text("Paying from month 7", 300)] },
    { id: "two", items: [text("Three risks", 100), text("A builder is hard to find", 300)] },
  ], source: `${id} k1` });
  openDeckBack({ store: s.app.store }).sent(id, body, "k1");
  const files = readZip(body);
  for (const f of files) if (f.name.startsWith("ppt/slides/slide")) f.data = Buffer.from(f.data.toString("utf8").replace("Paying from month 7", "First repayment in month 7, paid from the café"));
  await fetch(`${s.url}/api/artifacts/import?file=${encodeURIComponent("Shed plan JN.pptx")}`, { method: "POST", body: zip(files, { deflate: true }) });
  await open(`/a/${id}#slide-one`);
  await until(`/changes this slide/.test(document.querySelector('.deck-back')?.textContent || "")`, "the line over the slide");
  const line = await box(".deck-back");
  assert.ok(line.w > 300, `as wide as its words, not half the stage (${line.w} px)`);
  assert.ok(line.x >= 0 && line.r <= 390, "inside the screen");
  for (const b of ["[data-take]", "[data-leave]"]) assert.ok((await box(`.deck-back ${b}`)).h >= 40, `${b} takes a thumb`);
  await tap(".deck-back [data-take]");
  const slide = () => fetch(`${s.url}/api/artifacts/${id}/files/project/slide-one.html`, { cache: "no-store" }).then((r) => r.text());
  for (let i = 0; i < 100 && !/paid from the café/.test(await slide()); i++) await sleep(80);
  assert.match(await slide(), /paid from the café/);
  const undo = `[...document.querySelectorAll('.toast button')].find((b) => /^Undo$/.test(b.textContent.trim()))`;
  await until(`!!${undo}`, "Undo on the toast: a phone has no ⌘Z");
  const tall = (await box(undo)).h; assert.ok(Math.round(tall) >= 40, `the toast's Undo takes a thumb (${tall} px)`);   // rounded: the toast is still coming in
  await tap(undo);
  for (let i = 0; i < 100 && !/Paying from month 7/.test(await slide()); i++) await sleep(80);
  assert.match(await slide(), /Paying from month 7/, "Undo took her words back");
}));

test("presenting from a phone with the notes: the pill above the notes, not over the lines being read; 44 px buttons", { skip, timeout: 90000 }, () => phone(async ({ post, open, run, until, box, tap }) => {
  const id = await deck(post);
  await open(`/a/${id}#slide-one`);
  await until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the deck drawn");
  await tap(".topbar [aria-label*=resent]");
  await until(`!!document.querySelector('.player .pl-count')`, "presenting");
  await tap(".player [data-a=notes]");
  await until(`!document.querySelector('.player .pl-notes').hidden`, "the notes");
  const pill = await box(".player .pl-pill"), notes = await box(".player .pl-notes");
  assert.ok(pill.b <= notes.y, `the pill stands above the notes (${JSON.stringify({ pill, notes })})`);
  assert.ok(notes.h >= 300, `the notes have room to read (${notes.h} px)`);
  for (const w of await run(`[...document.querySelectorAll('.player .pl-btn')].map((b) => Math.min(b.getBoundingClientRect().width, b.getBoundingClientRect().height))`)) assert.ok(w >= 44, `a button of ${w} px`);
}));

test("a dashboard on a phone: Ask agent as big as the tools beside it", { skip, timeout: 90000 }, () => phone(async ({ s, post, open, until, box }) => {
  const sheet = await (await fetch(`${s.url}/api/artifacts/import?file=rooms.csv&title=Rooms`, { method: "POST", body: "Guest,Room,Nights\nAna,Birch,2\nBen,Oak,1\nCleo,Birch,3\n" })).json();
  const a = await post(`/api/artifacts/${sheet.id}/turn-into`, { to: "data" });
  await open(`/a/${a.id}`);
  await until(`!!document.querySelector('#toolbar .ask') && document.querySelector('#toolbar .ask').getBoundingClientRect().width > 0`, "the tool bar");
  const ask = await box("#toolbar .ask");
  assert.ok(ask.w >= 40 && ask.h >= 40, `Ask agent is ${ask.w} x ${ask.h}`);
}));

test("a dashboard on a phone: the tools step aside while he reads down, and are back when he scrolls up or edits", { skip, timeout: 90000 }, () => phone(async ({ s, post, open, until, swipe, run }) => {
  const rows = Array.from({ length: 40 }, (_, i) => `Guest ${i + 1},${["Birch", "Oak", "Loft"][i % 3]},${1 + (i % 4)}`).join("\n");
  const sheet = await (await fetch(`${s.url}/api/artifacts/import?file=rooms.csv&title=Rooms`, { method: "POST", body: `Guest,Room,Nights\n${rows}\n` })).json();
  const a = await post(`/api/artifacts/${sheet.id}/turn-into`, { to: "data" });
  await open(`/a/${a.id}`);
  await until(`!!document.querySelector(".dx-frame") && document.querySelector("#toolbar .ask")?.getBoundingClientRect().width > 0`, "the dashboard and its tools");
  await sleep(1500);
  const away = `document.querySelector(".dx-toolbar").classList.contains("tucked")`;
  assert.equal(await run(away), false, "there at rest");
  await swipe(600, 250);
  await until(away, "reading down: aside", 60);
  await sleep(300);
  assert.ok(await run(`document.querySelector(".dx-toolbar").getBoundingClientRect().top >= innerHeight - 1 || getComputedStyle(document.querySelector(".dx-toolbar")).opacity === "0"`), "nothing of it over the figures");
  await swipe(300, 420);
  await until(`!${away}`, "a little up: back", 60);
  // an agent writes the page anew: the new frame goes to where he was, and that is no reading down
  const now = await (await fetch(`${s.url}/api/artifacts/${a.id}/dash`)).json();
  await run(`window.__was = document.querySelector(".dx-frame"), 1`);
  await post(`/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: now.files["index.html"].replace(/<h1([^>]*)>[^<]*/, "<h1$1>Rooms by night") }, base: now.bases["files/index.html"] }] });
  await until(`document.querySelectorAll(".dx-frame").length === 1 && document.querySelector(".dx-frame") !== window.__was`, "the page drawn anew", 160);
  await sleep(900);
  assert.equal(await run(away), false, "the tools stay as they were");
}));

test("a design system on a phone: Add and the small buttons as big as a fingertip, a row's buttons in sight", { skip, timeout: 90000 }, () => phone(async ({ post, open, until, run }) => {
  const a = await post("/api/artifacts", { type: "design-system", title: "Kelp" });
  await open(`/a/${a.id}`);
  await until(`[...document.querySelectorAll('.ds-btn, .ds-ib')].some((b) => b.getBoundingClientRect().width > 0)`, "the design system drawn");
  const small = await run(`[...document.querySelectorAll('.ds-btn, .ds-ib')].filter((b) => b.getBoundingClientRect().width > 0).map((b) => { const r = b.getBoundingClientRect(); return [b.className, b.dataset.act, Math.round(r.width), Math.round(r.height), getComputedStyle(b).opacity]; }).filter((x) => x[3] < 40 || (x[0] === "ds-ib" && x[2] < 40) || x[4] === "0")`);
  assert.deepEqual(small, [], "every one at least 40 px, none hidden till hover");
}));

test("a new slide on a phone: one tap on its title brings the keyboard, and a size goes to every point at once", { skip, timeout: 120000 }, () => phone(async ({ s, post, open, run, until, box, tap }) => {
  const id = await deck(post), texts = async () => (await (await fetch(`${s.url}/api/artifacts/${id}/deck?texts=1`)).json());
  await open(`/a/${id}`);
  await until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the deck drawn");
  await tap(".strip-add button");
  await until(`!!document.querySelector('.layout-card[data-layout="bullets"]:not(.small)')`, "the layouts");
  await tap(`document.querySelector('.layout-card[data-layout="bullets"]:not(.small)')`);
  const words = await until(`(() => { const e = document.querySelector(".in-box:not(.also)"); return e && e.getBoundingClientRect().width > 100 && document.querySelectorAll(".strip-item").length === 3; })()`, "its title picked");
  assert.ok(words);
  assert.equal(await run(`document.querySelectorAll(".inspect-editing").length`), 0, "not typing yet: no tap brought the keyboard");
  await tap(`document.querySelector(".in-box:not(.also)")`);
  await until(`document.activeElement?.className === "kb-catcher"`, "the keyboard, from that one tap");
  await run(`document.execCommand("insertText", false, "What we need")`);
  await sleep(300);
  await run(`document.activeElement.blur()`);      // the keyboard's Done
  await until(`!document.querySelector(".inspect-editing")`, "the typing over");
  const file = await (async () => { for (let i = 0; i < 100; i++) { const d = await texts(), hit = Object.entries(d.texts).find(([, t]) => t.includes("What we need")); if (hit) return hit[0]; await sleep(50); } assert.fail("the title typed isn't saved"); })();
  await sleep(600);      // the slide goes back to its whole size
  // the first point, by its place on the slide
  await tap(`(() => { const r = document.querySelector(".slide-box").getBoundingClientRect(), at = [r.left + r.width * 0.12, r.top + r.height * 0.235]; return { getBoundingClientRect: () => ({ left: at[0], top: at[1], right: at[0], bottom: at[1], width: 0, height: 0, x: at[0], y: at[1] }) }; })()`);
  await until(`/Body/.test(document.querySelector('#el-bar [data-b="textstyle"]')?.textContent || "")`, "the point picked");
  await tap('#el-bar [data-b="textstyle"]');
  await until(`/All 3 lines/.test(document.querySelector(".pop .all-lines")?.textContent || "")`, "the row for every line");
  await tap(".pop .all-lines");
  await until(`document.querySelectorAll(".in-box.also").length === 2 && !document.querySelector(".all-lines") && !!document.querySelector(".pop .st-item")`, "all of them picked, the menu still there");
  await tap(`[...document.querySelectorAll(".pop .st-item")].find((x) => /Lead/.test(x.textContent))`);
  for (let i = 0; ; i++) { const n = ((await texts()).texts[file].match(/class="t-lead oa-bullet"|class="oa-bullet t-lead"/g) || []).length; if (n === 3) break; assert.ok(i < 100, `${n} of 3 points took the size`); await sleep(50); }
  // its slides stand side by side: the menu of one says left and right
  const item = (t) => `[...document.querySelectorAll('[role="menuitem"]')].find((x) => x.textContent.trim().startsWith(${JSON.stringify(t)}))`;
  await run(`document.querySelector(".strip-item.on .strip-more").click()`);
  await until(`!!${item("Move")}`, "the slide's menu");
  await run(`${item("Move")}.click()`);
  await until(`!!${item("Move left")} && !!${item("Move right")} && !${item("Move up")}`, "Move left and Move right");
  await run(`${item("Move left")}.click()`);
  await until(`document.querySelector(".strip-item.on")?.dataset.file === document.querySelectorAll(".strip-item")[1].dataset.file && ${JSON.stringify(file)}.endsWith(document.querySelectorAll(".strip-item")[1].dataset.file.split("/").pop())`, "the new slide one place to the left");
}));

test("a text box and a table put on a slide on a phone: the keyboard comes with the tap, and what is typed is in it", { skip, timeout: 120000 }, () => phone(async ({ s, post, open, run, until, box, tap }) => {
  const id = await deck(post), slide = async () => (await fetch(`${s.url}/api/artifacts/${id}/files/project/slide-two.html`)).text();
  const saved = async (re, what) => { for (let i = 0; i < 100; i++) { if (re.test(await slide())) return; await sleep(50); } assert.fail(`never saved: ${what}`); };
  const typed = async (words) => {
    await until(`document.activeElement?.className === "kb-catcher"`, "the keyboard, from that tap");
    await run(`document.execCommand("insertText", false, ${JSON.stringify(words)})`);      // (at once: before the box is open for typing)
    await until(`!!document.querySelector(".inspect-softkeys")`, "typing in it");
    await sleep(400);
    await run(`document.activeElement.blur()`);
    await until(`!document.querySelector(".inspect-editing")`, "the typing over");
  };
  await open(`/a/${id}#slide-two`);
  await until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the slide drawn");
  await tap('.toolbar [aria-label="Add"]');
  await tap('.toolbar [data-tool="text"]');
  await tap(`(() => { const r = document.querySelector(".slide-box").getBoundingClientRect(), at = [r.left + r.width * 0.3, r.top + r.height * 0.8]; return { getBoundingClientRect: () => ({ left: at[0], top: at[1], right: at[0], bottom: at[1], width: 0, height: 0, x: at[0], y: at[1] }) }; })()`);
  await typed("Ask Sam first");
  await saved(/>Ask Sam first</, "the words of the text box");
  await sleep(600);      // the slide goes back to its whole size
  await tap('.toolbar [data-tool="table"]');
  await typed("Who");
  await saved(/<th[^>]*>Who</, "the words of the table's first cell");
  // empty rows are as high as filled ones, so it doesn't grow into what stands under it, and a column without a name says
  // so only here, not when the slide is shown
  assert.match(await slide(), /<th data-oa-placeholder="Column"><\/th><\/tr><tr style="height: 2\.54em"><td><\/td>/);
}));

test("a new deck of the hosted site takes its heading as its name in the page it is typed in, with no live events there", { skip, timeout: 120000 }, () => phone(async ({ post, send, open, run, until, tap }) => {
  const { id } = await post("/api/artifacts", { type: "slides", title: "Slides, 25 Dec 17:39" });
  await send("Network.enable", {});
  await send("Network.setBlockedURLs", { urls: ["*/api/events*"] });
  await open(`/a/${id}`);
  await tap(`[...document.querySelectorAll("button")].find((x) => x.textContent.trim() === "Title")`);
  await until(`!!document.querySelector('.slide-box iframe.on.ready')`, "the slide drawn");
  assert.match(await run("document.title"), /^Slides, 25 Dec 17:39/);
  await until(`!!document.querySelector(".in-box")`, "its heading picked");
  await tap(".in-box");
  await until(`document.activeElement?.className === "kb-catcher" || !!document.querySelector(".inspect-softkeys")`, "typing in it");
  await run(`document.execCommand("insertText", false, "Spring in the kitchen garden")`);
  await sleep(400);
  await run(`document.activeElement.blur()`);
  await until(`document.title.startsWith("Spring in the kitchen garden")`, "the name in the page");
}));
