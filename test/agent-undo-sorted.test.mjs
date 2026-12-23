// An agent's change to cells, then somebody sorts the rows: the change can still be taken back, where its rows are now,
// and only it. A change the sort can't carry (a formula, rows put in) is still lost, and said.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(async () => { await S?.stop(); });

const column = async (me, id, range) => (await me.call("GET", `${me.at(id)}/sheet/values?range=${range}`)).rows.map((r) => r.join("|"));

test("an agent's cells sorted since by somebody else are still taken back by its undo, in their rows now", async () => {
  const P = people(S), { me } = P, a = P.agent(), id = await me.make("sheet");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Order", "Qty"], ["O-1", 5], ["O-2", 6], ["O-3", 7], ["O-4", 8]] });
  await a.run("get_sheet", { id });
  await a.run("set_cells", { id, range: "B3", values: [[90]] });           // O-2
  await me.sheet(id, { op: "cells.set", at: "B5", values: [[80]] });        // the person's own, O-4
  await me.sheet(id, { op: "sort", range: "A1:B5", header: true, by: [{ col: "B", desc: true }] });
  assert.deepEqual(await column(me, id, "A2:B5"), ["O-2|90", "O-4|80", "O-3|7", "O-1|5"]);
  const list = JSON.parse(await a.run("list_changes", { id }));
  assert.equal(list[0].cannotBeUndone, undefined, JSON.stringify(list[0]));
  await a.run("undo_change", { id });
  // O-2 is 6 again where it stands now; the person's 80 and the order stay
  assert.deepEqual(await column(me, id, "A2:B5"), ["O-2|6", "O-4|80", "O-3|7", "O-1|5"]);
});

test("a formula the agent wrote, sorted since, is not taken back somewhere else: it says so", async () => {
  const P = people(S), { me } = P, a = P.agent(), id = await me.make("sheet");
  await me.sheet(id, { op: "cells.set", at: "A1", values: [["Order", "Qty"], ["O-1", 5], ["O-2", 6], ["O-3", 7]] });
  await a.run("get_sheet", { id });
  await a.run("set_cells", { id, range: "B2", values: [["=B3+B4"]] });
  // B2 reads the rows under it, so a sort by Qty would change it: refused, as the page refuses it
  await assert.rejects(me.sheet(id, { op: "sort", range: "A1:B4", header: true, by: [{ col: "B" }] }), /Not sorted: it would change “O-1” \(B2\) from 13 to 0/);
  // a formula of its own, the same wherever it stands: sorted
  await a.run("set_cells", { id, range: "B2", values: [["=SUM(5,8)"]] });
  await me.sheet(id, { op: "sort", range: "A1:B4", header: true, by: [{ col: "B" }] });
  const list = JSON.parse(await a.run("list_changes", { id }));
  assert.equal(list[0].cannotBeUndone, "cells it changed were sorted since");
});
