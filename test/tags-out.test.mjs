// A page's words without its tags, and what looks different after a change, are worked out in one pass over the page, also
// when it was cut off in the wrong place: on the hosted site others wait meanwhile (viewer/tags-out.js, lib/undo-files.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { withoutParts, withoutTags } from "../viewer/tags-out.js";
import { looksOf, placesOf } from "../lib/undo-files.mjs";

test("the same as the patterns it stands for", () => {
  let h = 11;
  const R = (n) => Math.floor(((h = (h * 48271) % 2147483647) / 2147483647) * n);
  const bits = ["<", ">", "<>", "<p>", "</p>", "<style>", "</style>", "<STYLE a='>'>", "</Style>", "<script>", "</script>", "<styles>", "<head", "</head>", "a", " ", "\"", "</", "<head>", "é", "\n"];
  for (let k = 0; k < 30000; k++) {
    const t = Array.from({ length: R(14) }, () => bits[R(bits.length)]).join("");
    assert.equal(withoutParts(t, ["script", "style", "head"]), t.replace(/<(script|style|head)\b[\s\S]*?<\/\1>/gi, " "), t);
    assert.equal(withoutTags(t), t.replace(/<[^>]+>/g, " "), t);
  }
});

test("what looks different: rules and elements, past comments, quotes and brackets", () => {
  const page = (css, tag) => `<style>@media print{.a{color:red;${css}}}/* .b{x:y} */</style><!-- <p style="z:1"> --><p ${tag}>Found them</p>`;
  assert.deepEqual(looksOf(page("top:1px", 'style="left:1px" title="a > b"'), page("top:2px", 'style="left:3px" title="a > b"')), ["@media print .a: top 1px → 2px", "p “Found them”: left 1px → 3px"]);
  assert.deepEqual(looksOf(".a{background:url(data:a;b);top:0}", ".a{background:url(data:a;c);top:0}", { css: true }), [".a: background url(data:a;b) → url(data:a;c)"]);
  assert.deepEqual(looksOf('<a class="x" href=a.html>Go</a>', "<a class='y' href=\"b.html\">Go</a>"), ["a “Go”: class x → y", "a “Go”: href a.html → b.html"]);
});

test("a page cut off anywhere is read at once", () => {
  const index = Buffer.from(JSON.stringify({ v: 2, pages: [{ id: "p1", name: "A" }], boards: { "Home.dc.html": { page: "p1", x: 0, y: 0, w: 10, h: 10 } }, notes: {}, order: [] }));
  for (const [what, t] of Object.entries({
    "tags with a quote that isn't closed": "<a '".repeat(100000), "styles that aren't closed": "<style>".repeat(60000), "comments that aren't closed": `<style>${"/* ".repeat(130000)}</style>`,
    "one rule of thousands of lines": `<style>x{${"a:b;".repeat(100000)}}</style>`, "one style of thousands": `<p style="${"a:b;".repeat(100000)}">hi</p>`,
  })) {
    const at = performance.now();
    assert.equal(placesOf("design", { "project/Home.dc.html": { was: Buffer.from(t), now: Buffer.from(`${t}<p>More</p>`) } }, index).length, 1);
    assert.ok(performance.now() - at < 3000, `${what}: ${Math.round(performance.now() - at)} ms`);      // (each took minutes)
  }
});
