// OpenRender canvas notes: how each kind of note is drawn, and its size on the canvas. Used by the design
// canvas (design.js) and by the editor (edit.js) for drafts and hit tests.
//
// A note is one of:
//   sticky   {x, y, w, text, size, fill?, bold?, italic?, color?}       no kind; fill names a colour, none is yellow
//   text     {kind: "title1", x, y, text, size?, bold?, italic?, color?, maxW?, w?}   bold unless bold is false
//   arrow    {kind: "arrow", x, y, x2, y2, css: {"stroke-width", stroke?}}  from (x, y) to the head at (x2, y2)
//   line     {kind: "line", ...as arrow, no head}
//   pen      {kind: "pen", x, y, w?, h?, d, css: {stroke?, "stroke-width"}}  d is relative to (x, y); 2 px ink by default
//   rect     {kind: "rect", x, y, w, h, fill?, css: {stroke, "stroke-width"}}   fill: a sticky colour name or CSS
//            maybe with a label: {text, size?, bold?, italic?, ink?}, ink its colour (else dark or white, by the fill)
//   oval     {kind: "oval", ...as rect}
//   picture  {kind: "image", x, y, w, h, src: "assets/<name>", alt?, radius?}   the file is in the design's assets
// Any note may be locked: true, and one with behind: true lies behind the artboards.

// Sticky colours, as pulled canvases draw them. A sticky without a fill is yellow.
export const FILL = {
  yellow: "#fef2a2", gray: "#d6d6d0", red: "#f2c6c0", orange: "#fad8ba", green: "#d0e4c8",
  teal: "#cce0dc", blue: "#c8daf4", purple: "#dcccf0", pink: "#f6c8de",
};
export const FILL_NAMES = Object.keys(FILL);
// A sticky's colour: one of FILL by name, or its own as #rrggbb.
export const stickyFill = (fill) => FILL[fill] || (/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(String(fill || "")) ? fill : FILL.yellow);
export const TITLE_SIZE = 75;          // a text without a size
export const SHAPE_FILL = "#e4e7ee";   // a rect or oval without a fill
export const PEN_STROKE = "var(--pen-ink)";   // a pen stroke without a colour: thin, in the ink colour
export const PEN_WIDTH = 2;            // ...and without a width
export const LINE_WIDTH = 4;           // an arrow or line without a stroke width

const num = (v, d) => (Number.isFinite(Number(v)) && v !== "" && v != null ? Number(v) : d);
export const kindOf = (n) => n?.kind || "sticky";
export const strokeWidth = (n, d) => parseFloat((n.css || {})["stroke-width"]) || d;

export const isBox = (n) => n?.kind === "rect" || n?.kind === "oval";
export const LABEL_SIZE = 20;          // a shape's label without a size
export const LABEL_PAD = 10;

// Where a note is in the stack: over every artboard, or behind them all (behind). i: its place among the notes.
export const noteZ = (n, i) => String((n.behind ? -100000 : 100000) + i);

// The label's colour on a fill: white on a dark one, the canvas's own on none, else dark.
export function inkOn(fill) {
  if (fill === "transparent") return "var(--canvas-title)";
  const m = /^#([0-9a-f]{3,8})$/i.exec(String(fill).trim())?.[1];
  if (!m) return "var(--note-ink)";
  const h = m.length < 6 ? [...m].map((c) => c + c).join("") : m;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 < 140 ? "#ffffff" : "var(--note-ink)";
}
// A rect's or an oval's look, without its words.
export function boxStyle(n) {
  const css = n.css || {}, sw = parseFloat(css["stroke-width"]), fill = n.fill ?? n.color;
  return {
    background: FILL[fill] || fill || SHAPE_FILL,
    borderRadius: n.kind === "oval" ? "50%" : (Number(n.radius) || 0) + "px",
    border: css.stroke || sw ? `${sw || 2}px solid ${css.stroke || "var(--canvas-arrow)"}` : "0",
  };
}

// The canvas's own measure of a sticky at a text size: line height, padding left and right, top and bottom.
export function stickyBox(size) {
  return [Math.min(1.45, Math.max(1.1, 1.45 - (size - 14) * 0.006)), Math.round(12 + (size - 14) * 0.2),
    Math.round(10 + (size - 14) * 0.11)];
}

export function place(el, x, y, w, h) {
  el.style.left = x + "px";
  el.style.top = y + "px";
  if (w != null) el.style.width = w + "px";
  if (h != null) el.style.height = h + "px";
}

// The text styles a sticky or a text note uses; the editor's text field takes the same ones.
export function textStyle(n) {
  const kind = kindOf(n);
  if (kind === "sticky") {
    const size = num(n.size, 20);
    const [lh, px, py] = stickyBox(size);
    return {
      fontSize: size + "px", lineHeight: String(lh), padding: `${py}px ${px}px`, background: stickyFill(n.fill),
      fontWeight: n.bold ? "600" : "400", fontStyle: n.italic ? "italic" : "normal", color: n.color || (FILL[n.fill] ? "" : inkOn(stickyFill(n.fill))),
    };
  }
  if (isBox(n)) {
    const fill = n.fill ?? n.color;
    return {
      fontSize: num(n.size, LABEL_SIZE) + "px", lineHeight: "1.3", fontWeight: n.bold ? "600" : "400", fontStyle: n.italic ? "italic" : "normal",
      textAlign: "center", color: n.ink || inkOn(FILL[fill] || fill || SHAPE_FILL),
    };
  }
  return {
    fontSize: num(n.size, TITLE_SIZE) + "px", fontWeight: n.bold === false ? "400" : "700",
    fontStyle: n.italic ? "italic" : "normal", color: n.color || "",
  };
}

// urlOf(src): where a picture's file is served (design.js); left out, the src is the address.
export function drawNote(id, n, urlOf = (src) => src) {
  const kind = kindOf(n);
  if (kind === "sticky") {
    if (!n.text) return null;
    const el = document.createElement("div");
    el.className = "note-sticky";
    place(el, n.x, n.y, num(n.w, 240));
    Object.assign(el.style, textStyle(n));
    fillText(el, String(n.text));
    return el;
  }
  if (kind === "title1") {
    const el = document.createElement("div");
    el.className = "note-title";
    // A text is as wide as its words, up to maxW. Its w does not wrap it.
    place(el, n.x, n.y);
    Object.assign(el.style, textStyle(n));
    el.style.width = "max-content";
    if (n.maxW) el.style.maxWidth = n.maxW + "px";
    el.textContent = n.text || "";
    return el;
  }
  if (kind === "arrow" || kind === "line") return drawArrow(n, kind === "arrow");
  if (kind === "pen" && n.d) {
    const svg = svgEl("svg", { class: "note-shape", width: 1, height: 1 });
    place(svg, n.x, n.y);
    const css = n.css || {};
    const p = svgEl("path", { d: n.d, fill: "none", "stroke-width": strokeWidth(n, PEN_WIDTH), "stroke-linecap": "round", "stroke-linejoin": "round" });
    p.style.stroke = css.stroke || n.color || PEN_STROKE;   // a style, so the default can be a theme colour
    svg.append(p);
    return svg;
  }
  if (isBox(n) && Number(n.w) > 0 && Number(n.h) > 0) {
    const el = document.createElement("div");
    el.className = "note-box";
    place(el, n.x, n.y, Number(n.w), Number(n.h));
    Object.assign(el.style, boxStyle(n));
    if (n.text) {
      Object.assign(el.style, textStyle(n), {
        boxSizing: "border-box", display: "grid", alignContent: "safe center", overflow: "hidden", padding: LABEL_PAD + "px",
        whiteSpace: "pre-wrap", overflowWrap: "break-word", fontFamily: "var(--note-font, var(--sans))",
      });
      el.textContent = String(n.text);
    }
    return el;
  }
  if (kind === "image" && Number(n.w) > 0 && Number(n.h) > 0) {
    const el = document.createElement("img");
    el.className = "note-picture";
    place(el, n.x, n.y, Number(n.w), Number(n.h));
    el.alt = n.alt || "";
    el.draggable = false;
    el.decoding = "sync";          // there in an export's picture
    el.style.objectFit = "cover";
    el.style.borderRadius = (Number(n.radius) || 0) + "px";
    el.onerror = () => el.classList.add("gone");
    el.src = urlOf(n.src || "");
    return el;
  }
  if (id) console.info("[openrender] a note of kind %s is not drawn yet: %s", kind, id);
  return null;
}

// A sticky's text: lines that start with "• " are a list with a hanging indent; every other line is a line
// of its own, an empty one included (so the blank line before a list stays).
export function fillText(el, text) {
  let list = null;
  for (const line of text.split("\n")) {
    const bullet = line.match(/^\s*•\s+(.*)$/);
    if (bullet) {
      if (!list) { list = document.createElement("ul"); el.append(list); }
      const li = document.createElement("li");
      li.textContent = bullet[1];
      list.append(li);
    } else {
      list = null;
      const p = document.createElement("div");
      p.className = "p";
      p.textContent = line || "​";
      el.append(p);
    }
  }
}

// An arrow: a straight shaft and a filled head whose tip is at (x2, y2).
export function drawArrow(n, head) {
  const sw = strokeWidth(n, LINE_WIDTH);
  const color = (n.css || {}).stroke || n.color || "var(--canvas-arrow)";
  const { x, y } = n, x2 = n.x2 ?? n.x, y2 = n.y2 ?? n.y;
  const len = Math.hypot(x2 - x, y2 - y) || 1;
  const ux = (x2 - x) / len, uy = (y2 - y) / len;
  const hl = head ? Math.min(len * 0.6, Math.max(12, sw * 3.9)) : 0;   // head length
  const hw = head ? Math.max(12, sw * 3.9) : 0;                         // head width
  const pad = Math.max(sw, hw) + 2;
  const x0 = Math.min(x, x2) - pad, y0 = Math.min(y, y2) - pad;
  const svg = svgEl("svg", {
    class: "note-shape", width: Math.abs(x2 - x) + 2 * pad, height: Math.abs(y2 - y) + 2 * pad,
  });
  place(svg, x0, y0);
  const bx = x2 - ux * hl, by = y2 - uy * hl;                          // where the head starts
  svg.append(svgEl("line", {
    x1: x - x0, y1: y - y0, x2: (head ? bx + ux * 1 : x2) - x0, y2: (head ? by + uy * 1 : y2) - y0,
    stroke: color, "stroke-width": sw, "stroke-linecap": "round",
  }));
  if (head) {
    const px = -uy * hw / 2, py = ux * hw / 2;
    svg.append(svgEl("polygon", {
      points: [[x2, y2], [bx + px, by + py], [bx - px, by - py]].map(([a, b]) => `${a - x0},${b - y0}`).join(" "),
      fill: color,
    }));
  }
  return svg;
}

export function svgEl(tag, attrs) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

// The points of a pen path written as M/L pairs (what the pen tool writes, and pulled canvases too).
export function penPoints(d) {
  const nums = String(d).match(/-?\d*\.?\d+(?:e-?\d+)?/gi)?.map(Number) || [];
  const pts = [];
  for (let i = 0; i + 1 < nums.length; i += 2) pts.push([nums[i], nums[i + 1]]);
  return pts;
}

// A note's box on the canvas, in canvas pixels. el is its drawn element, for the kinds whose size is their text.
export function noteBox(n, el) {
  const kind = kindOf(n);
  if (kind === "arrow" || kind === "line") {
    const x2 = n.x2 ?? n.x, y2 = n.y2 ?? n.y;
    return { x: Math.min(n.x, x2), y: Math.min(n.y, y2), w: Math.abs(x2 - n.x), h: Math.abs(y2 - n.y) };
  }
  if (kind === "rect" || kind === "oval" || kind === "image") return { x: n.x, y: n.y, w: num(n.w, 0), h: num(n.h, 0) };
  if (kind === "pen") {
    if (Number(n.w) > 0 || Number(n.h) > 0) return { x: n.x, y: n.y, w: num(n.w, 0), h: num(n.h, 0) };
    const pts = penPoints(n.d);
    if (!pts.length) return { x: n.x, y: n.y, w: 0, h: 0 };
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    return { x: n.x + Math.min(...xs), y: n.y + Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
  }
  if (kind === "sticky") return { x: n.x, y: n.y, w: num(n.w, 240), h: el ? el.offsetHeight : num(n.size, 20) * 2 };
  return { x: n.x, y: n.y, w: el ? el.offsetWidth : 100, h: el ? el.offsetHeight : num(n.size, TITLE_SIZE) * 1.2 };
}
