// Next month's export pasted under a list, on the page: one question (viewer/sheet-add-box.js), the rows in under their own
// names, one Undo; pasted as it is when asked; and nothing asked for a paste that is no next rows. Made-up orders.
import test, { after } from "node:test";
import assert from "node:assert/strict";
import { parseAddr } from "../viewer/sheet-formula.js";
import { openSheet, sleep, until, key, click, $ } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";

after(() => setTimeout(() => process.exit(), 50));
process.env.OPENRENDER_FSYNC ??= "0";
const X = () => hooks.X, f = (a) => { const c = X().G.model.sheets.s1.cells[a]; return c ? c.f ?? c.v : undefined; }, val = (a) => { const p = parseAddr(a); return X().G.engine.value("s1", p.r, p.c); };
const paste = (at, rows) => { $(".sx-name").value = at; key($(".sx-name"), "Enter"); document.activeElement = $(".sx-sink"); const text = rows.map((r) => r.join("\t")).join("\n"); for (const fn of document._listeners.get("paste")) fn({ preventDefault() {}, clipboardData: { setData() {}, getData: (t) => (t === "text/plain" ? text : "") } }); };
const box = () => document.querySelector("dialog.sx-add"), press = (v) => click(box().querySelector(`[value="${v}"]`));
const JAN = [["Order", "Customer", "Product", "Total"], ["O-1", "Ada Brook", "Mug", 24], ["O-2", "Ben Castell", "Vase", 80], ["O-3", "Ada Brook", "Bowl", 135]];
const FEB = [["Order", "Customer name", "Discount", "Product", "Total"], ["O-3", "Ada Brook", "", "Bowl", "135"], ["O-4", "Ben Castell", "5", "Mug", "7"], ["O-5", "Ada Brook", "0", "Vase", "160"]];
const open = () => openSheet([{ op: "cells.set", at: "A1", values: JAN }, { op: "cells.set", at: "H1", values: [["=SUM(D2:D4)"]] }]);

test("the new rows under their own names, the one that was there once, the sum over all, and one Undo", async () => {
  const p = await open();
  paste("A5", FEB);
  await until(() => box());
  const text = box().innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  assert.match(text, /Add 2 rows to the list on “Sheet1”\?/); assert.match(text, /1 row is in the list already, so it isn't added again/);
  assert.equal(f("A5"), undefined, "nothing goes in before the answer");
  press("add"); await until(() => f("A6") === "O-5");
  assert.deepEqual(["A5", "B5", "C5", "D5", "E1", "E5"].map(f), ["O-4", "Ben Castell", "Mug", 7, "Discount", 5]);
  assert.equal(val("H1"), 24 + 80 + 135 + 7 + 160);
  await until(async () => (await p.cells()).A6 === "O-5");
  key($(".sx-sink"), "z", { metaKey: true }); await until(() => f("A5") === undefined);
  assert.deepEqual([f("E1"), f("H1"), val("H1")], [undefined, "=SUM(D2:D4)", 239]);
  await p.stop();
});

test("pasted as it is when he says so, and nothing at all when he cancels", async () => {
  const p = await open();
  paste("A5", FEB); await until(() => box()); press("none"); await sleep(30);
  assert.deepEqual([f("A5"), box()], [undefined, null]);
  paste("A5", FEB); await until(() => box()); press("as"); await until(() => f("A5") === "Order");
  assert.deepEqual([f("C5"), f("C7")], ["Discount", 5]);
  await p.stop();
});

test("no question for rows that are no next rows of a list: another table, rows without names that are new", async () => {
  const p = await open();
  paste("A6", [["Shop", "Rent"], ["North", "5"]]); await until(() => f("A6") === "Shop"); assert.equal(box(), null);
  await p.stop();
  const q = await open();
  paste("A5", [["O-4", "Ben Castell", "Mug", "12"], ["O-5", "Ben Castell", "Mug", "12"]]); await until(() => f("A5") === "O-4"); assert.equal(box(), null);
  await until(() => val("H1") === 263);
  await q.stop();
  // but asked when some of them are there
  const r = await open();
  paste("A5", [["O-2", "Ben Castell", "Vase", "80"], ["O-3", "Ada Brook", "Bowl", "135"], ["O-4", "Ben Castell", "Mug", "12"]]); await until(() => box()); press("add"); await until(() => f("A5") === "O-4");
  assert.deepEqual([f("A6"), val("H1")], [undefined, 251]);
  await r.stop();
});

test("rows copied from another tab: asked too, with their figures as they are and not as they show", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: JAN }, { op: "cells.set", at: "H1", values: [["=SUM(D2:D4)"]] }, { op: "sheet.add", id: "s2", name: "February" }, { op: "cells.set", sheet: "s2", at: "A1", values: [["Order", "Customer", "Total", "Product"], ["O-3", "Ada Brook", 135, "Bowl"], ["O-4", "Ben Castell", 7.126, "Mug"]] }, { op: "cells.format", sheet: "s2", range: "C2:C3", fmt: "0.0" }]);
  X().switchSheet("s2"); await until(() => X().G.model.sheets.s2.cells.C3); X().setSel(0, 0, { range: { r1: 0, c1: 0, r2: 2, c2: 3 } }); document.activeElement = $(".sx-sink");
  let text = ""; for (const fn of document._listeners.get("copy")) fn({ preventDefault() {}, clipboardData: { setData(t, v) { if (t === "text/plain") text = v; }, getData: () => "" } });
  assert.match(text, /7\.1/);
  X().switchSheet("s1"); $(".sx-name").value = "A5"; key($(".sx-name"), "Enter"); document.activeElement = $(".sx-sink");
  for (const fn of document._listeners.get("paste")) fn({ preventDefault() {}, clipboardData: { setData() {}, getData: (t) => (t === "text/plain" ? text : "") } });
  await until(() => box()); press("add"); await until(() => f("A5") === "O-4");
  assert.deepEqual([f("C5"), f("D5"), f("A6"), val("H1")], ["Mug", 7.126, undefined, 246.126]);
  await p.stop();
});

test("rows without their names that stand a column off: said before they go in, and in as they are when he says so", async () => {
  const p = await open(), off = [["O-4", "5", "Ben Castell", "Mug", "12"], ["O-5", "0", "Ada Brook", "Vase", "80"]], ask = () => [...document.querySelectorAll("dialog")].at(-1);
  paste("A5", off); await until(() => ask()?.innerHTML.includes("a column off"));
  assert.match(ask().innerHTML, /“Mug” would stand under “Total”, where the list has numbers, and 1 more column is off too/);
  click(ask().querySelector('[value="no"]')); await sleep(30); assert.equal(f("A5"), undefined);
  paste("A5", off); await until(() => ask()?.innerHTML.includes("a column off")); click(ask().querySelector('[value="yes"]'));
  await until(() => f("D5") === "Mug"); assert.equal(f("E6"), 80);
  await p.stop();
});

test("a list emptied over its Total, more rows pasted without their names: asked, and the Total stays under them and counts them", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [...JAN, ["Total", null, null, "=SUM(D2:D4)"]] }]);
  const clear = () => { $(".sx-name").value = "A2:D4"; key($(".sx-name"), "Enter"); key($(".sx-sink"), "Backspace"); }, rows = (n) => Array.from({ length: n }, (_, i) => [`P-${i + 1}`, i % 2 ? "Ada Brook" : "Ben Castell", "Mug", String(10 * (i + 1))]);
  clear(); await until(() => f("A2") === undefined);
  paste("A2", rows(5)); await until(() => box());
  const text = box().innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "); assert.match(text, /Add 5 rows to the list/); assert.match(text, /What stands under it moves down 2 rows/);
  press("add"); await until(() => f("A6") === "P-5");
  assert.deepEqual([f("A7"), f("D7"), val("D7"), f("A8")], ["Total", "=SUM(D2:D6)", 150, undefined]);
  key($(".sx-sink"), "z", { metaKey: true }); await until(() => f("A5") === "Total");
  // as many as fit: in they go
  paste("A2", rows(3)); await until(() => f("A4") === "P-3"); assert.equal(box(), null); assert.deepEqual([f("A5"), val("D5")], ["Total", 60]);
  await p.stop();
});

test("names typed first, with a title over them, and the rows pasted under: no question, also with a column more than the names", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Orders of the shop"], [null], ["Order", "Customer", "Product"]] }]);
  paste("A4", [["O-1", "Ada Brook", "Mug", "24"], ["O-2", "Ben Castell", "Vase", "80"]]); await until(() => f("A5") === "O-2"); assert.equal(box(), null); assert.equal(f("D5"), 80);
  await p.stop();
});

test("more rows than the list has, pasted over it without their names: the Total under it is asked about, and kept it counts them all", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [...JAN, ["Total", null, null, "=SUM(D2:D4)"]] }]);
  const rows = Array.from({ length: 6 }, (_, i) => [`P-${i + 1}`, i % 2 ? "Ada Brook" : "Ben Castell", "Mug", String(10 * (i + 1))]), dialog = () => document.querySelector("dialog.oa-dialog"), say = (v) => click(dialog().querySelector(`[value="${v}"]`));
  paste("A2", rows); await until(() => dialog());
  assert.match(dialog().innerHTML.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "), /Keep “Total” under them\? The list has 3 rows, these are 6\. .* row 5 too, “Total”/);
  assert.equal(f("A2"), "O-1"); say("yes"); await until(() => f("A7") === "P-6");
  assert.deepEqual([f("A2"), f("A8"), f("D8"), val("D8")], ["P-1", "Total", "=SUM(D2:D7)", 210]);
  key($(".sx-sink"), "z", { metaKey: true }); await until(() => f("A5") === "Total"); assert.deepEqual([f("A2"), f("D5")], ["O-1", "=SUM(D2:D4)"]);
  paste("A2", rows); await until(() => dialog()); say("other"); await until(() => f("A7") === "P-6"); assert.equal(f("A5"), "P-4");
  await p.stop();
});

test("fewer rows than the list has, pasted over it: what is left of the old ones is said, and cleared with a press; a few put right are no new list", async () => {
  const jan = Array.from({ length: 9 }, (_, i) => [`O-${i + 1}`, "Ada Brook", "Mug", 10]), p = await openSheet([{ op: "cells.set", at: "A1", values: [JAN[0], ...jan, ["Total", null, null, "=SUM(D2:D10)"]] }]);
  const toasts = () => [...document.querySelectorAll(".toast")].filter((t) => /of the old list/.test(t.innerHTML));
  paste("A2", jan.slice(0, 5).map((r, i) => [r[0], r[1], "Mug", i === 2 ? "12" : "10"])); await until(() => f("D4") === 12); await sleep(150); assert.equal(toasts().length, 0);
  paste("A2", Array.from({ length: 6 }, (_, i) => [`P-${i + 1}`, "Ben Castell", "Vase", "100"])); await until(() => toasts().length === 1);
  assert.match(toasts()[0].innerHTML, /3 rows of the old list are still under them, from row 8/); assert.equal(val("D11"), 630);
  click(toasts()[0].querySelector("button")); await until(() => f("A8") === undefined);
  assert.deepEqual([f("A7"), f("A10"), f("A11"), val("D11")], ["P-6", undefined, "Total", 600]);
  key($(".sx-sink"), "z", { metaKey: true }); await until(() => f("A8") === "O-7");
  await p.stop();
});
