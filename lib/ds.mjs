// OpenRender design systems on the server: the files under project/ (format: viewer/ds-compile.js), writes of
// many files at once (all or none, the index last), uploads, what is generated on every save (tokens.css,
// manifest.json, the api/ cards and the README's generated sections), the frame a component preview runs in,
// versions (one a minute, every author named), export, and a dashboard's look made from a system.
//
//   project/design-system.json   the index: {v, layout, title, namespace, libraries, groups, assetGroups, lastChange}
//   project/tokens.json          the tokens (the grammar is in viewer/ds-compile.js); tokens.css is compiled from it
//   project/README.md, *.md      the brand book and further sections
//   project/components/...       <Comp>/README.md and preview.html, bundle.js, bundle.css, index.d.ts, lib/*.js, Cover/
//   project/fonts/, assets/      font files; logos, icons and images in groups
//   project/blobs/<hash>         uploads an index names, served at /a/<id>/_blob/<hash>
//   .ds-history/                 versions

import fs, { plainName } from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { alone, marked, named, thin, within } from "./version-mark.mjs";
import { firstVersion } from "./versions.mjs";
import { StoreError, safeRel } from "./store.mjs";
import { zip } from "./zip.mjs";
import {
  authorPart, parseTokens, compileCss, checkPath, sizeCap, GENERATED, TEXT_EXT, componentsOf, assetsOf, sectionsOf, withGenerated, rescueLines,
  tokensCard, componentCard, typeClasses, assetCard, manifestOf, lookFromSystem, describeFile, toRgb, hexOf, colorIn, luminance, cssVar, cssIdent, contrast, appearancesOf, fontsMissing, firstFamily, LOOK_NOW,
} from "../viewer/ds-compile.js";
import { dict } from "../viewer/own.js";
import { writeAtomic, writeAll, removeFile, asOne, whenDone, readVersionIndex } from "./atomic.mjs";
import { contentHash, sameBase } from "./base.mjs";

export { writeAtomic };

export const DS_DIR = "project";
export const DS_INDEX = "project/design-system.json";
const VERSION_MS = 60 * 1000;
const MAX_VERSIONS = 300;
const MAX_FILES = 4096;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const rid = (p, n = 6) => p + [...crypto.randomBytes(n)].map((b) => B58[b % 58]).join("");
const now = () => new Date().toISOString();
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const readText = (t) => { try { const v = JSON.parse(t); return isObj(v) ? v : null; } catch { return null; } };
const readJson = (f, fb = null) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch { return fb; } };
const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32);

// A namespace from a title: "Harbor UI" -> HarborUI
export const namespaceOf = (title) => (String(title || "").replace(/[^A-Za-z0-9 ]+/g, " ").split(/\s+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join("").replace(/^[0-9]+/, "") || "DS").slice(0, 40);

const NEW_TOKENS = {
  color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [] },
  type: { fonts: [], families: {}, groups: [] },
  spacing: { tokens: [] }, radius: { tokens: [] },
};
export function writeNewDs(dir, title) {
  const p = (f) => path.join(dir, DS_DIR, f);
  writeAtomic(p("design-system.json"), JSON.stringify({ v: 1, layout: "files", title, namespace: namespaceOf(title), libraries: [], groups: [], assetGroups: {} }, null, 2) + "\n");
  writeAtomic(p("tokens.json"), JSON.stringify({ name: title, ...NEW_TOKENS }, null, 2) + "\n");
  regenerateDir(dir, title);
}

// A font file by its first bytes.
export function fontKind(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 4) return null;
  const s = buf.subarray(0, 4).toString("latin1");
  if (s === "wOF2") return "woff2";
  if (s === "wOFF") return "woff";
  if (s === "OTTO") return "otf";
  if (s === "ttcf") return "ttc";
  if (s === "true" || buf.readUInt32BE(0) === 0x00010000) return "ttf";
  return null;
}

// A font file's family, weight and style from its name (without .woff2), as foundries write them: SourceSans3-SemiBold,
// Inter_18pt-Regular, Roboto-Italic-VariableFont_wdth,wght, Inter[wght]. A variable font covers every weight.
const WEIGHTS = [
  [/^(extra|ultra)[-_ ]?light$/, "200"], [/^(semi|demi)[-_ ]?bold$/, "600"], [/^(extra|ultra)[-_ ]?bold$/, "800"], [/^(thin|hairline)$/, "100"], [/^light$/, "300"],
  [/^(regular|normal|book|roman)$/, "400"], [/^medium$/, "500"], [/^(bold)$/, "700"], [/^(black|heavy)$/, "900"], [/^(variable(font)?|vf|var)$/, "100 900"], [/^[1-9]00$/, null],
];
const STYLE_WORD = "(?:extra|ultra|semi|demi)[-_ ]?(?:light|bold)|thin|hairline|light|regular|normal|book|roman|medium|bold|black|heavy|variable(?:font)?|vf|var|[1-9]00|italic|oblique|\\d+pt";
export function fontFromName(name) {
  let rest = String(name), weight = null, style = "normal";
  if (/\[[^\]]*\bwght\b[^\]]*\]$|VariableFont_[\w,]*wght[\w,]*$/i.test(rest)) weight = "100 900";
  const read = (words) => {
    for (const w of words.toLowerCase().match(new RegExp(STYLE_WORD, "g")) || []) {
      if (/^(italic|oblique)$/.test(w)) style = w;
      const hit = WEIGHTS.find(([re]) => re.test(w));
      if (hit) weight ||= hit[1] || w;
    }
  };
  rest = rest.replace(/\[[^\]]*\]$/, "").replace(/(VariableFont)_[\w,]+$/i, "$1");
  // the words after a dash or an underscore at the end, run together or not: -SemiBoldItalic, -Bold-Italic
  const tail = new RegExp(`[-_]((?:${STYLE_WORD})+)$`, "i");
  for (let m; (m = tail.exec(rest)) && m.index > 0; rest = rest.slice(0, m.index)) read(m[1]);
  const family = rest.replace(/([a-z])([A-Z0-9])/g, "$1 $2").replace(/[-_]+/g, " ").trim() || String(name);
  // with no dash the words may be the family's own name (Archivo Black), so they stay in it and say the weight too
  if (!weight) read((new RegExp(` ((?:(?:${STYLE_WORD}) ?)+)$`, "i").exec(family) || [])[1] || "");
  return { family, weight: weight || "400", style };
}

// Every file under project/, history and dot files aside: [{path, size, mtime}]
export function listDs(dir) {
  const base = path.join(dir, DS_DIR);
  const out = [];
  const walk = (d) => {
    let list = [];
    try { list = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of list) {
      if (e.name.startsWith(".") && e.name !== ".image-slots.state.json") continue;
      const f = path.join(d, e.name);
      if (e.isDirectory()) walk(f);
      else if (e.isFile()) { const st = fs.statSync(f); out.push({ path: path.relative(base, f).split(path.sep).join("/"), size: st.size, mtime: st.mtimeMs }); }
    }
  };
  walk(base);
  return out.sort((a, b) => a.path.localeCompare(b.path));
}

const bigScript = (p) => /^components\/(lib\/|bundle\.js$|src\/)/.test(p);
// The files as text where they are text: {path: text} (binaries and big scripts left out unless all).
export function textFiles(dir, list = listDs(dir), { all = false } = {}) {
  const out = {};
  for (const f of list) {
    if (!TEXT_EXT.test(f.path)) continue;
    if (!all && (f.size > 600 << 10 || (bigScript(f.path) && f.path !== "components/bundle.js"))) continue;
    try {
      let t = fs.readFileSync(path.join(dir, DS_DIR, f.path), "utf8");
      // only the bundle's header is needed for the component list
      if (!all && f.path === "components/bundle.js" && t.length > 20000) t = t.slice(0, 20000);
      out[f.path] = t;
    } catch {}
  }
  return out;
}

function readIndex(dir) {
  const v = readJson(path.join(dir, DS_INDEX), null);
  return isObj(v) ? v : {};
}

// tokens.json or design-system.json, to change and write back: {} when there is none, null when it is there but isn't
// a JSON object (a slip in a hand edit). Nothing writes over it then: what it holds stays for the person to put right.
function ownJson(dir, rel) {
  let text = "";
  try { text = fs.readFileSync(path.join(dir, DS_DIR, rel), "utf8"); } catch (e) { return e.code === "ENOENT" ? {} : null; }
  if (!text.trim()) return {};
  try { const v = JSON.parse(text); return isObj(v) ? v : null; } catch { return null; }
}
const indexNotes = (dir) => (ownJson(dir, "design-system.json") ? [] : ["design-system.json is not a JSON object, so its groups and libraries aren't used; it is left as it is until you put it right"]);

// The libraries previews load: the index's, else manifest.json's; each with whether the system carries it.
export function librariesOf(dir, index = readIndex(dir)) {
  let libs = Array.isArray(index.libraries) ? index.libraries : null;
  if (!libs) { const m = readJson(path.join(dir, DS_DIR, "manifest.json"), null); libs = Array.isArray(m?.libraries) ? m.libraries : []; }
  return libs.filter(isObj).slice(0, 12).map((l) => {
    const file = typeof l.file === "string" ? l.file.replace(/^\.\//, "").replace(/^project\//, "") : null;
    const ok = !!file && !checkPath(file).reason && /^components\/lib\/[^/]+\.js$/.test(file) && fs.existsSync(path.join(dir, DS_DIR, file));
    return { name: String(l.name || file || "library").slice(0, 60), version: l.version ? String(l.version).slice(0, 30) : null, global: l.global ? String(l.global).slice(0, 60) : null, file, carried: ok };
  });
}

// What the generated files are made from.
function systemOf(dir, title) {
  const list = listDs(dir);
  const files = textFiles(dir, list);
  // these two whatever their size: what is generated replaces part of the one, and is made from the other
  for (const p of ["README.md", "tokens.json"]) if (!(p in files) && list.some((f) => f.path === p)) files[p] = fs.readFileSync(path.join(dir, DS_DIR, p), "utf8");
  const index = readIndex(dir);
  const model = parseTokens(files["tokens.json"] ?? "{}");
  const { components, cover, namespace } = componentsOf(files, index);
  const assets = assetsOf(list.map((f) => f.path), index);
  const sections = sectionsOf(files);
  const libraries = librariesOf(dir, index);
  const fonts = model.type.fonts;
  return { list, files, index, model, components, cover, namespace: namespace || namespaceOf(title || index.title), assets, sections, libraries, fonts, title: title || index.title || model.name || "Design system" };
}

// tokens.css, manifest.json, api/*.md and the README's generated sections (readme: false leaves the README alone).
// The colours a system had, in .ds-colours.json beside project/: [{name, theme, hex}], the latest last. A sheet's cell keeps a
// colour as a plain #hex, so that Excel and an older OpenRender read it, and goes on following the system by this list
// (sheetLook). It is added to whenever tokens.css is made again: what stood in the old one and is another colour now.
const HAD = ".ds-colours.json", HAD_MAX = 400;
const solid = (v) => { const c = toRgb(v); return c && (c.a ?? 1) === 1 ? hexOf({ ...c, a: 1 }).toLowerCase() : null; };
function huesOf(css) {
  const out = {};
  for (const [, sel, body] of css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    const theme = /\[data-theme="([^"]+)"\]/.exec(sel)?.[1];
    if (theme) for (const [, k, v] of body.matchAll(/--((?:[\w-]|\\.)+)\s*:\s*([^;]+);/g)) { const hex = solid(v.trim()); if (hex) (out[theme] ||= {})[k.replace(/\\/g, "")] = hex; }
  }
  return out;
}
function keepHad(dir, css) {
  let was;
  try { was = fs.readFileSync(path.join(dir, DS_DIR, "tokens.css"), "utf8"); } catch { return; }
  if (was === css) return;
  const a = huesOf(was), b = huesOf(css), more = [];
  for (const [theme, hues] of Object.entries(a)) for (const [name, hex] of Object.entries(hues)) if (b[theme]?.[name] !== hex) more.push({ name, theme, hex });
  if (!more.length) return;
  const file = path.join(dir, HAD), same = (x, y) => x.name === y.name && x.theme === y.theme && x.hex === y.hex;
  const had = (Array.isArray(readJson(file, [])) ? readJson(file, []) : []).filter((x) => x && !more.some((y) => same(x, y)));
  try { writeAtomic(file, JSON.stringify([...had, ...more].slice(-HAD_MAX)) + "\n"); } catch (e) { console.error(`${dir}: ${HAD}: ${e.message}`); }
}

// What a system was when an OpenRender that counts looks (LOOK_NOW, viewer/dash-looks.js) first changed it: {was: key} in
// .ds-look.json beside project/. A render from before keeps its look for as long as the system is what it was then, so
// also once that change is undone.
const LOOK = ".ds-look.json";
const inOrderOf = (v) => (Array.isArray(v) ? v.map(inOrderOf) : isObj(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, inOrderOf(v[k])])) : v);
function lookKey(dir) {
  const text = (rel) => { try { return fs.readFileSync(path.join(dir, DS_DIR, rel), "utf8"); } catch { return ""; } };
  let tokens = text("tokens.json");
  try { tokens = JSON.stringify(inOrderOf(JSON.parse(tokens))); } catch {}
  return crypto.createHash("sha1").update([tokens, text("components/bundle.css"), ...listDs(dir).filter((f) => f.path.startsWith("fonts/")).map((f) => `${f.path}:${f.size}`)].join("\0")).digest("hex").slice(0, 16);
}
function keepLook(dir, was) {
  const file = path.join(dir, LOOK);
  if (fs.existsSync(file) || was === lookKey(dir)) return;
  try { writeAtomic(file, JSON.stringify({ was }) + "\n"); } catch (e) { console.error(`${dir}: ${LOOK}: ${e.message}`); }
}
const asBefore = (dir) => { const had = readJson(path.join(dir, LOOK), null); return !had || had.was === lookKey(dir); };
// Changed straight on disk, tokens.css still says what it was.
function keepLookOnDisk(dir, model) {
  let had;
  try { had = fs.readFileSync(path.join(dir, DS_DIR, "tokens.css"), "utf8"); } catch { return; }
  const plain = (css) => css.replace(/\/\*[\s\S]*?\*\/|^@import [^\n]*$/gm, "").trim();
  if (!model.error && plain(had) !== plain(compileCss(model, { before: true }))) keepLook(dir, null);
}

// While tokens.json isn't JSON, what was made from it stays as it was. Returns {drops, notes, paths}.
export function regenerateDir(dir, title, note = () => {}, { readme: withReadme = true } = {}) {
  const sys = systemOf(dir, title);
  const P = (f) => path.join(dir, DS_DIR, f);
  const paths = [];
  const put = (rel, text) => {
    let cur = null;
    try { cur = fs.readFileSync(P(rel), "utf8"); } catch {}
    if (cur === text) return;
    note(`${DS_DIR}/${rel}`);
    writeAtomic(P(rel), text);
    paths.push(rel);
  };
  if (!sys.model.error) {
    const css = compileCss(sys.model, { title: sys.title });
    keepHad(dir, css);
    put("tokens.css", css);
  }
  const prev = readJson(P("manifest.json"), null);
  put("manifest.json", JSON.stringify(manifestOf({ index: { ...sys.index, title: sys.title }, components: sys.components, namespace: sys.namespace, libraries: sys.libraries.map(({ carried, ...l }) => l), assets: sys.assets, prev }), null, 2) + "\n");
  const cards = new Set();
  const card = (rel, text) => { cards.add(rel); put(rel, text); };
  if (sys.model.error) cards.add("api/tokens.md");
  else card("api/tokens.md", tokensCard(sys.model, sys.title));
  const dts = sys.files["components/index.d.ts"] || "";
  for (const c of sys.components) card(`api/components/${c.name}.md`, componentCard(c, { bundle: sys.files["components/bundle.js"] != null, bundleCss: sys.files["components/bundle.css"] != null, markup: sys.files[c.preview] || "", source: sys.files["components/bundle.js"] == null ? sys.list.find((f) => f.path.startsWith(`components/src/${c.name}.`))?.path || null : null, namespace: sys.namespace, dts: sys.files[`components/${c.name}/${c.name}.d.ts`] || dts }));
  const sizes = Object.fromEntries(sys.list.map((f) => [f.path, f.size]));
  const blobs = {};
  for (const [g, d] of Object.entries(isObj(sys.index.assetGroups) ? sys.index.assetGroups : {})) for (const [n, f] of Object.entries(isObj(d?.files) ? d.files : {})) if (f?.blob) blobs[`assets/${g}/${n}`] = f.blob;
  for (const a of sys.assets) if (a.files.length) card(`api/assets/${a.name}.md`, assetCard(a, { sizes, readme: sys.files[a.readme] || "", blobs }));
  // stale cards go
  for (const f of sys.list) if (f.path.startsWith("api/") && !cards.has(f.path)) { note(`${DS_DIR}/${f.path}`); try { removeFile(P(f.path)); paths.push(f.path); } catch {} }
  const readme = sys.files["README.md"] ?? "";
  if (withReadme) put("README.md", withGenerated(readme, { title: sys.title, namespace: sys.namespace, components: sys.components, fonts: sys.fonts, sections: sys.sections, assets: sys.assets, hasBundleCss: sys.list.some((f) => f.path === "components/bundle.css"), hasBundle: sys.list.some((f) => f.path === "components/bundle.js"), libraries: sys.libraries.filter((l) => l.carried) }));
  return { drops: sys.model.drops, notes: sys.model.notes, paths };
}

// The gallery's card: the first theme's colours, and whether there is a cover.
export function dsPreview(dir) {
  const list = listDs(dir);
  let model = null;
  try { model = parseTokens(fs.readFileSync(path.join(dir, DS_DIR, "tokens.json"), "utf8")); } catch { model = parseTokens("{}"); }
  const first = model.themes[0].id;
  const colors = model.colors.map((c) => colorIn(model, c.name, first)).filter((c) => c?.rgb).map((c) => ({ css: c.css, l: luminance(c.rgb) }));
  const cover = list.find((f) => f.path === "components/Cover/preview.html");
  let h = 288;
  if (cover) { try { const m = /height\s*=\s*"?(\d+)/.exec(fs.readFileSync(path.join(dir, DS_DIR, cover.path), "utf8").split("\n", 1)[0]); if (m) h = Math.max(240, Math.min(360, +m[1])); } catch {} }
  return { ds: true, colors: colors.slice(0, 12).map((c) => c.css), cover: !!cover, coverH: h, theme: first, files: list.length };
}
export function dsKey(dir) {
  const parts = [];
  for (const f of listDs(dir)) if (f.path === "tokens.json" || f.path.startsWith("components/Cover/")) parts.push(f.path, f.mtime, f.size);
  return crypto.createHash("sha1").update(parts.join(":")).digest("hex").slice(0, 16);
}

// What a system's tokens.css depends on: tokens.json and the font files. Pictures of boards that use it are named by it.
export function cssKeyOf(dir) {
  const parts = [];
  for (const f of listDs(dir)) if (f.path === "tokens.json" || f.path.startsWith("fonts/")) parts.push(f.path, f.mtime, f.size);
  return crypto.createHash("sha1").update(parts.join(":")).digest("hex").slice(0, 16);
}

export function openDs({ store, emit = () => {}, user = "You" }) {
  // The person: the app's own (comments.user, renamed when a hosted request knows them better), or a name.
  const person = user && typeof user === "object" ? user : { name: String(user || "You").slice(0, 60), kind: "person" };
  const seqs = new Map();
  const seq = (id) => seqs.get(id) || 0;
  const bump = (id) => { const s = seq(id) + 1; seqs.set(id, s); return s; };

  function folder(id) {
    const a = store.get(id);
    if (a.type !== "design-system") throw new StoreError(400, `${id} is a ${a.type}; this works on design systems`);
    return { a, dir: store.rootOf(id) };
  }
  function writable(id) {
    const r = folder(id);
    if (r.a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
    return r;
  }
  function authorOf(body = {}) {
    if (body.as === "agent") return { name: typeof body.name === "string" && body.name.trim() ? body.name.trim().slice(0, 60) : "Agent", kind: "agent" };
    return { ...person };
  }

  // ---------- reading

  function read(id) {
    const { a, dir } = folder(id);
    const list = listDs(dir);
    const texts = textFiles(dir, list);
    const index = readIndex(dir);
    const model = parseTokens(texts["tokens.json"] ?? "{}");
    const libs = librariesOf(dir, index);
    const missing = libs.filter((l) => !l.carried);
    return {
      seq: seq(id), version: readHist(dir).at(-1)?.id || null, title: a.title, index,
      files: list.map((f) => ({ path: f.path, size: f.size, mtime: f.mtime, ...describeFile(f.path), ...(f.path in texts ? { text: texts[f.path] } : {}) })),
      drops: model.drops, notes: [...model.notes, ...indexNotes(dir)], libraries: libs,
      static: missing.length ? `The previews stand still: this design system lists ${missing.map((l) => `${l.name}${l.version ? " " + l.version : ""}`).join(", ")} but doesn't carry ${missing.length === 1 ? "it" : "them"}, and OpenRender never loads code from the web. Ask your agent to add ${missing.length === 1 ? "it" : "them"} to components/lib/.` : null,
      user: person.name,
    };
  }

  function readOne(id, rel) {
    const { dir } = folder(id);
    const c = checkPath(rel);
    if (c.reason) throw new StoreError(400, `${rel}: ${c.reason}`);
    const f = path.join(dir, DS_DIR, c.path);
    let buf;
    try { buf = fs.readFileSync(f); } catch { throw new StoreError(404, `no file ${rel} in this design system`); }
    return { path: c.path, size: buf.length, buf, text: TEXT_EXT.test(c.path) && !buf.includes(0) ? buf.toString("utf8") : null };
  }

  // ---------- writing: {path: text | {base64} | {text} | null}, all or none, the index last

  // Removals first: on a disk that takes logo.png and Logo.png for one file, a new capital is a write and a removal of
  // the same file, and the write has to be the one that stays.
  const inOrder = (list) => { const at = (w) => (w.del ? 0 : w.rel === "design-system.json" ? 2 : 1); return list.sort((a, b) => at(a) - at(b)); };
  // The bytes of a base64 text, with or without the data: address in front; null when it is something else.
  const fromBase64 = (s) => { const t = s.replace(/^\s*data:[^,]*;base64,/i, ""); return /[^A-Za-z0-9+/=_\s-]/.test(t) ? null : Buffer.from(t, "base64"); };

  function prepare(dir, files) {
    if (!isObj(files) || !Object.keys(files).length) throw new StoreError(400, "files is {\"path\": \"text\" | {\"base64\": \"...\"} | null}, at least one");
    const entries = Object.entries(files);
    if (entries.length > 1000) throw new StoreError(400, "at most 1000 files in one write");
    const out = [], skipped = [];
    const existing = new Set(listDs(dir).map((f) => f.path));
    for (const [raw, v] of entries) {
      const rel = String(raw).replace(/^\.\//, "").replace(/^project\//, "");
      const c = checkPath(rel);
      if (c.reason) throw new StoreError(400, `${raw}: ${c.reason}`);
      if (GENERATED(rel)) { skipped.push({ path: rel, reason: "generated on every save from tokens.json and the other files; yours was not kept" }); continue; }
      if (v === null) { if (existing.has(rel)) out.push({ rel, del: true }); continue; }
      let buf;
      if (typeof v === "string") buf = Buffer.from(v, "utf8");
      else if (isObj(v) && typeof v.text === "string") buf = Buffer.from(v.text, "utf8");
      else if (isObj(v) && typeof v.base64 === "string") buf = fromBase64(v.base64);
      else if (isObj(v) && /\.json$/i.test(rel)) buf = Buffer.from(JSON.stringify(v, null, 2) + "\n");      // JSON given as it is, not as its text
      else throw new StoreError(400, `${raw}: a file is text, {"base64": "..."} or null to remove it`);
      if (!buf) throw new StoreError(400, `${raw}: its base64 isn't base64`);
      const cap = sizeCap(rel);
      if (buf.length > cap.max) throw new StoreError(413, `${raw}: ${cap.msg}`);
      if (rel.startsWith("fonts/") && !fontKind(buf)) throw new StoreError(400, `${raw}: not a font file (woff2, woff, ttf or otf, by its first bytes)`);
      if (rel === "tokens.json" || rel === "design-system.json") {
        let j;
        try { j = JSON.parse(buf.toString("utf8")); } catch (e) { throw new StoreError(400, `${raw} is not JSON: ${e.message}`); }
        if (!isObj(j)) throw new StoreError(400, `${raw} is a JSON object`);
        if (rel === "design-system.json") {
          if (j.title != null && typeof j.title !== "string") throw new StoreError(400, "design-system.json: title is text");
          if (j.namespace != null && !(typeof j.namespace === "string" && /^[A-Za-z_$][A-Za-z0-9_$]{0,63}$/.test(j.namespace))) throw new StoreError(400, "design-system.json: namespace is a JS identifier, like Harbor");
          if (j.libraries != null && !Array.isArray(j.libraries)) throw new StoreError(400, "design-system.json: libraries is a list of {name, version, global, file}");
          if (j.groups != null && !Array.isArray(j.groups)) throw new StoreError(400, "design-system.json: groups is a list of asset group names");
          // what it is synced from stays, also for a writer that doesn't know of it (lib/ds-sync.mjs); source: null ends it.
          // Not while a change is taken back: undoing the sync that made the mark takes the mark too, or the next sync would
          // think its files had been deleted by hand.
          const from = store.versionMark?.undoOf ? null : ownJson(dir, rel)?.source;
          if (j.source === undefined && isObj(from)) buf = Buffer.from(JSON.stringify({ ...j, source: from }, null, 2) + "\n");
          if (j.assetGroups != null && !isObj(j.assetGroups)) throw new StoreError(400, "design-system.json: assetGroups is {Group: {name, tile, order}}");
        }
      }
      if (rel === "components/bundle.js" && /<\/script|<!--/i.test(buf.toString("utf8"))) skipped.push({ path: rel, reason: "kept, but it holds </script or <!--, which ends an inline script where a consumer inlines it", kept: true });
      out.push({ rel, buf });
    }
    const after = new Set(existing);
    for (const w of out) w.del ? after.delete(w.rel) : after.add(w.rel);
    if (after.size > MAX_FILES) throw new StoreError(413, `a system holds at most ${MAX_FILES} files`);
    return { out: inOrder(out), skipped };
  }

  function apply(id, dir, list) {
    for (const w of list) store.noteWrite(id, `${DS_DIR}/${w.rel}`);
    const fileOf = (w) => path.join(dir, DS_DIR, w.rel);
    for (const w of list) if (!safeRel(w.rel) && w.rel !== ".image-slots.state.json") throw new StoreError(400, `bad path ${JSON.stringify(w.rel)}`);
    const was = lookKey(dir);
    writeAll(list.map((w) => ({ file: fileOf(w), data: w.del ? null : w.buf })));
    keepLook(dir, was);
    whenDone(() => { for (const w of list) if (w.del) pruneEmpty(path.dirname(fileOf(w)), path.join(dir, DS_DIR)); });
  }
  function pruneEmpty(d, stop) {
    while (d.startsWith(stop + path.sep)) { try { if (fs.readdirSync(d).length) return; fs.rmdirSync(d); } catch { return; } d = path.dirname(d); }
  }

  function finish(id, dir, a, author, { note, via, wrote = [], removed = [], client, version } = {}) {
    // the index's lastChange, then everything generated
    const idx = ownJson(dir, "design-system.json") || {}, broken = indexNotes(dir);
    idx.lastChange = { by: author.name, at: now(), via: via || (author.kind === "agent" ? "agent" : "page"), ...(note ? { note: String(note).replace(/\s+/g, " ").slice(0, 280) } : {}) };
    if (!idx.title) idx.title = a.title;
    if (!broken.length) {
      store.noteWrite(id, DS_INDEX);
      writeAtomic(path.join(dir, DS_INDEX), JSON.stringify(idx, null, 2) + "\n");
    }
    const r = regenerateDir(dir, a.title, (rel) => store.noteWrite(id, rel));
    store.touch(id);
    const s = bump(id);
    const ver = version || readHist(dir).at(-1)?.id || null;
    // the index's title is the artifact's title
    if (typeof idx.title === "string" && idx.title.trim() && idx.title !== a.title && wrote.includes("design-system.json")) {
      try { const na = store.update(id, { title: idx.title }); emit({ type: "renamed", id, title: na.title }); } catch {}
    }
    emit({ type: "changed", id, path: DS_INDEX, paths: [...wrote, ...removed, ...r.paths].map((p) => `${DS_DIR}/${p}`), seq: s, version: ver, ...(client ? { client } : {}) });
    return { seq: s, version: ver, drops: r.drops, notes: [...r.notes, ...broken], generated: r.paths };
  }

  // The files a save also writes into: what is generated in them changes their hash though nobody edited them.
  const GENERATES = ["README.md", "design-system.json"];
  // A base from before such a save still holds while what people write in the file is the same: for each state a save
  // replaced, its hash and that of its own part (the README without its generated sections, the index without lastChange).
  const ownParts = new Map();
  const ownPart = (rel, buf) => { const t = String(buf ?? ""); if (rel === "README.md") return contentHash(authorPart(t).trim()); try { const { lastChange, ...rest } = JSON.parse(t); return contentHash(JSON.stringify(rest)); } catch { return contentHash(t); } };
  const keepPart = (id, rel, buf) => { if (buf == null) return; ownParts.set(`${id}\0${rel}\0${contentHash(buf)}`, ownPart(rel, buf)); if (ownParts.size > 2000) ownParts.delete(ownParts.keys().next().value); };
  const stillHolds = (id, rel, base, buf) => sameBase(base, buf) || (buf != null && GENERATES.includes(rel) && ownParts.get(`${id}\0${rel}\0${String(base).trim()}`) === ownPart(rel, buf));
  // bases: {path: what the writer last read of it} (lib/base.mjs); one that changed since refuses the whole write.
  // apart: it never joins the version before it, so what is there now can be gone back to.
  function write(id, files, { author = person, client, note, bases, apart = false } = {}) {
    const { a, dir } = writable(id);
    const { out, skipped } = prepare(dir, files);
    const readme = out.find((w) => w.rel === "README.md" && !w.del);
    if (readme) {
      const { text, lines, dropped } = rescueLines(readme.buf.toString("utf8"), safeRead(dir, "README.md"));
      if (dropped) skipped.push({ path: "README.md", kept: true, reason: `${dropped === 1 ? "a line" : `${dropped} lines`} under the generated headings ${dropped === 1 ? "was" : "were"} written anew, so a change to ${dropped === 1 ? "it" : "them"} isn't kept: change the file the line names` });
      if (lines.length) { readme.buf = Buffer.from(text); skipped.push({ path: "README.md", kept: true, reason: `${lines.length === 1 ? "a line" : `${lines.length} lines`} written under the generated headings stand${lines.length === 1 ? "s" : ""} above them now, for those are written anew on every save` }); }
    }
    const bytesOf = (rel) => { try { return fs.readFileSync(path.join(dir, DS_DIR, rel)); } catch { return null; } };
    for (const rel of GENERATES) keepPart(id, rel, bytesOf(rel));
    const stale = Object.entries(isObj(bases) ? bases : {}).map(([p, b]) => [String(p).replace(/^\.\//, "").replace(/^project\//, ""), b])
      .filter(([rel, b]) => b != null && out.some((w) => w.rel === rel) && !stillHolds(id, rel, b, bytesOf(rel))).map(([rel]) => rel);
    if (stale.length) {
      const e = new StoreError(409, `${stale.join(", ")} changed since ${stale.length === 1 ? "it was" : "they were"} read, so nothing was written; read ${stale.length === 1 ? "it" : "them"} again and make your change on top`);
      e.data = { files: stale };
      throw e;
    }
    const hashes = (list) => Object.fromEntries(list.map((rel) => [rel, contentHash(bytesOf(rel))]));
    const before = hashes(GENERATES);
    if (!out.length) return { seq: seq(id), wrote: [], removed: [], skipped, drops: parseTokens(safeRead(dir, "tokens.json")).drops, notes: [] };
    startVersion(dir, author, {}, { apart, a })();
    apply(id, dir, out);
    const wrote = out.filter((w) => !w.del).map((w) => w.rel), removed = out.filter((w) => w.del).map((w) => w.rel);
    const r = finish(id, dir, a, author, { note, wrote, removed, client });
    const noFont = wrote.includes("tokens.json") ? fontsMissing(parseTokens(safeRead(dir, "tokens.json"))) : [];
    return { ...r, wrote, removed, skipped, before, ...(noFont.length ? { noFont } : {}), hashes: hashes([...new Set([...wrote, ...GENERATES])]) };
  }
  const safeRead = (dir, rel) => { try { return fs.readFileSync(path.join(dir, DS_DIR, rel), "utf8"); } catch { return "{}"; } };

  // An upload: a font into fonts/ (listed in type.fonts), an asset under assets/<Group>/ (the group in the index).
  function upload(id, rel, buf, { author = person, client, base = null, family = null, weight = null, style = null } = {}) {
    const { dir } = writable(id);
    if (!Buffer.isBuffer(buf) || !buf.length) throw new StoreError(400, "the file is empty");
    rel = String(rel || "").replace(/^\.\//, "").replace(/^project\//, "");
    const c = checkPath(rel);
    if (c.reason) throw new StoreError(400, `${rel}: ${c.reason}`);
    const files = { [rel]: { base64: buf.toString("base64") } };
    if (rel.startsWith("fonts/")) {
      const kind = fontKind(buf);
      if (!kind) throw new StoreError(400, `${rel}: not a font file (woff2, woff, ttf or otf, by its first bytes)`);
      // a tokens.json that isn't JSON is left alone: the font is stored, and the answer's drops say why it isn't listed
      const t = ownJson(dir, "tokens.json");
      if (t) {
        t.type = isObj(t.type) ? t.type : {};
        t.type.fonts = Array.isArray(t.type.fonts) ? t.type.fonts : [];
      }
      if (t && !t.type.fonts.some((f) => f && (f.file === rel || `fonts/${f.file}` === rel))) {
        const g = fontFromName(rel.split("/").pop().replace(/\.[^.]+$/, ""));
        t.type.fonts.push({ family: (family || g.family).replace(/["'`;{}<>\\()]/g, "").slice(0, 100), file: rel, weight: String(weight || g.weight), style: style || g.style });
        files["tokens.json"] = JSON.stringify(t, null, 2) + "\n";
      }
    }
    const m = /^assets\/([^/]+)\//.exec(rel);
    if (m) {
      const idx = ownJson(dir, "design-system.json");
      const groups = Array.isArray(idx?.groups) ? idx.groups : [];
      if (idx && !groups.includes(m[1])) { idx.groups = [...groups, m[1]]; files["design-system.json"] = JSON.stringify(idx, null, 2) + "\n"; }
    }
    const r = write(id, files, { author, client, note: `Added ${rel}`, ...(base != null ? { bases: { [rel]: base } } : {}) });
    return { ...r, path: rel, size: buf.length, url: `/a/${encodeURIComponent(id)}/files/${DS_DIR}/${rel.split("/").map(encodeURIComponent).join("/")}` };
  }

  // The artifact's title changed by hand or by an agent: the index follows.
  function syncTitle(id) {
    try {
      const { a, dir } = folder(id);
      const idx = ownJson(dir, "design-system.json");
      if (!idx || idx.title === a.title) return;
      idx.title = a.title;
      store.noteWrite(id, DS_INDEX);
      writeAtomic(path.join(dir, DS_INDEX), JSON.stringify(idx, null, 2) + "\n");
      regenerateDir(dir, a.title, (rel) => store.noteWrite(id, rel));
      emit({ type: "changed", id, path: DS_INDEX, seq: bump(id) });
    } catch {}
  }

  // Files changed straight on disk: what is generated from them follows. The README is the person's own file, so its
  // generated sections wait for the next save.
  function refresh(id) {
    const { a, dir } = folder(id);
    keepLookOnDisk(dir, parseTokens(safeRead(dir, "tokens.json")));
    const { paths } = regenerateDir(dir, a.title, (rel) => store.noteWrite(id, rel), { readme: false });
    if (paths.length) emit({ type: "changed", id, path: `${DS_DIR}/${paths[0]}`, paths: paths.map((p) => `${DS_DIR}/${p}`) });
    return paths;
  }

  // ---------- the frame a preview runs in

  function frame(id, rel, { theme = null, cover = false, origin = "" } = {}) {
    const { a, dir } = folder(id);
    let html;
    try { html = fs.readFileSync(path.join(dir, DS_DIR, rel), "utf8"); } catch { throw new StoreError(404, `no preview ${rel}`); }
    const list = listDs(dir);
    const model = parseTokens(safeRead(dir, "tokens.json"));
    const th = model.themes.find((t) => t.id === String(theme || "").toLowerCase()) || model.themes[0];
    const depth = rel.split("/").length - 1;
    const up = "../".repeat(depth);
    const css = compileCss(model, { title: a.title, fontBase: up });
    const has = (p) => list.some((f) => f.path === p);
    const libs = librariesOf(dir).filter((l) => l.carried);
    const grounds = model.colors.filter((c) => /(ground|background|^bg|surface|canvas|page)/i.test(c.name) && colorIn(model, c.name, th.id));
    // the ground under a preview is the system's own: a name that is just the ground first (surface, background, bg...)
    grounds.sort((x, y) => (/^(surface|background|bg|ground|canvas|page)$/i.test(y.name) ? 1 : 0) - (/^(surface|background|bg|ground|canvas|page)$/i.test(x.name) ? 1 : 0));
    const ground = grounds.map((c) => colorIn(model, c.name, th.id).rgb).filter(Boolean);
    const groundVar = grounds[0] ? `var(${cssVar(grounds[0].name)}, ` : "";
    const dark = /dark|night|dim/i.test(`${th.id} ${th.name}`) || (ground.length ? luminance(ground[0]) < 0.2 : false);
    const bridge = `(function(){var P=parent,last=0;function h(){var d=document.documentElement,b=document.body;var r=0;if(b){var cs=getComputedStyle(b);r=Math.ceil(b.getBoundingClientRect().height+parseFloat(cs.marginTop||0)+parseFloat(cs.marginBottom||0));var k=b.children;for(var i=0;i<k.length;i++){var q=k[i].getBoundingClientRect();if(q.bottom+scrollY>r)r=Math.ceil(q.bottom+scrollY);}}else r=d.scrollHeight;var w=d.scrollWidth>innerWidth+1?d.scrollWidth:0;if(r+"/"+w!==last){last=r+"/"+w;P.postMessage({oa:"ds-frame",h:r,w:w},"*");}}
addEventListener("message",function(e){var m=e.data;if(!m||m.oa!=="ds")return;if(m.t==="size")last=0;if(m.t==="tokens"){var s=document.getElementById("oa-ds-tokens");if(s)s.textContent=m.css;}if(m.t==="theme"){document.documentElement.setAttribute("data-theme",m.theme);document.documentElement.style.colorScheme=m.dark?"dark":"light";document.documentElement.classList.toggle("oa-dark",!!m.dark);}setTimeout(h,40);});
addEventListener("error",function(e){P.postMessage({oa:"ds-frame",error:String((e&&e.message)||"a script failed")},"*");});
addEventListener("load",function(){h();setTimeout(h,300);if(window.ResizeObserver)new ResizeObserver(h).observe(document.body||document.documentElement);});})();`;
    const inject = [
      `<style id="oa-ds-base">html{color-scheme:light;background:${groundVar ? groundVar + "transparent)" : "transparent"}}html.oa-dark{color-scheme:dark;background:${groundVar ? groundVar + "#1d1e21)" : "#1d1e21"}}body{margin:0;${cover ? "" : "padding:16px 20px;"}}</style>`,
      `<style id="oa-ds-tokens">${css.replace(/<\/style/gi, "<\\/style")}</style>`,
      has("components/bundle.css") ? `<link rel="stylesheet" href="${up}components/bundle.css">` : "",
      `<script>${bridge}</script>`,
      ...libs.map((l) => `<script src="${up}${l.file.split("/").map(encodeURIComponent).join("/")}"></script>`),
      has("components/bundle.js") ? `<script src="${up}components/bundle.js"></script>` : "",
    ].filter(Boolean).join("\n");
    const attr = `data-theme="${th.id}"${dark ? ' class="oa-dark" style="color-scheme:dark"' : ""}`;
    let out = html;
    if (/<html\b[^>]*>/i.test(out)) out = out.replace(/<html\b([^>]*)>/i, (m0, at) => `<html${at.replace(/\sdata-theme\s*=\s*("[^"]*"|'[^']*'|\S+)/i, "")} ${attr}>`);
    if (/<head\b[^>]*>/i.test(out)) out = out.replace(/<head\b[^>]*>/i, (m0) => `${m0}\n<meta charset="utf-8">\n${inject}`);
    else if (/<html\b[^>]*>/i.test(out)) out = out.replace(/<html\b[^>]*>/i, (m0) => `${m0}\n<head><meta charset="utf-8">\n${inject}</head>`);
    else out = `<!doctype html>\n<html ${attr}><head><meta charset="utf-8">\n${inject}</head><body>\n${out}\n</body></html>`;
    void origin;
    return out;
  }

  // Whether a render put on this system with that number of a look (LOOK_NOW; none: before they were counted) looks as it
  // did then. What follows takes the answer as {before}.
  function earlier(id, look) {
    if (look >= LOOK_NOW) return false;
    try { return asBefore(folder(id).dir); } catch { return false; }
  }

  // ---------- a dashboard's look from this system

  function lookOf(id, { before = false } = {}) {
    const { a, dir } = folder(id);
    const model = parseTokens(safeRead(dir, "tokens.json"));
    const look = lookFromSystem(model, { name: a.title, id, fontBase: `/a/${encodeURIComponent(id)}/files/${DS_DIR}/`, before });
    if (before) return look;
    // its type styles and its components' styles, as classes the page can use
    const classes = [...typeClasses(model), bundleOf(dir).rules].join("\n").trim();
    return classes && classes.length < 100000 ? { ...look, classes } : look;
  }
  // tokens.css for use elsewhere (artboards and slides), the font files named from the server's root.
  function cssFor(id, { before = false } = {}) {
    const { a, dir } = folder(id);
    return compileCss(parseTokens(safeRead(dir, "tokens.json")), { title: a.title, fontBase: `/a/${encodeURIComponent(id)}/files/${DS_DIR}/`, before });
  }
  // What a design, deck or web page on this system loads: tokens.css, then the components' own styles (bundle.css) in a
  // cascade layer under everything else, so a board's own styles always win over them. An @import or @charset can't
  // stand in a layer: Google Fonts' goes to the top, another is left out. (An address may hold a semicolon: wght@400;700.)
  // A board drawn before its system came puts its own look of the shared parts in @layer draft: the system's components
  // come after it in the order, so once they are there they take over, and the board needn't be written again.
  const AT_TOP = /^[ \t]*@(import|charset)\b(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)|[^;"'(\n])*;/gim;
  function useCss(id, { before = false } = {}) {
    const css = cssFor(id, { before }), { fonts, rules } = bundleOf(folder(id).dir);
    return rules ? `${fonts.length && !before ? fonts.join("\n") + "\n" : ""}${css}\n@layer draft, components;\n@layer components {\n${rules}\n}\n` : css;
  }
  function bundleOf(dir) {
    let bundle = "";
    try { bundle = fs.readFileSync(path.join(dir, DS_DIR, "components", "bundle.css"), "utf8"); } catch {}
    if (!bundle.trim()) return { fonts: [], rules: "" };
    const fonts = [];
    const rules = bundle.replace(AT_TOP, (all, kind) => { if (/^import$/i.test(kind) && /^\s*@import\s+(url\()?["']?https:\/\/fonts\.googleapis\.com\//i.test(all)) fonts.push(all.trim()); return ""; });
    return { fonts, rules };
  }
  // Its own names and values in the light theme, {name: value}, for a page that sets them on one part of itself (a
  // whiteboard's world) in place of loading tokens.css over the whole page.
  function tokenVars(id) {
    const out = {};
    for (const [, sel, body] of cssFor(id, { before: true }).replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      if (!/^\s*:root\b/.test(sel) || /dark/.test(sel)) continue;
      for (const [, k, v] of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) out[k] = v.trim();
    }
    return out;
  }

  // What the pickers of a design or a deck on this system offer, by name (viewer/system-use.js): {colors: [{name, value}],
  // styles: [{name, size, weight, css}], fonts: [{name, first}], charts: [the names its charts take], had?: {a #hex one of its colours
  // has or had: its name now}, for a deck, olds: {a name before a
  // rename: the name now}, before?: true}. before: a chart is drawn as it was, not by the system's names (chart-system.js).
  function kitOf(id, { before = false, had = false } = {}) {
    const { dir } = folder(id), model = parseTokens(safeRead(dir, "tokens.json")), first = model.themes[0].id, hues = {};
    if (had && !before) {
      const names = new Set(model.colors.map((c) => c.name)), olds = new Map((model.olds || []).map((o) => [o.name, o.to])), was = readJson(path.join(dir, HAD), []);
      for (const x of Array.isArray(was) ? was : []) { const name = names.has(x?.name) ? x.name : olds.get(x?.name); if (x?.theme === first && names.has(name)) hues[x.hex] = name; }
      for (const c of [...model.colors].reverse()) { const hex = solid(colorIn(model, c.name, first)?.css || ""); if (hex) hues[hex] = c.name; }
    }
    return {
      colors: model.colors.map((c) => ({ name: c.name, value: colorIn(model, c.name, first)?.css })).filter((c) => c.value).slice(0, 200),
      styles: model.type.groups.flatMap((g) => g.styles).map((s) => ({ name: s.name, size: Math.round((s.px || 0) * 10) / 10, weight: parseInt(s.fontWeight, 10) || null, css: { "font-size": s.fontSize, ...(s.lineHeight ? { "line-height": String(s.lineHeight) } : {}), ...(s.fontWeight ? { "font-weight": String(s.fontWeight).split(" ")[0] } : {}), ...(s.stack ? { "font-family": s.familyCss || s.stack } : {}) } })),
      fonts: Object.entries(model.type.families || {}).map(([name, stack]) => ({ name, first: firstFamily(stack) })),
      ...(before ? { before } : {}), ...(Object.keys(hues).length ? { had: hues } : {}), charts: (lookOf(id).light?.charts || []).map((css) => model.colors.find((c) => colorIn(model, c.name, first)?.css === css)?.name).filter(Boolean),
      olds: Object.fromEntries((model.olds || []).map((o) => [o.name, o.to])),
    };
  }

  // What a sheet on this system takes from it (viewer/sheet-system.js): {title, colors: [{name, value}], font, fontFaces,
  // charts, follow: {a colour it had: the one it has now}}. On white paper: the light theme's values.
  function sheetLook(id) {
    const { a, dir } = folder(id), model = parseTokens(safeRead(dir, "tokens.json")), theme = appearancesOf(model).light.id, look = lookOf(id);
    const now = new Map(model.colors.map((c) => [c.name, solid(colorIn(model, c.name, theme)?.css || "")]).filter(([, hex]) => hex));
    const olds = new Map((model.olds || []).map((o) => [o.name, o.to])), taken = new Set(now.values()), follow = {}, had = readJson(path.join(dir, HAD), []);
    for (const x of Array.isArray(had) ? had : []) {
      const to = x?.theme === theme && !taken.has(x.hex) && (now.get(x.name) || now.get(olds.get(x.name)));
      if (to) follow[x.hex] = to; else if (x?.theme === theme) delete follow[x.hex];
    }
    return {
      title: a.title, colors: [...now].map(([name, value]) => ({ name, value })).slice(0, 200), font: look.fonts?.sans || null, ...(look.fontFaces ? { fontFaces: look.fontFaces } : {}),
      charts: (look.light?.charts || []).map((c) => solid(c)).filter(Boolean), follow,
    };
  }

  // What a doc on this system takes from it (the page: viewer/artifact.js docSystem; its exports: lib/doc-look.mjs): {sans,
  // serif (its headings' face), ink, ink2, head (its headings' colour), link, line, soft (a table's first row), charts, fontFaces}. A
  // doc is on white paper: a colour that isn't read there, or isn't seen, is null, and the doc keeps its own. before: the faces
  // and the links alone, on the page.
  function docLook(id, { before = false } = {}) {
    const look = lookOf(id, { before }), d = deckVars(id, { before }), model = parseTokens(safeRead(folder(id).dir, "tokens.json")), theme = appearancesOf(model).light.id, white = toRgb("#ffffff");
    const on = (css, lo, hi = 21) => { const hex = css && solid(css), k = hex ? contrast(toRgb(hex), white) : 0; return k >= lo && k <= hi ? hex : null; };
    const heads = model.colors.filter((c) => /^(the |all )?(headings?|headlines?|titles?)\b/i.test(c.usage || "")).map((c) => on(colorIn(model, c.name, theme)?.css, 4.5));
    // links in the first of its accent and chart colours that reads on white
    const link = [d.accent, ...(look.light?.charts || [])].map((c) => on(c, 3.5)).find(Boolean) || null;
    if (before) return { sans: look.fonts?.sans || null, serif: d["font-heading"] || look.fonts?.sans || null, link, charts: [], ...(look.fontFaces ? { fontFaces: look.fontFaces } : {}) };
    return {
      sans: look.fonts?.sans || null, serif: d["font-heading"] || look.fonts?.sans || null, link,
      ink: on(d.ink, 7), ink2: on(d["ink-2"], 4.5), head: heads.find(Boolean) || null, line: on(d.line, 1.1, 4), soft: on(d.soft, 1.02, 1.4) || on(d["slide-bg"], 1.02, 1.4),
      charts: (look.light?.charts || []).map((c) => on(c, 1.5)).filter(Boolean),
      ...(look.fontFaces ? { fontFaces: look.fontFaces } : {}),
    };
  }

  // What a deck on this system takes from it: {ink, "ink-2", accent, line, soft, "slide-bg", font, "font-heading"}. A colour the system
  // itself calls by one of these names is that colour, so var(--accent) on a slide is the system's accent; one that
  // can't be told from the ground (an accent that is a hover fill) is no ink and no accent.
  function deckVars(id, { before = false } = {}) {
    const look = lookOf(id, { before }), p = look.light;
    const out = { ink: p.text, "ink-2": p.muted, accent: p.charts[0], line: p.border, soft: p.card, "slide-bg": p.ground, font: look.fonts?.sans };
    const model = parseTokens(safeRead(folder(id).dir, "tokens.json")), theme = appearancesOf(model).light.id;
    const ground = toRgb(p.ground || "#ffffff");
    for (const k of ["ink", "ink-2", "accent", "line", "soft", "placeholder", "slide-bg"]) {
      const own = colorIn(model, k, theme);
      if (own?.rgb && (!/^(ink|accent)/.test(k) || contrast(own.rgb, ground) >= 1.5)) out[k] = own.css;
    }
    // Titles in the system's own display or heading face: a type style of that name, else a family of that name.
    const fams = model.type.families || {};
    const headStyle = model.type.groups.flatMap((g) => g.styles).find((s) => /display|heading|headline|title|^h1$/i.test(s.name) && s.stack);
    const headFamily = Object.keys(fams).find((k) => /display|heading|headline|title/i.test(k));
    out["font-heading"] = headStyle?.stack || (headFamily ? fams[headFamily] : null);
    for (const k of Object.keys(out)) if (!out[k]) delete out[k];
    return out;
  }

  // ---------- export: the system as a .zip of its files, or tokens.css alone

  function exportFile(id, format = "zip") {
    const { a, dir } = folder(id);
    const name = (a.title || "design system").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80);
    if (format === "css") return { body: Buffer.from(safeRead(dir, "tokens.css")), type: "text/css; charset=utf-8", name: `${name} tokens.css` };
    if (format !== "zip") throw new StoreError(400, "format is zip or css");
    // The cards as they are made now: the ones on disk can be from before the system, or OpenRender, last changed.
    try { refresh(id); } catch {}
    // Inside OpenRender the files are under project/; in the .zip they are at its top, so that is where its own pages point.
    const here = (f, data) => (GENERATED(f) || f === "README.md") && f.endsWith(".md") ? Buffer.from(data.toString("utf8").replace(/([`"])project\/(?=tokens\.css|components\/|fonts\/|assets\/|lib\/)/g, "$1")) : data;
    const files = listDs(dir).map((f) => ({ name: f.path, data: here(f.path, fs.readFileSync(path.join(dir, DS_DIR, f.path))) }));
    return { body: zip(files, new Date(), { deflate: true }), type: "application/zip", name: `${name}.zip` };
  }

  // ---------- versions: .ds-history/index.json, one snapshot per version (text and the hashes of binaries)

  const histDir = (dir) => path.join(dir, ".ds-history");
  const readHist = (dir) => readVersionIndex(path.join(histDir(dir), "index.json"), histDir(dir), { live: true });
  // (one a power cut left empty is written again)
  const holds = (f, size) => { try { return fs.statSync(f).size === size; } catch { return false; } };
  const writeHist = (dir, index) => writeAtomic(path.join(histDir(dir), "index.json"), JSON.stringify(index, null, 1));
  function snapshot(dir) {
    const out = dict({});       // by the files' paths
    for (const f of listDs(dir)) {
      if (GENERATED(f.path)) continue;
      const buf = fs.readFileSync(path.join(dir, DS_DIR, f.path));
      if (TEXT_EXT.test(f.path) && !buf.includes(0)) out[f.path] = buf.toString("utf8");
      else {
        const h = sha(buf);
        const bf = path.join(histDir(dir), "blobs", h);
        if (!holds(bf, buf.length)) writeAtomic(bf, buf);
        out[f.path] = { blob: h, size: buf.length };
      }
    }
    return out;
  }
  // Nothing in it but what a new one has: nobody's work.
  function untouched(dir) {
    const own = listDs(dir).map((f) => f.path).filter((p) => !GENERATED(p));
    if (own.some((p) => !["design-system.json", "tokens.json", "README.md"].includes(p))) return false;
    const { name, ...tokens } = readJson(path.join(dir, DS_DIR, "tokens.json"), {}) || {};
    let readme = "";
    try { readme = fs.readFileSync(path.join(dir, DS_DIR, "README.md"), "utf8"); } catch {}
    return JSON.stringify(tokens) === JSON.stringify(NEW_TOKENS) && !authorPart(readme).trim();
  }
  // a: the design system, for one with work in it that has no versions yet (a copy, files put there by hand): what is
  // there now is kept as its first.
  function startVersion(dir, author, extra = {}, { apart = false, a = null } = {}) {
    extra = marked(store, extra);
    const last = readHist(dir).at(-1);
    // An agent's write never joins a version the person is in, so their work as it was stays in the history.
    const own = author.kind === "agent" && last && (last.authors?.length ? last.authors : [last.author]).some((x) => x && x.kind !== "agent");
    const first = !last && a && !untouched(dir);
    const need = !(last && !apart && !own && !alone(extra) && !alone(last) && within(Date.now(), last.startedAt || last.at, VERSION_MS));
    const snap = need && (last || first) ? snapshot(dir) : null;
    return () => {
      const index = readHist(dir);
      if (first) index.push(firstVersion(a, rid("v")));
      const t = now();
      fs.mkdirSync(histDir(dir), { recursive: true });
      if (need) {
        const l = index.at(-1);
        if (l && snap) writeAtomic(path.join(histDir(dir), `${l.id}.json`), JSON.stringify(snap));
        index.push({ id: rid("v"), at: t, startedAt: t, author: { name: author.name, kind: author.kind }, authors: [{ name: author.name, kind: author.kind }], ...extra });
        const gone = thin(index, MAX_VERSIONS);
        whenDone(() => { for (const old of gone) { try { fs.unlinkSync(path.join(histDir(dir), `${old.id}.json`)); } catch {} } });
      } else {
        const v = index.at(-1);
        v.at = t;
        const list = Array.isArray(v.authors) && v.authors.length ? v.authors : [v.author];
        if (!list.some((x) => x.name === author.name && x.kind === author.kind)) list.push({ name: author.name, kind: author.kind });
        v.authors = list;
      }
      writeHist(dir, index);
    };
  }
  // A name for a version, or none ("").
  function nameVersion(id, vid, name) {
    const { dir } = folder(id), index = readHist(dir), v = named(index, vid, name, (status, words) => { throw new StoreError(status, words); });
    writeHist(dir, index);
    emit({ type: "versions", id, version: vid });
    return { id: vid, ...(v.name ? { name: v.name } : {}) };
  }
  function versions(id) {
    const { dir } = folder(id);
    return readHist(dir).slice().reverse().map((v, k) => ({ ...v, current: k === 0 }));
  }
  // One version: {id, at, authors, current, files: {path: text | {blob, size}}}
  function version(id, vid) {
    const { dir } = folder(id);
    const index = readHist(dir);
    const k = index.findIndex((v) => v.id === vid);
    if (k < 0) throw new StoreError(404, `no version ${vid}`);
    if (k === index.length - 1) return { ...index[k], current: true, files: snapshotLight(dir) };
    const files = readJson(path.join(histDir(dir), `${vid}.json`), null);
    if (!files) throw new StoreError(404, `version ${vid} has no saved copy`);
    return { ...index[k], current: false, files };
  }
  function snapshotLight(dir) {
    const out = dict({});
    for (const f of listDs(dir)) {
      if (GENERATED(f.path)) continue;
      if (TEXT_EXT.test(f.path) && f.size < (1 << 20)) out[f.path] = fs.readFileSync(path.join(dir, DS_DIR, f.path), "utf8");
      else out[f.path] = { size: f.size };
    }
    return out;
  }
  function restore(id, vid, author = person) {
    const { a, dir } = writable(id);
    const v = version(id, vid);
    if (v.current) return { restored: vid, version: vid, unchanged: true };
    const cur = listDs(dir).filter((f) => !GENERATED(f.path)).map((f) => f.path);
    // The code folder it is synced from stays as it is now (lib/ds-sync.mjs): what comes back is an edit made here, which
    // the next sync leaves alone or asks about.
    const source = readIndex(dir).source, was = source && typeof v.files["design-system.json"] === "string" ? readText(v.files["design-system.json"]) : null;
    const back = was ? JSON.stringify({ ...was, source }, null, 2) + "\n" : null;
    const list = [];
    for (const [p, x] of Object.entries(v.files)) {
      if (typeof x === "string") list.push({ rel: p, buf: Buffer.from(back && p === "design-system.json" ? back : x, "utf8") });
      else if (x?.blob) { try { if (!plainName(x.blob)) throw 0; list.push({ rel: p, buf: fs.readFileSync(path.join(histDir(dir), "blobs", x.blob)) }); } catch { throw new StoreError(503, `Nothing was restored: ${p} of that version can't be read just now. Try again in a moment.`); } }
    }
    for (const p of cur) if (!Object.hasOwn(v.files, p)) list.push({ rel: p, del: true });
    inOrder(list);
    startVersion(dir, author, { restoredFrom: vid }, { a })();
    apply(id, dir, list);
    const nv = readHist(dir).at(-1)?.id || null;
    const r = finish(id, dir, a, author, { note: "Restored an earlier version", wrote: list.filter((w) => !w.del).map((w) => w.rel), removed: list.filter((w) => w.del).map((w) => w.rel), version: nv });
    return { restored: vid, version: nv, seq: r.seq };
  }

  // A short text for agents: README first, then tokens per family and themes, components, asset groups, the drops.
  function summary(id) {
    const { a, dir } = folder(id);
    const sys = systemOf(dir, a.title);
    const m = sys.model;
    const L = [];
    const readme = sys.files["README.md"] || "";
    L.push(readme.trim() ? readme.trim() : "(no README.md yet: the brand book is empty)", "", "---", "");
    L.push(`Themes: ${m.themes.map((t) => `${t.id} (${t.name})`).join(", ")}`);
    L.push(`Colors: ${m.colors.length}${m.colors.length ? ` (${m.colors.slice(0, 24).map((c) => c.name).join(", ")}${m.colors.length > 24 ? ", ..." : ""})` : ""}`);
    const styles = m.type.groups.flatMap((g) => g.styles.map((s) => s.name));
    // As they are used: a style is a class, a family a variable (viewer/ds-compile.js writes both into tokens.css).
    L.push(`Type: ${styles.length} styles in ${m.type.groups.length} group${m.type.groups.length === 1 ? "" : "s"}${styles.length ? `, classes ${styles.map((n) => `.${cssIdent(n)}`).join(", ")}` : ""}; families ${Object.keys(m.type.families).map((k) => `var(--font-${k})`).join(", ") || "none"}; ${m.type.fonts.length} font file${m.type.fonts.length === 1 ? "" : "s"}`);
    L.push(`Spacing: ${m.spacing.map((s) => `${s.name} ${s.css}`).join(", ") || "none"}`);
    L.push(`Corner radius: ${m.radius.map((s) => `${s.name} ${s.css}`).join(", ") || "none"}`);
    L.push(`Shadows: ${m.shadow?.tokens.map((s) => s.name).join(", ") || "none"}`);
    for (const f of m.others) L.push(`${f.title}: ${f.tokens.map((s) => `${s.name} ${s.css}`).join(", ") || "none"}`);
    L.push("", `Components (${sys.components.length})${sys.namespace ? `, window.${sys.namespace}` : ""}:`);
    for (const c of sys.components) L.push(`- ${c.name}${c.group ? ` [${c.group}]` : ""}: ${c.summary || "(no README)"}${c.preview ? "" : " (no preview)"}`);
    L.push(`Cover: ${sys.cover ? "components/Cover/preview.html" : "none yet"}`);
    const libs = sys.libraries;
    if (libs.length) L.push(`Libraries: ${libs.map((l) => `${l.name}${l.version ? " " + l.version : ""}${l.carried ? ` (${l.file})` : " (not carried: previews are static)"}`).join(", ")}`);
    L.push("", `Asset groups: ${sys.assets.map((g) => `${g.name} (${g.files.length})`).join(", ") || "none"}`);
    if (sys.sections.length) L.push(`Sections: ${sys.sections.map((s) => `${s.path} (${s.title})`).join(", ")}`);
    L.push(`Files: ${sys.list.length}`);
    const d = m.drops;
    L.push("", d.length ? `${d.length} value${d.length === 1 ? "" : "s"} skipped:` : "Nothing skipped: every value in tokens.json is used.");
    for (const x of d) L.push(`- ${dropLine(x)}`);
    for (const n of [...m.notes, ...indexNotes(dir)]) L.push(`- note: ${n}`);
    return L.join("\n");
  }

  // The files, the version and what is generated from them: all of it, or none when the disk refuses any.
  const whole = (fn) => (...a) => asOne(() => fn(...a));
  return {
    person, authorOf, untouched: (id) => untouched(folder(id).dir), read, readOne, write: whole(write), upload: whole(upload), syncTitle, refresh, frame, earlier, lookOf, cssFor, useCss, tokenVars, deckVars, kitOf, sheetLook, docLook, exportFile, versions, version, nameVersion, restore: whole(restore), summary,
    seq, key: (id) => dsKey(folder(id).dir), cssKey: (id) => cssKeyOf(folder(id).dir),
  };
}

export function dropLine(d) {
  return `${d.family}${d.name ? ` ${d.name}` : ""}${d.theme ? ` (${d.theme})` : ""}${d.field ? ` ${d.field}` : ""}: ${d.reason}`;
}
export { toRgb };
