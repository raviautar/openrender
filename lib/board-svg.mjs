// A part of a whiteboard as one drawing that stands alone, made without a browser: the items' shapes, words and arrows
// as the board draws them (viewer/wb-draw.js).
//
//   boardSvg(board, ids, {src, ground}) -> {svg, w, h}     an <svg> file, for a doc. ground: a colour behind it
//   boardHtml(board, ids, {src, w, h}) -> {html, w, h}     elements for a slide, scaled to fit w × h: every shape and
//                                                          text its own element, so the slide's editor can change it;
//                                                          arrows and unusual outlines in one <svg> under them
//   drawable(it)   whether an item can be in such a drawing (a video, a page card and a table can't)
//   whole: true    the board as it is, for its own .svg file: words at the size they have there, sections with their
//                  ground, tables, stickers, page cards and a video's poster too. {svg, w, h, left: what isn't in it}
//   src(path)      an address for a picture on the board, or null to leave it out
//
// Words are set to fit their shape: the board's size, or larger when the shapes have room, since a drawing this wide is
// often shown small. Shapes that ask for one size on the board get one size here.

import { ordered, FILLS, INKS, SHAPES, textWidth, wrapWords, tableGrid } from "../viewer/board-ops.js";
import { boxOf, route, roundedPath, midpoint, union, spreadSides, layConnectors, labelSize, boundsOfPoints } from "../viewer/board-geom.js";
import { shapePath } from "../viewer/wb-shapes.js";
import { plainRefs } from "../viewer/page-refs.js";
import { stickerSvg } from "../viewer/stickers.js";

const PAD = 16;
const FONT = "'Public Sans', -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const f = (n) => Math.round(n * 10) / 10;
const esc = (s) => String(s ?? "").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// A board's colours are names or CSS colours; anything else (a file written by hand) is the default.
const colour = (v, map, d) => { const c = v == null || v === "" ? d : map[v] || v; return /^(#[0-9a-f]{3,8}|[a-z]{3,20}|(rgb|hsl)a?\([\d\s.,%/]+\))$/i.test(String(c)) ? c : d; };
const PENS = { pen: [2.5, 1], marker: [7, 0.92], highlighter: [20, 0.34] };
const LINE = "#353c52", HAIR = "#c9cfdb";

export const drawable = (it) => ["sticky", "shape", "text", "section", "connector", "stroke", "image"].includes(it?.kind);

export { textWidth };
export const wrap = wrapWords;
const fitsAt = (t, box, size, bold, lh) => { const ls = wrap(t, box.w, size, bold); return ls.length * size * lh <= box.h && ls.every((l) => textWidth(l, size, bold) <= box.w + 1); };
const sizeFor = (t, box, max, bold, lh = 1.3) => { let s = max; while (s > 9 && !fitsAt(t, box, s, bold, lh)) s--; return s; };

// The drawing as a list of parts, bottom to top: {t: "svg", s}, {t: "box", x, y, w, h, shape, fill, line, lw, rot?,
// words?}, {t: "words", ...words}, {t: "image", ...}. words: {text, box, size, align, top, color, b, i, u, lh}
function partsOf(board, ids, { src = () => null, whole = false } = {}) {
  const want = new Set(ids), left = [];
  const items = ordered(board).filter((id) => want.has(id) && (whole || drawable(board.items[id]))).map((id) => [id, board.items[id]]);
  const name = (id) => board.pages.find((p) => p.id === id)?.name ?? null;
  const say = (t, it = {}) => {
    const s = plainRefs(String(t || ""), name).replace(/(?<![ \t])[ \t]+$/gm, "").replace(/(?<!\n)\n+$/, "");
    return it.list === "bullet" || it.list === "number" ? s.split("\n").map((l, i) => (l.trim() ? `${it.list === "number" ? `${i + 1}.` : "•"} ${l}` : l)).join("\n") : s;
  };
  const boxes = new Map();
  for (const [id, it] of items) if (it.kind !== "connector") boxes.set(id, boxOf(it, id));
  const boxFor = (id) => boxes.get(id) || (board.items[id] ? boxOf(board.items[id], id) : null);
  const style = (it, ink = INKS.ink) => ({ color: colour(it.color, INKS, ink), b: !!it.bold, i: !!it.italic, u: !!it.underline });
  const under = [], lines = [], over = [], labels = [], extent = [...boxes.values()];

  const inShape = (it) => {
    const shape = SHAPES.includes(it.shape) ? it.shape : "rect", p = shapePath(shape, it.w, it.h);
    const low = it.shape === "cylinder" ? 0.06 : p.inset[1];
    return { shape, box: { x: it.x + p.inset[0] * it.w + 2, y: it.y + p.inset[1] * it.h, w: Math.max(10, it.w * (1 - 2 * p.inset[0]) - 4), h: Math.max(10, it.h * (1 - p.inset[1] - low)) } };
  };
  const roomy = new Map();
  for (const [, it] of items) {
    if (whole || it.kind !== "shape" || !it.text?.trim()) continue;
    const base = it.textSize || 16, s = sizeFor(say(it.text, it), inShape(it).box, Math.round(base * 1.4), it.bold);
    roomy.set(base, Math.min(roomy.get(base) ?? Infinity, Math.max(s, base * 0.8)));
  }

  for (const [id, it] of items) {
    const b = boxes.get(id);
    if (it.kind === "section") {
      under.push({ t: "box", ...b, shape: "section", fill: it.fill && it.fill !== "white" ? colour(it.fill, FILLS, FILLS.white) : !whole ? "none" : it.fill ? FILLS.white : "#f7f8fa", line: HAIR, lw: 1 });
      if (it.title?.trim()) {
        const size = it.size || (whole ? 14 : 16), h = Math.ceil(size * 1.3) + 1, y = b.y - h - 5;
        under.push({ t: "words", text: say(it.title), box: { x: b.x + 2, y, w: Math.max(b.w, 200), h }, size, align: "left", top: true, lh: 1.3, ...(whole ? { color: "#5b6785" } : { color: INKS.ink, b: true }) });
        extent.push({ x: b.x, y, w: 10, h: 10 });
      }
    } else if (it.kind === "sticky") {
      const box = whole ? { x: b.x + 14, y: b.y + 14, w: b.w - 28, h: b.h - 42 } : { x: b.x + 12, y: b.y + 10, w: b.w - 24, h: b.h - 20 }, t = say(it.text, it), own = it.size || it.textSize;
      over.push({ t: "box", ...b, shape: "sticky", fill: colour(it.fill, FILLS, FILLS.yellow), rot: it.rot || 0, words: t.trim() ? { text: t, box, size: whole ? own || Math.max(10, sizeFor(t, box, 16, it.bold, 1.35)) : sizeFor(t, box, it.size || 22, it.bold), align: it.align || "left", top: true, lh: whole ? 1.35 : 1.3, ...style(it) } : null });
      if (whole && it.author) over.push({ t: "words", text: String(it.author), box: { x: b.x + 14, y: b.y + b.h - 21, w: b.w - 28, h: 12 }, size: 10, align: "left", top: true, lh: 1.2, color: "#8d909b", one: true });
    } else if (it.kind === "shape") {
      const { shape, box } = inShape(it), t = say(it.text, it);
      const fill = colour(it.fill, FILLS, FILLS.grey), lw = it.border || 0, hair = !lw && /^#fff(fff)?$|^white$/i.test(fill);
      const size = whole ? it.size || it.textSize || 16 : Math.min(roomy.get(it.textSize || 16) ?? 16, sizeFor(t, box, Math.round((it.textSize || 16) * 1.4), it.bold));
      over.push({ t: "box", ...b, shape, fill, line: lw ? colour(it.borderColor, INKS, INKS.ink) : hair ? HAIR : "none", lw: lw || (hair ? 1.5 : 0), words: t.trim() ? { text: t, box, size, align: it.align || "center", lh: 1.3, ...style(it) } : null });
    } else if (it.kind === "text") {
      const t = say(it.text, it);
      if (t.trim()) over.push({ t: "words", text: t, box: { ...b }, size: it.size || 16, align: it.align || "left", top: true, lh: 1.35, ...style(it) });
    } else if (it.kind === "stroke") {
      const [w, o] = PENS[it.tool] || PENS.pen;
      if (/^[MmLlHhVvCcSsQqTtAaZz\d\s.,+-]*$/.test(it.d || "")) over.push({ t: "svg", s: `<path transform="translate(${f(it.x)} ${f(it.y)})" d="${it.d}" fill="none" stroke="${colour(it.color, INKS, INKS.ink)}" stroke-width="${f(Number(it.width) || w)}" stroke-linecap="round" stroke-linejoin="round"${o < 1 ? ` opacity="${o}"` : ""}/>` });
    } else if (it.kind === "image") {
      const href = src(it.src);
      if (href) over.push({ t: "image", ...b, href, fill: whole });
      else if (whole) left.push({ what: `a picture${it.alt ? ` “${String(it.alt).slice(0, 80)}”` : ""}`, why: "its file isn't there" });
    } else if (it.kind === "sticker") {
      over.push({ t: "svg", s: stickerSvg(it.name, it.initial, it.author).replace("<svg ", `<svg x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(b.h)}" `) });
    } else if (it.kind === "video") {
      const poster = it.poster && src(it.poster), r = Math.min(26, b.w / 4, b.h / 4), x = b.x + b.w / 2, y = b.y + b.h / 2;
      over.push({ t: "box", ...b, shape: "sticky", fill: "#0d1220", line: "none", lw: 0, words: null });
      if (poster) over.push({ t: "image", ...b, href: poster });
      over.push({ t: "svg", s: `<circle cx="${f(x)}" cy="${f(y)}" r="${f(r)}" fill="rgba(13,18,32,0.6)" stroke="#ffffff" stroke-width="1.5"/><path d="M${f(x - r * 0.3)} ${f(y - r * 0.45)}V${f(y + r * 0.45)}L${f(x + r * 0.5)} ${f(y)}Z" fill="#ffffff"/>` });
      left.push({ what: "a video", why: "a drawing doesn't play: only its picture is in it" });
    } else if (it.kind === "pagecard") {
      over.push({ t: "box", ...b, shape: "section", fill: "#ffffff", line: "#c3c9d4", lw: 1, words: { text: name(it.target) ?? "Deleted page", box: { x: b.x + 16, y: b.y, w: Math.max(10, b.w - 32), h: b.h }, size: 15, align: "left", lh: 1.3, color: INKS.ink, b: true } });
    } else if (it.kind === "table") {
      // Its cells, as wide and high as the board has them; a word that doesn't fit its cell is cut there too.
      const g = tableGrid(it), rows = Array.isArray(it.rows) ? it.rows : [[""]], head = it.header !== false, wide = g.cols.reduce((a, c) => a + c, 0), high = g.wraps ? g.h : b.h, rowH = g.wraps ? g.rows : rows.map(() => b.h / rows.length);
      let y = b.y, s = `<rect x="${f(b.x)}" y="${f(b.y)}" width="${f(b.w)}" height="${f(high)}" fill="#ffffff"/>`;
      const words = [];
      rows.forEach((row, ri) => {
        let x = b.x;
        g.cols.forEach((cw, c) => {
          const w = (cw / wide) * b.w, h = rowH[ri], bold = head && ri === 0, mine = it.fills?.[`${ri},${c}`];
          s += `<rect x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" fill="${mine ? colour(mine, FILLS, FILLS.white) : bold ? "#e8eaef" : "none"}" stroke="#c3c9d4" stroke-width="1"/>`;
          const all = say(row[c] ?? "").replace(/\s+/g, (x) => (x.includes("\n") ? " " : x));
          if (all.trim()) {
            let t = all;
            if (!g.wraps) while (t.length > 1 && textWidth(t === all ? t : `${t}…`, g.size, bold) > w - 20) t = t.slice(0, -1).trimEnd();
            words.push({ t: "words", text: t === all ? t : `${t}…`, box: { x: x + 10, y, w: Math.max(4, w - 20), h }, size: g.size, align: "left", lh: 1.35, color: INKS.ink, b: bold, one: !g.wraps });
          }
          x += w;
        });
        y += rowH[ri];
      });
      over.push({ t: "svg", s }, ...words);
      extent.push({ x: b.x, y: b.y, w: b.w, h: high });
    }
  }

  const conns = items.filter(([, it]) => it.kind === "connector");
  const spread = spreadSides(conns);
  const solid = [...boxes].filter(([id]) => !["section", "stroke", "text"].includes(board.items[id].kind)).map(([id, b]) => ({ id, ...b }));
  const alone = conns.map(([id, it]) => {
    const side = spread.get(id);
    const c = side ? { ...it, from: { ...it.from, side }, to: { ...it.to, side } } : it;
    return { id, it: c, pts: route(c, boxFor, solid), size: labelSize(c, (k) => board.items[k]) };
  });
  const routes = layConnectors(alone, solid);
  for (const [id, it] of conns) {
    const pts = routes.get(id);
    if (!pts || pts.length < 2 || pts.some((p) => !Number.isFinite(p.x + p.y))) continue;
    extent.push(boundsOfPoints(pts));
    const sw = Number(it.width) || 2, col = it.color === "ink" ? INKS.ink : colour(it.color, INKS, LINE), head = it.head || "end";
    const hl = 9 + sw * 1.5, hw = 8 + sw * 1.5, cut = pts.map((p) => ({ ...p }));
    const trim = (a, z) => { const l = Math.hypot(a.x - z.x, a.y - z.y) || 1, t = Math.min(hl * 0.7, l * 0.5); a.x += (z.x - a.x) / l * t; a.y += (z.y - a.y) / l * t; };
    if (head !== "none") trim(cut[cut.length - 1], cut[cut.length - 2]);
    if (head === "both") trim(cut[0], cut[1]);
    let s = `<path d="${roundedPath(cut)}" fill="none" stroke="${col}" stroke-width="${f(sw)}" stroke-linecap="round" stroke-linejoin="round"${it.dash ? ` stroke-dasharray="${f(sw * 3)} ${f(sw * 2.6)}"` : ""}/>`;
    const tip = (p, q) => { const l = Math.hypot(p.x - q.x, p.y - q.y) || 1, ux = (p.x - q.x) / l, uy = (p.y - q.y) / l, bx = p.x - ux * hl, by = p.y - uy * hl; s += `<path d="M${f(p.x)} ${f(p.y)}L${f(bx - uy * hw / 2)} ${f(by + ux * hw / 2)}L${f(bx + uy * hw / 2)} ${f(by - ux * hw / 2)}Z" fill="${col}"/>`; };
    if (head !== "none") tip(pts[pts.length - 1], pts[pts.length - 2]);
    if (head === "both") tip(pts[0], pts[1]);
    lines.push({ t: "svg", s });
    if (it.label?.trim()) {
      const m = pts.label || midpoint(pts), t = say(it.label).replace(/\n/g, " "), size = labelSize(it, (k) => board.items[k]), w = textWidth(t, size) + size * 0.92, h = size * 1.7;
      const box = { x: m.x - w / 2, y: m.y - h / 2, w, h };
      labels.push({ t: "box", ...box, shape: "label", fill: "#ffffff", line: "none", lw: 0, words: { text: t, box, size, align: "center", lh: 1.3, color: "#3d4660", one: true } });
      extent.push(box);
    }
  }
  const u = union(extent);
  return u ? { left, parts: [...under, ...lines, ...over, ...labels], x: u.x - PAD, y: u.y - PAD, w: Math.ceil(u.w + PAD * 2), h: Math.ceil(u.h + PAD * 2) } : null;
}

// ---------- as one <svg>

const RADIUS = { section: 10, sticky: 3, label: 6, rect: 8 };
function outline(p) {
  const at = `fill="${p.fill}"${p.line && p.line !== "none" ? ` stroke="${p.line}" stroke-width="${p.lw}"` : ""}`;
  if (p.shape in RADIUS) return `<rect x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" rx="${RADIUS[p.shape]}" ${at}/>`;
  const s = shapePath(p.shape, p.w, p.h);
  return `<g transform="translate(${f(p.x)} ${f(p.y)})"><path d="${s.d}" ${at}/>${s.extra ? `<path d="${s.extra}" fill="none" stroke="rgba(31,36,51,0.28)" stroke-width="${p.lw || 1.2}"/>` : ""}</g>`;
}
function wordsSvg(w) {
  const { box, size: s, lh } = w, ls = w.one ? [w.text] : wrap(w.text, box.w, s, w.b);
  const x = w.align === "center" ? box.x + box.w / 2 : w.align === "right" ? box.x + box.w : box.x;
  const y = w.top ? box.y : box.y + (box.h - ls.length * s * lh) / 2;
  const at = `font-size="${f(s)}" fill="${w.color}" text-anchor="${w.align === "center" ? "middle" : w.align === "right" ? "end" : "start"}"${w.b ? ' font-weight="650"' : ""}${w.i ? ' font-style="italic"' : ""}${w.u ? ' text-decoration="underline"' : ""}`;
  // A <text> for each line: not every reader of SVG files places a <tspan>.
  return ls.map((l, i) => (l.trim() ? `<text x="${f(x)}" y="${f(y + (i + 0.5) * s * lh + s * 0.35)}" ${at}>${esc(l)}</text>` : "")).join("");
}

export function boardSvg(board, ids, { src, ground = null, whole = false } = {}) {
  const d = partsOf(board, ids, { src, whole });
  if (!d) return null;
  const one = (p) => {
    if (p.t === "svg") return p.s;
    if (p.t === "words") return wordsSvg(p);
    if (p.t === "image") return `<image x="${f(p.x)}" y="${f(p.y)}" width="${f(p.w)}" height="${f(p.h)}" preserveAspectRatio="xMidYMid ${p.fill ? "slice" : "meet"}" href="${esc(p.href)}"/>`;
    const s = outline(p) + (p.words ? wordsSvg(p.words) : "");
    return p.rot ? `<g transform="rotate(${f(p.rot)} ${f(p.x + p.w / 2)} ${f(p.y + p.h / 2)})">${s}</g>` : s;
  };
  const back = ground ? `<rect x="${f(d.x)}" y="${f(d.y)}" width="${d.w}" height="${d.h}" rx="12" fill="${ground}"/>` : "";
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${d.w}" height="${d.h}" viewBox="${f(d.x)} ${f(d.y)} ${d.w} ${d.h}" font-family="${FONT}">${back}${d.parts.map(one).join("")}</svg>`, w: d.w, h: d.h, left: d.left };
}

// ---------- as elements on a slide

const DIV = { rect: "border-radius: 10px", pill: "border-radius: 999px", ellipse: "border-radius: 50%", section: "border-radius: 14px", sticky: "border-radius: 4px", label: "border-radius: 8px" };
export function boardHtml(board, ids, { src, w, h, most = 2.2 } = {}) {
  const d = partsOf(board, ids, { src });
  if (!d) return null;
  const x0 = d.x + PAD, y0 = d.y + PAD, bw = d.w - 2 * PAD, bh = d.h - 2 * PAD;
  const k = Math.min(w / bw, h / bh, most);
  const px = (n) => `${Math.round(n * k)}px`;
  const place = (b) => `position: absolute; left: ${px(b.x - x0)}; top: ${px(b.y - y0)}; width: ${px(b.w)}; height: ${px(b.h)}`;
  const type = (t) => `font-size: ${Math.max(1, Math.floor(t.size * k * 10) / 10)}px; line-height: ${t.lh}; color: ${t.color}; text-align: ${t.align}${t.b ? "; font-weight: 650" : ""}${t.i ? "; font-style: italic" : ""}${t.u ? "; text-decoration: underline" : ""}`;
  const br = (t) => esc(t).replace(/\n/g, "<br>");
  // Outlines a <div> can't draw go in the <svg> under everything, with the arrows.
  const svg = d.parts.filter((p) => p.t === "svg" || (p.t === "box" && !(p.shape in DIV))).map((p) => (p.t === "svg" ? p.s : outline(p))).join("");
  const out = [];
  const back = [];
  for (const p of d.parts) {
    if (p.t === "image") out.push(`<img src="${esc(p.href)}" alt="" style="${place(p)}; object-fit: contain;">`);
    else if (p.t === "words") out.push(`<p style="position: absolute; left: ${px(p.box.x - x0)}; top: ${px(p.box.y - y0)}; width: ${px(p.box.w + 4)}; ${type(p)};">${br(p.text)}</p>`);
    else if (p.t === "box") {
      const t = p.words, drawn = p.shape in DIV;
      if (!drawn && !t) continue;
      const pad = t ? `padding: ${px(t.box.y - p.y)} ${px(Math.max(0, p.x + p.w - t.box.x - t.box.w))} ${px(Math.max(0, p.y + p.h - t.box.y - t.box.h))} ${px(t.box.x - p.x)}; display: flex; flex-direction: column; justify-content: ${t.top ? "flex-start" : "center"}; ${type(t)}${t.one ? "; white-space: nowrap" : ""}` : "";
      const look = drawn ? `${DIV[p.shape]}; background: ${p.fill === "none" ? "transparent" : p.fill}${p.line && p.line !== "none" ? `; border: ${Math.max(1, Math.round(p.lw * k))}px solid ${p.line}` : ""}` : "";
      (p.shape === "section" ? back : out).push(`<div style="${[place(p), "box-sizing: border-box", look, pad, p.rot ? `transform: rotate(${f(p.rot)}deg)` : ""].filter(Boolean).join("; ")};">${t ? br(t.text) : ""}</div>`);
    }
  }
  const W = Math.round(bw * k), H = Math.round(bh * k);
  const art = svg ? [`<svg width="${W}" height="${H}" viewBox="${f(x0)} ${f(y0)} ${f(bw)} ${f(bh)}" aria-hidden="true" style="position: absolute; left: 0; top: 0; overflow: visible;">${svg}</svg>`] : [];
  const sizes = d.parts.map((p) => (p.t === "box" ? p.words?.size : p.t === "words" ? p.size : null)).filter(Boolean);
  return { html: `<div style="position: relative; flex: none; margin: auto; width: ${W}px; height: ${H}px;">\n${[...back, ...art, ...out].map((x) => "  " + x).join("\n")}\n</div>`, w: W, h: H, smallest: sizes.length ? Math.min(...sizes) * k : 99 };
}
