// OpenRender design systems: the tokens.json grammar, tokens.css as compiled from it, the cards an agent reads
// (api/*.md), manifest.json, the README's generated sections, the preview marker, which paths a system may hold,
// colours (parsing, contrast, the picker's maths) and a dashboard's look made from a system. Shared by the page
// (viewer/ds.js) and the server (lib/ds.mjs), so both read a system the same way. No packages.
//
// tokens.json: {name?, version?, color: {themes: [{id, name}], tokens: [{name, value, usage}]},
//   type: {fonts: [{family, file, weight, style, features?, unicodeRange?}], families: {key: stack},
//          groups: [{name, family, styles: [{name, fontSize, lineHeight, fontWeight, letterSpacing?, fontStyle?, textTransform?,
//          opticalSize?, family?, sample?, usage?}]}]},
//   spacing: {tokens: [...]}, radius: {tokens: [...]}, shadow: {note?, tokens: [...]}, <other>: {note?, tokens: [...]}}
// A token or a style may carry renamedFrom: [names it had]: those go on working wherever the system is used (olds below).
// A value the grammar refuses drops and is listed in drops ({family, name, field?, reason}); nothing drops silently.

import { DEFAULT_LOOK, LOOK_NOW } from "./dash-looks.js";
import { dict } from "./own.js";

export const NAME = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,63}$/;
export const CAPS = { themes: 8, colors: 600, fonts: 4096, families: 12, groups: 12, styles: 80, other: 60, otherFamilies: 12, note: 400, usage: 1000, sample: 200 };
export const FIXED = ["color", "type", "spacing", "radius", "shadow"];
const QUIET = new Set(["name", "version", "$schema", "description"]);
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const clamp = (s, n) => (typeof s === "string" ? (s.length > n ? s.slice(0, n) : s) : undefined);

// ---------- names

export function cleanName(n) {
  if (typeof n !== "string") return null;
  const s = n.trim().replace(/^--/, "").replace(/^\./, "");
  return NAME.test(s) ? s : null;
}
// A name as a CSS identifier: dots escaped, a leading digit escaped.
export function cssIdent(n) {
  let s = String(n).replace(/\./g, "\\.");
  if (/^[0-9]/.test(s)) s = `\\3${s[0]} ${s.slice(1)}`;
  return s;
}
export const cssVar = (n) => `--${String(n).replace(/\./g, "\\.")}`;
// "zIndex" -> "Z index", "font-weights" -> "Font weights"
export function titleOfKey(k) {
  const s = String(k).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").trim().toLowerCase();
  return s ? s[0].toUpperCase() + s.slice(1) : String(k);
}

// ---------- colours

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const FUNC = /^(rgba?|hsla?|oklch|oklab|lab|lch|color)\(\s*([^()]*)\)$/i;
const ARG = /^(?:[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:%|deg|grad|rad|turn)?|none)$/i;
const SPACES = ["srgb", "srgb-linear", "display-p3", "a98-rgb", "prophoto-rgb", "rec2020", "xyz", "xyz-d50", "xyz-d65"];

// The commas form browsers know from before, rgb(1, 2, 3) and hsl(210, 50%, 40%): numbers and percentages don't mix.
const COMMAS = /^(?:rgba?\((?:[\d.+-]+\s*,\s*){2}[\d.+-]+|rgba?\((?:[\d.+-]+%\s*,\s*){2}[\d.+-]+%|hsla?\([\d.+-]+(?:deg|grad|rad|turn)?\s*,\s*[\d.+-]+%\s*,\s*[\d.+-]+%)\s*(?:,\s*[\d.+-]+%?\s*)?\)$/i;
const HUE_AT = { hsl: 0, hsla: 0, lch: 2, oklch: 2 };

// A colour value as the grammar takes it: {css} or {reason}. css is what a browser reads: oklch(0.7, 0.1, 200), whose
// meaning is plain though no browser takes it, comes out as oklch(0.7 0.1 200).
export function checkColor(v) {
  if (typeof v !== "string") return { reason: "a colour is text, like #1f5fa8" };
  const s = v.trim();
  if (!s) return { reason: "empty" };
  if (HEX.test(s)) return { css: s.toLowerCase() };
  if (/var\(/i.test(s)) return { reason: "var() is not a value: alias another token as {name}" };
  if (/url\(/i.test(s)) return { reason: "url() is not a colour" };
  if (/color-mix\(/i.test(s)) return { reason: "color-mix() is not allowed: give the mixed colour" };
  const m = FUNC.exec(s);
  if (!m) return { reason: /^[a-z]+$/i.test(s) ? `a named colour (${s}) is not allowed: use hex or rgb()` : `not a colour: ${s.slice(0, 40)}` };
  const fn = m[1].toLowerCase();
  let parts = m[2].trim().split(/[\s,/]+/).filter(Boolean), space = "";
  if (fn === "color") {
    space = `${(parts[0] || "").toLowerCase()} `;
    if (!SPACES.includes((parts[0] || "").toLowerCase())) return { reason: `color() takes a colour space (${SPACES.join(", ")})` };
    parts = parts.slice(1);
  }
  if (parts.length < 3 || parts.length > 4 || !parts.every((p) => ARG.test(p))) return { reason: `${fn}() takes three numbers and an alpha, plain numbers only` };
  const turned = parts.findIndex((p, i) => /[a-z]$/i.test(p) && !/^none$/i.test(p) && i !== HUE_AT[fn]);
  if (turned >= 0) return { reason: `${parts[turned]} is an angle, and only a hue is one` };
  if (/%$/.test(parts[HUE_AT[fn]] || "")) return { reason: "a hue is a number or an angle, not a percentage" };
  if (COMMAS.test(s)) return { css: s.replace(/\s+/g, " ") };
  const [a, b, c, alpha] = parts.map((p, i) => (/^hsl/.test(fn) && (i === 1 || i === 2) && !/%$|none/i.test(p) ? `${p}%` : p));
  const css = `${m[1]}(${space}${a} ${b} ${c}${alpha != null ? ` / ${alpha}` : ""})`;
  const same = (x) => x.toLowerCase().replace(/\s*\/\s*/g, "/").replace(/\(\s+|\s+(?=\))/g, (w) => w.trim()).replace(/\s+/g, " ");
  return { css: same(css) === same(s) ? s.replace(/\s+/g, " ") : css };
}

const num = (p, scale = 1) => { if (/^none$/i.test(p)) return 0; const n = parseFloat(p); return /%$/.test(p) ? (n / 100) * scale : n; };
const hue = (p) => { if (/^none$/i.test(p)) return 0; const n = parseFloat(p); if (/turn$/i.test(p)) return n * 360; if (/grad$/i.test(p)) return n * 0.9; if (/rad$/i.test(p)) return (n * 180) / Math.PI; return n; };
const toSrgb = (x) => (Math.abs(x) <= 0.0031308 ? 12.92 * x : Math.sign(x) * (1.055 * Math.pow(Math.abs(x), 1 / 2.4) - 0.055));
const fromSrgb = (x) => (Math.abs(x) <= 0.04045 ? x / 12.92 : Math.sign(x) * Math.pow((Math.abs(x) + 0.055) / 1.055, 2.4));
const mul = (M, v) => M.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
const XYZ65_SRGB = [[3.2409699419045226, -1.537383177570094, -0.4986107602930034], [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559], [0.05563007969699366, -0.20397695888897652, 1.0569715142428786]];
const D50_D65 = [[0.9554734527042182, -0.023098536874261423, 0.0632593086610217], [-0.028369706963208136, 1.0099954580058226, 0.021041398966943008], [0.012314001688319899, -0.020507696433477912, 1.3303659366080753]];
const P3_XYZ = [[0.4865709486482162, 0.26566769316909306, 0.1982172852343625], [0.2289745640697488, 0.6917385218365064, 0.079286914093745], [0, 0.04511338185890264, 1.043944368900976]];
function labToLin(L, a, b) {
  const k = 24389 / 27, e = 216 / 24389;
  const fy = (L + 16) / 116, fx = fy + a / 500, fz = fy - b / 200;
  const inv = (t) => (t ** 3 > e ? t ** 3 : (116 * t - 16) / k);
  const xyz50 = [inv(fx) * 0.96422, (L > k * e ? fy ** 3 : L / k), inv(fz) * 0.82521];
  return mul(XYZ65_SRGB, mul(D50_D65, xyz50));
}
function oklabToLin(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
}

// Any colour the grammar takes, as {r, g, b} 0..255 and a 0..1 (sRGB, clipped). null when it can't be read.
export function toRgb(v) {
  if (typeof v !== "string") return null;
  const s = v.trim();
  let m = HEX.exec(s);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16), a: h.length === 8 ? parseInt(h.slice(6, 8), 16) / 255 : 1 };
  }
  m = FUNC.exec(s);
  if (!m) return null;
  const fn = m[1].toLowerCase();
  let p = m[2].trim().split(/[\s,/]+/).filter(Boolean);
  let lin = null, rgb = null;
  const alpha = (x) => (x == null ? 1 : Math.max(0, Math.min(1, num(x, 1))));
  let a = 1;
  if (fn === "rgb" || fn === "rgba") { rgb = [num(p[0], 255), num(p[1], 255), num(p[2], 255)]; a = alpha(p[3]); }
  else if (fn === "hsl" || fn === "hsla") {
    const h = ((hue(p[0]) % 360) + 360) % 360;
    const sat = /%$/.test(p[1]) ? num(p[1], 1) : num(p[1], 1) / 100, lig = /%$/.test(p[2]) ? num(p[2], 1) : num(p[2], 1) / 100;
    const f = (n) => { const k = (n + h / 30) % 12; const q = sat * Math.min(lig, 1 - lig); return lig - q * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
    rgb = [f(0) * 255, f(8) * 255, f(4) * 255]; a = alpha(p[3]);
  } else if (fn === "oklab") { lin = oklabToLin(num(p[0], 1), num(p[1], 0.4), num(p[2], 0.4)); a = alpha(p[3]); }
  else if (fn === "oklch") { const L = num(p[0], 1), C = num(p[1], 0.4), H = (hue(p[2]) * Math.PI) / 180; lin = oklabToLin(L, C * Math.cos(H), C * Math.sin(H)); a = alpha(p[3]); }
  else if (fn === "lab") { lin = labToLin(num(p[0], 100), num(p[1], 125), num(p[2], 125)); a = alpha(p[3]); }
  else if (fn === "lch") { const L = num(p[0], 100), C = num(p[1], 150), H = (hue(p[2]) * Math.PI) / 180; lin = labToLin(L, C * Math.cos(H), C * Math.sin(H)); a = alpha(p[3]); }
  else if (fn === "color") {
    const space = p[0].toLowerCase(); p = p.slice(1);
    const c = [num(p[0], 1), num(p[1], 1), num(p[2], 1)]; a = alpha(p[3]);
    if (space === "srgb" || space === "a98-rgb" || space === "prophoto-rgb" || space === "rec2020") rgb = c.map((x) => x * 255);
    else if (space === "srgb-linear") lin = c;
    else if (space === "display-p3") lin = mul(XYZ65_SRGB, mul(P3_XYZ, c.map(fromSrgb)));
    else if (space === "xyz-d50") lin = mul(XYZ65_SRGB, mul(D50_D65, c));
    else lin = mul(XYZ65_SRGB, c);
  }
  if (lin) rgb = lin.map((x) => toSrgb(x) * 255);
  if (!rgb || rgb.some((x) => !Number.isFinite(x))) return null;
  const c = (x) => Math.round(Math.max(0, Math.min(255, x)));
  return { r: c(rgb[0]), g: c(rgb[1]), b: c(rgb[2]), a };
}

export function hexOf({ r, g, b, a = 1 }) {
  const h = (x) => Math.round(x).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}${a < 1 ? h(a * 255) : ""}`;
}
export function luminance({ r, g, b }) {
  const f = (x) => fromSrgb(x / 255);
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
// WCAG 2 contrast of fg on bg (fg blended over bg when it is see-through).
export function contrast(fg, bg) {
  if (!fg || !bg) return null;
  const a = fg.a ?? 1;
  const top = a < 1 ? { r: fg.r * a + bg.r * (1 - a), g: fg.g * a + bg.g * (1 - a), b: fg.b * a + bg.b * (1 - a) } : fg;
  const l1 = luminance(top), l2 = luminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
export function rgbToHsv({ r, g, b }) {
  r /= 255; g /= 255; b /= 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  let h = 0;
  if (d) h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return { h: ((h * 60) + 360) % 360, s: max ? d / max : 0, v: max };
}
export function hsvToRgb({ h, s, v }) {
  const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return { r: Math.round(f(5) * 255), g: Math.round(f(3) * 255), b: Math.round(f(1) * 255) };
}

// ---------- lengths and other values

const LEN = /^-?(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)$/;
export function checkLength(v) {
  if (typeof v === "number" && Number.isFinite(v)) return { css: `${v}px`, n: v };
  if (typeof v !== "string") return { reason: "a length is a number (px) or text like 12px, 0.75rem, 1em, 50%" };
  const s = v.trim();
  if (s === "0") return { css: "0", n: 0 };
  if (LEN.test(s)) return { css: s, n: /px$/.test(s) ? parseFloat(s) : /r?em$/.test(s) ? parseFloat(s) * 16 : null };
  if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(s)) return { css: `${parseFloat(s)}px`, n: parseFloat(s) };
  return { reason: `not a length: ${s.slice(0, 30)} (12px, 0.75rem, 1em, 50% or 0)` };
}
// A length that can't be below zero: a font's size, a line's height, a corner.
function checkSize(v) {
  const r = checkLength(v);
  return r.css && parseFloat(r.css) < 0 ? { reason: `less than zero: ${r.css}` } : r;
}
function checkLineHeight(v) {
  const n = typeof v === "number" ? v : typeof v === "string" && /^(?:\d+\.?\d*|\.\d+)$/.test(v.trim()) ? parseFloat(v) : null;
  if (n != null) return n < 10 && n >= 0 ? { css: String(n) } : n >= 10 ? { css: `${n}px` } : { reason: "a line height is a length or a unitless number under 10 (1.4)" };
  return checkSize(v);
}
function checkWeight(v) {
  if (v === "normal") return { css: "400" };
  if (v === "bold") return { css: "700" };
  const ok = (n) => Number.isFinite(n) && n >= 1 && n <= 1000;
  if (typeof v === "number") return ok(v) ? { css: String(v) } : { reason: "a weight is 1 to 1000" };
  if (typeof v === "string") {
    const p = v.trim().split(/\s+/).map(Number);
    if ((p.length === 1 || p.length === 2) && p.every(ok)) return { css: p.join(" ") };
  }
  return { reason: "a weight is 1 to 1000, \"300 800\", normal or bold" };
}
// A style's weight is one number; only a font file holds a range of them.
const checkStyleWeight = (v) => { const r = checkWeight(v); return / /.test(r.css || "") ? { reason: "a style's weight is one number; a range like \"300 800\" is for a font file" } : r; };
function balanced(s) {
  let d = 0, q = null;
  for (const c of s) {
    if (q) { if (c === q) q = null; continue; }
    if (c === '"' || c === "'") q = c;
    else if (c === "(") d++;
    else if (c === ")") { d--; if (d < 0) return false; }
  }
  return d === 0 && !q;
}
export function checkStack(v) {
  if (typeof v !== "string" || !v.trim()) return { reason: "a font stack is text, like \"Source Sans 3\", system-ui, sans-serif" };
  const s = v.trim();
  if (s.length > 200) return { reason: "a font stack is at most 200 characters" };
  if (/[;{}<>\\()]/.test(s)) return { reason: "a font stack has no ; { } < > \\ ( )" };
  if (!balanced(s)) return { reason: "a font stack's quotes don't balance" };
  // A name with a word that starts with a digit (Source Sans 3) or holds a sign is only a name in quotes.
  const names = s.match(/(?:"[^"]*"|'[^']*'|[^,"'])+/g) || [];
  const css = [];
  for (const n of names.map((x) => x.trim()).filter(Boolean)) {
    if (/^(?:"[^"]+"|'[^']+')$/.test(n)) css.push(n);
    else if (/["']/.test(n)) return { reason: `a font's name is in quotes as a whole or not at all: ${n.slice(0, 40)}` };
    else css.push(n.split(/\s+/).every((w) => /^-?[A-Za-z_\u0080-\uffff][\w\u0080-\uffff-]*$/.test(w)) ? n : `"${n}"`);
  }
  if (!css.length) return { reason: "a font stack names at least one font" };
  return { css: css.length === s.split(",").length && css.every((n) => s.includes(n)) ? s : css.join(", ") };
}
// The first family of a stack, without quotes: "Source Serif 4".
export const firstFamily = (stack) => String(stack || "").split(",")[0].trim().replace(/^["']|["']$/g, "");
function checkShadow(v) {
  if (typeof v !== "string" || !v.trim()) return { reason: "a shadow is text, like 0 1px 2px rgba(0,0,0,.12)" };
  const s = v.trim();
  if (s.length > 400) return { reason: "a shadow is at most 400 characters" };
  if (/var\(|url\(/i.test(s)) return { reason: "no var() or url() in a shadow" };
  if (!balanced(s) || /[;{}<>\\]/.test(s)) return { reason: "not a shadow" };
  if (/^none$/i.test(s)) return { css: s };
  // each shadow: two to four lengths side by side (across, down, blur, spread), a colour and inset or not
  const css = [];
  for (const one of s.split(/,(?![^(]*\))/).map((x) => x.trim()).filter(Boolean)) {
    const words = one.match(/[^\s()]+(?:\([^()]*\))?/g) || [];
    const out = [], lens = [], at = [];
    let colour = 0, inset = 0;
    for (const [i, w] of words.entries()) {
      if (/^inset$/i.test(w)) { inset++; if (i && i < words.length - 1) inset = 9; out.push(w); continue; }
      const l = checkLength(w), c = l.css ? null : checkColor(w);
      if (l.css) { lens.push(l); at.push(i); out.push(/[a-z%]$/i.test(w) || l.n === 0 ? w : l.css); } else if (c.css) { colour++; out.push(/^#/.test(w) ? w : c.css); } else return { reason: `not part of a shadow: ${w.slice(0, 30)}` };
    }
    if (lens.some((l) => /%$/.test(l.css))) return { reason: "a shadow's lengths are px, rem or em, not %" };
    if (lens.length < 2 || lens.length > 4 || at.at(-1) - at[0] !== at.length - 1) return { reason: "a shadow is two to four lengths side by side, then its colour: 0 1px 2px rgba(0,0,0,.12)" };
    if (colour > 1 || inset > 1) return { reason: "a shadow has one colour, and inset once at its start or end; a comma comes between two shadows" };
    if (parseFloat(lens[2]?.css) < 0) return { reason: "a shadow's blur is not less than zero" };
    css.push(out.join(" "));
  }
  if (!css.length) return { reason: "not a shadow" };
  return { css: css.join(", ") };
}
function checkPlain(v) {
  const s = typeof v === "number" && Number.isFinite(v) ? String(v) : typeof v === "string" ? v.trim() : null;
  if (s == null || !s) return { reason: "a value is a number or plain CSS text" };
  if (s.length > 200 || !/^[A-Za-z0-9 #%(),./+_-]+$/.test(s)) return { reason: "plain CSS values only: letters, digits, space and # % ( ) , . / + _ -" };
  if (/url\(|var\(/i.test(s)) return { reason: "no url() or var()" };
  if (!balanced(s)) return { reason: "its brackets don't balance" };
  return { css: s };
}

// ---------- the grammar

// tokens.json (text or object) as the page and the compiler read it.
export function parseTokens(input) {
  const drops = [], notes = [];
  const out = {
    name: null, themes: [], colors: [], type: { fonts: [], families: dict({}), groups: [] }, spacing: [], radius: [],
    shadow: null, others: [], olds: [], drops, notes, error: null,
  };
  let t = input;
  if (typeof input === "string") {
    if (!input.trim()) { t = {}; }
    else { try { t = JSON.parse(input); } catch (e) { out.error = `tokens.json is not JSON: ${e.message}`; drops.push({ family: "tokens.json", reason: out.error }); t = {}; } }
  }
  if (!isObj(t)) { if (t != null) drops.push({ family: "tokens.json", reason: "tokens.json is an object" }); t = {}; }
  if (typeof t.name === "string") out.name = t.name.slice(0, 120);
  const drop = (family, name, reason, extra = {}) => drops.push({ family, ...(name != null ? { name: String(name) } : {}), reason, ...extra });
  const used = new Set();   // the one --name namespace of every family but type

  // a family that must be {tokens: [...]}
  const listOf = (key) => {
    const f = t[key];
    if (f == null) return null;
    if (isObj(f) && Array.isArray(f.tokens)) return f;
    if (Array.isArray(f)) return { tokens: f };
    drop(key, null, isObj(f) ? "a name-to-value map: the page reads lists, {\"tokens\": [{\"name\", \"value\", \"usage\"}]}; this family shows empty" : `${key} is {"tokens": [...]}`);
    return null;
  };

  // colours: themes, then each token, then aliases
  const cf = listOf("color");
  let themes = [];
  if (cf && cf.themes != null) {
    if (!Array.isArray(cf.themes)) drop("color", null, "themes is a list: [{\"id\": \"light\", \"name\": \"Light\"}]");
    else for (const th of cf.themes) {
      const id = cleanName(isObj(th) ? th.id : th);
      if (!id) { drop("color", isObj(th) ? th.id : th, "a theme id is letters, digits, _ . - (up to 64)", { field: "themes" }); continue; }
      const lid = id.toLowerCase();
      if (themes.some((x) => x.id === lid)) { drop("color", lid, "a theme with this id is already there", { field: "themes" }); continue; }
      if (themes.length >= CAPS.themes) { drop("color", lid, `past ${CAPS.themes} themes; kept in the file, not shown`, { field: "themes", kept: true }); continue; }
      themes.push({ id: lid, name: clamp(isObj(th) && typeof th.name === "string" ? th.name : id, 60) || id });
    }
  }
  if (!themes.length) themes = [{ id: "light", name: "Light" }];
  out.themes = themes;
  const first = themes[0].id;
  const raw = [];
  for (const tk of cf?.tokens || []) {
    const name = cleanName(tk?.name);
    if (!name) { drop("color", tk?.name, "a name is letters, digits, _ . - and starts with a letter or digit (up to 64)"); continue; }
    if (used.has(name)) { drop("color", name, "this name is already used by another token"); continue; }
    if (raw.length >= CAPS.colors) { drop("color", name, `past ${CAPS.colors} colours; kept in the file, not shown`, { kept: true }); used.add(name); continue; }
    used.add(name);
    const per = dict({});
    const v = tk.value;
    const take = (th, x) => {
      if (typeof x === "string" && /^\{[^{}]+\}$/.test(x.trim())) {
        const to = cleanName(x.trim().slice(1, -1));
        if (!to) { drop("color", name, `bad alias ${x}`, { theme: th }); return; }
        per[th] = { alias: to, raw: x.trim() };
        return;
      }
      const c = checkColor(x);
      if (c.css) per[th] = { css: c.css, raw: typeof x === "string" ? x.trim() : x };
      else drop("color", name, c.reason, { theme: th, value: typeof x === "string" ? x.slice(0, 80) : x });
    };
    if (typeof v === "string") take(first, v);
    else if (isObj(v)) {
      for (const [k, x] of Object.entries(v)) {
        const th = String(k).toLowerCase();
        if (!themes.some((z) => z.id === th)) { drop("color", name, `no theme "${k}" in color.themes`, { theme: k }); continue; }
        take(th, x);
      }
    } else { drop("color", name, "a value is a colour, an alias {name}, or {themeId: colour}"); continue; }
    raw.push({ name, per, usage: clamp(tk.usage, CAPS.usage) || "" });
  }
  // aliases: to a colour that is there, not itself, no cycle, at most 16 deep
  const byName = new Map(raw.map((c) => [c.name, c]));
  let changed = true;
  while (changed) {
    changed = false;
    const dead = [];
    const deadAlias = (c, th, why) => dead.push([c, th, why]);
    for (const c of raw) {
      if (!Object.keys(c.per).length) continue;
      for (const th of Object.keys(c.per)) {
        const e = c.per[th];
        if (!e?.alias) continue;
        if (e.alias === c.name) { deadAlias(c, th, "an alias of itself"); continue; }
        const to = byName.get(e.alias);
        if (!to || !Object.keys(to.per).length) { deadAlias(c, th, `an alias of a colour that isn't there: ${e.alias}`); continue; }
        // follow the chain in this theme
        let cur = to, depth = 1, seen = new Set([c.name]), bad = null;
        for (;;) {
          if (seen.has(cur.name)) { bad = "an alias in a cycle"; break; }
          seen.add(cur.name);
          const x = cur.per[th] || cur.per[first] || Object.values(cur.per)[0];
          if (!x) { bad = `an alias of a colour with no value: ${cur.name}`; break; }
          if (!x.alias) break;
          if (++depth > 16) { bad = "an alias chain over 16 deep"; break; }
          const nx = byName.get(x.alias);
          if (!nx || !Object.keys(nx.per).length) { bad = `an alias of a colour that isn't there: ${x.alias}`; break; }
          cur = nx;
        }
        if (bad) deadAlias(c, th, bad);
      }
    }
    for (const [c, th, why] of dead) { drop("color", c.name, why, { theme: th, value: c.per[th].raw }); delete c.per[th]; changed = true; }
    for (const c of raw) {
      if (Object.keys(c.per).length || c.dead) continue;
      c.dead = true;
      if (!drops.some((d) => d.family === "color" && d.name === c.name)) drop("color", c.name, "no value it can use in any theme");
      changed = true;
    }
  }
  for (const c of raw) {
    if (c.dead) continue;
    // one only in a later theme is borrowed for the first
    if (!c.per[first]) { const th = themes.find((x) => c.per[x.id]); c.per[first] = { ...c.per[th.id] }; c.borrowed = th.id; }
    out.colors.push({ name: c.name, usage: c.usage, values: c.per, ...(c.borrowed ? { borrowed: c.borrowed } : {}) });
  }

  // type
  const ty = t.type;
  if (ty != null && !isObj(ty)) drop("type", null, "type is {fonts, families, groups}");
  if (isObj(ty)) {
    if (ty.families != null) {
      if (!isObj(ty.families)) drop("type", null, "families is {key: \"css stack\"}", { field: "families" });
      else for (const [k, v] of Object.entries(ty.families)) {
        const key = cleanName(k)?.toLowerCase();
        if (!key) { drop("type", k, "a family key is letters, digits, _ . -", { field: "families" }); continue; }
        if (Object.keys(out.type.families).length >= CAPS.families) { drop("type", key, `past ${CAPS.families} families; kept in the file`, { field: "families", kept: true }); continue; }
        const s = checkStack(v);
        if (s.css) out.type.families[key] = s.css; else drop("type", key, s.reason, { field: "families" });
      }
    }
    if (ty.fonts != null) {
      if (!Array.isArray(ty.fonts)) drop("type", null, "fonts is a list: [{family, file, weight, style}]", { field: "fonts" });
      else for (const f of ty.fonts) {
        if (out.type.fonts.length >= CAPS.fonts) { drop("type", f?.family, "past the cap of fonts", { field: "fonts", kept: true }); continue; }
        const fam = typeof f?.family === "string" ? f.family.trim() : "";
        if (!fam || fam.length > 100 || /["'`;{}<>\\()]/.test(fam)) { drop("type", f?.family, "a font's family is a bare name, no quotes", { field: "fonts" }); continue; }
        let file = typeof f.file === "string" ? f.file.trim().replace(/^\.\//, "") : "";
        if (file && !file.includes("/")) file = `fonts/${file}`;
        if (!file || checkPath(file).reason) { drop("type", fam, `a font's file is a path in the system, like fonts/${fam.replace(/\s+/g, "")}.woff2`, { field: "fonts" }); continue; }
        const face = { family: fam, file };
        if (f.weight != null) { const w = checkWeight(typeof f.weight === "number" ? f.weight : String(f.weight)); if (w.css) face.weight = w.css; else drop("type", fam, `weight: ${w.reason}`, { field: "fonts" }); }
        if (f.style != null) { if (["normal", "italic", "oblique"].includes(f.style)) face.style = f.style; else drop("type", fam, "style is normal, italic or oblique", { field: "fonts" }); }
        if (f.features != null) { if (typeof f.features === "string" && /^"[A-Za-z0-9]{4}"(?: \d+)?(?:\s*,\s*"[A-Za-z0-9]{4}"(?: \d+)?)*$/.test(f.features.trim())) face.features = f.features.trim(); else drop("type", fam, "features is like \"dlig\" 0, \"pnum\" 1", { field: "fonts" }); }
        if (f.unicodeRange != null) { if (typeof f.unicodeRange === "string" && /^U\+[0-9A-F?]{1,6}(?:-[0-9A-F]{1,6})?(?:\s*,\s*U\+[0-9A-F?]{1,6}(?:-[0-9A-F]{1,6})?)*$/i.test(f.unicodeRange.trim())) face.unicodeRange = f.unicodeRange.trim(); else drop("type", fam, "unicodeRange is like U+0-A3, U+E140-10FFFF", { field: "fonts" }); }
        out.type.fonts.push(face);
      }
    }
    if (ty.groups != null) {
      if (!Array.isArray(ty.groups)) drop("type", null, "groups is a list: [{name, family, styles}]", { field: "groups" });
      else {
        const styleNames = new Set();
        let styles = 0;
        for (const g of ty.groups) {
          if (!isObj(g)) { drop("type", null, "a group is {name, family, styles}", { field: "groups" }); continue; }
          const gname = clamp(typeof g.name === "string" && g.name.trim() ? g.name.trim() : "Styles", 60);
          if (out.type.groups.length >= CAPS.groups) { drop("type", gname, `past ${CAPS.groups} type groups; kept in the file`, { field: "groups", kept: true }); continue; }
          const grp = { name: gname, family: typeof g.family === "string" ? g.family.trim() : null, styles: [] };
          for (const st of Array.isArray(g.styles) ? g.styles : []) {
            const nm = cleanName(st?.name);
            if (!nm) { drop("type", st?.name, "a style's name is letters, digits, _ . -", { group: gname }); continue; }
            if (styleNames.has(nm)) { drop("type", nm, "a style with this name is already there", { group: gname }); continue; }
            if (styles >= CAPS.styles) { drop("type", nm, `past ${CAPS.styles} styles; kept in the file`, { group: gname, kept: true }); continue; }
            const fs = checkSize(st.fontSize);
            if (!fs.css) { drop("type", nm, `fontSize: ${fs.reason}; the style drops`, { group: gname }); continue; }
            styleNames.add(nm); styles++;
            const s = { name: nm, fontSize: fs.css, px: fs.n };
            const field = (k, fn, put = k) => { if (st[k] == null) return; const r = fn(st[k]); if (r.css != null) s[put] = r.css; else drop("type", nm, `${k}: ${r.reason}`, { group: gname, field: k }); };
            field("lineHeight", checkLineHeight);
            field("fontWeight", checkStyleWeight);
            field("letterSpacing", checkLength);
            if (st.fontStyle != null) { if (["normal", "italic"].includes(st.fontStyle)) s.fontStyle = st.fontStyle; else drop("type", nm, "fontStyle is normal or italic", { group: gname, field: "fontStyle" }); }
            if (st.textTransform != null) { if (["none", "uppercase", "lowercase", "capitalize"].includes(st.textTransform)) s.textTransform = st.textTransform; else drop("type", nm, "textTransform is uppercase, lowercase, capitalize or none", { group: gname, field: "textTransform" }); }
            for (const k of Object.keys(st)) if (!STYLE_KEYS.has(k)) drop("type", nm, `${k} isn't used: a style takes ${[...STYLE_KEYS].join(", ")}; kept in the file`, { group: gname, field: k, kept: true });
            if (st.opticalSize != null) { const n = typeof st.opticalSize === "number" ? st.opticalSize : parseFloat(st.opticalSize); if (Number.isFinite(n) && String(st.opticalSize).trim() === String(n)) s.opticalSize = n; else drop("type", nm, "opticalSize is a number", { group: gname, field: "opticalSize" }); }
            if (st.family != null) { if (typeof st.family === "string" && st.family.trim()) s.family = st.family.trim(); else drop("type", nm, "family is a family key or a font stack", { group: gname, field: "family" }); }
            if (typeof st.sample === "string") s.sample = clamp(st.sample, CAPS.sample);
            if (typeof st.usage === "string") s.usage = clamp(st.usage, CAPS.usage);
            grp.styles.push(s);
          }
          out.type.groups.push(grp);
        }
      }
    }
    // a style's family: a key of families, else a stack
    for (const g of out.type.groups) for (const s of g.styles) {
      const fam = s.family || g.family;
      const r = familyOf(out.type.families, fam);
      if (r.reason && fam) drop("type", s.name, `family ${JSON.stringify(fam)}: ${r.reason}`, { group: g.name, field: "family" });
      s.stack = r.stack || null; s.familyCss = r.css || null; s.familyKey = r.key || null;
    }
    for (const k of Object.keys(ty)) if (!["fonts", "families", "groups"].includes(k)) notes.push(`type.${k} is kept, not shown`);
  }

  // spacing, radius
  for (const key of ["spacing", "radius"]) {
    const f = listOf(key);
    for (const tk of f?.tokens || []) {
      const name = cleanName(tk?.name);
      if (!name) { drop(key, tk?.name, "a name is letters, digits, _ . -"); continue; }
      if (used.has(name)) { drop(key, name, "this name is already used by another token"); continue; }
      if (out[key].length >= CAPS.other) { drop(key, name, `past ${CAPS.other} tokens; kept in the file`, { kept: true }); used.add(name); continue; }
      const l = key === "radius" ? checkSize(tk.value) : checkLength(tk.value);
      if (!l.css) { drop(key, name, l.reason, { value: tk.value }); continue; }
      used.add(name);
      out[key].push({ name, value: tk.value, css: l.css, px: l.n, usage: clamp(tk.usage, CAPS.usage) || "" });
    }
  }

  // shadows: a string or per theme like colours
  {
    const f = listOf("shadow");
    if (f) {
      out.shadow = { note: clamp(f.note, CAPS.note) || "", tokens: [] };
      for (const tk of f.tokens) {
        const name = cleanName(tk?.name);
        if (!name) { drop("shadow", tk?.name, "a name is letters, digits, _ . -"); continue; }
        if (used.has(name)) { drop("shadow", name, "this name is already used by another token"); continue; }
        if (out.shadow.tokens.length >= CAPS.other) { drop("shadow", name, `past ${CAPS.other} tokens; kept in the file`, { kept: true }); used.add(name); continue; }
        const per = dict({});
        const take = (th, x) => { const c = checkShadow(x); if (c.css) per[th] = c.css; else drop("shadow", name, c.reason, { theme: th, value: typeof x === "string" ? x.slice(0, 80) : x }); };
        if (typeof tk.value === "string") take(first, tk.value);
        else if (isObj(tk.value)) for (const [k, x] of Object.entries(tk.value)) { const th = k.toLowerCase(); if (themes.some((z) => z.id === th)) take(th, x); else drop("shadow", name, `no theme "${k}" in color.themes`, { theme: k }); }
        else { drop("shadow", name, "a shadow is text or {themeId: text}"); continue; }
        if (!Object.keys(per).length) { if (!drops.some((d) => d.family === "shadow" && d.name === name)) drop("shadow", name, "no value it can use"); continue; }
        if (!per[first]) per[first] = per[themes.find((x) => per[x.id]).id];
        used.add(name);
        out.shadow.tokens.push({ name, values: per, usage: clamp(tk.usage, CAPS.usage) || "" });
      }
    }
  }

  // any other {tokens: [...]} family, and what is kept with a note
  for (const [key, f] of Object.entries(t)) {
    if (FIXED.includes(key) || QUIET.has(key)) continue;
    if (!(isObj(f) && Array.isArray(f.tokens))) { notes.push(`${key} is kept in tokens.json, not shown`); continue; }
    if (out.others.length >= CAPS.otherFamilies) { drop(key, null, `past ${CAPS.otherFamilies} further families; kept in the file`, { kept: true }); continue; }
    if (!cleanName(key)) { drop(key, null, "a family's key is letters, digits, _ . -"); continue; }
    const fam = { key, title: titleOfKey(key), note: clamp(f.note, CAPS.note) || "", tokens: [] }, bare = [];
    for (const tk of f.tokens) {
      const name = cleanName(tk?.name);
      if (!name) { drop(key, tk?.name, "a name is letters, digits, _ . -"); continue; }
      if (used.has(name)) { drop(key, name, "this name is already used by another token"); continue; }
      if (fam.tokens.length >= CAPS.other) { drop(key, name, `past ${CAPS.other} tokens; kept in the file`, { kept: true }); used.add(name); continue; }
      const c = checkPlain(tk.value);
      if (!c.css) { drop(key, name, c.reason, { value: tk.value }); continue; }
      used.add(name);
      fam.tokens.push({ name, value: tk.value, css: c.css, usage: clamp(tk.usage, CAPS.usage) || "" });
      if (Number(c.css) && A_LENGTH.test(`${key} ${name}`) && !A_NUMBER.test(`${key} ${name}`)) bare.push(name);
    }
    if (bare.length) notes.push(`${bare.slice(0, 4).join(", ")}${bare.length > 4 ? ` and ${bare.length - 4} more` : ""} in ${key}: a number without a unit, which a border or a size leaves out. For a length write "${fam.tokens.find((x) => x.name === bare[0]).css}px"`);
    out.others.push(fam);
  }

  // the names renamed tokens and styles had, for what still says them: not one that something else has by now
  const live = new Set(out.type.groups.flatMap((g) => g.styles.map((s) => s.name)));
  const oldOf = (tk, kind, there, taken) => {
    const to = cleanName(tk?.name);
    if (!Array.isArray(tk?.renamedFrom) || !there(to)) return;
    for (const x of tk.renamedFrom.slice(-OLD_NAMES)) { const n = cleanName(x); if (n && n !== to && !taken.has(n)) { taken.add(n); out.olds.push({ name: n, to, kind }); } }
  };
  const has = new Set([...out.colors, ...out.spacing, ...out.radius, ...(out.shadow?.tokens || []), ...out.others.flatMap((f) => f.tokens)].map((x) => x.name));
  for (const [key, f] of Object.entries(t)) if (key !== "type") for (const tk of Array.isArray(f) ? f : Array.isArray(f?.tokens) ? f.tokens : []) oldOf(tk, key === "color" || key === "shadow" ? "themed" : "plain", (n) => has.has(n), used);
  for (const g of Array.isArray(ty?.groups) ? ty.groups : []) for (const st of Array.isArray(g?.styles) ? g.styles : []) oldOf(st, "style", (n) => out.type.groups.some((x) => x.styles.some((s) => s.name === n)), live);
  return out;
}
const OLD_NAMES = 8;
// In a family of its own a number stays a number (an opacity, a z-index); these names are lengths, which need a unit.
const A_LENGTH = /border|stroke|hairline|outline|width|height|(^|[-_.])[wh]($|[-_. ])|measure|thick|size|gap|inset|offset|container|breakpoint|blur/i, A_NUMBER = /line-?height|leading|weight|opacity|ratio|scale|index|columns?|count/i;

// A style's family: {stack, css, key} from a key of families or a stack of its own.
export function familyOf(families, fam) {
  if (!fam) return {};
  const key = String(fam).toLowerCase();
  if (families[key]) return { stack: families[key], css: `var(--font-${key.replace(/\./g, "\\.")})`, key };
  const s = checkStack(fam);
  if (s.css) return { stack: s.css, css: s.css };
  return { reason: `no family "${fam}" in type.families, and not a font stack` };
}

// A colour's value in a theme, aliases followed: {css, hex?, alias?, rgb}
export function colorIn(model, name, theme, depth = 0) {
  const c = model.colors.find((x) => x.name === name);
  if (!c || depth > 17) return null;
  const first = model.themes[0].id;
  const e = c.values[theme] || c.values[first];
  if (!e) return null;
  if (e.alias) { const r = colorIn(model, e.alias, theme, depth + 1); return r ? { ...r, alias: e.alias } : null; }
  return { css: e.css, rgb: toRgb(e.css) };
}

// ---------- tokens.css

// The type styles as classes: ".headline { font-family: ...; font-size: ... }", one line each, an old name beside the new one.
export function typeClasses(model) {
  const L = [];
  for (const g of model.type.groups) for (const s of g.styles) {
    const d = [];
    if (s.familyCss) d.push(`font-family: ${s.familyCss}`);
    d.push(`font-size: ${s.fontSize}`);
    if (s.lineHeight) d.push(`line-height: ${s.lineHeight}`);
    if (s.fontWeight) d.push(`font-weight: ${s.fontWeight}`);
    if (s.letterSpacing) d.push(`letter-spacing: ${s.letterSpacing}`);
    if (s.fontStyle) d.push(`font-style: ${s.fontStyle}`);
    if (s.textTransform) d.push(`text-transform: ${s.textTransform}`);
    if (s.opticalSize != null) d.push(`font-variation-settings: 'opsz' ${s.opticalSize}`);
    const names = [s.name, ...(model.olds || []).filter((o) => o.kind === "style" && o.to === s.name).map((o) => o.name)];
    L.push(`${names.map((n) => `.${cssIdent(n)}`).join(", ")} { ${d.join("; ")}; }`);
  }
  return L;
}

const FONT_FORMAT = { woff2: "woff2", woff: "woff", ttf: "truetype", otf: "opentype", ttc: "collection" };
export { LOOK_NOW };      // (before, below: by the rules from before they were counted)
export function compileCss(model, { title = "", fontBase = "", before = false } = {}) {
  const th = model.themes, first = th[0].id;
  const L = [];
  L.push(`/* ${String(title || model.name || "Design system").replace(/\*\//g, "* /")}, generated from tokens.json */`);
  const web = before ? null : webFontsUrl(model);
  if (web) L.push(`@import url("${web}");`);          // (first, or a browser passes it by)
  const val = (e) => (e.alias ? `var(${cssVar(e.alias)})` : e.css);
  // an old name is the new one's value, in every theme
  const olds = (kind) => (model.olds || []).filter((o) => o.kind === kind).map((o) => `  ${cssVar(o.name)}: var(${cssVar(o.to)});`);
  const head = [];
  for (const c of model.colors) head.push(`  ${cssVar(c.name)}: ${val(c.values[first])};`);
  for (const s of model.shadow?.tokens || []) head.push(`  ${cssVar(s.name)}: ${s.values[first]};`);
  L.push(`:root, [data-theme="${first}"] {`, ...head, ...olds("themed"), "}");
  for (const t of th.slice(1)) {
    const body = [];
    for (const c of model.colors) {
      const own = c.values[t.id];
      const isAlias = Object.values(c.values).some((e) => e.alias);
      if (own) body.push(`  ${cssVar(c.name)}: ${val(own)};`);
      else if (isAlias) body.push(`  ${cssVar(c.name)}: ${val(c.values[first])};`);
    }
    for (const s of model.shadow?.tokens || []) if (s.values[t.id]) body.push(`  ${cssVar(s.name)}: ${s.values[t.id]};`);
    L.push(`[data-theme="${t.id}"] {`, ...body, ...olds("themed"), "}");
  }
  const root = [];
  for (const s of model.spacing) root.push(`  ${cssVar(s.name)}: ${s.css};`);
  for (const s of model.radius) root.push(`  ${cssVar(s.name)}: ${s.css};`);
  for (const f of model.others) for (const s of f.tokens) root.push(`  ${cssVar(s.name)}: ${s.css};`);
  for (const [k, v] of Object.entries(model.type.families)) root.push(`  --font-${k.replace(/\./g, "\\.")}: ${v};`);
  root.push(...olds("plain"));
  if (root.length) L.push(":root {", ...root, "}");
  L.push(...typeClasses(model));
  for (const f of model.type.fonts) {
    const ext = (f.file.split(".").pop() || "").toLowerCase();
    const fmt = FONT_FORMAT[ext];
    const url = `${fontBase}${f.file.replace(/["#?%]/g, encodeURIComponent)}`;
    const d = [`font-family: "${f.family}"`, `src: url("${url}")${fmt ? ` format("${fmt}")` : ""}`];
    if (f.weight) d.push(`font-weight: ${f.weight}`);
    if (f.style) d.push(`font-style: ${f.style}`);
    if (f.features) d.push(`font-feature-settings: ${f.features}`);
    if (f.unicodeRange) d.push(`unicode-range: ${f.unicodeRange}`);
    d.push("font-display: swap");
    L.push(`@font-face { ${d.join("; ")}; }`);
  }
  return L.join("\n") + "\n";
}

// What brings a system's fonts in and nothing else: Google Fonts' stylesheet for those it only names, a rule for each file.
export const fontRules = (model, fontBase = "", before = false) => compileCss(model, { fontBase, before }).split("\n").filter((l) => l.startsWith("@font-face") || WEB_FONTS.test(l)).join("\n");

// The CSS a style shows with, for a sample on the page (no class names that could meet the page's own).
export function styleCss(s) {
  const out = { fontSize: s.fontSize };
  if (s.stack) out.fontFamily = s.stack;
  if (s.lineHeight) out.lineHeight = s.lineHeight;
  if (s.fontWeight) out.fontWeight = s.fontWeight.split(" ")[0];
  if (s.letterSpacing) out.letterSpacing = s.letterSpacing;
  if (s.fontStyle) out.fontStyle = s.fontStyle;
  if (s.textTransform) out.textTransform = s.textTransform;
  if (s.opticalSize != null) out.fontVariationSettings = `'opsz' ${s.opticalSize}`;
  return out;
}

// ---------- contrast on the page: a text colour on the grounds its usage names ("Body copy on `surface`")

// Not "Never words on white", nor what is itself a ground or a state of one ("A card on wall", "Pressed on red"): those
// showed a warning for words nobody puts there.
const NEVER = /\b(?:never|not|no|nothing|don't|don’t|except|without)\b/i;
const A_FILL = /\b(?:hover\w*|press\w*|fills?|grounds?|backgrounds?|cards?|panels?|rows?|tables?|fields?|tiles?|bands?)\b/i;
const A_TEXT = /\b(?:text|words?|copy|labels?|headings?|headlines?|titles?|names?|numbers?|figures?|letters?|links?|notes?|hints?|paragraphs?|icons?|type)\b/i;
export function groundsOf(model, c) {
  const names = new Set(model.colors.map((x) => x.name));
  const out = [];
  for (const part of String(c.usage || "").split(/[;\n]|[.:](?=\s|$)/)) {
    const said = part.split(NEVER)[0], at = said.search(/\bon\b/i);
    if (at < 0 || (A_FILL.test(said.slice(0, at)) && !A_TEXT.test(said.slice(0, at)))) continue;
    for (const w of said.slice(at).match(/[A-Za-z0-9][A-Za-z0-9_.-]*/g) || []) {
      const n = w.replace(/[.]+$/, "");
      if (names.has(n) && n !== c.name && !out.includes(n)) out.push(n);
    }
  }
  return out;
}
export function contrastBadge(model, c, theme) {
  const grounds = groundsOf(model, c);
  if (!grounds.length) return null;
  const fg = colorIn(model, c.name, theme)?.rgb;
  if (!fg) return null;
  const large = /\b(large|display|headings?|titles?|24px|border|focus|icons?|marks?)\b/i.test(c.usage || "");
  const need = large ? 3 : 4.5;
  // A see-through ground is seen on the page's.
  const page = () => { const look = lookFromSystem(model), dark = appearancesOf(model).dark?.id === theme; return toRgb((dark ? look.dark.ground : look.light.ground) || (dark ? DEFAULT_LOOK.dark : DEFAULT_LOOK.light).ground); };
  const onPage = (c) => { if (!c || (c.a ?? 1) >= 1) return c; const on = page(), mix = (k) => c[k] * c.a + on[k] * (1 - c.a); return { r: mix("r"), g: mix("g"), b: mix("b") }; };
  const pairs = grounds.map((g) => ({ ground: g, ratio: contrast(fg, onPage(colorIn(model, g, theme)?.rgb)) })).filter((p) => p.ratio != null);
  if (!pairs.length) return null;
  const worst = pairs.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  return { ratio: worst.ratio, ground: worst.ground, pairs, need, ok: worst.ratio >= need };
}
// The families whose font isn't on every computer and has no file here: [name], for whoever writes a system.
const ON_ANY = /^(system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|sans-serif|serif|monospace|cursive|fantasy|arial|arial black|helvetica|helvetica neue|georgia|times|times new roman|courier|courier new|verdana|tahoma|trebuchet ms|segoe ui|menlo|monaco|consolas|palatino|garamond|impact|inherit)$/i;
export function fontsMissing(model) {
  const have = new Set(model.type.fonts.map((f) => String(f.family).toLowerCase()));
  const firsts = Object.values(model.type.families).map((s) => String(s).split(",")[0].trim().replace(/^["']|["']$/g, ""));
  return [...new Set(firsts)].filter((f) => f && !/^var\(/.test(f) && !ON_ANY.test(f) && !have.has(f.toLowerCase()));
}
// Those fonts from Google Fonts, for a system that names them and has no file: a stylesheet's address with the weights its
// styles use, or null. (A name Google doesn't have is left out by it; the next font of the family shows then.)
export const WEB_FONTS = /^@import url\("https:\/\/fonts\.googleapis\.com\/css2\?[^"\\<>\s]*"\);$/;
export function webFontsUrl(model) {
  const names = fontsMissing(model).filter((f) => /^[A-Za-z0-9][A-Za-z0-9 ]{1,59}$/.test(f)).slice(0, 8);
  if (!names.length) return null;
  const styles = model.type.groups.flatMap((g) => g.styles), of = (n) => styles.filter((s) => firstFamily(s.stack).toLowerCase() === n.toLowerCase());
  const family = (n) => {
    const w = [...new Set(["400", "500", "600", "700", ...of(n).map((s) => String(s.fontWeight || "").trim()).filter((x) => /^[1-9]00$/.test(x))])].sort();
    const axes = of(n).some((s) => /italic|oblique/.test(s.fontStyle || "")) ? `ital,wght@${["0", "1"].flatMap((i) => w.map((x) => `${i},${x}`)).join(";")}` : `wght@${w.join(";")}`;
    return `family=${n.trim().replace(/ +/g, "+")}:${axes}`;
  };
  return `https://fonts.googleapis.com/css2?${names.map(family).join("&")}&display=swap`;
}
export const fmtRatio = (r) => `${(Math.floor(r * 10) / 10).toFixed(1)}:1`;

// ---------- paths a system may hold

const REFUSED_NAMES = new Set(["package.json", "package-lock.json", "npm-shrinkwrap.json", "yarn.lock", "pnpm-lock.yaml", "bun.lockb", "bun.lock", "bunfig.toml", "tsconfig.json", "jsconfig.json", "deno.json", "deno.jsonc", "deno.lock", "claude.md", "agents.md"]);
const STYLE_KEYS = new Set(["name", "fontSize", "lineHeight", "fontWeight", "letterSpacing", "fontStyle", "textTransform", "opticalSize", "family", "sample", "usage", "renamedFrom"]);
export const GENERATED = (p) => p === "tokens.css" || p === "manifest.json" || p.startsWith("api/");
const JS_IDENT = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
export const SIZE_CAPS = [
  [/^README\.md$/, 200 << 10, "README.md is at most 200 KB"],
  [/^tokens\.json$/, 512 << 10, "tokens.json is at most 512 KB"],
  [/^components\/bundle\.js$/, 6 << 20, "bundle.js is at most 6 MB"],
  [/^components\/bundle\.css$/, 2 << 20, "bundle.css is at most 2 MB"],
  [/^components\/lib\/[^/]+\.js$/, 2 << 20, "a library is at most 2 MB"],
  [/^components\/[^/]+\/preview\.html$/, 256 << 10, "a preview is at most 256 KB"],
  [/^components\/[^/]+\/README\.md$/, 64 << 10, "a component's README is at most 64 KB"],
  [/^components\/src\//, 512 << 10, "a source file is at most 512 KB"],
  [/^fonts\//, 15 << 20, "a font file is at most 15 MB"],
  [/^assets\//, 12 << 20, "an asset is at most 12 MB"],
  [/^blobs\//, 20 << 20, "an upload is at most 20 MB"],
  [/^\.image-slots\.state\.json$/, 12 << 20, ".image-slots.state.json is at most 12 MB"],
  [/^design-system\.json$/, 1 << 20, "design-system.json is at most 1 MB"],
  [/./, 512 << 10, "a file is at most 512 KB"],
];
// A path under project/ as a system may hold it: {path} or {reason}.
export function checkPath(p) {
  if (typeof p !== "string" || !p) return { reason: "a path is text" };
  if (p.length > 400) return { reason: "a path is at most 400 characters" };
  if (p.includes("\0") || p.includes("\\")) return { reason: "a path uses / and no \\" };
  if (p.startsWith("/")) return { reason: "a path is relative to the system, with no leading /" };
  const parts = p.split("/");
  if (parts.some((x) => x === "" || x === "." || x === "..")) return { reason: "a path has no empty, . or .. parts" };
  if (p === ".image-slots.state.json") return { path: p };
  if (parts.some((x) => x.startsWith("."))) return { reason: "no dot files or folders (.git, .env and the like)" };
  if (parts.some((x) => x.toLowerCase() === "node_modules")) return { reason: "no node_modules" };
  const base = parts.at(-1).toLowerCase();
  if (REFUSED_NAMES.has(base)) return { reason: `${parts.at(-1)} is a toolchain or agent file, not part of a design system` };
  if (parts.some((x) => /~\d/.test(x))) return { reason: "no 8.3 short names (NAME~1)" };
  const low = p.toLowerCase();
  if (low === "index.html" || base === "skill.md" || low.startsWith("artifact-type/")) return { reason: `${p} is the type's own file` };
  if (parts[0] === "components" && parts.length >= 3 && !["lib", "src"].includes(parts[1]) && !JS_IDENT.test(parts[1])) {
    const as = parts[1].split(/[^A-Za-z0-9_$]+/).filter(Boolean).map((x) => x[0].toUpperCase() + x.slice(1)).join("");
    return { reason: `a component's folder is a JS identifier (letters, digits, _ and $): ${JS_IDENT.test(as) ? `components/${as}/, not ${parts[1]}` : parts[1]}` };
  }
  return { path: p };
}
export function sizeCap(p) { for (const [re, n, msg] of SIZE_CAPS) if (re.test(p)) return { max: n, msg }; return { max: 512 << 10, msg: "a file is at most 512 KB" }; }

// What a file is, for the Files panel: {kind: Document | Data file | Folder..., what}
export const TEXT_EXT = /\.(mdx?|markdown|txt|json|m?js|cjs|jsx|tsx?|css|html?|svg|xml|csv|ya?ml|toml)$/i;
export function describeFile(p) {
  if (p === "README.md") return { kind: "Document", what: "Shown in Overview" };
  if (p === "tokens.json") return { kind: "Data file", what: "Shown in Colours" };
  if (p === "design-system.json") return { kind: "Data file", what: "The name, the libraries and the sets of assets" };
  if (GENERATED(p)) return { kind: p.endsWith(".css") ? "Stylesheet" : p.endsWith(".json") ? "Data file" : "Card", what: "Made by OpenRender on every save" };
  if (/^components\/Cover\/preview\.html$/.test(p)) return { kind: "Preview", what: "The cover, shown in Overview" };
  if (/^components\/[^/]+\/preview\.html$/.test(p)) return { kind: "Preview", what: "Shown in Components" };
  if (/^components\/[^/]+\/README\.md$/.test(p)) return { kind: "Document", what: "Usage notes, shown in Components" };
  if (/^components\/bundle\.js$/.test(p)) return { kind: "Script", what: "The components, loaded in every preview" };
  if (/^components\/bundle\.css$/.test(p)) return { kind: "Stylesheet", what: "Loaded in every preview after tokens.css" };
  if (/^components\/lib\//.test(p)) return { kind: "Script", what: "A library the previews load" };
  if (/\.d\.ts$/.test(p)) return { kind: "Types", what: "Documentation for the components' props" };
  if (/^fonts\//.test(p)) return { kind: "Font", what: "Shown in Typography" };
  if (/^assets\/[^/]+\/README\.md$/.test(p)) return { kind: "Document", what: "A set's usage notes, shown in Assets" };
  if (/^assets\//.test(p)) return { kind: /\.(png|jpe?g|gif|webp|avif|svg)$/i.test(p) ? "Picture" : /\.(mp4|webm|mov)$/i.test(p) ? "Video" : "File", what: "Shown in Assets" };
  if (/^archived\//.test(p)) return { kind: "File", what: "Moved aside in a clean-up" };
  if (/\.mdx?$/i.test(p) && !p.includes("/")) return { kind: "Document", what: "A section, shown after Overview" };
  if (/\.mdx?$/i.test(p) && !p.startsWith("components/")) return { kind: "Document", what: "A section, shown after Overview" };
  if (/\.json$/i.test(p)) return { kind: "Data file", what: "Kept, not shown" };
  return { kind: "File", what: "Kept, not shown" };
}

// ---------- the preview marker: <!-- @dsCard group="Actions" height=88 subtitle="…" -->

export function parseMarker(html) {
  const line = String(html || "").split("\n", 1)[0];
  const m = /<!--\s*@dsCard\b([\s\S]*?)-->/.exec(line);
  if (!m) return null;
  const out = {};
  const re = /([A-Za-z][\w-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+)))?/g;
  let a;
  while ((a = re.exec(m[1]))) out[a[1]] = a[2] ?? a[3] ?? a[4] ?? true;
  const h = Number(out.height);
  out.height = Number.isFinite(h) && h >= 40 && h <= 4000 ? Math.round(h) : 120;
  if (out.width != null) { const w = Number(out.width); out.width = Number.isFinite(w) && w > 0 ? Math.round(w) : null; }
  return out;
}

// ---------- the system's parts, from its files: {path: text} (binaries as {size})

export const firstSentence = (md) => {
  const t = String(md || "").replace(/^#\s+.*\n+/, "").replace(/^\s*[-*]\s+/gm, "").replace(/[`*_]/g, "").trim();
  const m = /^([\s\S]*?[.!?])(\s|$)/.exec(t);
  return (m ? m[1] : t.split("\n")[0]).replace(/\s+/g, " ").trim().slice(0, 280);
};

// The bundle's header: /* @ds-bundle: {"format":4,"namespace":"…","components":[{"name":"…"}]} */
export function bundleHeader(js) {
  const m = /^\s*\/\*\s*@ds-bundle:\s*([\s\S]*?)\*\//.exec(String(js || "").slice(0, 20000));
  if (!m) return null;
  try { const j = JSON.parse(m[1]); return isObj(j) ? j : null; } catch { return null; }
}

// Components: the bundle header's names, then each components/<Comp>/ with a preview.html or README.md. The cover
// is apart (a bare Cover folder).
export function componentsOf(files, index = {}) {
  const has = (p) => Object.prototype.hasOwnProperty.call(files, p);
  const header = typeof files["components/bundle.js"] === "string" ? bundleHeader(files["components/bundle.js"]) : null;
  const names = [];
  for (const c of header?.components || []) if (c && typeof c.name === "string" && JS_IDENT.test(c.name) && !names.includes(c.name)) names.push(c.name);
  const folders = new Set();
  for (const p of Object.keys(files)) { const m = /^components\/([^/]+)\/(preview\.html|README\.md)$/.exec(p); if (m && !["lib", "src"].includes(m[1])) folders.add(m[1]); }
  for (const f of [...folders].sort()) if (!names.includes(f)) names.push(f);
  const coverIsComponent = has("components/Cover/README.md") || has("components/Cover/Cover.d.ts") || names.includes("Cover") && (header?.components || []).some((c) => c?.name === "Cover");
  const out = [];
  for (const name of names) {
    if (name === "Cover" && !coverIsComponent) continue;
    const prev = `components/${name}/preview.html`, rd = `components/${name}/README.md`;
    const html = typeof files[prev] === "string" ? files[prev] : null;
    const marker = html ? parseMarker(html) || { height: 120 } : null;
    const readme = typeof files[rd] === "string" ? files[rd] : "";
    out.push({ name, group: marker?.group && marker.group !== true ? String(marker.group) : null, preview: html != null ? prev : null, marker, readme, summary: firstSentence(readme), page: !!marker?.page });
  }
  const coverHtml = !coverIsComponent && typeof files["components/Cover/preview.html"] === "string" ? files["components/Cover/preview.html"] : null;
  const cover = coverHtml != null ? { path: "components/Cover/preview.html", marker: parseMarker(coverHtml) || { height: 288 } } : null;
  if (cover) cover.marker.height = Math.max(240, Math.min(360, Number(String(coverHtml).split("\n", 1)[0].match(/height\s*=\s*"?(\d+)/)?.[1]) || 288));
  return { components: out, cover, namespace: index.namespace || header?.namespace || null };
}

// Asset groups: paths under assets/, the first folder their group (directly under assets/: Other), in the index's order.
export function assetsOf(paths, index = {}) {
  const groups = new Map();
  const ig = dict({ ...(isObj(index.assetGroups) ? index.assetGroups : {}) });
  const order = Array.isArray(index.groups) ? index.groups.filter((g) => typeof g === "string") : [];
  // index.groups orders component groups and asset sets alike: a name there is a set only when assetGroups names it
  // or a file lives under assets/<name>/.
  const has = (g) => g in ig || paths.some((p) => p.startsWith(`assets/${g}/`));
  for (const g of order) if (has(g)) groups.set(g, []);
  for (const g of Object.keys(ig)) if (!groups.has(g)) groups.set(g, []);
  for (const p of paths) {
    if (!p.startsWith("assets/")) continue;
    const rest = p.slice(7).split("/");
    const g = rest.length > 1 ? rest[0] : "Other";
    if (rest.length === 2 && rest[1] === "README.md") { if (!groups.has(g)) groups.set(g, []); continue; }
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g).push(p);
  }
  // uploads the index names (blob tier)
  for (const [g, d] of Object.entries(ig)) for (const [nm, f] of Object.entries(isObj(d?.files) ? d.files : {})) {
    if (isObj(f) && typeof f.blob === "string") { const p = `assets/${g}/${nm}`; if (!groups.get(g).includes(p)) groups.get(g).push(p); }
  }
  return [...groups.entries()].map(([name, list]) => {
    const meta = isObj(ig[name]) ? ig[name] : {};
    const ord = Array.isArray(meta.order) ? meta.order : [];
    const files = list.sort((a, b) => { const ia = ord.indexOf(a.split("/").pop()), ib = ord.indexOf(b.split("/").pop()); return (ia < 0 ? 1e9 : ia) - (ib < 0 ? 1e9 : ib) || a.localeCompare(b); });
    return { name, tile: ["l", "m", "s", "xs"].includes(meta.tile) ? meta.tile : "m", files, readme: `assets/${name}/README.md` };
  });
}

// Further sections: other *.md outside components/ and archived/, in path order, titled by their first # heading. <= 24.
export function sectionsOf(files) {
  const list = Object.keys(files).filter((p) => /\.mdx?$/i.test(p) && p !== "README.md" && !/^(components|archived|api|assets)\//.test(p)).sort();
  return list.slice(0, 24).map((p) => {
    const t = typeof files[p] === "string" ? files[p] : "";
    const h = /^#\s+(.+)$/m.exec(t);
    return { path: p, title: h ? h[1].trim() : p.replace(/\.mdx?$/i, "").split("/").pop(), id: "s-" + p.replace(/\.mdx?$/i, "").replace(/[^A-Za-z0-9]+/g, "-").toLowerCase() };
  });
}

// ---------- the README: the author's part, and the two generated sections

// A generated section: its heading says so, "(generated, do not edit)", with any dash in place of the comma. Ours is
// the heading and the list right under it, up to the line each ends with (a list of the author's may go on from there); one from elsewhere runs to the next heading of its size. Everything else
// is the author's, before and after alike: what stands after the generated part moves in front of it on a save.
const GEN_HEAD = /^##\s.*\(generated\b.*\bdo not edit\)\s*$/i;
const GEN_OURS = /\(generated, do not edit\)\s*$/;
export function authorPart(md) {
  const lines = String(md || "").split("\n");
  const blank = (i) => i < lines.length && !lines[i].trim();
  const parts = [[]];
  for (let i = 0; i < lines.length;) {
    let j = i;
    if (lines[i].trim() === "---") { j++; while (blank(j)) j++; }
    if (!(j < lines.length && GEN_HEAD.test(lines[j]))) { parts.at(-1).push(lines[i++]); continue; }
    i = j + 1;
    if (GEN_OURS.test(lines[j])) {
      while (blank(i)) i++;
      const [last, more] = /^## Index/.test(lines[j]) ? [/^- `api\/tokens\.md`/, /^- `api\/assets\//] : [/^- Read a thing's card under /, /(?!)/];
      for (let end = false; i < lines.length && (end ? more : /^- /).test(lines[i]); i++) end ||= last.test(lines[i]);
    } else while (i < lines.length && !/^##?\s/.test(lines[i]) && lines[i].trim() !== "---") i++;
    parts.push([]);
  }
  return parts.map((x, i) => { const t = x.join("\n").replace(/\s+$/, ""); return i ? t.replace(/^\s*\n/, "") : t; }).filter((t) => t.trim()).join("\n\n");
}

// A generated line that changes with the system's files: one that isn't known may be from before they did, so it isn't kept.
// (An export names the files without project/, so its line on code isn't one that is known either.)
const GEN_LINE = /^- (`(api\/)?[^`]+`: |Components: |Font: |In code: load `(project\/)?tokens\.css`)/;
// The lines of somebody's own among the generated ones: one written in there, or a generated one whose words were changed.
// was: the README before this write, which holds what was generated. Without one to go by, none are known. They go in front
// with the rest of what is the author's, for the generated part is written anew on every save.
export function rescueLines(md, was) {
  const gen = (t) => { const own = new Map(); for (const l of authorPart(t).split("\n")) own.set(l, (own.get(l) || 0) + 1); return String(t || "").split("\n").filter((l) => { const n = own.get(l) || 0; if (n) own.set(l, n - 1); return !n && l.trim() && l.trim() !== "---"; }); };
  const before = gen(was), now = gen(md), known = new Set(before);
  if (!before.length || now.filter((l) => known.has(l)).length * 2 < before.length) return { text: String(md || ""), lines: [], dropped: 0 };
  const fresh = now.filter((l) => !known.has(l) && !GEN_HEAD.test(l)), lines = fresh.filter((l) => !GEN_LINE.test(l));
  return { text: lines.length ? `${authorPart(md)}\n\n${lines.join("\n")}\n` : String(md || ""), lines, dropped: fresh.length - lines.length };
}

export function generatedReadme(sys) {
  const { title, namespace, components, fonts, sections, assets, hasBundleCss, hasBundle, libraries } = sys;
  const L = ["## Consuming this system (generated, do not edit)", ""];
  L.push(`- In an OpenRender design, deck or web page: \`use_design_system\` loads the tokens in every board and slide. Use them as \`var(--name)\` and the type styles as classes. ${hasBundleCss ? "The components' styles (`components/bundle.css`) load there too: copy a component's markup from its card with its class names, so it follows the system; don't write those styles again. Its scripts don't load." : "Components don't load there: write their markup out, styled with the tokens."}`);
  L.push(`- In code: load \`project/tokens.css\`${hasBundleCss ? " then `project/components/bundle.css`" : ""}; set \`data-theme\` on \`<html>\` to pick a theme.${fonts?.length ? " Fonts are declared in tokens.css with \`@font-face\`." : ""}`);
  if (hasBundle) {
    const libs = (libraries || []).map((l) => `\`project/${l.file}\` (${l.name}${l.version ? ` ${l.version}` : ""})`).join(", ");
    L.push(`- Components: ${libs ? `load ${libs}, then ` : "load "}\`project/components/bundle.js\`; it assigns \`window.${namespace || "DS"}\`${components.length ? ` with ${components.slice(0, 12).map((c) => `\`${c.name}\``).join(", ")}${components.length > 12 ? " and more" : ""}` : ""}.`);
  }
  for (const f of fonts) L.push(`- Font: ${f.family} (${[f.weight, f.style].filter(Boolean).join(", ") || "400"}) from \`project/${f.file}\`.`);
  L.push("- Use the tokens by name, never paste their values.", "- Read a thing's card under `api/` before using it.");
  L.push("", "## Index (generated, do not edit)", "");
  for (const s of sections) L.push(`- \`${s.path}\`: ${s.title}`);
  for (const c of components) L.push(`- \`api/components/${c.name}.md\`: ${c.summary || c.name}`);
  L.push("- `api/tokens.md`: every token per theme");
  for (const a of assets) if (a.files.length) L.push(`- \`api/assets/${a.name}.md\`: ${a.files.length} file${a.files.length === 1 ? "" : "s"}`);
  void title;
  return L.join("\n") + "\n";
}

// Whether a README holds only what is generated: nobody has written in it.
export const unwritten = (md) => !authorPart(md).trim();

export function withGenerated(md, sys) {
  const own = authorPart(md);
  return `${own ? own + "\n\n" : ""}---\n\n${generatedReadme(sys)}`;
}

// ---------- the cards under api/ and manifest.json

const mdEsc = (s) => String(s ?? "").replace(/\|/g, "\\|").replace(/\n+/g, " ");
export function tokensCard(model, title = "") {
  const th = model.themes;
  const L = [`# Tokens${title ? `: ${title}` : ""}`, "", `Themes: ${th.map((t) => `\`${t.id}\` (${t.name})`).join(", ")}. The first is the default; set \`data-theme\` to switch.`, ""];
  if (model.colors.length) {
    L.push("## Colors", "", `| Name | ${th.map((t) => t.name).join(" | ")} | Usage |`, `|---|${th.map(() => "---").join("|")}|---|`);
    for (const c of model.colors) L.push(`| \`${c.name}\` | ${th.map((t) => { const e = c.values[t.id] || c.values[th[0].id]; return e.alias ? `{${e.alias}} = ${colorIn(model, c.name, t.id)?.css || "?"}` : e.css; }).join(" | ")} | ${mdEsc(c.usage)} |`);
    L.push("");
  }
  if (model.type.groups.length) {
    L.push("## Type", "", "| Style | Family | Size | Line height | Weight | Usage |", "|---|---|---|---|---|---|");
    for (const g of model.type.groups) for (const s of g.styles) L.push(`| \`.${s.name}\` (${mdEsc(g.name)}) | ${mdEsc(firstFamily(s.stack) || "inherit")} | ${s.fontSize} | ${s.lineHeight || ""} | ${s.fontWeight || ""} | ${mdEsc(s.usage || "")} |`);
    L.push("");
  }
  if (Object.keys(model.type.families).length) { L.push("Families: " + Object.entries(model.type.families).map(([k, v]) => `\`--font-${k}\`: ${v}`).join("; "), ""); }
  for (const [key, title2] of [["spacing", "Spacing"], ["radius", "Corner radius"]]) {
    if (!model[key].length) continue;
    L.push(`## ${title2}`, "", "| Name | Value | Usage |", "|---|---|---|");
    for (const s of model[key]) L.push(`| \`${s.name}\` | ${s.css} | ${mdEsc(s.usage)} |`);
    L.push("");
  }
  if (model.shadow?.tokens.length) {
    L.push("## Shadows", "", `| Name | ${th.map((t) => t.name).join(" | ")} | Usage |`, `|---|${th.map(() => "---").join("|")}|---|`);
    for (const s of model.shadow.tokens) L.push(`| \`${s.name}\` | ${th.map((t) => `\`${s.values[t.id] || s.values[th[0].id]}\``).join(" | ")} | ${mdEsc(s.usage)} |`);
    L.push("");
  }
  if (model.olds?.length) L.push(`Old names that still work, for what was made before a rename (use the new ones): ${model.olds.map((o) => (o.kind === "style" ? `\`.${o.name}\` is \`.${o.to}\`` : `\`${o.name}\` is \`${o.to}\``)).join(", ")}.`, "");
  for (const f of model.others) {
    if (!f.tokens.length) continue;
    L.push(`## ${f.title}`, "", "| Name | Value | Usage |", "|---|---|---|");
    for (const s of f.tokens) L.push(`| \`${s.name}\` | ${s.css} | ${mdEsc(s.usage)} |`);
    L.push("");
  }
  return L.join("\n");
}

// Props from index.d.ts: interface <Comp>Props { name?: type; // note }
export function propsOf(dts, comp) {
  const t = String(dts || "");
  const re = new RegExp(`(?:interface\\s+${comp}Props\\b[^{]*|type\\s+${comp}Props\\s*=\\s*)\\{([\\s\\S]*?)\\n\\}`);
  const m = re.exec(t);
  if (!m) return [];
  const out = [];
  for (const line of m[1].split("\n")) {
    const p = /^\s*(?:readonly\s+)?([A-Za-z_$][\w$]*)(\?)?\s*:\s*([^;]+?);?\s*(?:\/\/\s*(.*))?$/.exec(line);
    if (p) out.push({ name: p[1], optional: !!p[2], type: p[3].trim(), note: (p[4] || "").trim() });
  }
  return out;
}

// source: its own file where the system has no bundle (one brought in from code: lib/ds-from-code.mjs); then that is what to use.
// markup: its preview's text, shown with the card when it is short; bundleCss: the system has components/bundle.css, whose
// classes a design, deck or web page on the system has too.
const MARKUP_MAX = 6000;
export function componentCard(c, { namespace, dts = "", source = null, bundle = true, bundleCss = false, markup = "" } = {}) {
  const ns = namespace || "DS";
  const props = propsOf(dts, c.name);
  const L = [`# ${c.name}`, "", c.summary || "(no usage notes yet)", ""];
  if (c.group) L.push(`Group: ${c.group}`, "");
  if (source) L.push("## Use", "", `This system has no bundle to load. Its source is \`project/${source}\`: in the codebase it came from, import it; elsewhere, build from it with the tokens.`, "");
  else if (!bundle && bundleCss) L.push("## Use", "", `Its classes come from \`components/bundle.css\`, which a design, deck or web page on this system has already.${c.preview ? ` Its markup is in \`project/${c.preview}\`.` : ""}`, "");
  else if (!bundle) L.push("## Use", "", `This system has no bundle to load.${c.preview ? ` Its markup is in \`project/${c.preview}\`: copy it, on a page that has the tokens.` : " Build it with the tokens."}`, "");
  else L.push("## Use", "", "```html", `<script src="project/components/bundle.js"></script>`, `<script>const { ${c.name} } = window.${ns};</script>`, "```", "");
  if (!source && bundle) L.push("```jsx", `<x-import component="${c.name}" from="${ns}" />`, `React.createElement(window.${ns}.${c.name}, { /* props */ })`, "```", "");
  if (props.length) {
    L.push("## Props", "", "| Prop | Type | Note |", "|---|---|---|");
    for (const p of props) L.push(`| \`${p.name}\`${p.optional ? "" : " (required)"} | \`${mdEsc(p.type)}\` | ${mdEsc(p.note)} |`);
    L.push("");
  }
  if (c.readme) L.push("## Guidelines", "", String(c.readme).replace(new RegExp(`^#\\s+${c.name}\\s*\\n+`), "").trim(), "");
  if (c.preview) L.push(`Preview: \`project/${c.preview}\``, "");
  const html = String(markup || "").replace(/^\s*<!--\s*@dsCard[^\n]*\n/, "").trim();
  if (html && html.length <= MARKUP_MAX && !/<script\b|```/i.test(html)) L.push("## Markup", "", bundleCss ? "Its classes come with the system wherever `use_design_system` put it (a design, a deck, a web page): copy the part you need with its class names and don't write their styles again." : "Copy the part you need, on a page that has the tokens.", "", "```html", html, "```", "");
  return L.join("\n");
}

export function assetCard(a, { sizes = {}, readme = "", blobs = {} } = {}) {
  const L = [`# Assets: ${a.name}`, ""];
  if (readme) L.push(readme.trim(), "");
  L.push("| File | Size | Read it by |", "|---|---|---|");
  for (const p of a.files) L.push(`| ${p.split("/").pop()} | ${sizes[p] != null ? sizes[p] + " B" : ""} | ${blobs[p] ? `/_blob/${blobs[p]}` : `\`project/${p}\``} |`);
  return L.join("\n") + "\n";
}

export function manifestOf({ index = {}, components = [], namespace = null, libraries = [], assets = [], prev = null }) {
  const m = { manifestVersion: 3, name: index.title || "", namespace: namespace || null, libraries, components: components.map((c) => ({ name: c.name, ...(c.group ? { group: c.group } : {}), ...(c.summary ? { summary: c.summary } : {}), ...(c.page ? { page: true } : {}) })) };
  if (isObj(index.lastChange)) m.lastChange = index.lastChange;
  m.assetGroups = assets.map((a) => ({ name: a.name, tile: a.tile, order: a.files.map((p) => p.split("/").pop()) }));
  if (isObj(prev?.storage)) m.storage = prev.storage;
  if (isObj(prev?.sections)) m.sections = prev.sections;
  return m;
}

// ---------- a dashboard's look from a system: ground, card, text, muted, border, good, warning, bad, eight chart colours
//
// Colours are picked by name. A name is read as its words, in small letters, without the words that say nothing
// (NOISE): --md-sys-color-on-surface-variant is on-surface-variant, fgColor-muted is fg-muted, canvas.default is
// canvas. names: what shadcn, Material, Radix, Tailwind's kin and plain systems call the role, the surest first; a
// number after one counts too (surface-100). grey: for a system that names only greys, their steps (Tailwind's 50 to
// 950, Radix's 1 to 12), white and black. need: the contrast words in this colour must reach on the ground and on
// the card; a name that falls short is passed over for the next.

const ROLES = {
  ground: {
    names: ["background", "bg", "ground", "background-primary", "bg-primary", "bg-layout", "bg-base", "bg-canvas", "bg-page", "body-bg", "canvas", "page", "paper", "base", "surface", "surface-primary", "backdrop"],
    grey: ["50", "1", "white", "950", "900", "black"],
  },
  card: {
    names: ["card", "panel", "panel-solid", "background-paper", "bg-card", "bg-panel", "bg-container", "bg-elevated", "bg-surface", "surface-raised", "surface-elevated", "surface-container-low", "surface-container", "surface-card", "raised", "elevated", "layer", "surface", "base", "bg", "background", "popover", "sheet"],
    grey: ["white", "2", "900", "800"],
  },
  text: {
    names: ["foreground", "text", "fg", "ink", "on-surface", "on-background", "text-primary", "fg-primary", "foreground-primary", "ink-primary", "content-primary", "label-primary", "primary-text", "content", "base-content", "body-text", "text-body", "body", "copy", "text-strong", "text-high", "text-base"],
    grey: ["900", "950", "12", "800", "black", "50", "100", "white"],
    need: 4.5,
  },
  muted: {
    names: ["muted-foreground", "text-muted", "fg-muted", "ink-muted", "foreground-muted", "content-muted", "on-surface-variant", "text-secondary", "fg-secondary", "ink-secondary", "foreground-secondary", "content-secondary", "label-secondary", "secondary-text", "text-subtle", "fg-subtle", "ink-subtle", "foreground-subtle", "text-low", "text-2", "ink-2", "fg-2", "text-soft", "ink-soft", "muted", "subtle", "text-tertiary", "fg-tertiary", "ink-faint", "text-faint", "text-weak", "faint", "weak", "placeholder"],
    grey: ["500", "600", "11", "400"],
    need: 3,
  },
  border: {
    names: ["border", "line", "divider", "outline-variant", "border-subtle", "border-primary", "stroke", "separator", "hairline", "rule", "outline", "input"],
    grey: ["200", "6", "300", "800", "700"],
  },
  // a mark's colour, seen beside words: 3 when the system has one that reaches it, else its own as it is
  bad: { names: ["bad", "danger", "error", "destructive", "negative", "critical", "invalid", "failure", "alert"] },
  warning: { names: ["warning", "warn", "caution", "attention"] },
  good: { names: ["good", "success", "positive", "valid", "ok", "confirm", "confirmed"] },
};
// What a colour's usage starts with when its name is the brand's own ("foam": "The page, and cards on it").
const USED_FOR = {
  ground: /^(the |for the )?(whole |main )?(page|screen|app|site|window)('s)?( background| ground| colou?r)?\b(?! (text|words?|copy|title|heading|head|border|line|link|button|accent|bar))/i,
  card: /^(the )?(cards?|panels?|raised surfaces?)( background| ground)?\b(?! (text|words?|copy|title|heading|border|line|link|button|shadow))/i,
  border: /^(the |every |all )?(borders?|hairlines?|dividers?|rules|lines)\b/i,
  bad: /\b(errors?|failed|failures?|cancelled|canceled|destructive|danger|must fix)\b/i,
};
const USED_BEFORE = { ground: USED_FOR.ground, card: USED_FOR.card, border: /^(the )?(borders?|hairlines?|dividers?|rules|lines)\b/i };
// A usage that says outright it is the page's ground goes before any name ("sand": "Page ground", beside a "paper" for cards).
const IS_GROUND = /^(the )?(whole |main )?(page|screen|app|site|window|canvas|slide)s?('s)?( (back)?ground| colou?r)?(?=\s*([.,;:(]|$|behind\b|and (the )?cards?\b))/i;
// Which colour is the brand's own, for charts, links and a deck's accent: one named so, one whose usage says so, the
// others; then the ones for headings, and a state of another (its hover) last.
const accentRank = (c) => (c.w.some((w) => /^(hover|active|pressed|focus|visited|disabled)$/.test(w)) ? -2 : /(brand|primary|accent)/i.test(c.name) ? 3
  : /\b(primary|main|brand) (colou?r|action|button)s?\b/i.test(c.usage) ? 2 : /^(the |our |one )?(accent|brand)\b/i.test(c.usage) ? 1 : /^(the )?(headings?|titles?|headlines?|body|text|copy|words)\b/i.test(c.usage) ? -1 : 0);
const NOISE = new Set(["color", "colors", "colour", "colours", "clr", "md", "sys", "ref", "palette", "theme", "token", "tokens", "default", "main", "bs"]);
const GREYS = new Set(["gray", "grey", "slate", "zinc", "neutral", "stone", "mauve", "sage", "olive", "sand"]);
const set = (s) => new Set(s.split(" "));
// What the words of a name say it is for, for names that are in no list: harbor-ink is text, danger-bg a ground.
const WORDS = {
  ground: set("background bg ground canvas page paper surface base backdrop container layer"),
  card: set("card panel popover sheet raised elevated"),
  text: set("ink text fg foreground content copy body label title heading headings headline"),
  muted: set("muted secondary subtle tertiary placeholder faint weak soft dim variant disabled"),
  border: set("border borders line lines stroke divider outline rule hairline separator input"),
  state: set([...ROLES.bad.names, ...ROLES.warning.names, ...ROLES.good.names].filter((n) => n !== "alert").join(" ")),
  brand: set("primary accent brand link info hover active focus ring chart"),
  other: set("on inverse scrim shadow tint overlay"),
};
// The words a name in no list may say beside its role's own.
const BESIDE = { ground: set(""), card: WORDS.ground, text: set(""), muted: WORDS.text, border: new Set([...WORDS.muted, ...WORDS.card]), bad: set("text fg ink brand") };
BESIDE.warning = BESIDE.good = BESIDE.bad;

const wordsOf = (name) => {
  const all = String(name).replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/([A-Za-z])(\d)/g, "$1-$2").toLowerCase().split(/[-_.]+/).filter(Boolean);
  const said = all.filter((w) => !NOISE.has(w));
  return said.length ? said : all;
};

// A system's themes as light and dark: {light, dark}, dark null when it has none.
export function appearancesOf(model) {
  const th = model.themes;
  const dark = th.find((t) => /dark|night|dim/i.test(t.id + " " + t.name)) || null;
  return { dark, light: th.find((t) => t !== dark && /light|day/i.test(t.id + " " + t.name)) || th.find((t) => t !== dark) || th[0] };
}

export function lookFromSystem(model, { name = "Design system", id = null, fontBase = "", before = false } = {}) {
  const { light, dark } = appearancesOf(model);
  const usedFor = before ? USED_BEFORE : USED_FOR, rank = before ? (c) => (/(brand|primary|accent)/i.test(c.name) ? 1 : 0) : accentRank;
  const pal = (theme, isDark) => {
    const all = model.colors.map((c) => {
      const v = colorIn(model, c.name, theme.id), w = wordsOf(c.name);
      return v?.rgb ? { name: c.name, usage: String(c.usage || "").trim(), css: v.css, rgb: v.rgb, w, key: w.join("-"), grey: w.length === 2 && GREYS.has(w[0]) ? w[1] : w.length === 1 && /^(white|black)$/.test(w[0]) ? w[0] : null } : null;
    }).filter(Boolean);
    const isDarkRgb = (rgb) => luminance(rgb) < 0.18;
    const base = (d) => (d ? DEFAULT_LOOK.dark : DEFAULT_LOOK.light);
    const used = new Set(), got = {};
    const onDark = () => (got.ground ? isDarkRgb(got.ground.rgb) : isDark);
    const groundRgb = () => got.ground?.rgb || toRgb(base(isDark).ground);
    // a see-through card as it looks on the ground
    const solid = ({ r, g, b, a = 1 }, on = groundRgb()) => ({ r: r * a + on.r * (1 - a), g: g * a + on.g * (1 - a), b: b * a + on.b * (1 - a) });
    // the least contrast of a colour on the ground and the card, the default look's where the system has none
    const least = (rgb) => Math.min(contrast(rgb, groundRgb()), contrast(rgb, solid(got.card?.rgb || toRgb(base(onDark()).card))));
    const fits = {
      ground: (c) => isDarkRgb(c.rgb) === isDark,
      card: (c) => isDarkRgb(solid(c.rgb)) === onDark(),
      border: (c) => least(c.rgb) < 3,
    };
    for (const k of ["text", "muted", "bad", "warning", "good"]) fits[k] = (c) => least(c.rgb) >= (ROLES[k].need || 3);
    const says = (c, role) => {
      const own = WORDS[role] || new Set(ROLES[role].names);
      return c.w.some((w) => own.has(w)) && (role !== "muted" || c.w.some((w) => WORDS.text.has(w)))
        && c.w.every((w) => own.has(w) || BESIDE[role].has(w) || !Object.values(WORDS).some((ws) => ws.has(w)));
    };
    for (const role of ["ground", "card", "text", "muted", "border", "bad", "warning", "good"]) {
      const { names, grey = [] } = ROLES[role];
      const free = all.filter((c) => !used.has(c.name));
      const named = names.flatMap((n) => [...free.filter((c) => c.key === n), ...free.filter((c) => c.key.startsWith(`${n}-`) && /^\d+$/.test(c.key.slice(n.length + 1)))]);
      const cands = [...named, ...free.filter((c) => !c.grey && !named.includes(c) && says(c, role))];
      // words in steps, ink-100 to ink-900: the strongest is the text
      if (role === "text" && /\d$/.test(cands[0]?.key || "")) cands.sort((a, b) => least(b.rgb) - least(a.rgb));
      // a ground and a border are what they are called; a card has to go with its ground, and words have to read
      const strict = role === "card" || role === "text" || role === "muted";
      const pick = (role === "ground" && !before ? free.find((c) => IS_GROUND.test(c.usage) && fits.ground(c)) : null)
        || (role === "ground" || role === "border" ? null : cands.find(fits[role])) || (strict ? null : cands[0])
        || grey.flatMap((g) => free.filter((c) => c.grey === g)).find(fits[role])
        || (usedFor[role] && free.find((c) => usedFor[role].test(c.usage) && fits[role](c)));
      if (pick) { got[role] = pick; used.add(pick.name); }
    }
    const out = {};
    for (const [role, c] of Object.entries(got)) out[role] = c.css;
    // What the system doesn't name comes from the default look: on a ground of the other kind (a light one in the dark
    // appearance) that is the look made for such a ground. Words that still don't read turn plain black or white.
    if (onDark() !== isDark) for (const k of ["card", "text", "muted", "border", "good", "warning", "bad"]) out[k] ??= base(onDark())[k];
    for (const k of ["text", "muted"]) {
      if (least(toRgb(out[k] || base(isDark)[k])) >= ROLES[k].need) continue;
      out[k] = ["#000000", "#ffffff"].sort((a, b) => least(toRgb(b)) - least(toRgb(a)))[0];
    }
    const neutral = ({ rgb }) => { const { s, v } = rgbToHsv(rgb); return s < 0.18 || v < 0.12; };
    const roleWord = (w) => Object.entries(WORDS).some(([k, ws]) => k !== "brand" && ws.has(w));
    const accents = all.filter((c) => !used.has(c.name) && !GREYS.has(c.w[0]) && !c.w.some(roleWord) && !neutral(c));
    accents.sort((a, b) => rank(b) - rank(a));
    out.charts = [...new Set(accents.map((c) => c.css))].slice(0, 8);
    return out;
  };
  // A system with one theme is shown with it in both appearances.
  const L = pal(light, false), D = pal(dark || light, true);
  const fams = Object.values(model.type.families);
  const serif = fams.find((s) => /serif/i.test(s) && !/sans-serif/i.test(s)) || null;
  // The words' face: one the system calls body, text or sans, before any other that isn't a display or a heading face.
  const named = Object.entries(model.type.families).find(([k, s]) => /body|text|base|sans|copy/i.test(k) && !/mono/i.test(s))?.[1];
  const plain = Object.entries(model.type.families).find(([k, s]) => s !== serif && !/mono/i.test(s) && !/display|head|title/i.test(k))?.[1];
  const sans = named || plain || fams.find((s) => s !== serif && !/mono/i.test(s)) || fams.find((s) => s !== serif) || serif;
  const body = model.type.groups.flatMap((g) => g.styles).find((s) => /body|text|base|paragraph/i.test(s.name));
  const radius = model.radius.find((r) => /md|medium|card|default|base/i.test(r.name)) || model.radius[Math.floor(model.radius.length / 2)];
  const look = { system: { name, ...(id ? { designSystem: id } : {}) }, light: L, dark: D };
  if (sans || serif || body?.stack) look.fonts = { sans: body?.stack || sans || serif, serif: serif || body?.stack || sans };
  if (radius?.px != null && radius.px <= 32) look.corners = Math.round(radius.px);
  // its own names, so var(--tide) on a dashboard is the system's: {light: {tide: "#0f7173"}, dark: {...}}
  const steps = Object.fromEntries([...Object.entries(model.type.families || {}).map(([k, s]) => [`font-${k}`, s]), ...[...model.spacing, ...model.radius, ...model.others.flatMap((f) => f.tokens)].map((x) => [x.name, x.css])].filter(([, v]) => v));
  const names = (theme) => {
    const out = { ...steps }, first = model.themes[0].id;
    for (const c of model.colors.slice(0, 300)) { const v = colorIn(model, c.name, theme.id); if (v) out[c.name] = v.css; }
    for (const s of model.shadow?.tokens || []) { const v = s.values[theme.id] || s.values[first]; if (v) out[s.name] = v; }
    for (const o of model.olds || []) if (o.kind !== "style" && out[o.to] != null) out[o.name] = out[o.to];
    return out;
  };
  if (!before) look.names = { light: names(light), dark: names(dark || light) };
  const faces = fontRules(model, fontBase, before);
  if (faces) look.fontFaces = faces;
  return look;
}
