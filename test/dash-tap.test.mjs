// A dashboard on a phone: a tap on a figure, a heading, a chart or a table cell picks it, as a click does on a computer,
// so its small bar comes and Comment starts one there. Safari on an iPhone sends no click for a tap on what isn't made
// to be clicked; the page goes by the touch itself, and the click that may come after it is let go. Made-up numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openFrame, tick, ok } from "./dash-ears.mjs";

const PAGE = `<h1>Sales</h1>
<section id="c1"><h2 id="head">Total sales</h2><b data-source="total" id="t">…</b></section>
<section id="c2"><h2>By month</h2><div data-draw="months" data-source="months" id="chart"></div></section>
<script>
dash.calc("total", { title: "Total", inputs: ["sales"], fn: (rows) => d3.sum(rows, (r) => r.amount) });
dash.calc("months", { title: "By month", inputs: ["sales"], fn: (rows) => rows });
dash.draw("months", (el) => { el.innerHTML = '<svg width="300" height="100"><rect id="bar1" width="10" height="40"></rect></svg>'; });
dash.onData(() => { const t = dash.data("total"); document.querySelector("#t").textContent = t.status === "ok" ? "€" + t.data : "–"; });
</script>`;
const open = async () => { const f = await openFrame(PAGE); f.dom.win.innerWidth = 390; await f.send({ sales: ok([{ month: "Jan", amount: 120 }, { month: "Feb", amount: 80 }]) }); return f; };
const ev = (type, el, more = {}) => el.dispatchEvent({ type, bubbles: true, target: el, clientX: 40, clientY: 60, pointerType: "touch", isPrimary: true, button: 0, preventDefault() {}, stopPropagation() {}, ...more });
// a finger down and up again where it went down, and no click after (Safari)
const tap = async (el, more = {}) => { ev("pointerdown", el, more); await tick(5); ev("pointerup", el, more); await tick(5); };

test("a tap with no click after it picks a figure, a heading and a chart, and the bar has Comment", async () => {
  const f = await open();
  await tap(f.$("#t"));
  assert.equal(f.posted("pick").at(-1)?.info?.source, "total");
  assert.equal(f.$(".oa-bar")?.hidden, false, "the small bar shows");
  await tap(f.$("#head"));
  assert.equal(f.posted("pick").at(-1)?.info?.elId, "head");
  await tap(f.$("#bar1"));
  assert.equal(f.posted("pick").at(-1)?.info?.source, "months");
  // Source in its bar asks for what it is worked out from, as the page takes it (test/dash-page.test.mjs)
  const source = [...f.all('button[data-a="source"]')].find((b) => !b.closest("[hidden]")), n = f.posted("pick").length;
  assert.ok(source, "a Source button in the bar");
  source.click(); await tick(5);
  assert.equal(f.posted("pick").length, n + 1);
  assert.deepEqual([f.posted("pick").at(-1).key, f.posted("pick").at(-1).info.source], [true, "months"]);
  // Comment in its bar starts one on what was tapped
  const comment = [...f.all('button[data-a="comment"]')].find((b) => !b.closest("[hidden]"));
  assert.ok(comment, "a Comment button in the bar");
  comment.click(); await tick(5);
  assert.equal(f.posted("bar").at(-1)?.action, "comment");
  assert.equal(f.posted("bar").at(-1)?.info?.source, "months");
});

test("the click a browser sends after the tap picks nothing a second time; a drag or a mouse doesn't pick on the way up", async () => {
  const f = await open();
  await tap(f.$("#t"));
  const n = f.posted("pick").length;
  f.$("#t").click(); await tick(5);
  assert.equal(f.posted("pick").length, n, "the click after the tap is let go");
  // a finger that moves is a scroll
  ev("pointerdown", f.$("#head")); ev("pointerup", f.$("#head"), { clientY: 140 }); await tick(5);
  assert.equal(f.posted("pick").length, n);
  // a mouse goes by its click, as before
  ev("pointerdown", f.$("#head"), { pointerType: "mouse" }); ev("pointerup", f.$("#head"), { pointerType: "mouse" }); await tick(5);
  assert.equal(f.posted("pick").length, n);
  f.$("#head").click(); await tick(5);
  assert.equal(f.posted("pick").at(-1)?.info?.elId, "head");
});
