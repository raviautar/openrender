// A deck in a real Chrome, done the way Keynote and Google Slides people do it without thinking: a picture dropped on a
// slide goes on that slide (not into a design of its own), dropped on a picture it takes that one's place, ⌘D puts the
// copy a little off the original, a double-click between two slides in the strip makes one there, Tab on a bullet puts
// it a level in and the typing goes on, ⌘K on a text links it. Needs Chrome (skipped without it);
// OPENRENDER_TEST_BROWSER=0 skips it too. Made-up words.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { drawTag, chartTags } from "../viewer/chart-from.js";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const CMD = process.platform === "darwin" ? 4 : 2;
// a 4 x 3 picture
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMAAH0OvX9AAAAAElFTkSuQmCC", "base64");

test("drop, ⌘D, a double-click between slides, Tab on a bullet and ⌘K on a slide do what they do in Keynote", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-slides-habits-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "slides", title: "River path" });
    await fetch(`${s.url}/api/artifacts/${a.id}/files/assets/old.png`, { method: "PUT", body: PNG, headers: { "content-type": "image/png" } });
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [
      { op: "slide.add", id: "one", layout: "title", text: { title: "Ten years of the path", subtitle: "For the town meeting" } },
      { op: "slide.add", id: "two", layout: "bullets", text: { title: "What we built", points: ["A paved path", "Lights every 40 metres", "Eleven benches"] } },
      { op: "slide.add", id: "three", html: `<h2 class="t-h2">The bridge</h2><img src="../assets/old.png" alt="" style="position: absolute; left: 960px; top: 300px; width: 800px; height: 600px; object-fit: cover">` },
      { op: "slide.add", id: "four", html: `<h2 class="t-h2">More every year</h2>${drawTag('width="1600" height="700"', { type: "line", title: "On the path", labels: ["2016", "2026"], series: [{ name: "Walkers", values: [40, 640] }] }, {})}` },
    ] });
    const file = async (sid) => (await fetch(`${s.url}/api/artifacts/${a.id}/files/project/slide-${sid}.html`, { cache: "no-store" })).text();
    const renders = async () => (await (await fetch(`${s.url}/api/artifacts`)).json()).length;
    const deck = async () => (await (await fetch(`${s.url}/api/artifacts/${a.id}/deck`)).json());
    const until = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(60); } };

    const { sessionId } = await b.page(1440, 900);
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__errs = []; addEventListener("error", (e) => window.__errs.push(String(e.message || e.error)));
      addEventListener("unhandledrejection", (e) => window.__errs.push(String(e.reason && e.reason.message || e.reason)));` }, sessionId);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const key = async (k, { mod = 0, code = k.length === 1 ? `Key${k.toUpperCase()}` : k, vk = k === "Tab" ? 9 : k === "Enter" ? 13 : k === "Escape" ? 27 : k === "End" ? 35 : k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0 } = {}) => {
      for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mod }, sessionId);
      if (k === "Enter" && !mod) await b.send("Input.dispatchKeyEvent", { type: "char", text: "\r", modifiers: 0 }, sessionId);
      await wait(80);
    };
    const click = async ([x, y], count = 1, mod = 0) => {
      await b.send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y, button: "none" }, sessionId);
      for (let c = 1; c <= count; c++) {
        await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", buttons: 1, clickCount: c, modifiers: mod }, sessionId);
        await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", buttons: 0, clickCount: c, modifiers: mod }, sessionId);
      }
      await wait(150);
    };
    // A point on the slide shown (1920 x 1080), where it is on the page now.
    const on = async (x, y) => run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(), k = r.width / 1920; return [r.left + ${x} * k, r.top + ${y} * k]; })()`);
    const show = async (sid) => {
      await run(`location.hash = "slide-${sid}"`);
      await until(() => run(`(() => { const f = document.querySelector('.slide-box iframe.on.ready'); return !!f && location.hash === "#slide-${sid}"; })()`), `slide ${sid} shown`);
      await wait(400);
    };
    // A picture let go at a point of the page, as a file from the desktop is.
    const drop = (x, y) => run(`(async () => { const c = document.createElement("canvas"); c.width = 40; c.height = 30; c.getContext("2d").fillRect(0, 0, 40, 30);
      const f = new File([await new Promise((r) => c.toBlob(r, "image/png"))], "new.png", { type: "image/png" }), dt = new DataTransfer(); dt.items.add(f);
      document.elementFromPoint(${x}, ${y}).dispatchEvent(new DragEvent("drop", { dataTransfer: dt, clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true })); return true; })()`);

    await b.load(sessionId, `${s.url}/a/${a.id}#slide-three`, { settle: 800 });
    await until(() => run(`!!document.querySelector('.slide-box iframe.on.ready') && document.querySelectorAll('.strip-item').length === 4`), "the deck drawn");
    await wait(500);
    const was = await renders();

    // 1. Dropped on the picture: the new one in its place, its size and place kept; still one picture, still this deck.
    await drop(...(await on(1360, 600)));
    await until(async () => /assets\/image-[^"]+\.png/.test(await file("three")), "the picture replaced");
    let t = await file("three");
    assert.equal((t.match(/<img/g) || []).length, 1, t);
    assert.match(t, /left: 960px; top: 300px; width: 800px; height: 600px/);
    assert.equal(await run("location.pathname"), `/a/${a.id}`, "still on the deck");
    // 2. Dropped on the slide away from it: a new picture there, and still no new render
    await drop(...(await on(300, 700)));
    await until(async () => ((await file("three")).match(/<img/g) || []).length === 2, "a second picture");
    assert.equal(await renders(), was, "no design was made of the dropped picture");
    assert.equal(await run("location.pathname"), `/a/${a.id}`);

    // 3. ⌘D on the picture: the copy 40 px down and to the right of it
    await click(await on(1360, 600));
    await wait(300);
    await key("d", { mod: CMD });
    await until(async () => ((await file("three")).match(/<img/g) || []).length === 3, "a copy");
    assert.match(await file("three"), /left: 1000px; top: 340px; width: 800px; height: 600px/);
    await key("Escape");

    // 4. A double-click between the first two slides in the strip: a new slide there, second
    const gap = await run(`(() => { const [x, y] = [...document.querySelectorAll('.strip-item')].map((e) => e.getBoundingClientRect()); return [x.left + x.width / 2, (x.bottom + y.top) / 2]; })()`);
    await click(gap, 2);
    await until(async () => (await deck()).deck.slides.length === 5, "a fifth slide");
    const order = (await deck()).deck.slides.map((x) => x.id);
    assert.equal(order[0], "one");
    assert.equal(order[2], "two");
    await key("Escape");
    await key("Escape");

    // 5. Tab on a bullet: a level in, and what is typed next goes on in it
    await show("two");
    // (the second bullet: the theme's padding 104, the heading 74 and 26, a gap of 22, a bullet 46)
    await click(await on(330, 294), 2);
    await wait(400);
    await key("End");
    await key("Tab");
    await until(async () => /margin-left: 2.7em">Lights every 40 metres</.test(await file("two")), "the bullet a level in");
    await wait(500);
    await b.send("Input.insertText", { text: " at night" }, sessionId);
    await wait(200);
    await key("Escape");
    await until(async () => /margin-left: 2.7em">Lights every 40 metres at night</.test(await file("two")), "typed on in it");

    // 6. ⌘K on a text: its words link, an address as typed in a doc
    await show("one");
    const words = await run(`(() => { const r = document.querySelector('.slide-box iframe.on').getBoundingClientRect(), k = r.width / 1920; return [r.left + 400 * k, r.top + 520 * k]; })()`);
    await click(words);
    await wait(300);
    await key("k", { mod: CMD });
    await until(() => run(`!!document.querySelector('.pop input[type="url"]') && document.activeElement?.type === "url"`), "the Destination field");
    await b.send("Input.insertText", { text: "river.example" }, sessionId);
    await key("Enter");
    await until(async () => /<a href="https:\/\/river.example">Ten years of the path<\/a>/.test(await file("one")), "the title linked");
    assert.equal(await run(`!!document.querySelector('#palette, .palette[open], dialog.palette')`), false, "the search didn't open");

    // 7. Two slides picked in the strip (a click, then Shift and a click): Delete takes both, one Undo brings both back
    await key("Escape");
    const thumbs = await run(`[...document.querySelectorAll('.strip-item .thumb')].map((e) => { const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })`);
    await click(thumbs[1]);
    await click(thumbs[2], 1, 8);
    await until(() => run(`document.querySelectorAll('.strip-item.picked').length === 2`), "two picked");
    await key("Backspace", { code: "Backspace", vk: 8 });
    await until(async () => (await deck()).deck.slides.length === 3, "both deleted");
    await key("z", { mod: CMD });
    await until(async () => (await deck()).deck.slides.length === 5, "both back with one Undo");

    // 8. A look for the whole deck (Properties, Deck, Look): its colours in theme.css, the chart drawn again in them
    await show("four");
    await key("Escape");
    await run(`document.querySelector('#panel-btn').click()`);
    await until(() => run(`[...document.querySelectorAll('select')].some((x) => [...x.options].some((o) => o.value === "night"))`), "the Look field");
    await run(`(() => { const x = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === "night")); x.value = "night"; x.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(async () => /--accent: #7aa2ff;/.test(await (await fetch(`${s.url}/api/artifacts/${a.id}/files/project/theme.css`, { cache: "no-store" })).text()), "the Night look");
    await until(async () => /#f4f6fb/.test(await file("four")), "the chart's words light on the dark slide");
    assert.equal((await deck()).deck.background, "#10162a");

    // 10. A new slide (⌃M) and ⌘Z at once: the slide goes again, in one press, while its heading waits for typing
    await key("Escape");
    const before = (await deck()).deck.slides.length;
    await key("m", { mod: 2 });
    await until(async () => (await deck()).deck.slides.length === before + 1, "a new slide");
    await until(() => run(`!!document.querySelector('.inspect-editing')`), "its heading ready to type");
    await key("z", { mod: CMD });
    await until(async () => (await deck()).deck.slides.length === before, "the new slide taken back with one ⌘Z");

    // 11. Another layout for a slide with words (Properties, Slide, Layout): its words in their places, one Undo
    await show("two");
    await key("Escape");
    const was2 = await file("two");
    await until(() => run(`[...document.querySelectorAll('select')].some((x) => [...x.options].some((o) => o.value === "two-columns") && x.closest('.field, label, div'))`), "the Layout field");
    await run(`(() => { const x = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === "two-columns")); x.value = "title-body"; x.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(async () => /layout-title-body/.test(await file("two")), "the new layout");
    for (const w of ["What we built", "A paved path", "Lights every 40 metres at night", "Eleven benches"]) assert.ok((await file("two")).includes(w), w);
    await key("z", { mod: CMD });
    await until(async () => (await file("two")) === was2, "one Undo puts it back as it was");

    // 12. Shift-click picks one more on a slide, ⌘G groups them: one thing to move (an arrow), in PowerPoint a group
    // too, and ⇧⌘G puts each back on the slide where it is now
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "five", html: `<h2 class="t-h2">The coast</h2><img src="../assets/old.png" alt="" style="position: absolute; left: 200px; top: 300px; width: 400px; height: 200px"><p class="t-body" style="position: absolute; left: 700px; top: 300px; width: 300px; margin: 0">Harbour at dawn</p>` }] });
    const nSlides = (await deck()).deck.slides.length;
    await until(() => run(`document.querySelectorAll('.strip-item').length === ${nSlides}`), "the new slide in the strip");
    await show("five");
    await key("Escape");
    await click(await on(400, 400));
    await click(await on(800, 320), 1, 8);
    await wait(300);
    await key("g", { mod: CMD });
    await until(async () => /<div data-oa-group style="position: absolute; left: 200px; top: 300px; width: 800px; height: 200px">\s*<img[^>]*left: 0%[^>]*>\s*<p[^>]*left: 62\.5%[^>]*>Harbour at dawn<\/p>\s*<\/div>/.test(await file("five")), "the picture and its words in one group");
    // (the slide's frame picks the new group again once it has its words: a press before that moves nothing, and is
    // pressed again only while the group still stands where it was)
    await key("ArrowRight", { code: "ArrowRight", vk: 39 });
    for (let k = 0; k < 4 && !/data-oa-group style="position: absolute; left: 201px/.test(await file("five")); k++) {
      await wait(1500);
      if (/data-oa-group style="position: absolute; left: 200px; top: 300px/.test(await file("five"))) await key("ArrowRight", { code: "ArrowRight", vk: 39 });
    }
    await until(async () => /data-oa-group style="position: absolute; left: 201px; top: 300px/.test(await file("five")), "the group moved as one");
    // what the PowerPoint export reads off the slide (viewer/measure.js): the picture and its words in one group, the
    // title in none (lib/pptx.mjs writes them as a p:grpSp: test/slides-group)
    const measured = await run(`new Promise((done) => { const u = new URL(document.querySelector('.slide-box iframe.on').src); u.searchParams.set("measure", "");
      const f = document.createElement("iframe"); f.style.cssText = "position: fixed; left: -4000px; top: 0; width: 1920px; height: 1080px; border: 0";
      addEventListener("message", function got(e) { if (e.source !== f.contentWindow || e.data?.type !== "measure") return; removeEventListener("message", got); f.remove();
        done((e.data.data?.items || []).map((it) => ({ kind: it.kind, group: it.group || 0, words: (it.paras || []).map((p) => p.runs.map((r) => r.text).join("")).join(" ") }))); });
      f.src = u.href; document.body.append(f); })`);
    const gOf = (fn) => measured.find(fn)?.group;
    assert.ok(gOf((it) => it.kind === "pic") > 0, JSON.stringify(measured));
    assert.equal(gOf((it) => /Harbour at dawn/.test(it.words)), gOf((it) => it.kind === "pic"));
    assert.equal(gOf((it) => /The coast/.test(it.words)), 0);
    await key("g", { mod: CMD | 8 });
    await until(async () => !/data-oa-group/.test(await file("five")), "ungrouped");
    t = await file("five");
    assert.match(t, /<img [^>]*left: 201px; top: 300px; width: 400px; height: 200px/);
    assert.match(t, /<p [^>]*left: 701px; top: 300px; width: 300px[^>]*>Harbour at dawn/);

    // 13. A chart from one of his sheets (the chart editor's From a sheet: a sheet and its cells): linked as an agent's
    // chart from a sheet is, so when the sheet changes the deck says so and draws it again from there
    const sh = await post("/api/artifacts", { type: "sheet", title: "Made-up path counts" });
    await post(`/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Year", "Walkers"], ["2016", 40], ["2026", 120]] }] });
    await show("two");
    await key("Escape");
    const charts = async () => chartTags(await file("two")).map((c) => c.spec);
    const had = (await charts()).length;
    await run(`document.querySelector('[data-tool="chart"]').click()`);
    await until(() => run(`!!document.querySelector('dialog.chart-edit [data-a="from"]')`), "the chart editor, with From a sheet");
    await run(`document.querySelector('dialog.chart-edit [data-a="from"]').click()`);
    await until(() => run(`[...(document.querySelector('dialog.chart-edit select[name="sheet"]')?.options || [])].some((o) => o.value === "${sh.id}")`), "his sheets to pick from");
    await run(`(() => { const x = document.querySelector('dialog.chart-edit select[name="sheet"]'); x.value = "${sh.id}"; x.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    await until(() => run(`document.querySelector('dialog.chart-edit input[name="range"]').value === "A1:B3"`), "the cells it has, filled in");
    await run(`document.querySelector('dialog.chart-edit [data-a="link"]').click()`);
    await until(() => run(`/Linked to Made-up path counts/.test(document.querySelector('dialog.chart-edit .ce-linked').textContent)`), "linked to the sheet");
    assert.deepEqual(await run(`[...document.querySelectorAll('dialog.chart-edit .ce-grid input')].map((i) => i.value)`), ["Year", "Walkers", "2016", "40", "2026", "120"]);
    await run(`document.querySelector('dialog.chart-edit [data-a="done"]').click()`);
    await until(async () => (await charts()).length === had + 1, "the chart on the slide");
    let made = (await charts()).at(-1);
    assert.deepEqual([made.from.sheet, made.from.range, made.series[0].values], [sh.id, "A1:B3", [40, 120]]);
    await post(`/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[150]] }] });
    await until(() => run(`!!document.querySelector('.chart-behind:not([hidden]) [data-redraw]')`), "the deck says the sheet has new numbers", 30000);
    await run(`document.querySelector('.chart-behind [data-redraw]').click()`);
    await until(async () => JSON.stringify((await charts()).at(-1).series[0].values) === "[40,150]", "drawn again from the sheet");

    // 9. Rehearse, from the Present menu's link: the presenter view opens with the timing running, without an error
    const errs = [];
    await b.load(sessionId, `${s.url}/viewer/presenter.html?id=${a.id}&rehearse=1`, { settle: 800 });
    await until(() => run(`document.querySelector('[data-a="rehearse"]')?.getAttribute("aria-pressed") === "true" && !document.querySelector('.pr-rh').hidden`), "rehearsing");
    errs.push(...((await run(`window.__errs || []`)) || []));
    assert.deepEqual(errs, []);
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});

// A long deck: several slides picked in the strip (a click, then Shift and a click) and dragged go together, in their order,
// one Undo puts them back; Move N slides to… from the strip's menu; ⌘F with Replace changes the words on every slide and
// in the notes, not a style or a script, and one Undo brings them back.
test("several slides picked and dragged move together; Move to…; find and replace on every slide, one Undo each", { skip, timeout: 180000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-slides-many-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const a = await post("/api/artifacts", { type: "slides", title: "Orchard year" });
    const N = 30;
    await post(`/api/artifacts/${a.id}/deck/ops`, { ops: Array.from({ length: N }, (_, i) => ({ op: "slide.add", id: `s${i + 1}`, html: `<style>.Quarterly{color:red}</style><h2 class="t-h2 Quarterly">Slide ${i + 1}</h2><p class="t-body">The Quarterly harvest &amp; the quarterly crates</p>`, notes: i === 2 ? "Quarterly figures here" : "" })) });
    const order = async () => (await (await fetch(`${s.url}/api/artifacts/${a.id}/deck`)).json()).deck.slides.map((x) => x.id);
    const file = async (sid) => (await fetch(`${s.url}/api/artifacts/${a.id}/files/project/slide-${sid}.html`, { cache: "no-store" })).text();
    const until = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(60); } };
    const { sessionId } = await b.page(1440, 900);
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__errs = []; addEventListener("error", (e) => window.__errs.push(String(e.message || e.error)));` }, sessionId);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const key = async (k, mod = 0) => { for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code: k.length === 1 ? `Key${k.toUpperCase()}` : k, windowsVirtualKeyCode: k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0, modifiers: mod }, sessionId); await wait(80); };
    await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 1200 });
    await until(() => run(`document.querySelectorAll("#slide-strip .strip-item").length === ${N}`), "the strip");
    const before = await order();

    // 1. slides 4 to 9 picked, dragged by one of them to before slide 21
    await run(`(() => { const th = document.querySelectorAll("#slide-strip .strip-item .thumb"); th[3].dispatchEvent(new MouseEvent("click", { bubbles: true })); th[8].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })); })()`);
    assert.equal(await run(`document.querySelectorAll("#slide-strip .strip-item.picked").length`), 6);
    await run(`(() => { const items = document.querySelectorAll("#slide-strip .strip-item"), dt = new DataTransfer(), list = items[0].parentElement; items[5].dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt })); items[20].scrollIntoView(); const r = items[20].getBoundingClientRect(); for (const t of ["dragover", "drop"]) list.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 5, clientY: r.top + 3 })); items[5].dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt })); })()`);
    const moved = [...before.slice(0, 3), ...before.slice(9, 20), ...before.slice(3, 9), ...before.slice(20)];
    await until(async () => (await order()).join() === moved.join(), "the six slides together before slide 21");
    await run(`document.querySelector("#slide-strip .strip-item.on .thumb").focus()`);
    await key("z", CMD);
    await until(async () => (await order()).join() === before.join(), "one Undo puts all six back");

    // 2. Move 3 slides to… slide 1: the strip's menu on a picked one says how many
    await run(`(() => { const th = document.querySelectorAll("#slide-strip .strip-item .thumb"); th[10].dispatchEvent(new MouseEvent("click", { bubbles: true })); th[12].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true })); })()`);
    assert.equal(await run(`document.querySelectorAll("#slide-strip .strip-item.picked").length`), 3);
    // (the strip may draw again as the slide shown changes: its menu is opened until it shows)
    await until(() => run(`(() => { if (![...document.querySelectorAll('[role="menuitem"]')].some((m) => /^Move$/.test(m.textContent.trim()))) document.querySelectorAll("#slide-strip .strip-more")[12].click(); return [...document.querySelectorAll('[role="menuitem"]')].some((m) => /^Move$/.test(m.textContent.trim())); })()`), "the menu");
    await run(`[...document.querySelectorAll('[role="menuitem"]')].find((m) => /^Move$/.test(m.textContent.trim())).click()`);
    await until(() => run(`[...document.querySelectorAll('[role="menuitem"]')].some((m) => /Move 3 slides to/.test(m.textContent))`), "Move 3 slides to…");
    await run(`[...document.querySelectorAll('[role="menuitem"]')].find((m) => /Move 3 slides to/.test(m.textContent)).click()`);
    await until(() => run(`!!document.querySelector("dialog[open] input")`), "the number asked");
    await run(`(() => { const i = document.querySelector("dialog[open] input"); i.value = "1"; i.dispatchEvent(new Event("input", { bubbles: true })); [...document.querySelectorAll("dialog[open] button")].find((x) => x.textContent.trim() === "Move").click(); })()`);
    await until(async () => (await order()).slice(0, 4).join() === [before[10], before[11], before[12], before[0]].join(), "slides 11 to 13 first, in their order");
    await run(`document.querySelector("#slide-strip .strip-item.on .thumb").focus()`);
    await key("z", CMD);
    await until(async () => (await order()).join() === before.join(), "one Undo");

    // 3. find and replace: every "quarterly", any case, in the words and the notes; the class and the style stay
    await run(`document.activeElement?.blur?.()`);
    // (Find reads every slide's words in one request with the deck, and Replace takes them, none read again before it saves: on the site each request takes its turn, and 120 slides read one by one took 7 s)
    await run(`(() => { window.__reads = 0; const f = window.fetch; window.fetch = function (u, o) { if (/deck\\/ops/.test(String(u))) window.__sent = true; else if (!window.__sent && /slide-[^/?]*\\.html/.test(String(u))) window.__reads++; return f.apply(this, arguments); }; })()`);
    await key("f", CMD);
    await until(() => run(`!!document.querySelector("#find-bar input")`), "the find bar");
    await run(`(() => { const i = document.querySelector("#find-bar input"); i.value = "quarterly"; i.dispatchEvent(new Event("input", { bubbles: true })); })()`);
    await until(() => run(`/of ${N * 2 + 1}\\b/.test(document.querySelector("#find-bar .count").textContent)`), "a match for each one, the notes too");
    { const n = await run(`window.__reads`); assert.ok(n < 3, `Find read the slides one by one: ${n}`); }
    await run(`window.__reads = 0`);
    await run(`(() => { document.querySelector('#find-bar [data-f="more"]').click(); const r = document.querySelector("#find-bar .rrow input"); r.value = "Yearly"; document.querySelector('#find-bar [data-f="all"]').click(); })()`);
    await until(() => run(`/Replaced ${N * 2 + 1}/.test(document.querySelector("#find-bar .count").textContent)`), "replaced, and said how many");
    { const n = await run(`window.__reads`); assert.ok(n < 3, `the slides weren't all read again: ${n}`); }
    const now = await file("s7");
    assert.match(now, /The Yearly harvest &amp; the Yearly crates/);
    assert.match(now, /<style>\.Quarterly\{color:red\}<\/style><h2 class="t-h2 Quarterly">Slide 7<\/h2>/);
    assert.equal((await (await fetch(`${s.url}/api/artifacts/${a.id}/deck`)).json()).deck.slides[2].notes, "Yearly figures here");
    await key("Escape");
    await run(`document.querySelector("#slide-strip .strip-item.on .thumb").focus()`);
    await key("z", CMD);
    await until(async () => /The Quarterly harvest &amp; the quarterly crates/.test(await file("s7")) && /The Quarterly harvest/.test(await file("s30")), "one Undo brings every slide's words back");
    assert.deepEqual(await run(`window.__errs`), []);
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
