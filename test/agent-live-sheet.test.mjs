// An agent's change on the real sheet page (viewer/sheet.js): which cells get an outline, and Undo under the person's
// own edits. Where the boxes sit is the grid's own answer; how they look needs a browser.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, $, net, type, shown, until } from "./sheet-page.mjs";

// The fake page has no scrolling: a place to scroll from.
Object.assign(document.createElement("div").constructor.prototype, { scrollLeft: 0, scrollTop: 0 });
globalThis.CSS ||= { escape: (s) => String(s) };
const { initAgentLive, outliner } = await import("../viewer/agent-live.js");
after(() => setTimeout(() => process.exit(), 50));       // the page's own clocks

let p = null;
async function open(ops) {
  net.gate = null;
  p = await openSheet(ops);
  const id = p.at.split("/")[3];
  const live = initAgentLive({ id, type: "sheet" }, { design: p.page });
  const changes = async () => (await (await fetch(`/api/artifacts/${id}/agent`)).json()).changes;
  return { live, changes };
}
const boxes = () => [...document.querySelectorAll(".al-box")].filter((b) => !b.hidden);

test("the cells an agent wrote get a box where the grid draws them, gone from a tab that isn't shown", async () => {
  const { changes } = await open([{ op: "cells.set", at: "A1", values: [["a"]] }, { op: "sheet.add", id: "s2", name: "Two" }]);
  (await p.agent([{ op: "cells.set", sheet: "s1", at: "B2", values: [["x", "y"], ["z", "w"]] }])).hear();
  (await p.agent([{ op: "cells.set", sheet: "s2", at: "A1", values: [["other"]] }])).hear();
  await until(() => shown("B2") === "x");
  const [c] = await changes();
  const V = p.page.agentView, O = outliner("sheet", p.page);
  assert.equal(V.sid(), "s1");
  assert.equal(O.mark(c.places), true);
  assert.equal(boxes().length, 1, "one box for the block of cells on this tab");
  const want = V.box(V.range("B2:C3")), s = boxes()[0].style;
  assert.deepEqual([s.left, s.top, s.width, s.height], [want.x - 1, want.y - 1, want.w + 1, want.h + 1].map((n) => `${n}px`));
  assert.equal(V.tab("s2").classList.contains("al-mark"), true, "the other tab is marked in the bar");
  V.open("s2");
  await until(() => !boxes().length);
  V.open("s1");
  await until(() => boxes().length === 1);
  assert.equal(boxes()[0].style.left, `${want.x - 1}px`, "back with its tab");
  await p.stop();
});

test("Undo on the card takes back the agent's cells and keeps what the person typed, also what is not saved yet", async () => {
  const { live, changes } = await open([{ op: "cells.set", at: "A1", values: [["a"]] }]);
  (await p.agent([{ op: "cells.set", at: "B1", values: [["agent"]] }])).hear();
  await until(() => shown("B1") === "agent");
  await live.load();
  live._live.load({ now: new Date().toISOString(), writing: [], changes: await changes() });
  live.onEvent({ state: "noop", change: null });
  await until(() => $('.al-card [data-al="undo"]'));
  const undo = $('.al-card [data-al="undo"]');
  type("C1", "mine");                                    // still on its way up as Undo is pressed
  undo.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
  await until(async () => !("B1" in (await p.cells())));
  assert.deepEqual(await p.cells(), { A1: "a", C1: "mine" });
  await p.stop();
});
