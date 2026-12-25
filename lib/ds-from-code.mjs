// OpenRender: a design system read from a code folder: CSS and SCSS variables and their themes, Tailwind (the v4 @theme
// block and the v3 config), JSON tokens (W3C, Style Dictionary, Tokens Studio, plain maps), fonts, components and logos,
// as the files of a design system (format: viewer/ds-compile.js, writes: lib/ds.mjs). No dependencies.
//
//   readCodeFolder(dir, {title, limits}) -> {title, files: {path: text | Buffer}, found: {colors, type, spacing, radius,
//     shadow, fonts, components, assets, sources}, notes: [sentence]}
//
// The folder can be from anyone, so it is only ever read as text. Nothing in it runs, is imported or is asked of the
// network; a link is never followed; files that tend to hold secrets aren't opened; names and values go through the
// same checks a save does (parseTokens), and what doesn't pass is left out and said, by name and never by its content.
// The same folder gives the same bytes: everything is read in a fixed order and nothing is dated.

import fs from "./files.mjs";
import os from "node:os";
import path from "node:path";
import { fontKind } from "./ds.mjs";
import { StoreError } from "./store.mjs";
import { CAPS, checkColor, checkLength, checkPath, checkStack, cleanName, colorIn, firstFamily, hexOf, luminance, parseTokens, rgbToHsv, sizeCap, toRgb } from "../viewer/ds-compile.js";

export const CODE_LIMITS = {
  entries: 20000,               // files and folders looked at
  depth: 24,                    // folders deep
  textFile: 2 << 20, text: 48 << 20,
  fontFile: 5 << 20, fonts: 40, fontBytes: 30 << 20,
  components: 120, source: 128 << 10,
  logos: 16, icons: 48, svg: 256 << 10, png: 2 << 20,
  notes: 40,
};

const BASE = "base";            // the values outside any theme, until the first theme's name is known
const DEEP = 16;                // how many references a value is followed through
const LONG = 2000;              // characters a value may grow to while its references are filled in
const isObj = (v) => v != null && typeof v === "object" && !Array.isArray(v);
const own = (o, k) => (isObj(o) && Object.prototype.hasOwnProperty.call(o, k) ? o[k] : undefined);
const unsafeKey = (k) => k === "__proto__" || k in Object.prototype;
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
// A path or a name as it may stand in a note or in Markdown.
const show = (s) => String(s).replace(/[^\p{L}\p{N} @$+=,()[\]._/-]/gu, "_").slice(0, 160);
const some = (list, n = 5) => `${list.slice(0, n).map(show).join(", ")}${list.length > n ? ` and ${list.length - n} more` : ""}`;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- the folder

const SKIP_DIRS = new Set(["node_modules", "bower_components", "dist", "build", "out", "output", "coverage", "target", "vendor", "venv", "pods", "tmp", "temp", "storybook-static", "test", "tests", "__tests__", "__mocks__", "__snapshots__", "__fixtures__", "fixtures", "e2e", "cypress", "deriveddata"]);
const SECRET = /(\.(pem|key|p12|pfx|jks|keystore|crt|cer|der|kdbx|ppk)$|^id_(rsa|dsa|ecdsa|ed25519)|htpasswd)/i;
const SECRET_NAME = /credential|secret|service-?account|passwords?/i;      // unless it is a component, a style or a picture
// Folders whose values are about showing the system, not the system: read last.
const ASIDE = /(^|\/)(examples?|demos?|docs?|www|website|stories|storybook|playground|sandbox|templates?|legacy|deprecated|archive)(\/|$)/i;

// Every plain file, the shallowest first: [{rel, base, ext, size}]. No link is followed, dot files aren't looked at.
function walk(root, lim, say, unread) {
  const files = [], out = [];
  let queue = [""], seen = 0, full = false, deep = false;
  while (queue.length && !full) {
    const next = [];
    for (const d of queue) {
      let list = [];
      try { list = fs.readdirSync(path.join(root, d), { withFileTypes: true }); } catch (e) { if (e.code !== "ENOENT") unread.add(d || "."); continue; }
      list.sort((a, b) => byText(a.name, b.name));
      for (const e of list) {
        if (e.name.startsWith(".")) continue;
        if (++seen > lim.entries) { full = true; break; }
        const rel = d ? `${d}/${e.name}` : e.name;
        if (e.isSymbolicLink()) {
          let to = null;
          try { to = fs.realpathSync(path.join(root, rel)); } catch {}
          if (to && to !== root && !to.startsWith(root + path.sep)) out.push(rel);
        } else if (e.isDirectory()) {
          if (SKIP_DIRS.has(e.name.toLowerCase())) continue;
          if (rel.split("/").length >= lim.depth) { deep = true; continue; }
          next.push(rel);
        } else if (e.isFile()) {
          const ext = path.extname(e.name).toLowerCase();
          if (!SECRET.test(e.name) && (!SECRET_NAME.test(e.name) || /^\.(tsx|jsx|vue|svelte|s?css|svg|png)$/.test(ext))) files.push({ rel, base: e.name, ext });
        }
      }
      if (full) break;
    }
    queue = next;
  }
  if (full) say(`The folder holds more than ${lim.entries} files and folders, so only the first ${lim.entries} were looked at, the ones nearest the top first.`);
  if (deep) say(`Folders more than ${lim.depth} deep were not looked at.`);
  if (out.length) say(`${out.length === 1 ? "A link leads" : `${out.length} links lead`} out of the folder and ${out.length === 1 ? "was" : "were"} not followed: ${some(out)}.`);
  const aside = (f) => (ASIDE.test(path.posix.dirname(f.rel)) ? 1 : 0);
  return files.map((f, i) => ({ f, i })).sort((a, b) => aside(a.f) - aside(b.f) || a.i - b.i).map((x) => x.f);
}

// One file's bytes, opened so that a link put in its place since isn't followed. null when it isn't one; {big} past max;
// {unread} when it is there and can't be read.
function readBytes(root, rel, max) {
  const file = path.join(root, rel);
  let fd;
  try {
    const dir = fs.realpathSync(path.dirname(file));
    if (dir !== root && !dir.startsWith(root + path.sep)) return null;
    const { O_RDONLY, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;
    fd = fs.openSync(file, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    const st = fs.fstatSync(fd);
    if (!st.isFile()) return null;
    if (st.size > max) return { big: true };
    const buf = Buffer.alloc(st.size);
    let at = 0;
    while (at < buf.length) { const n = fs.readSync(fd, buf, at, buf.length - at, at); if (!n) break; at += n; }
    return buf.subarray(0, at);
  } catch (e) { return ["ENOENT", "ENOTDIR", "ELOOP"].includes(e.code) ? null : { unread: true }; } finally { if (fd != null) try { fs.closeSync(fd); } catch {} }
}

// ---------- CSS and SCSS, as a scanner sees it: the variables with the blocks they stand in, and the @font-face rules

// {vars: [{name, value, frame}], scss: [{name, value}], faces: [{prop: value}]}. A frame is {sel, up}.
function scanCss(text, isScss) {
  const vars = [], scss = [], faces = [];
  let frame = null, face = null, depth = 0, buf = "", from = 0, paren = 0, i = 0;
  const n = text.length;
  const take = (to) => { if (buf.length < 20000) buf += text.slice(from, Math.min(to, from + 20000)); };
  const end = (at) => {
    take(at);
    const s = buf.trim();
    buf = ""; from = at + 1; paren = 0;
    if (!s || vars.length + scss.length >= 50000) return;
    const colon = s.indexOf(":");
    if (colon < 1) return;
    const name = s.slice(0, colon).trim().replace(/\\(?=[^0-9a-f])/gi, ""), value = s.slice(colon + 1).trim();
    if (!value || value.length > LONG || /[\s{}]/.test(name)) return;
    if (face) { if (/^[a-z-]+$/i.test(name)) face[name.toLowerCase()] = value; }
    else if (name.startsWith("--")) { if (frame) vars.push({ name: name.slice(2), value, frame }); }
    else if (isScss && name.startsWith("$") && !frame) scss.push({ name: name.slice(1), value });
  };
  while (i < n) {
    const c = text[i];
    if (c === "/" && text[i + 1] === "*") { take(i); const e = text.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; from = i; buf += " "; continue; }
    if (isScss && !paren && c === "/" && text[i + 1] === "/") { take(i); const e = text.indexOf("\n", i); i = e < 0 ? n : e; from = i; continue; }
    if (c === "\\") { i += 2; continue; }
    if (c === '"' || c === "'") { i++; while (i < n && text[i] !== c && text[i] !== "\n") i += text[i] === "\\" ? 2 : 1; i++; continue; }
    if (c === "#" && text[i + 1] === "{") { while (i < n && text[i] !== "}") i++; i++; continue; }      // SCSS: #{$x}
    if (c === "(") paren++;
    else if (c === ")") { if (paren) paren--; }
    else if (c === ";" && !paren) end(i);
    else if (c === "{") {
      take(i);
      const sel = buf.trim();
      buf = ""; from = i + 1; paren = 0; depth++;
      frame = { sel: sel.slice(0, 4000), up: frame, depth };
      if (/^@font-face$/i.test(sel) && faces.length < 2000) { face = {}; faces.push(face); }
    } else if (c === "}") { end(i); if (frame) { frame = frame.up; depth--; } face = null; }
    i++;
  }
  if (!frame) end(n);
  return { vars, scss, faces };
}

const ROOTS = /(^|[\s>])(:root|html|:host|body|\*)+(?=$|[\s>.[:])/gi;
const THEME_ATTR = /\[(?:data-(?:[\w-]{0,40}-)?(?:theme|mode|scheme)|theme|color-scheme)\s*[~|^$*]?=\s*["']?([\w-]{1,64})["']?\s*i?\s*\]/gi;
const THEME_CLASS = /\.(?:(dark|light)(?:-(?:mode|theme))?|theme-([\w-]{1,64})|([\w-]{1,57})-theme)(?![\w-])/gi;
// The theme one selector is about: "base" for the root itself, a theme's id, or null when it is about something else.
function themeOfPart(part) {
  let s = part.slice(0, 300).replace(/:not\([^()]*\)/gi, "").replace(/:(where|is)\(/gi, "").replace(/[()&]/g, "");
  const ids = new Set();
  s = s.replace(THEME_ATTR, (m, id) => { ids.add(id.toLowerCase()); return ""; });
  s = s.replace(THEME_CLASS, (m, a, b, c) => { ids.add((a || b || c).toLowerCase()); return ""; });
  const rooted = s !== (s = ` ${s} `.replace(ROOTS, "$1"));
  if (/[^\s>*]/.test(s) || ids.size > 1 || (!ids.size && !rooted)) return null;
  const id = [...ids][0];
  return !id || id === "default" ? BASE : id;
}
// The themes a block's values belong to, with the blocks around it: {ids, media}, or null when it isn't a theme's block.
function themesOf(frame) {
  if (!frame) return { ids: null, media: false };
  if (frame.themes !== undefined) return frame.themes;
  let r = null;
  const up = frame.depth > 12 ? null : themesOf(frame.up), s = frame.sel;
  if (up) {
    if (/^@theme\b/i.test(s)) r = { ids: [BASE], media: false };
    else if (/^@layer\b/i.test(s)) r = up;
    else if (/^@media\b/i.test(s)) {
      const m = /^@media\s+(?:(?:screen|all)\s+and\s+)?\(\s*prefers-color-scheme\s*:\s*(dark|light)\s*\)$/i.exec(s);
      if (m) r = { ids: up.ids && !up.ids.includes(BASE) ? up.ids : [m[1].toLowerCase()], media: true };
      else if (/^@media\s+(screen|all)$/i.test(s)) r = up;
    } else if (!s.startsWith("@")) {
      const ids = [...new Set(s.split(",").slice(0, 40).map(themeOfPart).filter(Boolean))];
      if (ids.length) {
        if (up.media && ids.includes(BASE)) r = { ids: up.ids, media: true };
        else if (up.ids && !up.media && ids.length === 1 && ids[0] === BASE) r = up;
        else r = { ids, media: false };
      }
    }
  }
  return (frame.themes = r);
}

// ---------- JavaScript and TypeScript, read as data: strings, numbers, objects and lists. Anything else is Code.

class Code { constructor(name = "", args = null) { this.name = name; this.args = args; } }
const LEFT_OUT = Symbol("what an object held that isn't plain data");
const MAX_TOKENS = 400000, JS_DEEP = 48;
const STATEMENT = /^(const|let|var|export|module|function|import|type|interface|return)$/;

// Tokens from `at`; with one: only the first bracket and what it holds.
function jsTokens(text, at = 0, one = false) {
  const out = [];
  let i = at, depth = 0;
  const n = text.length;
  const push = (t, v) => out.push({ t, v });
  while (i < n && out.length < MAX_TOKENS) {
    const c = text[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && text[i + 1] === "/") { const e = text.indexOf("\n", i); i = e < 0 ? n : e; continue; }
    if (c === "/" && text[i + 1] === "*") { const e = text.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1, s = "";
      while (j < n && text[j] !== c && text[j] !== "\n") { if (text[j] === "\\") { j++; s += text[j] === "n" ? "\n" : text[j] ?? ""; } else s += text[j]; j++; }
      if (text[j] !== c) { push("p", c); i++; continue; }
      push("s", s); i = j + 1; continue;
    }
    if (c === "`") {
      let j = i + 1, s = "", plain = true;
      while (j < n && text[j] !== "`") {
        if (text[j] === "\\") { s += text[j + 1] ?? ""; j += 2; continue; }
        if (text[j] === "$" && text[j + 1] === "{") { plain = false; let d = 1; j += 2; while (j < n && d) { if (text[j] === "{") d++; else if (text[j] === "}") d--; j++; } continue; }
        s += text[j++];
      }
      push(plain ? "s" : "c", s); i = j + 1; continue;
    }
    if (/[0-9]/.test(c) || (c === "." && /[0-9]/.test(text[i + 1] || ""))) { const m = /^(?:0x[0-9a-f]+|[\d_]*\.?\d*(?:e[+-]?\d+)?)/i.exec(text.slice(i, i + 40)); push("n", Number(m[0].replace(/_/g, ""))); i += m[0].length || 1; continue; }
    if (/[A-Za-z_$]/.test(c)) { let j = i + 1; while (j < n && /[\w$]/.test(text[j])) j++; push("i", text.slice(i, j)); i = j; continue; }
    if (c === "/") {
      const p = out.at(-1);
      if (!p || (p.t === "p" && !/^[)\]}]$/.test(p.v)) || (p.t === "i" && p.v === "return")) {
        let j = i + 1, set = false;
        while (j < n && text[j] !== "\n" && (set || text[j] !== "/")) { if (text[j] === "\\") j++; else if (text[j] === "[") set = true; else if (text[j] === "]") set = false; j++; }
        if (text[j] === "/") { push("c", ""); i = j + 1; while (i < n && /[a-z]/.test(text[i])) i++; continue; }
      }
    }
    const three = text.startsWith("...", i) ? "..." : text.startsWith("=>", i) ? "=>" : c;
    push("p", three); i += three.length;
    if (/^[([{]$/.test(three)) depth++;
    else if (/^[)\]}]$/.test(three)) { depth--; if (one && depth <= 0) break; }
  }
  return out;
}

class JsReader {
  constructor(tokens) { this.k = tokens; this.i = 0; this.consts = new Map(); }
  is(v, at = this.i) { const t = this.k[at]; return !!t && t.t === "p" && t.v === v; }
  word(v, at = this.i) { const t = this.k[at]; return !!t && t.t === "i" && t.v === v; }
  // Past the rest of an expression: to a , ; or the bracket that closes what it stands in. At the top of a file a new
  // statement ends it too, as many files leave out the ;
  skip(top = false) {
    let d = 0;
    for (; this.i < this.k.length; this.i++) {
      const t = this.k[this.i];
      if (top && !d && t.t === "i" && STATEMENT.test(t.v)) return;
      if (t.t !== "p") continue;
      if (t.v === "(" || t.v === "[" || t.v === "{") d++;
      else if (t.v === ")" || t.v === "]" || t.v === "}") { if (!d) return; d--; }
      else if (!d && (t.v === "," || t.v === ";")) return;
    }
  }
  expr(depth = 0) {
    const v = this.primary(depth);
    for (;;) {
      const t = this.k[this.i];
      if (!t || (t.t === "p" && [",", ";", ")", "]", "}"].includes(t.v))) return v;
      if (t.t === "i" && (t.v === "as" || t.v === "satisfies")) { this.i++; this.skip(depth === 0); return v; }
      if (t.t === "i" && depth === 0 && STATEMENT.test(t.v)) return v;
      this.skip(depth === 0);
      return new Code();
    }
  }
  primary(depth) {
    const t = this.k[this.i];
    if (!t) return new Code();
    if (depth > JS_DEEP) { this.skip(); return new Code(); }
    this.i++;
    if (t.t === "s" || t.t === "n") return t.v;
    if (t.t === "c") return new Code();
    if (t.t === "i") {
      if (t.v === "true") return true;
      if (t.v === "false") return false;
      if (t.v === "null" || t.v === "undefined") return null;
      return this.named(t.v, depth);
    }
    if (t.v === "-" && this.k[this.i]?.t === "n") return -this.k[this.i++].v;
    if (t.v === "{") return this.object(depth);
    if (t.v === "[") return this.list("]", depth);
    if (t.v === "(") { const l = this.list(")", depth); return this.is("=>") || l.length !== 1 ? new Code() : l[0]; }
    this.i--; this.skip();
    return new Code();
  }
  // a name, what it holds (brand.primary) or a call; only names the same file gives plain data are known
  named(name, depth) {
    let v = this.consts.has(name) ? this.consts.get(name) : new Code(name), full = name;
    for (;;) {
      if (this.is(".") && this.k[this.i + 1]?.t === "i") { const k = this.k[this.i + 1].v; full += `.${k}`; this.i += 2; v = this.member(v, k, full); }
      else if (this.is("[") && ["s", "n"].includes(this.k[this.i + 1]?.t) && this.is("]", this.i + 2)) { const k = String(this.k[this.i + 1].v); this.i += 3; v = this.member(v, k, full); }
      else if (this.is("(")) { this.i++; v = new Code(full, this.list(")", depth)); }
      else return v;
    }
  }
  member(v, k, full) { const x = v instanceof Code || unsafeKey(k) ? undefined : own(v, k); return x === undefined ? new Code(full) : x; }
  list(close, depth) {
    const out = [];
    while (this.i < this.k.length && !this.is(close)) {
      const at = this.i;
      if (this.is(",")) { this.i++; continue; }
      if (this.is("...")) { this.i++; const v = this.expr(depth + 1); if (Array.isArray(v)) out.push(...v.slice(0, 1000)); }
      else out.push(this.expr(depth + 1));
      if (this.i === at) this.i++;
    }
    this.i++;
    return out;
  }
  object(depth) {
    const o = Object.create(null);
    let code = 0;
    while (this.i < this.k.length && !this.is("}")) {
      const at = this.i, t = this.k[at];
      if (this.is(",")) { this.i++; continue; }
      if (this.is("...")) {
        this.i++;
        const v = this.expr(depth + 1);
        if (isObj(v) && !(v instanceof Code)) { for (const k of Object.keys(v)) o[k] = v[k]; code += v[LEFT_OUT] || 0; } else code++;
      } else if (["i", "s", "n"].includes(t.t) && this.is(":", at + 1)) {
        this.i += 2;
        const v = this.expr(depth + 1), k = String(t.v);
        if (!unsafeKey(k)) o[k] = v;
      } else if (t.t === "i" && (this.is(",", at + 1) || this.is("}", at + 1))) { this.i++; if (!unsafeKey(t.v)) o[t.v] = this.consts.get(t.v) ?? new Code(t.v); }
      else { this.skip(); code++; }
      if (this.i === at) this.i++;
    }
    this.i++;
    if (code) Object.defineProperty(o, LEFT_OUT, { value: code });
    return o;
  }
  // The whole file: its plain constants, and what it exports.
  file() {
    let d = 0, out = null;
    while (this.i < this.k.length) {
      const t = this.k[this.i];
      if (t.t === "p") { if (/^[([{]$/.test(t.v)) d++; else if (/^[)\]}]$/.test(t.v)) d = Math.max(0, d - 1); this.i++; continue; }
      if (d || t.t !== "i") { this.i++; continue; }
      if (/^(const|let|var)$/.test(t.v) && this.k[this.i + 1]?.t === "i") {
        const name = this.k[this.i + 1].v;
        this.i += 2;
        if (this.is(":")) { let a = 0; while (this.i < this.k.length && (a || !this.is("=")) && !this.is(";")) { if (this.is("{") || this.is("(")) a++; else if (this.is("}") || this.is(")")) a--; this.i++; } }
        if (this.is("=")) { this.i++; const v = this.expr(); if (!unsafeKey(name)) this.consts.set(name, v); }
      } else if (t.v === "export" && this.word("default", this.i + 1)) { this.i += 2; out = this.expr() ?? out; }
      else if (t.v === "module" && this.is(".", this.i + 1) && this.word("exports", this.i + 2) && this.is("=", this.i + 3)) { this.i += 4; out = this.expr() ?? out; }
      else this.i++;
    }
    return out;
  }
}
// The arguments of the call whose ( is at `at`, as data.
const callArgs = (text, at) => { const r = new JsReader(jsTokens(text, at, true)); r.i = 1; return r.list(")", 0); };

// ---------- values

// The CSS colour names, as tokens.json only takes numbers.
const NAMED = new Map("aliceblue f0f8ff antiquewhite faebd7 aqua 00ffff aquamarine 7fffd4 azure f0ffff beige f5f5dc bisque ffe4c4 black 000000 blanchedalmond ffebcd blue 0000ff blueviolet 8a2be2 brown a52a2a burlywood deb887 cadetblue 5f9ea0 chartreuse 7fff00 chocolate d2691e coral ff7f50 cornflowerblue 6495ed cornsilk fff8dc crimson dc143c cyan 00ffff darkblue 00008b darkcyan 008b8b darkgoldenrod b8860b darkgray a9a9a9 darkgreen 006400 darkgrey a9a9a9 darkkhaki bdb76b darkmagenta 8b008b darkolivegreen 556b2f darkorange ff8c00 darkorchid 9932cc darkred 8b0000 darksalmon e9967a darkseagreen 8fbc8f darkslateblue 483d8b darkslategray 2f4f4f darkslategrey 2f4f4f darkturquoise 00ced1 darkviolet 9400d3 deeppink ff1493 deepskyblue 00bfff dimgray 696969 dimgrey 696969 dodgerblue 1e90ff firebrick b22222 floralwhite fffaf0 forestgreen 228b22 fuchsia ff00ff gainsboro dcdcdc ghostwhite f8f8ff gold ffd700 goldenrod daa520 gray 808080 green 008000 greenyellow adff2f grey 808080 honeydew f0fff0 hotpink ff69b4 indianred cd5c5c indigo 4b0082 ivory fffff0 khaki f0e68c lavender e6e6fa lavenderblush fff0f5 lawngreen 7cfc00 lemonchiffon fffacd lightblue add8e6 lightcoral f08080 lightcyan e0ffff lightgoldenrodyellow fafad2 lightgray d3d3d3 lightgreen 90ee90 lightgrey d3d3d3 lightpink ffb6c1 lightsalmon ffa07a lightseagreen 20b2aa lightskyblue 87cefa lightslategray 778899 lightslategrey 778899 lightsteelblue b0c4de lightyellow ffffe0 lime 00ff00 limegreen 32cd32 linen faf0e6 magenta ff00ff maroon 800000 mediumaquamarine 66cdaa mediumblue 0000cd mediumorchid ba55d3 mediumpurple 9370db mediumseagreen 3cb371 mediumslateblue 7b68ee mediumspringgreen 00fa9a mediumturquoise 48d1cc mediumvioletred c71585 midnightblue 191970 mintcream f5fffa mistyrose ffe4e1 moccasin ffe4b5 navajowhite ffdead navy 000080 oldlace fdf5e6 olive 808000 olivedrab 6b8e23 orange ffa500 orangered ff4500 orchid da70d6 palegoldenrod eee8aa palegreen 98fb98 paleturquoise afeeee palevioletred db7093 papayawhip ffefd5 peachpuff ffdab9 peru cd853f pink ffc0cb plum dda0dd powderblue b0e0e6 purple 800080 rebeccapurple 663399 red ff0000 rosybrown bc8f8f royalblue 4169e1 saddlebrown 8b4513 salmon fa8072 sandybrown f4a460 seagreen 2e8b57 seashell fff5ee sienna a0522d silver c0c0c0 skyblue 87ceeb slateblue 6a5acd slategray 708090 slategrey 708090 snow fffafa springgreen 00ff7f steelblue 4682b4 tan d2b48c teal 008080 thistle d8bfd8 tomato ff6347 turquoise 40e0d0 violet ee82ee wheat f5deb3 white ffffff whitesmoke f5f5f5 yellow ffff00 yellowgreen 9acd32 transparent 00000000".match(/\S+ \S+/g).map((x) => x.split(" ")));

// The ) that closes the ( at `open`, or -1.
function closing(s, open) { let d = 0; for (let i = open; i < s.length; i++) { if (s[i] === "(") d++; else if (s[i] === ")" && !--d) return i; } return -1; }
function splitTop(s, sep = ",") {
  const out = []; let d = 0, q = null, from = 0;
  for (let i = 0; i < s.length; i++) { const c = s[i]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === "(") d++; else if (c === ")") d--; else if (c === sep && d <= 0) { out.push(s.slice(from, i).trim()); from = i + 1; } }
  out.push(s.slice(from).trim());
  return out;
}

// A colour as the grammar takes it, or null: names as hex, a mix worked out where that is exact.
function colorOf(v) {
  if (typeof v !== "string" || v.length > 300) return null;
  let s = v.trim().replace(/\s*\/\s*<alpha-value>\s*(?=\))/i, "");
  if (NAMED.has(s.toLowerCase())) return `#${NAMED.get(s.toLowerCase())}`;
  // rgba(#1e1442, 0.06): how Tokens Studio writes another colour made see-through
  const thin = /^rgba?\(\s*(#[0-9a-f]{3,8}|(?:rgb|hsl|lch|oklch)a?\([^()]*\))\s*,\s*([\d.]+%?)\s*\)$/i.exec(s);
  if (thin) { const c = toRgb(thin[1]), a = parseFloat(thin[2]) / (thin[2].endsWith("%") ? 100 : 1); return c && a >= 0 && a <= 1 ? hexOf({ ...c, a: c.a * a }) : null; }
  const changed = /^studio\((.*)\)$/i.exec(s);
  if (changed) return studioColor(splitTop(changed[1]));
  const mix = /^color-mix\(\s*in\s+([\w-]+)\s*,(.*)\)$/i.exec(s);
  if (mix) {
    const [a, b, more] = splitTop(mix[2]).map((x) => { const p = /^(.*?)\s+([\d.]+)%$/.exec(x); return { c: toRgb(colorOf(p ? p[1] : x) || ""), p: p ? Number(p[2]) / 100 : null }; });
    if (more || !a?.c || !b?.c) return null;
    const pa = a.p ?? (b.p != null ? 1 - b.p : 0.5);
    if (!(pa >= 0 && pa <= 1) || (a.p != null && b.p != null && Math.abs(a.p + b.p - 1) > 0.001)) return null;
    if (b.c.a === 0) return hexOf({ ...a.c, a: a.c.a * pa });
    if (a.c.a === 0) return hexOf({ ...b.c, a: b.c.a * (1 - pa) });
    if (mix[1].toLowerCase() !== "srgb" || a.c.a !== 1 || b.c.a !== 1) return null;
    const m = (k) => a.c[k] * pa + b.c[k] * (1 - pa);
    return hexOf({ r: m("r"), g: m("g"), b: m("b") });
  }
  const c = checkColor(s);
  return c.css && toRgb(c.css) ? c.css : null;
}

// A colour Tokens Studio changes ($extensions["studio.tokens"].modify), by its own rules (sd-transforms, color-modifiers):
// lighten and darken go the given part of the way to white or black, in lch the chroma goes down by it too; mix goes to
// another colour; alpha is how much of it is seen. [kind, space, amount, colour, the other colour] -> hex, or null.
const D50 = [0.96422, 1, 0.82521], TO_XYZ = [[0.4360747, 0.3850649, 0.1430804], [0.2225045, 0.7168786, 0.0606169], [0.0139322, 0.0971045, 0.7141733]];
function lchOf({ r, g, b }) {
  const lin = [r, g, b].map((x) => { const v = x / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  const [x, y, z] = TO_XYZ.map((m, i) => { const t = (m[0] * lin[0] + m[1] * lin[1] + m[2] * lin[2]) / D50[i]; return t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116; });
  const A = 500 * (x - y), B = 200 * (y - z);
  return [116 * y - 16, Math.hypot(A, B), ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360];
}
function hslOf({ r, g, b }) {
  const { h } = rgbToHsv({ r, g, b }), max = Math.max(r, g, b) / 255, min = Math.min(r, g, b) / 255, l = (max + min) / 2;
  return [l * 100, max === min ? 0 : ((max - min) / (1 - Math.abs(2 * l - 1))) * 100, h];
}
function studioColor([kind, space, amount, from, other]) {
  const c = toRgb(colorOf(from) || ""), n = numberOf(amount);
  if (!c || !(n >= 0 && n <= 1)) return null;
  if (kind === "alpha") return hexOf({ ...c, a: n });
  // (lightness, chroma or saturation, hue)
  const to = space === "lch" ? lchOf : space === "hsl" ? hslOf : null, back = ([l, q, h]) => toRgb(space === "lch" ? `lch(${round(l)} ${round(q)} ${round(h)})` : `hsl(${round(h)} ${round(q)}% ${round(l)}%)`);
  const give = (x, a = c.a) => { if (!x) return null; const w = (v) => Math.max(0, Math.min(255, v)); return hexOf({ r: w(x.r), g: w(x.g), b: w(x.b), a }); };
  if (kind === "mix") {
    const d = toRgb(colorOf(other) || "");
    if (!d) return null;
    const p = to ? to(c) : [c.r, c.g, c.b], q = to ? to(d) : [d.r, d.g, d.b], a = c.a + (d.a - c.a) * n;
    // a grey has no hue of its own; two hues meet the short way round
    if (to) { if (p[1] < 0.02) p[2] = q[2]; if (q[1] < 0.02) q[2] = p[2]; if (q[2] - p[2] > 180) q[2] -= 360; else if (p[2] - q[2] > 180) p[2] -= 360; }
    const m = p.map((v, i) => v + (q[i] - v) * n);
    return give(to ? back([m[0], m[1], (m[2] + 360) % 360]) : { r: m[0], g: m[1], b: m[2] }, a);
  }
  if (kind !== "lighten" && kind !== "darken") return null;
  if (!to) return give(Object.fromEntries(["r", "g", "b"].map((k) => [k, kind === "darken" ? c[k] * (1 - n) : c[k] + (255 - c[k]) * n])));
  const [l, q, h] = to(c);
  return give(back([kind === "darken" ? l * (1 - n) : l + (100 - l) * n, space === "lch" ? q * (1 - n) : q, h]));
}

// The channels of a colour without its function, as shadcn and others write them: "222 47% 11%".
const CHANNELS = /^[+-]?[\d.]+(?:%|deg)?(?:\s*,\s*|\s+)[+-]?[\d.]+%?(?:\s*,\s*|\s+)[+-]?[\d.]+(?:%|deg)?(?:\s*[/,]\s*[\d.]+%?)?$/;
const COLOURISH = /colou?r|background|foreground|(^|-)(bg|fg|rgb|hsl|primary|secondary|accent|brand|muted|border|ink|surface|success|danger|error|warning|info|destructive|card|popover|ring|text|neutral|gr[ae]y)(-|$)/i;
function channelsIn(name, v, wrappers) {
  if (!CHANNELS.test(v)) return null;
  let fn = wrappers.get(name);
  if (!fn && /^[\d.]+(?:deg)?[\s,]+[\d.]+%[\s,]+[\d.]+%/.test(v)) fn = "hsl";
  if (!fn && COLOURISH.test(name) && /^\d{1,3}[\s,]+\d{1,3}[\s,]+\d{1,3}(\D|$)/.test(v) && v.match(/\d+/g).slice(0, 3).every((x) => x <= 255)) fn = "rgb";
  return fn ? colorOf(`${fn}(${v})`) : null;
}

const round = (n) => { const r = Math.round(n * 10000) / 10000; return Object.is(r, -0) ? 0 : r; };
// The answer of a calc() of plain numbers and lengths: {n, u}, or null.
function calc(text) {
  const s = text.replace(/calc\(/gi, "(");
  const k = s.length > 400 ? null : s.match(/\s+|infinity|(?:\d+\.?\d*|\.\d+)(?:px|rem|em|%)?|[-+*/()]|[^\s]/gi)?.filter((x) => x.trim());
  if (!k) return null;
  let i = 0, deep = 0;
  const px = (a) => (a.u === "rem" ? { n: a.n * 16, u: "px" } : a);
  const add = (a, b, sg) => {
    if (!a || !b) return null;
    if (a.u !== b.u) { if (a.n === 0 && !a.u) a = { n: 0, u: b.u }; else if (b.n === 0 && !b.u) b = { n: 0, u: a.u }; else { a = px(a); b = px(b); } }
    return a.u === b.u ? { n: a.n + sg * b.n, u: a.u } : null;
  };
  const atom = () => {
    const t = k[i++];
    if (t === "(") { if (++deep > 20) return null; const v = sum(); if (k[i++] !== ")") return null; deep--; return v; }
    if (t === "-" || t === "+") { const v = atom(); return v && { n: t === "-" ? -v.n : v.n, u: v.u }; }
    if (/^infinity$/i.test(t || "")) return { n: 9999, u: "" };
    const m = /^([\d.]+)(px|rem|em|%)?$/i.exec(t || "");
    return m ? { n: parseFloat(m[1]), u: (m[2] || "").toLowerCase() } : null;
  };
  const product = () => {
    let a = atom();
    while (a && (k[i] === "*" || k[i] === "/")) {
      const op = k[i++], b = atom();
      if (!b) return null;
      if (op === "/") a = b.u || !b.n ? null : { n: a.n / b.n, u: a.u };
      else a = a.u && b.u ? null : { n: a.n * b.n, u: a.u || b.u };
    }
    return a;
  };
  const sum = () => { let a = product(); while (a && (k[i] === "+" || k[i] === "-")) { const op = k[i++]; a = add(a, product(), op === "+" ? 1 : -1); } return a; };
  const v = sum();
  return v && i === k.length && Number.isFinite(v.n) ? v : null;
}
// A length as the grammar takes it: {css, upTo?}. A clamp() is its largest, and says so.
function lengthOf(v) {
  if (typeof v !== "string") return null;
  let s = v.trim(), upTo = false;
  const cl = /^clamp\((.*)\)$/i.exec(s);
  if (cl) { const p = splitTop(cl[1]); if (p.length !== 3) return null; s = p[2]; upTo = true; }
  if (/^[\d.+-]/.test(s) && !/\s/.test(s)) { const c = checkLength(s.toLowerCase()); if (!c.css) return null; return { css: c.css, upTo }; }
  if (!/^(calc)?\(|^[\d.]/i.test(s)) return null;
  const r = calc(s);
  if (r && !r.u && r.n !== 0) { const c = checkLength(String(round(r.n))); return c.css ? { css: c.css, upTo, bare: true } : null; }
  return r ? { css: r.n === 0 ? "0" : `${round(r.n)}${r.u}`, upTo } : null;
}
const numberOf = (v) => { const s = String(v).trim(); if (/^-?(?:\d+\.?\d*|\.\d+)$/.test(s)) return parseFloat(s); const r = /^calc\(/i.test(s) ? calc(s) : null; return r && !r.u ? round(r.n) : null; };
const WEIGHTS = { thin: 100, hairline: 100, extralight: 200, ultralight: 200, light: 300, normal: 400, regular: 400, book: 400, roman: 400, medium: 500, semibold: 600, demibold: 600, demi: 600, bold: 700, extrabold: 800, ultrabold: 800, black: 900, heavy: 900 };
const weightOf = (v) => { const s = String(v).trim().toLowerCase(); const n = WEIGHTS[s.replace(/[\s_-]+|italic/g, "") || "regular"] ?? (/^\d{1,4}$/.test(s) ? Number(s) : null); return n >= 1 && n <= 1000 ? n : null; };
const spacingOf = (v) => { if (/^normal$/i.test(v)) return "0"; const p = /^(-?[\d.]+)%$/.exec(String(v).trim()); if (p) return `${round(p[1] / 100)}em`; return lengthOf(v)?.css || null; };

// ---------- names, and what a name and a value say a token is

// A part of a name made from a key of someone's object: only what a token's name may hold.
const keyName = (k) => String(k).trim().replace(/^[$@]+/, "").replace(/[^A-Za-z0-9_.-]+/g, "-").replace(/^[^A-Za-z0-9]+|-+$/g, "");
const kebab = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1-$2").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();

const FAMILY_OF = [                                    // by name, for a value that is a length, a number or plain text
  ["style", /^text-(?!align|color|indent|decor|transform|shadow|width|underline)|font-?size|type-?scale|(^|-)fs-/],
  ["lineHeight", /line-?height|^leading-|(^|-)lh-/],
  ["letterSpacing", /letter-?spacing|^tracking-/],
  ["fontWeight", /font-?weight|^weight-/],
  ["radius", /radi(us|i)|rounded|corner/],
  ["borderWidth", /border-?width|stroke-?width|^(border|stroke)-(thin|thick|\d)/],
  ["breakpoint", /breakpoint|^screens?-|(^|-)bp-/],
  ["blur", /blur/],
  ["spacing", /(^|-)(space|spacing|gap|gutter|padding|margin|inset|stack|inline)s?(-|$)/],
  ["zIndex", /z-?index|(^|-)z-|(^|-)layer(-|$)/],
  ["opacity", /opacity|(^|-)alpha(-|$)/],
  ["motion", /duration|eas(e|ing)|motion|transition|animat|delay|timing/],
];
const SHADOWY = /^(inset\s+)?-?[\d.]+(px|rem|em)?\s+-?[\d.]+(px|rem|em)?\s+[^;]*(#|rgb|hsl|oklch|oklab|lab|lch|color)/i;      // 0 0 0 3px #1f5fa8, whatever its name
const STACK_NAME = /font-?famil|typeface|(^|-)(font|ff|family)s?(-|$)/;
const JSON_TYPE = {
  color: "color", fontfamily: "family", fontfamilies: "family", fontsize: "style", fontsizes: "style", typography: "style", lineheight: "lineHeight", lineheights: "lineHeight",
  fontweight: "fontWeight", fontweights: "fontWeight", letterspacing: "letterSpacing", spacing: "spacing", space: "spacing", borderradius: "radius", radius: "radius", borderwidth: "borderWidth",
  opacity: "opacity", boxshadow: "shadow", shadow: "shadow", duration: "motion", cubicbezier: "motion", time: "motion", sizing: "size", gradient: "gradient",
};

// What a token is and its value as tokens.json takes it: {family, css, upTo?}, or null.
function placeValue(name, v, hint, wrappers) {
  const low = kebab(name);
  if (!hint || hint === "color") {
    const c = colorOf(v) || channelsIn(name, v, wrappers);
    if (c) return { family: "color", css: c };
    if (hint) return null;
  }
  const named = FAMILY_OF.find(([, re]) => re.test(low))?.[0];
  const family = hint || (STACK_NAME.test(low) && (!named || /famil/.test(low)) ? "family" : /shadow|elevation/.test(low) || (!named && SHADOWY.test(v)) ? "shadow" : /^(repeating-)?(linear|radial|conic)-gradient\(/i.test(v) ? "gradient" : named);
  if (family === "family") return checkStack(v).css && /[A-Za-z]/.test(v) && !/^(normal|italic|\d)/i.test(v) ? { family, css: v.trim() } : null;
  if (family === "shadow") {
    const css = splitTop(v).map((x) => splitTop(x, " ").filter(Boolean).map((w) => { const c = NAMED.has(w.toLowerCase()) || /^color-mix\(|^rgba?\(\s*(#|[a-z])/i.test(w) ? colorOf(w) : null; return c || (/^-?calc\(/i.test(w) ? lengthOf(w)?.css : null) || w; }).join(" ")).join(", ");
    return /^(none|.*\d.*)$/i.test(css) ? { family, css } : null;
  }
  if (family === "motion") return /^-?[\d.]+m?s$|^(linear|ease(-in)?(-out)?)$|^(cubic-bezier|linear|steps)\([\d\s.,%a-z-]+\)$/i.test(v) || (/\d\s*m?s\b/.test(v) && /^[\w\s.,()%-]+$/.test(v)) ? { family, css: v.trim() } : null;
  if (family === "gradient") return { family, css: v.trim() };
  if (family === "fontWeight") { const w = weightOf(v); return w && { family, css: String(w) }; }
  if (family === "zIndex" || family === "opacity") { const n = numberOf(v); return n != null ? { family, css: String(n) } : family === "opacity" && /^[\d.]+%$/.test(v) ? { family, css: String(round(parseFloat(v) / 100)) } : null; }
  if (family === "lineHeight") { const n = numberOf(v); const l = n == null ? lengthOf(v) : null; return n != null ? { family, css: String(n) } : l && { family, css: l.css }; }
  if (family === "letterSpacing") { const l = spacingOf(v); return l && { family, css: l }; }
  // a length with a name that says nothing of it is a size; a bare number is only a length where the token says it is one
  const l = lengthOf(v);
  if (!l || (!hint && (l.bare || (/^-?[\d.]+$/.test(v.trim()) && v.trim() !== "0")))) return null;
  return { family: family || "size", css: l.css, upTo: l.upTo };
}

// ---------- what is gathered

class Gathered {
  constructor() { this.defs = new Map(); this.goes = new Map(); this.wrappers = new Map(); this.joint = new Set(); this.picked = null; }
  // One value a file gives a name in a theme. Within a file the last wins, a theme's own block before the media query.
  add(name, file, theme, raw, { media = false, hint, usage, extra, quiet } = {}) {
    if (!name || name.length > 120 || raw == null || this.defs.size > 20000) return;
    const value = String(raw).trim().replace(/(?<!\s)\s*!(important|default|global)\b/gi, "").trim();
    if (!value || value.length > LONG || /^(initial|inherit|unset|revert|revert-layer)$/i.test(value) || refOf(value) === name) return;
    let d = this.defs.get(name);
    if (!d) this.defs.set(name, (d = { name, files: new Map() }));
    if (!d.files.has(file)) d.files.set(file, new Map());
    const m = d.files.get(file);
    const put = (th, v) => { const cur = m.get(th); if (!cur || !(media && !cur.media)) m.set(th, { raw: v, media }); };
    const ld = /^light-dark\((.*)\)$/i.exec(value), two = ld ? splitTop(ld[1]) : null;
    if (two?.length === 2) { put(theme, two[0]); if (theme === BASE) put("dark", two[1]); } else put(theme, value);
    if (hint && !d.hint) d.hint = hint;
    if (usage && !d.usage) d.usage = usage;
    if (extra && !d.extra) d.extra = extra;
    if (quiet) d.quiet = true;
  }
  // Which file's values count for each name: the first that gives it a value of its own; others only add themes.
  pick() {
    this.picked = new Map();
    this.clashes = new Map();
    for (const d of this.defs.values()) {
      const list = [...d.files];
      const lead = list.find(([, m]) => m.has(BASE)) || list[0];
      const themes = new Map([...lead[1]].map(([t, x]) => [t, x.raw]));
      for (const [f, m] of list) {
        if (f === lead[0]) continue;
        if (m.has(BASE) && lead[1].has(BASE)) { if (m.get(BASE).raw !== lead[1].get(BASE).raw) this.clashes.set(d.name, lead[0]); continue; }
        for (const [t, x] of m) if (!themes.has(t)) themes.set(t, x.raw);
      }
      this.picked.set(d.name, { ...d, file: lead[0], files: list.map(([f]) => f), themes });
    }
    this.memo = new Map();
  }
  raw(name, theme) { const d = this.picked.get(name); return d ? d.themes.get(theme) ?? d.themes.get(BASE) ?? [...d.themes.values()][0] : undefined; }
  // A value with its var()s filled in, or null when one of them leads nowhere, in a circle or grows without end.
  fill(text, theme, stack = []) {
    let s = text, guard = 0;
    for (;;) {
      const at = s.search(/var\(/i);
      if (at < 0) return s;
      const to = closing(s, at + 3);
      if (to < 0 || ++guard > 60) return null;
      const inner = s.slice(at + 4, to), comma = inner.indexOf(","), name = (comma < 0 ? inner : inner.slice(0, comma)).trim().replace(/^--/, "").replace(/\\/g, "");
      let v = this.value(name, theme, stack);
      if (v == null && comma >= 0) v = this.fill(inner.slice(comma + 1).trim(), theme, stack);
      if (v == null) return null;
      s = s.slice(0, at) + v + s.slice(to + 1);
      if (s.length > LONG) return null;
    }
  }
  value(name, theme, stack = []) {
    const key = `${theme} ${name}`;
    if (this.memo.has(key)) return this.memo.get(key);
    const raw = this.raw(name, theme);
    if (raw == null || stack.length >= DEEP || stack.includes(name)) return null;
    const v = this.fill(raw, theme, [...stack, name]);
    this.memo.set(key, v);
    return v;
  }
}
// The one name a value stands for: var(--x), or hsl(var(--x)) with nothing else in it.
function refOf(v) {
  const m = /^(?:(?:hsla?|rgba?|oklch|oklab|lab|lch)\(\s*)?var\(\s*--([\w$.\\-]+)\s*\)(?:\s*(?:\/\s*<alpha-value>\s*)?\))?$/i.exec(v);
  return m ? m[1].replace(/\\/g, "") : null;
}

// ---------- the readers

function readCss(f, text, g, ctx) {
  const isScss = /^\.s[ac]ss$/.test(f.ext);
  const { vars, scss, faces } = scanCss(text, isScss);
  // an SCSS variable is kept under its $name, so $primary and --primary stay two things
  const sass = (v) => v.replace(/#\{\s*\$([\w-]+)\s*\}/g, "var(--$$$1)").replace(/(^|[^\w$-])\$([\w-]+)/g, "$1var(--$$$2)");
  for (const { name, value, frame } of vars) {
    if (name.startsWith("tw-") || name.startsWith("_") || name.includes("*")) continue;
    const t = themesOf(frame);
    if (!t?.ids) continue;
    let ids = t.ids;
    if (ids.includes(BASE) && ids.length > 1) { for (const id of ids) if (id !== BASE) g.joint.add(id); ids = ids.filter((id) => id === BASE || (id !== "light" && id !== "dark")); }
    for (const id of ids) g.add(name, f.rel, id, isScss ? sass(value) : value, { media: t.media });
  }
  if (isScss && /var|token|theme|colou?r|typo|font|spac|setting|abstract|config|global|base|palette|design|radi|shadow/i.test(f.rel)) {
    let maps = 0;
    for (const { name, value } of scss) if (value.startsWith("(")) maps++; else if (!/[{}]|@|\b(map|math|color|darken|lighten|mix|rgba?\(\s*\$)/.test(value)) g.add(`$${name}`, f.rel, BASE, sass(value));
    if (maps) ctx.say(`${show(f.rel)}: ${count(maps, "SCSS map")} not read; only plain $variables are.`);
  }
  // h1 { @apply font-serif text-display; } : that size goes with that family
  for (const m of text.matchAll(/@apply\s{1,9}([^;{}]{1,400})/g)) { const w = m[1].split(/\s+/), fam = w.find((x) => /^font-[a-z][\w-]*$/i.test(x) && !weightOf(x.slice(5))); if (fam) for (const x of w) if (/^text-[a-z0-9][\w-]*$/i.test(x) && !g.goes.has(x)) g.goes.set(x, fam.slice(5)); }
  for (const x of faces) if (x["font-family"] && x.src) ctx.faces.push({ file: f.rel, ...x, family: x["font-family"] });
}
const wrappersIn = (text, g) => { for (const m of text.matchAll(/\b(hsl|rgb|oklch|oklab|lab|lch)a?\(\s{0,9}var\(\s{0,9}--([\w-]{1,120})/gi)) if (!g.wrappers.has(m[2])) g.wrappers.set(m[2], m[1].toLowerCase()); };

const GENERIC = /(^|,\s*)(serif|sans-serif|monospace|system-ui|ui-[\w-]+|cursive)\s*$/i;
const genericFor = (name) => (/mono|code|courier|consol/i.test(name) ? "monospace" : /serif|playfair|merriweather|lora|garamond|georgia|baskerville|slab|times|fraunces/i.test(name) && !/sans/i.test(name) ? "serif" : "sans-serif");
const bareFamily = (s) => String(s).trim().replace(/^["']|["']$/g, "").replace(/["'`;{}<>\\()]/g, "").trim().slice(0, 100);
const oneFamily = (s) => { const b = bareFamily(s); return !b ? "" : /^var\(/i.test(String(s).trim()) ? String(s).trim() : /^[A-Za-z][\w-]*$/.test(b) ? b : `"${b}"`; };
function stackOf(list, name) {
  const out = list.filter((x) => typeof x === "string").flatMap((x) => splitTop(x)).map(oneFamily).filter(Boolean);
  if (out.length && !GENERIC.test(out.join(", ")) && !/^var\(/.test(out.at(-1))) out.push(genericFor(`${name} ${out[0]}`));
  return out.join(", ");
}

// A Tailwind v3 config: theme, then theme.extend on top, the six parts a design system holds.
function readTailwind(f, text, g, ctx) {
  const tokens = jsTokens(text);
  if (tokens.length >= MAX_TOKENS) { ctx.say(`${show(f.rel)} is too long to read as a config.`); return; }
  const js = new JsReader(tokens);
  let cfg = js.file();
  for (let i = 0; cfg instanceof Code && i < 4; i++) cfg = cfg.args?.find((a) => isObj(a)) ?? null;
  const theme = own(cfg, "theme");
  if (!isObj(theme) || theme instanceof Code) { if (/\btheme\b/.test(text)) ctx.say(`${show(f.rel)}: its theme is made by code, which is never run, so it was not read.`); return; }
  let code = theme[LEFT_OUT] || 0;
  const str = (v) => (typeof v === "string" ? v : typeof v === "number" ? `${v}` : null);
  const add = (name, v, hint, extra) => { if (v instanceof Code) code++; else if (str(v) != null) g.add(name, f.rel, BASE, str(v), { hint, extra }); };
  const flat = (o, prefix, each, depth = 0) => {
    if (o == null) return;
    if (o instanceof Code || depth > 8) { code++; return; }
    if (!isObj(o)) return;
    code += o[LEFT_OUT] || 0;
    for (const k of Object.keys(o)) {
      const part = k === "DEFAULT" ? "" : keyName(k);
      if (k !== "DEFAULT" && !part) continue;
      const name = [prefix, part].filter(Boolean).join("-"), v = o[k];
      if (isObj(v) && !(v instanceof Code)) flat(v, name, each, depth + 1); else if (name) each(name, v);
    }
  };
  const ext = own(theme, "extend");
  if (ext instanceof Code) code++;
  for (const t of [ext, theme]) {
    if (!isObj(t) || t instanceof Code) continue;
    if (t !== theme) code += t[LEFT_OUT] || 0;
    flat(own(t, "colors"), "", (n, v) => add(n, v, "color"));
    flat(own(t, "spacing"), "spacing", (n, v) => add(n, v, "spacing"));
    flat(own(t, "borderRadius"), "radius", (n, v) => add(n, v, "radius"));
    flat(own(t, "boxShadow"), "shadow", (n, v) => add(n, Array.isArray(v) ? v.filter((x) => typeof x === "string").join(", ") : v, "shadow"));
    flat(own(t, "fontFamily"), "font", (n, v) => {
      const s = v instanceof Code ? null : stackOf(Array.isArray(v) ? (Array.isArray(v[0]) ? v[0] : v) : [v], n);
      if (s) g.add(n, f.rel, BASE, s, { hint: "family" }); else code++;
    });
    flat(own(t, "fontSize"), "text", (n, v) => {
      if (!Array.isArray(v)) return add(n, v, "style");
      const more = isObj(v[1]) && !(v[1] instanceof Code) ? v[1] : { lineHeight: v[1] };
      add(n, v[0], "style", { lineHeight: str(own(more, "lineHeight")), letterSpacing: str(own(more, "letterSpacing")), fontWeight: str(own(more, "fontWeight")) });
    });
  }
  if (code) ctx.say(`${show(f.rel)}: ${count(code, "entry is", "entries are")} code (a call, a spread or an imported value). Code is never run, so ${code === 1 ? "it was" : "they were"} left out.`);
}

// JSON tokens. A reference {a.b} becomes var(--a-b), so one resolver follows them all.
const asVar = (p) => `var(--${p.split(".").map((x) => x.trim()).filter((x) => x !== "value" && x !== "$value" && x !== "$root").map(keyName).filter(Boolean).join("-")})`;
const refs = (s) => s.replace(/\{([^{}]{1,300})\}/g, (m, p) => asVar(p));
function jsonCss(v, depth = 0) {
  if (typeof v === "number") return Number.isFinite(v) ? `${v}` : null;
  if (typeof v === "string") return refs(v);
  if (!isObj(v) || depth > 4) return null;
  if (typeof own(v, "unit") === "string" && ["number", "string"].includes(typeof own(v, "value"))) return refs(`${v.value}${v.unit}`);
  const sp = own(v, "colorSpace"), c = own(v, "components");
  if (typeof sp === "string" && Array.isArray(c) && c.length === 3) {
    const a = own(v, "alpha"), tail = typeof a === "number" && a < 1 ? ` / ${a}` : "", p = c.map((x) => (typeof x === "number" ? x : "none"));
    if (sp === "hsl") return `hsl(${p[0]} ${p[1]}% ${p[2]}%${tail})`;
    return /^(oklch|oklab|lab|lch)$/.test(sp) ? `${sp}(${p.join(" ")}${tail})` : `color(${sp} ${p.join(" ")}${tail})`;
  }
  return typeof own(v, "hex") === "string" ? v.hex : null;
}
const px = (v) => { const s = jsonCss(v); return s != null && /^-?[\d.]+$/.test(s) && Number(s) !== 0 ? `${s}px` : s; };
function jsonShadow(v) {
  if (typeof v === "string") return refs(v);
  const one = (x) => {
    if (typeof x === "string") return refs(x);
    if (!isObj(x)) return null;
    const p = [own(x, "offsetX") ?? own(x, "x") ?? 0, own(x, "offsetY") ?? own(x, "y") ?? 0, own(x, "blur") ?? 0, own(x, "spread") ?? 0].map(px), c = jsonCss(own(x, "color") ?? "#000000");
    return p.some((y) => y == null) || !c ? null : `${own(x, "inset") === true || own(x, "type") === "innerShadow" ? "inset " : ""}${p.join(" ")} ${c}`;
  };
  const list = (Array.isArray(v) ? v.slice(0, 12) : [v]).map(one);
  return list.length && list.every(Boolean) ? list.join(", ") : null;
}
// Someone's words about a token or a component, as one plain line: no tags, no links or pictures to load, no Markdown.
const cleanUsage = (s) => (typeof s === "string" ? s.slice(0, 4000).replace(/<\/?[a-z][^<>]{0,200}>/gi, "").replace(/!?\[([^[\]]{0,200})\]\([^()\s]{0,500}\)/g, "$1").replace(/\b[a-z][a-z0-9+.-]{1,20}:\/\/\S+/gi, "").replace(/[[\]]/g, "").replace(/^[\s#>*+-]+/, "").replace(/[^\p{L}\p{N}\p{P} ]+/gu, " ").replace(/[<>`{}\\]/g, "").replace(/\s+/g, " ").trim().slice(0, 240) : undefined) || undefined;

function readJson(f, text, g, ctx) {
  let data;
  try { data = JSON.parse(text.replace(/^\uFEFF/, "")); } catch { ctx.say(`${show(f.rel)} is not valid JSON, so it was not read.`); return; }
  if (!isObj(data)) return;
  const studio = Array.isArray(own(data, "$themes")) || isObj(own(data, "$metadata"));
  const said = /"(\$value|value)"\s*:/.test(text);
  const inName = /(^|[._-])(dark|light)([._-]|$)/i.exec(f.base.replace(/\.json$/i, ""));
  let composite = 0, deep = false, left = 60000;
  const put = (p, node, value, type, theme) => {
    const name = p.map(keyName).filter(Boolean).join("-");
    let hint = JSON_TYPE[String(type || "").toLowerCase().replace(/[^a-z]/g, "")], css = null, extra;
    if (hint === "style" && isObj(value) && own(value, "unit") == null) {
      const x = (k) => jsonCss(own(value, k)), fam = own(value, "fontFamily");
      css = px(own(value, "fontSize"));
      extra = { lineHeight: x("lineHeight"), letterSpacing: px(own(value, "letterSpacing")), fontWeight: x("fontWeight"), family: Array.isArray(fam) ? stackOf(fam, "") : typeof fam === "string" ? (/\{/.test(fam) ? refs(fam) : stackOf([fam], "")) : null };
    } else if (hint === "shadow") css = jsonShadow(value);
    else if (hint === "family") css = Array.isArray(value) ? stackOf(value.map((x) => (typeof x === "string" ? refs(x) : x)), name) : typeof value === "string" ? (/\{/.test(value) ? refs(value) : stackOf([value], name)) : null;
    else if (Array.isArray(value)) { if (hint === "motion" && value.length === 4 && value.every((x) => typeof x === "number")) css = `cubic-bezier(${value.join(", ")})`; else if (value.every((x) => typeof x === "string") && STACK_NAME.test(kebab(name))) { css = stackOf(value, name); hint = "family"; } }
    else css = jsonCss(value);
    if (css == null) { composite++; return; }
    const how = hint === "color" && own(own(own(node, "$extensions"), "studio.tokens"), "modify");
    if (isObj(how)) css = `studio(${[own(how, "type"), own(how, "space") || "lch", own(how, "value"), css, ...(own(how, "color") != null ? [own(how, "color")] : [])].map((x) => refs(String(x ?? "")).trim()).join(", ")})`;
    // a bare number is pixels where the type or the name says a length; in a plain map the name has to say so
    if (/^-?[\d.]+$/.test(css) && !hint) { const n = FAMILY_OF.find(([, re]) => re.test(kebab(name)))?.[0]; if (["style", "radius", "spacing", "borderWidth", "breakpoint"].includes(n)) hint = n; else if (String(type).toLowerCase() === "dimension") css = `${css}px`; }
    g.add(name, f.rel, theme, css, { hint, usage: cleanUsage(own(node, "$description") ?? own(node, "description") ?? own(node, "comment")), extra });
  };
  const groups = (o) => isObj(o) && Object.keys(o).length > 0 && own(o, "$value") === undefined && !(said && typeof own(o, "value") !== "object" && own(o, "value") !== undefined) && Object.values(o).some((x) => typeof x === "object" || typeof x === "string");
  const visit = (node, p, type, theme, depth) => {
    if (--left < 0 || depth > 24) { deep = true; return; }
    const $v = own(node, "$value"), v = own(node, "value"), ty = own(node, "$type") ?? (typeof own(node, "type") === "string" ? node.type : undefined) ?? type;
    if ($v !== undefined) { put(p, node, $v, ty, theme); return; }
    if (v !== undefined && (!isObj(v) || typeof own(node, "type") === "string")) { put(p, node, v, ty, theme); return; }
    // light and dark side by side, holding the same names: themes, not names
    const li = own(node, "light"), da = own(node, "dark");
    const both = groups(li) && groups(da) && Object.keys(li).some((k) => own(da, k) !== undefined);
    for (const k of Object.keys(node)) {
      if (unsafeKey(k) || (k.startsWith("$") && k !== "$root")) continue;
      const x = node[k];
      const set = both && (k === "light" || k === "dark") ? k : null;
      const at = set || k === "$root" || (studio && depth === 0) ? p : [...p, k];
      const th = set || (studio && depth === 0 && /(^|[/ _-])(dark|light)$/i.test(k) ? /(dark|light)$/i.exec(k)[0].toLowerCase() : theme);
      if (isObj(x)) visit(x, at, ty, th, depth + 1);
      else if (!said && p.length && (typeof x === "string" || typeof x === "number" || (Array.isArray(x) && x.every((y) => typeof y === "string")))) put(at, null, x, undefined, th);
    }
  };
  visit(data, [], undefined, inName ? inName[2].toLowerCase() : BASE, 0);
  if (composite && said) ctx.say(`${show(f.rel)}: ${count(composite, "token")} of a kind a design system has no place for (a border, a transition and the like), or with no value, left out.`);
  if (deep) ctx.say(`${show(f.rel)} is nested or long past reading; the rest of it was left out.`);
}

// next/font: the family behind the variable a layout hands to the CSS.
function readNextFont(f, text, g, ctx) {
  const alias = new Map();
  for (const m of text.matchAll(/import\s{1,9}\{([^{}]{1,600})\}\s{1,9}from\s{1,9}["']next\/font\/google["']/g)) for (const x of m[1].split(",")) { const p = /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(x); if (p) alias.set(p[2] || p[1], p[1].replace(/_/g, " ")); }
  for (const m of text.matchAll(/import\s{1,9}(\w{1,60})\s{1,9}from\s{1,9}["']next\/font\/local["']/g)) alias.set(m[1], null);
  if (!alias.size) return;
  let n = 0;
  for (const m of text.matchAll(/=\s{0,9}([A-Za-z_]\w{0,60})\s{0,9}\(/g)) {
    if (!alias.has(m[1]) || ++n > 20) continue;
    const [o] = callArgs(text, m.index + m[0].length - 1);
    if (!isObj(o) || o instanceof Code) continue;
    const src = own(o, "src");
    const list = (Array.isArray(src) ? src : src != null ? [{ path: src, weight: own(o, "weight"), style: own(o, "style") }] : []).filter((x) => typeof own(x, "path") === "string");
    const family = alias.get(m[1]) || (list[0] ? faceOfFile(list[0].path.split("/").pop()).family : null);
    if (!family) continue;
    const v = own(o, "variable"), name = typeof v === "string" && cleanName(v) ? cleanName(v) : `font-${kebab(family)}`;
    g.add(name, f.rel, BASE, stackOf([family], name), { hint: "family", quiet: true });
    for (const x of list) ctx.faces.push({ file: f.rel, family, src: `url("${x.path.replace(/["\\]/g, "")}")`, "font-weight": typeof x.weight === "string" ? x.weight : undefined, "font-style": typeof x.style === "string" ? x.style : undefined });
    if (alias.get(m[1])) ctx.google.add(bareFamily(family));
  }
}

// ---------- fonts

const FONT_EXT = /^\.(woff2|woff|ttf|otf)$/;
const ICON_FONT = /icon|awesome|glyph|^fa-|^fa\d|symbols/i;
// What a font file's name says: BrandSans-SemiBoldItalic.woff2 -> Brand Sans, 600, italic
function faceOfFile(base) {
  const stem = base.replace(/\.[^.]+$/, "");
  const re = /[-_ ]?(extra[-_ ]?light|ultra[-_ ]?light|semi[-_ ]?bold|demi[-_ ]?bold|extra[-_ ]?bold|ultra[-_ ]?bold|thin|light|regular|medium|bold|black|heavy|book|italic|oblique|variablefont[\w,-]*|variable|vf|wght|latin(?:-ext)?|subset|webfont|[1-9]00|normal)(?=$|[-_ [(]|[A-Z])/gi;
  const words = (stem.match(re) || []).map((x) => x.toLowerCase().replace(/[-_ ]/g, ""));
  const named = words.map((w) => WEIGHTS[w] ?? (/^[1-9]00$/.test(w) ? Number(w) : null)).find((x) => x != null);
  const family = bareFamily(stem.replace(re, "").replace(/\[.*?\]/g, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]+/g, " ").replace(/\s+/g, " ")) || bareFamily(stem) || "Font";
  return { family, weight: words.some((w) => /^(variable|vf|wght)/.test(w)) ? "100 900" : String(named ?? 400), style: words.includes("italic") ? "italic" : words.includes("oblique") ? "oblique" : "normal" };
}

function gatherFonts(ctx) {
  const { files, lim, say, read } = ctx;
  const there = new Map(files.map((f) => [f.rel, f]));
  const fontFiles = files.filter((f) => FONT_EXT.test(f.ext));
  // The file a url() in `from` means, looked for where bundlers look; only ever one the walk found.
  const find = (url, from) => {
    let u = url.replace(/[?#].*$/, "");
    try { u = decodeURIComponent(u); } catch {}
    const dir = path.posix.dirname(from), tries = [], ups = [];
    for (let d = dir; ; d = path.posix.dirname(d)) { ups.push(d === "." ? "" : d + "/"); if (d === "." || d === "/") break; }
    if (u.startsWith("/")) for (const a of ups) tries.push(`${a}public${u}`, `${a}static${u}`, `${a}${u.slice(1)}`);
    else if (/^[~@]\//.test(u)) for (const a of ups) tries.push(`${a}src/${u.slice(2)}`, `${a}${u.slice(2)}`);
    else { const j = path.posix.normalize(path.posix.join(dir, u)); if (j.startsWith("../")) return null; tries.push(j); }
    for (const t of tries) if (there.has(t)) return there.get(t);
    const same = fontFiles.filter((f) => f.base === u.split("/").pop());
    return same.length === 1 ? same[0] : null;
  };
  const out = [], faces = [], seen = new Set(), taken = new Map(), names = new Set(), gone = new Set(), web = new Set(), odd = [], big = [];
  let bytes = 0, over = 0;
  const load = (f) => {
    if (taken.has(f.rel)) return taken.get(f.rel);
    let r = null;
    const buf = read(f, lim.fontFile, false);
    if (buf?.big) big.push(f.rel);
    else if (!buf || !["woff2", "woff", "ttf", "otf"].includes(fontKind(buf))) odd.push(f.rel);
    else if (out.length >= lim.fonts || bytes + buf.length > lim.fontBytes) over++;
    else {
      const stem = keyName(f.base.replace(/\.[^.]+$/, "")).replace(/~/g, "-").slice(0, 80) || "font", ext = fontKind(buf);
      let file = `fonts/${stem}.${ext}`;
      for (let i = 2; names.has(file.toLowerCase()); i++) file = `fonts/${stem}-${i}.${ext}`;
      names.add(file.toLowerCase()); bytes += buf.length; out.push({ file, buf }); ctx.used(f.rel, "fonts"); r = file;
    }
    taken.set(f.rel, r);
    return r;
  };
  const face = (f, x) => {
    const weight = String(x.weight ?? "400").trim().toLowerCase(), w = weight.split(/\s+/).map(weightOf);
    const style = /^(italic|oblique)/i.exec(x.style || "")?.[1].toLowerCase() || "normal";
    const range = typeof x.range === "string" && /^U\+[0-9A-F?]{1,6}(?:-[0-9A-F]{1,6})?(?:\s*,\s*U\+[0-9A-F?]{1,6}(?:-[0-9A-F]{1,6})?)*$/i.test(x.range.slice(0, 1500)) ? x.range.trim() : undefined;
    const we = w.length <= 2 && w.every(Boolean) ? w.join(" ") : "400", key = [x.family, we, style, range || ""].join("|").toLowerCase();
    if (seen.has(key)) return;
    const file = load(f);
    if (!file) return;
    seen.add(key);
    faces.push({ family: x.family, file, weight: we, style, ...(range ? { unicodeRange: range } : {}) });
  };
  for (const x of ctx.faces.slice(0, 2000)) {
    const family = bareFamily(x.family);
    if (!family || ICON_FONT.test(family)) continue;
    const urls = [...x.src.matchAll(/url\(\s{0,9}(?:"([^"]{0,500})"|'([^']{0,500})'|([^\s"')]{1,500}))\s{0,9}\)/gi)].map((m) => m[1] ?? m[2] ?? m[3]);
    const local = urls.filter((u) => !/^(https?:|data:|\/\/)/i.test(u));
    if (!local.length) { if (urls.some((u) => !/^data:/i.test(u))) web.add(family); continue; }
    const rank = (f) => [".woff2", ".woff", ".ttf", ".otf"].indexOf(f.ext);
    const best = local.map((u) => find(u, x.file)).filter((f) => f && rank(f) >= 0).sort((a, b) => rank(a) - rank(b))[0];
    if (best) face(best, { family, weight: x["font-weight"], style: x["font-style"], range: x["unicode-range"] }); else gone.add(family);
  }
  // files nobody declares, in the places fonts are kept
  const order = [".woff2", ".woff", ".ttf", ".otf"];
  for (const f of fontFiles.filter((x) => /(^|\/)(fonts?|typefaces?|typography)\//i.test(x.rel) && !ICON_FONT.test(x.base)).sort((a, b) => order.indexOf(a.ext) - order.indexOf(b.ext))) if (!taken.has(f.rel)) { const g = faceOfFile(f.base); if (!faces.some((y) => y.family.toLowerCase().replace(/\s/g, "") === g.family.toLowerCase().replace(/\s/g, "") && y.weight.includes(" "))) face(f, g); }
  for (const f of faces) { gone.delete(f.family); web.delete(f.family); ctx.google.delete(f.family); }
  if (gone.size) say(`The font files of ${some([...gone])} are not in the folder, so only the name came along.`);
  if (web.size || ctx.google.size) say(`${some([...new Set([...web, ...ctx.google])])} ${web.size + ctx.google.size === 1 ? "is" : "are"} loaded from the web, not from a file here: upload the files if your licence lets you.`);
  if (odd.length) say(`Not font files by their first bytes, so left out: ${some(odd)}.`);
  if (big.length) say(`Fonts over ${lim.fontFile >> 20} MB were left out: ${some(big)}.`);
  if (over) say(`${count(over, "font file")} past the limit (${lim.fonts} files, ${lim.fontBytes >> 20} MB) ${over === 1 ? "was" : "were"} left out.`);
  return { out, faces };
}

// ---------- components

const COMP_EXT = /^\.(tsx|jsx|vue|svelte)$/;
const COMP_DIR = /(^|\/)(components?|ui|ui-kit|component-library|design-system|primitives|atoms|molecules|elements)\//i;
const UI_DIR = /(^|\/)(ui|ui-kit|component-library|design-system|primitives|atoms|molecules|elements)\//i;
const pascal = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("").replace(/^[0-9]+/, "").slice(0, 60);
const SECRET_TEXT = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:sk|rk)_live_\w{10}|\bAKIA[0-9A-Z]{16}|\bgh[pousr]_\w{20}|\bxox[abprs]-[\w-]{10}|\bsk-[\w-]{24}/;

// The members of the type whose { is at `open`: {list: [{name, optional, type, note}], end}
function members(src, open) {
  const list = [];
  let i = open + 1, d = 0, buf = "", doc = "";
  const flush = () => {
    const s = buf.replace(/\s+/g, " ").trim(); buf = "";
    const m = /^(?:readonly )?(?:"([\w:-]+)"|'([\w:-]+)'|([A-Za-z_$][\w$]*)) ?(\?)? ?(:|\()(.*)$/.exec(s);
    if (m && list.length < 60) list.push({ name: m[1] || m[2] || m[3], optional: !!m[4], type: m[5] === "(" ? "function" : m[6].trim(), note: doc });
    if (s) doc = "";
  };
  for (; i < src.length; i++) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "*") { const e = src.indexOf("*/", i + 2); if (e < 0) break; if (src[i + 2] === "*" && !buf.trim()) doc = src.slice(i + 3, e); i = e + 1; continue; }
    if (c === "/" && src[i + 1] === "/") { const e = src.indexOf("\n", i); if (e < 0) break; i = e - 1; continue; }
    if (c === '"' || c === "'" || c === "`") { const e = src.indexOf(c, i + 1); if (e < 0) break; buf += src.slice(i, e + 1); i = e; continue; }
    if (c === "=" && src[i + 1] === ">") { buf += "=>"; i++; continue; }
    if ("{([<".includes(c)) d++;
    else if (c === "}" && !d) { flush(); return { list, end: i + 1 }; }
    else if ("})]>".includes(c)) d--;
    if (!d && (c === ";" || c === ",")) { flush(); continue; }
    if (!d && c === "\n" && !/[|&:?=(]\s*$/.test(buf) && !/^\s*[|&?:]/.test(src.slice(i, i + 80))) { flush(); continue; }
    if (buf.length < 2000) buf += c;
  }
  return { list, end: src.length };
}
// React's and the DOM's names for an element's type, as its tag.
const NATIVE = { button: "button", input: "input", anchor: "a", textarea: "textarea", select: "select", label: "label", img: "img", image: "img", form: "form", td: "td", th: "th", table: "table", li: "li", ulist: "ul", olist: "ol", div: "div", span: "span", paragraph: "p", dialog: "dialog", fieldset: "fieldset", progress: "progress" };
// A type from `at` on: every {...} in it at the top, and the HTML element whose attributes it takes. An interface is
// over with its one body, whatever it extends.
function typeAt(src, at, iface = false) {
  const list = [], stop = Math.min(src.length, at + 12000);
  let i = at, d = 0, text = "";
  for (; i < stop; i++) {
    const c = src[i];
    if (c === "{" && !d) { const m = members(src, i); list.push(...m.list); i = m.end - 1; text += "{}"; if (iface) break; continue; }
    if (c === "=" && src[i + 1] === ">") break;
    if ("(<[".includes(c)) d++;
    else if (")>]".includes(c)) { if (--d < 0) break; }
    else if (iface) { /* its extends list */ }
    else if (!d && (c === ";" || c === "=" || c === ",")) break;
    else if (!d && c === "\n" && !/[|&:=]\s*$/.test(text) && text.trim() && !/^\s*[|&{]/.test(src.slice(i, i + 80))) break;
    text += c;
  }
  const el = /ComponentProps\w*\s*<\s*["'](\w{1,20})["']/.exec(text)?.[1] || NATIVE[(/\b(Button|Input|Anchor|Textarea|Select|Label|Img|Form|Td|Th|Table|Li)HTMLAttributes\b/.exec(text)?.[1] || "").toLowerCase()] || NATIVE[(/HTMLAttributes\s*<\s*HTML(\w{1,20})Element\s*>/.exec(text)?.[1] || "").toLowerCase()] || null;
  return { list, el };
}
const literalText = (v) => (typeof v === "string" ? JSON.stringify(v) : typeof v === "number" || typeof v === "boolean" ? String(v) : null);

// What the <script> blocks of a Vue or Svelte file hold.
function scriptsOf(src) {
  const out = [];
  for (let at = 0; out.length < 4; ) {
    const a = src.indexOf("<script", at), b = a < 0 ? -1 : src.indexOf(">", a), c = b < 0 ? -1 : src.indexOf("</script", b);
    if (c < 0) break;
    out.push(src.slice(b + 1, c)); at = c + 8;
  }
  return out.join("\n");
}
// The /** comment */ right before a component.
function docBefore(src, name) {
  const m = new RegExp(`(?:export\\s{1,9})?(?:default\\s{1,9})?(?:function|const)\\s{1,9}${name}\\b`).exec(src);
  const before = m ? src.slice(Math.max(0, m.index - 1600), m.index).trimEnd() : "", at = before.endsWith("*/") ? before.lastIndexOf("/**") : -1;
  return at < 0 || before.indexOf("*/", at) !== before.length - 2 ? "" : before.slice(at + 3, -2);
}

// A component file as data: {name, props, variants, el, parts, about}, or null when it holds none.
function readComponent(f, src) {
  const kind = f.ext === ".vue" ? "Vue" : f.ext === ".svelte" ? "Svelte" : "React";
  const stem = f.base.slice(0, -f.ext.length);
  const fromFile = pascal(/^index$/i.test(stem) ? path.posix.basename(path.posix.dirname(f.rel)) : stem);
  let name = fromFile, parts = [];
  if (kind === "React") {
    const seen = new Set();
    const add = (n) => { if (/^[A-Z][A-Za-z0-9]{0,59}$/.test(n) && !/^[A-Z]{2}[A-Z0-9]+$/.test(n)) seen.add(n); };
    for (const m of src.matchAll(/\bexport\s{1,9}(?:default\s{1,9})?(?:async\s{1,9})?(?:function|const|class)\s{1,9}([A-Z]\w{0,60})/g)) add(m[1]);
    for (const m of src.matchAll(/\bexport\s{0,9}\{([^{}]{0,4000})\}/g)) for (const x of m[1].split(",")) if (!/^\s*type\s/.test(x)) add(x.trim().split(/\s+as\s+/).pop());
    for (const m of src.matchAll(/\bexport\s{1,9}default\s{1,9}(?:(?:React\.)?(?:memo|forwardRef)\(\s{0,9})?([A-Z]\w{0,60})/g)) add(m[1]);
    for (const n of [...seen]) if (new RegExp(`\\b(?:interface|type|enum)\\s+${n}\\b`).test(src)) seen.delete(n);
    if (!seen.size) return null;
    parts = [...seen];
    name = parts.find((n) => n.toLowerCase() === fromFile.toLowerCase()) || parts[0];
    parts = parts.filter((n) => n !== name);
  }
  if (!name || unsafeKey(name)) return null;
  if (/^(lib|src)$/i.test(name)) name += "Component";

  const props = new Map(), variants = new Map();
  let el = null;
  const take = (r) => { el ||= r.el; for (const p of r.list) if (!props.has(p.name)) props.set(p.name, p); };
  const script = kind === "React" ? src : scriptsOf(src);
  const declared = (n) => { const m = new RegExp(`\\b(interface|type)\\s+${n}\\b`).exec(script); if (!m) return false; let at = m.index + m[0].length; const head = script.slice(at, at + 400); if (m[1] === "type") { const e = head.indexOf("="); if (e < 0) return false; at += e + 1; } take(typeAt(script, at, m[1] === "interface")); return true; };
  const defaults = new Map();
  const fill = (text) => { for (const m of text.slice(0, 4000).matchAll(/([A-Za-z_$][\w$]{0,60})(?:\s{0,9}:\s{0,9}[A-Za-z_$][\w$]{0,60})?\s{0,9}=\s{0,9}("[^"\n]{0,60}"|'[^'\n]{0,60}'|true|false|-?\d{1,9}(?:\.\d{1,9})?)/g)) defaults.set(m[1], m[2].replace(/^'|'$/g, '"')); };
  const found = declared(`${name}Props`) || declared("Props");
  if (kind === "React") {
    const m = new RegExp(`\\b(?:function\\s+${name}\\b|const\\s+${name}\\b[^=\\n]{0,200}=)`).exec(script);
    if (m) {
      // the first ( that opens the component's own parameters: after forwardRef( or memo( there is one more
      let at = script.indexOf("(", m.index + m[0].length);
      for (let k = 0; k < 3 && at > 0 && /\b(forwardRef|memo)\s*(<[\s\S]{0,600}>)?\s*$/.test(script.slice(Math.max(0, at - 700), at)); k++) at = script.indexOf("(", at + 1);
      const p = at > 0 ? /^\(\s*\{/.exec(script.slice(at, at + 200)) : null;
      if (p) {
        const end = members(script, at + p[0].length - 1).end;
        fill(script.slice(at, end));
        const colon = /^\s*:/.exec(script.slice(end, end + 50));
        if (colon && !found) { const r = typeAt(script, end + colon[0].length); take(r); if (!r.list.length) { const n = /^\s*(\w{1,60})/.exec(script.slice(end + colon[0].length, end + 200)); if (n) declared(n[1]); } }
      }
    }
  } else if (kind === "Vue") {
    const m = /\bdefineProps\s*(<\s*)?/.exec(script);
    if (m?.[1]) take(typeAt(script, m.index + m[0].length));
    const at = m && !m[1] ? script.indexOf("(", m.index) : (() => { const o = /\bprops\s*:\s*(?=\{)/.exec(script); return o ? o.index + o[0].length : -1; })();
    if (at >= 0) {
      const r = new JsReader(jsTokens(script, at, true)), v = r.expr();
      if (isObj(v) && !(v instanceof Code)) for (const k of Object.keys(v).slice(0, 60)) {
        const x = v[k], full = isObj(x) && !(x instanceof Code), ty = full ? own(x, "type") : x;
        const t = (y) => (y instanceof Code ? y.name.toLowerCase() : "");
        if (!props.has(k)) props.set(k, { name: k, optional: !(full && own(x, "required") === true), type: (Array.isArray(ty) ? ty.map(t).filter(Boolean).join(" | ") : t(ty)) || "any", note: "" });
        const dv = full ? literalText(own(x, "default")) : null;
        if (dv) defaults.set(k, dv);
      }
    }
    const w = script.search(/\bwithDefaults\s*\(/);
    if (w >= 0) { const a = callArgs(script, script.indexOf("(", w))[1]; if (isObj(a)) for (const k of Object.keys(a)) if (literalText(a[k])) defaults.set(k, literalText(a[k])); }
  } else {
    for (const m of script.matchAll(/\bexport\s{1,9}let\s{1,9}([A-Za-z_$][\w$]{0,60})\s{0,9}(?::\s{0,9}([^=;\n]{1,300}))?(=)?/g)) if (!props.has(m[1])) props.set(m[1], { name: m[1], optional: !!m[3], type: (m[2] || "any").trim(), note: "" });
    fill((script.match(/\bexport\s{1,9}let\s[^\n]{0,400}/g) || []).join("\n"));
    const m = /\blet\s+\{/.exec(script);
    if (m && /\$props\s*\(/.test(script)) { const end = members(script, m.index + m[0].length - 1).end; fill(script.slice(m.index, end)); const colon = /^\s*:/.exec(script.slice(end, end + 20)); if (colon && !found) take(typeAt(script, end + colon[0].length)); }
  }

  // cva() and tv(): the choices a component comes in
  const calls = [...script.matchAll(/(?:const\s{1,9}(\w{1,60})\s{0,9}=\s{0,9})?\b(?:cva|tv)\s{0,9}(?:<[^<>()]{0,200}>)?\(/g)].slice(0, 12);
  const call = calls.find((m) => (m[1] || "").toLowerCase().startsWith(name.toLowerCase())) || calls[0];
  if (call) {
    const args = callArgs(script, call.index + call[0].length - 1), o = args.find((a) => isObj(a) && !(a instanceof Code) && own(a, "variants"));
    const vs = own(o, "variants"), dv = own(o, "defaultVariants");
    if (isObj(vs) && !(vs instanceof Code)) for (const k of Object.keys(vs).slice(0, 12)) {
      if (!/^[A-Za-z_]\w{0,40}$/.test(k) || !isObj(vs[k]) || vs[k] instanceof Code) continue;
      const values = Object.keys(vs[k]).filter((x) => /^[\w .:/-]{1,40}$/.test(x)).slice(0, 24);
      if (!values.length) continue;
      const bool = values.every((x) => x === "true" || x === "false"), d = literalText(own(dv, k));
      variants.set(k, { values, bool, def: d ? d.replace(/^"|"$/g, "") : null });
      if (!props.has(k) || /VariantProps|\[/.test(props.get(k).type)) props.set(k, { name: k, optional: true, type: bool ? "boolean" : values.map((x) => JSON.stringify(x)).join(" | "), note: "" });
      if (d) defaults.set(k, d);
    }
  }
  const said = docBefore(script, name);
  const list = [...props.values()].filter((p) => /^[A-Za-z_$][\w$:-]{0,60}$/.test(p.name) && !unsafeKey(p.name)).map((p) => ({ ...p, def: defaults.get(p.name) ?? null }));
  return { name, exact: name === fromFile, kind, props: list, variants, el: /^[a-z][a-z0-9]{0,15}$/.test(el || "") ? el : null, parts: parts.slice(0, 24), about: docText(said) };
}
// The words of a doc comment, without its stars and tags, as one line.
const docText = (s) => cleanUsage(String(s || "").replace(/^\s*\* ?/gm, " ").replace(/@\w+[\s\S]*$/, "")) || "";

const cell = (s) => String(s).replace(/\s+/g, " ").replace(/`/g, "'").replace(/\|/g, "\\|").slice(0, 160);
const typeText = (t) => (/<\/|<!|<\s*(script|style|img|svg|iframe)\b/i.test(t) ? "a type that can't be shown" : t.replace(/^\| ?/, "").replace(/[^\x20-\x7e]/g, " ")) || "any";
const NO_CHILDREN = /(input|textarea|separator|checkbox|switch|slider|progress|skeleton|avatar|spinner|image|divider|calendar|loader)$/i;
function componentReadme(c, rel, kept, styles = []) {
  const L = [];
  const choices = [...c.variants].filter(([, v]) => !v.bool && v.values.length > 1);
  L.push(`${c.about ? `${c.about.replace(/[.!?]?$/, (m) => m || ".")} ` : ""}${c.about ? "A" : `${c.name}, a`} ${c.kind} component${choices.length ? ` that comes in choices of ${choices.map(([k]) => k).join(" and ")}` : ""}, read from \`${show(rel)}\`.`, "");
  // how it is written
  const attrs = [];
  for (const [k, v] of choices.slice(0, 2)) { const x = v.values.find((y) => y !== v.def) ?? v.values[0]; attrs.push(`${k}="${x}"`); }
  for (const p of c.props.filter((x) => !x.optional && !c.variants.has(x.name) && !["children", "className", "class", "ref"].includes(x.name)).slice(0, 4)) attrs.push(c.kind === "Vue" ? `:${p.name}="${p.name}"` : `${p.name}={${p.name.replace(/[^\w$]/g, "")}}`);
  const open = [c.name, ...attrs].join(" ");
  L.push("## Use", "", c.kind === "Vue" ? "```html" : "```jsx", NO_CHILDREN.test(c.name) || ["input", "img", "textarea", "hr"].includes(c.el) ? `<${open} />` : `<${open}>${c.name}</${c.name}>`, "```", "");
  if (c.variants.size) {
    L.push("## Variants", "");
    for (const [k, v] of c.variants) L.push(`- \`${k}\`: ${v.bool ? "on or off" : v.values.map((x) => `\`${x}\`${x === v.def ? " (the default)" : ""}`).join(", ")}`);
    L.push("");
  }
  if (c.props.length) {
    L.push("## Props", "", "| Prop | Type | Default | Note |", "|---|---|---|---|");
    for (const p of c.props) L.push(`| \`${p.name}\`${p.optional ? "" : " (required)"} | \`${cell(typeText(p.type))}\` | ${p.def != null && typeText(p.def) === p.def ? `\`${cell(p.def)}\`` : ""} | ${cell(docText(p.note))} |`);
    L.push("");
  }
  if (c.el) L.push(`It also takes what the HTML \`${c.el}\` element takes.`, "");
  if (c.parts.length) L.push(`The same file also gives: ${c.parts.map((x) => `\`${x}\``).join(", ")}.`, "");
  L.push(kept ? `Its source is kept in \`${kept}\` to read, not as a copy that runs.` : "Its source is not kept here.", "");
  if (styles.length) L.push(`Its own styles (${styles.map((r) => `\`${show(r)}\``).join(", ")}) are in \`components/bundle.css\`, which designs, decks and web pages on this system load after tokens.css: its class names work there as in the code.`, "");
  return L.join("\n");
}

function gatherComponents(ctx) {
  const { files, lim, say, read, put } = ctx;
  let list = files.filter((f) => COMP_EXT.test(f.ext) && COMP_DIR.test(`${path.posix.dirname(f.rel)}/`) && !/\.(test|spec|stories|story|e2e)\./i.test(f.base));
  const ui = list.filter((f) => UI_DIR.test(`${path.posix.dirname(f.rel)}/`));
  const rest = ui.length ? list.length - ui.length : 0;
  if (ui.length) list = ui;
  const seen = new Map(), twice = [], kept = [], secret = [];
  // a file named as what it exports goes first: toaster.tsx is Toaster, though sonner.tsx exports one too
  const all = [];
  let past = 0;
  for (const f of list) {
    if (all.length >= lim.components * 2) { past++; continue; }
    const text = read(f, lim.textFile), c = typeof text === "string" ? readComponent(f, text) : null;
    if (c) all.push({ f, text, c });
  }
  // A component's own stylesheet beside it (Button.css or Button.module.css by Button.tsx; index.css or styles.css in a
  // folder of its name) goes into components/bundle.css, as it is: the class names its markup uses.
  const css = [], taken = new Set();
  let cssLeft = 2 << 20;
  const stylesOf = (f) => {
    const dir = path.posix.dirname(f.rel), stem = f.base.replace(/\.[^.]+$/, "").toLowerCase();
    const own = path.posix.basename(dir).toLowerCase() === stem || stem === "index";
    return files.filter((g) => g.ext === ".css" && path.posix.dirname(g.rel) === dir && !taken.has(g.rel) && !/\.min\.css$/i.test(g.base)
      && ((s) => s === stem || (own && /^(index|styles?)$/.test(s)))(g.base.replace(/(\.module)?\.css$/i, "").toLowerCase()));
  };
  for (const { f, text, c } of [...all.filter((x) => x.c.exact), ...all.filter((x) => !x.c.exact)]) {
    if (seen.size >= lim.components) { past++; continue; }
    if (seen.has(c.name.toLowerCase())) { twice.push(f.rel); continue; }
    seen.set(c.name.toLowerCase(), c.name);
    let src = null;
    if (SECRET_TEXT.test(text)) secret.push(f.rel);
    else if (Buffer.byteLength(text) <= lim.source) { src = `components/src/${c.name}${/vue|svelte/.test(f.ext) ? `${f.ext}.txt` : f.ext}`; put(src, text); }
    const styles = [];
    for (const g of stylesOf(f)) {
      taken.add(g.rel);
      const t = read(g, lim.textFile);
      if (typeof t !== "string" || SECRET_TEXT.test(t) || Buffer.byteLength(t) > cssLeft) continue;
      cssLeft -= Buffer.byteLength(t);
      css.push(`/* ${c.name}: ${show(g.rel).replace(/\*\//g, "*_")} */\n${t.trim()}\n`);
      styles.push(g.rel);
      ctx.used(g.rel, "components");
    }
    put(`components/${c.name}/README.md`, componentReadme(c, f.rel, src, styles));
    ctx.used(f.rel, "components");
    kept.push(c);
  }
  if (rest) say(`${count(rest, "component file")} outside the shared component folders ${rest === 1 ? "was" : "were"} left out as the app's own.`);
  if (past) say(`${count(past, "component file")} past the first ${lim.components} components ${past === 1 ? "was" : "were"} left out.`);
  if (twice.length) say(`A component with the same name is already there, so left out: ${some(twice)}.`);
  if (secret.length) say(`The source holds what looks like a key, so only the description was kept: ${some(secret)}.`);
  if (css.length) put("components/bundle.css", `/* The components' own styles, as they are in the code. */\n\n${css.join("\n")}`);
  return kept.sort((a, b) => byText(a.name, b.name));
}

// ---------- logos and icons

const SVG_TAGS = new Set("svg g path circle ellipse rect line polyline polygon text tspan textpath title desc defs use symbol lineargradient radialgradient stop clippath mask pattern filter marker style metadata switch image view feblend fecolormatrix fecomponenttransfer fecomposite feconvolvematrix fediffuselighting fedisplacementmap fedistantlight fedropshadow feflood fefunca fefuncb fefuncg fefuncr fegaussianblur femerge femergenode femorphology feoffset fepointlight fespecularlighting fespotlight fetile feturbulence".split(" "));
// Why an SVG can't come along, or null: only drawing, nothing that runs, nothing from outside the file.
export function svgProblem(buf) {
  let s;
  try { s = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { return "it isn't UTF-8 text"; }
  if (s.includes("\0")) return "it isn't UTF-8 text";
  if (/<!ENTITY|<!DOCTYPE[^>[]*\[|<\?xml-stylesheet/i.test(s)) return "it declares entities or a stylesheet";
  let i = 0, refsSeen = 0, svg = false;
  while ((i = s.indexOf("<", i)) >= 0) {
    if (s.startsWith("<!--", i)) { const e = s.indexOf("-->", i + 4); if (e < 0) return "it is cut short"; i = e + 3; continue; }
    if (s.startsWith("<![CDATA[", i)) { const e = s.indexOf("]]>", i); if (e < 0) return "it is cut short"; i = e + 3; continue; }
    if (s[i + 1] === "?" || s[i + 1] === "!") { const e = s.indexOf(">", i); if (e < 0) return "it is cut short"; i = e + 1; continue; }
    // one tag, quotes respected
    let j = i + 1, q = null;
    for (; j < s.length; j++) { const c = s[j]; if (q) { if (c === q) q = null; } else if (c === '"' || c === "'") q = c; else if (c === ">" || c === "<") break; }
    if (s[j] !== ">") return "it is cut short";
    const tag = s.slice(i + 1, j); i = j + 1;
    const name = /^\/?\s*([^\s/>]+)/.exec(tag)?.[1].toLowerCase();
    if (name === "svg") svg = true;
    if (!SVG_TAGS.has(name || "")) { if (/^(sodipodi|inkscape|rdf|cc|dc|sketch):[\w-]+$/.test(name || "") && !/script|foreignobject|iframe|object|embed|animate|^\w+:(set|a|link|image|img|use)$/.test(name)) continue; return /script/.test(name) ? "it holds a script" : `it holds <${show(name || "").slice(0, 20)}>`; }
    for (const m of tag.matchAll(/(?:^|[\s"'/])(?:[\w-]{1,20}:)?(?:href|src)\s{0,20}=\s{0,20}("[^"]*"|'[^']*'|[^\s"'>]+)/gi)) { refsSeen++; if (!/^["']?\s*(#[\w.:-]*|data:image\/(png|jpe?g|gif|webp);base64,[A-Za-z0-9+/=\s]*)\s*["']?$/i.test(m[1])) return "it points outside the file"; }
  }
  if (!svg) return "it isn't an SVG";
  // and the whole text once more, as a reader that understands the tags differently would see it
  const t = s.replace(/&#x([0-9a-f]{1,6});?/gi, (m, h) => String.fromCodePoint(Math.min(parseInt(h, 16), 0x10ffff))).replace(/&#(\d{1,7});?/g, (m, d) => String.fromCodePoint(Math.min(Number(d), 0x10ffff)));
  if (/<\s*\/?\s*(?:[\w-]{1,20}:)?(script|foreignobject|iframe|object|embed|animate\w*|set|handler|listener)\b|javascript\s*:/i.test(t)) return "it holds a script";
  if (/[\s"'/]on[a-z]{3,30}\s{0,20}=/i.test(t)) return "it holds an event handler";
  if ((t.match(/(?:href|src)\s{0,20}=/gi) || []).length !== refsSeen) return "it points outside the file";
  if (/@import|@font-face|expression\s*\(|-moz-binding/i.test(t) || (/<style/i.test(t) && /\\/.test(t))) return "its styles load something";
  for (const m of t.matchAll(/url\(\s{0,20}["']?\s{0,20}([^\s"')]?)/gi)) if (m[1] !== "#") return "it points outside the file";
  return null;
}

function gatherAssets(ctx) {
  const { files, lim, say, read, put } = ctx;
  const place = /(^|\/)(public|static|assets?|images?|img|logos?|brand|branding|media|icons?|svgs?)\//i;
  const isLogo = (f) => /logo|wordmark|logotype|brand-?mark|favicon|app-?icon/i.test(f.base) || /(^|\/)(logos?|brand|branding)\//i.test(f.rel);
  const isIcon = (f) => f.ext === ".svg" && /(^|\/)(icons?|svgs?)\//i.test(f.rel);
  const bad = new Map(), n = { Logos: 0, Icons: 0 }, names = new Set(), past = { Logos: 0, Icons: 0 };
  for (const f of files) {
    if (f.ext !== ".svg" && f.ext !== ".png") continue;
    if (!place.test(f.rel) && f.rel.includes("/")) continue;
    const group = isLogo(f) ? "Logos" : isIcon(f) ? "Icons" : null;
    if (!group) continue;
    if (n[group] >= (group === "Logos" ? lim.logos : lim.icons)) { past[group]++; continue; }
    const svg = f.ext === ".svg", buf = read(f, svg ? lim.svg : lim.png, false);
    const why = !buf ? "it can't be read" : buf.big ? "it is too big" : svg ? svgProblem(buf) : buf.length > 24 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? null : "it isn't a PNG";
    if (why) { bad.set(why, [...(bad.get(why) || []), f.rel]); continue; }
    const stem = keyName(f.base.slice(0, -f.ext.length)).slice(0, 80) || group.toLowerCase();
    let to = `assets/${group}/${stem}${f.ext}`;
    for (let i = 2; names.has(to.toLowerCase()); i++) to = `assets/${group}/${stem}-${i}${f.ext}`;
    names.add(to.toLowerCase()); n[group]++;
    put(to, svg ? buf.toString("utf8") : buf);
    ctx.used(f.rel, group.toLowerCase());
  }
  for (const [why, list] of bad) say(`Left out because ${why}: ${some(list)}.`);
  for (const g of ["Logos", "Icons"]) if (past[g]) say(`${count(past[g], g === "Logos" ? "logo" : "icon")} past the first ${n[g]} ${past[g] === 1 ? "was" : "were"} left out.`);
  return n;
}

// ---------- from what was gathered to tokens.json

const TW_HUES = "slate gray zinc neutral stone red orange amber yellow lime green emerald teal cyan sky blue indigo violet purple fuchsia pink rose".split(" ");
const OTHER_ORDER = ["fontWeight", "lineHeight", "letterSpacing", "size", "breakpoint", "borderWidth", "opacity", "zIndex", "motion", "blur", "gradient"];
const titled = (id) => id.replace(/[-_.]+/g, " ").replace(/^./, (c) => c.toUpperCase());

function buildTokens(g, ctx, faces, title) {
  const { say } = ctx;
  g.pick();
  // the first theme: the values outside any theme, under the name the code gives them
  const all = [...g.picked.values()];
  const there = new Set(all.flatMap((d) => [...d.themes.keys()])), has = (id) => there.has(id);
  let first = "light";
  if (g.joint.has("dark") && !g.joint.has("light")) first = "dark";
  else if (!g.joint.has("light") && has("light") && !has("dark") && all.some((d) => d.themes.has(BASE) && d.themes.has("light") && d.themes.get(BASE) !== d.themes.get("light"))) first = "dark";
  for (const d of all) if (d.themes.has(first)) { const v = d.themes.get(first), rest = d.themes.get(BASE); if (rest != null && rest !== v) for (const t of ["light", "dark"]) if (t !== first && has(t) && !d.themes.has(t)) d.themes.set(t, rest); d.themes.set(BASE, v); d.themes.delete(first); }
  g.memo.clear();

  // what each name is
  const placed = new Map(), lost = [], odd = [], refd = new Set();
  let plain = 0;
  for (const d of all) for (const raw of d.themes.values()) for (const m of raw.matchAll(/var\(\s{0,9}--([\w$.-]+)/gi)) refd.add(m[1]);
  for (const d of all) {
    const bare = d.name.replace(/^\$/, "");
    if (/.--/.test(bare)) continue;                                   // a size's own line height, read with the size
    if (d.name.startsWith("$") && g.picked.has(bare)) continue;
    const name = cleanName(bare);
    if (!name || unsafeKey(name)) { odd.push(bare); continue; }
    const theme = d.themes.has(BASE) ? BASE : [...d.themes.keys()][0];
    let v = g.value(d.name, theme);
    if (v == null && (d.hint === "family" || STACK_NAME.test(kebab(name)))) v = splitTop(d.themes.get(theme)).map((x) => g.fill(x, theme)).filter(Boolean).join(", ") || null;
    if (v == null) { lost.push(name); continue; }
    const p = placeValue(d.name, v, d.hint, g.wrappers);
    if (!p) { if (d.hint || COLOURISH.test(name)) odd.push(name); else plain++; continue; }
    placed.set(d.name, { ...p, d, name, theme, ref: refOf(d.themes.get(theme)) });
  }

  // --color-primary: var(--primary) says one thing twice: the name the theme is written in stays
  const strip = (n) => n.replace(/^\$/, "").replace(/^(color|colors|radius|shadow|font|spacing)-/, "");
  let folded = 0;
  for (const [key, t] of placed) {
    const to = t.ref && placed.get(t.ref);
    if (to && to !== t && to.family === t.family && strip(key) === strip(t.ref) && t.d.themes.size === 1) { t.folded = t.ref; folded++; }
  }
  // Tailwind's own palette, copied whole, isn't this system's
  const hues = new Map();
  for (const t of placed.values()) { const m = t.family === "color" && /^(?:colors?-)?([a-z]+)-(50|[1-9]00|950)$/.exec(t.name); if (m && TW_HUES.includes(m[1])) hues.set(m[1], [...(hues.get(m[1]) || []), t]); }
  const stock = [...hues.values()].filter((l) => l.length >= 10);
  if (stock.length >= 15) { for (const l of stock) for (const t of l) t.stock = true; say("Tailwind's own default palette is in the folder too; it was left out, and the system's own colors kept."); }

  const kept = (fam) => [...placed.values()].filter((t) => t.family === fam && !t.folded && !t.stock);
  const past = [];
  const cap = (list, max, what) => { if (list.length > max) past.push(`${list.length - max} ${what}`); return list.slice(0, max); };
  const colors = cap(kept("color"), CAPS.colors, "colors");
  const shown = new Map(colors.map((t) => [t.d.name, t]));
  const depthOf = (key, n = 0) => { const t = placed.get(key); return n > DEEP || !t?.ref || !placed.has(t.ref) ? n : depthOf(t.ref, n + 1); };
  const aliasOf = (raw) => { let r = refOf(raw); if (r?.startsWith("$") && !shown.has(r)) r = r.slice(1); for (let i = 0; r && i < DEEP; i++) { const t = placed.get(r); if (!t?.folded) break; r = t.folded; } return r && shown.has(r) && depthOf(r) < DEEP - 2 ? `{${shown.get(r).name}}` : null; };

  const ids = [...new Set([...colors, ...kept("shadow")].flatMap((t) => [...t.d.themes.keys()]))].filter((x) => x !== BASE && cleanName(x)).sort((a, b) => (b === "dark" || b === "light") - (a === "dark" || a === "light"));
  if (ids.length > CAPS.themes - 1) say(`Only the first ${CAPS.themes} themes were kept; left out: ${some(ids.slice(CAPS.themes - 1))}.`);
  const themes = ids.slice(0, CAPS.themes - 1);
  const perTheme = (t, make) => {
    const out = {};
    const base = t.d.themes.has(BASE) ? make(t.d.themes.get(BASE), BASE) : null;
    if (base) out[BASE] = base;
    for (const id of themes) {
      const raw = t.d.themes.get(id);
      const v = raw != null ? make(raw, id) : base && !/^\{/.test(base) ? make(t.d.themes.get(BASE), id) : null;
      if (v && v !== base) out[id] = v;
    }
    return out;
  };
  const value = (per) => { const k = Object.keys(per); return k.length === 1 && k[0] === BASE ? per[BASE] : Object.fromEntries(k.map((x) => [x === BASE ? first : x, per[x]])); };
  const unread = (t) => odd.push(t.name);

  const names = new Set(colors.map((t) => t.name));
  const usage = (t) => {
    if (t.d.usage) return t.d.usage;
    const n = t.name, on = /^(.+)-(foreground|fg|content|contrast-text)$/.exec(n)?.[1] ?? (/^on-(.+)$/.exec(n)?.[1]);
    const ground = on ? [on, `${on}-background`, `${on}-bg`].find((x) => names.has(x) && x !== n) : /^(color-)?(foreground|fg|ink|text)$/.test(n) ? ["background", "bg", "color-background", "color-bg", "surface"].find((x) => names.has(x)) : null;
    return ground ? `Text on ${ground}` : undefined;
  };
  const entry = (t, v, more) => ({ name: t.name, value: v, ...(more || usage(t) ? { usage: more || usage(t) } : {}) });
  const tell = (t, what) => { for (const f of t.d.files.length > 1 && t.d.themes.size > 1 ? t.d.files : [t.d.file]) ctx.used(f, what); };

  const out = { name: title, color: { themes: [], tokens: [] }, type: { families: {}, fonts: faces, groups: [] }, spacing: { tokens: [] }, radius: { tokens: [] } };
  for (const t of colors) {
    const per = perTheme(t, (raw, th) => { const a = aliasOf(raw); if (a && a !== `{${t.name}}`) return a; const v = g.fill(raw, th, [t.d.name]); return v && (colorOf(v) || channelsIn(t.d.name, v, g.wrappers) || (t.ref ? channelsIn(t.ref, v, g.wrappers) : null)); });
    if (!Object.keys(per).length) { unread(t); continue; }
    out.color.tokens.push(entry(t, value(per))); tell(t, "colors");
  }
  for (const [key, what] of [["spacing", "spacing"], ["radius", "corners"]]) for (const t of cap(kept(key), CAPS.other, key === "radius" ? "corner sizes" : "spacing steps")) { out[key].tokens.push(entry(t, t.css, t.upTo ? t.d.usage || "The largest it gets; the code scales it with the window." : null)); tell(t, what); }
  const shadows = cap(kept("shadow"), CAPS.other, "shadows");
  if (shadows.length) out.shadow = { tokens: [] };
  for (const t of shadows) {
    const per = perTheme(t, (raw, th) => { const v = g.fill(raw, th, [t.d.name]); return v && (placeValue(t.d.name, v, "shadow", g.wrappers)?.css || null); });
    if (Object.keys(per).length) { out.shadow.tokens.push(entry(t, value(per))); tell(t, "shadows"); } else unread(t);
  }

  // families: --font-sans is the key sans, so tokens.css gives --font-sans back
  const fams = new Map();
  const keyOf = (n) => (/^(fonts?|ff|font-?family)$/i.test(n) ? "base" : n).replace(/^(?:type-|typography-|text-)?(?:font-?famil(?:y|ies)|fonts?|ff|family|families)-/i, "").replace(/-(?:font-?family|font|family)$/i, "").toLowerCase();
  for (const t of kept("family").sort((a, b) => (a.d.quiet ? 1 : 0) - (b.d.quiet ? 1 : 0))) {
    const k = cleanName(keyOf(t.name))?.toLowerCase();
    if (!k || unsafeKey(k)) { unread(t); continue; }
    if (fams.has(k) || (t.d.quiet && [...fams.values()].some((s) => firstFamily(s) === firstFamily(t.css)))) continue;
    if (fams.size >= CAPS.families) { past.push("1 font family"); continue; }
    fams.set(k, t.css); tell(t, "fonts");
  }
  for (const f of faces) { const k = kebab(f.family); if (k && !unsafeKey(k) && fams.size < CAPS.families && ![...fams.values()].some((s) => splitTop(s).some((x) => bareFamily(x).toLowerCase() === f.family.toLowerCase()))) fams.set(k, `"${f.family}", ${genericFor(f.family)}`); }
  out.type.families = Object.fromEntries(fams);

  // type styles: a size with its line height, weight and tracking
  const body = ["sans", "body", "base", "default", "primary", "text"].find((k) => fams.has(k)) || [...fams.keys()][0];
  const filled = (v) => (v == null ? null : g.fill(String(v), BASE));
  const sizes = { name: "Sizes", ...(body ? { family: body } : {}), styles: [] }, sets = { name: "Styles", ...(body ? { family: body } : {}), styles: [] };
  for (const t of cap(kept("style"), CAPS.styles, "type styles")) {
    const x = t.d.extra || {}, mate = (p) => [`${t.d.name}--${p}`, t.d.name.replace(/font-?size/i, p)].filter((n) => n !== t.d.name).map((n) => g.value(n, BASE)).find((v) => v != null);
    const s = { name: t.name, fontSize: t.css };
    const lh = filled(x.lineHeight) ?? mate("line-height"), ls = filled(x.letterSpacing) ?? mate("letter-spacing"), fw = filled(x.fontWeight) ?? mate("font-weight"), fam = filled(x.family);
    if (lh != null) { const n = numberOf(lh), l = n == null ? lengthOf(lh)?.css : null; if (n != null && n > 0) s.lineHeight = n; else if (l) s.lineHeight = l; }
    if (fw != null && weightOf(fw)) s.fontWeight = weightOf(fw);
    if (ls != null && spacingOf(ls)) s.letterSpacing = spacingOf(ls);
    if (fam && checkStack(fam).css) s.family = [...fams].find(([, v]) => firstFamily(v).toLowerCase() === firstFamily(fam).toLowerCase())?.[0] || fam;
    const goes = g.goes.get(t.name) || g.goes.get(`text-${t.name}`);
    if (!s.family && goes && fams.has(goes) && goes !== body) s.family = goes;
    if (t.upTo || t.d.usage) s.usage = t.d.usage || "The largest it gets; the code scales it with the window.";
    (x.family ? sets : sizes).styles.push(s); tell(t, "type");
  }
  out.type.groups = [sets, sizes].filter((x) => x.styles.length);
  for (const key of OTHER_ORDER) { const l = cap(kept(key), CAPS.other, "other tokens"); if (l.length) out[key] = { tokens: l.map((t) => { tell(t, "other tokens"); return entry(t, t.css); }) }; }

  // one name, one token: the families share their names, so a second one goes
  const used = new Set(), double = [];
  const once = (f) => { if (f) f.tokens = f.tokens.filter((x) => { if (used.has(x.name)) { double.push(x.name); return false; } used.add(x.name); return true; }); };
  for (const k of ["color", "spacing", "radius", "shadow", ...OTHER_ORDER]) once(out[k]);

  // the first theme's name, when there is only one: dark when its ground is
  const live = themes.filter((id) => [...out.color.tokens, ...(out.shadow?.tokens || [])].some((t) => isObj(t.value) && t.value[id] != null));
  out.color.themes = [{ id: first, name: titled(first) }, ...live.map((id) => ({ id, name: titled(id) }))];
  if (!live.length) {
    const m = parseTokens(out), ground = m.colors.find((c) => /^(color-)?(background|bg|surface|canvas|page)(-(base|default|primary))?$/i.test(c.name)), rgb = ground && colorIn(m, ground.name, first)?.rgb;
    if (rgb && luminance(rgb) < 0.1) out.color.themes = [{ id: "dark", name: "Dark" }];
  }

  // the grammar has the last word; what it drops goes, and is said
  for (let i = 0; i < 8; i++) {
    const { drops } = parseTokens(out);
    if (!drops.length) break;
    for (const d of drops) {
      const list = d.family === "type" ? null : out[d.family];
      if (list?.tokens) {
        const t = list.tokens.find((x) => x.name === d.name);
        if (!t) continue;
        if (d.theme && isObj(t.value) && Object.keys(t.value).length > 1) delete t.value[d.theme]; else list.tokens = list.tokens.filter((x) => x !== t);
      } else if (d.family === "type") {
        if (d.field === "families") delete out.type.families[d.name];
        else if (d.field === "fonts") out.type.fonts = out.type.fonts.filter((x) => x.family !== d.name);
        else for (const x of out.type.groups) { const s = x.styles.find((y) => y.name === d.name); if (s && d.field && s[d.field] !== undefined) delete s[d.field]; else if (s) x.styles = x.styles.filter((y) => y !== s); }
      } else continue;
      if (d.name) odd.push(String(d.name));
    }
  }

  if (out.shadow && !out.shadow.tokens.length) delete out.shadow;

  const uniq = (l) => [...new Set(l)];
  if (lost.length) say(`${count(uniq(lost).length, "value leads", "values lead")} to something that isn't in the folder, or in a circle, so left out: ${some(uniq(lost))}.`);
  if (odd.length) say(`${count(uniq(odd).length, "value isn't", "values aren't")} in a form a design system can hold, so left out: ${some(uniq(odd))}.`);
  if (double.length) say(`${count(uniq(double).length, "name is", "names are")} used for two things; the first was kept: ${some(uniq(double))}.`);
  if (g.clashes.size) { const l = [...g.clashes.keys()].filter((n) => placed.has(n)); if (l.length) say(`${count(l.length, "name has", "names have")} another value in a second file; the one nearest the top of the folder was kept: ${some(l)}.`); }
  if (plain) say(`${count(plain, "variable")} ${plain === 1 ? "holds" : "hold"} something other than a design value and ${plain === 1 ? "was" : "were"} passed over.`);
  if (past.length) say(`Past what a design system shows, so left out: ${past.join(", ")}.`);
  return out;
}

// ---------- the title and the brand book

const ACRONYM = /^(ui|ux|css|api|cli|sdk|ai|hq|io|tv|uk|us|eu)$/i;
function humanTitle(s) {
  const t = String(s).replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean).map((w) => (ACRONYM.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(" ");
  return t.slice(0, 80).trim();
}
const VAGUE = /^(ui|web|app|www|client|frontend|front-end|site|website|design-system|design-tokens|tokens|theme|components|core|styles?|root|monorepo|workspace|my-app|my-v0-project|vite[_-]react[_-]shadcn[_-]ts|vite-project|nextjs?|react-app|package)$/i;
function titleOf(root, pkg) {
  const folder = root === os.homedir() || path.dirname(root) === root ? "" : path.basename(root);
  const shown = own(pkg, "displayName"), name = own(pkg, "name");
  if (typeof shown === "string" && humanTitle(shown)) return { title: String(shown).replace(/[^\p{L}\p{N} &'.,+-]/gu, "").trim().slice(0, 80) || humanTitle(shown), pkg: true };
  if (typeof name === "string") {
    const m = /^(?:@([\w.-]+)\/)?([\w.-]+)$/.exec(name.trim());
    if (m && !VAGUE.test(m[2])) return { title: humanTitle(m[2]), pkg: true };
    if (m?.[1]) return { title: humanTitle(`${m[1]} ${m[2]}`), pkg: true };
  }
  return { title: humanTitle(folder) || "Design system" };
}

const list = (a) => (a.length < 2 ? a.join("") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
const ticks = (a, n = 8) => `${a.slice(0, n).map((x) => `\`${x}\``).join(", ")}${a.length > n ? ` and ${a.length - n} more` : ""}`;
function brandBook(title, model, components, assets, sources, file) {
  const L = [file ? `${title}'s design system, read from \`${file}\`. The tokens keep the names they have there.` : `${title}'s design system, read from its code. The tokens keep the names the code gives them, so a design made with them says what the code says.`, ""];
  if (model.colors.length) {
    L.push("## Colors", "");
    const pairs = model.colors.map((c) => [c.name, /^Text on ([\w.-]+)$/.exec(c.usage)?.[1]]).filter(([, g]) => g && model.colors.some((c) => c.name === g));
    L.push(`- ${count(model.colors.length, "color")} in ${model.themes.length === 1 ? `one theme (${model.themes[0].name})` : `${model.themes.length} themes: ${list(model.themes.map((t) => t.name))}. Set \`data-theme\` to switch`}.`);
    for (const [fg, bg] of pairs.slice(0, 12)) L.push(`- Text on \`${bg}\` is \`${fg}\`.`);
    L.push("- Use a color by its name, so it follows the theme.", "");
  }
  const fams = Object.entries(model.type.families), styles = model.type.groups.flatMap((x) => x.styles);
  if (fams.length || styles.length) {
    L.push("## Type", "");
    for (const [k, v] of fams) { const f = firstFamily(v), here = model.type.fonts.some((x) => x.family.toLowerCase() === f.toLowerCase()); L.push(`- \`--font-${k}\` is ${f}${here ? ", and its files are here" : ""}.`); }
    if (styles.length) L.push(`- Sizes, each a class: ${ticks(styles.map((s) => s.name), 12)}.`);
    L.push("");
  }
  const shape = [];
  if (model.spacing.length) shape.push(`- Space things with ${ticks(model.spacing.map((s) => s.name))}.`);
  if (model.radius.length) shape.push(`- Round corners with ${ticks(model.radius.map((s) => s.name))}.`);
  if (model.shadow?.tokens.length) shape.push(`- Lift things with ${ticks(model.shadow.tokens.map((s) => s.name))}.`);
  if (shape.length) L.push("## Shape and space", "", ...shape, "");
  if (components.length) L.push("## Components", "", `- ${ticks(components.map((c) => c.name), 24)}.`, "- Each has its props, its choices and how it is written. Their source is here to read; they don't run in this system.", "");
  if (assets.Logos) L.push("## Logos", "", `- ${count(assets.Logos, "file")} in \`assets/Logos\`. Use them as they are.`, "");
  if (sources.size) {
    L.push("## Where it came from", "");
    const rows = [...sources].sort((a, b) => byText(a[0], b[0])).filter(([, what]) => ![...what].every((x) => x === "components" || x === "icons" || x === "logos"));
    for (const [f, what] of rows.slice(0, 40)) L.push(`- \`${show(f)}\`: ${list([...what])}`);
    if (rows.length > 40) L.push(`- and ${rows.length - 40} more files`);
    if (components.length) L.push(`- ${count(components.length, "component file")}, each named on its own page`);
    L.push("");
  }
  return L.join("\n");
}

// ---------- the one way in

const TAILWIND = /^tailwind[\w.-]{0,40}\.(js|cjs|mjs|ts|cts|mts)$/i;
const isTokenJson = (f) => (f.ext === ".json" || f.ext === ".tokens") && !/^(package|package-lock|tsconfig.*|jsconfig|components|composer|manifest|vercel)\.json$|schema\.json$|color-theme\.json$/i.test(f.base)
  && (/(^|[._-])(tokens?|dtcg|themes?|design|colou?rs?|palette|typography|spacing|sizes?|radius|radii|shadows?)([._-]|$)/i.test(f.base) || /(^|\/)(design-?)?(tokens?|style-dictionary)\//i.test(f.rel));

// One tokens file by itself, its text given: the same answer.
export const readTokensFile = (name, text, { title } = {}) => {
  const base = String(name).split(/[\\/]/).pop(), called = humanTitle(base.replace(/\.(tokens\.)?json$|\.tokens$/i, "").replace(/(^|[\s._-])(design[\s._-]*)?(tokens?|variables|figma|studio|export(ed)?|(style[\s._-]*)?dictionary)(?=$|[\s._-])/gi, " ").replace(/\(\d+\)/g, ""));
  return readCodeFolder({ base, text }, { title: title || called || "Design system" });
};
export function readCodeFolder(dir, { title, limits = {} } = {}) {
  const lim = { ...CODE_LIMITS, ...limits }, one = isObj(dir) ? dir : null;
  let root;
  if (!one) try { root = fs.realpathSync(path.resolve(String(dir))); if (!fs.statSync(root).isDirectory()) root = null; } catch { root = null; }
  if (!root && !one) throw new StoreError(400, "That isn't a folder that can be read.");
  const notes = [], say = (s) => { if (!notes.includes(s)) notes.push(s); };
  const unread = new Set(), files = one ? [{ rel: one.base, base: one.base, ext: ".json", size: one.text.length }] : walk(root, lim, say, unread);
  const out = new Map(), sources = new Map(), tooBig = [];
  let textLeft = lim.text, spent = false;
  const ctx = {
    files, lim, say, faces: [], google: new Set(),
    used: (rel, what) => { if (!sources.has(rel)) sources.set(rel, new Set()); sources.get(rel).add(what); },
    put: (rel, data) => out.set(rel, data),
    // text (the default) or bytes; null when it can't be read
    read(f, max, asText = true) {
      if (asText && textLeft <= 0) { spent = true; return null; }
      const b = one ? Buffer.from(one.text) : readBytes(root, f.rel, max);
      if (b?.unread) { unread.add(f.rel); return null; }
      if (!asText || !b) return b;
      if (b.big) { tooBig.push(f.rel); return null; }
      textLeft -= b.length;
      return b.includes(0) ? null : b.toString("utf8");
    },
  };
  const each = (pick, fn) => { for (const f of files.filter(pick)) { const t = ctx.read(f, lim.textFile); if (t != null) fn(f, t); } };

  const g = new Gathered(), built = [];
  each((f) => /^\.(css|scss|pcss|postcss)$/.test(f.ext) && !/\.min\.css$|\.module\.s?css$/i.test(f.base), (f, t) => {
    if (/^\s*\/\*!? ?(! )?tailwindcss v/i.test(t.slice(0, 200))) { built.push(f.rel); return; }      // what Tailwind wrote, not what was written for it
    wrappersIn(t, g); readCss(f, t, g, ctx);
  });
  each((f) => /^(layout|_app|_document|app|fonts?)\.(tsx?|jsx?|mjs)$/i.test(f.base), (f, t) => { if (t.includes("next/font")) readNextFont(f, t, g, ctx); });
  each((f) => one || isTokenJson(f), (f, t) => readJson(f, t, g, ctx));
  each((f) => TAILWIND.test(f.base), (f, t) => { wrappersIn(t, g); readTailwind(f, t, g, ctx); });
  if (built.length) say(`Written by Tailwind, not by hand, so not read: ${some(built)}.`);

  let pkg = null;
  const pf = files.find((f) => f.rel === "package.json");
  if (pf) try { const j = JSON.parse(ctx.read(pf, lim.textFile)); if (isObj(j)) pkg = j; } catch {}
  const named = typeof title === "string" && title.trim() ? { title: title.replace(/[<>\p{Cc}]/gu, "").trim().slice(0, 120) || "Design system" } : titleOf(root, pkg);
  if (named.pkg) ctx.used("package.json", "the name");

  const fonts = gatherFonts(ctx);
  const components = gatherComponents(ctx);
  const assets = gatherAssets(ctx);
  const tokens = buildTokens(g, ctx, fonts.faces, named.title);
  for (const f of fonts.out) ctx.put(f.file, f.buf);
  let text = JSON.stringify(tokens, null, 2) + "\n";
  if (Buffer.byteLength(text) > sizeCap("tokens.json").max) text = JSON.stringify(tokens) + "\n";
  const model = parseTokens(text);
  ctx.put("tokens.json", text);
  if (unread.size) say(`Couldn't be read, so left out: ${some([...unread])}.`);
  if (tooBig.length) say(`Over ${lim.textFile >> 20} MB, so not read: ${some(tooBig)}.`);
  if (spent) say(`The folder holds more than ${lim.text >> 20} MB of code, so the rest of it was not read.`);
  if (!model.colors.length && !model.type.groups.length && !Object.keys(model.type.families).length && !components.length) say("No design tokens or components were found here. They are looked for in CSS and SCSS variables, a Tailwind config, JSON tokens and a components folder.");
  ctx.put("README.md", brandBook(named.title, model, components, assets, sources, one?.base));

  // the same checks a save makes, so one bad file never refuses the rest
  const ready = Object.create(null), refused = [];
  for (const rel of [...out.keys()].sort(byText)) {
    const data = out.get(rel), size = Buffer.byteLength(data);
    if (checkPath(rel).reason || size > sizeCap(rel).max) refused.push(rel); else ready[rel] = data;
  }
  if (refused.length) say(`Not something a design system can hold, so left out: ${some(refused)}.`);
  return {
    title: named.title,
    files: { ...ready },
    unread: [...unread].sort(byText).slice(0, 200),
    found: {
      colors: model.colors.length, type: model.type.groups.reduce((n, x) => n + x.styles.length, 0), spacing: model.spacing.length, radius: model.radius.length, shadow: model.shadow?.tokens.length || 0,
      fonts: model.type.fonts.length, components: components.length, assets: assets.Logos + assets.Icons, sources: [...sources.keys()].sort(byText).map(show),
    },
    notes: notes.length > lim.notes ? [...notes.slice(0, lim.notes), `And ${notes.length - lim.notes} more notes like these.`] : notes,
  };
}
