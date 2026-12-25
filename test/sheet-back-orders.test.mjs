// A sheet's Excel file come back after both of them went on working: whatever order they each typed, renamed, put lines
// in, took them out, sorted and moved in, all of hers taken puts no figure on another row or in another column than she
// meant, and changes or loses nothing of his, unless it was said first (clash) or set apart as a question (apart).
// Seeded, so a failure comes back by its number: node -e and orders(seed).story() (test/fixtures/sheet-orders.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { orders } from "./fixtures/sheet-orders.mjs";
import { takeOps, apartLine } from "../viewer/sheet-back.js";
import { compareValues } from "../viewer/sheet-compare.js";
import { applySheetOps, normalizeBook, normalizeSheet } from "../viewer/sheet-ops.js";

function many(from, n, opts) {
  let taken = 0, asked = 0;
  for (let seed = from; seed < from + n; seed++) {
    const r = orders(seed, opts);
    assert.deepEqual(r.wrong, [], `order ${seed} ${JSON.stringify(opts || {})}\n${r.wrong.length ? r.story() : ""}`);
    taken += r.taken; if (r.apart) asked++;
  }
  return { taken, asked };
}
// (a few hundred in a normal run; FULL=1 does thousands)
const some = (from, n, opts) => { const times = process.env.FULL ? 25 : 1, r = many(from, n * times, opts); return { taken: r.taken / times, asked: r.asked / times }; };
test("random orders of the two of them, rows and columns of every kind", () => {
  const { taken, asked } = some(1, 160);
  assert.ok(taken > 640, "and most of hers goes in by itself");
  assert.ok(asked < 64, "with a question in fewer than two in five");
});
test("random orders in small tables, where a row more or less is much of it", () => { some(100000, 80, { rows: 4 }); });
test("random orders among rows with the same words and amounts", () => { some(110000, 80, { rows: 12, dup: true }); });
test("random orders of the usual kind in 40 rows: few questions", () => {
  const { asked } = some(120000, 40, { rows: 40, dup: false, kinds: ["edit", "insert", "delete", "sort"] });
  assert.ok(asked < 5);
});
const LINES = ["edit", "rename", "insert", "delete", "colin", "colout"];
test("random orders of hers while nothing here changed: all of hers taken is her file, cell for cell, and nothing is asked", () => {
  some(130000, 60, { alone: true, kinds: [...LINES, "gap", "gapcol", "wipe"] });
  some(140000, 40, { alone: true, kinds: LINES, rows: 10, dup: true });
  some(150000, 40, { alone: true, kinds: [...LINES, "gap", "gapcol", "wipe"], rows: 5 });
});
test("random orders of hers with rows that read as others, sorted and moved too, while nothing here changed: every row of her file is there, and no other", () => {
  const kinds = [...LINES, "gap", "gapcol", "wipe", "twin", "same"];
  some(180000, 60, { alone: true, kinds, rows: 9, dup: true });
  some(190000, 60, { alone: true, kinds: [...kinds, "sort", "move"], rows: 7, dup: true });
});
test("random orders of hers while he put in one row: the others read as in her file, row for row", () => {
  const kinds = LINES.filter((k) => k !== "colout"), { asked } = some(160000, 60, { beside: true, kinds, rows: 10, dup: true });
  assert.ok(asked < 3);
  some(170000, 40, { beside: true, kinds });
});
test("orders that went wrong once", () => {
  for (const [rows, dup, ...seeds] of [[0, undefined, 24786, 25288, 1020204, 1020765, 2027349, 7500474], [4, undefined, 84473, 85896, 1084769, 8681826], [7, undefined, 1041102, 3042084, 3044183, 3044618], [9, undefined, 306533, 4301505], [12, true, 103281, 104658, 8150669], [5, true, 111918, 113659, 1113489, 4112259]])
    for (const seed of seeds) many(seed, 1, { ...(rows ? { rows } : {}), ...(dup ? { dup } : {}) });
});
test("orders of hers alone that went wrong once", () => { many(8200071, 1, { alone: true, kinds: [...LINES, "gap", "gapcol", "wipe", "twin", "same"], rows: 6 }); many(8601777, 1, { alone: true, kinds: [...LINES, "gap", "gapcol", "wipe"], rows: 5 }); });

// ---------- the cases by themselves, each in words

const book = (rows, sid = "s1") => { const cells = {}; rows.forEach((row, r) => row.forEach((v, c) => { if (v != null) cells[String.fromCharCode(65 + c) + (r + 1)] = typeof v === "string" && v[0] === "=" ? { f: v } : { v }; })); return { book: normalizeBook({ sheets: [{ id: sid, name: "Costs" }] }), sheets: { [sid]: normalizeSheet({ cells }) } }; };
const read = (m) => { const S = m.sheets.s1.cells, out = []; for (const [a, c] of Object.entries(S)) { const [, col, r] = /^([A-Z]+)(\d+)$/.exec(a); (out[r - 1] ||= [])[col.charCodeAt(0) - 65] = c.f ?? c.v; } return out.map((r) => r.join(" ")); };
const take = (sent, file, live) => { const r = takeOps(compareValues(sent, file), file, live, undefined, sent); applySheetOps(live, r.ops); return r; };
const HEAD = ["Item", "Amount"], ROWS = [["Rent", 1000], ["Power", 200], ["Coffee", 300], ["Bread", 400], ["Milk", 50]];

test("he sorted since it went out, she corrects a figure and puts a row in: the figure is on its own row", () => {
  const sorted = [ROWS[4], ROWS[1], ROWS[2], ROWS[3], ROWS[0]], hers = ROWS.map((r) => (r[0] === "Coffee" ? ["Coffee", 333] : r));
  const live = book([HEAD, ...sorted]);
  const r = take(book([HEAD, ...ROWS]), book([HEAD, ...hers, ["Tea", 77]]), live);
  assert.deepEqual([r.clash, r.apart], [[], []]);
  assert.deepEqual(read(live), ["Item Amount", "Milk 50", "Tea 77", "Power 200", "Coffee 333", "Bread 400", "Rent 1000"]);
});
test("she sorted in Excel and put a row in: the order here stays, the figure is on its own row", () => {
  const live = book([HEAD, ...ROWS]);
  const r = take(book([HEAD, ...ROWS]), book([HEAD, ROWS[4], ROWS[1], ["Coffee", 333], ROWS[3], ROWS[0], ["Tea", 77]]), live);
  assert.deepEqual(read(live), ["Item Amount", "Rent 1000", "Tea 77", "Power 200", "Coffee 333", "Bread 400", "Milk 50"]);
  assert.match(r.kept.join(), /sorted the rows on “Costs”: the order here stays/);
});
test("two rows with the same words, he changed one and she changed one: a question, not a guess", () => {
  const twins = [["Rent", 1000], ["Milk", 50], ["Milk", 50], ["Tea", 77]];
  const live = book([HEAD, twins[0], ["Milk", 52], twins[2], twins[3]]);
  const r = take(book([HEAD, ...twins]), book([HEAD, twins[3], ["Milk", 55], twins[1], twins[0]]), live);
  assert.deepEqual(r.ops, []);
  assert.deepEqual(read(live), ["Item Amount", "Rent 1000", "Milk 52", "Milk 50", "Tea 77"]);
  assert.equal(r.apart.length, 1);
  assert.match(apartLine(r.apart[0]), /^On “Costs”: Row 3 in their file \(Milk, 55\): not certain which row here it is, row 3 \(Milk, 52\) or row 4 \(Milk, 50\)$/);
});
test("a row she took out and he wrote in since stays, and is a question; so is a column", () => {
  const wide = [["Guest", "Nights", "Paid"], ["Ana", 2, "no"], ["Ben", 2, "no"], ["Cleo", 1, "no"]];
  const live = book([wide[0], wide[1], ["Ben", 2, "paid in cash"], wide[3]]);
  const r = take(book(wide), book([wide[0], wide[1], wide[3]]), live);
  assert.deepEqual(r.ops, []);
  assert.match(apartLine(r.apart[0]), /They took out the row Ben, 2, no: it was changed here since, row 3 \(Ben, 2, paid in cash\)/);
  const live2 = book([wide[0], ["Ana", 2, "yes"], ["Ben", 2, "yes"], wide[3]]), q = take(book(wide), book(wide.map((x) => x.slice(0, 2))), live2);
  assert.deepEqual(q.ops, []);
  assert.match(apartLine(q.apart[0]), /They took out the column Paid: it was changed here since/);
});
test("a row he took out that she changed is said, not dropped", () => {
  const live = book([HEAD, ROWS[0], ROWS[1], ROWS[3], ROWS[4]]);
  const r = take(book([HEAD, ...ROWS]), book([HEAD, ...ROWS.map((x) => (x[0] === "Coffee" ? ["Coffee", 333] : x))]), live);
  assert.deepEqual(r.ops, []);
  assert.equal(apartLine(r.apart[0]), "On “Costs”: Row 4 in their file (Coffee, 333): that row isn't here any more");
});
test("both put a row in over the total: it counts both, and that is nobody's change over the other's", () => {
  const sent = [HEAD, ...ROWS, ["Total", "=SUM(B2:B6)"]], live = book([HEAD, ...ROWS, ["Paint", 60], ["Total", "=SUM(B2:B7)"]]);
  const r = take(book(sent), book([HEAD, ...ROWS, ["Tea", 77], ["Total", "=SUM(B2:B7)"]]), live);
  assert.deepEqual([r.clash, r.apart], [[], []]);
  assert.deepEqual(read(live).slice(-3), ["Tea 77", "Paint 60", "Total =SUM(B2:B8)"]);
});
test("a formula of hers is written for where its cells are here", () => {
  const live = book([["Costs of March", null], [null, null], HEAD, ...ROWS]);
  const r = take(book([HEAD, ...ROWS]), book([[...HEAD, "With VAT"], ...ROWS.map((x, i) => [...x, `=B${i + 2}*1.21`])]), live);
  assert.deepEqual([r.clash, r.apart], [[], []]);
  assert.equal(live.sheets.s1.cells.C4.f, "=B4*1.21");
  assert.equal(live.sheets.s1.cells.C8.f, "=B8*1.21");
});
test("taken in part, then all: what is in already isn't put in again", () => {
  const sent = book([HEAD, ...ROWS]), file = book([HEAD, ROWS[0], ["Tea", 77], ...ROWS.slice(1, 4)]), live = book([HEAD, ...ROWS]), cmp = compareValues(sent, file);
  applySheetOps(live, takeOps(cmp, file, live, (sid, r, c) => r === 2 && c === 1, sent).ops);
  assert.deepEqual(read(live)[2], " 77");
  applySheetOps(live, takeOps(cmp, file, live, undefined, sent).ops);
  assert.deepEqual(read(live), ["Item Amount", "Rent 1000", "Tea 77", "Power 200", "Coffee 300", "Bread 400"]);
  const done = takeOps(cmp, file, live, undefined, sent);
  assert.deepEqual([done.ops, done.apart], [[], []]);
});
test("a note or a link on a cell counts as part of it, and a cell without one is none the worse", () => {
  const sent = book([HEAD, ...ROWS]), file = structuredClone(sent), live = structuredClone(sent);
  file.sheets.s1.cells.B3 = { v: 200, note: "Check the meter" };
  const r = take(sent, file, live);
  assert.equal(r.cells, 1);
  assert.equal(live.sheets.s1.cells.B3.note, "Check the meter");
});
test("a row with nothing but a note in a column she put in isn't an empty row: it comes along, also when the rows are in another order", () => {
  const live = book([HEAD, ROWS[4], ROWS[0], ROWS[1], ROWS[2], ROWS[3]]);
  const r = take(book([HEAD, ...ROWS]), book([[...HEAD, "Notes"], ...ROWS.map((x) => [...x, "seen"]), [null, null, "All checked by Mira"]]), live);
  assert.deepEqual(r.apart, []);
  assert.ok(read(live).some((x) => x.trim() === "All checked by Mira"), read(live).join(" | "));
});

// ---------- rows that read the same

const line = (m) => read(m).slice(1);
test("the same row twice, she corrects the first and takes out the row between them: the first is corrected here too", () => {
  const rows = [["Rent", 900], ["Milk", 40], ["Bread", 625], ["Tea", 12], ["Bread", 625], ["Van", 80]], hers = [rows[0], rows[1], ["Bread", 12.5], rows[4], rows[5]];
  const live = book([HEAD, ...rows]), r = take(book([HEAD, ...rows]), book([HEAD, ...hers]), live);
  assert.deepEqual(line(live), ["Rent 900", "Milk 40", "Bread 12.5", "Bread 625", "Van 80"]);
  assert.deepEqual([r.apart, r.kept], [[], []]);
});
test("three rows the same, she changes the second: the second changes here, also with rows of his put in and changed around them", () => {
  const C = ["Coffee", 200], rows = [["Rent", 900], C, C, C, ["Van", 80]], file = () => book([HEAD, rows[0], C, ["Coffee", 250], C, rows[4]]);
  const live = book([HEAD, ...rows]);
  assert.deepEqual(take(book([HEAD, ...rows]), file(), live).apart, []);
  assert.deepEqual(line(live), ["Rent 900", "Coffee 200", "Coffee 250", "Coffee 200", "Van 80"]);
  const his = book([HEAD, ["Phone", 30], ["Rent", 950], C, C, C, ["Van", 80], ["Tea", 5]]), r = take(book([HEAD, ...rows]), file(), his);
  assert.deepEqual([r.apart, r.clash], [[], []]);
  assert.deepEqual(line(his), ["Phone 30", "Rent 950", "Coffee 200", "Coffee 250", "Coffee 200", "Van 80", "Tea 5"]);
});
test("three rows the same, she changes one, and he took one of them out or changed one: a question", () => {
  const C = ["Coffee", 200], rows = [["Rent", 900], C, C, C, ["Van", 80]], file = book([HEAD, rows[0], C, ["Coffee", 250], C, rows[4]]);
  for (const now of [[rows[0], C, C, rows[4]], [rows[0], ["Coffee", 210], C, C, rows[4]]]) {
    const live = book([HEAD, ...now]), before = read(live), r = take(book([HEAD, ...rows]), file, live);
    assert.deepEqual([r.ops, read(live)], [[], before]);
    assert.deepEqual(r.apart.map((x) => [x.why, x.at]), [["which", "Row 4"]]);
  }
});
test("nothing here changed: a row she cleared stays as an empty row, and a total reads what it reads in her file", () => {
  const rows = [["Rent", 900], ["Milk", 40], ["Bread", 625], ["Total", "=SUM(B2:B4)"]];
  const live = book([HEAD, ...rows]);
  live.sheets.s1.cells.B3.fmt = "0.00";
  const r = take(book([HEAD, ...rows]), book([HEAD, rows[0], [], rows[2], ["Tea", 5], ["Total", "=SUM(B2:B4)"]]), live), S = live.sheets.s1.cells;
  assert.deepEqual([r.apart, r.gone], [[], []]);
  assert.deepEqual(["A3", "B3"].map((a) => S[a]?.v ?? null), [null, null]);
  assert.equal(S.B3.fmt, "0.00", "the row is still his, with its look");
  assert.deepEqual([S.A5.v, S.B6.f], ["Tea", "=SUM(B2:B4)"]);
  const left = take(book([HEAD, ...rows]), book([HEAD, rows[0], [], rows[2], ["Tea", 5], ["Total", "=SUM(B2:B4)"]]), live);
  assert.deepEqual([left.ops, left.apart], [[], []], "taken once, there is nothing left of it");
});
test("a row that reads as another one is taken out while a third one is typed over to read the same: it goes, not twice in the sheet", () => {
  const N = ["Item", "Amount", "Note"], sent = [["Rent", 200, "ask Joris"], ["Rent", 200], ["Rent", 100], ["Power", 200], ["Rent", 100, "paid"], ["Rent", 200]];
  const hers = [sent[0], sent[1], ["Rent", 200], ["Hinges", 12.5], ["Rent", 12.5, "half"], sent[3], sent[4]];
  const live = book([N, ...sent]), r = take(book([N, ...sent]), book([N, ...hers]), live);
  assert.deepEqual(r.apart, []);
  assert.deepEqual(line(live).sort(), read(book(hers)).sort());
});
test("he sorted, and of two rows the same she changed the first: the first of them here changes", () => {
  const sent = [["Rent", 100], ["Power", 200], ["Coffee", 90], ["Tea", 95], ["Power", 200]];
  const live = book([HEAD, ["Coffee", 90], ["Tea", 95], ["Rent", 100], ["Power", 200], ["Power", 200]]);
  const r = take(book([HEAD, ...sent]), book([HEAD, sent[0], ["Power", 250], ...sent.slice(2)]), live);
  assert.deepEqual([r.apart, r.clash], [[], []]);
  assert.deepEqual(line(live), ["Coffee 90", "Tea 95", "Rent 100", "Power 250", "Power 200"]);
});
test("she took one row out and typed another over to read just like it, and he changed the one she took out: a question, his figure stays", () => {
  const sent = [["Coffee", 100], ["Rent", 300], ["Coffee", 200], ["Van", 80], ["Milk", 5]];
  const live = book([HEAD, ["Coffee", 1327], ...sent.slice(1)]), before = read(live);
  const r = take(book([HEAD, ...sent]), book([HEAD, sent[1], ["Coffee", 100], sent[3], sent[4]]), live);
  assert.deepEqual(read(live), before);
  assert.match(r.apart.map(apartLine).join("\n"), /Coffee, 200/);
});
test("a row of hers with the name of one she took out, put in over the row before it: not that one, where he wrote beside it", () => {
  const sent = [["Power", 100, "paid"], ["Coffee", 90], ["Power", 100, "monthly"], ["Rent", 200], ["Power", 100], ["Rent", 100, "paid"]], N = ["Item", "Amount", "Note"];
  const live = book([[...N, "Room"], ...sent.map((x, k) => [x[0], x[1], x[2] ?? null, k === 4 ? null : `Room ${k}`])]);
  const r = take(book([N, ...sent]), book([N, sent[0], sent[1], ["Rent", 556], ["Power", 1882, "monthly"], sent[4], sent[5]]), live);
  assert.equal(line(live).filter((x) => /^Rent 200 +Room 3$/.test(x)).length, 1);
  assert.match(r.apart.map(apartLine).join("\n"), /Rent, 556/);
});
test("two rows with one name, she changes one and he the other to the same figure: hers goes in on her row", () => {
  const sent = [["Paint", 825], ["Drills", 700], ["Saws", 90], ["Drills", 225], ["Milk", 5]];
  const live = book([HEAD, sent[4], sent[3], sent[2], ["Drills", -40]]);      // he sorted, took Paint out and changed the first Drills
  const r = take(book([HEAD, ...sent]), book([HEAD, ...sent.slice(0, 3), ["Drills", -40], sent[4]]), live);
  assert.deepEqual([r.apart, r.clash], [[], []]);
  assert.deepEqual(line(live), ["Milk 5", "Drills -40", "Saws 90", "Drills -40"]);
});
test("she gives a row another name, he took it out and put another in under the old name: a question, his new row stays", () => {
  const N = ["Item", "Amount", "Note"], sent = [["Rent", 25, "x"], ["Power", 875, "monthly"], ["Phone", 425, "paid"], ["Paint", 550, "y"], ["Bread", 600, "paid"]];
  for (const now of [[sent[0], sent[2], sent[3], ["Power", -40], sent[4]], [sent[0], ["Tea", 3], ["Power", -40], sent[2], sent[3], sent[4]]]) {
    const live = book([N, ...now]), before = read(live), r = take(book([N, ...sent]), book([N, sent[0], ["Milk", 875, "monthly"], ...sent.slice(2)]), live);
    assert.deepEqual([read(live), r.clash], [before, []]);
    assert.match(r.apart.map(apartLine).join("\n"), /Row 3 in their file \(Milk, 875, monthly\)/);
  }
});
test("nothing here changed, and a row she typed over reads as one she took out or changed: still her file, row for row", () => {
  const N = ["Item", "Amount", "Note"], C = ["Coffee", 200], sent = [C, ["Rent", 200, "ask Joris"], ["Rent", 200], ["Coffee", 100, "ask Joris"], ["Coffee", 100]];
  const two = [["Power", 100, "paid"], ["Rent", 100], C, ["Tea", 100, "paid"], C, ["Coffee", 100], ["Rent", 200, "paid"]];
  for (const [rows, hers] of [[sent, [["Rent", 200], sent[1], ["Rent", 650], sent[3], ["Coffee", 100, "later"]]], [two, [two[0], two[1], C, ["Ink", 100, "paid"], ["Rent", 200], two[5]]]]) {
    const live = book([N, ...rows]), file = book([N, ...hers]), r = take(book([N, ...rows]), file, live);
    assert.deepEqual([read(live), r.apart], [read(file), []]);
  }
});
test("one cell taken of a row she put in, under a row of his: Take all fills that row, and doesn't put it in again", () => {
  const N = ["Item", "Amount", "Kind"], sent = [["Rent", 80, "House"], ["Bread", 590, "Food"], ["Milk", 69, "House"], ["Tea", 12, "Food"]], base = book([N, ...sent]);
  const file = book([N, ...sent.slice(0, 3), ["Sugar", 4071, "Shop"], sent[3]]), live = book([N, sent[0], sent[1], ["Ink", 20, "Desk"], sent[3]]), cmp = compareValues(base, file);
  applySheetOps(live, takeOps(cmp, file, live, (sid, r, c) => r === 4 && c === 1, base).ops);
  assert.equal(line(live).filter((x) => /4071/.test(x)).length, 1);
  applySheetOps(live, takeOps(cmp, file, live, undefined, base).ops);
  assert.deepEqual(line(live).filter((x) => /4071|Ink/.test(x)).sort(), ["Ink 20 Desk", "Sugar 4071 Shop"]);
});
test("all of it taken with nothing changed here: the sheet reads as their file, and taking it again finds nothing", () => {
  // (two of them changed places, and reads as if both were typed over)
  const N = ["Item", "Amount", "Kind"], sent = [["Rent", 60, "Food"], ["Rent", 40, "Food"], ["Power", 30, "Tax"], ["Bread", 40, "Food"], ["Bread", 40, "Food"], ["Milk", 9, "Tax"]];
  const base = book([N, ...sent]), file = book([N, sent[0], sent[3], sent[2], sent[1], sent[4], ["Milk", 10, "Tax"]]), live = structuredClone(base), cmp = compareValues(base, file);
  applySheetOps(live, takeOps(cmp, file, live, undefined, base).ops);
  assert.deepEqual(line(live).sort(), line(file).sort());
  const again = takeOps(cmp, file, live, undefined, base);
  assert.deepEqual([again.ops, again.apart, again.there > 0], [[], [], true]);
});
