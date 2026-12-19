// A canvas view's sums: {z, tx, ty}, where screen = world x z + t. No DOM, so Node tests them.

// How much a wheel event zooms with Ctrl or Cmd held: a trackpad's pinch comes as many small steps and zooms as far as
// the fingers go; a mouse wheel's notch comes as one big one (100 or more) and is a quarter more or less, no jump.
// page: the height a step of a whole page stands for.
export function wheelZoom(e, page = 800) {
  const dy = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page : 1);
  return Math.exp(-Math.max(-22, Math.min(22, dy)) * 0.01);
}

// The zoom that shows w x h whole in vw x vh, pad pixels clear all round (less on a small screen), between min
// and max: the place worked out from it is then where the box lands.
export function zoomFor(w, h, vw, vh, pad, max, min = 0) {
  const p = Math.min(pad, vw / 4, vh / 4);
  return Math.max(min, Math.min(max, (vw - 2 * p) / w, (vh - 2 * p) / h));
}

// A view kept with the size {w, h} of the stage it was on, for a stage of another size.
export function recentred(v, { w, h }) {
  if (!(v.w > 0) || v.w === w) return { z: v.z, tx: v.tx, ty: v.ty };
  return { z: v.z, tx: v.tx + (w - v.w) / 2, ty: v.ty + (h - (v.h || h)) / 2 };
}
