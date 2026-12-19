// The names in the layer list: a table's parts by what they are, and the words of parts that stand apart with a space
// between, the same from the live board (viewer/dc-shim.js) and from its file (viewer/board-source.js).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";
import * as B from "../viewer/board-source.js";
import { insideWords } from "../viewer/comment-area.js";

const { document } = makeWindow();
for (const n of [document.createTextNode("x")]) Object.defineProperty(Object.getPrototypeOf(n), "nodeValue", { get() { return this.data; }, configurable: true });
const src = fs.readFileSync(new URL("../viewer/dc-shim.js", import.meta.url), "utf8");
const from = src.indexOf("function words(el, n) {"), to = src.indexOf("function ownText", from);
const inline = src.indexOf("var INLINE"), words = Function("tagOf", src.slice(inline, to) + "\nreturn words;")((el) => el.tagName.toLowerCase());
const TABLE = "<table>\n <tbody><tr><th>Name</th><th>Role</th></tr>\n <tr><td><p>Ada</p><p>L.</p></td><td></td></tr></tbody></table>";

test("a table reads Table, Rows, Row and Cell", () => {
  assert.ok(from > 0 && inline > 0 && inline < to);
  assert.deepEqual(["table", "thead", "tbody", "tr", "th", "td"].map((tag) => B.roleOf({ tag, kids: 1, text: true, display: "table" })), ["Table", "Rows", "Rows", "Row", "Cell", "Cell"]);
});

test("words of cells, paragraphs and lines have a space between; letters of one word stay together", () => {
  for (const [html, want] of [[TABLE, "Name Role Ada L."], ["<h1>Hel<b>lo</b> <i>you</i></h1>", "Hello you"], ["<p>One<br>two</p>", "One two"], ["<div><div>A</div><div>B</div></div>", "A B"]]) {
    document.body.innerHTML = html;
    assert.equal(words(document.body.children[0], 48), want);
    assert.equal(B.nameWords(B.kids(B.bodyOf(B.parse(`<body>${html}</body>`)))[0]), want);
  }
  document.body.innerHTML = TABLE;
  assert.equal(words(document.body.children[0], 6), "Name R");
});

test("an area over some of a table's cells names those cells", () => {
  const r = (x, y, w = 10, h = 10) => ({ x, y, w, h });
  const nodes = [{ path: [0], role: "Table", words: "A B C", kids: 1, rect: r(0, 0, 20, 40) }, { path: [0, 0], role: "Rows", words: "A B C", kids: 2, rect: r(0, 0, 20, 12) },
    { path: [0, 0, 0], role: "Cell", words: "A", kids: 0, rect: r(0, 0) }, { path: [0, 0, 1], role: "Cell", words: "", kids: 0, rect: r(10, 0) }];
  assert.deepEqual(insideWords(nodes, r(0, 0, 20, 12)), ['Cell "A"']);
});
