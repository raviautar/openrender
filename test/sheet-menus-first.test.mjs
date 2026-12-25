// A sheet's menus are there before its charts, comments and side panels (viewer/sheet.js MENUS, LATE): they open at once,
// what one of them asks of the other parts waits and says so, and a cell's own menu, which has lines of those, waits too.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";

// sheet-side.js doesn't come before go is 1
const go = new Int32Array(new SharedArrayBuffer(4));
register(`data:text/javascript,${encodeURIComponent(`let go; export const initialize = (x) => { go = x; };
export async function load(url, ctx, next) { if (/sheet-side\\.js/.test(url)) while (!Atomics.load(go, 0)) await new Promise((r) => setTimeout(r, 20)); return next(url, ctx); }`)}`, { data: go });
const { openSheet, until } = await import("./sheet-page.mjs"), { hooks } = await import("../viewer/sheet.js");
after(() => setTimeout(() => process.exit(), 50));

const rows = () => [...document.querySelectorAll(".menu button")].map((b) => b.textContent.trim());
const press = (re) => { const b = [...document.querySelectorAll(".menu button")].find((x) => re.test(x.textContent.trim())); assert.ok(b, `no ${re} in: ${rows().join(", ")}`); b.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} }); };
const says = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" | ");

test("the menus open while the charts and comments are on their way, and what needs those follows", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Bread", "Sold"], ["Rye", 12], ["Spelt", 9]] }], { parts: false }), X = hooks.X, charts = () => X.G.sheet().charts?.length || 0;
  try {
    await until(() => X.ownMenus);
    const button = document.createElement("button");
    document.body.append(button);
    X.menus.titleMenu(button, { find() {}, togglePin() {}, duplicate() {} });
    assert.ok(rows().some((x) => /^Export/.test(x)) && rows().some((x) => /^Print \(/.test(x)), rows().join(", "));
    X.menus.cellMenu(5, 5);
    assert.ok(!rows().some((x) => /^Comment/.test(x)), "a cell's own menu never opens with lines missing");
    X.menus.dockAct("chart", button);      // the last press counts
    press(/^Column chart/);
    await until(() => /still loading/.test(says()));
    assert.ok(!hooks.parts.now() && !charts());
    Atomics.store(go, 0, 1);
    await until(() => charts() === 1);
    X.menus.cellMenu(5, 5);
    assert.ok(rows().some((x) => /^Comment/.test(x)) && rows().some((x) => /^Pivot table/.test(x)), rows().join(", "));
    assert.equal(X.menus.dockAct, X.ownMenus.dockAct, "the menus made first are the ones that stay");
  } finally { Atomics.store(go, 0, 1); await p.stop(); }
});
