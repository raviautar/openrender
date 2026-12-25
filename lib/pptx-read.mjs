// OpenRender: a PowerPoint file (.pptx) read as a deck: ordinary slides with text, shapes, pictures and tables anyone can
// edit. No dependencies. lib/deck-in.mjs makes the deck from it; lib/pptx.mjs writes the files going the other way.
//
//   readPptx(buffer, {limits}) -> {title, ours, size ("16:9", "4:3" or "1728x1080"), w, h, background, theme (the deck's
//     theme.css), sections: [{id, name}], slides: [{id, html, notes, skip?, transition?, section?}],
//     media: Map(name -> bytes), skipped: [sentence], notes: [sentence], report: [{text, slides: [slide id]}]}
//
// Everything on a slide is placed where the file has it, in its order, what the layout and the master draw under it first.
// What can't be shown leaves a marked place on the slide (an empty placeholder that says what it was, hidden when
// presenting) and a line in skipped, so nothing goes missing without a word. notes is what a person may want to know.
//
// The file may be from anyone. Its parts are opened by lib/zip.mjs under limits and read by lib/xml-read.mjs, which knows no
// entities. Only parts inside the file are followed, never an address; a link is kept only when it is a web, mail or phone
// address (viewer/links.js). Words are escaped, and what goes into a style is made of numbers, colours and names of our own
// making (lib/pptx-look.mjs). A picture is kept only when its bytes are a picture's; an SVG never is.

import { keepTemplate } from "./pptx-template.mjs";
import crypto from "node:crypto";
import { openZip, ZipTooBig, ZIP_LIMITS } from "./zip.mjs";
import { readXml, xmlBudget, XmlError, kid, kids, within } from "./xml-read.mjs";
import { num, clamp, r2, px, on, listed, share, colourIn, css, hex, luma, varOf, themeOf, emptyTheme, mapOf, fontStack, fontLine, webFont, standIn, fillNode, fillOf, background, lineOf, effectsOf, boxShadow, dropShadow } from "./pptx-look.mjs";
import { textOf, classOf, classOfStyle, styleText, plainText } from "./pptx-text.mjs";
import { chartOf, chartPicture } from "./pptx-chart.mjs";
import { shapePaths, customPaths } from "./pptx-shapes.mjs";
import { themeCss, escText, escAttr as esc, TEXT_STYLES, LAYOUT_IDS } from "../viewer/slide-layouts.js";
import { schemeOf, safeHref } from "../viewer/links.js";
import { MAX_NOTES } from "../viewer/deck-ops.js";

export class PptxError extends Error {}
// ms: how long reading one may take, as a small file can ask for the same work thousands of times over.
export const PPTX_LIMITS = { ...ZIP_LIMITS, nodes: 1.2e6, slides: 1000, things: 3000, all: 60000, html: 80 << 20, ms: 15000 };
const DEEP = 24;                 // groups in groups
const MARKED = 60;               // marked places on one slide
const LINES = 200;               // sentences in the report
const ROWS = 2000, COLS = 200;   // of one table
const tooMuch = (e) => e instanceof ZipTooBig || /more in it than fits/.test(e?.message);
const escAttr = (s) => esc(s).replace(/>/g, "&gt;");      // a ">" in a name never looks like a tag's end, also to shift()

// ---------- the parts of the file

function openParts(buf, limits) {
  const list = openZip(buf, limits), by = new Map(), budget = xmlBudget(limits.nodes), read = new Map();
  for (const f of list) by.set(f.name.replace(/^\/+/, "").toLowerCase(), f);
  const has = (name) => by.has(String(name).toLowerCase());
  const bytes = (name) => by.get(String(name).toLowerCase())?.read() || null;
  const xml = (name) => {
    const k = String(name).toLowerCase();
    if (!read.has(k)) read.set(k, by.has(k) ? readXml(bytes(k), budget) : null);
    return read.get(k);
  };
  const forget = (name) => read.delete(String(name).toLowerCase());
  // A part's relationships: Map(id -> {type, to (a part's path), out (an address outside)}). An outside one is only ever a link.
  const relCache = new Map();
  const rels = (part) => {
    const k = part.toLowerCase();
    if (relCache.has(k)) return relCache.get(k);
    const i = part.lastIndexOf("/"), out = new Map();
    for (const r of kids(xml(`${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`), "Relationship").slice(0, 20000)) {
      const type = String(r.a.Type || "").split("/").pop(), target = String(r.a.Target || "");
      out.set(r.a.Id, r.a.TargetMode === "External" ? { type, out: target } : { type, to: resolve(part, target) });
    }
    relCache.set(k, out);
    return out;
  };
  return { has, bytes, xml, rels, forget };
}
function resolve(from, target) {
  const t = target.split("#")[0];
  if (t.startsWith("/")) return t.slice(1);
  const parts = from.split("/").slice(0, -1);
  for (const seg of t.split("/")) { if (seg === "..") parts.pop(); else if (seg && seg !== ".") parts.push(seg); }
  return parts.join("/");
}
const relOf = (rels, type) => { for (const r of rels.values()) if (r.type === type && r.to) return r.to; return null; };

// What a file is, by its first bytes: only what a browser shows or plays by itself.
export function mediaKind(b) {
  if (!b || b.length < 12) return null;
  if (b.readUInt32BE(0) === 0x89504e47 && b.readUInt32BE(4) === 0x0d0a1a0a) return "png";
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "jpg";
  const s = b.toString("latin1", 0, 12);
  if (/^GIF8[79]a/.test(s)) return "gif";
  if (/^RIFF....WEBP/s.test(s)) return "webp";
  if (s.startsWith("BM") && b.length > 26 && b.readUInt32LE(2) <= b.length + 64 && [12, 40, 52, 56, 64, 108, 124].includes(b.readUInt32LE(14))) return "bmp";
  if (/^....ftyp/s.test(s) && b.readUInt32BE(0) <= 1024) return "mp4";
  if (b.readUInt32BE(0) === 0x1a45dfa3) return "webm";
  return null;
}
const OTHER = [[/\.emf$/i, "EMF"], [/\.wmf$/i, "WMF"], [/\.tiff?$/i, "TIFF"], [/\.svg$/i, "SVG"], [/\.(wdp|jxr|hdp)$/i, "JPEG XR"], [/\.(pict|pct)$/i, "PICT"], [/\.pdf$/i, "PDF"]];

// ---------- places: a box in slide pixels, its middle, its turn and its flips

const boxOf = (xf) => {
  const off = kid(xf, "a:off")?.a, ext = kid(xf, "a:ext")?.a;
  if (!off || !ext) return null;
  return { x: num(off.x), y: num(off.y), w: Math.max(0, num(ext.cx)), h: Math.max(0, num(ext.cy)), rot: num(xf.a.rot) / 60000, fh: on(xf.a.flipH), fv: on(xf.a.flipV) };
};
// A box inside groups, out to the slide. groups: the innermost last.
function placed(b, groups, k) {
  let { x, y, w, h, rot, fh, fv } = b;
  for (let i = groups.length - 1; i >= 0; i--) {
    const g = groups[i], cw = g.cw || g.w || 1, ch = g.ch || g.h || 1, sx = cw ? g.w / cw : 1, sy = ch ? g.h / ch : 1;
    let cx = (x + w / 2 - g.cx) * sx - g.w / 2, cy = (y + h / 2 - g.cy) * sy - g.h / 2;
    const side = Math.abs((((rot % 180) + 180) % 180) - 90) < 45;      // on its side: the group's width is its height
    w *= side ? sy : sx; h *= side ? sx : sy;
    if (g.fh) { cx = -cx; rot = -rot; fh = !fh; }
    if (g.fv) { cy = -cy; rot = -rot; fv = !fv; }
    const a = (g.rot * Math.PI) / 180, gx = g.x + g.w / 2, gy = g.y + g.h / 2;
    x = gx + cx * Math.cos(a) - cy * Math.sin(a) - w / 2;
    y = gy + cx * Math.sin(a) + cy * Math.cos(a) - h / 2;
    rot += g.rot;
  }
  return { x: x * k, y: y * k, w: w * k, h: h * k, rot: ((rot % 360) + 360) % 360, fh, fv };
}

// ---------- a whole file

export function readPptx(buf, { limits = {} } = {}) {
  const most = { ...PPTX_LIMITS, ...limits };
  let parts;
  try { parts = openParts(buf, most); } catch (e) {
    if (e instanceof ZipTooBig) throw e;
    if (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0) throw new PptxError("it is an old PowerPoint file (.ppt) or has a password; save it as .pptx without one");
    throw new PptxError(e.message);
  }
  try {
    const main = relOf(parts.rels(""), "officeDocument") || "ppt/presentation.xml", pres = parts.xml(main);
    if (pres?.n !== "p:presentation") throw new PptxError("it isn't a PowerPoint file: it has no presentation in it");
    return new Reader(parts, main, pres, most).read();
  } catch (e) {
    if (e instanceof PptxError || e instanceof ZipTooBig) throw e;
    throw tooMuch(e) ? new ZipTooBig(e.message) : new PptxError(plainly(e));
  }
}

// Why something can't be read, in words: what the zip and the XML say themselves, and never a program's own error.
const plainly = (e) => (e instanceof XmlError || e?.constructor === Error ? String(e.message).slice(0, 200) : "it is damaged");

class Reader {
  constructor(parts, main, pres, most) {
    Object.assign(this, { parts, main, pres, most, media: new Map(), kept: new Map(), lost: new Map(), said: new Map(), things: 0, html: 0, masters: new Map(), layouts: new Map(), layoutUse: new Map(), used: new Set(), until: Date.now() + most.ms });
  }

  // What is made so far, in characters, and the time it took: past either limit nothing more is read.
  spend(n = 0) {
    this.html += n;
    if (this.html > this.most.html) throw new ZipTooBig("there is more on its slides than fits in a deck");
    if (Date.now() > this.until) throw new ZipTooBig("it takes too long to read");
  }

  // A line in the report: the same thing on many slides is one line.
  tell(text, n, list = this.lost) { text = text.replace(/\s+/g, " "); if (!list.has(text)) list.set(text, new Set()); if (n) list.get(text).add(n); }
  lines(list) {
    const all = [...list], more = all.length - LINES;
    return all.slice(0, LINES).map(([text, on]) => {
      const s = [...on].sort((a, b) => a - b);
      return s.length ? `${s.length === 1 ? `Slide ${s[0]}` : `Slides ${s.slice(0, 12).join(", ")}${s.length > 12 ? ` and ${s.length - 12} more` : ""}`}: ${text}` : text[0].toUpperCase() + text.slice(1);
    }).concat(more > 0 ? `And ${more.toLocaleString("en-US")} more like these` : []);
  }

  // The same lines for the deck to show after the import: what is left out first, then what differs, each with the slides
  // it is on (their ids), the font line on the first slide a missing font is on.
  report(slides) {
    const id = (n) => slides[n - 1]?.id;
    return [...this.lost, ...this.said].slice(0, LINES).map(([text, on]) => ({ text: text[0].toUpperCase() + text.slice(1), slides: [...on].sort((a, b) => a - b).map(id).filter(Boolean).slice(0, 50) }));
  }

  read() {
    const { parts, pres, most } = this;
    const sz = kid(pres, "p:sldSz")?.a, cx = clamp(num(sz?.cx, 12192000), 914400, 51206400), cy = clamp(num(sz?.cy, 6858000), 914400, 51206400);
    // The short side is 1080 pixels, as every slide here; a shape near 16:9 or 4:3 is that.
    const long = clamp(Math.max(cx, cy) / Math.min(cx, cy), 1, 4), wide = cx >= cy;
    if (Math.abs(cx / cy - 16 / 9) < 0.005) Object.assign(this, { w: 1920, h: 1080, size: "16:9" });
    else if (Math.abs(cx / cy - 4 / 3) < 0.005) Object.assign(this, { w: 1440, h: 1080, size: "4:3" });
    else { const l = Math.round(1080 * long); Object.assign(this, { w: wide ? l : 1080, h: wide ? 1080 : l }); this.size = `${this.w}x${this.h}`; }
    this.k = Math.min(this.w / cx, this.h / cy);
    this.pt = 12700 * this.k;

    const app = kid(this.aside(() => parts.xml("docProps/app.xml")), "Application")?.t || "", core = this.aside(() => parts.xml("docProps/core.xml"));
    this.ours = app === "OpenRender";
    const title = (kid(core, "dc:title")?.t || "").replace(/\s+/g, " ").trim().slice(0, 200);

    // a slide named twice is there once: each is a part of its own
    const rels = parts.rels(this.main), named = kids(kid(pres, "p:sldIdLst"), "p:sldId").map((s) => ({ key: s.a.id, part: rels.get(s.a["r:id"])?.to })), seen = new Set();
    const there = named.filter((s) => s.part && parts.has(s.part)), list = there.filter((s) => { const k = s.part.toLowerCase(); return !seen.has(k) && seen.add(k); });
    if (named.length && !list.length) throw new PptxError("its slides are missing from the file");
    if (there.length < named.length) this.tell(`${(named.length - there.length).toLocaleString("en-US")} of its slides ${named.length - there.length > 1 ? "are" : "is"} missing from the file`);
    if (list.length < there.length) this.tell("it lists a slide more than once; it is here once");
    if (list.length > most.slides) { this.tell(`only the first ${most.slides.toLocaleString("en-US")} of its ${list.length.toLocaleString("en-US")} slides are here`); list.length = most.slides; }
    this.ids = new Map(list.map((s, i) => [s.part.toLowerCase(), `s${i + 1}`]));
    this.defaults = kid(pres, "p:defaultTextStyle");
    this.styles = this.tableStyles(relOf(rels, "tableStyles"));

    // The deck's own theme is its first slide's, so that slide's colours and fonts are what theme.css names.
    const first = list.length ? this.layoutOf(relOf(parts.rels(list[0].part), "slideLayout")) : null, firstMaster = first?.master || this.masterOf(relOf(rels, "slideMaster"));
    this.setTheme(firstMaster);
    this.looks = this.layoutRules(firstMaster);
    this.decor = this.layoutDecor(firstMaster);

    const slides = [], bgs = new Map();
    list.forEach((s, i) => {
      let got;
      try { got = this.slide(s.part, i + 1); } catch (e) {
        if (tooMuch(e)) throw e;
        this.tell(`can't be read (${plainly(e)})`, i + 1);
        got = { body: this.mark("This slide can't be read", { x: this.w * 0.1, y: this.h * 0.4, w: this.w * 0.8, h: this.h * 0.2, rot: 0 }, i + 1), bg: null, notes: "" };
      }
      parts.forget(s.part);
      got.id = `s${i + 1}`; got.key = s.key;
      if (/^#/.test(got.bg || "")) bgs.set(got.bg, (bgs.get(got.bg) || 0) + 1);
      slides.push(got);
    });
    const ground = [...bgs].sort((a, b) => b[1] - a[1])[0]?.[0] || "#ffffff";
    // A deck of ours back from PowerPoint: its layouts are ours, by number; new slides get what most of its slides show,
    // and a title slide nothing where some layout hides the master's shapes.
    if (this.ours && !this.decor && this.layoutUse.size) {
      const top = this.layoutOf([...this.layoutUse].sort((a, b) => b[1] - a[1])[0][0]), h = this.aside(() => this.decorOf(top, top.master)) || [];
      const hides = [...this.layouts.values()].some((l) => !showsMaster(l.root));
      if (h.length) this.decor = Object.fromEntries(LAYOUT_IDS.filter((id) => !(hides && /^(title|closing)$/.test(id))).map((id) => [id, h.map((x) => "  " + x.trim()).join("\n")]));
    }

    const sections = [], inSection = new Map();
    const cuts = within(kid(pres, "p:extLst"), "p14:section");
    if (cuts.length > 200) this.tell(`only the first 200 of its ${cuts.length.toLocaleString("en-US")} sections are here`);
    for (const s of cuts.slice(0, 200)) {
      const id = `sec-${sections.length + 1}`, name = String(s.a.name || "").replace(/\s+/g, " ").trim().slice(0, 200);
      if (!name) continue;
      sections.push({ id, name });
      for (const x of within(s, "p14:sldId")) inSection.set(x.a.id, id);
    }
    // A file without sections of its own whose deck has section slides (PowerPoint's Section Header layout, named by their
    // title): each starts a section that runs to the next. What comes before the first stays out of any.
    const own = sections.length > 0;
    if (!own) {
      let at = null;
      for (const s of slides) {
        if (s.kind === "secHead" && s.words && sections.length < 200) { at = `sec-${sections.length + 1}`; sections.push({ id: at, name: s.words }); }
        if (at) inSection.set(s.key, at);
      }
    }
    if (kids(kid(pres, "p:embeddedFontLst"), "p:embeddedFont").length) this.tell("the fonts saved inside the file aren't used; text shows in them where a computer has them", 0, this.said);
    const missing = [...this.used].filter((f) => !webFont(f) && !/^(Arial|Helvetica|Helvetica Neue|Times New Roman|Georgia|Courier New|Verdana|Tahoma|Trebuchet MS)$/.test(f)).sort();
    // the first slide that names one, or the first slide when the deck's theme does (its words are in it everywhere)
    const theme = missing.length ? this.themeText() : "", at = missing.some((f) => theme.includes(`"${f}"`)) && slides.length ? 1 : slides.findIndex((s) => missing.some((f) => [`"${f}"`, `'${f}'`, `&quot;${f}&quot;`].some((q) => s.body.includes(q)))) + 1;
    if (missing.length) this.tell(`it uses ${missing.slice(0, 6).join(", ")}${missing.length > 6 ? ` and ${missing.length - 6} more fonts` : ""}; a computer without ${missing.length > 1 ? "them" : "it"} shows a similar font`, at, this.said);
    const filled = new Set(inSection.values());
    // The file's own masters and layouts, kept as they are: a PowerPoint made of the deck again has them, by their names.
    let template = null;
    if (!this.ours) { try { template = keepTemplate(this.parts, this.main, this.pres); } catch (e) { if (tooMuch(e)) throw e; } }
    const kept = new Set(template?.manifest.layouts.map((l) => l.part) || []);
    const starts = template ? this.layoutStarts(template.manifest.layouts) : {};
    return {
      title, ours: this.ours, size: this.size, w: this.w, h: this.h, background: ground, theme: this.themeText(), sections: sections.filter((s) => filled.has(s.id)),
      // sections made here from its section slides, not the file's: a PowerPoint made of it again has none of them
      ...(!own && filled.size ? { sectionsMade: sections.filter((s) => filled.has(s.id)) } : {}),
      slides: slides.map((s) => ({ id: s.id, html: page(s.body, s.bg && s.bg !== ground ? s.bg : null), notes: s.notes, ...(s.skip ? { skip: true } : {}), ...(s.transition ? { transition: s.transition } : {}), ...(inSection.has(s.key) ? { section: inSection.get(s.key) } : {}), ...(kept.has(s.layoutPart) ? { pptxLayout: s.layoutPart } : {}) })),
      media: this.media, skipped: this.lines(this.lost), notes: this.lines(this.said), report: this.report(slides), ...(this.decor ? { decor: this.decor } : {}), ...(template ? { template, starts } : {}),
    };
  }

  // ---------- masters, layouts and the theme

  masterOf(part) {
    part = String(part || "").toLowerCase();
    if (this.masters.has(part)) return this.masters.get(part);
    const root = part ? this.parts.xml(part) : null, rels = part ? this.parts.rels(part) : new Map(), tp = relOf(rels, "theme"), t = tp && this.parts.xml(tp);
    const theme = t ? themeOf(t) : emptyTheme();
    for (const [k, v] of emptyTheme().scheme) if (!theme.scheme.has(k)) theme.scheme.set(k, v);
    const m = { part, root, rels, theme, themeRels: tp ? this.parts.rels(tp) : new Map(), map: mapOf(kid(root, "p:clrMap")), styles: kid(root, "p:txStyles"), phs: placeholders(root) };
    this.masters.set(part, m);
    return m;
  }
  layoutOf(part) {
    if (!part) return null;
    part = part.toLowerCase();
    if (this.layouts.has(part)) return this.layouts.get(part);
    const root = this.parts.xml(part), rels = this.parts.rels(part), master = this.masterOf(relOf(rels, "slideMaster"));
    const l = { part, root, rels, master, phs: placeholders(root), name: kid(root, "p:cSld")?.a.name || "" };
    this.layouts.set(part, l);
    return l;
  }
  setTheme(master) {
    const ctx = { look: { scheme: master.theme.scheme, map: master.map }, k: this.k };
    this.fonts = master.theme.fonts;
    this.vars = new Map();
    for (const [k, c] of master.theme.scheme) {
      // the deck's ink is what the master calls text, whichever of the theme's colours that is
      const name = varOf({ [master.map.get("tx1")]: "dk1", [master.map.get("bg1")]: "lt1", [master.map.get("tx2")]: "dk2", [master.map.get("bg2")]: "lt2" }[k] || k);
      if (name) this.vars.set(name, hex(c));
    }
    const t = { k: this.pt, scale: 1, tighter: 0, vars: this.vars, fonts: this.fonts, used: this.used };
    this.text = t;
    if (this.ours) {
      // our own names for the colours come back, and the text styles as theme.css has them
      this.vars.named = new Map([...this.vars].reverse().filter(([, h]) => h !== "#000000" && h !== "#ffffff").map(([n, h]) => [h, n]));
      this.classes = Object.fromEntries(TEXT_STYLES.map((s) => [s.cls, classOfStyle(s, t)]));
      return;
    }
    const st = master.styles, def = [kid(st, "p:otherStyle"), this.defaults];
    const titleLayout = [...this.layouts.values()].find((l) => l.master === master && /title/.test(l.root?.a.type || ""));
    const ph = (src, type) => src?.phs.find((p) => p.type === type)?.lst;
    this.classes = {
      "t-h2": classOf([...def, kid(st, "p:titleStyle"), ph(master, "title")], t, ctx),
      "t-display": classOf([...def, kid(st, "p:titleStyle"), ph(master, "title"), ph(titleLayout, "ctrTitle") || ph(titleLayout, "title")], t, ctx),
      "t-body": classOf([...def, kid(st, "p:bodyStyle"), ph(master, "body")], t, ctx),
      "t-lead": classOf([...def, kid(st, "p:bodyStyle"), ph(master, "body"), ph(titleLayout, "subTitle")], t, ctx),
    };
  }
  themeText() {
    const v = (n, d) => this.vars.get(n) || d, body = fontStack(this.fonts.minor), head = fontStack(this.fonts.major);
    const ink = v("--ink", "#000000"), paper = v("--paper", "#ffffff");
    const mix = (a, b, p) => { const h = (s, i) => parseInt(s.slice(1 + i * 2, 3 + i * 2), 16); return hex({ r: h(a, 0) * p + h(b, 0) * (1 - p), g: h(a, 1) * p + h(b, 1) * (1 - p), b: h(a, 2) * p + h(b, 2) * (1 - p) }); };
    const web = [...this.used].filter(webFont), faces = [...this.used].filter(standIn);
    const vars = { font: body, "font-head": head, ink, "ink-2": v("--ink-2", mix(ink, paper, 0.7)), accent: v("--accent", "#3d6df2"), line: mix(ink, paper, 0.16), soft: v("--soft", mix(ink, paper, 0.05)), placeholder: mix(ink, paper, 0.4) };
    let css = themeCss().replace(/^@import url\([^)]*\);$/m, web.length ? `@import url("https://fonts.googleapis.com/css2?${web.map((f) => `family=${f.replace(/ /g, "+")}:ital,wght@0,400;0,700;1,400;1,700`).join("&")}&display=swap");` : "");
    for (const [k, x] of Object.entries(vars)) css = css.includes(`  --${k}:`) ? css.replace(new RegExp(`(\\n  --${k}:)[^;]*;`), () => `\n  --${k}: ${x};`) : css.replace("\n  --pad-x:", () => `\n  --${k}: ${x};\n  --pad-x:`);
    const more = ["--paper", "--accent-2", "--accent-3", "--accent-4", "--accent-5", "--accent-6", "--link"].filter((n) => this.vars.has(n)).map((n) => `  ${n}: ${this.vars.get(n)};`);
    css = css.replace("\n  --pad-x:", () => `\n${more.join("\n")}\n  --pad-x:`);
    const rules = Object.entries(this.classes).filter(([, x]) => x.decls).map(([c, x]) => `.${c} { ${Object.entries(x.decls).map(([k, y]) => `${k}: ${y}`).join("; ")}; }`);
    return `${css}
/* from the PowerPoint file this deck was made of */
${faces.map((f) => ["", " Bold", " Italic", " Bold Italic"].map((x) => `@font-face { font-family: "${f} stand-in"; font-weight: ${/Bold/.test(x) ? 700 : 400}; font-style: ${/Italic/.test(x) ? "italic" : "normal"}; src: local("${standIn(f)[0]}${x}"); size-adjust: ${standIn(f)[1]}%; }\n`).join("")).join("")}${rules.join("\n")}
.oa-bullet::marker { color: var(--bullet, currentColor); }
body.slide a:not([style*="color"]):not([style*="color"] a) { color: var(--link, var(--accent)); }
body.slide sup, body.slide sub { line-height: 0; }
.oa-cell p { margin: 0; }
.oa-missing { display: grid; place-items: center; text-align: center; border: 3px dashed var(--line); border-radius: 12px; }
${this.looks || ""}`;
  }

  // ---------- the file's own layouts, for slides made here later

  // Ours (slide-layouts.js) laid out as the file's own: a slide made here later puts its title, its text and its picture
  // where the file's layout of that kind has them, aligned and sized as there. theme.css rules, one block per layout of ours.
  layoutRules(master) {
    if (this.ours || !master?.root) return "";
    const lays = [...master.rels.values()].filter((r) => r.type === "slideLayout" && r.to).slice(0, 60).map((r) => this.aside(() => this.layoutOf(r.to))).filter(Boolean);
    const lay = (...types) => types.map((t) => lays.find((l) => (l.root?.a.type || "cust") === t)).find(Boolean);
    const ph = (l, ...types) => types.map((t) => l?.phs.find((p) => p.type === t)).find(Boolean);
    const decls = (o) => Object.entries(o).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}: ${v}`).join("; ");
    const n = (v) => Number(String(v || "0").replace(/px$/, "")) || 0;
    const out = [];
    // a part placed where the layout's placeholder is, dressed as it is (its class's look where ours is another class)
    const put = (sel, cls, d) => {
      if (!d || d.style["writing-mode"]) return;
      const { "box-sizing": _, ...st } = d.style;
      out.push(`${sel} { ${decls({ ...(d.cls && d.cls !== cls ? this.classes[d.cls]?.decls || {} : {}), ...st, "box-sizing": "border-box", margin: "0" })}; }`);
    };
    // the slide's flowing parts start where the layout's text box does
    const flow = (sel, d) => {
      if (!d || d.style["writing-mode"]) return null;
      const s = d.style, pad = String(s.padding || "0 0 0 0").split(/\s+/).map(n);
      const [t, r, b, l] = [n(s.top) + pad[0], this.w - n(s.left) - n(s.width) + pad[1], this.h - n(s.top) - n(s.height) + pad[2], n(s.left) + pad[3]];
      out.push(`${sel} { padding: ${[t, r, b, l].map((v) => px(Math.max(0, v))).join(" ")}; justify-content: ${s["justify-content"] || "flex-start"}; }`);
      const p = /^\s*<p class="([^"]*)"(?: style="([^"]*)")?/.exec(d.inner || "");
      return p ? { cls: p[1], style: Object.fromEntries(String(p[2] || "").split(/;\s*/).map((x) => x.split(/:\s*/)).filter((x) => x.length === 2)) } : { cls: d.cls, style: pick(s, (k) => /^(font-|color$|line-height$|letter-spacing$|text-)/.test(k)) };
    };
    const dress = (l, p) => (p ? this.dressed(l, p) : null);
    const text = (sel, w) => { const d = w && decls(pick(w.style, (k) => /^(font-size|font-weight|font-style|color|line-height|text-transform|text-align)$/.test(k))); if (d) out.push(`${sel} { ${d}; }`); };

    const title = lay("title");
    for (const ours of ["title", "closing"]) {
      put(`body.layout-${ours} > .t-display`, "t-display", dress(title, ph(title, "ctrTitle", "title")));
      put(`body.layout-${ours} > .t-lead`, "t-lead", dress(title, ph(title, "subTitle", "body")));
    }
    const sec = lay("secHead");
    put("body.layout-section > .t-h1", "t-h1", dress(sec, ph(sec, "title")));
    put("body.layout-section > .t-eyebrow", "t-eyebrow", dress(sec, ph(sec, "body", "obj")));
    const obj = lay("obj", "tx");
    let marks = null;      // the file's bullets (their mark, colour and room), for every layout of ours with points
    for (const ours of ["title-body", "bullets", "table", "numbers"]) {
      put(`body.layout-${ours} > .t-h2`, "t-h2", dress(obj, ph(obj, "title")));
      const w = flow(`body.layout-${ours}`, dress(obj, ph(obj, "obj", "body")));
      const b = w && ours === "bullets" && decls(pick(w.style, (k) => /^(font-size|line-height|color|margin-left|padding-left|list-style-type|--bullet)$/.test(k)));
      if (b) out.push(`body.layout-bullets > .oa-bullet { ${b}; }`);
      if (w && ours === "bullets") marks = decls(pick(w.style, (k) => /^(margin-left|padding-left|list-style-type|--bullet)$/.test(k)));
      if (w && ours === "title-body") text("body.layout-title-body > .t-body", { style: pick(w.style, (k) => k !== "margin-left" && k !== "padding-left") });
    }
    const two = lay("twoObj");
    if (two) {
      put("body.layout-two-columns > .t-h2", "t-h2", dress(two, ph(two, "title")));
      const cols = two.phs.filter((p) => /^(obj|body)$/.test(p.type)).map((p) => this.dressed(two, p)).filter(Boolean).sort((a, b) => n(a.style.left) - n(b.style.left));
      if (cols.length >= 2) {
        const [a, b] = [cols[0], cols[cols.length - 1]], pa = String(a.style.padding || "0 0 0 0").split(/\s+/).map(n), pb = String(b.style.padding || "0 0 0 0").split(/\s+/).map(n);
        const w = flow("body.layout-two-columns", { ...a, style: { ...a.style, width: px(n(b.style.left) + n(b.style.width) - n(a.style.left)), padding: [pa[0], pb[1], pa[2], pa[3]].map(px).join(" ") } });
        out.push(`body.layout-two-columns .oa-cols { gap: ${px(Math.max(0, n(b.style.left) - n(a.style.left) - n(a.style.width) + pa[1] + pb[3]))}; }`);
        if (w) text("body.layout-two-columns .oa-col > .t-body", w);
        if (marks) out.push(`body.layout-two-columns .oa-col > .oa-bullet { ${marks}; }`);
      }
      // a column's heading as the file's Comparison layout dresses its own, where it has one
      const cmp = lay("twoTxTwoObj"), head = dress(cmp, ph(cmp, "body"));
      if (head) text("body.layout-two-columns .oa-col > .t-h3", { style: { ...(this.classes[head.cls]?.decls || {}), ...head.style, "text-align": null } });
    }
    const pic = lay("picTx");
    put("body.layout-image-caption > .oa-image", "oa-image", (() => { const d = dress(pic, ph(pic, "pic")); return d && { ...d, cls: "oa-image", style: pick(d.style, (k) => /^(position|left|top|width|height)$/.test(k)) }; })());
    put("body.layout-image-caption > .t-h2", "t-h2", dress(pic, ph(pic, "title")));
    put("body.layout-image-caption > .t-body", "t-body", dress(pic, ph(pic, "body")));
    return out.length ? `/* new slides, laid out as the file's own layouts */\n${out.join("\n")}\n` : "";
  }

  // A placeholder of a layout as a slide of it shows it with a word in it: {tag, cls, style: {prop: value}, inner}, or null.
  dressed(l, ph) {
    const mp = (() => { const o = kid(l.root, "p:clrMapOvr", "a:overrideClrMapping"); return o ? mapOf(o) : l.master.map; })();
    const ctx = { n: 0, kind: "slide", rels: l.rels, layout: l, master: l.master, look: { scheme: l.master.theme.scheme, map: mp }, k: this.k, theme: l.master.theme, themeRels: l.master.themeRels, group: null, part: null, count: 0, marks: 0 };
    const node = el("p:ph", { ...(ph.type !== "obj" ? { type: ph.type } : {}), ...(ph.idx != null ? { idx: ph.idx } : {}) });
    const sp = el("p:sp", {}, el("p:nvSpPr", {}, el("p:cNvPr", { id: "1", name: "" }), el("p:cNvSpPr"), el("p:nvPr", {}, node)), el("p:spPr"),
      el("p:txBody", {}, el("a:bodyPr"), el("a:p", {}, el("a:r", {}, el("a:rPr", { lang: "en-US" }), { n: "a:t", a: {}, c: [], t: "X" }))));
    const lost = new Map(this.lost), said = new Map(this.said), was = this.html;
    let h = "";
    try { h = this.shape(sp, ctx, [], { alt: "", name: "", href: null }, node) || ""; } catch (e) { if (tooMuch(e)) throw e; }
    this.lost = lost; this.said = said; this.html = was;
    const m = /^<(\w+)(?: class="([^"]*)")?[^>]*? style="([^"]*)">([\s\S]*)<\/\1>$/.exec(h.trim());
    if (!m) return null;
    const style = Object.fromEntries(m[3].split(/;\s*/).map((d) => d.split(/:\s*/)).filter((d) => d.length >= 2).map(([k, ...v]) => [k.trim(), v.join(":").trim()]));
    return { tag: m[1], cls: m[2] || "", style, inner: m[4] };
  }

  // What a layout puts on every slide of it besides its placeholders: the master's own shapes where the layout shows
  // them (a logo, a band), then the layout's. Each is marked with where it comes from (data-oa-master="master",
  // "layout-3": PowerPoint out keeps it there once, lib/pptx.mjs) and locked, as on a slide in PowerPoint.
  decorOf(layout, master, n = 0, { L, M } = {}) {
    if (!master?.root) return [];
    const ctx = (src, rl, mp, kind) => ({ n, kind, rels: rl, layout, master, look: { scheme: master.theme.scheme, map: mp }, k: this.k, theme: master.theme, themeRels: master.themeRels, group: null, part: src, count: 0, marks: 0 });
    const lmap = (() => { const o = kid(layout?.root, "p:clrMapOvr", "a:overrideClrMapping"); return o ? mapOf(o) : master.map; })();
    M ||= ctx(master.root, master.rels, master.map, "master");
    L ||= ctx(layout?.root, layout?.rels, lmap, "layout");
    const key = (part, what) => `${what}-${/(\d{1,9})\.xml$/.exec(part || "")?.[1] || "1"}`;
    const mark = (list, k) => list.map((h) => h.replace(/^(\s*)<([a-zA-Z][\w-]*)/, `$1<$2 data-oa-master="${k}" data-oa-locked`));
    const out = [];
    if (showsMaster(layout?.root)) out.push(...mark(this.tree(kid(master.root, "p:cSld", "p:spTree"), M), key(master.part, "master")));
    if (layout) out.push(...mark(this.tree(kid(layout.root, "p:cSld", "p:spTree"), L), key(layout.part, "layout")));
    return out;
  }

  // The decor of each layout of ours, as the file's layout of that kind has it: what a slide made later starts with
  // (deck.json's decor, viewer/slide-layouts.js). Only where some layout has any.
  layoutDecor(master) {
    if (this.ours || !master?.root) return null;
    const lays = [...master.rels.values()].filter((r) => r.type === "slideLayout" && r.to).slice(0, 60).map((r) => this.aside(() => this.layoutOf(r.to))).filter(Boolean);
    const lay = (...types) => types.map((t) => lays.find((l) => (l.root?.a.type || "cust") === t)).find(Boolean);
    const OF = { title: ["title"], closing: ["title"], section: ["secHead"], "title-body": ["obj", "tx"], bullets: ["obj", "tx"], table: ["obj", "tx"], quote: ["obj", "tx"], "two-columns": ["twoObj", "obj"], numbers: ["obj", "tx"], "image-caption": ["picTx", "obj"], blank: ["blank", "titleOnly"] };
    const lost = new Map(this.lost), said = new Map(this.said), was = this.html, out = {};
    try {
      for (const [ours, types] of Object.entries(OF)) {
        const l = lay(...types);
        const h = l ? this.decorOf(l, master) : this.decorOf(null, master);
        if (h.length) out[ours] = h.map((x) => "  " + x.trim()).join("\n");
      }
    } catch (e) { if (tooMuch(e)) throw e; }
    this.lost = lost; this.said = said; this.html = was;
    return Object.keys(out).length ? out : null;
  }

  // What a slide made later on one of the file's layouts starts with (deck.json pptxLayouts): the layout's background, the
  // master's and the layout's own shapes, and whether it has a date, a footer or a number.
  layoutStarts(list) {
    const lost = new Map(this.lost), said = new Map(this.said), was = this.html, out = {};
    try {
      for (const it of list.slice(0, 60)) {
        const l = this.aside(() => this.layoutOf(it.part));
        if (!l?.root) continue;
        const m = l.master, lmap = (() => { const o = kid(l.root, "p:clrMapOvr", "a:overrideClrMapping"); return o ? mapOf(o) : m.map; })();
        const at = (src, rl, mp, kind) => ({ n: 0, kind, rels: rl, layout: l, master: m, look: { scheme: m.theme.scheme, map: mp }, k: this.k, theme: m.theme, themeRels: m.themeRels, group: null, part: src, count: 0, marks: 0 });
        const bg = this.aside(() => this.ground(kid(l.root, "p:cSld", "p:bg"), at(l.root, l.rels, lmap, "layout")) || this.ground(kid(m.root, "p:cSld", "p:bg"), at(m.root, m.rels, m.map, "master")));
        const decor = this.aside(() => this.decorOf(l, m)) || [];
        out[it.part] = { ...(bg ? { bg } : {}), ...(decor.length ? { decor: decor.map((x) => "  " + x.trim()).join("\n") } : {}), ...(it.phs.some((p) => /^(dt|ftr|sldNum)$/.test(p.type)) ? { foot: true } : {}) };
      }
    } catch (e) { if (tooMuch(e)) throw e; }
    this.lost = lost; this.said = said; this.html = was;
    return out;
  }

  // ---------- one slide

  slide(part, n) {
    const root = this.parts.xml(part), rels = this.parts.rels(part), layout = this.layoutOf(relOf(rels, "slideLayout")), master = layout?.master || this.masterOf(null);
    if (root?.n !== "p:sld") throw new Error("it isn't a slide");
    const map = (node, m) => { const o = kid(node, "p:clrMapOvr", "a:overrideClrMapping"); return o ? mapOf(o) : m; };
    const lmap = map(layout?.root, master.map), smap = map(root, lmap);
    const at = (src, rl, mp, kind) => ({ n, kind, rels: rl, layout, master, look: { scheme: master.theme.scheme, map: mp }, k: this.k, theme: master.theme, themeRels: master.themeRels, group: null, part: src, count: 0, marks: 0 });
    const S = at(root, rels, smap, "slide"), L = at(layout?.root, layout?.rels, lmap, "layout"), M = at(master.root, master.rels, master.map, "master");
    const body = [], was = this.html;
    this.spend();
    if (showsMaster(root)) body.push(...this.decorOf(layout, master, n, { L, M }));
    body.push(...this.tree(kid(root, "p:cSld", "p:spTree"), S));
    const bg = this.ground(kid(root, "p:cSld", "p:bg"), S) || this.ground(kid(layout?.root, "p:cSld", "p:bg"), L) || this.ground(kid(master.root, "p:cSld", "p:bg"), M);
    const timing = kid(root, "p:timing");
    if (within(timing, "p:par").length > 1 && within(timing, "p:set").concat(within(timing, "p:animEffect"), within(timing, "p:anim"), within(timing, "p:animMotion")).length) this.tell("its animations aren't kept; everything shows at once", n);
    for (const r of rels.values()) if (r.type === "comments" && r.to) { const c = this.aside(() => this.parts.xml(r.to)); if (!c || c.c.length) this.tell("its PowerPoint comments aren't brought in", n); }
    const html = body.join("\n");
    this.html = was;
    this.spend(html.length);
    // its layout's kind ("secHead" for a section's own slide) and its title's words, for sections made from such slides
    const head = within(kid(root, "p:cSld"), "p:sp").find((sp) => /^(title|ctrTitle)$/.test(kid(sp, "p:nvSpPr", "p:nvPr", "p:ph")?.a.type || ""));
    const words = head ? within(head, "a:t").map((t) => t.t || "").join(" ").replace(/\s+/g, " ").trim().slice(0, 200) : "";
    if (layout && showsMaster(root)) this.layoutUse.set(layout.part, (this.layoutUse.get(layout.part) || 0) + 1);
    return { body: html, bg, notes: this.notesOf(relOf(rels, "notesSlide"), n), skip: root.a.show != null && !on(root.a.show), transition: this.transition(root, n), kind: layout?.root?.a.type || null, words, layoutPart: layout?.part || null };
  }

  ground(bg, ctx) {
    if (!bg) return null;
    const pr = kid(bg, "p:bgPr"), ref = kid(bg, "p:bgRef");
    let f;
    if (pr) f = fillOf(fillNode(pr), this.filler(ctx));
    else if (ref) {
      const i = num(ref.a.idx), node = i >= 1001 ? ctx.theme.bgFills[i - 1001] : i ? ctx.theme.fills[i - 1] : null;
      f = fillOf(node, this.filler({ ...ctx, rels: ctx.themeRels }), colourIn(ref, ctx.look));
    }
    if (f?.lost) this.tell("its background picture can't be shown", ctx.n);
    if (!f || f.kind === "none") return null;
    if (f.kind === "pic" && !f.pic.tile && !f.pic.cut) f.pic.size = "100% 100%";
    return f.kind === "solid" ? css({ ...f.c, a: 1 }, null) : background(f, this.vars, this.w, this.h);
  }

  // A part a slide can do without: null when it can't be read.
  aside(read) { try { return read(); } catch (e) { if (tooMuch(e)) throw e; return null; } }

  notesOf(part, n) {
    const root = part ? this.aside(() => this.parts.xml(part)) : null;
    if (!root) { if (part) this.tell("its speaker notes can't be read", n); return ""; }
    const own = within(kid(root, "p:cSld"), "p:sp").filter((s) => kid(s, "p:nvSpPr", "p:nvPr", "p:ph")?.a.type === "body");
    const t = own.map((s) => plainText(kid(s, "p:txBody"))).filter(Boolean).join("\n");
    if (t.length > MAX_NOTES) this.tell(`its speaker notes are cut at ${MAX_NOTES.toLocaleString("en-US")} characters`, n);
    return t.slice(0, MAX_NOTES);
  }

  transition(root, n) {
    const t = kid(root, "p:transition") || within(root.c.find((x) => x.n === "mc:AlternateContent" && within(x, "p:transition").length), "p:transition")[0];
    const kind = t?.c.find((x) => x.n !== "p:sndAc" && x.n !== "p:extLst")?.n.split(":")[1];
    if (kid(t, "p:sndAc", "p:stSnd")) this.tell("its transition's sound isn't kept", n);
    if (!kind || kind === "cut") return null;
    if (kind === "fade" || kind === "dissolve") return "fade";
    if (kind === "push" || kind === "morph") return kind === "morph" ? "magic" : "push";
    this.tell("its transition is a fade now", n);
    return "fade";
  }

  // ---------- what is on it

  // A group's or a slide's things, in order.
  tree(tree, ctx, groups = []) {
    const out = [];
    for (const raw of tree?.c || []) {
      const el = raw.n === "mc:AlternateContent" ? this.choose(raw, ctx) : [raw];
      for (const x of el) {
        if (!/^(p|dsp|wps):(sp|cxnSp|pic|grpSp|graphicFrame|contentPart)$/.test(x.n)) continue;
        if (ctx.count >= this.most.things || this.things >= this.most.all) { this.tell("there is more on it than fits; the rest is left out", ctx.n); return out; }
        ctx.count++; this.things++;
        const was = this.html, h = this.thing(x, ctx, groups);
        this.html = was;
        this.spend(Array.isArray(h) ? h.reduce((a, q) => a + q.length, 0) : h.length);
        if (Array.isArray(h)) out.push(...h); else if (h) out.push(h);
      }
    }
    return out;
  }
  // Of the ways a file says one thing, the one we can read: its newest kind only where we know it.
  choose(alt, ctx) {
    const pick = kids(alt, "mc:Choice"), back = kid(alt, "mc:Fallback");
    const newer = pick.find((c) => within(c, "cx:chart").length);
    if (newer) return within(newer, "p:graphicFrame").slice(0, 1);
    if (back?.c.length) { if (pick.some((c) => /\ba14\b/.test(c.a.Requires || "")) && within(back, "p:pic").concat(within(back, "a:blip")).length) this.tell("an equation is a picture now", ctx.n); return back.c; }
    return pick[0]?.c || [];
  }

  thing(x, ctx, groups) {
    const kind = x.n.split(":")[1], nv = x.c.find((k) => /:nv\w*Pr$/.test(k.n)), c = kid(nv, `${x.n.split(":")[0]}:cNvPr`);
    if (c && on(c.a.hidden)) return "";
    const ph = kid(nv, "p:nvPr", "p:ph");
    if (ph && ctx.kind !== "slide") return "";
    const at = { alt: String(c?.a.descr || "").slice(0, 1000), name: String(c?.a.name || "").slice(0, 200), href: this.link(kid(c, "a:hlinkClick"), ctx) };
    if (kind === "grpSp") return this.group(x, ctx, groups);
    if (kind === "pic") return this.picture(x, ctx, groups, at, ph);
    if (kind === "graphicFrame") return this.frame(x, ctx, groups, at);
    if (kind === "contentPart") { this.tell("a drawing made with a pen isn't shown", ctx.n); return ""; }
    return this.shape(x, ctx, groups, at, ph);
  }

  group(x, ctx, groups) {
    if (groups.length >= DEEP) { this.tell("groups are nested too deep; the innermost are left out", ctx.n); return ""; }
    const pr = x.c.find((k) => /:grpSpPr$/.test(k.n)), xf = kid(pr, "a:xfrm"), b = xf && boxOf(xf), ch = kid(xf, "a:chOff")?.a, ce = kid(xf, "a:chExt")?.a;
    const g = b ? { ...b, cx: num(ch?.x, b.x), cy: num(ch?.y, b.y), cw: num(ce?.cx, b.w), ch: num(ce?.cy, b.h) } : null;
    const own = fillNode(pr), inner = { ...ctx, group: own && own.n !== "a:grpFill" ? fillOf(own, this.filler(ctx)) : ctx.group };
    const kidsHtml = this.tree(x, inner, g ? [...groups, g] : groups);
    ctx.count = inner.count; ctx.marks = inner.marks;
    if (kidsHtml.length < 2) return kidsHtml;
    // the group is a box round its things, so it moves as one: placed flat, each thing already turned with it
    const p = g ? placed({ ...b, rot: 0, fh: false, fv: false }, groups, ctx.k) : null;
    if (!p || p.rot) return kidsHtml;
    return `<div data-oa-group style="${styleText({ position: "absolute", left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h) })}">\n${kidsHtml.map((h) => shift(h, p)).join("\n")}\n</div>`;
  }

  // A thing's place, with what its layout and master say where it doesn't.
  place(x, ctx, groups, ph) {
    const pr = kid(x, "p:spPr") || kid(x, "dsp:spPr"), b = boxOf(kid(pr, "a:xfrm"));
    if (b) return placed(b, groups, ctx.k);
    for (const p of ph ? this.ancestors(ph, ctx) : []) { const q = boxOf(kid(p.sp, "p:spPr", "a:xfrm")); if (q) return placed(q, [], ctx.k); }
    return null;
  }
  // The layout's and the master's placeholder a slide's one is of.
  ancestors(ph, ctx) {
    const type = ph.a.type || "obj", idx = ph.a.idx;
    const l = ctx.layout?.phs, of = (t) => listed(SAME, t) || t;
    const a = l?.find((p) => idx != null && p.idx === idx) || l?.find((p) => p.type === type) || l?.find((p) => of(p.type) === of(type) && (idx == null || /itle/.test(type)));
    const want = of(a?.type && a.type !== "obj" ? a.type : type), m = ctx.master.phs.find((p) => p.type === want) || (["chart", "tbl", "pic", "clipArt", "dgm", "media"].includes(want) ? ctx.master.phs.find((p) => p.type === "body") : null);
    return [a, m].filter(Boolean);
  }

  link(h, ctx) {
    if (!h) return null;
    const r = ctx.rels?.get(h.a["r:id"]), action = String(h.a.action || "");
    if (r?.to && /hlinksldjump/.test(action)) { const id = this.ids.get(r.to.toLowerCase()); return id ? `#slide-${id}` : null; }
    const jump = /jump=(firstslide|lastslide)/.exec(action)?.[1];
    if (jump) return `#slide-s${jump === "firstslide" ? 1 : this.ids.size}`;
    const to = r?.out && r.type === "hyperlink" ? r.out.trim() : null;
    if (to && /^(https?|mailto|tel)$/.test(schemeOf(to) || "") && safeHref(to)) return to.slice(0, 4000);
    if (to || /hlinkfile|hlinkpres|program|macro|ole/.test(action)) this.tell("a link that isn't a web, mail or phone address is left out", ctx.n);
    return null;
  }

  nowhere(what, ctx) { this.tell(`a ${what} isn't shown: the file doesn't say where it goes`, ctx.n); return ""; }

  filler(ctx) { return { look: ctx.look, k: ctx.k, group: ctx.group, picture: (f) => this.blip(f, ctx) }; }

  // A blip's picture, kept with the deck: {src, size, pos, tile, cut, opacity, filter} or null.
  blip(f, ctx, { crop = true } = {}) {
    const b = kid(f, "a:blip"), src = this.keep(b?.a["r:embed"], ctx);
    if (!src) return null;
    const out = { src }, filters = [];
    for (const e of b.c) {
      if (e.n === "a:alphaModFix") out.opacity = clamp(share(e.a.amt, 1), 0, 1);
      else if (e.n === "a:grayscl") filters.push("grayscale(1)");
      else if (e.n === "a:biLevel") filters.push("grayscale(1) contrast(10)");
      else if (e.n === "a:lum") { if (e.a.bright) filters.push(`brightness(${r2(1 + share(e.a.bright))})`); if (e.a.contrast) filters.push(`contrast(${r2(1 + share(e.a.contrast))})`); }
      else if (e.n === "a:duotone" || e.n === "a:clrChange") this.tell("a picture keeps its own colours, without PowerPoint's recolouring", ctx.n);
    }
    if (filters.length) out.filter = filters.join(" ");
    const tile = kid(f, "a:tile");
    if (tile) {
      // as big as the picture says it is, at its own dots per inch
      const data = this.media.get(src.slice(10)), z = pictureSize(data), e = 914400 * ctx.k, d = dotsIn(data);
      out.tile = true;
      if (z) out.size = `${r2((z.w / d) * e * clamp(share(tile.a.sx, 1), 0.01, 20))}px ${r2((z.h / d) * e * clamp(share(tile.a.sy, 1), 0.01, 20))}px`;
    }
    const s = kid(f, "a:srcRect")?.a, to = kid(f, "a:stretch", "a:fillRect")?.a, part = (a, n) => clamp(share(a?.[n]), -20, 0.999);
    const c = { l: part(s, "l"), t: part(s, "t"), r: part(s, "r"), b: part(s, "b") }, q = { l: part(to, "l"), t: part(to, "t"), r: part(to, "r"), b: part(to, "b") };
    if ([...Object.values(c), ...Object.values(q)].some((v) => Math.abs(v) > 1e-5)) {
      // the picture's own box, as shares of the thing it fills
      const w = Math.max(0.001, 1 - q.l - q.r) / Math.max(0.001, 1 - c.l - c.r), h = Math.max(0.001, 1 - q.t - q.b) / Math.max(0.001, 1 - c.t - c.b);
      const x = q.l - c.l * w, y = q.t - c.t * h;
      out.cut = { x, y, w, h, crop: c, whole: Object.values(q).every((v) => !v) };
      const at = (o, size) => (Math.abs(1 - size) < 1e-6 ? "0%" : `${r2((o / (1 - size)) * 100)}%`);
      out.size = `${r2(w * 100)}% ${r2(h * 100)}%`; out.pos = `${at(x, w)} ${at(y, h)}`;
    }
    return out;
  }
  // A picture or a film out of the file, under the name of what it holds. -> "../assets/<hash>.png" or null
  keep(id, ctx, want = /^(png|jpg|gif|webp|bmp)$/) {
    const to = id && ctx.rels?.get(id)?.to;
    if (!to || !this.parts.has(to)) return null;
    const key = to.toLowerCase();
    if (!this.kept.has(key)) {
      let data = null;
      try { data = this.parts.bytes(to); } catch (e) { if (e instanceof ZipTooBig) throw e; }
      const kind = mediaKind(data);
      if (!kind) this.kept.set(key, null);
      else {
        const name = `${crypto.createHash("sha256").update(data).digest("hex").slice(0, 32)}.${kind}`;
        this.media.set(name, data);
        this.kept.set(key, { name, kind });
      }
    }
    const k = this.kept.get(key);
    return k && want.test(k.kind) ? `../assets/${k.name}` : null;
  }
  whyNot(id, ctx) {
    const r = id && ctx.rels?.get(id);
    if (r?.out) return "it is kept outside the file";
    const kind = OTHER.find(([re]) => re.test(r?.to || ""))?.[1];
    return kind ? `it is a${/^[EJS]/.test(kind) && kind !== "SVG" && kind[0] !== "J" ? "n" : kind === "SVG" ? "n" : ""} ${kind} file, which browsers don't show` : "it can't be read";
  }

  // The place of something that can't be shown: an empty placeholder that says what it was.
  mark(words, p, n, ctx = null, more = "") {
    if (ctx && ++ctx.marks > MARKED) return "";
    const w = Math.max(p?.w || 0, 240), h = Math.max(p?.h || 0, 80), box = p || { x: (this.w - w) / 2, y: (this.h - h) / 2 };
    return `<div class="t-caption oa-missing" data-oa-missing data-oa-placeholder="${escAttr(words.replace(/\s+/g, " ").slice(0, 300))}"${more} style="${styleText({ position: "absolute", left: px(box.x), top: px(box.y), width: px(w), height: px(h) })}"></div>`;
  }

  // ---------- pictures and films

  picture(x, ctx, groups, at, ph) {
    const pre = x.n.split(":")[0], pr = kid(x, `${pre}:spPr`), p = this.place(x, ctx, groups, ph), f = kid(x, `${pre}:blipFill`), nv = kid(x, `${pre}:nvPicPr`, `${pre}:nvPr`);
    if (!p) return this.nowhere("picture", ctx);
    const pic = this.blip(f, ctx), film = kid(nv, "a:videoFile") || kid(nv, "a:audioFile") || kid(nv, "a:quickTimeFile");
    const st = { position: "absolute", left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h) };
    if (film) {
      const own = within(nv, "p14:media")[0]?.a["r:embed"], src = this.keep(own, ctx, /^(mp4|webm)$/) || this.keep(film.a["r:link"], ctx, /^(mp4|webm)$/);
      if (src) return `<video src="${src}"${pic ? ` poster="${pic.src}"` : ""} controls playsinline style="${styleText({ ...st, background: "#000", "object-fit": "contain" })}"></video>`;
      const what = film.n === "a:audioFile" ? "sound" : "video", out = ctx.rels?.get(film.a["r:link"])?.out, web = out && /^https?$/.test(schemeOf(out) || "") && safeHref(out);
      this.tell(web ? `a ${what} is a link to where it is on the web` : `a ${what} isn't brought in${pic ? ", only its picture" : ""}`, ctx.n);
      if (web && !at.href) at.href = out.slice(0, 4000);
      if (!pic) return this.mark(`A ${what}${at.alt ? `: ${at.alt}` : ""}`, p, ctx.n, ctx);
    }
    if (!pic) {
      const id = kid(f, "a:blip")?.a["r:embed"] || kid(f, "a:blip")?.a["r:link"], why = this.whyNot(id, ctx);
      this.tell(`a picture isn't shown: ${why}`, ctx.n);
      return this.mark(`Picture${at.alt ? ` “${at.alt.slice(0, 80)}”` : ""}: ${why}`, p, ctx.n, ctx);
    }
    const geom = this.geometry(pr, p), line = lineOf(kid(pr, "a:ln"), null, this.filler(ctx)), fx = this.effects(pr, ctx);
    const round = geom.round, look = {};
    if (round) look["border-radius"] = round;
    else if (geom.clip) look["clip-path"] = geom.clip;
    if (line) look.border = `${px(line.w)} ${line.dash} ${css(line.c, this.vars)}`;
    if (line) grow(st, p, line.w);
    if (fx.shadow) { if (geom.clip) look.filter = dropShadow(fx.shadow); else look["box-shadow"] = boxShadow(fx.shadow); }
    if (pic.filter) look.filter = [look.filter, pic.filter].filter(Boolean).join(" ");
    if (pic.opacity != null && pic.opacity < 0.995) look.opacity = r2(pic.opacity);
    const back = fillNode(pr), under = back && back.n !== "a:noFill" && back.n !== "a:blipFill" ? background(fillOf(back, this.filler(ctx)), this.vars, p.w, p.h) : null;
    if (under) look.background = under;
    const turn = turnOf(p);
    if (turn) look.transform = turn;
    const alt = escAttr(at.alt);
    // Cut about the middle to the box's own shape is what "fill the box, crop" does, and stays a plain picture.
    const size = pic.cut ? pictureSize(this.media.get(pic.src.slice(10))) : null, c = pic.cut?.crop;
    const cover = pic.cut?.whole && size && Math.abs(c.l - c.r) < 0.004 && Math.abs(c.t - c.b) < 0.004 && (c.l < 0.002 || c.t < 0.002) && c.l >= 0 && c.t >= 0
      && Math.abs((size.w * (1 - c.l - c.r)) / (size.h * (1 - c.t - c.b)) / (p.w / p.h) - 1) < 0.015;
    let html;
    if (!pic.cut || cover) html = (s) => `<img src="${pic.src}" alt="${alt}" style="${styleText({ ...s, ...look, "object-fit": cover ? "cover" : "fill", "max-width": "none", margin: "0" })}">`;
    else { const q = pic.cut; html = (s) => `<div style="${styleText({ ...s, ...look, overflow: "hidden" })}"><img src="${pic.src}" alt="${alt}" style="${styleText({ position: "absolute", left: `${r2(q.x * 100)}%`, top: `${r2(q.y * 100)}%`, width: `${r2(q.w * 100)}%`, height: `${r2(q.h * 100)}%`, "max-width": "none" })}"></div>`; }
    return this.linked(at.href, st, html);
  }
  // With a link round it, the link has the place and the thing fills it.
  linked(href, st, html) {
    if (!href) return html(st);
    return `<a href="${escAttr(href)}"${/^#/.test(href) ? "" : ' target="_blank" rel="noopener"'} style="${styleText({ ...st, display: "block" })}">${html({ position: "absolute", left: "0", top: "0", width: "100%", height: "100%", "box-sizing": st["box-sizing"] })}</a>`;
  }

  effects(pr, ctx, ref = null, ph = null) {
    let node = pr;
    if (!kid(pr, "a:effectLst") && ref) node = ref;
    const fx = effectsOf(node, { look: ctx.look, k: ctx.k }, ph);
    for (const o of fx.odd) this.tell(`PowerPoint's ${o} aren't drawn`, ctx.n);
    if (kid(pr, "a:sp3d")?.c.some((c) => /bevel/.test(c.n)) || (kid(pr, "a:scene3d", "a:camera") && !/^orthographicFront$/.test(kid(pr, "a:scene3d", "a:camera").a.prst || "orthographicFront"))) this.tell("3D looks are drawn flat", ctx.n);
    return fx;
  }

  // The outline of a shape on its box: {native (our own shape), round, clip, paths, text: {l, t, r, b}}
  geometry(pr, p) {
    const g = kid(pr, "a:prstGeom"), cust = kid(pr, "a:custGeom"), { w, h } = p, flat = { l: 0, t: 0, r: w, b: h };
    const adj = {};
    for (const a of kids(kid(g, "a:avLst"), "a:gd").slice(0, 20)) { const m = /^val (-?\d{1,10})$/.exec(a.a.fmla || ""); if (m && /^(adj\d?|hf|vf)$/.test(a.a.name || "")) adj[a.a.name] = Number(m[1]); }
    const name = cust ? "custom" : String(g?.a.prst || "rect"), small = Math.min(w, h);
    let s = null;
    try { s = cust ? customPaths(cust, w, h, 1 / this.k) : shapePaths(name, w, h, adj); } catch {}
    const text = s?.text || flat;
    if (name === "rect" || (!g && !cust)) return { name, native: "rect", text: flat };
    if (name === "ellipse" || name === "flowChartConnector") return { name, native: "ellipse", round: "50%", text };
    if (name === "roundRect" || name === "flowChartAlternateProcess") { const r = (clamp(name === "roundRect" ? adj.adj ?? 16667 : 16667, 0, 50000) / 100000) * small; return { name, native: "rounded", round: px(r), r, text }; }
    if (!s) return { name, native: "rect", text: flat, unknown: !/^(line|straightConnector1)$/.test(name) };
    if (p.fh || p.fv) s = { ...s, paths: s.paths.map((x) => ({ ...x, d: mirrored(x.d, w, h, p.fh, p.fv) })) };
    if (/^round2SameRect$|^round1Rect$|^round2DiagRect$/.test(name)) {
      const a = (clamp(adj.adj1 ?? adj.adj ?? 16667, 0, 50000) / 100000) * small, b = (clamp(adj.adj2 ?? 0, 0, 50000) / 100000) * small;
      let c = name === "round1Rect" ? [0, a, 0, 0] : name === "round2SameRect" ? [a, a, b, b] : [a, b, a, b];
      if (p.fh) c = [c[1], c[0], c[3], c[2]];
      if (p.fv) c = [c[3], c[2], c[1], c[0]];
      return { name, native: "rect", round: c.map(px).join(" "), text };
    }
    const one = s.paths.length === 1 && s.paths[0].fill === "norm" ? polygon(s.paths[0].d, w, h) : null;
    return { name, paths: cust ? s.paths.map((x) => ({ ...x, holes: true })) : s.paths, clip: one || (s.paths[0] ? `path(${cust ? "evenodd, " : ""}'${s.paths.map((x) => x.d).join(" ")}')` : null), poly: one, text };
  }

  // ---------- shapes and text boxes

  shape(x, ctx, groups, at, ph) {
    const pre = x.n.split(":")[0], pr = kid(x, `${pre}:spPr`), style = kid(x, `${pre}:style`), body = kid(x, `${pre}:txBody`), p = this.place(x, ctx, groups, ph);
    if (!p) return plainText(body) ? this.nowhere("text", ctx) : "";
    const up = ph ? this.ancestors(ph, ctx) : [], from = (fn) => { for (const n of [pr, ...(style ? [] : up.map((u) => kid(u.sp, "p:spPr")))]) { const v = fn(n); if (v) return v; } return null; };      // a style of its own goes before its layout's
    const f = this.filler(ctx), ref = (n) => kid(style, n), refAt = (r, list) => (r && num(r.a.idx) > 0 ? list[(num(r.a.idx) >= 1001 ? num(r.a.idx) - 1001 : num(r.a.idx) - 1)] : null);
    const fr = ref("a:fillRef"), own = from(fillNode);
    const fill = own ? fillOf(own, f) : fr && num(fr.a.idx) > 0 ? fillOf(refAt(fr, num(fr.a.idx) >= 1001 ? ctx.theme.bgFills : ctx.theme.fills), { ...f, picture: (b) => this.blip(b, { ...ctx, rels: ctx.themeRels }) }, colourIn(fr, ctx.look)) : { kind: "none" };
    if (fill.lost) this.tell("a shape's picture fill can't be shown", ctx.n);
    const lr = ref("a:lnRef"), line = lineOf(from((n) => kid(n, "a:ln")), refAt(lr, ctx.theme.lines), f, lr ? colourIn(lr, ctx.look) : null);
    const er = ref("a:effectRef"), fx = this.effects(pr, ctx, refAt(er, ctx.theme.effects), er ? colourIn(er, ctx.look) : null);
    const prst = kid(pr, "a:prstGeom")?.a.prst || "";
    if (x.n === "p:cxnSp" || /^(line|lineInv|straightConnector1|bentConnector\d|curvedConnector\d)$/.test(prst)) { if (plainText(body)) this.tell("the words on a line aren't shown", ctx.n); return this.line(prst || "line", pr, p, line, fx, at, ctx); }

    const geom = ph && !kid(pr, "a:prstGeom") && !kid(pr, "a:custGeom") && up.length ? this.geometry(up.map((u) => kid(u.sp, "p:spPr")).find((n) => kid(n, "a:prstGeom") || kid(n, "a:custGeom")) || pr, p) : this.geometry(pr, p);
    if (geom.unknown) this.tell(`a shape PowerPoint calls ${/^\w{1,40}$/.test(geom.name) ? geom.name : "something else"} is drawn as a rectangle`, ctx.n);

    // its words
    const type = ph?.a.type || (ph ? "obj" : null), st = ctx.master.styles, title = /^(title|ctrTitle)$/.test(type || "");
    const fontRef = ref("a:fontRef"), fc = fontRef && fontRef.c.find((c) => /Clr$/.test(c.n)), said = fontRef ? { run: { ...(fontRef.a.idx === "major" ? { font: "+mj-lt" } : fontRef.a.idx === "minor" ? { font: "+mn-lt" } : {}), ...(fc ? { fill: { n: "a:solidFill", a: {}, c: [fc], t: "" } } : {}) } } : null;
    const chain = [kid(st, "p:otherStyle"), this.defaults, said, title ? kid(st, "p:titleStyle") : ph && !/^(dt|ftr|sldNum|hdr)$/.test(type) ? kid(st, "p:bodyStyle") : null, ...up.map((u) => u.lst).reverse()];
    const bp = [kid(body, "a:bodyPr"), ...up.map((u) => kid(u.sp, "p:txBody", "a:bodyPr"))].filter(Boolean), attr = (k) => bp.find((b) => b.a[k] != null)?.a[k];
    const fit = bp.map((b) => b.c.find((c) => /^a:(norm|sp|no)Autofit$|^a:(noAutofit|normAutofit|spAutoFit)$/.test(c.n))).find(Boolean);
    const ins = [["tIns", 45720], ["rIns", 91440], ["bIns", 45720], ["lIns", 91440]].map(([k, d]) => clamp(num(attr(k), d), -5e7, 5e7) * ctx.k);
    const tx = kid(x, "dsp:txXfrm") && boxOf(kid(x, "dsp:txXfrm")), lw = line ? line.w / 2 : 0;
    let tr = geom.text;
    if (tx && !tx.rot) { const q = placed(tx, groups, ctx.k); tr = { l: q.x - p.x, t: q.y - p.y, r: q.x - p.x + q.w, b: q.y - p.y + q.h }; }
    const pad = [tr.t + ins[0] - lw, p.w - tr.r + ins[1] - lw, p.h - tr.b + ins[2] - lw, tr.l + ins[3] - lw];
    // (a deck of ours: its words are named by their text style, its title and body placeholders too)
    const ownStyle = this.ours ? TEXT_STYLES.find((q) => at.name.replace(/ \d+$/, "") === q.name) : null;
    const cls = ownStyle ? ownStyle.cls : title ? (type === "ctrTitle" ? "t-display" : "t-h2") : type === "subTitle" ? "t-lead" : ph && /^(body|obj)$/.test(type) ? "t-body" : null;
    const vert = attr("vert"), side = vert && vert !== "horz", cols = clamp(Math.round(num(attr("numCol"), 1)), 1, 16), wrap = attr("wrap") !== "none";
    const shaped = fill.kind !== "none" || line || fx.shadow, plain = !shaped && !ph;
    const t = body ? textOf(body, chain, { ...this.text, fonts: ctx.theme.fonts }, f, { tag: ownStyle ? { display: "h1", h1: "h1", h2: "h2", h3: "h3" }[ownStyle.id] || "p" : title ? (type === "ctrTitle" ? "h1" : "h2") : "p", cls, classes: this.classes, pad, anchor: attr("anchor"), wrap: wrap || side,
      fontScale: fit?.n === "a:normAutofit" ? clamp(share(fit.a.fontScale, 1), 0.1, 1) : 1, tighter: fit?.n === "a:normAutofit" ? clamp(share(fit.a.lnSpcReduction), 0, 0.9) : 0, ours: this.ours, spend: (k) => this.spend(k), link: (h) => this.link(h, ctx) }) : null;
    if (!t && !shaped) {
      // an empty placeholder is one here too; an empty text box is nothing
      if (!ph || /^(dt|ftr|sldNum|hdr)$/.test(type)) return "";
      const hint = listed(HINT, type) || "Text", s = { position: "absolute", left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h) };
      if (type === "pic" || type === "clipArt") return `<div class="oa-image" data-oa-image data-oa-placeholder="Image" style="${styleText(s)}"></div>`;
      const b = this.classes[cls]?.look;
      return `<${title ? "h2" : "p"}${cls ? ` class="${cls}"` : ""} data-oa-placeholder="${hint}" style="${styleText({ ...s, padding: pad.map((v) => px(Math.max(0, v))).join(" "), ...(b ? {} : { "font-size": "40px" }) })}"></${title ? "h2" : "p"}>`;
    }

    const s = { position: "absolute", left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h), "box-sizing": "border-box" };
    if (line && geom.native) grow(s, p, line.w);
    if (plain && t) {
      // A box of words: as wide as the file has it, with room for a font a little wider where the line may not break.
      if (this.ours && !wrap) s.width = px(p.w - 2);
      else if (!wrap && !side) { const more = p.w * 0.3, al = t.decls["text-align"]; if (al === "center") { s.left = px(p.x - more / 2); s.width = px(p.w + more); } else if (al === "right") { s.left = px(p.x - more); s.width = px(p.w + more); } }
    }
    // A box whose words don't wrap (wrap="none") keeps each line on one line, also where the font here is wider than the one
    // it was measured with (Basic fonts out, Arial for another font): a title or a button's words don't break in two.
    if (t && !wrap && !side) s["white-space"] = "nowrap";
    // A box that grows with its words keeps its place and grows down, also where our font is a little larger.
    if (t && fit?.n === "a:spAutoFit" && !p.rot && !side && (geom.native || !geom.paths)) {
      if (plain && !t.decls["justify-content"]) delete s.height;
      else if (!at.href) { s["min-height"] = s.height; delete s.height; }
    }
    const turn = turnOf({ ...p, fh: false, fv: false, rot: p.rot + (p.fv && t ? 180 : 0) });
    if (turn) s.transform = turn;
    const words = t ? { ...t.decls } : {};
    if (side) Object.assign(words, vert === "vert270" ? { "writing-mode": "vertical-rl", transform: `rotate(${r2(p.rot + 180)}deg)` } : { "writing-mode": "vertical-rl", ...(/^eaVert$|^mongolian/.test(vert) ? {} : { "text-orientation": "mixed" }) });
    if (cols > 1) { Object.assign(words, { "column-count": String(cols), "column-gap": px(num(attr("spcCol")) * ctx.k), "column-fill": "auto" }); delete words.display; }
    if (geom.native || !geom.paths) {
      const look = {};
      if (shaped) {
        look.background = background(fill, this.vars, p.w, p.h) || "none";
        if (line) look.border = `${px(line.w)} ${line.dash} ${css(line.c, this.vars)}`;
        if (geom.round) look["border-radius"] = geom.r != null && line ? px(geom.r + line.w / 2) : geom.round;
        if (fx.shadow) { if (fill.kind === "none") { if (t) look["text-shadow"] = `${px(fx.shadow.x)} ${px(fx.shadow.y)} ${px(clamp(fx.shadow.blur, 0, 200))} ${css(fx.shadow.c)}`; } else look["box-shadow"] = boxShadow(fx.shadow); }
        if (fill.kind === "pic" && fill.pic.opacity < 0.995 && !t) look.opacity = r2(fill.pic.opacity);
      }
      const tag = t?.one && !shaped ? t.tag : "div", kind = shaped ? ` data-oa-shape="${geom.native || "rect"}"` : "";
      // a slide's date, footer and number say so: a slide made later on its layout gets them too (viewer/deck-ops.js)
      const foot = t && /^(dt|ftr|sldNum)$/.test(type || "") ? ` data-oa-ph="${type}"` : "";
      return this.linked(at.href, s, (q) => `<${tag}${t?.one && t.cls ? ` class="${t.cls}"` : ""}${kind}${foot}${label(at, t)} style="${styleText({ ...q, ...look, ...words })}">${t ? (t.one ? t.inner : `\n    ${t.inner}\n  `) : ""}</${tag}>`);
    }
    // Any other outline. With one plain fill and no line it is a box cut to shape, which takes another colour as any box
    // does; else it is drawn, with its words in a box over it.
    if (geom.poly && !line && !fx.shadow && fill.kind !== "none") {
      return this.linked(at.href, s, (q) => `<div${t?.one && t.cls ? ` class="${t.cls}"` : ""} data-oa-shape="${this.kindOf(geom, at)}"${label(at, t)} style="${styleText({ ...q, background: background(fill, this.vars, p.w, p.h) || "none", "clip-path": geom.poly, ...words })}">${t ? (t.one ? t.inner : `\n    ${t.inner}\n  `) : ""}</div>`);
    }
    if (fill.kind === "pic") {
      const look = { background: background(fill, this.vars), "clip-path": geom.clip, ...(fx.shadow ? { filter: dropShadow(fx.shadow) } : {}) };
      if (line) this.tell("the outline round a picture in a shape isn't drawn", ctx.n);
      return this.linked(at.href, s, (q) => `<div data-oa-shape="${this.kindOf(geom, at)}"${label(at, t)} style="${styleText({ ...q, ...look, ...words })}">${t ? (t.one ? t.inner : `\n    ${t.inner}\n  `) : ""}</div>`);
    }
    const svg = (q) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(p.w)} ${r2(p.h)}" preserveAspectRatio="none"${label(at, t)} style="${styleText({ ...q, overflow: "visible", ...(fx.shadow ? { filter: dropShadow(fx.shadow) } : {}) })}">${this.drawn(geom.paths, fill, line)}</svg>`;
    if (!t) { const { "box-sizing": _, ...q } = s; return this.linked(at.href, q, svg); }
    return this.linked(at.href, s, (q) => `<div style="${styleText({ ...q, ...words })}">\n    ${svg({ position: "absolute", left: "0", top: "0", width: "100%", height: "100%", "z-index": "-1" })}\n    ${t.one ? `<${t.tag}${t.cls ? ` class="${t.cls}"` : ""} style="${styleText(pick(t.decls, (k) => !BOXY.has(k)))}">${t.inner}</${t.tag}>` : t.inner}\n  </div>`.replace(/^<div style="/, '<div style="isolation: isolate; '));
  }
  // Our own name for a shape where the theme draws the same, else the file's.
  kindOf(geom, at) { if (geom.name === "custom" && this.ours) { const m = /^([a-z-]{3,20}|\w{3,30}) \d+$/.exec(at?.name || ""); if (m && m[1] !== "Shape") return m[1]; } return /^[A-Za-z0-9]{1,40}$/.test(geom.name) ? geom.name : "shape"; }

  // Outlines as <path>s in the fill and line of the shape.
  drawn(paths, fill, line) {
    const id = fill.kind === "grad" ? `g${++this.grads || (this.grads = 1)}` : null, parts = [];
    if (id) {
      const stops = fill.stops.map((s) => `<stop offset="${r2(s.at)}%" stop-color="${css({ ...s.c, a: 1 })}"${s.c.a < 0.999 ? ` stop-opacity="${r2(s.c.a)}"` : ""}/>`).join(""), a = (fill.angle * Math.PI) / 180;
      parts.push(fill.round ? `<defs><radialGradient id="${id}" cx="${r2(fill.at[0])}%" cy="${r2(fill.at[1])}%" r="71%">${stops}</radialGradient></defs>`
        : `<defs><linearGradient id="${id}" x1="${r2(50 - 50 * Math.cos(a))}%" y1="${r2(50 - 50 * Math.sin(a))}%" x2="${r2(50 + 50 * Math.cos(a))}%" y2="${r2(50 + 50 * Math.sin(a))}%">${stops}</linearGradient></defs>`);
    }
    const base = fill.kind === "solid" ? fill.c : fill.kind === "hatch" ? { ...fill.fg, r: (fill.fg.r + fill.bg.r) / 2, g: (fill.fg.g + fill.bg.g) / 2, b: (fill.fg.b + fill.bg.b) / 2 } : fill.kind === "pic" ? { r: 200, g: 205, b: 215, a: 1 } : null;
    const SHADE = { lighten: 0.4, lightenLess: 0.2, darken: -0.4, darkenLess: -0.2 };
    for (const p of paths) {
      const s = SHADE[p.fill], c = base && s ? { ...base, key: null, r: s > 0 ? base.r + (255 - base.r) * s : base.r * (1 + s), g: s > 0 ? base.g + (255 - base.g) * s : base.g * (1 + s), b: s > 0 ? base.b + (255 - base.b) * s : base.b * (1 + s) } : base;
      const paint = p.fill === "none" || fill.kind === "none" ? "none" : id ? `url(#${id})` : css(c, this.vars);
      const pen = line && p.stroke ? ` stroke="${css(line.c, this.vars)}" stroke-width="${r2(line.w)}" stroke-linejoin="round" vector-effect="non-scaling-stroke"${line.dash === "dashed" ? ` stroke-dasharray="${r2(line.w * 4)} ${r2(line.w * 3)}"` : line.dash === "dotted" ? ` stroke-dasharray="${r2(line.w)} ${r2(line.w * 2)}"` : ""}` : "";
      if (paint === "none" && !pen) continue;
      parts.push(`<path d="${p.d}" fill="${paint}"${p.holes && paint !== "none" ? ' fill-rule="evenodd"' : ""}${pen}/>`);
    }
    return parts.join("");
  }

  // ---------- lines and connectors

  line(prst, pr, p, line, fx, at, ctx) {
    if (!line) return "";
    const colour = css(line.c, this.vars), bent = /^(bent|curved)Connector[2-5]$/.test(prst) || kid(pr, "a:custGeom");
    const headOf = (e) => (e && e.type !== "none" ? { sm: 2, med: 3, lg: 5 } : null), ends = { a: headOf(line.head), b: headOf(line.tail) };
    const hw = Math.max(line.w, 4);
    if (!bent) {
      // Straight: a bar from one end to the other, turned. An arrow's head is cut out of a taller bar, so it keeps its
      // size when the line is made longer.
      const inv = prst === "lineInv", f = p.fh !== (p.fv !== inv), len = Math.hypot(p.w, p.h), cx = p.x + p.w / 2, cy = p.y + p.h / 2;
      let ang = (Math.atan2(f ? -p.h : p.h, p.w) * 180) / Math.PI;
      if (p.fh) ang += 180;
      ang = (((ang + p.rot) % 360) + 360) % 360;
      // turned about its middle either way: a plain line reads the same from both ends
      if (!ends.a && !ends.b) ang = ((ang + 90) % 180) - 90;
      if (ang > 180) ang -= 360;
      const s = (h) => ({ position: "absolute", left: px(cx - len / 2), top: px(cy - h / 2), width: px(len), height: px(h), ...(Math.abs(ang) > 0.005 ? { transform: `rotate(${r2(ang)}deg)` } : {}) });
      const shadow = fx.shadow ? { filter: dropShadow(fx.shadow) } : {};
      if (!ends.a && !ends.b) {
        if (line.dash !== "solid") return `<div data-oa-shape="line"${label(at)} style="${styleText({ ...s(line.w), background: "none", "border-top": `${px(line.w)} ${line.dash} ${colour}`, ...shadow })}"></div>`;
        return `<div data-oa-shape="line"${label(at)} style="${styleText({ ...s(line.w), background: colour, ...shadow })}"></div>`;
      }
      const size = (e, k) => hw * ({ sm: 2, med: 3, lg: 5 }[e?.[k]] || 3), tall = Math.max(line.head ? size(line.head, "w") : 0, line.tail ? size(line.tail, "w") : 0), t = px(line.w / 2);
      const la = line.head ? size(line.head, "len") : 0, lb = line.tail ? size(line.tail, "len") : 0;
      const pts = [...(la ? [[px(la), `calc(50% + ${t})`], [px(la), "100%"], ["0", "50%"], [px(la), "0"], [px(la), `calc(50% - ${t})`]] : [["0", `calc(50% + ${t})`], ["0", `calc(50% - ${t})`]]),
        ...(lb ? [[`calc(100% - ${px(lb)})`, `calc(50% - ${t})`], [`calc(100% - ${px(lb)})`, "0"], ["100%", "50%"], [`calc(100% - ${px(lb)})`, "100%"], [`calc(100% - ${px(lb)})`, `calc(50% + ${t})`]] : [["100%", `calc(50% - ${t})`], ["100%", `calc(50% + ${t})`]])];
      return `<div data-oa-shape="arrow" data-oa-ends="${la ? (lb ? "both" : "start") : "end"}"${label(at)} style="${styleText({ ...s(tall), "--line": px(line.w), background: line.dash === "solid" ? colour : `repeating-linear-gradient(90deg, ${colour} 0 ${px(hw * 3)}, transparent ${px(hw * 3)} ${px(hw * 5)})`, "clip-path": `polygon(${pts.map((q) => q.join(" ")).join(", ")})`, ...shadow })}"></div>`;
    }
    const g = this.geometry(pr, p), d = g.paths?.map((x) => x.d) || [`M0 0L${r2(p.w)} ${r2(p.h)}`];
    const heads = [];
    const tip = (from, to, e) => { const a = Math.atan2(to[1] - from[1], to[0] - from[0]), l = hw * ({ sm: 2, med: 3, lg: 5 }[e.len] || 3), w = (hw * ({ sm: 2, med: 3, lg: 5 }[e.w] || 3)) / 2, at2 = (x, y) => `${r2(to[0] + x * Math.cos(a) - y * Math.sin(a))},${r2(to[1] + x * Math.sin(a) + y * Math.cos(a))}`; heads.push(`<path d="M${at2(0, 0)} L${at2(-l, w)} L${at2(-l, -w)} Z" fill="${colour}"/>`); };
    const pts = pointsOf(d[0]), apart = (a, list) => list.find((q) => Math.hypot(q[0] - a[0], q[1] - a[1]) > 0.5) || a;
    if (pts.length > 1) { if (line.head) tip(apart(pts[0], pts.slice(1)), pts[0], line.head); if (line.tail) { const z = pts[pts.length - 1]; tip(apart(z, pts.slice(0, -1).reverse()), z, line.tail); } }
    const turn = turnOf({ ...p, fh: false, fv: false });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${r2(Math.max(p.w, 1))} ${r2(Math.max(p.h, 1))}" preserveAspectRatio="none"${label(at)} style="${styleText({ position: "absolute", left: px(p.x), top: px(p.y), width: px(Math.max(p.w, 1)), height: px(Math.max(p.h, 1)), overflow: "visible", ...(turn ? { transform: turn } : {}) })}">${this.drawn(d.map((x) => ({ d: x, fill: "none", stroke: true })), { kind: "none" }, line)}${heads.join("")}</svg>`;
  }

  // ---------- tables, charts, diagrams and things from other programs

  frame(x, ctx, groups, at) {
    const b = boxOf(kid(x, "p:xfrm")), data = kid(x, "a:graphic", "a:graphicData"), p = b ? placed(b, groups, ctx.k) : null;
    if (!p || !data) return this.nowhere("table or chart", ctx);
    const tbl = kid(data, "a:tbl");
    if (tbl) return this.table(tbl, p, ctx);
    const chart = kid(data, "c:chart");
    if (chart) return this.chart(ctx.rels?.get(chart.a["r:id"])?.to, p, ctx, at);
    if (kid(data, "cx:chart")) { this.tell("a chart of PowerPoint's newer kinds (waterfall, treemap, funnel and the like) isn't drawn", ctx.n); return this.mark(`Chart${at.alt || at.name ? ` “${(at.alt || at.name).slice(0, 80)}”` : ""}: OpenRender can't draw this kind yet`, p, ctx.n, ctx); }
    const dgm = kid(data, "dgm:relIds");
    if (dgm && !ctx.inside) return this.diagram(dgm, p, ctx, groups, at);      // a diagram in a diagram could be itself
    const ole = within(data, "p:oleObj")[0], pic = ole && within(data, "p:pic")[0];
    if (pic) { this.tell(`a piece from another program${/^[\w. -]{1,60}$/.test(ole.a.progId || "") ? ` (${ole.a.progId})` : ""} is its picture now`, ctx.n); return this.picture(pic, ctx, [], at, null); }
    this.tell("a piece from another program isn't shown", ctx.n);
    return this.mark(`${(at.alt || at.name || "Something from another program").slice(0, 120)}: OpenRender can't show it`, p, ctx.n, ctx);
  }

  chart(part, p, ctx, at) {
    let c;
    try { const root = part && this.parts.xml(part); c = root ? chartOf(root, ctx.look) : { kind: "chart", why: "its part is missing from the file" }; } catch (e) { if (/more in it than fits/.test(e.message)) throw e; c = { kind: "chart", why: "it can't be read" }; }
    const named = c.title || at.alt || "", called = named ? ` “${named.slice(0, 80)}”` : "";
    if (c.why) {
      this.tell(`a ${c.kind} chart${called}`.replace("chart chart", "chart") + ` isn't drawn: ${c.why}`, ctx.n);
      return this.mark(`${c.kind[0].toUpperCase()}${c.kind.slice(1)} chart${called}: ${c.why}`.replace("Chart chart", "Chart"), p, ctx.n, ctx, c.table && JSON.stringify(c.table).length < 200000 ? ` data-oa-chart="${escAttr(JSON.stringify(c.table))}"` : "");
    }
    for (const n of c.notes) this.tell(`the chart${called}: ${n}`, ctx.n);
    const tx = this.vars.get("--ink") || "#000000", svg = chartPicture(c, { w: p.w, h: p.h, pt: this.pt, ink: tx, muted: css(colourIn({ c: [{ n: "a:schemeClr", a: { val: "tx1" }, c: [{ n: "a:lumMod", a: { val: "65000" }, c: [] }, { n: "a:lumOff", a: { val: "35000" }, c: [] }] }] }, ctx.look)), line: luma(colourIn({ c: [{ n: "a:schemeClr", a: { val: "bg1" }, c: [] }] }, ctx.look) || { r: 255, g: 255, b: 255 }) < 0.3 ? "#555b66" : "#d9dde5", font: `${this.fonts.minor}, Arial, sans-serif` });
    const keep = JSON.stringify({ ...c.chart, ...c.data, colours: c.colours.slice(0, 40) });
    return svg.replace(/^<svg ([^>]*?)width="[^"]*" height="[^"]*"/, (m, a) => `<svg ${a}role="img" aria-label="${escAttr(`${c.title || "Chart"}${at.alt ? `. ${at.alt}` : ""}`)}"${keep.length < 200000 ? ` data-oa-chart="${escAttr(keep)}"` : ""} style="${styleText({ position: "absolute", left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h) })}"`);
  }

  // SmartArt: PowerPoint keeps what it drew beside it.
  diagram(ids, p, ctx, groups, at) {
    const dataPart = ctx.rels?.get(ids.a["r:dm"])?.to, root = dataPart && this.parts.xml(dataPart), ext = within(root, "dsp:dataModelExt")[0] || within(kid(root, "dgm:extLst"), "dsp:dataModelExt")[0];
    const drawing = (ext && ctx.rels.get(ext.a.relId)?.to) || [...(ctx.rels?.values() || [])].find((r) => r.type === "diagramDrawing" && r.to)?.to;
    const tree = drawing && this.parts.xml(drawing), st = kid(tree, "dsp:spTree");
    if (st) {
      const g = { x: p.x / ctx.k, y: p.y / ctx.k, w: p.w / ctx.k, h: p.h / ctx.k, rot: 0, fh: false, fv: false, cx: 0, cy: 0, cw: p.w / ctx.k, ch: p.h / ctx.k };
      const inner = { ...ctx, inside: true, rels: this.parts.rels(drawing), layout: null, count: ctx.count }, out = this.tree(st, inner, [g]);
      ctx.count = inner.count;
      if (out.length) { this.tell("a SmartArt diagram is ordinary shapes now", ctx.n, this.said); return `<div data-oa-group style="${styleText({ position: "absolute", left: px(p.x), top: px(p.y), width: px(p.w), height: px(p.h) })}">\n${out.map((h) => shift(h, p)).join("\n")}\n</div>`; }
    }
    const words = within(root, "dgm:pt").map((q) => plainText(kid(q, "dgm:t"))).filter(Boolean).slice(0, 60);
    this.tell("a SmartArt diagram isn't drawn; its words are on the marked place", ctx.n);
    return this.mark(`Diagram${words.length ? `: ${words.join(" · ")}` : at.alt ? `: ${at.alt}` : ""}`, p, ctx.n, ctx);
  }

  tableStyles(part) {
    const out = new Map();
    let root = null;
    try { root = part && this.parts.xml(part); } catch {}
    for (const s of kids(root, "a:tblStyle").slice(0, 200)) out.set(String(s.a.styleId).toUpperCase(), s);
    return out;
  }
  table(tbl, p, ctx) {
    const pr = kid(tbl, "a:tblPr"), f = this.filler(ctx), opt = (k) => on(pr?.a[k]), id = String(kid(pr, "a:tableStyleId")?.t || "").trim().toUpperCase(), style = this.styles.get(id) || builtIn(id);
    const trs = kids(tbl, "a:tr"), gcs = kids(kid(tbl, "a:tblGrid"), "a:gridCol");
    if (trs.length > ROWS || gcs.length > COLS) this.tell(`a table is cut at ${trs.length > ROWS ? `${ROWS.toLocaleString("en-US")} rows` : ""}${trs.length > ROWS && gcs.length > COLS ? " and " : ""}${gcs.length > COLS ? `${COLS} columns` : ""}`, ctx.n);
    const cols = gcs.slice(0, COLS).map((c) => Math.max(0, num(c.a.w)) * ctx.k), rows = trs.slice(0, ROWS), all = cols.reduce((a, b) => a + b, 0) || p.w, n = cols.length;
    const back = kid(style, "a:tblBg"), ground = back ? fillOf(fillNode(kid(back, "a:fill") || back), f) : null;
    // the parts of a style a cell is in, the strongest last
    const partsOf = (r, c) => {
      const out = ["a:wholeTbl"], fr = opt("firstRow") ? 1 : 0, fc = opt("firstCol") ? 1 : 0;
      if (opt("bandRow") && !(fr && r === 0) && !(opt("lastRow") && r === rows.length - 1)) out.push((r - fr) % 2 ? "a:band2H" : "a:band1H");
      if (opt("bandCol") && !(fc && c === 0)) out.push((c - fc) % 2 ? "a:band2V" : "a:band1V");
      if (opt("lastCol") && c === n - 1) out.push("a:lastCol");
      if (fc && c === 0) out.push("a:firstCol");
      if (opt("lastRow") && r === rows.length - 1) out.push("a:lastRow");
      if (fr && r === 0) out.push("a:firstRow");
      return out.map((k) => kid(style, k)).filter(Boolean);
    };
    const SIDES = [["top", "a:lnT", "a:top", "a:insideH"], ["right", "a:lnR", "a:right", "a:insideV"], ["bottom", "a:lnB", "a:bottom", "a:insideH"], ["left", "a:lnL", "a:left", "a:insideV"]];
    const st = ctx.master.styles, html = [];
    rows.forEach((tr, r) => {
      const tds = [];
      const tcs = kids(tr, "a:tc");
      if (n && n < COLS && tcs.length > n || tcs.length > COLS && !n) this.tell("a table's row has more cells than the table has columns; the rest are left out", ctx.n);
      tcs.slice(0, n || COLS).forEach((tc, c) => {
        if (on(tc.a.hMerge) || on(tc.a.vMerge)) return;
        const span = clamp(Math.round(num(tc.a.gridSpan, 1)), 1, Math.max(1, n - c)), down = clamp(Math.round(num(tc.a.rowSpan, 1)), 1, rows.length - r), tcPr = kid(tc, "a:tcPr"), parts = partsOf(r, c);
        let fill = fillNode(tcPr) ? fillOf(fillNode(tcPr), f) : null;
        if (!fill) for (const q of parts) { const t = kid(q, "a:tcStyle"), node = fillNode(kid(t, "a:fill")), rf = kid(t, "a:fillRef"); if (node) fill = fillOf(node, f); else if (rf && num(rf.a.idx)) fill = fillOf(ctx.theme.fills[num(rf.a.idx) - 1], f, colourIn(rf, ctx.look)); }
        const said = { run: {} };
        for (const q of parts) { const t = kid(q, "a:tcTxStyle"); if (!t) continue; if (t.a.b != null && t.a.b !== "def") said.run.b = on(t.a.b); if (t.a.i != null && t.a.i !== "def") said.run.i = on(t.a.i); const k = t.c.find((y) => /Clr$/.test(y.n)); if (k) said.run.fill = { n: "a:solidFill", a: {}, c: [k], t: "" }; }
        const mar = [["marT", 45720], ["marR", 91440], ["marB", 45720], ["marL", 91440]].map(([k, d]) => Math.max(0, num(tcPr?.a[k], d)) * ctx.k);
        const t = textOf(kid(tc, "a:txBody"), [kid(st, "p:otherStyle"), this.defaults, said], { ...this.text, fonts: ctx.theme.fonts }, f, { tag: "p", cell: true, spend: (k) => this.spend(k), ours: this.ours, link: (h) => this.link(h, ctx) });
        const d = { padding: mar.map(px).join(" "), "vertical-align": tcPr?.a.anchor === "ctr" ? "middle" : tcPr?.a.anchor === "b" ? "bottom" : "top", background: fill && fill.kind !== "none" ? background(fill, this.vars) : "none" };
        for (const [side, own, edge, inner] of SIDES) {
          const ln = kid(tcPr, own), outer = { top: r === 0, right: c + span >= n, bottom: r + down >= rows.length, left: c === 0 }[side];
          let l = ln ? lineOf(ln, null, f) : null;
          if (!ln) for (const q of parts) {
            const b = kid(q, "a:tcStyle", "a:tcBdr"), head = q.n === "a:firstRow" || q.n === "a:lastRow", node = kid(b, outer || (head && (side === "top" || side === "bottom")) ? edge : inner);
            if (!node) continue;
            const lr = kid(node, "a:lnRef"), nl = kid(node, "a:ln");
            l = nl ? lineOf(nl, null, f) : lr && num(lr.a.idx) ? lineOf(null, ctx.theme.lines[num(lr.a.idx) - 1], f, colourIn(lr, ctx.look)) : null;
          }
          d[`border-${side}`] = l ? `${px(Math.max(1, l.w))} ${l.dash} ${css(l.c, this.vars)}` : "0";
        }
        if (d["border-top"] === "0" && d["border-right"] === "0" && d["border-left"] === "0" && d["border-bottom"] === "0") { for (const s of ["top", "right", "bottom", "left"]) delete d[`border-${s}`]; d.border = "0"; }
        const tag = opt("firstRow") && r === 0 ? "th" : "td", decls = t?.one ? { "font-weight": "400", "line-height": "1.2", "text-align": "left", ...d, ...t.decls } : { "font-weight": "400", "text-align": "left", ...d };
        tds.push(`<${tag}${span > 1 ? ` colspan="${span}"` : ""}${down > 1 ? ` rowspan="${down}"` : ""}${t && !t.one ? ' class="oa-cell"' : ""} style="${styleText(decls)}">${t?.inner || ""}</${tag}>`);
        this.spend(tds[tds.length - 1].length);
      });
      html.push(`    <tr style="height: ${px(Math.max(0, num(tr.a.h)) * ctx.k)}">${tds.join("")}</tr>`);
    });
    const d = { position: "absolute", left: px(p.x), top: px(p.y), width: px(all), "table-layout": "fixed", "border-collapse": "collapse", ...(ground && ground.kind !== "none" ? { background: background(ground, this.vars) } : {}), ...(on(pr?.a.rtl) ? { direction: "rtl" } : {}) };
    return `<table class="oa-table" style="${styleText(d)}">\n  ${cols.length ? `<colgroup>${cols.map((w) => `<col style="width: ${px(w)}">`).join("")}</colgroup>` : ""}\n  <tbody>\n${html.join("\n")}\n  </tbody>\n</table>`;
  }
}

// ---------- small things

const HINT = { title: "Title", ctrTitle: "Title", subTitle: "Subtitle", pic: "Image", tbl: "Table", chart: "Chart", media: "Video", dgm: "Diagram" };
const SAME = { ctrTitle: "title", title: "title", subTitle: "body", obj: "body", body: "body" };
const BOXY = new Set(["display", "flex-direction", "justify-content", "padding"]);
const pick = (o, fn) => Object.fromEntries(Object.entries(o).filter(([k]) => fn(k)));
const label = (at, t = null) => (at.alt && !t ? ` role="img" aria-label="${escAttr(at.alt)}"` : "");
const turnOf = (p) => [p.rot > 0.005 && p.rot < 359.995 ? `rotate(${r2(p.rot)}deg)` : "", p.fh || p.fv ? `scale(${p.fh ? -1 : 1}, ${p.fv ? -1 : 1})` : ""].filter(Boolean).join(" ") || null;
// A line is drawn half outside the box it is round.
function grow(s, p, w) { Object.assign(s, { left: px(p.x - w / 2), top: px(p.y - w / 2), width: px(p.w + w), height: px(p.h + w), "box-sizing": "border-box" }); }
// A thing's own place, from inside its group's box.
const shift = (html, p) => html.replace(/^(<[a-z][^>]*? style="[^"]*?)left: (-?[\d.]+)px; top: (-?[\d.]+)px/, (m, a, x, y) => `${a}left: ${px(Number(x) - p.x)}; top: ${px(Number(y) - p.y)}`);

// A path's commands, each with its numbers: [["M", 0, 0], ["L", 10, 0], ["Z"]]
const commands = (d) => [...d.matchAll(/([MLCQAZ])([^MLCQAZ]*)/g)].map((m) => [m[1], ...(m[2].match(/-?[\d.]+/g) || []).map(Number)]);
const pathText = (list) => list.map(([c, ...n]) => c + n.map(r2).join(" ")).join("");
// The points it goes through, curves by their ends and handles.
const pointsOf = (d) => commands(d).flatMap(([c, ...n]) => (c === "A" ? [[n[5], n[6]]] : Array.from({ length: n.length / 2 }, (_, i) => [n[i * 2], n[i * 2 + 1]])));
// One outline of straight lines as a polygon in shares of the box; null for a path with curves or several parts.
function polygon(d, w, h) {
  const list = commands(d);
  if (!w || !h || list.some(([c]) => /[CQA]/.test(c)) || list.filter(([c]) => c === "M").length !== 1) return null;
  const pts = pointsOf(d);
  if (pts.length < 3 || pts.length > 200) return null;
  if (pts.length > 3 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < 0.01) pts.pop();
  return `polygon(${pts.map(([x, y]) => `${r2((x / w) * 100)}% ${r2((y / h) * 100)}%`).join(", ")})`;
}
// A path seen in a mirror: every point the other way, every arc turning the other way.
function mirrored(d, w, h, fh, fv) {
  const at = (x, y) => [fh ? w - x : x, fv ? h - y : y];
  return pathText(commands(d).map(([c, ...n]) => (c === "A" ? [c, n[0], n[1], fh !== fv ? -n[2] : n[2], n[3], fh !== fv ? 1 - n[4] : n[4], ...at(n[5], n[6])] : [c, ...Array.from({ length: n.length / 2 }, (_, i) => at(n[i * 2], n[i * 2 + 1])).flat()])));
}

// A picture's width and height, or null.
const sizes = new WeakMap();
function pictureSize(b) {
  if (b && !sizes.has(b)) sizes.set(b, sizeIn(b));
  return b ? sizes.get(b) : null;
}
function sizeIn(b) {
  if (b.readUInt32BE(0) === 0x89504e47 && b.length > 24) return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  if (b.toString("latin1", 0, 3) === "GIF") return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
  for (let p = 2; b[0] === 0xff && p + 9 < b.length;) {
    if (b[p] !== 0xff) { p++; continue; }
    const m = b[p + 1];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(p + 5), w: b.readUInt16BE(p + 7) };
    p += 2 + Math.max(2, b.readUInt16BE(p + 2));
  }
  return null;
}

// Its dots per inch, 96 where it doesn't say.
function dotsIn(b) {
  if (b?.[0] === 0xff && b.length > 18 && b.toString("latin1", 6, 10) === "JFIF") { const u = b[13], d = b.readUInt16BE(14) * (u === 2 ? 2.54 : 1); if (u && d >= 30 && d <= 1200) return d; }
  return 96;
}

// The placeholders of a layout or a master: [{type, idx, sp, lst}]
function placeholders(root) {
  return within(kid(root, "p:cSld", "p:spTree"), "p:ph").length
    ? within(kid(root, "p:cSld", "p:spTree"), "p:sp").slice(0, 500).map((sp) => { const ph = kid(sp, "p:nvSpPr", "p:nvPr", "p:ph"); return ph ? { type: ph.a.type || "obj", idx: ph.a.idx, sp, lst: kid(sp, "p:txBody", "a:lstStyle") } : null; }).filter(Boolean)
    : [];
}

// PowerPoint's own table styles most files name without saying them: "Medium Style 2", in each accent, and the plain grid.
const MEDIUM2 = { "{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}": "accent1", "{21E4AEA4-8DFA-4A89-87EB-49C32662AFE0}": "accent2", "{F5AB1C69-6EDB-4FF4-983F-18BD219EF322}": "accent3", "{00A15C55-8517-42AA-B614-E9B94910E393}": "accent4", "{7DF18680-E054-41AD-8BC1-D1AEF772440D}": "accent5", "{93296810-A885-4BE3-A3E7-6D5BEEA58F35}": "accent6", "{073A0DAA-6AF3-43AB-8588-CEC1D06C72B9}": "dk1" };
const el = (n, a = {}, ...c) => ({ n, a, c, t: "" });
// A slide or a layout shows its master's shapes unless it says it doesn't (showMasterSp="0").
const showsMaster = (node) => node?.a.showMasterSp == null || on(node.a.showMasterSp);
const scheme = (v, ...c) => el("a:schemeClr", { val: v }, ...c), solid = (v, ...c) => el("a:solidFill", {}, scheme(v, ...c)), rule = (n, w, v) => el(n, {}, el("a:ln", { w }, solid(v)));
function builtIn(id) {
  const a = Object.hasOwn(MEDIUM2, id) ? MEDIUM2[id] : null;
  if (a) {
    const all = (w) => ["a:left", "a:right", "a:top", "a:bottom", "a:insideH", "a:insideV"].map((n) => rule(n, w, "lt1")), strong = (n, ...b) => el(n, {}, el("a:tcTxStyle", { b: "on" }, scheme("lt1")), el("a:tcStyle", {}, el("a:tcBdr", {}, ...b), el("a:fill", {}, solid(a))));
    const band = (n) => el(n, {}, el("a:tcStyle", {}, el("a:fill", {}, solid(a, el("a:tint", { val: "40000" })))));
    return el("a:tblStyle", {}, el("a:wholeTbl", {}, el("a:tcTxStyle", {}, scheme("dk1")), el("a:tcStyle", {}, el("a:tcBdr", {}, ...all("12700")), el("a:fill", {}, solid(a, el("a:tint", { val: "20000" }))))), band("a:band1H"), band("a:band1V"),
      strong("a:lastCol"), strong("a:firstCol"), strong("a:lastRow", rule("a:top", "38100", "lt1")), strong("a:firstRow", rule("a:bottom", "38100", "lt1")));
  }
  if (id === "{5940675A-B579-460E-94D1-54222C63F5DA}") return el("a:tblStyle", {}, el("a:wholeTbl", {}, el("a:tcTxStyle", {}, scheme("tx1")), el("a:tcStyle", {}, el("a:tcBdr", {}, ...["a:left", "a:right", "a:top", "a:bottom", "a:insideH", "a:insideV"].map((n) => rule(n, "12700", "tx1"))))));
  return null;
}

// A slide's whole file.
function page(body, bg) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<link rel="stylesheet" href="./theme.css">
<script src="./support.js"></script>
</head>
<body class="slide"${bg ? ` style="${styleText({ background: bg })}"` : ""}>
${body ? body.split("\n").map((l) => `  ${l}`).join("\n") + "\n" : ""}</body>
</html>
`;
}
