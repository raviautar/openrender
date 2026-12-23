// Where a selected element's tool bar goes (inspect.js): never over words. Over the element where the line above
// leaves room, else under it, else the other places the page offers (a slide: above it and under it). Comment pins
// count four times as much as words, so a pin never sits on the bar while a place without one is there. Where every
// place covers some, the one covering least; where none fits in the page's height, over the element.
//
// r: the element's box, x and w: the bar's left and width, h: its height, near: boxes of words and pins ({x, y, w, h,
// pin?}), more: other tops, H: the page's height. All in the page's pixels.
export function barTop({ r, x, w, h, near = [], more = [], H }) {
  const covered = (y) => near.reduce((a, q) => a + Math.max(0, Math.min(x + w, q.x + q.w) - Math.max(x, q.x)) * Math.max(0, Math.min(y + h, q.y + q.h) - Math.max(y, q.y)) * (q.pin ? 4 : 1), 0);
  const spots = [r.y - h - 10, r.y + r.h + 10, ...more].filter((y) => y >= 8 && y + h <= H - 8);
  if (!spots.length) return Math.max(8, r.y - h - 10);
  const clear = spots.find((y) => !covered(y));
  return clear != null ? clear : spots.reduce((a, y) => (covered(y) < covered(a) ? y : a), spots[0]);
}
