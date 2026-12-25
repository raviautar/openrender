// OpenRender sheets: letters and lines that can be read on a dark page. A workbook's own colours are picked for white
// paper: its light fills stay as they are, so what has no colour of its own on them is written dark; its dark blue and
// black, which would vanish on the dark page, get lighter in their own hue. What is stored doesn't change, nor what a
// light page, print or Excel shows. No DOM, no Node.
//
//   inkOn(color, own, fill, bg) -> the colour to write with on a dark page: color, a cell's or a rule's (null without one);
//                                  own, what the page writes with then; fill, the cell's (null without one); bg, the page's
//   lineOn(color, bg)           -> the same for a border
const DARK = "#1b2333", LIGHT = "#f1f4fb";
const seen = new Map();

export function rgbOf(c) {
  const t = String(c || "").trim();
  let m = /^#?([0-9a-f]{3})$/i.exec(t);
  if (m) return [...m[1]].map((x) => parseInt(x + x, 16));
  if ((m = /^#?([0-9a-f]{6})(?:[0-9a-f]{2})?$/i.exec(t))) return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
  if ((m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(t))) return m.slice(1, 4).map(Number);
  return null;
}
const lum = (c) => { const [r, g, b] = c.map((x) => { const v = x / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
export function contrast(a, b) {
  const x = rgbOf(a), y = rgbOf(b);
  if (!x || !y) return 21;      // a name we can't read is left alone
  const [hi, lo] = [lum(x), lum(y)].sort((p, q) => q - p);
  return (hi + 0.05) / (lo + 0.05);
}
// the same hue, lighter until it stands out this much
function lighter(color, bg, least) {
  const key = `${color} ${bg} ${least}`;
  if (seen.has(key)) return seen.get(key);
  let out = color;
  if (contrast(color, bg) < least) {
    const c = rgbOf(color);
    for (let k = 1; k <= 20; k++) { out = `rgb(${c.map((x) => Math.round(x + ((255 - x) * k) / 20)).join(",")})`; if (contrast(out, bg) >= least) break; }
  }
  if (seen.size > 2000) seen.clear();
  seen.set(key, out);
  return out;
}

export function inkOn(color, own, fill, bg) {
  if (fill) {
    // on a fill, a colour somebody chose is read as on paper; the page's own only when it can be read there
    if (color) return color;
    return contrast(own, fill) >= 4 ? own : contrast(DARK, fill) >= contrast(LIGHT, fill) ? DARK : LIGHT;
  }
  return color ? lighter(color, bg, 4.5) : own;
}
export const lineOn = (color, bg) => lighter(color, bg, 2.5);
