// OpenRender motion: one frame on a 2D canvas, from the file, a time and what it loads. The page, a still, a video and the
// file that plays by itself all draw with this, so they are the same picture. Runs in browsers; Node tests give it a
// canvas that writes down what it is told.
//
//   drawFrame(ctx, m, t, {k, ky?, res, skip?, captions?}) -> [{id, place, type, m: [a, b, c, d, e, f], x, y, w, h, o}]
//     k: canvas pixels to one frame pixel; ky: the same down, where a size in whole pixels is a hair off. skip: an element that isn't drawn (its words are being typed over).
//     What comes back is where each thing is, in frame pixels: x, y, w, h its box before the matrix m.
//   res: {colour(c), font(name), image(el) -> {img, w, h} | null, video(el, seconds) -> the same, code(el, state, lt, p, w, h) -> a
//        canvas or null, layer() -> an empty ctx as big as the canvas, free(ctx)}

import { layoutOf, momentAt, stateOf, spanOf, pieceOf, cameraAt, captionsAt, rgba, turnOf, anchorOf, shownText, wordsOf, lettersOf, wayOf, DEFAULT_SIZE } from "./motion-time.js";
import { outline, cut } from "./motion-path.js";

const mul = (p, q) => [p[0] * q[0] + p[2] * q[1], p[1] * q[0] + p[3] * q[1], p[0] * q[2] + p[2] * q[3], p[1] * q[2] + p[3] * q[3], p[0] * q[4] + p[2] * q[5] + p[4], p[1] * q[4] + p[3] * q[5] + p[5]];
const move = (x, y) => [1, 0, 0, 1, x, y];
const size = (x, y = x) => [x, 0, 0, y, 0, 0];
const turn = (deg) => { const a = (deg * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a); return [c, s, -s, c, 0, 0]; };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const BLEND = { normal: "source-over" };

// ---------- text

const FINE = ["letter", "word", "line"];
export function unitOf(el) {
  const by = [el.in, el.out].map((f) => f && (f.type === "type" ? "letter" : f.by || (f.type === "reveal" ? "line" : null))).filter(Boolean);
  return FINE.find((x) => by.includes(x)) || null;
}

// The words as lines of runs, each with its place. width(text, weight, size) measures.
export function layoutText(el, s, width) {
  const text = shownText(el, s.value), base = el.weight ?? 600, even = el.text.includes("{value}");
  const style = new Array(text.length).fill(null);
  for (const mk of el.marks || []) for (let i = text.indexOf(mk.text); mk.text && i >= 0; i = text.indexOf(mk.text, i + mk.text.length)) for (let j = i; j < i + mk.text.length; j++) style[j] = mk;
  const attempt = (px) => {
    const gap = (s.tracking ?? el.tracking ?? 0) * px, digit = even ? Math.max(..."0123456789".split("").map((d) => width(d, base, px))) : 0;
    const wide = (t, w) => (even ? lettersOf(t).reduce((n, ch) => n + (/\d/.test(ch) ? digit : width(ch, w, px)), 0) : width(t, w, px)) + lettersOf(t).length * gap;
    const lines = [], W = s.w ?? el.w;
    let at = 0, words = 0, letters = 0, widest = 0;
    for (const para of text.split("\n")) {
      let line = { runs: [], w: 0 };
      const parts = wordsOf(para), tail = /\S(\s*)$/.exec(para)?.[1].length ?? para.length, way = wayOf(para) || 1;
      for (const { t: p, gap: before } of parts) {
        const space = before ? wide(before, base) : 0, runs = [];
        at += before.length;
        for (let i = 0; i < p.length;) { const st = style[at + i]; let j = i + 1; while (j < p.length && style[at + j] === st) j++; const t = p.slice(i, j); runs.push({ text: t, w: wide(t, st?.weight ?? base), mark: st, word: words, letter: letters, space: runs.length ? 0 : space }); letters += lettersOf(t).length; i = j; }
        const w = runs.reduce((n, r) => n + r.w, 0) - gap;
        widest = Math.max(widest, w);
        if (W && line.runs.length && line.w + space + w > W + 0.5) { lines.push(line); line = { runs: [], w: 0 }; }
        let x = line.runs.length ? line.w + space : 0;
        for (const r of runs) { r.x = x; x += r.w; line.runs.push(r); }
        line.w = x - gap;
        at += p.length; words++;
      }
      lines.push(line);
      at += tail + 1;
      for (const l of lines) if (!l.way) { l.way = way; order(l, way); }
    }
    return { lines, words, letters, widest, size: px, gap, digit, w: W || Math.max(0, ...lines.map((l) => l.w)), lh: px * (el.lineHeight ?? 1.15) };
  };
  let px = s.size ?? DEFAULT_SIZE, L = attempt(px);
  if (el.fit === "shrink") {
    const most = el.maxLines ?? (el.h ? Infinity : 1), W = s.w ?? el.w, bad = (l) => l.lines.length > most || (W && l.widest > W + 0.5) || (el.h && l.lines.length * l.lh > el.h);
    let lo = px * 0.25, hi = px;
    if (bad(L)) { for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2, l = attempt(mid); if (bad(l)) hi = mid; else lo = mid; } L = attempt(lo); }
  } else if (el.maxLines && L.lines.length > el.maxLines) L.lines = L.lines.slice(0, el.maxLines);
  L.h = L.lines.length * L.lh;
  return L;
}

// The words of a line in the order they stand: Hebrew and Arabic from the right, with what is written from the left among
// them kept together, and the other way round.
function order(line, way) {
  const dirs = [];
  for (const r of line.runs) { const d = wayOf(r.text); dirs.push(d || (way < 0 ? (/\d/.test(r.text) ? 1 : -1) : 1)); }
  if (dirs.every((d) => d > 0) && way > 0) return;
  const groups = [];
  line.runs.forEach((r, i) => { const g = groups.at(-1); if (g && g.d === dirs[i]) g.runs.push(r); else groups.push({ d: dirs[i], runs: [r] }); });
  const gapOf = new Map(line.runs.map((r, i) => [r, i ? r.space : 0])), seq = (way < 0 ? groups.reverse() : groups).flatMap((g) => (g.d < 0 ? [...g.runs].reverse() : g.runs));
  // The space between two that stand side by side is the one written before the later of them.
  let x = 0;
  seq.forEach((r, i) => { if (i) { const p = seq[i - 1], later = line.runs.indexOf(p) > line.runs.indexOf(r) ? p : r; x += gapOf.get(later) || 0; } r.x = x; x += r.w; });
}

function setFont(ctx, res, el, weight, px) {
  ctx.font = `${el.italic ? "italic " : ""}${Math.round(weight)} ${px}px ${res.font(el.font || "body")}`;
}
export function measurer(ctx, res, el) {
  return (t, weight, px) => { setFont(ctx, res, el, weight, 100); return (ctx.measureText(t).width * px) / 100; };
}

function drawText(g, el, s, lt, c, L, box) {
  const { ctx, res } = g, unit = unitOf(el);
  const fx = unit ? { ...el, in: el.in && (el.in.type === "reveal" && !el.in.by ? { ...el.in, by: "line" } : el.in), out: el.out && (el.out.type === "reveal" && !el.out.by ? { ...el.out, by: "line" } : el.out) } : null;
  const n = unit === "letter" ? L.letters : unit === "word" ? L.words : L.lines.length, known = new Map();
  const of = (i) => { if (!unit) return null; if (!known.has(i)) known.set(i, pieceOf(fx, lt, c, i, n)); return known.get(i); };
  const ink = res.colour(s.color ?? "var(--ink)"), weight = el.weight ?? 600;
  const align = el.align || (/left/.test(el.anchor || "") ? "left" : /right/.test(el.anchor || "") ? "right" : "center");
  ctx.textBaseline = "alphabetic"; ctx.textAlign = "left";
  L.lines.forEach((line, li) => {
    const x0 = box.x + (align === "left" ? 0 : align === "right" ? box.w - line.w : (box.w - line.w) / 2), top = box.y + li * L.lh, base = top + L.lh / 2 + L.size * 0.35;
    for (const r of line.runs) {
      // (Letters that join into one another are never taken apart.)
      const ls = lettersOf(r.text), single = wayOf(r.text) >= 0 && (unit === "letter" || L.digit || (L.gap && !("letterSpacing" in ctx))), wt = r.mark?.weight ?? weight;
      let x = x0 + r.x, said = "";
      // A letter stands where it would in the whole word, so pairs like AV sit as close as they should.
      const bits = single ? ls.map((ch, i) => {
        const own = L.digit && /\d/.test(ch) ? L.digit : g.width(ch, wt, L.size), b = { t: ch, x, w: own + L.gap, i: r.letter + i };
        if (!L.digit) { said += ch; b.x = x0 + r.x + g.width(said, wt, L.size) - own + i * L.gap; }
        x += own + L.gap;
        return b;
      }) : [{ t: r.text, x, w: r.w, i: r.letter }];
      for (const b of bits) {
        const p = of(unit === "letter" ? b.i : unit === "word" ? r.word : li);
        if (p && p.o <= 0.001) continue;
        g.push(p ? p.o : 1);
        if (p?.reveal || p?.wipe) {
          // From behind its own edge: room for an accent and a tail whatever the line height, so nothing jumps in at the end.
          const up = Math.min(top, base - L.size), down = Math.max(top + L.lh, base + L.size * 0.3), side = /left|right/.test(p.reveal?.dir) ? L.size * 0.06 : L.size;
          g.clip(p, p.reveal ? { x: b.x - side, y: up, w: b.w + 2 * side, h: down - up } : { x: b.x - L.size * 0.1, y: up - L.size * 0.1, w: b.w + L.size * 0.2, h: down - up + L.size * 0.2 }, down - up, b.w + 2 * side);
        }
        if (p && (p.x || p.y || p.s !== 1)) { const cx = b.x + b.w / 2, cy = top + L.lh / 2; g.add(mul(mul(move(cx + p.x, cy + p.y), size(p.s)), move(-cx, -cy))); }
        // A digit sits in the middle of a place as wide as the widest one. (Measuring sets the font: first.)
        const dx = L.digit && /\d/.test(b.t) ? (b.w - L.gap - g.width(b.t, weight, L.size)) / 2 : 0;
        const put = (to) => {
          to.textBaseline = "alphabetic"; to.textAlign = "left";
          // Drawn as it was measured, large and made smaller: a font that runs wider when it is small (the Mac's own) would
          // eat the space between the words.
          const q = L.size < 100 ? L.size / 100 : 1;
          setFont(to, res, el, r.mark?.weight ?? weight, L.size / q);
          if (!single && "letterSpacing" in to) to.letterSpacing = `${L.gap / q}px`;
          to.fillStyle = r.mark?.color ? res.colour(r.mark.color) : ink;
          if ("direction" in to) to.direction = line.way < 0 ? "rtl" : "ltr";
          if (q === 1) to.fillText(b.t, b.x + dx, base);
          else { to.save(); to.translate(b.x + dx, base); to.scale(q, q); to.fillText(b.t, 0, 0); to.restore(); }
        };
        if (p?.b > 0.3 && !("filter" in ctx)) g.sheet(() => put(g.ctx), { blur: p.b });
        else { if (p?.b > 0.3) ctx.filter = `blur(${(p.b * g.k).toFixed(2)}px)`; put(ctx); }
        g.pop();
      }
    }
  });
}

// ---------- fills

const splitTop = (s) => { const out = []; let d = 0, at = 0; for (let i = 0; i <= s.length; i++) { if (s[i] === "(") d++; else if (s[i] === ")") d--; else if (i === s.length || (s[i] === "," && !d)) { out.push(s.slice(at, i).trim()); at = i + 1; } } return out; };
export function paint(ctx, value, b) {
  const m = /^(linear|radial)-gradient\((.*)\)$/is.exec(value);
  if (!m) return value;
  let parts = splitTop(m[2]), g;
  if (m[1].toLowerCase() === "linear") {
    let a = 180;
    const to = /^to\s+(.+)$/i.exec(parts[0]), deg = /^(-?[\d.]+)deg$/i.exec(parts[0]);
    if (deg) { a = Number(deg[1]); parts = parts.slice(1); } else if (to) { const w = to[1].toLowerCase(); a = { top: 0, right: 90, bottom: 180, left: 270 }[w] ?? (/top/.test(w) ? (/right/.test(w) ? 45 : 315) : /right/.test(w) ? 135 : 225); parts = parts.slice(1); }
    const r = (a * Math.PI) / 180, sx = Math.sin(r), sy = -Math.cos(r), len = Math.abs(b.w * sx) + Math.abs(b.h * sy), cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    g = ctx.createLinearGradient(cx - (sx * len) / 2, cy - (sy * len) / 2, cx + (sx * len) / 2, cy + (sy * len) / 2);
  } else {
    if (/^(circle|ellipse|closest|farthest|at\b)/i.test(parts[0])) parts = parts.slice(1);
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(b.w, b.h) / 2);
  }
  const stops = parts.map((p) => { const x = /^(.*?)\s+(-?[\d.]+)%$/.exec(p); return x ? { c: x[1].trim(), at: Number(x[2]) / 100 } : { c: p, at: null }; });
  stops.forEach((s, i) => { if (s.at == null) s.at = i === 0 ? 0 : i === stops.length - 1 ? 1 : i / (stops.length - 1); });
  // From or to nothing: the neighbour's colour without its ink, or the middle turns grey.
  for (const [i, s] of stops.entries()) { if (s.c !== "transparent") continue; const n = rgba(stops[i - 1]?.c ?? stops[i + 1]?.c); if (n) s.c = `rgba(${n[0]}, ${n[1]}, ${n[2]}, 0)`; }
  for (const s of stops) { try { g.addColorStop(clamp(s.at), s.c); } catch {} }
  return g;
}

const trace = (ctx, lines) => { ctx.beginPath(); for (const l of lines) { l.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (l.closed) ctx.closePath(); } };
const rounded = (ctx, b, r) => trace(ctx, outline("rect", b.w, b.h, { radius: r }).map((l) => ({ ...l, pts: l.pts.map(([x, y]) => [x + b.x, y + b.y]) })));

function drawShape(g, el, s, b, drawn) {
  const { ctx, res } = g, kind = el.shape || "rect";
  const lines = outline(kind, b.w, b.h, { radius: s.radius ?? 0, sides: el.sides, d: el.d, box: el.box }).map((l) => ({ ...l, pts: l.pts.map(([x, y]) => [x + b.x, y + b.y]) }));
  const to = clamp(s.draw * drawn), from = clamp(s.drawFrom), whole = to >= 1 && from <= 0;
  const stroke = s.stroke ?? (kind === "line" ? s.fill ?? "var(--ink)" : null), fill = kind === "line" ? null : s.fill ?? (stroke ? null : "var(--accent)");
  if (fill) { ctx.globalAlpha *= Math.max(0, to - from); trace(ctx, lines); ctx.fillStyle = paint(ctx, res.colour(fill), b); ctx.fill(); ctx.globalAlpha = g.alpha; }
  if (stroke && to > from) {
    ctx.strokeStyle = paint(ctx, res.colour(stroke), b); ctx.lineWidth = s.strokeWidth ?? 4; ctx.lineCap = el.cap || "round"; ctx.lineJoin = "round";
    if (ctx.lineWidth <= 0) return;
    ctx.setLineDash(el.dash || []);
    trace(ctx, whole ? lines : cut(lines, from, to)); ctx.stroke();
    ctx.setLineDash([]);
  }
}

function drawPicture(g, el, s, b, pic) {
  const { ctx } = g;
  ctx.save();
  if (el.type !== "svg" && (s.radius > 0 || (el.fit ?? "cover") === "cover")) { rounded(ctx, b, s.radius ?? 0); ctx.clip(); }
  if (!pic?.img) { ctx.globalAlpha *= 0.3; ctx.fillStyle = "#8a9099"; ctx.fillRect(b.x, b.y, b.w, b.h); ctx.restore(); return; }
  const fit = el.type === "svg" ? "contain" : el.fit ?? "cover", kw = b.w / pic.w, kh = b.h / pic.h;
  const kx = fit === "fill" ? kw : fit === "contain" ? Math.min(kw, kh) : Math.max(kw, kh), ky = fit === "fill" ? kh : kx, w = pic.w * kx, h = pic.h * ky;
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
  ctx.drawImage(pic.img, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
  ctx.restore();
}

// ---------- a frame

export function drawFrame(ctx, m, t, { k = 1, ky = k, res, skip = null, captions = true, layout = null } = {}) {
  const [W, H] = m.size, L = layout || layoutOf(m), now = momentAt(m, t, L), out = [];
  const g = {
    ctx, res, k, alpha: 1, M: move(0, 0), stack: [],
    apply() { const a = g.M; g.ctx.setTransform(a[0] * k, a[1] * ky, a[2] * k, a[3] * ky, a[4] * k, a[5] * ky); },
    push(o = 1) { g.ctx.save(); g.stack.push([g.M, g.alpha]); g.alpha *= o; g.ctx.globalAlpha = g.alpha; },
    pop() { g.ctx.restore(); [g.M, g.alpha] = g.stack.pop(); },
    add(q) { g.M = mul(g.M, q); g.apply(); },
    width: null,
    // Cut to a box that opens (wipe), or that the thing comes out of (reveal).
    clip(p, b, dh, dw) {
      const { ctx: x } = g;
      x.beginPath();
      if (p.wipe) { const q = p.wipe.p, d = p.wipe.dir; x.rect(d === "left" ? b.x + b.w * (1 - q) : b.x, d === "up" ? b.y + b.h * (1 - q) : b.y, d === "left" || d === "right" ? b.w * q : b.w, d === "up" || d === "down" ? b.h * q : b.h); }
      else x.rect(b.x, b.y, b.w, b.h);
      x.clip();
      if (p.reveal) { const q = (1 - p.reveal.p) * (p.reveal.leaving ? -1 : 1), d = p.reveal.dir; g.add(move(d === "left" ? dw * q : d === "right" ? -dw * q : 0, d === "up" ? dh * q : d === "down" ? -dh * q : 0)); }
    },
    // What fn draws, on a sheet of its own, put down as one.
    sheet(fn, { o = 1, blur = 0, blend = "normal", shadow = null, mask = null } = {}) {
      const was = g.ctx, alpha = g.alpha, l = res.layer();
      g.ctx = l; g.alpha = 1; l.globalAlpha = 1; g.apply();
      fn();
      if (mask) { const a = res.layer(); g.ctx = a; g.alpha = 1; a.globalAlpha = 1; g.apply(); mask(); l.save(); l.setTransform(1, 0, 0, 1, 0, 0); l.globalAlpha = 1; l.globalCompositeOperation = "destination-in"; l.drawImage(a.canvas, 0, 0); l.restore(); res.free(a); }
      g.ctx = was; g.alpha = alpha;
      was.save();
      was.setTransform(1, 0, 0, 1, 0, 0);
      was.globalAlpha = alpha * o;
      was.globalCompositeOperation = BLEND[blend] || blend;
      if (shadow) { was.shadowColor = res.colour(shadow.color ?? "rgba(0,0,0,0.35)"); was.shadowBlur = (shadow.blur ?? H * 0.03) * k; was.shadowOffsetX = (shadow.x ?? 0) * k; was.shadowOffsetY = (shadow.y ?? H * 0.01) * k; }
      const px = blur * k;
      if (px > 0.3 && "filter" in was) { was.filter = `blur(${px.toFixed(2)}px)`; was.drawImage(l.canvas, 0, 0); }
      else if (px > 0.3) soft(was, l, px);
      else was.drawImage(l.canvas, 0, 0);
      was.restore();
      res.free(l);
    },
  };
  // Where a canvas can't blur (Safari): the sheet made small and big again.
  function soft(to, l, px) {
    const a = res.layer(), f = Math.max(0.02, 1 / (1 + px / 2)), w = l.canvas.width, h = l.canvas.height;
    a.save(); a.setTransform(1, 0, 0, 1, 0, 0); a.globalAlpha = 1; a.imageSmoothingEnabled = true; a.drawImage(l.canvas, 0, 0, w * f, h * f); a.restore();
    to.imageSmoothingEnabled = true; to.drawImage(a.canvas, 0, 0, w * f, h * f, 0, 0, w, h);
    res.free(a);
  }

  // clear: only what stands on the background, for a video that is laid over another one. Where a scene covers the one
  // before it, that one is taken out instead of painted over.
  const clear = !!m.clear;
  const back = (c) => { if (clear) return g.ctx.clearRect(0, 0, W, H); const v = res.colour(c); if (v && v !== "none" && v !== "transparent") { g.ctx.fillStyle = paint(g.ctx, v, { x: 0, y: 0, w: W, h: H }); g.ctx.fillRect(0, 0, W, H); } };

  // A list of elements at the scene's own time.
  function layer(list, place, scene, lt, cam) {
    const kids = new Map();
    for (const e of list) { const p = e.parent ?? ""; if (!kids.has(p)) kids.set(p, []); kids.get(p).push(e); }
    const by = new Map(list.map((e) => [e.id, e]));
    const ctxOf = (e) => {
      const gr = e.parent != null ? by.get(e.parent) : null, st = gr?.stagger;
      let order = null;
      if (st) { const all = kids.get(e.parent).filter((x) => !x.hidden), n = all.length, i = Math.max(0, all.indexOf(e)); order = { each: st.each, i: turnOf(i, n, st.order) }; }
      return { scene: place, W, H, colour: res.colour, order };
    };
    const camera = (d) => { if (!cam) return move(0, 0); const z = 1 + (cam.zoom - 1) * d; return mul(mul(mul(move(W / 2, H / 2), turn(-cam.rotate * d)), size(Math.max(0.001, z))), move(-(W / 2 + (cam.x - W / 2) * d), -(H / 2 + (cam.y - H / 2) * d))); };

    // bare: as a mask, its shape alone and wherever it stands.
    function one(e, { bare = false, seen = true } = {}) {
      if (!bare && (e.hidden || e.id === skip)) return;
      const c = ctxOf(e), s = stateOf(e, lt, c);
      if (!s) return;
      const unit = e.type === "text" && unitOf(e), f = unit ? null : pieceOf(e, lt, c), o = s.opacity * (f ? f.o : 1);
      let L2 = null, pic = null, w = s.w, h = s.h;
      g.width = measurer(g.ctx, res, e);
      if (e.type === "text") { L2 = layoutText(e, s, g.width); w = L2.w; h = L2.h; }
      else if (e.type === "image" || e.type === "svg") pic = res.image(e);
      else if (e.type === "video") pic = res.video(e, (e.start ?? 0) + lt - spanOf(e, c).from);
      if (e.type === "code") { w ??= W; h ??= H; }
      else if (e.type === "shape") { w ??= e.box?.[0] ?? (e.shape === "line" ? W * 0.2 : H * 0.2); h ??= e.shape === "line" ? 0 : e.box?.[1] ?? H * 0.2; }
      else if (e.type === "group") { w ??= 0; h ??= 0; }
      else if (w == null || h == null) { const r = pic ? pic.w / pic.h : 16 / 9; if (w != null) h = w / r; else if (h != null) w = h * r; else if (pic) { const q = Math.min(1, (W * 0.8) / pic.w, (H * 0.8) / pic.h); w = pic.w * q; h = pic.h * q; } else { w = W * 0.4; h = w / r; } }
      const [ax, ay] = e.type === "group" ? [0, 0] : anchorOf(e.anchor), box = { x: -ax * w, y: -ay * h, w, h };
      g.push(1);
      if (e.parent == null) g.add(camera(s.depth));
      const up = g.M;
      g.add(move(s.x, s.y));
      if (s.rotate) g.add(turn(s.rotate));
      g.add(size(s.scale * s.scaleX, s.scale * s.scaleY));
      if (f && (f.x || f.y || f.s !== 1)) { const cx = box.x + w / 2, cy = box.y + h / 2; g.add(mul(mul(move(cx + f.x, cy + f.y), size(f.s)), move(-cx, -cy))); }
      if (!bare && seen) out.push({ id: e.id, place: place.scene?.id ?? place.name, type: e.type, parent: e.parent ?? null, up, m: g.M, ...box, o: o * g.alpha, ...(L2 ? { size: L2.size, lines: L2.lines.length, over: L2.widest > box.w * 1.01 } : {}) });
      const draw = () => {
        if (f?.wipe || f?.reveal) g.clip(f, e.type === "group" && !w ? { x: -W, y: -H, w: 2 * W, h: 2 * H } : box, h * 1.02, w * 1.02);
        if (e.type === "text") drawText(g, e, s, lt, c, L2, box);
        else if (e.type === "shape") drawShape(g, e, s, box, f ? f.draw : 1);
        else if (e.type === "group") for (const x of kids.get(e.id) || []) one(x, { seen });
        else if (e.type === "code") { const sp = spanOf(e, c), img = res.code(e, s, lt - sp.from, clamp((lt - sp.from) / Math.max(0.001, sp.leave - sp.from)), w, h); if (img) g.ctx.drawImage(img, box.x, box.y, w, h); }
        else drawPicture(g, e, s, box, pic);
      };
      const blur = s.blur + (f ? f.b : 0), mask = e.clip != null && !bare ? by.get(e.clip) : null;
      if (o > 0.001) {
        if (bare) draw();
        else if (blur > 0 || mask || e.shadow || (e.blend && e.blend !== "normal") || (e.type === "group" && o < 0.999)) {
          const at = g.M;
          g.sheet(() => { g.push(1); draw(); g.pop(); }, { o, blur: blur * Math.abs(s.scale), blend: e.blend, shadow: e.shadow, mask: mask && (() => { g.push(1); g.M = base(mask); g.apply(); one(mask, { bare: true, seen: false }); g.pop(); }) });
          g.M = at;
        } else { g.alpha *= o; g.ctx.globalAlpha = g.alpha; draw(); }
      }
      g.pop();
    }
    // The matrix a thing starts from: its groups', each as it is now.
    function base(e) {
      const up = [];
      for (let p = by.get(e.parent); p; p = by.get(p.parent)) up.unshift(p);
      let M = move(0, 0);
      for (const p of up) { const s = stateOf(p, lt, ctxOf(p)); if (!s) continue; if (p.parent == null) M = mul(M, camera(s.depth)); M = mul(mul(mul(M, move(s.x, s.y)), turn(s.rotate)), size(s.scale * s.scaleX, s.scale * s.scaleY)); }
      return M;
    }
    for (const e of kids.get("") || []) one(e);
  }
  const all = (name) => { const list = m[name]; if (!list?.length) return; layer(list, { scene: null, name, length: L.total, tail: L.total }, null, t, null); };
  const draw = (s) => { const sc = s.scene; if (sc.background != null && !clear) back(sc.background); layer(sc.elements, s, sc, s.lt, cameraAt(sc, s.lt, { scene: s, W, H })); };
  const cutTo = (x, y, w, h, fn, by = null) => { g.push(1); g.ctx.beginPath(); g.ctx.rect(x, y, w, h); g.ctx.clip(); if (by) g.add(by); fn(); g.pop(); };

  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
  ctx.clearRect(0, 0, Math.ceil(W * k), Math.ceil(H * ky));
  g.apply();
  back(m.background ?? "var(--ground)");
  all("under");
  if (now.at && !now.before) draw(now.at);
  else if (now.at) {
    const tr = now.at.scene.transition, p = now.p, a = () => { const n = out.length; draw(now.before); out.length = n; }, b = () => draw(now.at), solid = now.at.scene.background != null && !clear, [dx, dy] = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[tr.direction || "left"];
    const X = (v) => dx * v * W, Y = (v) => dy * v * H;
    // Each scene is cut to its own frame on the way: a picture wider than that doesn't lie over the other one.
    const going = (fn, x, y) => cutTo(0, 0, W, H, () => cutTo(0, 0, W, H, fn), move(x, y));
    // By whole pixels of the canvas: half a pixel of each is a line between the two.
    if (tr.type === "push") {
      const x = Math.round(X(p) * k), y = Math.round(Y(p) * ky);
      going(a, x / k, y / ky);
      going(b, (x - dx * Math.floor(W * k + 1e-6)) / k, (y - dy * Math.floor(H * ky + 1e-6)) / ky);
    }
    else if (tr.type === "slide") { a(); cutTo(0, 0, W, H, () => cutTo(0, 0, W, H, () => { if (!solid) back(m.background ?? "var(--ground)"); b(); }), move(X(p - 1), Y(p - 1))); }
    else if (tr.type === "wipe") { const full = (q) => (dx ? [dx < 0 ? W * (1 - q) : 0, 0, W * q, H] : [0, dy < 0 ? H * (1 - q) : 0, W, H * q]); a(); cutTo(...full(p), () => { if (!solid) { back(m.background ?? "var(--ground)"); const n = out.length; all("under"); out.length = n; } b(); }); }
    else if (tr.type === "dip" && clear) g.sheet(p < 0.5 ? a : b, { o: Math.abs(p * 2 - 1) });
    else if (tr.type === "dip") { (p < 0.5 ? a : b)(); g.push(1 - Math.abs(p * 2 - 1)); back(tr.color ?? "#000"); g.pop(); }
    else if (solid) { a(); g.sheet(b, { o: p }); }
    else { g.sheet(a, { o: 1 - p }); g.sheet(b, { o: p }); }
  }
  all("over");
  if (captions) for (const [i, cap] of captionsAt(m, t, L).entries()) drawCaption(g, m, cap, i);
  ctx.restore();
  return out;
}

function drawCaption(g, m, cap, i) {
  const [W, H] = m.size, st = m.captionStyle || {}, px = st.size ?? Math.round(Math.min(W, H) * 0.045), el = { text: cap.text.replaceAll("{value}", "{ value }"), font: st.font || "body", weight: st.weight ?? 600, lineHeight: 1.25 };
  const L = layoutText(el, { size: px, w: W * 0.8 }, measurer(g.ctx, g.res, el)), w = Math.max(...L.lines.map((l) => l.w)), pad = px * 0.45;
  const y = (st.position === "top" ? H * 0.08 : st.position === "middle" ? (H - L.h) / 2 : H * (H > W * 1.2 ? 0.79 : 0.92) - L.h) - i * (L.h + pad * 2.4) * (st.position === "top" ? -1 : 1), b = { x: (W - w) / 2, y, w, h: L.h };
  const { ctx, res } = g;
  g.push(1);
  if (st.plate !== "none") { ctx.fillStyle = res.colour(st.plate ?? "rgba(0, 0, 0, 0.62)"); rounded(ctx, { x: b.x - pad * 1.3, y: b.y - pad * 0.6, w: w + pad * 2.6, h: L.h + pad * 1.2 }, px * 0.28); ctx.fill(); }
  g.width = measurer(ctx, res, el);
  drawText(g, { ...el, color: st.color ?? "#ffffff" }, { color: st.color ?? "#ffffff", value: 0 }, 0, { scene: { length: 1, tail: 1 }, W, H }, L, b);
  g.pop();
}
