// A press just off a pin is the pin's (viewer/comments.js nearPin): with the mouse or a pen, in a ring around it (every
// 45 degrees at 2, 5 and 8 px from its box, and in its round corners), at 10%, 30%, 100% and 400%, a drag moves only
// the comment, never the board under it. 14 px away a drag is the board's: it moves it once the board is selected (a press-drag on one that isn't never moves it). Two pins close
// together: the nearer one. A board's name next to a pin stays the name's, a small sticky at a low zoom can still be
// taken, a still press opens the thread, and before a press the pin is lit and the cursor a hand. On a whiteboard and
// a slide too. Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a press within 8 px of a pin takes the pin, on a design, a whiteboard and a slide", { skip, timeout: 300000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-near-pin-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (p, body, method = body ? "POST" : "GET") => (await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) })).json();
  try {
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S)).result?.value;
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { if (await run(expr)) return; await wait(50); } assert.fail(what); };
    const mouse = (type, x, y, pen = false, buttons = 1) => b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !buttons ? "none" : "left", buttons: type === "mouseReleased" ? 0 : buttons, clickCount: 1, ...(pen ? { pointerType: "pen" } : {}) }, S);
    const drag = async ([x, y], [dx, dy], pen = false) => {
      await mouse("mouseMoved", x, y, pen, 0);
      await mouse("mousePressed", x, y, pen);
      for (let k = 1; k <= 6; k++) { await mouse("mouseMoved", x + (dx * k) / 6, y + (dy * k) / 6, pen); await wait(16); }
      await mouse("mouseReleased", x + dx, y + dy, pen);
    };
    const pinBox = (tid) => run(`(() => { const p = document.querySelector('.pin[data-thread="${tid}"]'); if (!p || !p.offsetParent) return null; const r = p.getBoundingClientRect(); return r.width ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; })()`);
    // A point d px from the pin's box, in the direction deg from its middle.
    const ring = (r, deg, d) => {
      const cx = (r.l + r.r) / 2, cy = (r.t + r.b) / 2, ux = Math.cos((deg * Math.PI) / 180), uy = -Math.sin((deg * Math.PI) / 180);
      const off = (t) => Math.hypot(Math.max(r.l - (cx + ux * t), 0, cx + ux * t - r.r), Math.max(r.t - (cy + uy * t), 0, cy + uy * t - r.b));
      let lo = 0, hi = 200;
      for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (off(m) < d) lo = m; else hi = m; }
      return [cx + ux * hi, cy + uy * hi];
    };
    const anchorOf = async (aid, tid) => (await call(`/api/artifacts/${aid}/comments`)).threads.find((x) => x.id === tid).anchor;
    const moved = async (aid, tid, was, what) => {
      for (let i = 0; i < 40; i++) { const now = await anchorOf(aid, tid); if (JSON.stringify(now) !== JSON.stringify(was)) return now; await wait(50); }
      assert.fail(`${what}: the comment didn't move`);
    };
    const open = async (a) => { await b.load(S, `${s.url}${a.url}`, { settle: 900 }); };
    const pinThere = async (tid) => { for (let i = 0; i < 100; i++) { const r = await pinBox(tid); if (r) return r; await wait(50); } assert.fail("the pin is on the page"); };

    // ---------- a design: a big board, so that even at 10% the whole margin counts
    const design = await call("/api/artifacts", { type: "design", title: "Near a pin" });
    await call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "desk.dc.html", entry: { x: 0, y: 0, w: 1440, h: 1000, title: "Desk" }, html: "<!doctype html><html><body><h1>Desk</h1></body></html>" }] });
    const boardAt = async () => { const c = (await call(`/api/artifacts/${design.id}/canvas`)).canvas.boards["desk.dc.html"]; return [c.x, c.y]; };
    const t = await call(`/api/artifacts/${design.id}/comments`, { text: "Too loud", anchor: { board: "desk.dc.html", x: 700, y: 500 }, page: "p1" });
    await open(design);
    await pinThere(t.id);
    let sign = 1;
    for (const z of [0.1, 0.3, 1, 4]) {
      let an = await anchorOf(design.id, t.id);
      await run(`window.openRender.centerOn(${an.x}, ${an.y}, ${z})`);
      await wait(250);
      const presses = [];
      for (const d of [2, 5, 8]) for (let deg = 0; deg < 360; deg += 45) presses.push([`${deg} deg at ${d} px`, (r) => ring(r, deg, d)]);
      // its round corners: inside its box, off its drawn shape
      presses.push(["round top left", (r) => [r.l + 1.5, r.t + 1.5]], ["round top right", (r) => [r.r - 1.5, r.t + 1.5]], ["round lower right", (r) => [r.r - 1.5, r.b - 1.5]]);
      for (const [what, at] of presses) {
        const r = await pinThere(t.id);
        const board = await boardAt();
        await drag(at(r), [36 * sign, 24 * sign]);
        sign = -sign;
        an = await moved(design.id, t.id, an, `${z * 100}%, ${what}`);
        assert.deepEqual(await boardAt(), board, `${z * 100}%, ${what}: the board stays`);
      }
      // 14 px away: the board's. Not selected, a drag there doesn't move it (it draws a box); a click selects it, and
      // then a drag there moves it, the comment on it with it, and back again.
      {
        const r = await pinThere(t.id), board = await boardAt();
        await run(`document.querySelector("#stage").dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))`);
        await drag(ring(r, 200, 14), [30, 20]);
        await wait(300);
        assert.deepEqual(await boardAt(), board, `${z * 100}%: 14 px away, the board not selected, it stays`);
        const [cx, cy] = ring(r, 200, 14);
        for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await mouse(type, cx, cy, false, type === "mouseMoved" ? 0 : 1);
        await wait(150);
      }
      for (const dir of [1, -1]) {
        const r = await pinThere(t.id), board = await boardAt();
        await drag(ring(r, 200, 14), [30 * dir, 20 * dir]);
        let now = board;
        for (let i = 0; i < 40 && JSON.stringify(now) === JSON.stringify(board); i++) { await wait(50); now = await boardAt(); }
        assert.notDeepEqual(now, board, `${z * 100}%: 14 px away the board moves`);
        assert.deepEqual(await anchorOf(design.id, t.id), an, `${z * 100}%: and the comment stays on it where it was`);
      }
    }
    await run(`window.openRender.centerOn(${(await anchorOf(design.id, t.id)).x}, ${(await anchorOf(design.id, t.id)).y}, 1)`);
    await wait(250);

    // With a pen, too.
    let an = await anchorOf(design.id, t.id);
    await drag(ring(await pinThere(t.id), 90, 6), [30, 20], true);
    an = await moved(design.id, t.id, an, "a pen");

    // Before a press: lit, and the cursor a hand; 14 px away neither.
    let r = await pinThere(t.id);
    await mouse("mouseMoved", ...ring(r, 0, 6), false, 0);
    await until(`document.querySelector('.pin[data-thread="${t.id}"]').classList.contains("near") && document.body.classList.contains("pin-near") && getComputedStyle(document.querySelector(".board")).cursor === "pointer"`, "lit before the press");
    await mouse("mouseMoved", ...ring(r, 0, 14), false, 0);
    await until(`!document.querySelector(".pin.near") && !document.body.classList.contains("pin-near")`, "not lit 14 px away");

    // A still press (a wobble of 2 px) opens the thread, and nothing moves.
    r = await pinThere(t.id);
    const [sx, sy] = ring(r, 180, 5);
    await mouse("mouseMoved", sx, sy, false, 0); await mouse("mousePressed", sx, sy); await mouse("mouseMoved", sx + 2, sy + 1); await mouse("mouseReleased", sx + 2, sy + 1);
    await until(`!!document.querySelector(".c-thread") && document.querySelector(".c-thread").offsetParent !== null`, "the thread opens");
    assert.deepEqual(await anchorOf(design.id, t.id), an, "a still press moves nothing");
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    await wait(200);

    // Two pins 8 px apart: a press between them, nearer the first, takes the first.
    r = await pinThere(t.id);
    const w = await run(`window.openRender.view`);
    const t2 = await call(`/api/artifacts/${design.id}/comments`, { text: "And this", anchor: { board: "desk.dc.html", x: an.x + (r.r - r.l + 8) / w.z, y: an.y }, page: "p1" });
    await open(design);
    await run(`window.openRender.centerOn(${an.x}, ${an.y}, 1)`);
    await wait(300);
    r = await pinThere(t.id);
    const r2 = await pinThere(t2.id);
    assert.ok(r2.l - r.r > 4 && r2.l - r.r < 12, `the two pins are close: ${r2.l - r.r} px apart`);
    const an2 = await anchorOf(design.id, t2.id);
    await drag([r.r + 2.5, (r.t + r.b) / 2], [0, 40]);
    an = await moved(design.id, t.id, an, "the nearer of two");
    assert.deepEqual(await anchorOf(design.id, t2.id), an2, "the other stays");

    // A board's name right under a pin stays the name's: a drag from it moves the board, not the comment.
    await run(`window.openRender.centerOn(40, 0, 1)`);
    await wait(300);
    const label = await run(`(() => { const l = document.querySelector(".board-label"); const x = l.getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; })()`);
    const v = await run(`(() => { const s = document.querySelector("#stage").getBoundingClientRect(), v = window.openRender.view; return { x: s.left, y: s.top, ...v }; })()`);
    // on the canvas 3 px above the name: the pin stands on that point, over the name
    const t3 = await call(`/api/artifacts/${design.id}/comments`, { text: "The top", anchor: { x: (label.l + 20 - v.x - v.tx) / v.z, y: (label.t - 3 - v.y - v.ty) / v.z }, page: "p1" });
    await open(design);
    await run(`window.openRender.centerOn(40, 0, 1)`);
    await wait(300);
    r = await pinThere(t3.id);
    const px = Math.min(Math.max((r.l + r.r) / 2, label.l + 2), label.r - 2), py = label.t + 2;
    const gap = Math.hypot(Math.max(r.l - px, 0, px - r.r), Math.max(r.t - py, 0, py - r.b));
    assert.ok(gap <= 8, `the name is within 8 px of the pin (${gap.toFixed(1)} px)`);
    const an3 = await anchorOf(design.id, t3.id), board = await boardAt();
    await drag([px, py], [30, 20]);
    let now = board;
    for (let i = 0; i < 40 && JSON.stringify(now) === JSON.stringify(board); i++) { await wait(50); now = await boardAt(); }
    assert.notDeepEqual(now, board, "a drag from the name moves the board");
    assert.deepEqual(await anchorOf(design.id, t3.id), an3, "and not the comment");

    // ---------- a whiteboard: the ring at 100%, and a small sticky at 20% can still be taken beside its pin
    const wb = await call("/api/artifacts", { type: "whiteboard", title: "Near a pin" });
    await call(`/api/artifacts/${wb.id}/board/ops`, { ops: [{ op: "item.add", id: "n1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Hot showers", fill: "yellow" } }] });
    const itemAt = async () => { const it = (await call(`/api/artifacts/${wb.id}/board`)).board.items.n1; return [it.x, it.y]; };
    const tw = await call(`/api/artifacts/${wb.id}/comments`, { text: "Too loud", anchor: { item: "n1", x: 90, y: 90 }, page: "p1" });
    await open(wb);
    await run(`window.openRender.centerOn(90, 90, 1)`);
    await wait(300);
    an = await anchorOf(wb.id, tw.id);
    for (let deg = 0; deg < 360; deg += 45) {
      const sticky = await itemAt();
      await drag(ring(await pinThere(tw.id), deg, 5), [20 * sign, 14 * sign]);
      sign = -sign;
      an = await moved(wb.id, tw.id, an, `whiteboard, ${deg} deg`);
      assert.deepEqual(await itemAt(), sticky, `whiteboard, ${deg} deg: the sticky stays`);
    }
    await call(`/api/artifacts/${wb.id}/comments/${tw.id}`, { anchor: { item: "n1", x: 90, y: 90 } }, "PATCH");
    await open(wb);
    await run(`window.openRender.centerOn(90, 90, 0.2)`);
    await wait(300);
    r = await pinThere(tw.id);
    const sb = await run(`(() => { const x = document.querySelector(".wb-sticky").getBoundingClientRect(); return { l: x.left, t: x.top, r: x.right, b: x.bottom }; })()`);
    // On the sticky, 5 px off the pin: at 20% the sticky is 36 px, so its own.
    const on = [Math.max(sb.l + 2, r.l - 4), Math.min(sb.b - 2, r.b + 3)];
    assert.ok(on[0] < r.l && on[0] > sb.l && on[1] < sb.b, "a point on the sticky beside the pin");
    const before = await itemAt(), anw = await anchorOf(wb.id, tw.id);
    await drag(on, [30, 20]);
    now = before;
    for (let i = 0; i < 40 && JSON.stringify(now) === JSON.stringify(before); i++) { await wait(50); now = await itemAt(); }
    assert.notDeepEqual(now, before, `a small sticky at 20% is still taken beside its pin: ${JSON.stringify({ on, r, sb, at: await run(`document.elementFromPoint(${on[0]}, ${on[1]})?.className`), an: await anchorOf(wb.id, tw.id), anw })}`);
    assert.deepEqual(await anchorOf(wb.id, tw.id), anw, "and its comment rides along");

    // ---------- a slide, as it is shown
    const deck = await call("/api/artifacts", { type: "slides", title: "Near a pin" });
    await call(`/api/artifacts/${deck.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Garden plan", subtitle: "Spring" } }] });
    const deckNow = async () => JSON.stringify((await call(`/api/artifacts/${deck.id}/deck`)).deck);
    const ts = await call(`/api/artifacts/${deck.id}/comments`, { text: "Too loud", anchor: { board: "one", x: 300, y: 200 }, page: "p1" });
    await open(deck);
    an = await anchorOf(deck.id, ts.id);
    for (let deg = 0; deg < 360; deg += 45) {
      const was = await deckNow();
      await drag(ring(await pinThere(ts.id), deg, 5), [20 * sign, 14 * sign]);
      sign = -sign;
      an = await moved(deck.id, ts.id, an, `slide, ${deg} deg`);
      assert.equal(await deckNow(), was, `slide, ${deg} deg: the slide stays as it was`);
    }
  } finally { b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
