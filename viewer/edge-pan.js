// A drag held at the edge of a canvas moves the view on, so an artboard, a selection box or a comment goes further than the
// window shows in one drag. Shared by the design's drags (edit.js) and a comment's pin (comments.js).
import { shownRight } from "./ui.js";

// How near the edge counts, how long it is held there first (a drag on its way out of the window moves nothing), and
// the most the view moves in a second, right at the edge or beyond it.
const BAND = 28, WAIT = 300, MOST = 1100;
const push = (v, lo, hi) => (v < lo + BAND ? -Math.min(1, (lo + BAND - v) / BAND) : v > hi - BAND ? Math.min(1, (v - hi + BAND) / BAND) : 0);

let drag = null, raf = 0;
// key: the drag, the same object for all its moves. on(): it still goes on; pan(dx, dy): moves the view by screen px;
// again(): what is dragged goes under the pointer anew.
export function edgePan(e, key, { stage, on, pan, again }) {
  let d = drag;
  if (d?.key !== key) {
    const r = stage.getBoundingClientRect();
    d = drag = { key, l: r.left, t: r.top, r: Math.min(r.right, shownRight()), b: r.bottom, x: 0, y: 0, since: 0, last: 0 };
    // One that starts at an edge moves nothing there until it has been away from it.
    d.fx = Math.sign(push(e.clientX, d.l, d.r)); d.fy = Math.sign(push(e.clientY, d.t, d.b));
  }
  const x = push(e.clientX, d.l, d.r), y = push(e.clientY, d.t, d.b);
  if (Math.sign(x) !== d.fx) d.fx = 0;
  if (Math.sign(y) !== d.fy) d.fy = 0;
  Object.assign(d, { on, pan, again, x: d.fx ? 0 : x, y: d.fy ? 0 : y });
  if (!d.x && !d.y) { cancelAnimationFrame(raf); raf = d.since = 0; } else if (!raf) raf = requestAnimationFrame(step);
}
function step(t) {
  const d = drag;
  raf = 0;
  if (!d?.on()) { drag = null; return; }
  d.since ||= t;
  if (t - d.since > WAIT) {
    const px = MOST * Math.min(50, t - d.last) / 1000;
    d.pan(-d.x * px, -d.y * px);
    d.again();
  }
  d.last = t;
  raf = requestAnimationFrame(step);
}
