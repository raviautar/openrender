// A doc's table when the page gets narrower while it is open: a phone turned upright, a window made small. Its columns
// were measured for the width it was opened at, so its figures broke in two ("12, 960", "Savi ng") until a reload. They
// are measured again; the table he is writing in holds still until he leaves it. A real Chrome, made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a table's figures stay whole when the page is turned or made narrow, as on a page opened that way", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "One delivery company" });
    const md = "Before.\n\n|  | Now (3 companies) | Norrland only | Saving |\n| --- | ---: | ---: | ---: |\n| Per parcel | 6.80 | 5.90 | 0.90 |\n| Per month | 8,160 | 7,080 | 1,080 |\n| Per year | 97,920 | 84,960 | **12,960** |\n\nAfter.\n";
    await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: md }, "PUT");
    const size = (width, height) => J.b.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: width < 900 }, J.S);
    // the words and figures of the table that stand on more than one line by breaking inside themselves
    const broken = () => J.run(`(() => { const out = []; for (const c of document.querySelectorAll(".doc-editor .cell")) { const w = document.createTreeWalker(c, NodeFilter.SHOW_TEXT); for (let n; (n = w.nextNode()); ) for (const m of n.data.matchAll(/\\S+/g)) { const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length); if (new Set([...r.getClientRects()].map((q) => Math.round(q.top))).size > 1) out.push(m[0]); } } return out; })()`);
    const cols = () => J.run(`[...document.querySelectorAll(".doc-editor col")].map((c) => c.style.width).join(" ")`);
    const settled = async () => { for (let was = "", i = 0; i < 20; i++) { await J.wait(150); const now = JSON.stringify([await cols(), await broken()]); if (now === was) return; was = now; } };

    await size(390, 844);
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".doc-editor .cell").length === 16`, "the table");
    await settled();
    assert.deepEqual(await broken(), [], "opened on a phone");
    const fresh = await cols();

    await size(1440, 900);
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".doc-editor .cell").length === 16`, "the table on a computer");
    await settled();
    const wide = await cols();
    assert.notEqual(wide, fresh);
    await size(390, 844);
    await settled();
    assert.deepEqual(await broken(), [], "made narrow while it is open");
    assert.equal(await cols(), fresh, "as on a page opened at that width");
    await size(1440, 900);
    await settled();
    assert.equal(await cols(), wide, "and wide again");

    // written in while the page changes (a phone's keyboard, a turn): the caret and the words stay, the columns hold still
    await J.run(`(() => { const c = [...document.querySelectorAll(".doc-editor .cell")].find((c) => c.textContent.trim() === "7,080"); c.focus(); const s = getSelection(); s.selectAllChildren(c); s.collapseToEnd(); })()`);
    await J.b.send("Input.insertText", { text: "1" }, J.S);
    await J.wait(100);
    const held = await cols();
    await size(390, 844);
    await settled();
    assert.equal(await cols(), held, "the table he writes in holds still");
    await J.b.send("Input.insertText", { text: "2" }, J.S);
    await J.until(`[...document.querySelectorAll(".doc-editor .cell")].some((c) => c.textContent.trim() === "7,08012")`, "his words go on where he was");
  }, { width: 1440, height: 900 });
});
