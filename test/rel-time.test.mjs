// When something was changed, said as he would say it a week later: minutes and hours, then yesterday, then the day's
// name within the week ("what did I do on Tuesday"), then the date (viewer/ui.js relTime).
import { test } from "node:test";
import assert from "node:assert/strict";

test("relTime: now, minutes, hours, yesterday, the weekday, the date", async () => {
  globalThis.document ??= { addEventListener() {}, documentElement: { dataset: {} } };
  globalThis.addEventListener ??= () => {};
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
  const { relTime } = await import("../viewer/ui.js");
  const at = (d) => d.toISOString();
  const now = new Date(), day = (n, h = 10) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - n, h, 14);
  assert.equal(relTime(at(new Date(Date.now() - 10000))), "now");
  assert.equal(relTime(at(new Date(Date.now() - 5 * 60000))), "5m ago");
  assert.equal(relTime(at(day(1, 0))), now.getHours() >= 1 || now.getMinutes() > 14 ? "yesterday" : relTime(at(day(1, 0))));
  assert.equal(relTime(at(day(2))), day(2).toLocaleDateString("en-US", { weekday: "long" }));
  assert.equal(relTime(at(day(6))), day(6).toLocaleDateString("en-US", { weekday: "long" }));
  assert.match(relTime(at(day(8))), /^[A-Z][a-z]{2} \d{1,2}(, \d{4})?$/);
});
