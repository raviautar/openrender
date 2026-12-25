// A day typed without its year and a month with one, as Excel and Google Sheets take them; and a file brought in by hand
// has columns as wide as its words, as an agent's has.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { typedDay, formatValue, fromSerial, todayIn } from "../viewer/sheet-format.js";
import { startServer } from "./helpers.mjs";

let srv, app;
before(async () => { srv = await startServer({ watch: false }); app = srv.app; });
after(async () => { await srv?.stop(); });

test("3 Mar, March 3 and Jan 2026 are days; words, codes and a day that isn't one stay", () => {
  const y = fromSerial(todayIn()).y;
  for (const [t, locale, m, d, shows] of [["3 mar", "en-US", 3, 3, "3 Mar"], ["March 3", "en-US", 3, 3, "Mar 3"], ["5 mei", "nl-NL", 5, 5, "5 mei"], ["5. Mai", "de-DE", 5, 5, "5 Mai"], ["31 dec", "en-US", 12, 31, "31 Dec"]]) {
    const x = typedDay(t, locale), at = fromSerial(x.v);
    assert.deepEqual([at.y, at.m, at.d, formatValue(x.v, x.fmt, locale).text], [y, m, d, shows], t);
  }
  const jan = typedDay("Jan 2026"); assert.deepEqual([fromSerial(jan.v).y, fromSerial(jan.v).m, fromSerial(jan.v).d, formatValue(jan.v, jan.fmt).text], [2026, 1, 1, "Jan 2026"]);
  for (const t of ["MARCH1", "Item 3", "Room 2026", "32 Mar", "3/2026", "1-2", "Mar", "3", "", "30 feb"]) assert.equal(typedDay(t), null, t);
});

test("a CSV brought in by hand: its columns are as wide as what is in them, the last one too", () => {
  const id = app.store.create({ type: "sheet", title: "x" }).id;
  app.sheets.importFile(id, Buffer.from("No,Customer,Phone\n1,Coffee house The Long Name,+31 6 12345678 or 87654321\n2,Bo,-\n"), { format: "csv", name: "x.csv" });
  const S = app.sheets.live(id).model.sheets.s1;
  assert.ok(S.cols.B.w > 150 && S.cols.B.fit, JSON.stringify(S.cols)); assert.ok(S.cols.C.w > 150, JSON.stringify(S.cols)); assert.equal(S.cols.A, undefined);
});
