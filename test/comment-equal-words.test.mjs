// A comment on words that stand on a design more than once (a price on two cards, Book now on three): once they are changed
// the pin doesn't go to the others. The page's own finder (viewer/dc-shim.js findWords) on a document made here; the boxes
// are written in the marks.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";

const { document } = makeWindow(), src = fs.readFileSync(new URL("../viewer/dc-shim.js", import.meta.url), "utf8");
const part = (n) => new RegExp(`\\n  function ${n}\\([\\s\\S]*?\\n  \\}`).exec(src)[0], line = (n) => new RegExp(`\\n  var ${n} = .*`).exec(src)[0];
const rectOf = (el) => { const [x, y] = el.getAttribute("data-at").split(",").map(Number); return { x, y, w: 200, h: 30 }; };
const findWords = new Function("document", "rectOf", `${line("SKIP")}${line("MAX_NODES")}\n  function words(el) { return el.textContent; }${part("isLeaf")}${part("findWords")}\nreturn findWords;`)(document, rectOf);
const on = (...els) => { document.body.innerHTML = els.map(([at, words]) => `<p data-at="${at}">${words}</p>`).join(""); };
const at = (r) => r.found && `${r.found.x},${r.found.y}`;

test("words that stand once are found where they went; how often they stand is said", () => {
  on(["100,100", "Book now"], ["500,100", "€900"]); assert.equal(findWords("Book now", 100, 100).times, 1);
  on(["100,100", "New line"], ["100,160", "Book now"], ["500,100", "€900"]); assert.equal(at(findWords("Book now", 100, 100)), "100,160");
  on(["100,100", "Book now"], ["500,100", "Book now"]); assert.equal(findWords("Book now", 100, 100).times, 2, "twice: the comment keeps its point (inspect.js wordsAt)");
  document.body.innerHTML = `<li data-at="100,100"><b data-at="100,100">Rent</b></li>`; assert.equal(findWords("Rent", 100, 100).times, 1, "a row and the word in it are one place");
});

test("a name changed where it stands: not another one that shares a word with it", () => {
  on(["100,100", "Small plan"], ["500,100", "Large plan"]); assert.equal(at(findWords("Small plan", 100, 100)), "100,100");
  on(["100,100", "Starter"], ["500,100", "Large plan"]); assert.equal(findWords("Small plan", 100, 100).found, null);
  on(["100,100", "Open every day until eight"], ["500,100", "Large plan"]); assert.equal(at(findWords("Open every day until six", 100, 100)), "100,100", "rewritten in part, it stays on them");
});
