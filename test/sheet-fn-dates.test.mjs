// Date functions. "docs": the example and its result are on the function's page at support.microsoft.com.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet, calc, table } from "./sheet-fn.mjs";
import { toSerial, fromSerial } from "../viewer/sheet-format.js";
import "../viewer/sheet-fns.js";

const VALUE = "#VALUE!", NUM = "#NUM!";
const d = toSerial;

table("DATEVALUE and TIMEVALUE", [[11], [3], [2011], [40777]], [
  ["=DATEVALUE(\"8/22/2011\")", 40777], ["=DATEVALUE(\"22-MAY-2011\")", 40685], ["=DATEVALUE(\"2011/02/23\")", 40597], ["=DATEVALUE(A1&\"/\"&A2&\"/\"&A3)", 40850], ["=DATEVALUE(\"1/1/2008\")", 39448], ["=DATEVALUE(\"30-Jan-2008\")", 39477],      // docs
  ["=DATEVALUE(\"5-JUL\")", d(2026, 7, 5)],                                                                // docs, with this year
  ["=DATEVALUE(\"August 22, 2011\")", 40777], ["=DATEVALUE(\"22 Aug 2011 6:35 AM\")", 40777], ["=DATEVALUE(\"Feb 2011\")", d(2011, 2, 1)], ["=DATEVALUE(\"8/22/11\")", 40777],
  ["=DATEVALUE(\"2/30/2011\")", VALUE], ["=DATEVALUE(\"hello\")", VALUE], ["=DATEVALUE(A4)", VALUE], ["=DATEVALUE(\"1/1/1899\")", VALUE],
  ["=TIMEVALUE(\"2:24 AM\")", 0.1], ["=TIMEVALUE(\"22-Aug-2011 6:35 AM\")", 0.274305555555556], ["=TIMEVALUE(\"6:45 PM\")", 0.78125], ["=TIMEVALUE(\"18:45\")", 0.78125],      // docs
  ["=TIMEVALUE(\"12:00 AM\")", 0], ["=TIMEVALUE(\"6 pm\")", 0.75], ["=TIMEVALUE(\"25:00\")", 1 / 24], ["=TIMEVALUE(\"1:75\")", VALUE], ["=TIMEVALUE(\"soon\")", VALUE],
]);
table("dates in text, day first", [], [["=DATEVALUE(\"22/8/2011\")", 40777], ["=DATEVALUE(\"22.8.2011\")", 40777]], { locale: "de-DE" });

table("times", [[12, 0, 0], [16, 48, 10], [0.75], [d(2011, 7, 18, 7, 45)], [d(2012, 4, 21)], ["4:48:18 PM"], ["4:48 PM"], [null]], [
  ["=TIME(A1,B1,C1)", 0.5], ["=TIME(A2,B2,C2)", 0.7001157, 1e-7], ["=TIME(27,0,0)", 0.125], ["=TIME(0,750,0)", 0.520833, 1e-6], ["=TIME(0,0,2000)", 0.023148, 1e-6],      // docs
  ["=HOUR(A3)", 18], ["=HOUR(A4)", 7], ["=HOUR(A5)", 0], ["=HOUR(0.78125)", 18], ["=SECOND(A6)", 18], ["=SECOND(A7)", 0],      // docs
  ["=MINUTE(A4)", 45], ["=MINUTE(\"6:45 PM\")", 45], ["=HOUR(A8)", 0], ["=HOUR(-1)", NUM], ["=HOUR(\"x\")", VALUE], ["=HOUR(A3:A4)", [[18], [7]]],
  ["=TIME(-1,0,0)", NUM], ["=TIME(1,-30,0)", 0.5 / 24], ["=TIME(32768,0,0)", NUM], ["=TIME(1.9,0,0)", 1 / 24], ["=MINUTE(0.5-1/864000)", 0], ["=HOUR(0.5-1/864000)", 12],
]);

table("days between", [["31-DEC-2021"], ["1-JAN-2021"], [d(2011, 1, 1)], [d(2011, 1, 30)], [d(2011, 2, 1)], [d(2011, 12, 31)]], [
  ["=DAYS(\"15-MAR-2021\",\"1-FEB-2021\")", 42], ["=DAYS(A1,A2)", 364],                                          // docs
  ["=DAYS(A3,A5)", -31], ["=DAYS(\"x\",A2)", VALUE], ["=DAYS(-1,A2)", NUM], ["=DAYS(A5+0.9,A3)", 31],
  ["=DAYS360(A4,A5)", 1], ["=DAYS360(A3,A6)", 360], ["=DAYS360(A3,A5)", 30],                                     // docs
  ["=DAYS360(A3,A6,TRUE)", 359], ["=DAYS360(A5,A3)", -30], ["=DAYS360(DATE(2011,2,28),DATE(2011,3,31))", 30], ["=DAYS360(DATE(2011,1,31),DATE(2011,3,31))", 60],      // worked out by hand from the rules
]);

table("weeks", [[d(2012, 3, 9)]], [
  ["=ISOWEEKNUM(A1)", 10], ["=WEEKNUM(A1)", 10], ["=WEEKNUM(A1,2)", 11],                                          // docs
  // ISO 8601: the 4th of January is always in week 1
  ["=ISOWEEKNUM(DATE(2021,1,3))", 53], ["=ISOWEEKNUM(DATE(2021,1,4))", 1], ["=ISOWEEKNUM(DATE(2024,12,30))", 1], ["=WEEKNUM(DATE(2021,1,3),21)", 53],
  // 1 January 2021 was a Friday
  ["=WEEKNUM(DATE(2021,1,1),15)", 1], ["=WEEKNUM(DATE(2021,1,7),15)", 1], ["=WEEKNUM(DATE(2021,1,8),15)", 2], ["=WEEKNUM(DATE(2021,1,2),16)", 2], ["=WEEKNUM(DATE(2021,1,3),17)", 2], ["=WEEKNUM(DATE(2021,1,3),11)", 1], ["=WEEKNUM(DATE(2021,1,4),11)", 2], ["=WEEKNUM(DATE(2021,1,5),12)", 2], ["=WEEKNUM(DATE(2021,1,6),13)", 2], ["=WEEKNUM(DATE(2021,1,7),14)", 2],
  ["=WEEKNUM(A1,3)", NUM], ["=WEEKNUM(-1)", NUM], ["=WEEKNUM(\"x\")", VALUE], ["=ISOWEEKNUM(\"3/9/2012\")", 10],
]);

table("working days", [[d(2012, 10, 1), d(2008, 10, 1)], [d(2013, 3, 1), 151], [d(2012, 11, 22), d(2008, 11, 26)], [d(2012, 12, 4), d(2008, 12, 4)], [d(2013, 1, 21), d(2009, 1, 21)], [null]], [
  // docs, all of these
  ["=NETWORKDAYS(A1,A2)", 110], ["=NETWORKDAYS(A1,A2,A3)", 109], ["=NETWORKDAYS(A1,A2,A3:A5)", 107],
  ["=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,1,31))", 22], ["=NETWORKDAYS.INTL(DATE(2006,2,28),DATE(2006,1,31))", -21], ["=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,2,1),7,{\"2006/1/2\",\"2006/1/16\"})", 22], ["=NETWORKDAYS.INTL(DATE(2006,1,1),DATE(2006,2,1),\"0010001\",{\"2006/1/2\",\"2006/1/16\"})", 20],
  ["=WORKDAY(B1,B2)", d(2009, 4, 30)], ["=WORKDAY(B1,B2,B3:B5)", d(2009, 5, 5)],
  ["=WORKDAY.INTL(DATE(2012,1,1),30,0)", NUM], ["=WORKDAY.INTL(DATE(2012,1,1),90,11)", 41013], ["=TEXT(WORKDAY.INTL(DATE(2012,1,1),30,17),\"m/dd/yyyy\")", "2/05/2012"],
  // a calendar: 10 December 2026 is a Thursday
  ["=WORKDAY(DATE(2026,12,10),1)", d(2026, 12, 11)], ["=WORKDAY(DATE(2026,12,10),2)", d(2026, 12, 14)], ["=WORKDAY(DATE(2026,12,14),-1)", d(2026, 12, 11)], ["=WORKDAY(DATE(2026,12,12),0)", d(2026, 12, 12)], ["=WORKDAY(DATE(2026,12,12),-1)", d(2026, 12, 11)],
  ["=WORKDAY(DATE(2026,12,10),1.9,DATE(2026,12,11))", d(2026, 12, 14)], ["=WORKDAY(DATE(2026,12,10),{1,2})", [[d(2026, 12, 11), d(2026, 12, 14)]]], ["=WORKDAY(DATE(2026,12,10),1,A6)", d(2026, 12, 11)],
  ["=WORKDAY(10,-100)", NUM], ["=WORKDAY(10,1E+300)", NUM], ["=WORKDAY(\"x\",1)", VALUE], ["=WORKDAY(TRUE,1)", VALUE], ["=WORKDAY.INTL(A1,1,\"1111111\")", VALUE], ["=WORKDAY.INTL(A1,1,\"00011\")", VALUE],
  ["=NETWORKDAYS.INTL(A1,A2,\"1111111\")", 0], ["=NETWORKDAYS.INTL(A1,A2,\"000001x\")", VALUE], ["=NETWORKDAYS.INTL(A1,A2,10)", NUM],
]);

// Against a walk over every day, for every weekend and for holidays in and out of it.
test("whole weeks count as their days do", () => {
  const e = sheet([["1/20/2026", "1/25/2026", "2/16/2026", "2/16/2026", "3/3/2026"].map((s) => { const [m, x, y] = s.split("/"); return d(+y, +m, +x); })]);
  const hol = new Set([d(2026, 1, 20), d(2026, 1, 25), d(2026, 2, 16), d(2026, 3, 3)]), bad = [];
  for (const w of ["0000011", "1000001", "0000001", "0100100", "1011111", "0000000"]) {
    const open = (n) => w[(fromSerial(n).wd + 6) % 7] === "0" && !hol.has(n), s = d(2026, 1, 15);
    for (let k = 0; k < 60; k++) {
      let n = 0; for (let x = s; x <= s + k; x++) if (open(x)) n++;
      if (calc(e, `=NETWORKDAYS.INTL(${s},${s + k},"${w}",A1:E1)`) !== n || calc(e, `=NETWORKDAYS.INTL(${s + k},${s},"${w}",A1:E1)`) !== (k && n ? -n : n)) bad.push(`${w} ${k} days`);
      for (const dir of [1, -1]) {
        const from = dir > 0 ? s : d(2026, 3, 8);
        let x = from; for (let left = k; left;) { x += dir; if (open(x)) left--; }
        if (calc(e, `=WORKDAY.INTL(${from},${dir * k},"${w}",A1:E1)`) !== x) bad.push(`${w} ${dir * k} on`);
      }
    }
  }
  assert.deepEqual(bad, []);
  const start = Date.now();
  for (let i = 0; i < 2000; i++) calc(e, `=NETWORKDAYS.INTL(${i + 1},2958000)+WORKDAY(${i + 1},2000000)`);
  assert.ok(Date.now() - start < 1500, `${Date.now() - start} ms`);
});
