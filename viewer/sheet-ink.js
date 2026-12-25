// OpenRender sheets: letters and lines that can be read on a dark page. A workbook's own colours are picked for white
// paper: its light fills stay as they are, so what has no colour of its own on them is written dark; its dark blue and
// black, which would vanish on the dark page, get lighter in their own hue. What is stored doesn't change, nor what a
// light page, print or Excel shows. No DOM, no Node.
//
//   inkOn(color, own, fill, bg) -> the colour to write with on a dark page: color, a cell's or a rule's (null without one);
//                                  own, what the page writes with then; fill, the cell's (null without one); bg, the page's
//   lineOn(color, bg)           -> the same for a border
//   hexOf(color)                -> #rrggbb for a colour written any way people do: yellow, "light green", #ff0, rgb(255, 0, 0),
//                                  hsl(120 50% 50%); one that lets through is as it looks on white. null: no colour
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
// The names a colour has in every browser.
const NAMES = new Map(`aliceblue:f0f8ff antiquewhite:faebd7 aqua:00ffff aquamarine:7fffd4 azure:f0ffff beige:f5f5dc bisque:ffe4c4 black:000000 blanchedalmond:ffebcd
blue:0000ff blueviolet:8a2be2 brown:a52a2a burlywood:deb887 cadetblue:5f9ea0 chartreuse:7fff00 chocolate:d2691e coral:ff7f50 cornflowerblue:6495ed
cornsilk:fff8dc crimson:dc143c cyan:00ffff darkblue:00008b darkcyan:008b8b darkgoldenrod:b8860b darkgray:a9a9a9 darkgreen:006400 darkgrey:a9a9a9
darkkhaki:bdb76b darkmagenta:8b008b darkolivegreen:556b2f darkorange:ff8c00 darkorchid:9932cc darkred:8b0000 darksalmon:e9967a darkseagreen:8fbc8f
darkslateblue:483d8b darkslategray:2f4f4f darkslategrey:2f4f4f darkturquoise:00ced1 darkviolet:9400d3 deeppink:ff1493 deepskyblue:00bfff
dimgray:696969 dimgrey:696969 dodgerblue:1e90ff firebrick:b22222 floralwhite:fffaf0 forestgreen:228b22 fuchsia:ff00ff gainsboro:dcdcdc
ghostwhite:f8f8ff gold:ffd700 goldenrod:daa520 gray:808080 green:008000 greenyellow:adff2f grey:808080 honeydew:f0fff0 hotpink:ff69b4 indianred:cd5c5c
indigo:4b0082 ivory:fffff0 khaki:f0e68c lavender:e6e6fa lavenderblush:fff0f5 lawngreen:7cfc00 lemonchiffon:fffacd lightblue:add8e6 lightcoral:f08080
lightcyan:e0ffff lightgoldenrodyellow:fafad2 lightgray:d3d3d3 lightgreen:90ee90 lightgrey:d3d3d3 lightpink:ffb6c1 lightsalmon:ffa07a
lightseagreen:20b2aa lightskyblue:87cefa lightslategray:778899 lightslategrey:778899 lightsteelblue:b0c4de lightyellow:ffffe0 lime:00ff00
limegreen:32cd32 linen:faf0e6 magenta:ff00ff maroon:800000 mediumaquamarine:66cdaa mediumblue:0000cd mediumorchid:ba55d3 mediumpurple:9370db
mediumseagreen:3cb371 mediumslateblue:7b68ee mediumspringgreen:00fa9a mediumturquoise:48d1cc mediumvioletred:c71585 midnightblue:191970
mintcream:f5fffa mistyrose:ffe4e1 moccasin:ffe4b5 navajowhite:ffdead navy:000080 oldlace:fdf5e6 olive:808000 olivedrab:6b8e23 orange:ffa500
orangered:ff4500 orchid:da70d6 palegoldenrod:eee8aa palegreen:98fb98 paleturquoise:afeeee palevioletred:db7093 papayawhip:ffefd5 peachpuff:ffdab9
peru:cd853f pink:ffc0cb plum:dda0dd powderblue:b0e0e6 purple:800080 rebeccapurple:663399 red:ff0000 rosybrown:bc8f8f royalblue:4169e1
saddlebrown:8b4513 salmon:fa8072 sandybrown:f4a460 seagreen:2e8b57 seashell:fff5ee sienna:a0522d silver:c0c0c0 skyblue:87ceeb slateblue:6a5acd
slategray:708090 slategrey:708090 snow:fffafa springgreen:00ff7f steelblue:4682b4 tan:d2b48c teal:008080 thistle:d8bfd8 tomato:ff6347 turquoise:40e0d0
violet:ee82ee wheat:f5deb3 white:ffffff whitesmoke:f5f5f5 yellow:ffff00 yellowgreen:9acd32`.split(/\s/).map((x) => x.split(":")));
const two = (x) => Math.max(0, Math.min(255, Math.round(x))).toString(16).padStart(2, "0");
export function hexOf(c) {
  const t = String(c ?? "").trim().toLowerCase(), name = NAMES.get(t.replace(/[\s_-]+/g, "").replace("grey", "gray")) || NAMES.get(t);
  if (name) return `#${name}`;
  const put = (rgb, a = 1) => (rgb.every(Number.isFinite) && Number.isFinite(a) ? `#${rgb.map((x) => two(255 + (Math.max(0, Math.min(255, x)) - 255) * Math.max(0, Math.min(1, a)))).join("")}` : null);
  let m = /^#?([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.exec(t);
  if (m) { const h = m[1].length < 5 ? [...m[1]].map((x) => x + x).join("") : m[1], at = (i) => parseInt(h.slice(i, i + 2), 16); return put([at(0), at(2), at(4)], h.length > 6 ? at(6) / 255 : 1); }
  if (!(m = /^(rgb|hsl)a?\(([^()]*)\)$/.exec(t))) return null;
  const parts = m[2].trim().split(/\s*[,/]\s*|\s+/), num = (s, of) => (/^[+-]?(\d+\.?\d*|\.\d+)%$/.test(s) ? (parseFloat(s) / 100) * of : /^[+-]?(\d+\.?\d*|\.\d+)(deg)?$/.test(s) ? parseFloat(s) : NaN);
  if (parts.length < 3 || parts.length > 4) return null;
  const a = parts[3] == null ? 1 : num(parts[3], 1);
  if (m[1] === "rgb") return put(parts.slice(0, 3).map((s) => num(s, 255)), a);
  const h = num(parts[0], 360), s = Math.min(1, num(parts[1], 1)), l = Math.min(1, num(parts[2], 1)), f = (n) => { const k = (((n + h / 30) % 12) + 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return parts.slice(1, 3).every((x) => x.endsWith("%")) ? put([f(0), f(8), f(4)], a) : null;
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
