// A dashboard put together by hand (0w12a2): a part dragged by its grip to another place while the others make room, made
// wider by its edge, deleted with one press; a chart, a figure, a text and a filter added by hand; a press held on a
// heading lifts it on a touch screen; what an agent writes while a part is held waits, and both stay. Each is one Undo.
// A real Chrome, real mouse, keys and touch (test/journey-kit.mjs). Made-up data.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const CSV = "Guest,Room,Paid,Nights,Cost\nAna,Birch,Yes,2,110\nBen,Oak,No,2,90\nCleo,Birch,No,1,55\nDev,Loft,Yes,3,105\nEli,Oak,Yes,1,45\nFay,Pine,No,2,80\nGus,Loft,Yes,2,70\nHana,Pine,Yes,1,40\n";

async function made(J, csv = CSV, title = "Weekend rooms") {
  const sheet = await J.reimport("rooms.csv", Buffer.from(csv), title);
  const a = await J.call(`/api/artifacts/${sheet.body.id}/turn-into`, { to: "data" });
  const page = async () => (await J.call(`/api/artifacts/${a.id}/dash`)).files?.["index.html"] || "";
  const order = async (re = /<section class="card" id="(chart\d|hand\d)"/g) => [...(await page()).matchAll(re)].map((m) => m[1]).join(",");
  await J.open(`/a/${a.id}`);
  await J.until(`!!document.querySelector(".dx-frame")`, "the dashboard is drawn");
  await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes(title), "its heading shows");
  // a spot in the page's frame, in the window's pixels; the frame may be in the middle of being drawn again after a change
  const onPage = async (js) => { const x = await J.server(() => J.frameSpot(js), (v) => !!v, js), f = await J.run(`(() => { const r = document.querySelector(".dx-frame").getBoundingClientRect(); return [r.left, r.top]; })()`); return [f[0] + x[0], f[1] + x[1]]; };
  const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
  // the pointer over a part, then its grip
  const grip = async (id) => { await J.mouse("mouseMoved", ...(await onPage(`document.getElementById("${id}")`))); await J.wait(150); return onPage(`document.querySelector(".oa-grip:not([hidden])")`); };
  // after a change the page is drawn anew out of sight and swapped in; a press on the old one is lost: the same one frame for half a second
  const still = () => J.until(`(() => { const all = document.querySelectorAll(".dx-frame"), n = performance.now(); if (all.length !== 1 || window.__one !== all[0]) { window.__one = all.length === 1 ? all[0] : null; window.__since = n; return false; } return n - window.__since > 500; })()`, "the page has been drawn anew");
  return { a, page, order, onPage, row, grip, still };
}

test("a chart dragged by its grip before the other, the others making room; wider by its edge; Delete; each one Undo", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const { page, order, onPage, grip, still } = await made(J);
    assert.equal(await order(), "chart1,chart2", "two charts side by side");
    // held over the first chart, the second has taken its place on the page before it is let go
    const from = await grip("chart2"), to = await onPage(`document.getElementById("chart1")`);
    await J.mouse("mousePressed", ...from);
    for (let k = 1; k <= 8; k++) { await J.mouse("mouseMoved", from[0] + ((to[0] - 60 - from[0]) * k) / 8, from[1] + ((to[1] - from[1]) * k) / 8, { buttons: 1 }); await J.wait(20); }
    await J.server(() => J.frameSpot(`document.querySelector(".charts > section:first-child#chart2.oa-lifted")`), (x) => !!x, "while held, the second chart stands first and the first made room");
    await J.mouse("mouseReleased", to[0] - 60, to[1]);
    await J.server(order, (o) => o === "chart2,chart1", "let go: the page's file has it first");
    await J.toast(/^Moved/, "a line says so");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(order, (o) => o === "chart1,chart2", "⌘Z puts it back");
    await still();

    // the edge of the first chart dragged across the second: the whole row; back: one column
    const wide = async () => /<section\b[^>]*\bid="chart1"[^>]*grid-column:1\/-1/.test(await page());
    // the page is drawn again after the Undo: the pointer moved over the first chart until its edge shows
    await J.server(async () => { const c = await onPage(`document.getElementById("chart1")`); await J.mouse("mouseMoved", c[0] + 1, c[1]); await J.mouse("mouseMoved", ...c); await J.wait(150); return J.frameSpot(`document.querySelector(".oa-edge:not([hidden])")`); }, (x) => !!x, "over the first chart, its edge shows");
    const edge = await onPage(`document.querySelector(".oa-edge:not([hidden])")`), right = await onPage(`document.getElementById("chart2")`);
    await J.drag(edge, [right[0] + 200, edge[1]]);
    await J.server(wide, (w) => w, "across the whole row, on the server");
    await J.toast(/Across the whole width/, "a line says so");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(wide, (w) => !w, "⌘Z: beside the other again");
    await still();

    // a press on a heading that moves at once picks its words, and lifts nothing
    const h = await onPage(`document.querySelector("#chart1 h3, #chart1 h2")`);
    await J.drag([h[0] - 30, h[1]], [h[0] + 40, h[1]], 4);
    assert.equal(await J.frameSpot(`document.querySelector(".oa-lifted, .oa-ghost")`), null, "nothing lifted");
    assert.equal(await order(), "chart1,chart2");

    // picked, Backspace: the card goes; one Undo brings it back
    await J.clickAt(await onPage(`document.querySelector('[data-draw="chart2"]')`));
    await J.wait(300);
    await J.key("Backspace");
    await J.server(order, (o) => o === "chart1", "Backspace: the second chart is gone, on the server");
    await J.toast(/Deleted/, "a line says so, with Undo");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(order, (o) => o === "chart1,chart2", "⌘Z brings it back");
  });
});

test("Add by hand: a chart of a column by a sensible one, a figure and a text, the agent's look; a first filter on a dashboard without one counts only what it lets through", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const { page, onPage, row } = await made(J);
    const add = async (...path) => { if (await J.run(`document.querySelector(".dx-add").hidden`)) await J.click(`document.querySelector('.dx-toolbar [data-tool="pencil"]')`, "the pencil"); await J.click(`document.querySelector(".dx-add")`, "Add on the toolbar"); for (const p of path) await J.click(row(p), p); };
    await add("Chart", "Cost");
    await J.server(page, (p) => /dash\.draw\("hand1", \(el\) => chart\(el, "hand1", \{"type":"bars","label":"Room","series":\[\{"field":"Cost"/.test(p), "a chart of Cost by Room, bars, the way the page draws its own");
    await J.toast(/Chart added/, "a line says so");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Cost by Room"), "it shows, with its heading");
    // what it says is so: the menu of the added card itself, not only of the chart in it, has the kinds of its chart
    await J.wait(800);
    await J.clickAt(await onPage(`document.querySelector("#hand1 h2, #hand1 h3")`), { button: "right" });
    await J.click(row("Show as"), "Show as in the added card's menu");
    await J.click(row("Area"), "Area");
    await J.server(page, (p) => /dash\.draw\("hand1"[^\n]*"type":"area"/.test(p), "shown as an area");
    await J.wait(800);
    // the page's own Show as changes it
    await J.wait(800);
    await J.clickAt(await onPage(`document.querySelector('[data-draw="hand1"]')`), { button: "right" });
    await J.click(row("Show as"), "Show as");
    await J.click(row("Columns"), "Columns");
    await J.server(page, (p) => /dash\.draw\("hand1"[^\n]*"type":"columns"/.test(p), "shown as columns");
    await J.wait(800);
    await add("Figure", "Nights");
    await J.server(() => J.frameSpot(`[...document.querySelectorAll('[data-draw="hand2_value"]')].find((el) => el.textContent.trim() === "14")`), (x) => !!x, "a figure of Nights: 14 in all");
    await J.wait(800);
    await add("Text");
    await J.server(page, (p) => /<section class="card" id="hand3">\n<p>Words of your own/.test(p), "a text of his own");
    await J.wait(800);
    // Delete takes a part added by hand with its lines in the script; the page still draws
    await J.clickAt(await onPage(`document.querySelector('[data-draw="hand2_value"]')`));
    await J.key("Escape");
    await J.clickAt(await onPage(`document.querySelector('#hand2 h3, #hand2 h2')`));
    await J.wait(300);
    await J.key("Backspace");
    await J.server(page, (p) => !p.includes("hand2"), "the figure and its lines are gone");
    await J.wait(1500);
    assert.equal(await J.run(`[...document.querySelectorAll("body *")].some((el) => !el.children.length && /stopped with an error/.test(el.textContent))`), false, "no error on the page");
  });
  // a sheet whose words don't repeat enough for a filter by themselves: Filter by Kind from the menu, then Light picked
  await journey(async (J) => {
    const csv = "Item,Kind,Price,Count\nBlanket,Cloth,24,2\nLantern,Light,18,3\nNapkins,Cloth,4,40\nTorch,Light,12,2\nCooler,Box,45,1\n";
    const { page, onPage, row } = await made(J, csv, "Picnic kit");
    assert.ok(!(await page()).includes("picked(rows"), "no filter to begin with");
    await J.clickAt(await onPage(`document.querySelector('[data-draw="chart1"]')`), { button: "right" });
    await J.click(row("Filter by"), "Filter by");
    await J.click(row("Kind"), "Kind");
    await J.server(page, (p) => p.includes('aria-label="Kind"></select>') && /picked\(rows, \{"pick1":"Kind"\}\)/.test(p), "a Kind list at the top, on the server");
    await J.toast(/A filter by Kind is at the top/, "a line says so");
    // run in the dashboard's own frame (the one with the Kind list), not another frame on the page
    const inFrame = async (expression) => {
      const { targetInfos } = await J.b.send("Target.getTargets");
      for (const t of targetInfos.filter((x) => x.type === "iframe")) {
        try {
          const { sessionId } = await J.b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
          const r = await J.b.send("Runtime.evaluate", { expression: `document.querySelector('select[aria-label="Kind"]') ? (${expression}) : null`, returnByValue: true }, sessionId);
          await J.b.send("Target.detachFromTarget", { sessionId }).catch(() => {});
          if (r.result?.value != null) return r.result.value;
        } catch {}
      }
      return null;
    };
    await J.server(() => inFrame(`document.querySelector('select[aria-label="Kind"]').options.length`), (n) => n === 4, "All, Box, Cloth, Light");
    await J.wait(800);
    await inFrame(`(() => { const s = document.querySelector('select[aria-label="Kind"]'); s.value = "Light"; s.dispatchEvent(new Event("change", { bubbles: true })); return 1; })()`);
    await J.server(() => inFrame(`[...document.querySelectorAll("tbody tr")].map((r) => r.cells[0]?.textContent.trim()).join(",")`), (t) => t === "Lantern,Torch", "the rows are Light's only");
    await J.server(() => inFrame(`document.getElementById("counted")?.textContent || ""`), (t) => /5|five/i.test(t) || t === "", "the count line still counts every row");
    await J.key("Escape");
    await J.wait(800);
    await J.key("meta+z");
    await J.server(page, (p) => !p.includes("picked(rows"), "⌘Z takes the filter away");
  });
});

test("a press held still on a heading lifts the part on a touch screen; what an agent writes meanwhile waits, and both stay; his order stays when it writes again", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const { a, page, order, onPage } = await made(J);
    const touch = (type, [x, y]) => J.b.send("Input.dispatchTouchEvent", { type, touchPoints: type === "touchEnd" ? [] : [{ x, y }] }, J.S);
    const from = await onPage(`document.querySelector("#chart2 h3, #chart2 h2")`), to = await onPage(`document.getElementById("chart1")`);
    await touch("touchStart", from);
    await J.wait(650);
    await J.server(() => J.frameSpot(`document.querySelector("#chart2.oa-lifted")`), (x) => !!x, "held still: the chart is lifted");
    // an agent writes the page's title meanwhile
    const d = await J.call(`/api/artifacts/${a.id}/dash`);
    await J.call(`/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: d.files["index.html"].replace(/<h1([^>]*)>[^<]*<\/h1>/, "<h1$1>Rooms this weekend</h1>") }, base: d.bases["files/index.html"] }] });
    await J.wait(600);
    assert.ok(await J.frameSpot(`document.querySelector("#chart2.oa-lifted")`), "the page isn't drawn again under the finger");
    for (let k = 1; k <= 6; k++) { await touch("touchMove", [from[0] + ((to[0] - 80 - from[0]) * k) / 6, from[1] + ((to[1] - from[1]) * k) / 6]); await J.wait(30); }
    await touch("touchEnd", [to[0] - 80, to[1]]);
    await J.server(order, (o) => o === "chart2,chart1", "let go: moved, on the server");
    assert.match(await page(), /<h1[^>]*>Rooms this weekend<\/h1>/, "the agent's title stays");
    await J.server(async () => (await J.frameTexts()).map((f) => f.text).join(" "), (t) => t.includes("Rooms this weekend"), "and shows");
    // a comment on the moved chart stays on it
    await J.call(`/api/artifacts/${a.id}/comments`, { text: "Why so few?", anchor: { el: "chart2" } });
    // the agent writes again on what it reads now: his order stays
    const d2 = await J.call(`/api/artifacts/${a.id}/dash`);
    await J.call(`/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: d2.files["index.html"].replace("Rooms this weekend", "Rooms, this weekend") }, base: d2.bases["files/index.html"] }] });
    await J.server(order, (o) => o === "chart2,chart1", "his order stays");
    const threads = (await J.call(`/api/artifacts/${a.id}/comments`)).threads;
    assert.equal(threads[0].anchor?.el, "chart2", "the comment is on the chart it was on");
  });
});
