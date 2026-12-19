// OpenRender: what things look like in a PowerPoint file, as CSS: the theme's colours and fonts, colours with their changes
// (lighter, darker, see-through), fills, gradients, lines, shadows. Used by lib/pptx-read.mjs. No dependencies.
//
// Everything from the file that ends up in a style goes through a function here that can only answer a number, a colour of
// its own making, a font name of letters and digits, or the name of a picture this import kept itself.

import { kid, kids } from "./xml-read.mjs";

export const num = (v, d = 0) => { const n = Number(v); return v != null && v !== "" && Number.isFinite(n) ? n : d; };
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
// 12.3456 -> "12.35", 12 -> "12"
export const r2 = (v) => String(Math.round(clamp(Number.isFinite(v) ? v : 0, -1e6, 1e6) * 100) / 100 || 0);
export const px = (v) => `${r2(v)}px`;
export const on = (v) => v === "1" || v === "true" || v === "on";
// What one of our own lists has for a word out of the file: never what every object has (constructor, __proto__).
export const listed = (list, k) => (Object.hasOwn(list, k ?? "") ? list[k] : undefined);
// A share written 50000 (of 100000) or 50%.
export const share = (v, d = 0) => (v == null ? d : /%$/.test(v) ? num(v.slice(0, -1), d * 100) / 100 : num(v, d * 100000) / 100000);

// ---------- colours: {r, g, b, a, key?}; key: the theme colour it is, when nothing was done to it

const PRESET = { black: "000000", white: "ffffff", red: "ff0000", green: "008000", blue: "0000ff", yellow: "ffff00", cyan: "00ffff", aqua: "00ffff", magenta: "ff00ff", fuchsia: "ff00ff",
  gray: "808080", grey: "808080", dkGray: "a9a9a9", ltGray: "d3d3d3", darkGray: "a9a9a9", lightGray: "d3d3d3", silver: "c0c0c0", orange: "ffa500", purple: "800080", brown: "a52a2a", pink: "ffc0cb",
  navy: "000080", teal: "008080", maroon: "800000", olive: "808000", lime: "00ff00", gold: "ffd700", indigo: "4b0082", violet: "ee82ee", tan: "d2b48c", beige: "f5f5dc", ivory: "fffff0",
  coral: "ff7f50", salmon: "fa8072", khaki: "f0e68c", crimson: "dc143c", turquoise: "40e0d0", darkBlue: "00008b", dkBlue: "00008b", darkGreen: "006400", dkGreen: "006400", darkRed: "8b0000", dkRed: "8b0000",
  lightBlue: "add8e6", ltBlue: "add8e6", lightGreen: "90ee90", ltGreen: "90ee90", steelBlue: "4682b4", royalBlue: "4169e1", skyBlue: "87ceeb", slateGray: "708090", tomato: "ff6347", whiteSmoke: "f5f5f5" };
const SYSTEM = { windowText: "000000", window: "ffffff", btnFace: "f0f0f0", btnText: "000000", highlight: "0078d7", highlightText: "ffffff", grayText: "6d6d6d" };

const fromHex = (h) => (/^[0-9a-fA-F]{6}$/.test(h || "") ? { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: 1 } : null);
const lin = (v) => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
const gam = (v) => 255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055, 0, 1);
function hsl({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const hi = Math.max(r, g, b), lo = Math.min(r, g, b), l = (hi + lo) / 2, d = hi - lo;
  if (!d) return [0, 0, l];
  const h = hi === r ? ((g - b) / d + (g < b ? 6 : 0)) / 6 : hi === g ? ((b - r) / d + 2) / 6 : ((r - g) / d + 4) / 6;
  return [h, l > 0.5 ? d / (2 - hi - lo) : d / (hi + lo), l];
}
function rgb([h, s, l]) {
  h = ((h % 1) + 1) % 1; s = clamp(s, 0, 1); l = clamp(l, 0, 1);
  const f = (n) => { const k = (n + h * 12) % 12; return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
  return { r: f(0), g: f(8), b: f(4) };
}
const KINDS = new Set(["a:srgbClr", "a:schemeClr", "a:sysClr", "a:prstClr", "a:hslClr", "a:scrgbClr"]);

// The colour in a node that holds one (a:solidFill, a:gs, a:fontRef), or null. look: {scheme, map}; ph: the colour a theme's
// style is filled in with.
export function colourIn(node, look, ph = null) {
  const c = node?.c.find((k) => KINDS.has(k.n));
  return c ? colourOf(c, look, ph) : null;
}
function colourOf(c, look, ph) {
  let v = null, key = null;
  if (c.n === "a:srgbClr") v = fromHex(c.a.val);
  else if (c.n === "a:sysClr") v = fromHex(c.a.lastClr) || fromHex(listed(SYSTEM, c.a.val) || "000000");
  else if (c.n === "a:prstClr") v = fromHex(listed(PRESET, c.a.val) || listed(PRESET, String(c.a.val).replace(/^(dk|lt|med)/, (m) => ({ dk: "dark", lt: "light", med: "" }[m]))) || "808080");
  else if (c.n === "a:scrgbClr") v = { r: gam(share(c.a.r)), g: gam(share(c.a.g)), b: gam(share(c.a.b)), a: 1 };
  else if (c.n === "a:hslClr") v = { ...rgb([num(c.a.hue) / 21600000, share(c.a.sat), share(c.a.lum)]), a: 1 };
  else if (c.a.val === "phClr") { v = ph ? { ...ph } : { r: 0, g: 0, b: 0, a: 1 }; key = ph?.key || null; }
  else { key = look.map.get(c.a.val) || c.a.val; v = look.scheme.get(key); v = v ? { ...v } : null; }
  if (!v) return null;
  const was = key;
  for (const t of c.c.slice(0, 40)) {
    const x = share(t.a.val, 1);
    if (t.n === "a:alpha") { v.a = clamp(x, 0, 1); continue; }
    if (t.n === "a:alphaMod") { v.a = clamp(v.a * x, 0, 1); continue; }
    if (t.n === "a:alphaOff") { v.a = clamp(v.a + x, 0, 1); continue; }
    key = null;
    const set = (fn) => { const h = hsl(v); fn(h); Object.assign(v, rgb(h)); };
    switch (t.n) {
      case "a:lumMod": set((h) => { h[2] *= x; }); break;
      case "a:lumOff": set((h) => { h[2] += x; }); break;
      case "a:lum": set((h) => { h[2] = x; }); break;
      case "a:satMod": set((h) => { h[1] *= x; }); break;
      case "a:satOff": set((h) => { h[1] += x; }); break;
      case "a:sat": set((h) => { h[1] = x; }); break;
      case "a:hueMod": set((h) => { h[0] *= x; }); break;
      case "a:hueOff": set((h) => { h[0] += num(t.a.val) / 21600000; }); break;
      case "a:shade": for (const k of ["r", "g", "b"]) v[k] = gam(lin(v[k]) * x); break;
      case "a:tint": for (const k of ["r", "g", "b"]) v[k] = gam(1 - (1 - lin(v[k])) * x); break;
      case "a:gray": { const g = 0.2126 * lin(v.r) + 0.7152 * lin(v.g) + 0.0722 * lin(v.b); v.r = v.g = v.b = gam(g); break; }
      case "a:inv": for (const k of ["r", "g", "b"]) v[k] = gam(1 - lin(v[k])); break;
      case "a:comp": set((h) => { h[0] += 0.5; }); break;
      default: key = was;
    }
  }
  return { ...v, key };
}
const h2 = (v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, "0");
export const hex = (c) => `#${h2(c.r)}${h2(c.g)}${h2(c.b)}`;
export const luma = (c) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
// As CSS: one of the deck's own colours by name where it is one (so the theme still changes it), else itself.
const VAR = { dk1: "--ink", lt1: "--paper", dk2: "--ink-2", lt2: "--soft", accent1: "--accent", accent2: "--accent-2", accent3: "--accent-3", accent4: "--accent-4", accent5: "--accent-5", accent6: "--accent-6", hlink: "--link" };
export const varOf = (key) => listed(VAR, key) || null;
export function css(c, vars = null) {
  if (!c) return "transparent";
  if (c.a < 0.999) return c.a <= 0.001 ? "transparent" : `rgba(${Math.round(clamp(c.r, 0, 255))}, ${Math.round(clamp(c.g, 0, 255))}, ${Math.round(clamp(c.b, 0, 255))}, ${r2(c.a)})`;
  const h = hex(c);
  const name = varOf(c.key);
  return name && vars?.get(name) === h ? `var(${name})` : !c.key && vars?.named?.has(h) ? `var(${vars.named.get(h)})` : h;
}

// ---------- the theme: {scheme: Map(key -> colour), fonts: {major, minor}, fills, bgFills, lines, effects}

export function themeOf(root) {
  const el = kid(root, "a:themeElements"), scheme = new Map();
  for (const c of kid(el, "a:clrScheme")?.c || []) {
    const v = colourIn(c, { scheme: new Map(), map: new Map() });
    if (v) scheme.set(c.n.slice(2), { ...v, key: c.n.slice(2) });
  }
  const f = kid(el, "a:fontScheme"), face = (n) => kid(f, n, "a:latin")?.a.typeface || "";
  const fmt = kid(el, "a:fmtScheme"), list = (n) => kid(fmt, n)?.c || [];
  return { scheme, fonts: { major: fontName(face("a:majorFont")) || "Arial", minor: fontName(face("a:minorFont")) || "Arial" },
    fills: list("a:fillStyleLst"), bgFills: list("a:bgFillStyleLst"), lines: list("a:lnStyleLst"), effects: list("a:effectStyleLst") };
}
export const emptyTheme = () => ({ scheme: new Map([["dk1", "000000"], ["lt1", "ffffff"], ["dk2", "44546a"], ["lt2", "e7e6e6"], ["accent1", "4472c4"], ["accent2", "ed7d31"], ["accent3", "a5a5a5"], ["accent4", "ffc000"], ["accent5", "5b9bd5"], ["accent6", "70ad47"], ["hlink", "0563c1"], ["folHlink", "954f72"]]
  .map(([k, v]) => [k, { ...fromHex(v), key: k }])), fonts: { major: "Arial", minor: "Arial" }, fills: [], bgFills: [], lines: [], effects: [] });
// bg1, tx1 and the like, to the theme's own names.
export function mapOf(node) {
  const m = new Map([["tx1", "dk1"], ["bg1", "lt1"], ["tx2", "dk2"], ["bg2", "lt2"]]);
  for (const [k, v] of Object.entries(node?.a || {})) if (/^\w{2,9}$/.test(k) && /^\w{2,9}$/.test(v)) m.set(k, v);
  return m;
}

// ---------- fonts

// Letters, digits, spaces and a few signs: nothing that could end a style.
export const fontName = (s) => String(s || "").slice(0, 200).replace(/[^\p{L}\p{N} ._&-]+/gu, "").replace(/\s+/g, " ").trim().slice(0, 60);
const MONO = /mono|courier|consol|menlo|lucida console|typewriter/i;
const SERIF = /times|georgia|garamond|cambria|palatino|baskerville|didot|bodoni|century(?! gothic)|bookman|book antiqua|constantia|rockwell|serif|merriweather|playfair|lora|slab|caslon|minion|sitka|perpetua|goudy|song|ming|mincho/i;
// How wide each is next to the font that stands in for it, for a computer without it: the stand-in is drawn that much narrower
// or wider, so lines break about where they did.
const SIZED = { Calibri: ["Arial", 91], "Calibri Light": ["Arial", 90], Carlito: ["Arial", 91], Aptos: ["Arial", 98], "Aptos Display": ["Arial", 94], Corbel: ["Arial", 93], Candara: ["Arial", 94], "Segoe UI": ["Arial", 98], "Segoe UI Light": ["Arial", 94],
  "Segoe UI Semibold": ["Arial", 103], "Gill Sans MT": ["Arial", 91], "Tw Cen MT": ["Arial", 84], "Century Gothic": ["Arial", 108], "Franklin Gothic Book": ["Arial", 94], "Franklin Gothic Medium": ["Arial", 97], Cambria: ["Georgia", 93], Constantia: ["Georgia", 94], Garamond: ["Georgia", 82], "Book Antiqua": ["Georgia", 99] };
export const standIn = (f) => (Object.hasOwn(SIZED, f) ? SIZED[f] : null);
// Families Google Fonts has, loaded from there as a deck's own font is; by our own list, so no address is made from the file.
const WEB = new Set(["Public Sans", "Roboto", "Open Sans", "Lato", "Montserrat", "Poppins", "Inter", "Raleway", "Oswald", "Nunito", "Nunito Sans", "Merriweather", "Playfair Display", "Work Sans", "DM Sans", "PT Sans", "PT Serif", "Noto Sans", "Noto Serif",
  "Roboto Slab", "Roboto Mono", "Roboto Condensed", "Source Sans 3", "Source Serif 4", "Source Code Pro", "Ubuntu", "Rubik", "Quicksand", "Barlow", "Manrope", "Lora", "Bitter", "Karla", "Josefin Sans", "Bebas Neue", "Archivo", "Fira Sans", "IBM Plex Sans", "IBM Plex Mono", "IBM Plex Serif",
  "Libre Baskerville", "Libre Franklin", "Cabin", "Mulish", "Space Grotesk", "Outfit", "Plus Jakarta Sans", "Figtree", "Urbanist", "Lexend", "Comfortaa", "Pacifico", "Caveat", "Titillium Web", "Anton", "Dosis", "Economica", "Average", "Proxima Nova"].filter((f) => f !== "Proxima Nova"));
export const webFont = (f) => WEB.has(f);
export function fontStack(name) {
  const f = fontName(name) || "Arial", rest = MONO.test(f) ? 'ui-monospace, Menlo, "Courier New", monospace' : SERIF.test(f) ? 'Georgia, "Times New Roman", serif' : '"Helvetica Neue", Helvetica, Arial, sans-serif';
  return `"${f}", ${standIn(f) ? `"${f} stand-in", ` : ""}${rest}`;
}
// A line's height for text of size 1, as PowerPoint sets "single": the font's own.
const LINE = { Arial: 1.15, "Helvetica Neue": 1.17, Helvetica: 1.15, "Times New Roman": 1.15, Georgia: 1.136, Calibri: 1.22, "Calibri Light": 1.22, Cambria: 1.172, Verdana: 1.215, Tahoma: 1.207, "Trebuchet MS": 1.161, "Courier New": 1.133, "Segoe UI": 1.33, "Public Sans": 1.175, "Century Gothic": 1.18, Garamond: 1.125, Aptos: 1.28, "Aptos Display": 1.28, Roboto: 1.172, "Open Sans": 1.362, Lato: 1.2, Montserrat: 1.219, Poppins: 1.5, Inter: 1.21 };
export const fontLine = (f) => (Object.hasOwn(LINE, f) ? LINE[f] : 1.2);

// ---------- fills: {kind: "none"} | {kind: "solid", c} | {kind: "grad", angle, round, stops} | {kind: "pic", ...}

const FILLS = new Set(["a:noFill", "a:solidFill", "a:gradFill", "a:blipFill", "a:pattFill", "a:grpFill"]);
export const fillNode = (pr) => pr?.c.find((k) => FILLS.has(k.n)) || null;

// ctx: {look, picture(blipFill) -> {src, ...} | null, group: the group's own fill}
export function fillOf(f, ctx, ph = null) {
  if (!f || f.n === "a:noFill") return { kind: "none" };
  if (f.n === "a:grpFill") return ctx.group || { kind: "none" };
  if (f.n === "a:solidFill") { const c = colourIn(f, ctx.look, ph); return c ? { kind: "solid", c } : { kind: "none" }; }
  if (f.n === "a:pattFill") {
    const a = colourIn(kid(f, "a:fgClr"), ctx.look, ph), b = colourIn(kid(f, "a:bgClr"), ctx.look, ph);
    return a || b ? { kind: "hatch", fg: a || { r: 0, g: 0, b: 0, a: 1 }, bg: b || { r: 255, g: 255, b: 255, a: 1 }, name: String(f.a.prst || "") } : { kind: "none" };
  }
  if (f.n === "a:gradFill") {
    const stops = kids(kid(f, "a:gsLst"), "a:gs").slice(0, 40).map((s) => ({ at: clamp(share(s.a.pos) * 100, 0, 100), c: colourIn(s, ctx.look, ph) })).filter((s) => s.c).sort((a, b) => a.at - b.at);
    if (!stops.length) return { kind: "none" };
    if (stops.length === 1) return { kind: "solid", c: stops[0].c };
    const p = kid(f, "a:path"), l = kid(f, "a:lin");
    const to = kid(p, "a:fillToRect")?.a;
    if (p) return { kind: "grad", round: true, at: to ? [clamp((share(to.l) + 1 - share(to.r)) * 50, 0, 100), clamp((share(to.t) + 1 - share(to.b)) * 50, 0, 100)] : [50, 50], stops };
    return { kind: "grad", angle: (num(l?.a.ang) / 60000 % 360 + 360) % 360, scaled: on(l?.a.scaled), stops };
  }
  const pic = ctx.picture?.(f);
  return pic ? { kind: "pic", pic } : { kind: "none", lost: true };
}
// The gradient's angle on a box: "scaled" turns with the box's shape.
function turned(g, w, h) {
  if (!g.scaled || !w || !h || g.angle % 90 === 0) return g.angle;
  const a = (g.angle * Math.PI) / 180;
  return ((Math.atan2(Math.sin(a) * h, Math.cos(a) * w) * 180) / Math.PI + 360) % 360;
}
const HATCH = { dkUpDiag: -45, ltUpDiag: -45, wdUpDiag: -45, upDiag: -45, dkDnDiag: 45, ltDnDiag: 45, wdDnDiag: 45, dnDiag: 45, dkHorz: 0, ltHorz: 0, narHorz: 0, horz: 0, dkVert: 90, ltVert: 90, narVert: 90, vert: 90 };
// As a background. vars: the deck's own colours by name.
export function background(fill, vars, w = 0, h = 0) {
  if (!fill || fill.kind === "none") return null;
  if (fill.kind === "solid") return css(fill.c, vars);
  if (fill.kind === "grad") {
    const s = fill.stops.map((x) => `${css(x.c, null)} ${r2(x.at)}%`).join(", ");
    return fill.round ? `radial-gradient(farthest-corner at ${r2(fill.at[0])}% ${r2(fill.at[1])}%, ${s})` : `linear-gradient(${r2((turned(fill, w, h) + 90) % 360)}deg, ${s})`;
  }
  if (fill.kind === "hatch") {
    const a = css(fill.fg), b = css(fill.bg), pct = /^pct(\d+)$/.exec(fill.name);
    if (pct || !Object.hasOwn(HATCH, fill.name)) { const k = pct ? clamp(num(pct[1]) / 100, 0, 1) : 0.5, m = (x) => fill.fg[x] * k + fill.bg[x] * (1 - k); return hex({ r: m("r"), g: m("g"), b: m("b") }); }
    return `repeating-linear-gradient(${HATCH[fill.name]}deg, ${a} 0 3px, ${b} 3px 10px)`;
  }
  const p = fill.pic;
  return `url("${p.src}") ${p.tile ? `0 0 / ${p.size || "auto"} repeat` : `${p.pos || "50% 50%"} / ${p.size || "100% 100%"} no-repeat`}`;
}

// ---------- lines: {w (px), c, dash, head, tail} or null

const DASH = { dash: "dashed", lgDash: "dashed", sysDash: "dashed", dashDot: "dashed", lgDashDot: "dashed", lgDashDotDot: "dashed", sysDashDot: "dashed", sysDashDotDot: "dashed", dot: "dotted", sysDot: "dotted" };
const WIDE = { sm: "sm", med: "med", lg: "lg" };
const END = { triangle: 1, arrow: 1, stealth: 1, diamond: 1, oval: 1 };
// own: an element's a:ln; base: the theme's line it starts from, filled in with ph. k: pixels in an EMU.
export function lineOf(own, base, ctx, ph = null) {
  if (!own && !base) return null;
  const f = fillNode(own) || fillNode(base);
  if (!f || f.n === "a:noFill") return null;
  let c = f.n === "a:solidFill" ? colourIn(f, ctx.look, ph) : null;
  if (!c) { const g = fillOf(f, { look: ctx.look }, ph); c = g.kind === "grad" ? g.stops[0].c : g.kind === "hatch" ? g.fg : null; }
  if (!c || c.a <= 0.001) return null;
  const w = clamp(num(own?.a.w, num(base?.a.w, 9525)), 0, 20116800) * ctx.k;
  const d = kid(own, "a:prstDash") || (kid(own, "a:custDash") ? { a: { val: "dash" } } : kid(base, "a:prstDash"));
  const end = (n) => { const e = kid(own, n) || kid(base, n); return e && Object.hasOwn(END, e.a.type) ? { type: e.a.type, w: listed(WIDE, e.a.w) || "med", len: listed(WIDE, e.a.len) || "med" } : null; };
  return { w: Math.max(w, 0.75), c, dash: listed(DASH, d?.a.val) || "solid", head: end("a:headEnd"), tail: end("a:tailEnd") };
}

// ---------- shadows and the like: {shadow: {x, y, blur, spread, c, inset}, soft, odd: [what can't be drawn]}

export function effectsOf(node, ctx, ph = null) {
  const out = { shadow: null, odd: [] };
  const list = kid(node, "a:effectLst") || (node?.n === "a:effectLst" ? node : null);
  for (const e of (list?.c || []).slice(0, 20)) {
    if (e.n === "a:outerShdw" || e.n === "a:innerShdw" || e.n === "a:prstShdw") {
      const c = colourIn(e, ctx.look, ph), dist = num(e.a.dist) * ctx.k, dir = (num(e.a.dir) / 60000 / 180) * Math.PI;
      if (c && c.a > 0) out.shadow = { x: dist * Math.cos(dir), y: dist * Math.sin(dir), blur: num(e.a.blurRad) * ctx.k, spread: 0, c, inset: e.n === "a:innerShdw" };
    } else if (e.n === "a:glow") { const c = colourIn(e, ctx.look, ph), r = num(e.a.rad) * ctx.k; if (c) out.shadow ||= { x: 0, y: 0, blur: r * 1.5, spread: r * 0.3, c, inset: false }; }
    else if (e.n === "a:softEdge") { if (num(e.a.rad) > 0) out.odd.push("soft edges"); }
    else if (e.n === "a:reflection") out.odd.push("reflections");
  }
  return out;
}
export const boxShadow = (s) => `${s.inset ? "inset " : ""}${px(s.x)} ${px(s.y)} ${px(clamp(s.blur, 0, 400))} ${s.spread ? px(s.spread) + " " : ""}${css(s.c)}`.replace("  ", " ");
export const dropShadow = (s) => `drop-shadow(${px(s.x)} ${px(s.y)} ${px(clamp(s.blur, 0, 400) / 2)} ${css(s.c)})`;
