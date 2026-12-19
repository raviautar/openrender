// Charts drawn as SVG text: bar (upright bars), column (bars across), line, area, stacked bars, pie and scatter. Used by
// sheets (sheet-chart.js reads the cells) and docs (doc-art.js reads a chart block). In a bar or a stacked chart a series with
// line: true is a line over the bars, a target say. No DOM and no imports, so it runs in
// Node and in the browser. Axis steps are round numbers (1, 2, 2.5, 5 times a power of ten).

export const PALETTE = ["#3d6df2", "#f08c3a", "#1fa67a", "#9b5de5", "#e5484d", "#14a3b8", "#c99a12", "#7c8aa5"];
export const CHART_LABELS = { bar: "Bar", line: "Line", stacked: "Stacked bar", column: "Column", area: "Area", pie: "Pie", scatter: "Scatter" };

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Round axis steps: about n steps from lo to hi.
export function niceScale(lo, hi, n = 5) {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = 0; hi = 1; }
  lo = Math.max(-1e300, lo); hi = Math.min(1e300, hi);
  // Closer together than numbers this big can be told apart: a scale around them.
  if (hi - lo < Math.max(Math.abs(lo), Math.abs(hi)) * 1e-12) { const by = Math.max(Math.abs(hi) * 1e-9, 1e-300); if (lo !== hi) { lo -= by; hi += by; } }
  if (lo === hi) { if (lo === 0) hi = 1; else if (lo > 0) lo = 0; else hi = 0; }
  const raw = (hi - lo) / n;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((s) => s >= raw * 0.999) || 10 * p;
  const min = Math.floor(lo / step + 1e-9) * step, max = Math.ceil(hi / step - 1e-9) * step;
  // Counted, never added up until it is past the end: a step can be too small for a big number to grow by.
  const ticks = [], count = Math.min(40, Math.round((max - min) / step) || 0);
  for (let k = 0; k <= count; k++) ticks.push(Number((min + k * step).toPrecision(12)));
  return { min, max, step, ticks };
}

const short = (n) => {
  const a = Math.abs(n);
  if (a >= 1e9) return +(n / 1e9).toFixed(1) + "B";
  if (a >= 1e6) return +(n / 1e6).toFixed(1) + "M";
  if (a >= 1e4) return +(n / 1e3).toFixed(1) + "K";
  return (+n.toPrecision(6)).toLocaleString("en-US", { maximumFractionDigits: 6 });
};

// A value as the axis and tips show it: short, with the cells' money sign or percent.
// (Cut in the middle of an emoji: without its half.)
const whole = (s) => s.replace(/[\ud800-\udbff]$/, "");
export const withUnit = (n, unit = "") => unit === "%" ? short(n * 100) + "%" : unit ? (n < 0 ? "-" : "") + unit + short(Math.abs(n)) : short(n);

// About how wide words are in the axis' letters (10.5 px): a CJK letter takes a whole em.
const wordsW = (s) => Array.from(s).reduce((n, ch) => n + (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]/.test(ch) ? 10.5 : 5.9), 0);
const SLANT = (35 * Math.PI) / 180;

// The chart as SVG text, w by h.
export function chartSvg(chart, d, { w, h, ink = "#152038", muted = "#5b6886", line = "#dbe4f3", bg = "transparent", font = "Public Sans, system-ui, sans-serif" }) {
  // What goes into the SVG as it is (the page puts it in with innerHTML) is a number or escaped.
  w = Number(w) > 0 ? Number(w) : 400; h = Number(h) > 0 ? Number(h) : 240;
  [ink, muted, line, bg] = [ink, muted, line, bg].map(esc);
  const type = chart.type || "bar";
  const num = (n) => withUnit(n, d.unit);
  const sv = (s, n) => withUnit(n, s?.unit ?? d.unit); // a tip: its own series' unit
  const legend = chart.legend !== false && (d.series.length > 1 || type === "pie");
  const title = chart.title ?? "";
  const top = title ? 34 : 12;
  const out = [`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" font-family="${esc(font)}">`];
  if (bg !== "transparent") out.push(`<rect width="${w}" height="${h}" fill="${bg}"/>`);
  if (title) out.push(`<text x="14" y="22" font-size="13.5" font-weight="600" fill="${ink}">${esc(title)}</text>`);
  if (!d.series.length) {
    out.push(`<text x="${w / 2}" y="${h / 2}" text-anchor="middle" font-size="12.5" fill="${muted}">${esc(d.empty || "No numbers yet")}</text></svg>`);
    return out.join("");
  }
  const legH = legend ? 24 : 0;
  const color = (i) => PALETTE[i % PALETTE.length];
  // the legend: one row along the bottom
  if (legend) {
    const names = type === "pie" ? d.labels : d.series.map((s) => s.name);
    let x = 14;
    const y = h - 12;
    names.forEach((n, i) => {
      const t = whole(String(n).slice(0, 24));
      if (x > w - 40) return;
      out.push(`<rect x="${x}" y="${y - 8}" width="9" height="9" rx="2" fill="${color(i)}"/><text x="${x + 14}" y="${y}" font-size="11" fill="${muted}">${esc(t)}</text>`);
      x += 24 + t.length * 6.2;
    });
  }
  if (type === "pie") {
    const s = d.series[0];
    const vals = s.values.map((v) => (v != null && v > 0 ? v : 0));
    const total = vals.reduce((a, b) => a + b, 0) || 1;
    const cx = w / 2, cy = top + (h - top - legH) / 2, rr = Math.max(10, Math.min(w, h - top - legH) / 2 - 10);
    let a0 = -Math.PI / 2;
    vals.forEach((v, i) => {
      if (!v) return;
      const a1 = a0 + (v / total) * Math.PI * 2;
      const large = a1 - a0 > Math.PI ? 1 : 0;
      const p = (a) => `${(cx + rr * Math.cos(a)).toFixed(2)},${(cy + rr * Math.sin(a)).toFixed(2)}`;
      out.push(v === total ? `<circle cx="${cx}" cy="${cy}" r="${rr}" fill="${color(i)}"/>` : `<path d="M${cx},${cy} L${p(a0)} A${rr},${rr} 0 ${large} 1 ${p(a1)} Z" fill="${color(i)}" stroke="${bg === "transparent" ? "#fff" : bg}" stroke-width="1.5"><title>${esc(d.labels[i])}: ${esc(sv(d.series[0], v))}</title></path>`);
      const mid = (a0 + a1) / 2;
      if (v / total > 0.06) out.push(`<text x="${(cx + rr * 0.62 * Math.cos(mid)).toFixed(1)}" y="${(cy + rr * 0.62 * Math.sin(mid) + 4).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="600" fill="#fff">${Math.round((v / total) * 100)}%</text>`);
      a0 = a1;
    });
    out.push("</svg>");
    return out.join("");
  }

  const horizontal = type === "column";
  const stacked = type === "stacked" || chart.stacked;
  const n = d.labels.length;
  // the value range
  let lo = 0, hi = 0;
  if (type === "scatter") {
    lo = Infinity; hi = -Infinity;
    for (const s of d.series.slice(d.xNumbers ? 1 : 0)) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    if (lo > 0 && lo < hi / 3) lo = 0;
  } else if (stacked) {
    for (const s of d.series) if (s.line) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const s of d.series) { if (s.line) continue; const v = s.values[i] || 0; if (v >= 0) p += v; else q += v; } hi = Math.max(hi, p); lo = Math.min(lo, q); }
  } else for (const s of d.series) for (const v of s.values) if (v != null) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const sc = niceScale(lo, hi, Math.max(2, Math.round((horizontal ? w : h) / 70)));
  const labW = horizontal ? Math.min(110, 12 + d.labels.reduce((n, l) => Math.max(n, String(l).length), 0) * 6.2) : Math.max(28, 12 + Math.max(...sc.ticks.map((t) => num(t).length)) * 6.4);
  // The names along the bottom stand straight when each has room; up to 16 of them are set at a slant when that gives them
  // room. (More of them, or a chart too low for it: some are left out.)
  const names = d.labels.map((l) => (String(l).length > 14 ? whole(String(l).slice(0, 13)) + "…" : String(l)));
  const widest = names.reduce((x, t) => Math.max(x, wordsW(t)), 0), room = (w - 26 - labW) / Math.max(1, n);
  const slant = !horizontal && type !== "scatter" && n <= 16 && widest + 5 > room && room >= 14 && h >= 180;
  const L = Math.max(10 + labW, slant ? wordsW(names[0]) * Math.cos(SLANT) + 8 - room / 2 : 0), R = w - 16, T = top + 6, B = h - legH - (horizontal ? 22 : slant ? 16 + Math.ceil(widest * Math.sin(SLANT)) : 24);
  if (R - L < 20 || B - T < 20) { out.push("</svg>"); return out.join(""); }
  const valPos = horizontal ? (v) => L + ((v - sc.min) / (sc.max - sc.min)) * (R - L) : (v) => B - ((v - sc.min) / (sc.max - sc.min)) * (B - T);
  // grid lines and value labels
  for (const t of sc.ticks) {
    const p = valPos(t).toFixed(1);
    if (horizontal) out.push(`<line x1="${p}" y1="${T}" x2="${p}" y2="${B}" stroke="${line}"/><text x="${p}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(num(t))}</text>`);
    else out.push(`<line x1="${L}" y1="${p}" x2="${R}" y2="${p}" stroke="${line}"/><text x="${L - 6}" y="${(+p + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${muted}">${esc(num(t))}</text>`);
  }
  if (type === "scatter") {
    const xs = d.xNumbers || d.labels.map((_, i) => i + 1);
    let xl = Infinity, xh = -Infinity;
    for (const x of xs) if (x != null) { xl = Math.min(xl, x); xh = Math.max(xh, x); }
    const xsScale = niceScale(xl, xh, Math.max(2, Math.round(w / 90)));
    const xp = (x) => L + ((x - xsScale.min) / (xsScale.max - xsScale.min)) * (R - L);
    for (const t of xsScale.ticks) out.push(`<text x="${xp(t).toFixed(1)}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(short(t))}</text>`);
    d.series.slice(d.xNumbers ? 1 : 0).forEach((s, si) => {
      s.values.forEach((v, i) => { if (v == null || xs[i] == null) return; out.push(`<circle cx="${xp(xs[i]).toFixed(1)}" cy="${valPos(v).toFixed(1)}" r="3.6" fill="${color(si + (d.xNumbers ? 1 : 0))}" fill-opacity="0.85"><title>${esc(short(xs[i]))}, ${esc(sv(s, v))}</title></circle>`); });
    });
    out.push(`<line x1="${L}" y1="${B}" x2="${R}" y2="${B}" stroke="${muted}" stroke-opacity="0.5"/></svg>`);
    return out.join("");
  }
  // categories
  const band = (horizontal ? B - T : R - L) / Math.max(1, n);
  const catPos = (i) => (horizontal ? T : L) + band * (i + 0.5);
  // Where there is no room for all: one in so many, and always the first and the last.
  const need = horizontal ? 13 : slant ? 14 : widest + 5, every = Math.max(1, Math.ceil(need / band));
  names.forEach((t, i) => {
    if (i !== n - 1 && (i % every || (i && (n - 1 - i) * band < need))) return;
    if (horizontal) out.push(`<text x="${L - 6}" y="${(catPos(i) + 3.5).toFixed(1)}" text-anchor="end" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
    else if (slant) out.push(`<text x="${(catPos(i) + 4).toFixed(1)}" y="${B + 12}" text-anchor="end" transform="rotate(-35 ${(catPos(i) + 4).toFixed(1)} ${B + 12})" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
    else {
      // (Its middle moves in a little where half of it would go over the edge.)
      const half = wordsW(t) / 2, x = Math.max(half + 2, Math.min(w - half - 2, catPos(i)));
      out.push(`<text x="${x.toFixed(1)}" y="${B + 15}" text-anchor="middle" font-size="10.5" fill="${muted}">${esc(t)}</text>`);
    }
  });
  const zero = valPos(Math.max(sc.min, Math.min(sc.max, 0)));
  const lines = (which) => {
    d.series.forEach((s, si) => {
      if (!which(s)) return;
      const pts = s.values.map((v, i) => (v == null ? null : [catPos(i), valPos(v)]));
      const segs = [];
      let cur = [];
      for (const p of pts) { if (p) cur.push(p); else if (cur.length) { segs.push(cur); cur = []; } }
      if (cur.length) segs.push(cur);
      for (const seg of segs) {
        const dd = seg.map((p, k) => `${k ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
        if (type === "area") out.push(`<path d="${dd} L${seg.at(-1)[0].toFixed(1)},${zero.toFixed(1)} L${seg[0][0].toFixed(1)},${zero.toFixed(1)} Z" fill="${color(si)}" fill-opacity="0.18"/>`);
        out.push(`<path d="${dd}" fill="none" stroke="${color(si)}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`);
      }
      if (n <= 40) pts.forEach((p, i) => { if (p) out.push(`<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="2.8" fill="${color(si)}"><title>${esc(s.name)} · ${esc(d.labels[i])}: ${esc(sv(s, s.values[i]))}</title></circle>`); });
    });
  };
  if (type === "line" || type === "area") lines(() => true);
  else {
    const over = (s) => !!s.line && !horizontal, bars = d.series.filter((s) => !over(s));
    const k = stacked ? 1 : Math.max(1, bars.length);
    const inner = band * 0.72, bw = inner / k;
    const pos = new Array(n).fill(0), neg = new Array(n).fill(0);
    d.series.forEach((s, si) => {
      if (over(s)) return;
      const at = bars.indexOf(s);
      s.values.forEach((v, i) => {
        if (v == null) return;
        let a, b2;
        if (stacked) { if (v >= 0) { a = pos[i]; pos[i] += v; b2 = pos[i]; } else { a = neg[i]; neg[i] += v; b2 = neg[i]; } }
        else { a = 0; b2 = v; }
        const p1 = valPos(a), p2 = valPos(b2);
        const off = catPos(i) - inner / 2 + (stacked ? 0 : at * bw);
        const tip = `<title>${esc(s.name)} · ${esc(d.labels[i])}: ${esc(sv(s, v))}</title>`;
        if (horizontal) out.push(`<rect x="${Math.min(p1, p2).toFixed(1)}" y="${off.toFixed(1)}" width="${Math.abs(p2 - p1).toFixed(1)}" height="${Math.max(1, bw - 1.5).toFixed(1)}" rx="2" fill="${color(si)}">${tip}</rect>`);
        else out.push(`<rect x="${off.toFixed(1)}" y="${Math.min(p1, p2).toFixed(1)}" width="${Math.max(1, bw - 1.5).toFixed(1)}" height="${Math.abs(p2 - p1).toFixed(1)}" rx="2" fill="${color(si)}">${tip}</rect>`);
      });
    });
    lines(over);
  }
  if (horizontal) out.push(`<line x1="${zero.toFixed(1)}" y1="${T}" x2="${zero.toFixed(1)}" y2="${B}" stroke="${muted}" stroke-opacity="0.5"/>`);
  else out.push(`<line x1="${L}" y1="${zero.toFixed(1)}" x2="${R}" y2="${zero.toFixed(1)}" stroke="${muted}" stroke-opacity="0.5"/>`);
  out.push("</svg>");
  return out.join("");
}
