// A sheet that takes a while to open: a field pressed meanwhile (the name box, the formula bar, the chat) keeps the keys.
// The grid took them when it was ready, so a cell's name typed in the name box went into A1.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { openSheet, net } from "./sheet-page.mjs";

let p;
after(() => setTimeout(() => process.exit(), 50));
const ops = [{ op: "cells.set", at: "A1", values: [["Order", "Amount"], ["O-1", 12]] }];
// opens it, with `press` done while its cells are on the way
const opened = async (press) => {
  document.activeElement = document.body;
  net.gate = (url, o, go) => { if (/\/sheet$/.test(url) && (o.method || "GET") === "GET") { net.gate = null; press(); } return go(); };
  p = await openSheet(ops);
  const el = document.activeElement;
  await p.stop();
  return el;
};

test("the grid has the keys as a sheet opens", async () => {
  assert.equal((await opened(() => {})).className, "sx-sink");
});

test("the name box, the formula bar or another field pressed while it is read keeps them", async () => {
  assert.equal((await opened(() => document.querySelector(".sx-name").focus())).className, "sx-name");
  // the formula bar as pressed: the first cell is open in it
  const bar = await opened(() => document.querySelector(".sx-input").focus());
  assert.match(bar.className, /sx-input/);
  assert.equal(bar.value, "Order");
  let field;
  assert.equal(await opened(() => { field = document.createElement("textarea"); document.body.appendChild(field); field.focus(); }), field);
});
