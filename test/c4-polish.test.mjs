// c4 polish: small cross-kind consistency checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL("../viewer/" + f, import.meta.url), "utf8");

test("whiteboards match designs: Cmd+0 is 100%, Shift+1 fits", () => {
  const keys = read("keys.js");
  const wb = keys.slice(keys.indexOf("const WHITEBOARD"), keys.indexOf("const SLIDES"));
  assert.match(wb, /"Fit the board", "⇧1"\], \["zoomSel", "Zoom to selection", "⇧2"\], \["zoom100", "Zoom to 100%", "⌘0", "⇧0"\]/);
  assert.match(read("whiteboard.js"), /is\.has\("zoom100"\)\) \{ e\.preventDefault\(\); zoomTo\(1\);/);
  assert.match(read("whiteboard.js"), /100% <kbd>⌘0<\/kbd>/);
  // The menus' hints say the same keys, on both kinds.
  assert.match(read("artifact.html"), /Fit artboards <kbd>⇧1<\/kbd>[^]*100% <kbd>⌘0<\/kbd>/);
  assert.match(read("artifact-more.js"), /"Fit the board" : "Fit artboards", hint: K\("⇧1"\)/);
  assert.match(read("artifact-more.js"), /label: "100%", hint: K\("⌘0"\)/);
});

test("a slide's <aside> is speaker notes: lifted out of the html an agent writes, and hidden on the slide", async () => {
  const { liftAside } = await import("../mcp/slide-tools.mjs");
  const r = liftAside('<section><h2>Key points</h2>\n  <aside>Say the long run is on <b>Sunday</b>.</aside>\n<p>x</p></section>');
  assert.equal(r.notes, "Say the long run is on Sunday.");
  assert.doesNotMatch(r.html, /aside|Say the long/);
  assert.match(r.html, /<h2>Key points<\/h2>/);
  assert.deepEqual(liftAside("<p>no notes</p>"), { html: "<p>no notes</p>", notes: "" });
  assert.equal(liftAside('<aside class="notes">Pause here</aside><p>x</p>').notes, "Pause here");
  const side = '<aside class="sidebar">A callout</aside>';
  assert.deepEqual(liftAside(side), { html: side, notes: "" });
  assert.match(read("dc-shim.js"), /body\.slide aside:not\(\[class\]\),body\.slide aside\.notes\{display:none!important\}/);
});

test("a doc's number column grows with the text size, so \"10.\" fits inside it on a phone", () => {
  assert.match(read("doc.css"), /\.mk\.num \{[^}]*width: calc\(1\.75em \+ 5px\)/);
});

test("a comment pin that would stand on an artboard's name hangs below its point instead", () => {
  const js = read("comments.js");
  assert.match(js, /el\.classList\.toggle\("below", below\)/);
  assert.match(js, /below \? Math\.round\(s\.y\) : top/);
  assert.match(read("comments.css"), /\.pin\.below[^{]*\{ border-radius: 0 50% 50% 50%; \}/);
});

test("a dashboard's card has a dark picture for a dark home", () => {
  const thumbs = fs.readFileSync(new URL("../lib/thumbs.mjs", import.meta.url), "utf8");
  assert.match(thumbs, /\$\{dark \? "-dark" : ""\}\.jpg/);
  assert.match(thumbs, /\?embed=1\$\{dark \? "&theme=dark" : ""\}/);
  assert.match(thumbs, /const NAME = .*\(-dark\)\?\\\.jpg/);
  assert.match(read("thumb.html"), /\\\?embed=1\(&theme=dark\)\?\$/);
  assert.match(read("dash.js"), /if \(bare\) return new URLSearchParams\(location\.search\)\.get\("theme"\) === "dark"/);
  assert.match(read("home.js"), /t\.urlDark && homeDark\(\) \? t\.urlDark : t\.url/);
});

test("the panel says artboard, as the tools do, and Layers on a whiteboard, where it holds nothing else", () => {
  const js = read("panel.js");
  assert.match(js, /section\(body, "Artboard"\)/);
  assert.doesNotMatch(js, /element in a board|inside the board/);
  assert.match(js, /if \(!design\) \{ el\.setAttribute\("aria-label", "Layers"\)/);
});

test("an empty second page says what to do, as the first one does", () => {
  assert.match(read("design.js"), /Nothing on this page yet\.<\/p>\$\{draw\}/);
  assert.match(read("whiteboard.js"), /Nothing on this page yet\.<\/p>\$\{S\.readOnly \? "" : "<p>Add a sticky note/);
});
