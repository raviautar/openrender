// The sheet's bottom bar keeps on screen beside an open side panel: on an iPad upright (820 wide) with comments open it
// has 460 px, so it folds borders, table, chart and the kind's own buttons into ··· as on a phone; closed again, it
// shows them all.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, fire } from "./sheet-page.mjs";
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });

after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

test("beside an open panel the bar folds to fit what is left of an iPad's width", async () => {
  globalThis.innerWidth = 820;
  const s = await openSheet([{ op: "cells.set", sheet: "s1", at: "A1", values: [["Day", 3]] }]);
  try {
    const dock = $(".sx-dock");
    assert.equal(dock.classList.contains("narrow"), false);     // 820 wide, nothing open: room for all of it
    assert.ok(dock.querySelector('[data-a="borders"]'));
    document.body.classList.add("sx-panel-open");
    fire("resize");                                           // (the page hears the panel by a MutationObserver; this one is a stub)
    assert.equal(dock.classList.contains("narrow"), true);
    assert.equal(dock.querySelector('[data-a="borders"]'), null);
    document.body.classList.remove("sx-panel-open");
    fire("resize");
    assert.equal(dock.classList.contains("narrow"), false);
  } finally { s.stop(); globalThis.innerWidth = 1200; }
});
