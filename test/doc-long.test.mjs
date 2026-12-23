// A long doc with many comments opens without the page being laid out once per commented line. Reading the selection
// lays the browser's page out, and drawing each commented line used to read it twice (the caret's place, and whether a
// chart is picked): opening 1,400 blocks with 200 comments took 2.5 s of layouts. Here: the selection is read about as
// often for 150 comments as for 5.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, tick } from "./doc-dom.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { anchorSpan } from "../viewer/doc-edits.js";

const MD = Array.from({ length: 300 }, (_, i) => (i % 20 === 0 ? `## Part ${i / 20 + 1}` : `Line ${i} of the long plan, with some words to hold a comment.`)).join("\n\n") + "\n";
const blocks = parseDoc(MD);
const comments = (n) => blocks.map((b, i) => [b, i]).filter(([b]) => b.type === "p").slice(0, n).map(([, i], k) => ({ id: `c${k}`, resolved: false, anchor: { tab: "t1", ...anchorSpan(blocks, i, 0, i, 10) }, messages: [{ id: "m1", author: { name: "Ana", kind: "person" }, at: new Date().toISOString(), text: `Note ${k}` }] }));

async function reads(n) {
  const real = globalThis.getSelection;
  let count = 0;
  globalThis.getSelection = () => { count++; return real(); };
  try {
    const d = openDoc(MD, { comments: comments(n) });
    d.side.refresh();
    await tick(20);
    assert.equal(d.root.querySelectorAll(".blk").length, blocks.length);
    return count;
  } finally { globalThis.getSelection = real; }
}

test("opening a long doc: the selection is read about as often with 150 comments as with 5", async () => {
  const few = await reads(5), many = await reads(150);
  assert.ok(many - few < 20, `${few} reads with 5 comments, ${many} with 150`);
});
