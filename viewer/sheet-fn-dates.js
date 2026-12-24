// OpenRender sheets: functions for dates. See sheet-values.js for what a function gets.

import { def, E, isErr, scalar, toArr, toNum, toBool, lift, spread, firstErr, day } from "./sheet-values.js";
import { fromSerial, toSerial, loc, MAX_SERIAL } from "./sheet-format.js";

// ---------- dates and times in text

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?";
const DAY_MONTH = new RegExp(`^(\\d{1,2})[-/ ]?${MONTH}(?:[-/, ]+(\\d{4}|\\d{2}))?$`, "i");
const MONTH_DAY = new RegExp(`^${MONTH}[- ]?(\\d{1,2})(?:, ?| )(\\d{4})$|^${MONTH}[- ]?(\\d{1,2})$`, "i");
const MONTH_YEAR = new RegExp(`^${MONTH}[-/, ]+(\\d{4})$`, "i");
const TIME = /(?:^|T| )(?:(\d{1,4}):(\d{1,2})(?::(\d{1,2})(\.\d+)?)?(?: ?([ap])m?)?|(\d{1,2}) ?([ap])m?)$/i;

const serialOf = (y, m, d) => (y >= 1900 && y <= 9999 && m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate() ? toSerial(y, m, d) : null);
const year = (s, X) => (s == null ? fromSerial(X.now()).y : s.length > 2 ? +s : +s + (+s < 50 ? 2000 : 1900));
const monthOf = (s) => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
function dayIn(s, X) {
  let m;
  if ((m = /^(\d{4})([-/.])(\d{1,2})\2(\d{1,2})$/.exec(s))) return serialOf(+m[1], +m[3], +m[4]);
  if ((m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(s))) {
    // as the sheet's language reads it; the other way only when that can't be a day (14-3-2025 in English)
    let [d, mo] = loc(X.locale).dmy ? [+m[1], +m[3]] : [+m[3], +m[1]];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d];
    return serialOf(year(m[4], X), mo, d);
  }
  if ((m = /^(\d{1,2})[-/](\d{4})$/.exec(s))) return serialOf(+m[2], +m[1], 1);
  if ((m = /^(\d{1,2})[-/](\d{1,2})$/.exec(s))) return loc(X.locale).dmy ? serialOf(year(null, X), +m[2], +m[1]) : serialOf(year(null, X), +m[1], +m[2]);
  if ((m = DAY_MONTH.exec(s))) return serialOf(year(m[3], X), monthOf(m[2]), +m[1]);
  if ((m = MONTH_DAY.exec(s))) return m[1] ? serialOf(+m[3], monthOf(m[1]), +m[2]) : serialOf(year(null, X), monthOf(m[4]), +m[5]);
  if ((m = MONTH_YEAR.exec(s))) return serialOf(+m[2], monthOf(m[1]), 1);
  return null;
}
// The day and the time a text holds, {day, time}, null for the one it does not name; or null when it is neither.
function dateText(text, X) {
  if (text.length > 60 || !/\d/.test(text)) return null;
  let s = text.trim().replace(/\s+/g, " "), time = null;
  const m = TIME.exec(s);
  if (m) {
    let H = +(m[1] ?? m[6]);
    const M = +(m[2] || 0), S = +(m[3] || 0) + +(m[4] || 0), half = (m[5] || m[7] || "").toLowerCase();
    if (M > 59 || S >= 60 || (half && (H < 1 || H > 12))) return null;
    if (half) H = (H % 12) + (half === "p" ? 12 : 0);
    time = (H * 3600 + M * 60 + S) / 86400;
    s = s.slice(0, m.index).trim();
    if (!s) return { day: null, time };
  }
  const d = dayIn(s, X);
  return d == null ? null : { day: d, time };
}
// A date given as a number or as text, with its time; #NUM! outside the calendar. strict: TRUE and FALSE are no dates.
function when(v, X, strict = false) {
  if (strict && typeof v === "boolean") return E.VALUE;
  const t = typeof v === "string" ? dateText(v, X) : null, n = t ? (t.day || 0) + (t.time || 0) : toNum(v, X.locale);
  return isErr(n) ? n : day(n);
}
const dayOf = (v, X, strict) => { const n = when(v, X, strict); return isErr(n) ? n : Math.floor(n); };

def("DATEVALUE", "date_text", "The date a text holds.", lift(([v], X) => {
  if (isErr(v)) return v;
  return (typeof v === "string" ? dateText(v, X)?.day : null) ?? E.VALUE;
}), { shows: "date" });
def("TIMEVALUE", "time_text", "The time a text holds.", lift(([v], X) => {
  if (isErr(v)) return v;
  const t = typeof v === "string" ? dateText(v, X) : null;
  return t ? (t.time || 0) % 1 : E.VALUE;
}), { shows: "time" });

// ---------- parts of a time

def("TIME", "hour, minute, second", "A time from its parts.", lift((v, X) => {
  const n = v.map((x) => toNum(x, X.locale)); if (firstErr(...n)) return firstErr(...n);
  const [h, m, s] = n.map(Math.trunc), secs = h * 3600 + m * 60 + s;
  return Math.max(h, m, s) > 32767 || secs < 0 ? E.NUM : (secs % 86400) / 86400;
}, 3), { shows: "time" });
const clock = (part) => lift(([v], X) => { const n = when(v, X); return isErr(n) ? n : part(Math.round((n - Math.floor(n)) * 86400) % 86400); });
def("HOUR", "time", "The hour of a time, 0 to 23.", clock((s) => Math.floor(s / 3600)));
def("MINUTE", "time", "The minute of a time, 0 to 59.", clock((s) => Math.floor(s / 60) % 60));
def("SECOND", "time", "The second of a time, 0 to 59.", clock((s) => s % 60));

// ---------- counting days

def("DAYS", "end_date, start_date", "How many days lie between two dates.", lift(([e, s], X) => { const b = dayOf(e, X), a = dayOf(s, X); return firstErr(b, a) || b - a; }, 2));
def("DAYS360", "start_date, end_date, [method]", "The days between two dates when every month has 30. Method: TRUE counts the European way.", lift(([s, e, how], X) => {
  const a = dayOf(s, X), b = dayOf(e, X), eu = toBool(how); if (firstErr(a, b, eu)) return firstErr(a, b, eu);
  const x = fromSerial(a), y = fromSerial(b);
  let d1 = x.d, d2 = y.d;
  if (eu) { d1 = Math.min(d1, 30); d2 = Math.min(d2, 30); }
  else {
    if (fromSerial(a + 1).d === 1) d1 = 30;
    if (d2 === 31) d2 = d1 >= 30 ? 30 : 31;      // the 31st is then the 1st of the next month
  }
  return (y.y - x.y) * 360 + (y.m - x.m) * 30 + d2 - d1;
}, 3));

// ---------- weeks

// the number of the week with Monday as its first day and the year's first Thursday in week 1
function isoWeek(n) {
  const thursday = n - ((fromSerial(n).wd + 6) % 7) + 3;
  return Math.floor((thursday - toSerial(fromSerial(thursday).y, 1, 1)) / 7) + 1;
}
def("ISOWEEKNUM", "date", "The week of the year as ISO counts them.", lift(([v], X) => { const n = dayOf(v, X); return isErr(n) ? n : isoWeek(n); }));
const WEEK_START = { 1: 0, 2: 1, 11: 1, 12: 2, 13: 3, 14: 4, 15: 5, 16: 6, 17: 0 };
def("WEEKNUM", "date, [type]", "The week of the year. Type: 1 weeks start on Sunday, 2 on Monday, 11 to 17 on Monday to Sunday, 21 as ISO counts them.", (a, X) => lift(([v, ty], X) => {
  const n = dayOf(v, X, true), k = toNum(ty, X.locale); if (firstErr(n, k)) return firstErr(n, k);
  const type = Math.trunc(k), first = WEEK_START[type];
  if (type === 21) return isoWeek(n);
  if (first == null) return E.NUM;
  const jan1 = toSerial(fromSerial(n).y, 1, 1);
  return Math.floor((n - jan1 + (fromSerial(jan1).wd - first + 7) % 7) / 7) + 1;
}, 2)([a[0], a[1] ?? 1], X));

// ---------- working days

// which days are off, from Sunday (0) to Saturday (6): the weekend's number or its seven signs from Monday
function weekend(v, X) {
  const w = v == null ? 1 : scalar(v, X); if (isErr(w)) return w;
  if (typeof w === "string") return /^[01]{7}$/.test(w) ? Array.from({ length: 7 }, (_, d) => w[(d + 6) % 7] === "1") : E.VALUE;
  const n = toNum(w, X.locale); if (isErr(n)) return n;
  const k = Math.trunc(n);
  if (k >= 1 && k <= 7) return Array.from({ length: 7 }, (_, d) => d === (k + 5) % 7 || d === (k + 6) % 7);
  return k >= 11 && k <= 17 ? Array.from({ length: 7 }, (_, d) => d === k - 11) : E.NUM;
}
// The holidays in order, each once. A range of them is read once for a formula that gives many results.
const lists = new WeakMap();
function holidays(v, X) {
  if (v == null) return [];
  const t = toArr(v, X);
  let out = lists.get(t);
  if (out) return out;
  const days = new Set();
  for (const row of t) for (const x of row) if (x != null) { const n = dayOf(x, X, true); if (isErr(n)) return n; days.add(n); }
  lists.set(t, (out = [...days].sort((a, b) => a - b)));
  return out;
}
const dow = (n) => (n + 6) % 7;      // day 0 was a Saturday

// Working days from one date to another, both counted: whole weeks at once, then the days left, then the holidays.
function workdaysBetween(s, e, off, hol, X) {
  const lo = Math.min(s, e), hi = Math.max(s, e), weeks = Math.floor((hi - lo + 1) / 7);
  let n = weeks * off.filter((x) => !x).length;
  for (let d = lo + weeks * 7; d <= hi; d++) if (!off[dow(d)]) n++;
  X.step(hol.length);
  for (const d of hol) if (d >= lo && d <= hi && !off[dow(d)]) n--;
  return s <= e ? n : -n || 0;
}
const netdays = (a, X, wk, hol) => {
  const s = dayOf(scalar(a[0], X), X, true), e = dayOf(scalar(a[1], X), X, true), off = weekend(wk, X); if (firstErr(s, e, off)) return firstErr(s, e, off);
  const h = holidays(hol, X);
  return isErr(h) ? h : workdaysBetween(s, e, off, h, X);
};
def("NETWORKDAYS", "start_date, end_date, [holidays]", "Working days (Monday to Friday) between two dates, both counted.", spread((i) => i < 2, (a, X) => netdays(a, X, null, a[2])));
def("NETWORKDAYS.INTL", "start_date, end_date, [weekend], [holidays]", "Working days between two dates, both counted, with a weekend of your own: 1 to 7, 11 to 17 or \"0000011\" from Monday.", spread((i) => i < 3, (a, X) => netdays(a, X, a[2], a[3])));

// The date so many working days on (or back): whole weeks at once, then a day more for each holiday it passes.
const workday = (a, X, wk, hol) => {
  const s = dayOf(scalar(a[0], X), X, true), v = scalar(a[1], X), k = typeof v === "boolean" ? E.VALUE : toNum(v, X.locale), off = weekend(wk, X);
  if (firstErr(s, k, off)) return firstErr(s, k, off);
  const per = off.filter((x) => !x).length, n = Math.trunc(k), dir = Math.sign(n), h = holidays(hol, X);
  if (!per) return E.VALUE;
  if (isErr(h) || !n) return isErr(h) ? h : s;
  const weeks = Math.floor((Math.abs(n) - 1) / per);
  if (weeks * 7 > MAX_SERIAL) return E.NUM;
  let d = s + dir * 7 * weeks;
  const on = (count) => { while (count) { d += dir; if (!off[((d % 7) + 13) % 7]) count--; } };
  on(Math.abs(n) - weeks * per);
  X.step(h.length);
  for (const x of dir > 0 ? h : [...h].reverse()) if (dir * (x - s) > 0 && dir * (d - x) >= 0 && !off[dow(x)]) on(1);
  return day(d);
};
def("WORKDAY", "start_date, days, [holidays]", "The date so many working days after or before a date.", spread((i) => i < 2, (a, X) => workday(a, X, null, a[2])), { shows: "date" });
def("WORKDAY.INTL", "start_date, days, [weekend], [holidays]", "The date so many working days away, with a weekend of your own: 1 to 7, 11 to 17 or \"0000011\" from Monday.", spread((i) => i < 3, (a, X) => workday(a, X, a[2], a[3])), { shows: "date" });
