// Words pasted onto a whiteboard from outside come in where the pointer is: a few lines as one text, a list as a
// sticky an item, cells as a table, each taken back by one Undo; the board's own copy still pastes as its items.
// A real Chrome, real mouse, keys and clipboard (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("words pasted onto a whiteboard become text, stickies or a table at the pointer, one Undo each", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "whiteboard", title: "Paste board" });
    await J.call(`/api/artifacts/${a.id}/board/ops`, { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Rye loaf", fill: "yellow" } }] });
    const items = async () => Object.entries((await J.call(`/api/artifacts/${a.id}/board`)).board.items).map(([id, it]) => ({ id, ...it }));
    const at = async (x, y) => J.run(`(() => { const v = window.openRender.view, r = document.querySelector("#stage").getBoundingClientRect(); return [r.left + v.tx + ${x} * v.z, r.top + v.ty + ${y} * v.z]; })()`);
    await J.open(a.url);
    await J.until(`document.querySelectorAll(".wb-sticky").length === 1`, "the sticky is on the board");
    await J.run(`window.openRender.centerOn(300, 200, 1), 1`);
    await J.wait(300);
    const point = async (x, y) => { const [px, py] = await at(x, y); await J.mouse("mouseMoved", px, py); };

    // a few lines: one text, about where the pointer is
    await point(500, 300);
    await J.clipboard({ text: "Fresh rye\nbaked at dawn" });
    await J.paste();
    const l1 = await J.server(items, (l) => l.length === 2, "pasted words make one item");
    const t = l1.find((x) => x.id !== "s1");
    assert.equal(t.kind, "text");
    assert.equal(t.text, "Fresh rye\nbaked at dawn");
    assert.ok(Math.abs(t.x + t.w / 2 - 500) < 40 && Math.abs(t.y - 300) < 40, `at the pointer (${t.x}, ${t.y}, ${t.w})`);
    await J.key("meta+z");
    await J.server(items, (l) => l.length === 1, "one Undo takes it back");

    // a list: a sticky an item
    await J.clipboard({ text: "- Knead\n- Prove\n- Bake" });
    await J.paste();
    const l2 = await J.server(items, (l) => l.length === 4, "a list makes a sticky an item");
    assert.deepEqual(l2.filter((x) => x.id !== "s1").map((x) => [x.kind, x.text]).sort(), [["sticky", "Bake"], ["sticky", "Knead"], ["sticky", "Prove"]]);
    await J.key("meta+z");
    await J.server(items, (l) => l.length === 1, "one Undo takes them all back");

    // cells from a sheet: a table
    await J.clipboard({ text: "Loaf\tCount\nRye\t12\nSpelt\t7", html: "<table><tr><td>Loaf</td><td>Count</td></tr><tr><td>Rye</td><td>12</td></tr><tr><td>Spelt</td><td>7</td></tr></table>" });
    await J.paste();
    const l3 = await J.server(items, (l) => l.length === 2, "cells make one item");
    assert.deepEqual(l3.find((x) => x.id !== "s1").rows, [["Loaf", "Count"], ["Rye", "12"], ["Spelt", "7"]]);
    await J.key("meta+z");
    await J.server(items, (l) => l.length === 1, "one Undo takes the table back");

    // the board's own copy still pastes as its items, not as their words
    await J.clickAt(await at(90, 90));
    await J.key("meta+c");
    await J.wait(200);
    await J.key("meta+v");
    const l4 = await J.server(items, (l) => l.length === 2, "a copied sticky pastes");
    assert.equal(l4.find((x) => x.id !== "s1").kind, "sticky", "as a sticky");
  });
});
