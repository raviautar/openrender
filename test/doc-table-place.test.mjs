// A suggestion on a table goes into its own row and column, on a cell that reads as it did when it was made, or it waits
// (viewer/doc-table-edits.js): never into the next month, the row below or a figure that has its digits in it. The same
// for an agent, a person and a Word file that comes back. Made-up numbers.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { readZip, zip } from "../lib/zip.mjs";
import { suggestionsForEdits, acceptInto, placeOf, overWords, ofTable, sgParts } from "../viewer/doc-edits.js";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S?.stop(); });
const j = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body && !Buffer.isBuffer(body) ? { "content-type": "application/json" } : {}, body: body && !Buffer.isBuffer(body) ? JSON.stringify(body) : body }); const t = await r.json(); if (!r.ok) throw Object.assign(new Error(t.error), { status: r.status }); return t; };
const table = (rows) => rows.map((r, i) => `| ${r.join(" | ")} |${i ? "" : `\n|${" --- |".repeat(r.length)}`}`).join("\n");
const doc = (rows) => `First words.\n\n${table(rows)}\n\nLast words.\n`;
const rowsOf = (md) => parseDoc(md).find((b) => b.type === "table")?.rows.map((r) => r.map((c) => c.map((x) => x.text).join("")));

// She makes `was` into `hers` (an agent's suggestion, or in Word without tracking), he made it `his` meanwhile.
async function both(how, was, hers, his) {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Costs" }), d = `/api/artifacts/${id}/doc`;
  await j("PUT", `${d}/tabs/t1`, { markdown: doc(was) });
  let file = null;
  if (how === "agent") await j("POST", `${d}/tabs/t1/edits`, { edits: [{ find: table(was), replace: table(hers) }], suggest: true, as: "agent", name: "Claude" });
  else {
    file = readZip(Buffer.from(await (await fetch(`${S.url}${d}/export?format=docx`)).arrayBuffer()));
    const part = file.find((f) => f.name === "word/document.xml"), x = part.data.toString("utf8"), tbl = /<w:tbl>[^]*?<\/w:tbl>/.exec(x)[0], trs = tbl.match(/<w:tr\b[^]*?<\/w:tr>/g);
    const put = (tr, cells) => { let k = 0; return tr.replace(/<w:tc>[^]*?<\/w:tc>/g, (tc) => { const t = cells[k++]; return tc.replace(/(<w:t(?: [^>]*)?>)[^<]*(<\/w:t>)/, (_, a, b) => a + t + b); }); };
    part.data = Buffer.from(x.replace(tbl, () => tbl.slice(0, tbl.indexOf(trs[0])) + hers.map((r, i) => put(trs[Math.min(i, trs.length - 1)], r)).join("") + tbl.slice(tbl.lastIndexOf("</w:tr>") + 7)));
  }
  await j("PUT", `${d}/tabs/t1`, { markdown: doc(his) });
  if (file) assert.equal((await j("POST", `${d}/word?back=1`, zip(file))).id, id);
  const items = async () => (await j("GET", `${d}/suggestions`)).items, accept = (s, body = {}) => j("POST", `${d}/suggestions/${s.id}/accept`, body).then(() => null, (e) => { assert.equal(e.status, 409); return e.message; });
  return { items, accept, now: async () => rowsOf((await j("GET", `${d}/tabs/t1`)).markdown), done: () => j("DELETE", `/api/artifacts/${id}`) };
}

const YEAR = [["Item", "Jan", "Feb", "Mar"], ["Rent", "900", "900", "900"], ["Power", "120", "115", "98"]];
const withCell = (rows, r, c, t) => rows.map((x, i) => x.map((v, k) => (i === r && k === c ? t : v)));
const F = (v) => [["Item", "Jan", "Feb"], ["Staff", v, "7"], ["Paint", "31", "32"]];
// [name, was, hers, his, what it says is there now, the cell once he takes hers over his]
const CELLS = [
  ["January he changed too, February the same figure", YEAR, withCell(YEAR, 1, 1, "910"), withCell(YEAR, 1, 1, "950"), "it says “950” there now", "910"],
  ["January he emptied", YEAR, withCell(YEAR, 1, 1, "910"), withCell(YEAR, 1, 1, ""), "it is empty there now", "910"],
  ...[["4,200", "4,250", "5,200"], ["1.250", "1.300", "2.250"], ["98", "99", "198"], ["12.50", "12.75", "13.50"], ["98", "99", "98.50"], ["-500", "500", "-700"], ["9%", "21%", "19%"], ["€40", "€45", "€140"]]
    .map(([was, hers, his]) => [`${was} to ${hers}, he made it ${his}`, F(was), F(hers), F(his), `it says “${his}” there now`, hers]),
];
for (const how of ["agent", "word"]) for (const [name, was, hers, his, says, over] of CELLS) test(`${how}: ${name}: it waits, and put in over his it stands in that cell alone`, async () => {
  const d = await both(how, was, hers, his), [s, ...more] = await d.items();
  assert.equal(more.length, 0);
  const cell = was[1].findIndex((v, k) => v !== hers[1][k]);
  assert.deepEqual([s.quote, s.text], [was[1][cell], hers[1][cell]], "the whole figure");
  if (how === "word") assert.equal(s.unsure, true, "Accept all leaves it");
  const no = await d.accept(s);
  assert.ok(no.includes("the words this suggestion changes are no longer there") && no.includes(says), no);
  assert.deepEqual(await d.now(), his);
  assert.equal(await d.accept(s, { over: true }), null);
  assert.deepEqual(await d.now(), withCell(his, 1, cell, over));
  await d.done();
});

test("where he changed another cell, moved the row and put a column in, hers goes into her own cell", async () => {
  for (const how of ["agent", "word"]) {
    const d = await both(how, YEAR, withCell(YEAR, 1, 1, "910"), [["Item", "Note", "Jan", "Feb", "Mar"], ["Power", "", "120", "115", "98"], ["Rent", "cold", "900", "950", "900"], ["Water", "", "900", "900", "900"]]);
    const [s] = await d.items();
    assert.ok(!s.unsure);
    assert.equal(await d.accept(s), null);
    assert.deepEqual((await d.now())[2], ["Rent", "cold", "910", "950", "900"], how);
    await d.done();
  }
});

test("its row or its column gone, or another by its name: no place, also when asked to put it in over", async () => {
  const hers = withCell(YEAR, 1, 1, "910"), water = ["Water", "900", "900", "900"];
  const gone = {
    "the row out, another with the same figures there": [YEAR[0], water, YEAR[2]],
    "two rows of that name now": [YEAR[0], YEAR[1], ["Rent", "900", "40", "41"], YEAR[2]],
    "the column out": YEAR.map((r) => [r[0], r[2], r[3]]),
    "the column named otherwise": withCell(YEAR, 0, 1, "Budget"),
  };
  for (const how of ["agent", "word"]) for (const [name, his] of Object.entries(gone)) {
    const d = await both(how, YEAR, hers, his), [s] = await d.items();
    if (how === "word") assert.equal(s.unsure, true, name);
    assert.match(await d.accept(s), /no longer there/, name);
    assert.match(await d.accept(s, { over: true }), /no longer there/, name);
    assert.deepEqual(await d.now(), his, name);
    await d.done();
  }
});

test("a row goes out, or is replaced, only while every cell of it reads as it did; the row for it comes with it or not at all", async () => {
  const T = [["Item", "Jan"], ["Rent for Delft", "4,200"], ["Power", "120"], ["Paint", "31"]], his = withCell(T, 1, 1, "4,250");
  for (const how of ["agent", "word"]) {
    const out = await both(how, T, [T[0], T[2], T[3]], his), [a] = await out.items();
    assert.deepEqual([a.kind, a.del, a.unsure], ["row", true, how === "word" || undefined]);
    assert.match(await out.accept(a), /it says “Rent for Delft · 4,250” there now/);
    assert.deepEqual(await out.now(), his);
    assert.equal(await out.accept(a, { over: true }), null);
    assert.deepEqual(await out.now(), [T[0], T[2], T[3]]);
    await out.done();
    const other = [T[0], ["Storage", "77"], T[2], T[3]], put = await both(how, T, other, his), list = await put.items();
    assert.equal(list.length, 1, "one card");
    assert.deepEqual(sgParts(list[0]).map(([k]) => k), ["Delete the row", "Add a row"]);
    assert.match(await put.accept(list[0]), /it says “Rent for Delft · 4,250” there now/);
    assert.deepEqual(await put.now(), his);
    await put.done();
    const fine = await both(how, T, other, withCell(T, 2, 1, "121"));
    assert.equal(await fine.accept((await fine.items())[0]), null);
    assert.deepEqual(await fine.now(), withCell(other, 2, 1, "121"), "where he left that row, it is the new one");
    await fine.done();
  }
});

test("a table for each year: hers goes into her year's, and with that one gone into none", () => {
  const year = (n, v) => `## ${n}\n\n${table(withCell(YEAR, 1, 1, v))}\n\n`, was = year(2025, "900") + year(2026, "900");
  const [s] = suggestionsForEdits(was, [{ replace_section: "2026", markdown: year(2026, "910").replace("## 2026\n\n", "") }]);
  assert.ok(ofTable(s));
  assert.equal(placeOf(parseDoc(`Words.\n\n${was}`), s).bi, 4);
  assert.equal(placeOf(parseDoc(year(2025, "900")), s), null);
  assert.equal(placeOf(parseDoc(year(2024, "900") + year(2025, "900")), s), null);
});

test("a person's own, sent without how its place read, gets the same", async () => {
  const { id } = await j("POST", "/api/artifacts", { type: "doc", title: "Costs" }), d = `/api/artifacts/${id}/doc`;
  await j("PUT", `${d}/tabs/t1`, { markdown: doc(YEAR) });
  const s = await j("POST", `${d}/suggestions`, { tab: "t1", kind: "text", quote: "900", text: "910", before: "", after: "", art: { type: "table", row: 1, col: 1 }, blockText: "Rent · 900 · 900 · 900" });
  await j("PUT", `${d}/tabs/t1`, { markdown: doc(withCell(YEAR, 1, 1, "950")) });
  await assert.rejects(j("POST", `${d}/suggestions/${s.id}/accept`, {}), /it says “950” there now/);
});

test("a new column keeps its figures to the right, on its own card", () => {
  const right = (t) => t.replace(/ --- \|/g, " ---: |"), wide = YEAR.map((r, i) => [...r, ["Apr", "20", "30"][i]]);
  const list = suggestionsForEdits(right(table(YEAR)), [{ find: right(table(YEAR)), replace: right(table(wide)) }]), blocks = parseDoc(right(table(YEAR)));
  assert.deepEqual(list.map((s) => s.kind), ["col"]);
  acceptInto(blocks, list[0]);
  assert.equal(serializeDoc(blocks).trim(), right(table(wide)));
});

test("random: she changes cells and rows, he changes, empties, moves, adds and takes out: every cell is his, or hers in her own", () => {
  let a = 20261225;
  const rnd = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const int = (n) => Math.floor(rnd() * n), pick = (l) => l[int(l.length)], p = (x) => rnd() < x;
  const NAMES = ["Rent", "Power", "Water", "Staff", "Rent for Delft", "Paint", "Tax"], FIG = ["900", "900", "4,200", "1.250", "98", "12.50", "-500", "€ 40", "9%", "0"];
  let id = 0, taken = 0, waits = 0;
  const C = (t) => ({ id: id++, t }), other = (t) => { let v; do v = p(0.3) ? `1${t.replace(/^[-€ ]+/, "")}` : p(0.5) ? t.replace(/\d/, (c) => String((+c + 1 + int(8)) % 10)) : pick(FIG); while (v === t); return v; };
  const md = (T) => doc(T.map((r) => r.map((c) => c.t))), copy = (T) => T.map((r) => r.map((c) => ({ ...c })));
  for (let n = 0; n < (process.env.FULL ? 6000 : 500); n++) {
    const w = 2 + int(3), same = p(0.4) ? pick(FIG) : null, names = [...NAMES].sort(() => rnd() - 0.5);
    const T = [["Item", "Jan", "Feb", "Mar"].slice(0, w).map(C), ...Array.from({ length: 2 + int(4) }, (_, r) => [C(names[r]), ...Array.from({ length: w - 1 }, () => C(same && p(0.7) ? same : pick(FIG)))])];
    const H = copy(T), hers = new Map(), out = new Set(), mine = [];
    for (let k = 1 + int(3); k--;) {
      const r = 1 + int(H.length - 1), x = rnd();
      if (x < 0.15) { const row = [C("Tiles"), ...Array.from({ length: w - 1 }, () => C(String(7000 + id)))]; H.splice(r, 0, row); mine.push(row); }
      else if (x < 0.3 && H.length > 3 && !mine.includes(H[r])) { const [o] = H.splice(r, 1); out.add(o[0].id); for (const c of o) hers.delete(c.id); }
      else { const c = pick(H[r]); if (mine.includes(H[r]) || H[r].filter((q) => !hers.has(q.id)).length < 2 || hers.has(c.id)) continue; hers.set(c.id, c.t = c === H[r][0] ? `${c.t} new` : other(c.t)); }
    }
    if (md(T) === md(H)) continue;
    const I = copy(T);
    for (let k = int(4); k--;) {
      const r = 1 + int(I.length - 1), x = rnd(), c = p(0.5) && hers.size ? I.slice(1).flat().find((q) => q.id === pick([...hers.keys()])) || pick(I[r]) : pick(I[r]);
      if (x < 0.4) c.t = I.some((q) => q[0] === c) ? `His ${id++}` : other(c.t || "5"); else if (x < 0.5) c.t = "";
      else if (x < 0.65) { const [o] = I.splice(r, 1); I.splice(1 + int(I.length), 0, o); }
      else if (x < 0.75) I.splice(r, 0, I[0].map((_, i) => C(i ? pick(FIG) : `Row ${id}`)));
      else if (x < 0.85 && I.length > 3) I.splice(r, 1);
      else if (x < 0.92) { const at = 1 + int(I[0].length); I.forEach((q, i) => q.splice(at, 0, C(i ? pick(FIG) : `Extra ${id}`))); }
      else if (I[0].length > 2) { const at = 1 + int(I[0].length - 1); I.forEach((q) => q.splice(at, 1)); }
    }
    // (a row with no cell of its own left is another row, and moves as one: not made here)
    const list = suggestionsForEdits(md(T), [{ find: md(T).trim(), replace: md(H).trim() }]).sort(() => rnd() - 0.5), blocks = parseDoc(md(I));
    while (list.length) { const s = list.shift(); if (overWords(blocks, s) != null) { waits++; continue; } try { acceptInto(blocks, s, list); taken++; } catch (e) { assert.match(e.message, /no longer there/); waits++; } }
    const now = rowsOf(serializeDoc(blocks)), was = new Map(T.flat().map((c) => [c.id, c.t]));
    const cell = (c, t) => t === c.t || (hers.get(c.id) === t && was.get(c.id) === c.t), left = (r) => { const o = T.find((q) => q[0].id === r[0].id); return r.every((c) => !o.some((q) => q.id === c.id) || was.get(c.id) === c.t); };
    const fits = (i, k) => (i === I.length && k === now.length) || (i < I.length && k < now.length && I[i].every((c, x) => cell(c, now[k][x])) && fits(i + 1, k + 1))
      || (k < now.length && mine.some((r) => r.every((c) => now[k].includes(c.t))) && fits(i, k + 1)) || (i < I.length && out.has(I[i][0].id) && left(I[i]) && fits(i + 1, k));
    assert.ok(fits(0, 0), `case ${n}\nwas\n${md(T)}\nhers\n${md(H)}\nhis\n${md(I)}\nnow\n${serializeDoc(blocks)}`);
  }
  assert.ok(taken > waits, `most go in: ${taken}, ${waits} wait`);
});

// Rows and columns that no name tells apart: rows without one (or two of one name), a table without a header row.
const bare = (rows) => `First words.\n\n${table(rows)}\n{header=off}\n\nLast words.\n`;
const cards = (make, was, hers) => suggestionsForEdits(make(was), [{ find: table(was), replace: table(hers) }]);
const taken = (make, now, list) => { const b = parseDoc(make(now)); for (const s of list) if (placeOf(b, s) && overWords(b, s) == null) acceptInto(b, s, list.filter((o) => o !== s)); return rowsOf(serializeDoc(b)); };

test("a new column's figures stay with their rows: two rows without a name that changed places, and it waits", () => {
  const was = [["Item", "Place", "Jan"], ["Rent", "Leiden", "900"], ["", "Delft", "450"], ["", "Breda", "300"]], hers = was.map((r, i) => [...r, ["Feb", "910", "460", "310"][i]]), list = cards(doc, was, hers);
  assert.equal(list.length, 1);
  assert.deepEqual(taken(doc, was, list), hers);
  assert.deepEqual(taken(doc, [was[0], was[1], was[3], was[2]], list), [was[0], was[1], was[3], was[2]], "460 is Delft's, not Breda's");
  // a named row that moved, or a figure changed in one, is no doubt
  const more = [was[0], ["Rent", "Leiden", "905"], was[2], was[3]];
  assert.deepEqual(taken(doc, more, list), more.map((r, i) => [...r, ["Feb", "910", "460", "310"][i]]));
});

test("a table without a header row: a new row waits once a column was moved, and goes in when only a figure below changed", () => {
  const was = [["Rent", "900", "120"], ["Power", "80", "75"], ["Water", "30", "31"]], hers = [...was, ["Paint", "8001", "8002"]], list = cards(bare, was, hers);
  assert.equal(list.length, 1);
  const moved = was.map(([a, b, c]) => [a, c, b]), figure = [was[0], was[1], ["Water", "30", "35"]];
  assert.deepEqual(taken(bare, moved, list), moved, "8001 would stand in the other column");
  assert.deepEqual(taken(bare, figure, list), [...figure, hers[3]]);
});

test("a table without a header row: a column put in or taken out in the middle is one card, not every figure to the right of it", () => {
  const was = [["Rent", "900", "120"], ["Power", "80", "75"], ["Water", "30", "31"]], put = was.map((r, i) => [r[0], r[1], String(6000 + i), r[2]]), out = was.map((r) => [r[0], r[2]]);
  for (const hers of [put, out]) { const list = cards(bare, was, hers); assert.deepEqual(list.map((s) => s.kind), ["col"]); assert.deepEqual(taken(bare, was, list), hers); }
  // he changed a figure meanwhile: hers go in beside it, his stays, none stands twice
  const his = [["Rent", "905", "120"], was[1], was[2]];
  assert.deepEqual(taken(bare, his, cards(bare, was, put)), his.map((r, i) => [r[0], r[1], String(6000 + i), r[2]]));
});
