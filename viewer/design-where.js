// Where he is on a design (POST /viewing, lib/http.mjs): the page and the boards he has in view, the one in the middle
// first, so an agent asked "this one", "here" or "the one with the map" while he looks at it knows which board he means.
// Said once the view rests and it changed, when the page comes to the front again, and once a minute while it is there.
// A deck says its slide the same way (slides.js).
//
//   boardsInView(boards: [{file, x, y, w, h}], view: {z, tx, ty, w, h}) -> {boards: files, middle first; shown: how many}
//   tellWhere({id, readOnly, now: () => {page, boards, shown} | null, send?, doc?, win?, hold?, every?}) -> {say, stop}

import { said as told } from "./said.js";

export function boardsInView(boards, { z, tx, ty, w, h }) {
  if (!(z > 0) || !(w > 0) || !(h > 0)) return { boards: [], shown: 0 };
  const x0 = -tx / z, y0 = -ty / z, x1 = x0 + w / z, y1 = y0 + h / z, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const seen = [];
  for (const b of boards) {
    if (!b || !(b.w > 0) || !(b.h > 0) || b.x >= x1 || b.x + b.w <= x0 || b.y >= y1 || b.y + b.h <= y0) continue;
    const part = ((Math.min(b.x + b.w, x1) - Math.max(b.x, x0)) * (Math.min(b.y + b.h, y1) - Math.max(b.y, y0))) / (b.w * b.h);
    const under = cx >= b.x && cx <= b.x + b.w && cy >= b.y && cy <= b.y + b.h;
    // a sliver at the edge of the window isn't one he has in view; the one under the middle always is
    if (part < 0.4 && !under) continue;
    seen.push({ file: b.file, d: under ? -1 : Math.hypot(b.x + b.w / 2 - cx, b.y + b.h / 2 - cy) });
  }
  seen.sort((a, b) => a.d - b.d);
  return { boards: seen.slice(0, 6).map((s) => s.file), shown: seen.length };
}

export function tellWhere({ id, readOnly, now, send = null, doc = globalThis.document, win = globalThis, hold = 700, every = 60000 } = {}) {
  if (readOnly) return { say() {}, stop() {} };
  const put = send || ((body) => fetch(`/api/artifacts/${encodeURIComponent(id)}/viewing`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => {}));
  let said = "", at = 0, timer = null;
  const go = (keep = false) => {
    if (doc?.hidden) return;
    let v = null;
    try { v = now(); } catch {}
    if (!v?.page) return;
    const is = JSON.stringify([v.page, v.boards]);
    at = Date.now();
    told.viewing = { page: v.page, boards: v.boards || [], shown: v.shown || 0, at, moved: is === said && told.viewing?.moved || at };
    said = is;
    put({ page: v.page, boards: v.boards || [], shown: v.shown || 0, ...(keep ? { keep: true } : {}) });
  };
  const iv = setInterval(() => { if (Date.now() - at > every - 5000) go(true); }, every);
  iv?.unref?.();
  const again = () => { if (!doc?.hidden) go(); };
  doc?.addEventListener?.("visibilitychange", again);
  win?.addEventListener?.("focus", again);
  return {
    // the view rested or the page changed: said when it is not what was said last
    say() {
      let v = null;
      try { v = now(); } catch {}
      if (!v?.page || JSON.stringify([v.page, v.boards]) === said) return;
      clearTimeout(timer);
      timer = setTimeout(() => go(), hold);
    },
    stop() { clearInterval(iv); clearTimeout(timer); },
  };
}
