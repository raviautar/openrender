// A design in a real Chrome, done the way Figma people do it without thinking (viewer/inspect-more.js, edit.js,
// pictures.js, panel.js): ⌘D puts a card's copy beside it and again the same step; ⌥-drag leaves the card and drops a
// copy; ⇧-click picks another and a fill goes to both; a button's words link to another artboard and keep their look; a
// picture let go on a picture takes its place; a colour of two artboards changed everywhere in them; an artboard made
// bigger over others moves to clear space. Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
// Made-up words.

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
const CMD = process.platform === "darwin" ? 4 : 2, ALT = 1, SHIFT = 8;
// a 4 x 3 picture
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEklEQVR4nGNgYGD4z8DAwMDAAAAMAAH0OvX9AAAAAElFTkSuQmCC", "base64");
const page = (body) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><x-dc>${body}</x-dc></body></html>`;
const card = (l, t) => `<div data-oa-shape="rect" style="position: absolute; left: ${l}px; top: ${t}px; margin: 0; width: 141px; height: 115px; background: #e4e7ee"></div>`;

test("⌘D, ⌥-drag, ⇧-click, a link to a screen, a picture swapped, a colour everywhere and a bigger artboard, as in Figma", { skip, timeout: 240000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-design-habits-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  try {
    const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
    const d = await post("/api/artifacts", { type: "design", title: "Seed swap" });
    await fetch(`${s.url}/api/artifacts/${d.id}/files/assets/old.png`, { method: "PUT", body: PNG, headers: { "content-type": "image/png" } });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [
      { op: "board.add", file: "w.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Welcome" }, html: page(`${card(29, 101)}${card(29, 420)}<p style="position: absolute; left: 40px; top: 760px; margin: 0; font-size: 28px; color: #111827">Join</p><img src="../assets/old.png" alt="" style="position: absolute; left: 39px; top: 580px; width: 312px; height: 150px; margin: 0; object-fit: cover">`) },
      { op: "board.add", file: "l.dc.html", entry: { x: 470, y: 0, w: 390, h: 844, title: "List" }, html: page(`${card(29, 101)}<button style="position: absolute; left: 40px; top: 700px; width: 300px; height: 48px; margin: 0; font-size: 20px">Donate a tool</button>`) },
      { op: "board.add", file: "x.dc.html", entry: { x: -470, y: 0, w: 390, h: 844, title: "Extra" }, html: page("") },
    ] });
    const file = async (f) => (await fetch(`${s.url}/api/artifacts/${d.id}/files/project/${f}`, { cache: "no-store" })).text();
    const canvas = async () => (await (await fetch(`${s.url}/api/artifacts/${d.id}/canvas`)).json()).canvas;
    const until = async (fn, what, ms = 15000) => { const t = Date.now(); for (;;) { const v = await fn(); if (v) return v; if (Date.now() - t > ms) throw new Error(`waited too long: ${what}`); await wait(80); } };
    const tops = async (f) => [...(await file(f)).matchAll(/data-oa-shape="rect" style="position: absolute; left: (\d+)px; top: (\d+)px/g)].map((m) => `${m[1]},${m[2]}`).join(" ");

    const { sessionId: S } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const key = async (k, mod = 0) => {
      const code = k.length === 1 ? `Key${k.toUpperCase()}` : k, vk = k === "Enter" ? 13 : k === "Escape" ? 27 : k === "Tab" ? 9 : k === "F6" ? 117 : k.length === 1 ? k.toUpperCase().charCodeAt(0) : 0;
      for (const type of ["rawKeyDown", "keyUp"]) await b.send("Input.dispatchKeyEvent", { type, key: k, code, windowsVirtualKeyCode: vk, modifiers: mod }, S);
      await wait(250);
    };
    const mouse = (type, [x, y], o = {}) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !o.buttons ? "none" : "left", buttons: type === "mouseReleased" ? 0 : (o.buttons ?? 0), clickCount: o.count || 1, modifiers: o.mod || 0 }, S);
    const click = async (p, count = 1, mod = 0) => {
      await mouse("mouseMoved", p);
      for (let c = 1; c <= count; c++) { await mouse("mousePressed", p, { buttons: 1, count: c, mod }); await mouse("mouseReleased", p, { count: c, mod }); }
      await wait(350);
    };
    const drag = async (from, to, mod = 0) => {
      await mouse("mouseMoved", from, { mod });
      await mouse("mousePressed", from, { buttons: 1, mod });
      for (let n = 1; n <= 12; n++) { await mouse("mouseMoved", [from[0] + ((to[0] - from[0]) * n) / 12, from[1] + ((to[1] - from[1]) * n) / 12], { buttons: 1, mod }); await wait(20); }
      await mouse("mouseReleased", to, { mod });
      await wait(400);
    };
    // A point of an artboard (its own pixels), on the page now.
    const on = (f, x, y) => run(`(() => { const r = document.querySelector('.board[data-file="${f}"]').getBoundingClientRect(), k = r.width / 390; return [r.left + ${x} * k, r.top + ${y} * k]; })()`);
    const button = (b) => run(`(() => { const e = [...document.querySelectorAll("#el-bar [data-b=${b}]")].find((e) => e.offsetParent); if (!e) return null; const r = e.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
    // An element of an artboard selected, as by hand: a double-click goes in (a shape or a text to its words), Escape out of the words.
    const pick = async (f, x, y) => { await key("Escape"); await key("Escape"); await key("Escape"); await click(await on(f, x, y), 2); await wait(400); await key("Escape"); await wait(300); };

    await b.load(S, `${s.url}/a/${d.id}`, { settle: 1500 });
    await until(() => run(`document.querySelectorAll(".board iframe").length === 3 && !!window.openRender?.view`), "the design drawn");
    await run("window.openRender.fit()");
    await wait(1500);

    // 0. No blue ring round the canvas from keys used on it (Tab goes from artboard to artboard); it shows for whoever
    // comes to the canvas with F6 or Tab from the bars
    const ring = () => run(`getComputedStyle(document.querySelector("#stage"), "::after").boxShadow`);
    await click([1300, 450]);
    assert.equal(await run("document.activeElement.id"), "stage");
    await key("Tab");
    await key("Tab");
    assert.equal(await run("document.activeElement.id"), "stage");
    assert.equal(await ring(), "none", "no ring after Tab on the canvas");
    await key("F6", SHIFT);
    assert.notEqual(await run("document.activeElement.id"), "stage");
    await key("F6");
    assert.equal(await run("document.activeElement.id"), "stage");
    assert.match(await ring(), /inset/, "the ring where F6 landed");
    await key("Tab");
    assert.equal(await ring(), "none", "gone once keys are used on it");

    // 1. ⌘D twice on the card: beside it, then a row under it (no room for a third beside)
    await pick("w.dc.html", 100, 150);
    await key("d", CMD);
    await until(async () => (await tops("w.dc.html")).includes("186,101"), "the copy beside it");
    await key("d", CMD);
    await until(async () => (await tops("w.dc.html")).includes("29,232"), "the next under the row");
    await key("z", CMD); await key("z", CMD);
    await until(async () => (await tops("w.dc.html")) === "29,101 29,420", "both undone");

    // 2. ⌥ and a drag: the card stays, a copy where it was let go; ⌘D then the same step again
    await pick("w.dc.html", 100, 150);
    await drag(await on("w.dc.html", 100, 150), await on("w.dc.html", 300, 150), ALT);
    await until(async () => /^29,101 \d+,101 29,420$/.test(await tops("w.dc.html")), "a copy to the right, the card where it was");
    const x1 = +(await tops("w.dc.html")).split(" ")[1].split(",")[0];
    assert.ok(Math.abs(x1 - 229) <= 8, `the copy at ${x1}`);
    await key("d", CMD);
    await until(async () => (await tops("w.dc.html")).split(" ").length === 4, "⌘D after it");
    // no room for a third to the right: a row under, from the left, with the same gap between them
    assert.match(await tops("w.dc.html"), new RegExp(`29,${101 + 115 + x1 - 29 - 141}`));
    await key("z", CMD); await key("z", CMD);
    await until(async () => (await tops("w.dc.html")) === "29,101 29,420", "both undone");

    // 3. ⇧-click picks the other card too; a fill from the bar goes to both, one step
    await pick("w.dc.html", 100, 150);
    await click(await on("w.dc.html", 100, 470), 1, SHIFT);
    await click(await button("fill"));
    await click(await run(`(() => { const r = document.querySelector('.pop button[aria-label="#30a46c"]').getBoundingClientRect(); return [r.left + 5, r.top + 5]; })()`));
    await until(async () => ((await file("w.dc.html")).match(/#30a46c/g) || []).length === 2, "both cards filled");
    await key("Escape"); await key("z", CMD);
    await until(async () => !(await file("w.dc.html")).includes("#30a46c"), "one undo");

    // 4. The button's words go to the List screen when played, and look as they did
    await pick("w.dc.html", 60, 780);
    await click(await button("link"));
    await click(await run(`(() => { const b = [...document.querySelectorAll(".pop [role=menuitemradio]")].find((b) => b.textContent.includes("List")); const r = b.getBoundingClientRect(); return [r.left + 20, r.top + r.height / 2]; })()`));
    await until(async () => (await file("w.dc.html")).includes(`<a href="#play-l.dc.html" style="color: inherit; text-decoration: none">Join</a>`), "the link");
    // its arrow to the List screen shows while it (or its artboard, or List) is picked, and not otherwise; ⇧K shows all
    const arrows = () => run(`document.querySelector(".link-arrows")?.dataset.links || ""`);
    const drawn = () => run(`document.querySelectorAll(".link-arrows g path").length`);
    await until(async () => /^w\.dc\.html\|[\d,]+\|l\.dc\.html$/.test(await arrows()), "the arrow from the picked button");
    assert.equal(await drawn(), 1);
    await key("Escape"); await key("Escape"); await key("Escape");
    await click([1300, 450]);
    await until(async () => (await arrows()) === "", "no arrow with nothing picked");
    await click(await run(`(() => { const r = document.querySelector('.board-label[data-file="l.dc.html"]').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; })()`));
    await until(async () => /l\.dc\.html$/.test(await arrows()), "the arrow into the screen picked");
    await click([1300, 450]);
    await until(async () => (await arrows()) === "", "none again");
    await key("K", SHIFT);
    await until(async () => /l\.dc\.html$/.test(await arrows()), "every link with ⇧K");
    await key("K", SHIFT);
    await until(async () => (await arrows()) === "", "and off again");

    // 5. A picture let go on the picture takes its place: still one picture
    await key("Escape"); await key("Escape"); await key("Escape");
    const [px, py] = await on("w.dc.html", 195, 650);
    await run(`(async () => { const c = document.createElement("canvas"); c.width = 40; c.height = 30; c.getContext("2d").fillRect(0, 0, 40, 30);
      const f = new File([await new Promise((r) => c.toBlob(r, "image/png"))], "new.png", { type: "image/png" }), dt = new DataTransfer(); dt.items.add(f);
      document.elementFromPoint(${px}, ${py}).dispatchEvent(new DragEvent("drop", { dataTransfer: dt, clientX: ${px}, clientY: ${py}, bubbles: true, cancelable: true })); return true; })()`);
    await until(async () => !(await file("w.dc.html")).includes("old.png"), "the picture swapped");
    assert.equal(((await file("w.dc.html")).match(/<img /g) || []).length, 1);

    // 6. Both phones picked, their grey changed in the panel's Colours: everywhere in both
    await key("Escape"); await key("Escape"); await key("Escape");
    const title = (f) => run(`(() => { const r = document.querySelector('.board-label[data-file="${f}"]').getBoundingClientRect(); return [r.left + 8, r.top + r.height / 2]; })()`);
    await click(await title("w.dc.html"));
    await click(await title("l.dc.html"), 1, SHIFT);
    // (what he has picked goes to the server in words, for his agent's get_canvas)
    await until(async () => (await (await fetch(`${s.url}/api/artifacts/${d.id}/selected`)).json()).items.join() === "the artboard Welcome (w.dc.html),the artboard List (l.dc.html)", "the two artboards said to the server");
    await click(await run(`(() => { const r = document.querySelector("#panel-btn").getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`));
    const hex = await until(() => run(`(() => { const i = [...document.querySelectorAll(".sp-sec input.hex")].find((i) => /E4E7EE/i.test(i.value)); if (!i) return null; const r = i.getBoundingClientRect(); return [r.left + 30, r.top + r.height / 2]; })()`), "the grey in Colours");
    await click(hex, 3);
    await b.send("Input.insertText", { text: "#d6409f" }, S);
    await key("Enter");
    await until(async () => (await file("w.dc.html")).includes("#d6409f") && (await file("l.dc.html")).includes("#d6409f"), "the grey changed in both");
    assert.ok(!/#e4e7ee/i.test((await file("w.dc.html")) + (await file("l.dc.html"))), "no grey left");
    // one ⌘Z takes it back in both
    await key("Escape");
    await key("z", CMD);
    await until(async () => /#e4e7ee/i.test(await file("w.dc.html")) && /#e4e7ee/i.test(await file("l.dc.html")), "both grey again after one undo");
    assert.ok(!/#d6409f/.test((await file("w.dc.html")) + (await file("l.dc.html"))));
    await key("z", CMD | SHIFT);
    await until(async () => (await file("w.dc.html")).includes("#d6409f") && (await file("l.dc.html")).includes("#d6409f"), "both again after one redo");

    // 7. The Extra artboard made a desktop: it would cover Welcome; it goes to clear space, and says so
    await key("Escape"); await key("Escape");
    await click(await title("x.dc.html"));
    await until(() => run(`!!document.querySelector("select[name=board-size]")`), "the size list");
    await run(`(() => { const s = document.querySelector("select[name=board-size]"); s.value = "1440x900"; s.dispatchEvent(new Event("change", { bubbles: true })); })()`);
    const x = await until(async () => { const c = await canvas(); return c.boards["x.dc.html"].w === 1440 && c.boards["x.dc.html"]; }, "the desktop size");
    const all = Object.entries((await canvas()).boards).filter(([f]) => f !== "x.dc.html").map(([, o]) => o);
    assert.ok(all.every((o) => x.x >= o.x + o.w || o.x >= x.x + x.w || x.y >= o.y + o.h || o.y >= x.y + x.h), `it covers none: ${JSON.stringify(x)}`);
    assert.match(await run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ")`), /moved to clear space/);

    // 8. A picture let go in the narrow gap between two artboards goes on neither: the nearest clear spot
    await key("Escape"); await key("Escape");
    await run("window.openRender.fit()");
    await wait(800);
    const [gx, gy] = await run(`(() => { const a = document.querySelector('.board[data-file="w.dc.html"]').getBoundingClientRect(), b = document.querySelector('.board[data-file="l.dc.html"]').getBoundingClientRect(); return [(a.right + b.left) / 2, a.top + a.height / 2]; })()`);
    await run(`(async () => { const c = document.createElement("canvas"); c.width = 120; c.height = 90; c.getContext("2d").fillRect(0, 0, 120, 90);
      const f = new File([await new Promise((r) => c.toBlob(r, "image/png"))], "gap.png", { type: "image/png" }), dt = new DataTransfer(); dt.items.add(f);
      document.elementFromPoint(${gx}, ${gy}).dispatchEvent(new DragEvent("drop", { dataTransfer: dt, clientX: ${gx}, clientY: ${gy}, bubbles: true, cancelable: true })); return true; })()`);
    const pic = await until(async () => Object.values((await canvas()).notes || {}).find((n) => n.kind === "image"), "the picture on the design");
    const boards = Object.values((await canvas()).boards);
    assert.ok(boards.every((o) => pic.x >= o.x + o.w || o.x >= pic.x + pic.w || pic.y >= o.y + o.h || o.y >= pic.y + pic.h), `on no artboard: ${JSON.stringify(pic)}`);

    // 9. A button's word typed over (the double-click picks it): the spaces stay (Chrome takes a space in a button as a press of it)
    await key("Escape"); await key("Escape"); await key("Escape");
    await click(await on("l.dc.html", 190, 724), 2);
    await wait(500);
    for (const ch of "Lend or give") {
      const sp = ch === " ", k = { key: ch, code: sp ? "Space" : `Key${ch.toUpperCase()}`, windowsVirtualKeyCode: sp ? 32 : ch.toUpperCase().charCodeAt(0) };
      await b.send("Input.dispatchKeyEvent", { type: "keyDown", text: ch, unmodifiedText: ch, ...k }, S);
      await b.send("Input.dispatchKeyEvent", { type: "keyUp", ...k }, S);
      await wait(40);
    }
    await key("Escape");
    await until(async () => /<button[^>]*>Lend or give a tool<\/button>/.test(await file("l.dc.html")), "the button's new words, with their spaces").catch(async (e) => { throw new Error(`${e.message}: ${(await file("l.dc.html")).match(/<button[^>]*>[^<]*<\/button>/)?.[0]}`); });

    // 10. He types in it again while an agent's rewrite of that artboard lands (a link put above it, the button made a
    // link): his words go on that link, and the agent's change stays
    const typeWord = async (w) => { for (const ch of w) { await b.send("Input.insertText", { text: ch }, S); await wait(60); } };
    await key("Escape"); await key("Escape"); await key("Escape");
    await click(await on("l.dc.html", 70, 724), 2);
    await wait(500);
    await typeWord("Share");
    const rewritten = (await file("l.dc.html")).replace(/<button([^>]*)>([^<]*)<\/button>/, `<a href="#see" style="position: absolute; left: 40px; top: 640px; margin: 0">See all</a><a href="#give"$1>$2</a>`);
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/l.dc.html`, { method: "PUT", body: rewritten, headers: { "x-openrender-session": "habits-agent", "x-openrender-agent": "Claude" } });
    await wait(600);
    await typeWord("d");
    await key("Escape");
    await until(async () => /<a href="#give"[^>]*>Shared or give a tool<\/a>/.test(await file("l.dc.html")), "his words on the agent's link").catch(async (e) => { throw new Error(`${e.message}: ${(await file("l.dc.html")).match(/<body[\s\S]*<\/body>/)?.[0].slice(-400)}`); });
    assert.match(await file("l.dc.html"), /See all/);

    // 11. A comment on the words "Join"; an agent moves them up 160 px: the pin goes with them
    await key("Escape"); await key("Escape"); await key("Escape");
    await key("c");
    await click(await on("w.dc.html", 60, 780));
    await wait(800);
    await b.send("Input.insertText", { text: "bigger" }, S);
    await key("Enter");
    const anchored = await until(async () => (await (await fetch(`${s.url}/api/artifacts/${d.id}/comments`)).json()).threads.find((t) => t.anchor?.words === "Join"), "the comment on the words Join");
    await key("Escape");
    const pinAt = () => run(`(() => { const p = [...document.querySelectorAll(".pin")].find((e) => !e.classList.contains("draft")); return p ? p.getBoundingClientRect().top : null; })()`);
    const z = await run("window.openRender.view.z"), y0 = await pinAt();
    await fetch(`${s.url}/api/artifacts/${d.id}/files/project/w.dc.html`, { method: "PUT", body: (await file("w.dc.html")).replace("top: 760px; margin: 0; font-size: 28px", "top: 600px; margin: 0; font-size: 28px"), headers: { "x-openrender-session": "habits-agent", "x-openrender-agent": "Claude" } });
    await until(async () => Math.abs((await pinAt()) - (y0 - 160 * z)) < 3, `the pin up with its words (${anchored.id})`).catch(async (e) => { throw new Error(`${e.message}: ${y0} -> ${await pinAt()}, z ${z}`); });
  } finally {
    b.close();
    await s.stop();
    await wait(500);
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});
