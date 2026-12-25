// What the grid draws in few sheets: patterned fills, words in pieces of their own look, turned words and the icons of a
// rule. sheet-grid.js loads it after its first look, or at once for a sheet that has one of them.
//
//   gridLooks({ctx, hue, fontOf, theme, decorate}) -> {pattern, widthOf, pieces, turned, icon}; theme() is the grid's colours now

import { hatchOf, patOf } from "./sheet-patterns.js";
import { STACKED } from "./sheet-shape.js";
import { inkOn } from "./sheet-ink.js";

export function gridLooks({ ctx, hue, fontOf, theme: now, decorate }) {
  // the lines of a patterned fill over the plain colour it comes down to, or a gradient in its place (sheet-patterns.js)
  function drawPattern(s, x, y, w, h) {
    const p = patOf(s);
    if (!p) return;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    if (p.stops) {
      const a = (p.deg * Math.PI) / 180, cx = x + w / 2, cy = y + h / 2, l = (Math.abs(Math.cos(a)) * w + Math.abs(Math.sin(a)) * h) / 2;
      const g = ctx.createLinearGradient(cx - Math.cos(a) * l, cy - Math.sin(a) * l, cx + Math.cos(a) * l, cy + Math.sin(a) * l);
      for (const [at, c] of p.stops) g.addColorStop(at, hue(c));
      ctx.fillStyle = g; ctx.fillRect(x, y, w, h);
    } else {
      const lines = hatchOf(p.kind);
      if (lines.length) { ctx.fillStyle = hue(p.bg); ctx.fillRect(x, y, w, h); ctx.strokeStyle = hue(p.fg); }
      // (from the sheet's own corner, so the lines of cells beside each other run on)
      for (const { turn, wide, apart } of lines) {
        ctx.lineWidth = wide; ctx.beginPath();
        if (turn === 0) for (let v = Math.ceil(y / apart) * apart; v < y + h; v += apart) { ctx.moveTo(x, v); ctx.lineTo(x + w, v); }
        else if (turn === 90) for (let v = Math.ceil(x / apart) * apart; v < x + w; v += apart) { ctx.moveTo(v, y); ctx.lineTo(v, y + h); }
        else { const d = apart * Math.SQRT2 * 1.2, up = turn < 0; for (let v = Math.floor((up ? x + y : x - y - h) / d) * d; v < (up ? x + w + y + h : x + w - y); v += d) { if (up) { ctx.moveTo(v - y, y); ctx.lineTo(v - y - h, y + h); } else { ctx.moveTo(v + y, y); ctx.lineTo(v + y + h, y + h); } } }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
  // Words in pieces of their own look (sheet-looks.js runsOf), or raised or lowered: [{t, from, st}] of a line that begins
  // at from in the cell's words. The line's own font and colour are the cell's.
  function piecesOf(runs, st, line, from) {
    const out = [];
    let at = 0;
    for (const { t, ...own } of runs) { const a = Math.max(from, at), b = Math.min(from + line.length, at + t.length); if (b > a) out.push({ t: line.slice(a - from, b - from), st: { ...st, ...own } }); at += t.length; }
    return out;
  }
  const pieceFont = (s) => fontOf(s.vs ? { ...s, size: (Number(s.size) || 10) * 0.68 } : s);
  function widthOf(runs, st, line, from) {
    if (!runs) return ctx.measureText(line).width;
    const was = ctx.font;
    let n = 0;
    for (const p of piecesOf(runs, st, line, from)) { ctx.font = pieceFont(p.st); n += ctx.measureText(p.t).width; }
    ctx.font = was;
    return n;
  }
  // under: what the cell is filled with, for the colours in dark mode
  function drawPieces(runs, st, line, from, align, tx, ty, under) {
    const was = [ctx.font, ctx.fillStyle, ctx.textAlign], wide = widthOf(runs, st, line, from);
    let x = align === "left" ? tx : align === "right" ? tx - wide : tx - wide / 2;
    ctx.textAlign = "left";
    for (const p of piecesOf(runs, st, line, from)) {
      const size = ((Number(p.st.size) || 10) * 4) / 3, given = p.st.color && p.st.color !== st.color ? hue(p.st.color) : null, y = ty + (p.st.vs === "super" ? -size * 0.33 : p.st.vs === "sub" ? size * 0.14 : 0);
      ctx.font = pieceFont(p.st); ctx.fillStyle = given ? (now().dark ? inkOn(given, now().ink, under, now().bg) : given) : was[1];
      ctx.fillText(p.t, x, y);
      decorate(p.st, p.t, "left", x, 0, 0, y);
      x += ctx.measureText(p.t).width;
    }
    [ctx.font, ctx.fillStyle, ctx.textAlign] = was;
  }

  // words turned in their cell: st.ro degrees to the left (90 reads upwards), to the right below 0; 255 has the letters
  // under each other. They start at the edge the cell's words stand on (the bottom, unless it says otherwise).
  function drawTurned(st, text, align, va, size, x, y, w, h, pad) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w - 1, h - 1); ctx.clip();
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const lines = String(text).split("\n"), lh = size * 1.25;
    if (st.ro === STACKED) {
      const letters = [...String(text).replace(/\n/g, " ")], high = letters.length * lh, cx = align === "left" ? x + pad + size / 2 : align === "right" ? x + w - pad - size / 2 : x + w / 2;
      let ty = va === "top" ? y + 3 + lh / 2 : va === "middle" ? y + Math.max(3, (h - high) / 2) + lh / 2 : y + Math.max(3, h - high - 3) + lh / 2;
      for (const l of letters) { ctx.fillText(l, cx, ty); ty += lh; }
    } else {
      const a = (st.ro * Math.PI) / 180, long = Math.max(...lines.map((l) => ctx.measureText(l).width)), thick = lines.length * lh;
      const bw = Math.abs(Math.cos(a)) * long + Math.abs(Math.sin(a)) * thick, bh = Math.abs(Math.sin(a)) * long + Math.abs(Math.cos(a)) * thick;
      const cx = align === "left" ? x + pad + bw / 2 : align === "right" ? x + w - pad - bw / 2 : x + w / 2;
      // (too long for the cell: from its start)
      const cy = bh > h - 6 ? (st.ro > 0 ? y + h - 4 - bh / 2 : y + 4 + bh / 2) : va === "top" ? y + 4 + bh / 2 : va === "middle" ? y + h / 2 : y + h - 4 - bh / 2;
      ctx.translate(cx, cy); ctx.rotate(-a);
      lines.forEach((l, i) => { const ty = (i - (lines.length - 1) / 2) * lh; ctx.fillText(l, 0, ty); if (st.u || st.st) { const lw = ctx.measureText(l).width; ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 1; for (const dy of [st.u ? size * 0.45 : null, st.st ? 0 : null]) if (dy != null) { ctx.beginPath(); ctx.moveTo(-lw / 2, ty + dy); ctx.lineTo(lw / 2, ty + dy); ctx.stroke(); } } });
    }
    ctx.restore();
  }
  // an icon rule's picture (viewer/sheet-cf.js ICON_SETS), s high and wide from x, y
  function drawIcon(k, x, y, s) {
    const cx = x + s / 2, cy = y + s / 2, R = s / 2, poly = (...p) => { ctx.beginPath(); for (let i = 0; i < p.length; i += 2) ctx[i ? "lineTo" : "moveTo"](cx + p[i] * R, cy + p[i + 1] * R); ctx.closePath(); ctx.fill(); };
    ctx.save();
    ctx.fillStyle = ctx.strokeStyle = k.color; ctx.lineWidth = 1.6; ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (k.turn) { ctx.translate(cx, cy); ctx.rotate((k.turn * Math.PI) / 180); ctx.translate(-cx, -cy); }
    const line = (...p) => { ctx.beginPath(); for (let i = 0; i < p.length; i += 2) ctx[i ? "lineTo" : "moveTo"](cx + p[i] * R, cy + p[i + 1] * R); ctx.stroke(); };
    if (k.shape === "arrow") poly(-0.9, -0.3, 0.1, -0.3, 0.1, -0.85, 0.95, 0, 0.1, 0.85, 0.1, 0.3, -0.9, 0.3);
    else if (k.shape === "dot") { ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.fill(); }
    else if (k.shape === "diamond") poly(0, -0.95, 0.95, 0, 0, 0.95, -0.95, 0);
    else if (k.shape === "triangle") poly(0, -0.8, 0.9, 0.75, -0.9, 0.75);
    else if (k.shape === "dash") ctx.fillRect(cx - R * 0.85, cy - R * 0.2, R * 1.7, R * 0.4);
    else if (k.shape === "cross") { line(-0.6, -0.6, 0.6, 0.6); line(0.6, -0.6, -0.6, 0.6); }
    else if (k.shape === "tick") line(-0.7, 0.05, -0.2, 0.6, 0.7, -0.6);
    else if (k.shape === "mark") { line(0, -0.75, 0, 0.2); ctx.beginPath(); ctx.arc(cx, cy + R * 0.7, 1.1, 0, Math.PI * 2); ctx.fill(); }
    else if (k.shape === "flag") { line(-0.6, -0.9, -0.6, 0.9); poly(-0.6, -0.9, 0.8, -0.4, -0.6, 0.15); }
    else if (k.shape === "star") {
      const p = []; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + (i * Math.PI) / 5, q = i % 2 ? 0.42 : 1; p.push(Math.cos(a) * q, Math.sin(a) * q); }
      if (k.part > 0) { ctx.save(); ctx.beginPath(); ctx.rect(x, y, s * k.part, s); ctx.clip(); poly(...p); ctx.restore(); }
      ctx.lineWidth = 1; line(...p, p[0], p[1]);
    } else if (k.shape === "pie") {
      ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(cx, cy, R * 0.82, 0, Math.PI * 2); ctx.stroke();
      if (k.part > 0) { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R * 0.82, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * k.part); ctx.closePath(); ctx.fill(); }
    } else if (k.shape === "steps") for (let i = 0; i < 4; i++) { ctx.globalAlpha = i < Math.round(k.part * 4) ? 1 : 0.25; const hh = (s * (i + 1)) / 4; ctx.fillRect(x + i * 3, y + s - hh, 2.2, hh); }
    else if (k.shape === "boxes") for (let i = 0; i < 4; i++) { ctx.globalAlpha = i < Math.round(k.part * 4) ? 1 : 0.25; ctx.fillRect(x + (i % 2) * 6, y + (i < 2 ? 6 : 0), 5, 5); }
    ctx.restore();
  }
  return { pattern: drawPattern, widthOf, pieces: drawPieces, turned: drawTurned, icon: drawIcon };
}
