// c4 polish: small cross-kind consistency checks.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";

const read = (f) => fs.readFileSync(new URL("../viewer/" + f, import.meta.url), "utf8");

test("whiteboards match designs: Cmd+0 is 100%, Shift+1 fits", () => {
  const keys = read("keys.js");
  const wb = keys.slice(keys.indexOf("const WHITEBOARD"), keys.indexOf("const SLIDES"));
  assert.match(wb, /\["Fit the board", "⇧1"\], \["Zoom to 100%", "⌘0", "⇧0"\]/);
  assert.match(read("whiteboard.js"), /e\.code === "Digit0"\)\) \{ e\.preventDefault\(\); zoomTo\(1\); return; \}/);
  assert.match(read("whiteboard.js"), /100% <kbd>⌘0<\/kbd>/);
});
