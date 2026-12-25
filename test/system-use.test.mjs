// The design system's own colours, type styles and fonts in a design's or a deck's pickers (viewer/system-use.js):
// picked by name, so what is picked follows the system.
import { test } from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow();
for (const [k, value] of Object.entries({ document, window: globalThis, location: { search: "", pathname: "/a/x", origin: "http://x", href: "http://x/a/x" }, navigator: { platform: "MacIntel", userAgent: "node" }, localStorage: { getItem: () => null, setItem() {} }, matchMedia: () => ({ matches: false, addEventListener() {} }), addEventListener() {} })) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
const U = await import("../viewer/system-use.js");

const kit = {
  colors: [{ name: "sea", value: "#1f5fa8" }, { name: "sea.deep", value: "#0a2a4a" }, { name: "sand", value: "#f6f1e7" }],
  styles: [{ name: "h1", size: 52, weight: 700, css: { "font-size": "52px", "font-weight": "700" } }, { name: "body", size: 17, weight: 400, css: { "font-size": "17px" } }],
  fonts: [{ name: "display", first: "Bitter" }], olds: { ocean: "sea", title: "h1" },
};
const on = () => U.setSystemUsed({ designSystem: "s1", title: "Harbour", kit });

test("without a system there is nothing to pick from; with one, its colours by name, and the one in use marked", () => {
  U.setSystemUsed({ designSystem: null });
  assert.equal(U.swatchesHtml(null), "");
  assert.equal(U.systemColour("sea"), null);
  let heard = 0;
  const off = U.onSystem(() => heard++);
  on(); on();
  assert.equal(heard, 1, "said once while nothing changed");
  off();
  const html = U.swatchesHtml("sea");
  assert.match(html, /Harbour/);
  assert.deepEqual([...html.matchAll(/data-c="([^"]+)"[^>]*aria-label="([^"]+)"[^>]*aria-checked="(\w+)"/g)].map((m) => m.slice(1)), [["var(--sea)", "sea", "true"], ["var(--sea\\.deep)", "sea.deep", "false"], ["var(--sand)", "sand", "false"]]);
});

test("a colour is found by its name, with or without the dashes, and by the name it had before a rename", () => {
  on();
  for (const n of ["sea", "--sea", " sea ", "ocean"]) assert.equal(U.colourCss(U.systemColour(n)), "var(--sea)", n);
  assert.equal(U.colourCss(U.systemColour("sea\\.deep")), "var(--sea\\.deep)");
  assert.equal(U.systemColour("#1f5fa8"), null, "a hex is a hex, not the colour that looks like it");
});

test("a type style is the system's class in place of another of its own, and takes the element's own sizes away", () => {
  on();
  const h1 = kit.styles[0];
  const p = U.stylePatch({ attrs: { class: "hero body title wide" }, style: "font-size:20px;color:red" }, h1);
  assert.equal(p.attrs.class, "hero wide h1");
  assert.ok(p.style["font-size"] === null && p.style["font-weight"] === null && !("color" in p.style));
  assert.equal(U.stylePatch({ attrs: {} }, h1, (c) => c.replace("s-title", "")).attrs.class, "h1");
  assert.equal(U.styleOn({ attrs: { class: "hero h1" }, style: "" }), U.systemUsed().styles[0]);
  assert.equal(U.styleOn({ attrs: { class: "h1" }, style: "font-size: 30px" }), null, "a size of its own: not that style any more");
  // the page's own rule is stronger than the class: then the values go on the element
  assert.ok(U.styleWins({ cs: { "font-size": "52px" } }, h1));
  assert.ok(!U.styleWins({ cs: { "font-size": "40px" } }, h1));
  assert.deepEqual(U.styleValues(h1), { style: { "font-size": "52px", "font-weight": "700" } });
});

test("a font is a family of the system by its name", () => {
  on();
  assert.equal(U.fontCss(kit.fonts[0]), "var(--font-display)");
  assert.equal(U.fontOn({ style: "color:red; font-family: var(--font-display)" })?.first, "Bitter");
  assert.equal(U.fontOn({ style: "font-family: Bitter" }), null);
});
