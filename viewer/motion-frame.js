// OpenRender motion: inside the sandboxed frame of an animation's page. It draws what the page asks for and says where
// things are; it has no origin, no network and no clock of its own. The page (motion.js) sends the file, its pictures
// and the time. Messages go to the page around it and are taken from there alone.

import { createStage } from "./motion-stage.js";

export function startFrame() {
  const canvas = document.createElement("canvas");
  document.body.append(canvas);
  const say = (m, move = []) => parent.postMessage({ source: "oa-motion-frame", ...m }, "*", move);
  let stage = null, next = null, busy = false, last = null, told = "";
  const boxes = (list) => list.map((b) => ({ id: b.id, place: b.place, parent: b.parent, type: b.type, up: b.up, m: b.m.map((v) => Math.round(v * 1000) / 1000), x: b.x, y: b.y, w: b.w, h: b.h, o: Math.round(b.o * 1000) / 1000, size: b.size, over: b.over }));
  const troubles = () => { const p = stage.problems(), s = JSON.stringify(p); if (s !== told) { told = s; say({ type: "problems", problems: p }); } };

  // Only the newest time asked for is drawn: a slow frame never makes a queue.
  function pump() {
    if (busy || !next || !stage) return;
    busy = true;
    requestAnimationFrame(async () => {
      const n = next;
      next = null;
      try {
        last = n;
        const b = n.playing ? stage.draw(n.t, n) : await stage.exact(n.t, n);
        say({ type: "drawn", n: n.n, t: n.t, boxes: boxes(b) });
        troubles();
      } catch (e) { say({ type: "failed", n: n.n, message: String(e?.message || e).slice(0, 400) }); }
      busy = false;
      pump();
    });
  }
  let again = 0;
  const redraw = () => { clearTimeout(again); again = setTimeout(() => { if (last && !last.playing && !next) { next = last; pump(); } }, 30); };

  addEventListener("message", async (e) => {
    if (e.source !== parent || e.data?.source !== "oa-motion") return;
    const d = e.data;
    if (d.type === "load") {
      if (!stage) stage = createStage({ canvas, data: d, onLoaded: redraw, ask: (src) => say({ type: "need", src }) });
      else stage.set(d);
      if (d.k) stage.size(d.k); else stage.size(canvas.width / d.motion.size[0]);
    }
    if (!stage) return;
    if (d.type === "size") { stage.size(d.k); redraw(); }
    if (d.type === "file") stage.give(d.src, d.file);
    if (d.type === "draw") { next = d; pump(); }
    if (d.type === "picture") {
      try {
        const c = await stage.picture(d.t, d), bmp = await createImageBitmap(c);
        say({ type: "picture", n: d.n, bitmap: bmp }, [bmp]);
      } catch (err) { say({ type: "picture", n: d.n, error: String(err?.message || err).slice(0, 400) }); }
      troubles();
    }
  });
  // The wheel and the fingers are the page's: the frame covers nothing but its own canvas.
  say({ type: "ready", filter: "filter" in CanvasRenderingContext2D.prototype });
}
