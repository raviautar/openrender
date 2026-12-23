// What shows above a phone's keyboard (viewer/ui.js), with the numbers iPhone Safari gives.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
const vv = { height: 714, offsetTop: 0, scale: 1, addEventListener() {} };
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "iPhone", platform: "iPhone" }, configurable: true });
Object.assign(globalThis, { document, window: globalThis, addEventListener() {}, innerWidth: 402, innerHeight: 714, screen: { width: 402, height: 874 }, scrollY: 0, visualViewport: vv, matchMedia: () => ({ matches: true, addEventListener() {} }), localStorage: { getItem: () => null, setItem() {} }, location: { pathname: "/", search: "", hash: "" } });
const { keyboardUp, shownBottom, shownTop, newItems, leaveOut, iosSafari } = await import("../viewer/ui.js");
const is = (innerH, height, offsetTop = 0, scrollY = 0, scale = 1) => { Object.assign(globalThis, { innerHeight: innerH, scrollY }); Object.assign(vv, { height, offsetTop, scale }); };

test("New offers every type, and on a server that doesn't keep some, only the others", () => {
  const all = newItems(() => {}).map((x) => x.label);
  assert.ok(all.includes("Code") && all.includes("Animation"));
  leaveOut(undefined); assert.deepEqual(newItems(() => {}).map((x) => x.label), all);
  leaveOut(["code", "motion"]);
  assert.deepEqual(newItems(() => {}).map((x) => x.label), all.filter((x) => x !== "Code" && x !== "Animation"));
});
test("a keyboard that makes the window itself shorter is still a keyboard", () => {
  is(714, 714); assert.equal(keyboardUp(), false); assert.equal(shownBottom(), 714);
  is(550, 484); assert.equal(keyboardUp(), true); assert.equal(shownBottom(), 424);
  is(714, 714); assert.equal(keyboardUp(), false);
});
test("with the address still over the keyboard's bar, what shows ends above both already", () => {
  is(714, 384); assert.equal(shownBottom(), 384);
  is(714, 484); assert.equal(shownBottom(), 424);
});
test("a page iPhone Safari scrolled for the keyboard is told from what shows", () => {
  is(550, 484, 163, 164); assert.equal(shownTop(), 0); assert.equal(shownBottom(), 424);
  is(714, 484, 163, 0); assert.equal(shownTop(), 163); assert.equal(shownBottom(), 587);
});
test("a page pinched bigger has no keyboard, and what shows of it is what is seen", () => {
  is(714, 357, 100, 0, 2); assert.equal(keyboardUp(), false); assert.equal(shownBottom(), 457);
});
test("a phone turned on its side starts from its own height", () => {
  globalThis.innerWidth = 874; is(330, 330); assert.equal(keyboardUp(), false); globalThis.innerWidth = 402;
});
test("the app has no bar over the keyboard: what shows goes down to the keys", () => {
  globalThis.__OPENRENDER_APP__ = { platform: "ios" };
  is(714, 484); assert.equal(shownBottom(), 484);
  delete globalThis.__OPENRENDER_APP__;
  assert.equal(shownBottom(), 424);
});

test("an iPad's Safari (it says it is a Mac, with a touch screen) gets the same zoom guard as an iPhone's", () => {
  const safari = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15";
  assert.equal(iosSafari({ userAgent: safari, maxTouchPoints: 5 }), true);      // an iPad
  assert.equal(iosSafari({ userAgent: safari, maxTouchPoints: 0 }), false);     // a Mac
  assert.equal(iosSafari({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 Version/27.0 Mobile/15E148 Safari/604.1", maxTouchPoints: 5 }), true);
  assert.equal(iosSafari({ userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 CriOS/140.0 Mobile/15E148 Safari/604.1", maxTouchPoints: 5 }), false);
});
test("on a tablet the agent's card sits above a slide's tool bar, and gives way to a doc's comment sheet", async () => {
  const fs = await import("node:fs");
  const css = fs.readFileSync(new URL("../viewer/agent-live.css", import.meta.url), "utf8");
  const tablet = css.slice(css.indexOf("@media (max-width: 1180px)"));
  assert.match(tablet, /body\.slides-mode \.al-card \{ bottom: calc\(var\(--notes-h, 0px\) \+ 74px\); \}/);
  assert.match(css, /@media \(max-width: 900px\) \{ body:is\(\.doc-card-open, \.doc-draft-kept\) \.al-card \{ display: none; \} \}/);
});
