// A dashboard on the address of a whole list (Sheet1!A1:C4), as an agent writes it: next month's rows under it count too
// (lib/sheet-place.mjs listAt). One on a part of the list stays as it is, and says how many rows it leaves out.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { useServer, openPage, closePages, until, api } from "./dash-page-dom.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
after(async () => { closePages(); await S.stop(); });
const LIST = [["Order", "Product", "Total"], ["O-1", "Mug", 24], ["O-2", "Vase", 80], ["O-3", "Bowl", 135]], MORE = [["O-4", "Mug", 12], ["O-5", "Jar", 20]];
const sheet = async (...ops) => { const { id } = await api("POST", "/api/artifacts", { type: "sheet", title: "Orders" }); const put = (l) => api("POST", `/api/artifacts/${id}/sheet/ops`, { ops: l }); await put([{ op: "cells.set", at: "A1", values: LIST }, ...ops]); return { id, put }; };
const dash = async (source, more = []) => {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "D" }), at = `/api/artifacts/${a.id}/dash`, write = (w) => api("POST", `${at}/write`, { writes: w, as: "agent", name: "A" });
  await write([{ op: "set", path: "datasets/orders", data: { title: "Orders", source } }, ...more]);
  return { a, b: at, write, source: async () => (await api("GET", at)).datasets.orders.source, read: async () => { const r = await api("POST", `${at}/source/orders`, {}); return { n: r.rows.length, sum: r.rows.reduce((t, x) => t + x.Total, 0), rest: r.place.rest, message: r.message }; } };
};

test("the whole list: next month's rows count, wherever the list is by then; its total under it doesn't", async () => {
  const s = await sheet(), d = await dash({ kind: "sheet", artifact: s.id, sheet: "Sheet1", range: "A1:C4" });
  assert.deepEqual([(await d.source()).columns, (await d.source()).until], [["Order", "Product", "Total"], "list"]);
  await s.put([{ op: "cells.set", at: "A5", values: MORE }]);
  assert.deepEqual(await d.read(), { n: 5, sum: 271, rest: undefined, message: null });
  await s.put([{ op: "rows.insert", at: 1, count: 2 }, { op: "cells.set", at: "A9", values: [["Total", null, "=SUM(C4:C8)"]] }]);
  assert.deepEqual([(await d.read()).n, (await d.read()).sum], [5, 271]);
  // a total there from the start, and rows put in above it
  const t = await sheet({ op: "cells.set", at: "A5", values: [["Total", null, "=SUM(C2:C4)"]] }), e = await dash({ kind: "sheet", artifact: t.id, sheet: "Sheet1", range: "A1:C4" });
  await t.put([{ op: "rows.insert", at: 5, count: 2 }, { op: "cells.set", at: "A5", values: MORE }]);
  assert.deepEqual([(await e.read()).n, (await e.read()).sum], [5, 271]);
});

test("a part of a list, or a block with no names, stays the address it is, and says what is left out", async () => {
  const s = await sheet({ op: "cells.set", at: "A5", values: MORE }), d = await dash({ kind: "sheet", artifact: s.id, sheet: "Sheet1", range: "A1:C4" });
  assert.equal((await d.source()).until, undefined);
  assert.deepEqual(await d.read(), { n: 3, sum: 239, rest: 2, message: "the list goes on under A1:C4: 2 more rows aren't in here" });
  // another range later: looked at again, the names it got left behind
  await d.write([{ op: "update", path: "datasets/orders", data: { source: { range: "A1:C6" } } }]);
  assert.equal((await d.source()).until, "list");
  await d.write([{ op: "update", path: "datasets/orders", data: { source: { range: "B1:C6" } } }]);
  assert.deepEqual([(await d.source()).columns, (await d.read()).n], [["Product", "Total"], 5]);
  await d.write([{ op: "update", path: "datasets/orders", data: { source: { range: "A2:C3" } } }]);
  assert.deepEqual([(await d.source()).columns, (await d.source()).until], [undefined, undefined]);
  // its own words for it stay its own
  await d.write([{ op: "set", path: "datasets/orders", data: { source: { kind: "sheet", artifact: s.id, sheet: "Sheet1", range: "A1:C6", columns: ["Order", "Product", "Total"] } } }]);
  assert.equal((await d.source()).until, undefined);
});

test("on the page: Sources says it, and a press counts them from then on", async () => {
  const s = await sheet({ op: "cells.set", at: "A5", values: MORE });
  const d = await dash({ kind: "sheet", artifact: s.id, sheet: "Sheet1", range: "A1:C4" }, [{ op: "set", path: "files/index.html", data: { text: `<b data-draw="n" id="n"></b><script>dash.draw("n", (el) => { const d = dash.data("orders"); el.textContent = d.status === "ok" ? String(d.data.length) : "-"; });</script>` } }]);
  const p = await openPage(d);
  await until(() => /leaves out 2 rows of its list/.test(p.q("#dx-sources").dataset.tip || p.q("#dx-sources").getAttribute("data-tip")), "the tip");
  p.q("#dx-sources").click(); await until(() => p.q(".dx-src"), "the list"); assert.match(p.q(".dx-src").textContent, /3 rows, 2 left out/);
  p.q(".dx-src").click(); await until(() => p.q("[data-a=rest]"), "the button"); p.q("[data-a=rest]").click();
  await until(async () => (await d.source()).until === "list", "saved");
  await until(() => p.text("#n") === "5", "counted");
});
