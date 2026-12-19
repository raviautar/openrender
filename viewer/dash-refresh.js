// A dashboard that loads its sources again by itself, on the interval the person picked (dash/settings refresh.minutes;
// none: only when it opens, changes or is asked). The page says what is due and what is in the way; here is only when.
// Nothing runs while the page is hidden: one that fell due meanwhile loads as soon as it shows again. While something is
// being edited it waits, and is tried again a few seconds later. No DOM beyond the document's visibility, so Node tests it.

import { own } from "./own.js";

export const MAX_MINUTES = 1440;
export const INTERVALS = [[0, "Only when it opens"], [1, "Every minute"], [5, "Every 5 minutes"], [15, "Every 15 minutes"], [30, "Every 30 minutes"], [60, "Every hour"], [1440, "Every day"]];

// The minutes in a dashboard's settings, 0 for never: an agent may write another number than the menu has.
export function minutesOf(settings) {
  const m = Number(own(own(settings, "refresh"), "minutes"));
  return Number.isFinite(m) && m >= 1 ? Math.min(MAX_MINUTES, Math.round(m)) : 0;
}
export function everyText(minutes) {
  const known = INTERVALS.find(([m]) => m === minutes);
  if (known) return known[1];
  return minutes % 60 ? `Every ${minutes} minutes` : `Every ${minutes / 60} hours`;
}

// every(): the minutes. last(): when the sources were loaded last, in ms. busy(): whether something is being edited (or
// shown in the dashboard's place). go(): loads them, and is done when the answers are in.
export function keepFresh({ every, last, busy, go, doc = document, now = Date.now, step = 5000 }) {
  let going = false;
  const due = () => { const m = every(); return m > 0 && doc.visibilityState !== "hidden" && now() - last() >= m * 60000; };
  async function look() {
    if (going || !due()) return false;
    going = true;
    try {
      if (await busy() || !due()) return false;
      await go();
      return true;
    } catch { return false; } finally { going = false; }
  }
  setInterval(look, step);
  doc.addEventListener("visibilitychange", look);
  return { look };
}
