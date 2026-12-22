// How smooth moving around a design or a whiteboard is, measured in the page itself. Not loaded by the app: open a
// render and run, from the console,
//   const P = await import("/viewer/canvas-probe.js"); await P.suite()
// It drives the same movements every time (scroll pan, right-drag, Space-drag, pinch, wheel zoom, the zoom buttons
// and zoom to fit), from two places (the whole page in view, and 100%), and says for each: frames, dropped frames,
// the longest frame, the 95th percentile, the share of frames of 17 ms or less, the longest animation frame the
// browser reports with the scripts that ran in it, and how long until the boards are sharp again (designs: no board
// frame loading and the live ones settled).
//
// Events go in once per frame, as a browser lines up continuous input with its frames, and each movement follows the
// same path in time whatever the frame rate, so a slow page gets fewer, larger steps, as with a real hand.

const stage = () => document.querySelector("#stage");
const OR = () => window.openRender;
const raf = () => new Promise((r) => requestAnimationFrame(r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The display's refresh interval, from frames while nothing moves.
export async function refresh() {
  const ts = [];
  for (let i = 0; i < 31; i++) ts.push(await raf());
  const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
  return d[d.length >> 1];
}

function centre() {
  const r = stage().getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, r };
}

// Runs step(t, dt) on every frame for ms milliseconds (t from 0 to 1), recording each frame's time.
async function drive(ms, step) {
  const times = [];
  let t0 = null, last = null;
  for (;;) {
    const now = await raf();
    times.push(now);
    if (t0 == null) { t0 = last = now; step(0, 0); continue; }
    const t = Math.min(1, (now - t0) / ms);
    step(t, now - last);
    last = now;
    if (t >= 1) break;
  }
  // The frames after the last event: what it caused is drawn there.
  for (let i = 0; i < 6; i++) times.push(await raf());
  return times;
}

const wheel = (o) => stage().dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaMode: 0, ...o }));
const ptr = (type, o) => stage().dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, pointerType: "mouse", isPrimary: true, ...o }));
const key = (type, k) => document.body.dispatchEvent(new KeyboardEvent(type, { bubbles: true, cancelable: true, key: k, code: k === " " ? "Space" : k }));

// A loop: out along a circle of radius rad px and back to where it started.
const loop = (t, rad) => ({ x: Math.sin(t * Math.PI * 2) * rad, y: (1 - Math.cos(t * Math.PI * 2)) * rad / 2 });

export const MOVES = {
  // Two-finger scroll on a trackpad (or a mouse wheel): 1500 px/s along a loop.
  async scroll() {
    let prev = loop(0, 700);
    return drive(2000, (t) => {
      const p = loop(t, 700);
      const dx = p.x - prev.x, dy = p.y - prev.y;
      prev = p;
      if (dx || dy) wheel({ deltaX: -dx, deltaY: -dy, clientX: centre().x, clientY: centre().y });
    });
  },
  // Right button held and dragged.
  async rightDrag() {
    const c = centre();
    ptr("pointerdown", { button: 2, buttons: 2, clientX: c.x, clientY: c.y });
    const times = await drive(2000, (t) => { const p = loop(t, 300); ptr("pointermove", { button: -1, buttons: 2, clientX: c.x + p.x, clientY: c.y + p.y }); });
    ptr("pointerup", { button: 2, buttons: 0, clientX: c.x, clientY: c.y });
    return times;
  },
  // Space held, left button dragged.
  async spaceDrag() {
    const c = centre();
    key("keydown", " ");
    ptr("pointerdown", { button: 0, buttons: 1, clientX: c.x, clientY: c.y });
    const times = await drive(2000, (t) => { const p = loop(t, 300); ptr("pointermove", { button: -1, buttons: 1, clientX: c.x + p.x, clientY: c.y + p.y }); });
    ptr("pointerup", { button: 0, buttons: 0, clientX: c.x, clientY: c.y });
    key("keyup", " ");
    return times;
  },
  // A trackpad pinch (the browser sends it as Ctrl+wheel with small steps): in to 4x around the middle, and out.
  async pinch() {
    const c = centre();
    let prev = 0;
    return drive(2000, (t) => {
      const want = Math.log(4) * Math.sin(t * Math.PI);      // ln of the zoom from where it started
      const d = want - prev;
      prev = want;
      if (d) wheel({ ctrlKey: true, deltaY: -d / 0.01, clientX: c.x + 80, clientY: c.y + 40 });
    });
  },
  // A mouse wheel with Ctrl (or Cmd): notches of 100, eight in and eight out, one every 60 ms.
  async wheelZoom() {
    const c = centre();
    let n = 0, at = 0;
    return drive(16 * 60, (t, dt) => {
      at += dt;
      while (at >= 60 && n < 16) { at -= 60; wheel({ ctrlKey: true, deltaY: n < 8 ? -100 : 100, clientX: c.x - 120, clientY: c.y + 60 }); n++; }
    });
  },
  // The zoom menu's Zoom in four times and Zoom out four times, 250 ms apart.
  async buttons() {
    const press = (v) => document.querySelector(`[data-zoom="${v}"]`)?.click();
    let n = 0, at = 0;
    return drive(8 * 250, (t, dt) => {
      at += dt;
      while (at >= 250 && n < 8) { at -= 250; press(n < 4 ? "in" : "out"); n++; }
      if (n === 0 && at === 0) { press("in"); n = 1; }
    });
  },
  // Zoom to fit, from where the view is.
  async fit() {
    let done = false;
    return drive(300, () => { if (!done) { done = true; document.querySelector('[data-zoom="fit"]')?.click(); } });
  },
};

// Designs: sharp again once no board frame is loading, the live ones haven't changed for 400 ms, and the board
// pictures in view are decoded. Whiteboards draw at once: 0.
async function settle(t0, limit = 15000) {
  const st = OR()?.stats;
  if (!st || st().loading == null) return 0;
  let stable = null, sig = "";
  for (;;) {
    await sleep(50);
    const now = performance.now();
    if (now - t0 > limit) return null;
    const s = st();
    const imgs = [...document.querySelectorAll(".board img.thumb:not([hidden])")].filter((i) => !i.complete).length;
    const k = `${s.live}/${s.loading}/${imgs}`;
    if (s.loading || imgs || k !== sig) { sig = k; stable = null; continue; }
    if (stable == null) stable = now;
    if (now - stable >= 400) return Math.round(stable - t0);
  }
}

// One movement: its frames and what the browser said about the long ones.
export async function measure(name, { base } = {}) {
  base ??= await refresh();
  await sleep(300);
  const loaf = [];
  const po = typeof PerformanceObserver !== "undefined" && PerformanceObserver.supportedEntryTypes?.includes("long-animation-frame")
    ? new PerformanceObserver((l) => loaf.push(...l.getEntries())) : null;
  po?.observe({ type: "long-animation-frame", buffered: false });
  // A window hidden or covered on the way stops its frames: such a run says so instead of counting a freeze.
  let hidden = 0;
  const vis = () => { if (document.visibilityState === "hidden") hidden++; };
  document.addEventListener("visibilitychange", vis);
  const times = await MOVES[name]();
  document.removeEventListener("visibilitychange", vis);
  const end = performance.now();
  const sharp = await settle(end);
  po?.disconnect();
  const d = times.slice(1).map((t, i) => t - times[i]);
  const sorted = [...d].sort((a, b) => a - b);
  const dropped = d.reduce((n, x) => n + Math.max(0, Math.round(x / base) - 1), 0);
  const scripts = new Map();
  for (const e of loaf) for (const s of e.scripts || []) {
    const k = `${s.invoker || s.name} ${(s.sourceFunctionName || "")}@${(s.sourceURL || "").split("/").pop()}:${s.sourceCharPosition ?? ""}`;
    scripts.set(k, (scripts.get(k) || 0) + s.duration);
  }
  const loafMax = loaf.reduce((m, e) => Math.max(m, e.duration), 0);
  return {
    move: name, frames: d.length, dropped,
    longest: Math.round(Math.max(...d)), p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] ?? 0),
    under17: Math.round((d.filter((x) => x <= 17).length / d.length) * 100),
    over50: d.filter((x) => x > 50).length,
    loafMax: Math.round(loafMax),
    render: Math.round(loaf.reduce((m, e) => Math.max(m, e.duration - (e.renderStart ? e.renderStart - e.startTime : 0)), 0)),
    top: [...scripts].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${Math.round(v)}ms ${k}`),
    sharp, ...(hidden ? { hidden } : {}),
  };
}

// The two places a run starts from: the whole page in view, and 100% on the board nearest the page's middle.
export async function place(where) {
  const o = OR();
  if (where === "all") o.fit();
  else {
    const b = o.bounds?.();
    const boards = Object.values(o.canvas?.boards || {}).filter((x) => x.page == null || x.page === o.view.page);
    const mid = b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : { x: 0, y: 0 };
    const near = boards.sort((p, q) => Math.hypot(p.x + p.w / 2 - mid.x, p.y + p.h / 2 - mid.y) - Math.hypot(q.x + q.w / 2 - mid.x, q.y + q.h / 2 - mid.y))[0];
    const at = near ? { x: near.x + near.w / 2, y: near.y + Math.min(near.h / 2, 400) } : mid;
    o.centerOn(at.x, at.y, 1);
  }
  await settle(performance.now());
}

// Every movement from both places. -> [{where, move, ...}]
export async function suite({ moves = Object.keys(MOVES), places = ["all", "100"] } = {}) {
  const base = await refresh();
  const out = [];
  for (const where of places) {
    for (const m of moves) {
      globalThis.probeAt = `${where} ${m}`;
      await place(where);
      out.push({ where, base: Math.round(base * 10) / 10, ...(await measure(m, { base })) });
    }
  }
  await place("all");
  return out;
}

// The results as lines for a log.
export const table = (rows) => rows.map((r) => `${r.where.padEnd(4)} ${r.move.padEnd(10)} frames ${String(r.frames).padStart(3)} dropped ${String(r.dropped).padStart(3)} longest ${String(r.longest).padStart(4)} ms p95 ${String(r.p95).padStart(3)} ms <=17ms ${String(r.under17).padStart(3)}% >50ms ${r.over50} LoAF ${r.loafMax} sharp ${r.sharp ?? "-"} ms`).join("\n");
