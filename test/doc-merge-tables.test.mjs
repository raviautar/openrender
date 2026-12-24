// A person and an agent in one table at once, in every order of their two writes (not by chance): the person puts in,
// moves or takes out a row or a column, or writes in a cell (also in a column just put in), and may Undo it; the agent does any of these too, or writes a row's figures over, writing
// fresh or the whole tab from what it read before the person's change. The page merges as it does (merge3 when the
// server's text comes in, revert for Undo). Whatever the order: no word the agent wrote is lost, a word nobody took out
// stays, and no word is there more often than both sides together put it. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { merge3, revert } from "../viewer/doc-merge.js";

const md0 = "Intro.\n\n| Fruit | Qty | Note |\n| --- | --- | --- |\n| Apple | 1 | hulp |\n| Pear | 2 | gorm |\n| Plum | 3 | tisk |\n\nEnd.\n";
const T = (bs) => bs.findIndex((b) => b.type === "table");
const plain = (c) => (c || []).map((x) => x.text || "").join("");
const cell = (t) => (t ? [{ text: t }] : []);
const onTable = (bs, f) => { const i = T(bs); const rows = bs[i].rows.map((r) => r.map((c) => c.map((x) => ({ ...x })))); f(rows); return bs.map((b, k) => (k === i ? { ...b, rows, raw: null } : b)); };
const OPS = {
  delCol: (k) => (bs) => onTable(bs, (rows) => { if (rows[0].length > 1 && k < rows[0].length) rows.forEach((r) => r.splice(k, 1)); }),
  addCol: (k, w) => (bs) => onTable(bs, (rows) => rows.forEach((r, i) => r.splice(Math.min(k, r.length), 0, cell(i ? `${w}${i}` : w)))),
  delRow: (k) => (bs) => onTable(bs, (rows) => { if (k < rows.length && rows.length > 2) rows.splice(k, 1); }),
  addRow: (k, w) => (bs) => onTable(bs, (rows) => rows.splice(Math.min(k, rows.length), 0, rows[0].map((_, c) => cell(c ? `${w}${c}` : w)))),
  moveRow: (k, d) => (bs) => onTable(bs, (rows) => { if (k + d >= 1 && k + d < rows.length && k < rows.length) { const [r] = rows.splice(k, 1); rows.splice(k + d, 0, r); } }),
  edit: (r, c, w) => (bs) => onTable(bs, (rows) => { if (rows[r]?.[c]) rows[r][c] = cell(`${plain(rows[r][c])} ${w}`.trim()); }),
  // Add column at the end, named, and a word typed in one row of it (the rest empty)
  addColIn: (r, name, w) => (bs) => onTable(bs, (rows) => rows.forEach((row, i) => row.push(cell(i === 0 ? name : i === r ? w : "")))),
  // a row's figures written over, its first cell kept (| Plum | 3 | tisk | to | Plum | 12 | sold out |)
  rewrite: (r, ws) => (bs) => onTable(bs, (rows) => { if (rows[r]) ws.forEach((w, k) => { if (rows[r][k + 1]) rows[r][k + 1] = cell(w); }); }),
};
const PERSON = [
  ["deletes column 1", OPS.delCol(1)], ["deletes column 2", OPS.delCol(2)], ["puts in a column", OPS.addCol(2, "pcol")],
  ["deletes row 1", OPS.delRow(1)], ["deletes row 2", OPS.delRow(2)], ["puts in a row", OPS.addRow(2, "prow")],
  ["moves row 1 down", OPS.moveRow(1, 1)], ["moves row 3 up", OPS.moveRow(3, -1)], ["writes in a cell", OPS.edit(2, 2, "pword")],
  ["puts in a column at the end and writes in row 3", OPS.addColIn(3, "pname", "pword")], ["puts in a column at the end and writes in row 1", OPS.addColIn(1, "pname", "pword")],
];
const AGENT = [
  ...[1, 2, 3].flatMap((r) => [0, 1, 2].map((c) => [`writes in cell ${r},${c}`, OPS.edit(r, c, "aword")])),
  ["deletes column 2", OPS.delCol(2)], ["deletes column 0", OPS.delCol(0)], ["puts in a column", OPS.addCol(1, "acol")],
  ["deletes row 2", OPS.delRow(2)], ["deletes row 3", OPS.delRow(3)], ["puts in a row", OPS.addRow(1, "arow")], ["moves row 2 up", OPS.moveRow(2, -1)],
  ["rewrites row 3", OPS.rewrite(3, ["12", "sold out"])], ["rewrites row 1", OPS.rewrite(1, ["40", "ripe soon"])],
];

// The page (E, and S what it last had from the server) and the server (V); the agent reads when told and writes fresh
// (on the server's text then) or stale (on what it read).
function run(p, a, events) {
  let n = 0;
  const base = parseDoc(md0).map((b) => ({ ...b, id: `b${++n}` }));
  let E = base, S = base, V = base, step = null, read = base, before = null, after = null, did = null;
  const receive = () => { if (V === S) return; if (E === S) { E = S = V; return; } E = S = V = merge3(S, E, V).blocks; };
  const save = () => { if (E === S) return; if (V !== S) receive(); V = S = E; };
  for (const ev of events) {
    if (ev === "read") read = V;
    else if (ev === "P") { const b = E; E = p(E); step = did = { before: b, after: E }; }
    else if (ev === "U") { if (step) E = revert(step.before, step.after, E).blocks; step = null; }
    else if (ev === "save") save();
    else if (ev === "recv") receive();
    else if (ev === "A" || ev === "As") { before = ev === "As" ? read : V; after = a(before); V = after; }
  }
  save(); receive();
  return { E, base, agentBefore: before, agentAfter: after, personBefore: did.before, personAfter: did.after };
}
const words = (bs) => { const m = new Map(); for (const w of serializeDoc(bs).match(/[\p{L}\p{N}]+/gu) || []) m.set(w, (m.get(w) || 0) + 1); return m; };
const diff = (x, y) => { const out = new Map(); for (const [w, k] of y) if (k > (x.get(w) || 0)) out.set(w, k - (x.get(w) || 0)); return out; };

// Every order: the agent's write before, during and after the person's change and its Undo, the page hearing of it at
// once or at its next save, fresh or from a read before.
function orders(undo) {
  const person = undo ? ["P", "save", "U", "save"] : ["P", "save"];
  const out = [];
  for (let i = 0; i <= person.length; i++) for (const kind of ["A", "As"]) for (const late of [false, true]) {
    const ev = [...person];
    ev.splice(i, 0, ...(late ? [kind] : [kind, "recv"]));
    out.push(["read", ...ev]);
  }
  return out;
}

for (const undo of [false, true]) {
  test(`a person's change in a table ${undo ? "then Undo " : ""}and an agent's, in every order: no word lost or doubled`, () => {
    const bad = [];
    let runs = 0;
    for (const [pn, p] of PERSON) for (const [an, a] of AGENT) for (const ev of orders(undo)) {
      runs++;
      const r = run(p, a, ev), base = words(r.base), fin = words(r.E);
      // (what each did to the text it had: a person who saw the agent's words and took them out took them out)
      const personPut = diff(words(r.personBefore), words(r.personAfter));
      const agentPut = diff(words(r.agentBefore), words(r.agentAfter));
      const agentTook = diff(words(r.agentAfter), words(r.agentBefore)), personTook = undo ? new Map() : diff(words(r.personAfter), words(r.personBefore));
      // A row or a column someone took out takes its words with it, those hidden by the other's change too (a row the
      // agent deleted while the person's column was out stays out when the column comes back).
      const lines = (bs) => { const t = bs[T(bs)]; return { rows: new Set(t.rows.map((r) => plain(r[0]))), cols: new Set(t.rows[0].map(plain)) }; };
      const went = (x, y, into) => {
        const a = lines(x), b = lines(y), t0 = r.base[T(r.base)];
        for (const row of t0.rows) if (a.rows.has(plain(row[0])) && !b.rows.has(plain(row[0]))) for (const c of row) for (const w of plain(c).match(/[\p{L}\p{N}]+/gu) || []) into.set(w, 1);
        t0.rows[0].forEach((h, k) => { if (a.cols.has(plain(h)) && !b.cols.has(plain(h))) for (const row of t0.rows) for (const w of plain(row[k]).match(/[\p{L}\p{N}]+/gu) || []) into.set(w, 1); });
      };
      went(r.agentBefore, r.agentAfter, agentTook);
      if (!undo) went(r.personBefore, r.personAfter, personTook);
      // An agent that writes the whole tab without saying what it read, from a read before the person's change saved,
      // writes over it (the version history has it): only its own words and nothing twice are asked then.
      const over = ev.includes("As") && ev.indexOf("As") > ev.indexOf("save");
      const say = (what) => bad.push(`person ${pn}${undo ? " + Undo" : ""}, agent ${an}, ${ev.join(" ")}: ${what}\n    ${JSON.stringify(r.E[T(r.E)]?.rows.map((row) => row.map(plain)))}`);
      for (const [w, k] of agentPut) if (!personTook.has(w) && (fin.get(w) || 0) < Math.min(k, 1)) say(`the agent's "${w}" is lost`);
      if (!over) for (const [w, k] of base) if (!agentTook.has(w) && !personTook.has(w) && (fin.get(w) || 0) < k) say(`"${w}" is lost`);
      // (A row the person took out and put back with Undo while the agent wrote it over from a read before: the two are
      // new rows with one first cell, one from each, and stay two rows, so no cell holds both writers' words. Its
      // label is there twice, nothing else.)
      const twoRows = undo && pn === "deletes row 1" && an === "rewrites row 1" ? new Set(r.base[T(r.base)].rows.map((row) => plain(row[0]))) : new Set();
      for (const [w, k] of fin) if (k > (base.get(w) || 0) + (personPut.get(w) || 0) + (agentPut.get(w) || 0) + (twoRows.has(w) ? 1 : 0)) say(`"${w}" is there ${k} times`);
      if (!undo && !over) for (const [w] of personPut) if (!agentTook.has(w) && !fin.has(w)) say(`the person's "${w}" is lost`);
    }
    assert.ok(runs > 500);
    assert.equal(bad.length, 0, `${bad.length} of ${runs} runs:\n${bad.slice(0, process.env.ALL ? 1e5 : 12).join("\n")}`);
  });
}

test("in a table whose first cells repeat (months over regions), a row the person puts in and one the agent puts in with the same first cell are two rows, neither run into the other", () => {
  const t = (rows) => `Intro.\n\n| Month | Region | Sold |\n| --- | --- | --- |\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n\nEnd.\n`;
  const had = [["Jan", "North", "10"], ["Jan", "South", "20"], ["Feb", "North", "30"]];
  const out = merge3(parseDoc(t(had)), parseDoc(t([...had, ["Mar", "North", "5"]])), parseDoc(t([...had, ["Mar", "South", "7"]])));
  const rows = (out.blocks || out).find((b) => b.type === "table").rows.map((r) => r.map(plain).join(" | "));
  assert.ok(rows.includes("Mar | North | 5") && rows.includes("Mar | South | 7"), JSON.stringify(rows));
  assert.equal(rows.length, 6);
});

test("in a table whose first cells name one row each, a row the person puts in and one the agent puts in with the same first cell are two rows, no cell holding both writers' words", () => {
  const t = (rows) => `Intro.\n\n| Fruit | Crates |\n| --- | --- |\n${rows.map((r) => `| ${r.join(" | ")} |`).join("\n")}\n\nEnd.\n`;
  const had = [["Plum", "3"], ["Pear", "8"]];
  const out = merge3(parseDoc(t(had)), parseDoc(t([...had, ["Fig", "5"]])), parseDoc(t([...had, ["Fig", "7"]])));
  const rows = (out.blocks || out).find((b) => b.type === "table").rows.map((r) => r.map(plain).join(" | "));
  assert.ok(rows.includes("Fig | 5") && rows.includes("Fig | 7"), JSON.stringify(rows));
  assert.equal(rows.length, 5);
  // The same row put in by both, word for word, or with a cell only one of them filled: one row.
  const one = merge3(parseDoc(t(had)), parseDoc(t([...had, ["Fig", "5"]])), parseDoc(t([...had, ["Fig", ""]])));
  assert.deepEqual((one.blocks || one).find((b) => b.type === "table").rows.map((r) => r.map(plain).join(" | ")).slice(3), ["Fig | 5"]);
});
