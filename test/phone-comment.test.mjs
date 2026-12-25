// Commenting from a phone. The send arrow (viewer/send-box.js) is never a disabled button and a tap reads the box
// itself, so words a phone keyboard put there without the events a computer's keyboard sends still post. A comment's
// box (viewer/comments.js cardSpot) never sits on top of its own pin, also on a screen as narrow as a phone's.

import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
globalThis.document = document;
globalThis.window = { addEventListener() {}, removeEventListener() {} };
const realTimeout = setTimeout;
globalThis.setTimeout = (fn, ms, ...a) => { const t = realTimeout(fn, ms, ...a); t.unref?.(); return t; };

const { sendBox } = await import("../viewer/send-box.js");
const { cardSpot } = await import("../viewer/comments.js");

const ev = (type) => ({ type, bubbles: true, preventDefault() { this.defaultPrevented = true; } });

function box() {
  const el = document.createElement("div");
  el.innerHTML = '<textarea></textarea><button type="button" class="c-send" disabled></button>';
  document.body.append(el);
  return { ta: el.querySelector("textarea"), send: el.querySelector(".c-send") };
}

test("a tap on the arrow posts words that arrived without an input event (a phone keyboard)", () => {
  const { ta, send } = box();
  const posted = [];
  sendBox(ta, send, () => posted.push(ta.value));
  assert.equal(send.disabled, false, "never a disabled button: that swallows the tap");
  assert.ok(send.classList.contains("empty"), "looks empty while the box is");
  ta.value = "Change this to default agent";            // no input, no keyup
  send.dispatchEvent(ev("pointerdown"));
  assert.ok(!send.classList.contains("empty"), "the arrow turns on as the finger lands");
  send.dispatchEvent(ev("click"));
  assert.deepEqual(posted, ["Change this to default agent"]);
});

test("the arrow follows composition events too, and an empty box doesn't post", () => {
  const { ta, send } = box();
  const posted = [];
  sendBox(ta, send, () => posted.push(ta.value));
  send.dispatchEvent(ev("click"));
  assert.deepEqual(posted, [], "nothing to post");
  ta.value = "hel";
  ta.dispatchEvent(ev("compositionstart"));
  ta.dispatchEvent(ev("compositionupdate"));
  assert.ok(!send.classList.contains("empty"));
  assert.equal(send.getAttribute("aria-disabled"), "false");
  ta.value = "   ";
  ta.dispatchEvent(ev("compositionend"));
  assert.ok(send.classList.contains("empty"));
});

test("pressing the arrow keeps the caret in the box, and the keyboard shows Send", () => {
  const { ta, send } = box();
  sendBox(ta, send, () => {});
  const down = ev("mousedown");
  send.dispatchEvent(down);
  assert.ok(down.defaultPrevented, "the box keeps focus, so the phone keyboard doesn't drop and move the arrow");
  assert.equal(ta.getAttribute("enterkeyhint"), "send");
});

const PIN = 28;
const covers = (spot, size, s) => spot.x < s.x + PIN && spot.x + size.w > s.x && spot.y < s.y && spot.y + size.h > s.y - PIN;

test("on a computer the box sits right of its pin, or left near the edge", () => {
  const area = { W: 1200, H: 800 }, size = { w: 300, h: 120 };
  const r = cardSpot({ x: 400, y: 300 }, size, area);
  assert.ok(r.x > 400 + PIN);
  const l = cardSpot({ x: 1000, y: 300 }, size, area);
  assert.ok(l.x + size.w < 1000);
  // a pin in the margin right of a page's words: with no room right of it the box goes under it, not over the words
  const m = cardSpot({ x: 1000, y: 300 }, size, area, { margin: true });
  assert.ok(m.y > 300 && m.x + size.w <= 1200 - 8 && m.x > 850, JSON.stringify(m));
});

test("a pin off the screen leaves its box whole on it, whichever side it went", () => {
  for (const [W, w] of [[402, 386], [1200, 300]]) for (const x of [-400, -120, -1, W + 1, W + 500]) {
    const at = cardSpot({ x, y: 300 }, { w, h: 120 }, { W, H: 700 });
    assert.ok(at.x >= 8 && at.x + w <= W - 8, `${W}: ${x} -> ${at.x}`);
  }
});

test("on a phone the box never covers its pin: under it, or above it when the keyboard leaves no room below", () => {
  const size = { w: 300, h: 140 };
  // 390 wide; with the keyboard up about 400 of the stage shows.
  for (const area of [{ W: 390, H: 740 }, { W: 390, H: 400 }]) {
    for (let x = 10; x < 380; x += 30) {
      for (let y = 40; y < area.H; y += 20) {
        const s = { x, y };
        const spot = cardSpot(s, size, area);
        const room = area.H - 2 * 8 - PIN - 8 >= size.h;     // the box fits above or below at all
        if (room) assert.ok(!covers(spot, size, s), `pin at ${x},${y} in ${area.W}x${area.H}: box at ${spot.x},${spot.y}`);
        assert.ok(spot.x >= 8 && spot.x + size.w <= area.W - 8, "inside the screen sideways");
        assert.ok(spot.y >= 8 && spot.y + size.h <= area.H - 8, "inside the shown part, above the keyboard");
      }
    }
  }
});

test("with the page scrolled up under a keyboard, a comment box stays below the top of what shows", async () => {
  const { cardSpot } = await import("../viewer/comments.js");
  // 390 wide, 282 high shows, its top 120 px down the layer (iOS scrolled the page up for the keyboard).
  // No room under or over the pin: the box is clamped into what shows, not to the layer's top (hidden up there).
  const spot = cardSpot({ x: 180, y: 260 }, { w: 300, h: 200 }, { W: 390, H: 402, Y0: 120 });
  assert.equal(spot.y, 128);
});
