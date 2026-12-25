// A chart that is there, changed in words from its settings: Enter does what the line under the field says.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, until, key, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
const X = () => hooks.X;

test("the three largest, as a line, and by another column; the settings show it each time", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["City", "Status", "Amount"], ...Array.from({ length: 40 }, (_, i) => [`City ${"ABCDE"[i % 5]}`, i % 2 ? "Paid" : "Open", 10 + (i % 5) * 7])] },
    { op: "chart.add", type: "bar", range: "A1:A41,C1:C41", group: "label", id: "c1", auto: true, title: "Amount by City" }]);
  try {
    const chart = () => X().G.sheet().charts[0], input = () => $('.sx-chartset [name="say"]');
    const say = (t) => { input().value = t; input().dispatchEvent({ type: "input" }); const line = $(".sx-chartset .sx-said").textContent; key(input(), "Enter"); return line; };
    $(".sx-chart").dispatchEvent({ type: "dblclick", bubbles: true, preventDefault() {}, stopPropagation() {} });
    // Enter at once, before what reads the words is there: it waits for it, and says nothing about the table until then
    assert.doesNotMatch(say("the three largest"), /no table/);
    await until(() => chart().top === 3);
    assert.match(say("the two largest"), /Column chart of Amount by City, the 2 largest.*Enter changes it/); await until(() => chart().top === 2);
    say("the three largest"); await until(() => chart().top === 3);
    assert.equal($('.sx-chartset [name="title"]').getAttribute("value"), "Amount by City, the 3 largest");
    say("as a line, all of them"); await until(() => chart().type === "line");
    assert.deepEqual([chart().top, chart().range, chart().group], [undefined, "A1:A41,C1:C41", "label"]);
    say("by status"); await until(() => chart().range === "B1:B41,C1:C41");
    X().undo(); assert.equal(chart().range, "A1:A41,C1:C41");
    assert.match(say("nicer"), /“nicer”/); assert.equal(chart().type, "line");
    await until(async () => (await p.model()).sheets.s1.charts[0].range === "A1:A41,C1:C41");
  } finally { await p.stop(); }
});
