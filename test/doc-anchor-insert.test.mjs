// Where a suggestion that only adds words stands once the words beside it changed (viewer/doc-edits.js locate).
import test from "node:test";
import assert from "node:assert/strict";
import { parseDoc } from "../viewer/doc-md.js";
import { locate } from "../viewer/doc-edits.js";

const blocks = (md) => { const d = parseDoc(md); return d.blocks || d; };
const an = { quote: "", before: "Feed the starter", after: "", hint: 4, blockText: "Feed the starter" };

test("it doesn't move to the same word of another line when its own word is changed", () => {
  const md = (x) => `# H\n\nThe starter comes out of the fridge.\n\n- Check\n- Weigh\n- ${x}\n`;
  assert.equal(locate(blocks(md("Feed the starter")), an)?.start, 16);
  assert.equal(locate(blocks(md("Feed the stbreadarter")), an)?.bi, 4, "the end of its own line");
  assert.equal(locate(blocks(md("Feed the stbreadarter")), { ...an, hint: 5 }), null, "its line not where it was: lost, not moved");
});

test("its own line is still known after lines were added above it", () => {
  const md = "# H\n\nNew.\n\nNew too.\n\nThe starter comes out.\n\n- Check\n- Weigh\n- Feed the starter\n";
  assert.equal(locate(blocks(md), an)?.bi, 6);
});
