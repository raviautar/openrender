// An error in a cell in plain words (viewer/sheet-why.js): what is wrong, where it starts, and a fix that works.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { whyError, closest, apart } from "../viewer/sheet-why.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { openSheet, $, buttons, until, shown, sleep, fire } from "./sheet-page.mjs";
import { hooks } from "../viewer/sheet.js";
after(() => setTimeout(() => process.exit(), 50));

// the sheet, its error explained, and what the cell shows after each fix
function why(cells, at, costs) {
  const m = { book: emptyBook(), sheets: { s1: emptySheet() } }, p = /([A-Z]+)(\d+)/.exec(at), r = p[2] - 1, c = p[1].charCodeAt(0) - 65;
  if (costs) applySheetOps(m, [{ op: "sheet.add", name: "Costs" }, { op: "cells.set", sheet: "Costs", at: "A1", values: costs, raw: true }]);
  applySheetOps(m, Object.entries(cells).map(([a, v]) => ({ op: "cells.set", sheet: "s1", at: a, values: Array.isArray(v) ? v : [[v]], raw: true })));
  const w = whyError(createEngine(m), m, "s1", r, c);
  const after = (ops, a = at) => { const n = structuredClone(m), q = /([A-Z]+)(\d+)/.exec(a); applySheetOps(n, ops); return createEngine(n).show("s1", q[2] - 1, q[1].charCodeAt(0) - 65).text; };
  return { ...w, w, from: w && `${w.at.sid === "s1" ? "" : "other!"}${String.fromCharCode(65 + w.at.c)}${w.at.r + 1}`, fix: (i = 0, all = false, a = at) => after(all ? w.fixes[i].more.ops : w.fixes[i].ops, a), labels: w?.fixes.map((x) => x.label) };
}
const GOODS = [["Coffee", 3], ["Tea", 4], ["Milk ", 5], ["1002", 6], [7, 8]];

test("a division by nothing names the cell, and the fix goes for the cells with the same formula too", () => {
  const w = why({ A1: [[5, null, "=A1/B1"], [6, 2, "=A2/B2"], [7, 0, "=A3/B3"]] }, "C1");
  assert.equal(w.say, "It divides by B1, which is empty.");
  assert.deepEqual(w.labels, ["Show nothing while B1 is empty"]);
  assert.equal(w.fix(), "");
  assert.equal(w.fix(0, true, "C2"), "3");
  assert.equal(w.fix(0, true, "C3"), "");
  assert.equal(why({ A1: 5, B1: 3, B2: 3, C1: "=A1/(B1-B2)" }, "C1").say, "It divides by B1-B2, which is 0.");
  assert.equal(why({ C1: "=AVERAGE(A1:A9)" }, "C1").say, "There are no numbers in A1:A9.");
});

test("a fix keeps the $ signs, so the same fix in the cells under it reads the same total or list", () => {
  const share = why({ A1: [["Tea", 10, "=B1/$E$1"], ["Cake", 30, "=B2/$E$1"], ["Pie", 60, "=B3/$E$1"]] }, "C1");
  assert.equal(share.say, "It divides by E1, which is empty.");
  assert.deepEqual(share.w.fixes[0].more.ops[0].values, [['=IF($E$1=0,"",B1/$E$1)'], ['=IF($E$1=0,"",B2/$E$1)'], ['=IF($E$1=0,"",B3/$E$1)']]);
  assert.equal(why({ B1: 5, B2: 5, C1: "=9/(B1-$B$2)" }, "C1").say, "It divides by B1-B2, which is 0.");
  const look = why({ A1: [["", "=VLOOKUP($A$1,Costs!$A$1:$B$5,2,FALSE)"], ["", "=VLOOKUP($A$1,Costs!$A$1:$B$5,2,FALSE)"]] }, "B1", GOODS);
  assert.deepEqual(look.w.fixes[0].more.ops[0].values, [1, 2].map(() => ['=IF($A$1="","",VLOOKUP($A$1,Costs!$A$1:$B$5,2,FALSE))']));
  assert.equal(why({ C1: "=VLOOKUP(\"Tea\",Costs!$A$1:$B$5,3,FALSE)" }, "C1", GOODS).say, "It asks for column 3 of Costs!A1:B5, which has 2.");
});

test("an error read from another cell is explained where it starts, on another tab too", () => {
  const w = why({ A1: 5, C1: "=A1/B1", D1: "=C1*2", E1: "=SUM(C1:D1)+1" }, "E1");
  assert.equal(w.from, "C1"); assert.equal(w.here, false);
  // D1 multiplies it, and an empty text there would only be the next error
  assert.deepEqual(w.labels, ["Show 0 while B1 is empty"]);
  assert.equal(w.fix(), "1");
  assert.equal(why({ A1: "=Costs!B1*2" }, "A1", [[1, "=A1/0"]]).from, "other!B1");
});

test("a lookup that finds nothing says what is there: a misspelt word, a space, a number kept as text, an empty cell", () => {
  const look = (v) => why({ A1: GOODS, ...(v == null ? {} : { D1: v }), E1: "=VLOOKUP(D1,A1:B5,2,FALSE)" }, "E1");
  const a = look("Cofee");
  assert.equal(a.say, "“Cofee” isn't in A1:A5. “Coffee” is, in A1.");
  assert.deepEqual(a.labels, ["Make D1 “Coffee”", "Show “Not found” instead"]);
  assert.equal(a.fix(), "3"); assert.equal(a.fix(1), "Not found");
  const b = look("Milk");
  assert.equal(b.say, "A3 has a space after “Milk”, so the two aren't the same."); assert.equal(b.fix(), "5");
  const c = look(1002);
  assert.equal(c.say, "It looks for the number 1002, and A4 has it as text."); assert.equal(c.fix(), "6");
  const d = look("7");
  assert.equal(d.say, "D1 is “7” as text, and A5 has it as a number."); assert.equal(d.fix(), "8");
  const e = look(null);
  assert.equal(e.say, "D1, what it looks for, is empty."); assert.equal(e.fix(), "");
  assert.equal(look("Sugar").say, "“Sugar” isn't in A1:A5.");
  // two as close: neither is offered
  assert.equal(closest("Tee", ["Tea", "Tes"]), null);
  assert.equal(closest("Coffee", ["Tea", "Milk"]), null);
  assert.equal(apart("ab", "ba"), 1);
});

test("a word that is in the list, which isn't in order: that, and not a space nobody typed; the fix looks for the exact one", () => {
  const list = { A1: [["pear", 1], ["fig", 2], ["apple", 3]] };
  const a = why({ ...list, D1: "apple", E1: "=VLOOKUP(D1,A1:B3,2)" }, "E1");
  assert.equal(a.say, "“apple” is in A3, but the formula goes through A1:A3 as if it were in order.");
  assert.deepEqual(a.labels, ["Look for the exact one", "Show “Not found” instead"]); assert.equal(a.fix(), "3");
  const b = why({ ...list, D1: "Apple", E1: "=MATCH(D1,A1:A3)" }, "E1");
  assert.equal(b.say, "“Apple” is in A3, but the formula goes through A1:A3 as if it were in order."); assert.equal(b.fix(), "3");
  // one that does have a space is said to, also in such a list
  assert.equal(why({ ...list, D1: "apple ", E1: "=VLOOKUP(D1,A1:B3,2)" }, "E1").say, "D1 has a space after “apple”, so the two aren't the same.");
});

test("text where a number goes: the cell, and the number it holds, shown as it was", () => {
  const a = why({ A1: "12 pcs", B1: "=A1*2" }, "B1");
  assert.equal(a.say, "A1 holds “12 pcs”, which is text, so it can't be multiplied.");
  assert.equal(a.fix(), "24"); assert.equal(a.fix(0, false, "A1"), "12 pcs");
  const b = why({ A1: " ", B1: "=A1+2" }, "B1");
  assert.equal(b.say, "A1 looks empty, but holds a space."); assert.equal(b.fix(), "2");
  // a word stays a word: nothing to press
  assert.deepEqual(why({ A1: "n/a", B1: "=A1+2" }, "B1").labels, []);
});

test("a misspelt function, a word without quotes, a bracket or quote left open, a tab's name", () => {
  for (const [cells, at, say, shows] of [
    [{ A1: 4, C1: "=AVG(A1:A3)" }, "C1", "There's no function called AVG. AVERAGE is one.", "4"],
    [{ A1: 4, C1: "=SUMM(A1:A3)" }, "C1", "There's no function called SUMM. SUM is one.", "4"],
    [{ A1: "Yes", C1: "=IF(A1=Yes,1,2)" }, "C1", "Yes isn't a name here. Words in a formula go between quotes.", "1"],
    [{ A1: 4, C1: "=Cost!B1+1" }, "C1", "There's no tab called “Cost”.", "4"],
  ]) { const w = why(cells, at, GOODS); assert.equal(w.say, say); assert.equal(w.fix(), shows, say); }
  for (const [f, say, shows] of [["=SUM(A1:A3", "A bracket isn't closed.", "4"], ["=SUM(A1:A3))", "There's a bracket too many.", "4"], ['=IF(A1=4,"yes,2)', "A quote isn't closed.", "yes"], ["=IF(A1=4,“yes”,2)", "It has curly quotes, and a formula needs straight ones.", "yes"], ["=A1+", "It ends in the middle.", "4"]]) {
    const w = why({ A1: 4, C1: { f } }, "C1");
    assert.equal(w.say, say, f); assert.equal(w.fix(), shows, f);
  }
});

test("a list with no room, a total that counts itself, a round of cells, a column too far", () => {
  const a = why({ A1: "=SEQUENCE(5)", A4: "x" }, "A1");
  assert.equal(a.say, "Its result takes 5 rows, and A4 is in the way: it holds “x”."); assert.deepEqual(a.go, { sid: "s1", r: 3, c: 0, v: "x" });
  const b = why({ A1: 1, A2: 2, A3: "=SUM(A1:A3)" }, "A3");
  assert.equal(b.say, "A3 is in A1:A3, which it counts itself, so it never gets done."); assert.equal(b.fix(), "3");
  assert.equal(why({ A1: "=B1", B1: "=C1+1", C1: "=A1" }, "B1").say, "B1 reads C1, C1 reads A1, A1 reads B1: they go round and round.");
  assert.equal(why({ A1: GOODS, C1: '=VLOOKUP("Tea",A1:B5,3,FALSE)' }, "C1").say, "It asks for column 3 of A1:B5, which has 2.");
  assert.equal(why({ A1: 1 }, "A1").w, null);
});

test("on the page: the card names the cell, one press mends it, and Undo brings it back", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Coffee", 3], ["Tea", 4]] }, { op: "cells.set", at: "D1", values: [["Cofee", "=VLOOKUP(D1,A1:B2,2,FALSE)"]] }]);
  hooks.X.notes.why(0, 4);
  await until(() => $(".sx-ncard"));      // (what reads the error is loaded then)
  assert.match($(".sx-ncard").textContent, /“Cofee” isn.{1,5}t in A1:A2\. “Coffee” is, in A1\./);
  $('.sx-ncard [data-a="fix"]').click();
  const val = () => hooks.X.G.engine.show(hooks.X.G.sid, 0, 4).text;
  await until(() => val() === "3");
  assert.equal($(".sx-ncard"), null);
  hooks.X.undo();
  await until(() => val() === "#N/A");
  fire("online"); await sleep(100); await p.stop();
});

test("words after an = are offered as the formula they mean while typing, and in the card when they went in as they are", async () => {
  const p = await openSheet([{ op: "cells.set", at: "A1", values: [["Item", "Cost", "Status"], ["Tea", 4, "Paid"], ["Mug", 9, "Open"], ["Jam", 5, "Paid"]] }]);
  const X = hooks.X, G = X.G;
  X.setSel(1, 4); X.startEdit({ text: "=total of cost where status is paid", origin: "type" });
  const b = $(".sx-suggest [data-said]");
  assert.match(b.textContent, /Total of Cost where Status is Paid.*=SUMIFS\(B2:B4,C2:C4,"Paid"\)/);
  b.dispatchEvent({ type: "mousedown", target: b, bubbles: true, preventDefault() {} });
  X.commitEdit(); await until(() => G.engine.value(G.sid, 1, 4) === 9);
  X.apply([{ op: "cells.set", at: "E3", values: [["=average cost for open"]] }]);
  X.notes.why(2, 4);
  await until(() => $(".sx-ncard"));
  assert.match($(".sx-ncard").textContent, /These are words\. As a formula it is average of Cost where Status is Open\./);
  $('.sx-ncard [data-a="fix"]').click();
  await until(() => G.engine.value(G.sid, 2, 4) === 9);
  fire("online"); await sleep(100); await p.stop();
});

test("what reads a cell is given with its formula, so the card picks the fix that keeps those right in a large sheet too", () => {
  const cells = { A2: { v: 5 }, B2: { v: 0 }, C2: { f: "=A2/B2" }, D2: { f: "=C2*2" }, E2: { f: "=C2&\"\"" } };
  const e = createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: "en-US" }, sheets: { s1: { cells } } });
  assert.deepEqual(e.readers("s1", 1, 2), [{ sid: "s1", r: 1, c: 3, f: "=C2*2" }, { sid: "s1", r: 1, c: 4, f: "=C2&\"\"" }]);
});
