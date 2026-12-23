// Dates in a CSV export come back as the same day wherever the file is opened: a day goes as 2026-04-03 (year, month,
// day), which a Dutch Excel, an English Excel and our own import all read the same way; 03-04-2026 is 3 April in one and
// 4 March in the other. Out and back in through a Dutch and an English sheet. Made-up dates.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { parseInput, toSerial } from "../viewer/sheet-format.js";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const api = async (m, p, b) => (await fetch(S.url + p, { method: m, headers: { "content-type": "application/json" }, body: b && JSON.stringify(b) })).json();

const D = (y, m, d) => toSerial(y, m, d);
const DAYS = [
  ["14 March, day first", { v: D(2026, 3, 14), fmt: "dd-mm-yyyy" }],
  ["3 April, day first (reads as 4 March in English)", { v: D(2026, 4, 3), fmt: "dd-mm-yyyy" }],
  ["3 April, month first", { v: D(2026, 4, 3), fmt: "m/d/yyyy" }],
  ["3 April with a time", { v: D(2026, 4, 3) + 9.5 / 24, fmt: "dd-mm-yyyy hh:mm" }],
  ["31 December, written out", { v: D(2026, 12, 31), fmt: "d mmmm yyyy" }],
];

async function sheetWith(locale) {
  const { id } = await api("POST", "/api/artifacts", { type: "sheet", title: `Dates ${locale}` });
  await api("POST", `/api/artifacts/${id}/sheet/ops`, { ops: [
    { op: "book.update", locale },
    { op: "cells.set", at: "A1", values: [["What", "Day"], ...DAYS.map(([w, v]) => [w, v]), ["the day after the first", "=B2+1"]] },
    { op: "cells.format", range: "B7", fmt: "dd-mm-yyyy" },
  ] });
  return id;
}
const want = [...DAYS.map(([, x]) => x.v), D(2026, 3, 15)];

for (const locale of ["nl-NL", "en-US"]) {
  test(`a ${locale} sheet's dates go out year first, and come back the same day in a Dutch and an English sheet`, async () => {
    const id = await sheetWith(locale);
    const csv = await (await fetch(`${S.url}/api/artifacts/${id}/sheet/export?format=csv`)).text();
    const days = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(",").pop().replace(/^"|"$/g, ""));
    assert.deepEqual(days, ["2026-03-14", "2026-04-03", "2026-04-03", "2026-04-03 09:30", "2026-12-31", "2026-03-15"]);
    // what a Dutch and an English spreadsheet make of the text: the same day (our reading of typed text, per locale)
    for (const reader of ["nl-NL", "en-US", "en-GB", "de-DE"]) assert.deepEqual(days.map((t) => parseInput(t, reader).v), want, reader);
    // and our own import, into a Dutch and an English sheet: the same days, no question asked
    for (const into of ["nl-NL", "en-US"]) {
      const { id: back } = await api("POST", "/api/artifacts", { type: "sheet", title: `Back ${into}` });
      await api("POST", `/api/artifacts/${back}/sheet/ops`, { ops: [{ op: "book.update", locale: into }] });
      const res = await fetch(`${S.url}/api/artifacts/${back}/sheet/import?format=csv&name=dates.csv&sheet=s1&ask=1`, { method: "POST", body: csv });
      const got = await res.json();
      assert.equal(got.ask, undefined, "nothing to ask: the year first says it");
      const cells = Object.values((await api("GET", `/api/artifacts/${back}/sheet`)).sheets)[0].cells;
      assert.deepEqual(["B2", "B3", "B4", "B5", "B6", "B7"].map((a) => cells[a].v), want, `into ${into}`);
    }
  });
}

test("the page's own download of what's on screen writes days the same way (viewer/sheet-io.js csvDay)", async () => {
  const { csvDay } = await import("../viewer/sheet-io.js");
  assert.equal(csvDay({ value: D(2026, 4, 3), fmt: "dd-mm-yyyy", text: "03-04-2026" }), "2026-04-03");
  assert.equal(csvDay({ value: D(2026, 4, 3) + 0.5, fmt: "m/d/yyyy h:mm AM/PM", text: "4/3/2026 12:00 PM" }), "2026-04-03 12:00");
  assert.equal(csvDay({ value: 0.5, fmt: "hh:mm", text: "12:00" }), null, "a time alone is no day");
  assert.equal(csvDay({ value: 12.5, fmt: "0.00", text: "12.50" }), null);
});
