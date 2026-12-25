// OpenRender: the words in a PowerPoint shape, as a slide's own paragraphs. Used by lib/pptx-read.mjs. No dependencies.
//
// How a paragraph looks is said in up to eight places, each over the one before: the file's defaults, the master's text
// styles, the master's placeholder, the layout's, the shape's own list, the paragraph, the run. textOf() reads them in that
// order and writes one element per paragraph, with a class where the deck's theme has its look (title, body) and a style
// for the rest.

import { kid, kids } from "./xml-read.mjs";
import { escText, escAttr } from "../viewer/slide-layouts.js";
import { num, clamp, r2, px, on, listed, share, css, colourIn, fillNode, fillOf, background, fontName, fontStack, fontLine, effectsOf } from "./pptx-look.mjs";

export const styleText = (decls) => escAttr(Object.entries(decls).filter(([, v]) => v != null && v !== "").map(([k, v]) => `${k}: ${String(v).replace(/"/g, "'")}`).join("; "));

const ALIGN = { l: "left", ctr: "center", r: "right", just: "justify", justLow: "justify", dist: "justify", thaiDist: "justify" };
const MARK = { "•": "disc", "●": "disc", "": "square", "o": "circle", "○": "circle", "◦": "circle", "§": "square", "▪": "square", "■": "square", "·": "disc", "Ø": '"➢ "', "ü": '"✓ "', "v": '"❖ "', "q": '"❑ "', "è": '"➔ "', "à": '"➔ "' };
const NUMBERS = [[/^arabic/, "decimal"], [/^alphaLc/, "lower-alpha"], [/^alphaUc/, "upper-alpha"], [/^romanLc/, "lower-roman"], [/^romanUc/, "upper-roman"], [/^circleNum/, "decimal"]];

// What one a:pPr or a:lvlNpPr says of a paragraph, over what is known.
function paraInto(o, p) {
  if (!p) return;
  const a = p.a;
  if (a.algn) o.algn = a.algn;
  if (a.marL != null) o.marL = num(a.marL);
  if (a.marR != null) o.marR = num(a.marR);
  if (a.indent != null) o.indent = num(a.indent);
  if (a.rtl != null) o.rtl = on(a.rtl);
  const space = (n) => { const s = kid(p, n), pct = kid(s, "a:spcPct"), pts = kid(s, "a:spcPts"); return pct ? { pct: share(pct.a.val, 1) } : pts ? { pts: num(pts.a.val) / 100 } : null; };
  for (const [k, n] of [["ln", "a:lnSpc"], ["bef", "a:spcBef"], ["aft", "a:spcAft"]]) { const v = space(n); if (v) o[k] = v; }
  for (const b of p.c) {
    if (b.n === "a:buNone") o.bu = null;
    else if (b.n === "a:buChar") o.bu = { char: String(b.a.char || "•").slice(0, 20) };
    else if (b.n === "a:buAutoNum") o.bu = { num: String(b.a.type || "arabicPeriod"), start: clamp(Math.round(num(b.a.startAt, 1)), 1, 99999) };
    else if (b.n === "a:buBlip") o.bu = { char: "•", pic: true };
    else if (b.n === "a:buClr") o.buClr = b;
    else if (b.n === "a:buClrTx") o.buClr = null;
    else if (b.n === "a:buFont") o.buFont = String(b.a.typeface || "").slice(0, 200);
  }
}
// The same for an a:rPr, a:defRPr or a:endParaRPr.
function runInto(o, r) {
  if (!r) return;
  const a = r.a;
  if (a.sz != null) o.sz = clamp(num(a.sz, 1800) / 100, 1, 4000);
  if (a.b != null) o.b = on(a.b);
  if (a.i != null) o.i = on(a.i);
  if (a.u != null) o.u = a.u !== "none";
  if (a.strike != null) o.strike = a.strike !== "noStrike";
  if (a.cap != null) o.cap = a.cap;
  if (a.spc != null) o.spc = num(a.spc) / 100;
  if (a.baseline != null) o.base = share(a.baseline);
  const f = fillNode(r);
  if (f) o.fill = f;
  for (const x of r.c) {
    if (x.n === "a:latin" && x.a.typeface) o.font = x.a.typeface;
    else if (x.n === "a:ea" && x.a.typeface) o.ea = x.a.typeface;
    else if (x.n === "a:highlight") o.mark = x;
    else if (x.n === "a:ln") o.ln = x;
    else if (x.n === "a:effectLst") o.fx = x;
  }
}

// The style of level n (0 to 8) from a chain of lists (a:lstStyle, p:titleStyle, ...), the last one on top. {run} in it is
// what a shape's own style says of its words, at every level.
const cache = new WeakMap();
export function levelOf(chain, n) {
  const key = chain.find(Boolean);
  const box = key ? cache.get(key) || cache.set(key, []).get(key) : [];
  const hit = box.find((x) => x.n === n && x.chain.length === chain.length && x.chain.every((c, i) => c === chain[i]));
  if (hit) return hit;
  const para = {}, run = {};
  for (const list of chain) {
    if (!list) continue;
    if (list.run) { Object.assign(run, list.run); continue; }
    for (const name of ["a:defPPr", `a:lvl${n + 1}pPr`]) { const p = kid(list, name); paraInto(para, p); runInto(run, kid(p, "a:defRPr")); }
  }
  const out = { n, chain, para, run };
  if (box.push(out) > 64) box.shift();        // thousands of shapes, each with a style of its own, aren't looked through again
  return out;
}

// A run's look in pixels and CSS.  t: {k (pixels in a point), scale, look, vars, fonts}
function lookOf(r, t, ctx) {
  const asked = String(r.font || "+mn-lt");
  const font = fontName(/^\+mj/.test(asked) ? t.fonts.major : /^\+mn/.test(asked) ? t.fonts.minor : asked) || t.fonts.minor;
  t.used.add(font);
  let color = null, paint = null;
  if (r.fill) {
    const f = r.fill.n === "a:noFill" ? { kind: "none" } : fillOf(r.fill, ctx);
    if (f.kind === "solid") color = f.c;
    else if (f.kind === "grad") { paint = background(f, null); color = f.stops[0].c; }
    else if (f.kind === "hatch") color = f.fg;
    else if (f.kind === "none" && !f.lost) color = { r: 0, g: 0, b: 0, a: 0 };
  }
  const size = (r.sz || 18) * t.k * t.scale * (r.base ? 0.66 : 1);
  return { font, size: Number(r2(size)), b: !!r.b, i: !!r.i, u: !!r.u, s: !!r.strike, cap: r.cap === "all" || r.cap === "small" ? r.cap : "none", ls: r.spc ? Number(r2(r.spc * t.k)) : 0, color: color ? css(color, t.vars) : "var(--ink)", paint, base: r.base || 0,
    mark: r.mark ? css(colourIn(r.mark, ctx.look), t.vars) : null, line: r.ln && fillNode(r.ln)?.n === "a:solidFill" ? { w: num(r.ln.a.w, 9525) * ctx.k, c: css(colourIn(fillNode(r.ln), ctx.look)) } : null,
    shadow: r.fx ? effectsOf(r.fx, ctx).shadow : null };
}
const family = (f, t) => (f === t.fonts.minor ? "var(--font)" : f === t.fonts.major ? "var(--font-head)" : fontStack(f));

// What has to be said of a look where another is already so.
function differs(want, has, t) {
  const d = {};
  if (want.font !== has.font) d["font-family"] = family(want.font, t);
  if (want.size !== has.size) d["font-size"] = px(want.size);
  if (want.b !== has.b) d["font-weight"] = want.b ? "700" : "400";
  if (want.i !== has.i) d["font-style"] = want.i ? "italic" : "normal";
  if (want.ls !== has.ls) d["letter-spacing"] = want.ls ? px(want.ls) : "0";
  if (want.cap !== has.cap) { if (want.cap === "small") d["font-variant-caps"] = "small-caps"; else if (want.cap === "all") d["text-transform"] = "uppercase"; else { d["text-transform"] = "none"; d["font-variant-caps"] = "normal"; } }
  if (want.color !== has.color) d.color = want.color;
  const deco = [want.u ? "underline" : "", want.s ? "line-through" : ""].filter(Boolean).join(" ");
  if (want.u !== has.u || want.s !== has.s) d["text-decoration"] = deco || "none";
  if (want.mark !== has.mark) d["background-color"] = want.mark || "transparent";
  if (want.base && want.base !== has.base) { d["vertical-align"] = want.base > 0 ? "super" : "sub"; d["line-height"] = "0"; }
  if (want.paint && want.paint !== has.paint) { d.background = want.paint; d["-webkit-background-clip"] = "text"; d["background-clip"] = "text"; d["-webkit-text-fill-color"] = "transparent"; }
  if (want.line && !has.line) d["-webkit-text-stroke"] = `${px(want.line.w)} ${want.line.c}`;
  if (want.shadow && !has.shadow) d["text-shadow"] = `${px(want.shadow.x)} ${px(want.shadow.y)} ${px(clamp(want.shadow.blur, 0, 200))} ${css(want.shadow.c)}`;
  return d;
}
export const PLAIN = { b: false, i: false, u: false, s: false, cap: "none", ls: 0, color: "var(--ink)", paint: null, base: 0, mark: null, line: null, shadow: null };

// The look the deck's theme gives a text class: level 1 of a chain, as a rule's declarations and as what `differs` compares with.
export function classOf(chain, t, ctx) {
  const l = levelOf(chain, 0), look = { ...PLAIN, ...lookOf(l.run, t, ctx), mark: null, line: null, shadow: null, paint: null, base: 0 };
  const lh = lineHeight(l.para.ln, look, t);
  return { look, lh, decls: { "font-size": px(look.size), "font-weight": look.b ? "700" : "400", "font-style": look.i ? "italic" : "normal", "line-height": lh, "letter-spacing": look.ls ? px(look.ls) : "0", "text-transform": look.cap === "all" ? "uppercase" : "none", "font-family": family(look.font, t), color: look.color } };
}
// The same for one of our own text styles (viewer/slide-layouts.js), in a deck of ours coming back. Capitals are in its words already.
export function classOfStyle(s, t) {
  const ls = s.ls === "0" ? 0 : Number(r2((Math.round(parseFloat(s.ls) * s.size * 50) / 100) * t.k));
  return { look: { ...PLAIN, font: t.fonts.minor, size: s.size, b: s.weight >= 600, ls, color: s.id === "eyebrow" ? "var(--accent)" : /^(lead|caption)$/.test(s.id) ? "var(--ink-2)" : "var(--ink)" }, lh: r2(Number(s.lh)), decls: null };
}
function lineHeight(ln, look, t) {
  if (ln?.pts) return px(ln.pts * t.k);
  const size = look.base ? look.size / 0.66 : look.size;
  return r2(Math.max(0.5, (ln?.pct ?? 1) - t.tighter) * fontLine(look.font)) || String(size);
}

// The words of a shape. chain: its lists, the last one on top; first: what the shape's own style says (a run's fields).
// opt: {tag, cls, classes, pad: [t, r, b, l], anchor, fontScale, tighter, link(id, action) -> href | null, plainTop}
// -> null (no words), or {one: true, tag, cls, decls, inner} for a single paragraph, {one: false, decls, inner} for several.
export function textOf(body, chain, t0, ctx, opt = {}) {
  const ps = kids(body, "a:p");
  if (!ps.some((p) => p.c.some((r) => (r.n === "a:r" || r.n === "a:fld") && kid(r, "a:t")?.t))) return null;
  const t = { ...t0, scale: opt.fontScale || 1, tighter: opt.tighter || 0 };
  const lists = kid(body, "a:lstStyle") ? [...chain, kid(body, "a:lstStyle")] : chain;
  const out = [];
  const counts = [];      // the numbered run each level is in
  ps.forEach((p, pi) => {
    const pPr = kid(p, "a:pPr"), lvl = clamp(Math.round(num(pPr?.a.lvl)), 0, 8), base = levelOf(lists, lvl);
    const para = { ...base.para }, dflt = { ...base.run };
    paraInto(para, pPr);
    runInto(dflt, kid(pPr, "a:defRPr"));
    // runs, the ones alike joined
    const runs = [];
    let links = 0;
    for (const r of p.c) {
      if (r.n === "a:br") { const o = { ...dflt }; runInto(o, kid(r, "a:rPr")); runs.push({ br: true, look: lookOf(o, t, ctx) }); continue; }
      if (r.n !== "a:r" && r.n !== "a:fld") continue;
      const text = (kid(r, "a:t")?.t || "").replace(/[\r\n\u000b]+/g, " ");
      if (!text) continue;
      const o = { ...dflt }, rPr = kid(r, "a:rPr");
      const h = kid(rPr, "a:hlinkClick"), href = h ? opt.link?.(h) || null : null;
      if (href) { links++; o.fill = { n: "a:solidFill", a: {}, c: [{ n: "a:schemeClr", a: { val: "hlink" }, c: [], t: "" }], t: "" }; o.u = !opt.ours; }
      runInto(o, href && !opt.ours ? { ...rPr, c: rPr.c.filter((x) => x.n !== "a:solidFill") } : rPr);
      // a slide-number field stays one: the number the slide has wherever it goes (lib/http.mjs fills it in)
      const field = r.n === "a:fld" && r.a?.type === "slidenum" ? "slidenum" : null;
      const look = lookOf(o, t, ctx), was = runs[runs.length - 1], key = JSON.stringify(look) + (href || "") + (field ? "#field" : "");
      if (was && !was.br && was.key === key && !field) was.text += text; else { runs.push({ text, look, href, key, field }); opt.spend?.(text.length + key.length); }
    }
    if (runs.some((r) => !r.br)) while (runs.length > 1 && runs[runs.length - 1].br && runs[runs.length - 2].br) runs.pop();
    const end = { ...dflt };
    runInto(end, kid(p, "a:endParaRPr"));
    const weight = new Map();
    for (const r of runs) if (!r.br) weight.set(r.key, (weight.get(r.key) || 0) + r.text.length);
    const main = runs.filter((r) => !r.br).sort((a, b) => weight.get(b.key) - weight.get(a.key))[0];
    const look = main ? { ...main.look } : lookOf(end, t, ctx);
    const alone = runs.filter((r) => !r.br).every((r) => r.key === main?.key);
    if (!alone || main?.href) Object.assign(look, { paint: null, mark: null, base: 0, line: null, u: false, s: false }, main?.href && main.look.color ? { color: lookOf(dflt, t, ctx).color } : {});
    if (look.base) { look.size = Number(r2(look.size / 0.66)); }

    const cls = opt.classes && lvl === 0 && opt.cls && opt.classes[opt.cls] ? opt.cls : null, has = cls ? opt.classes[cls].look : { ...PLAIN, font: t.fonts.minor, size: 32 };
    const d = differs(look, has, t);
    delete d["vertical-align"];
    const lh = lineHeight(para.ln, look, t);
    if (!cls || opt.classes[cls].lh !== lh) d["line-height"] = lh;
    const al = listed(ALIGN, para.algn) || (para.rtl ? "right" : "left");
    if (al !== "left") d["text-align"] = al;
    if (para.rtl) d.direction = "rtl";
    const gap = (g) => (!g ? 0 : g.pts != null ? g.pts * t.k * t.scale : g.pct * look.size * fontLine(look.font));
    if (pi > 0 && gap(para.bef)) d["margin-top"] = px(gap(para.bef));
    if (pi < ps.length - 1 && gap(para.aft)) d["margin-bottom"] = px(gap(para.aft));

    const words = runs.map((r) => {
      if (r.br) return "<br>";
      const keep = /^\s|\s$| {2}|\t/.test(r.text);
      if (keep) d["white-space"] = "pre-wrap";
      const inner = escText(r.text), x = differs(r.look, look, t);
      if (r.href) { if (x.color === "var(--link)") delete x.color; return `<a href="${escAttr(r.href)}"${/^#/.test(r.href) ? "" : ' target="_blank" rel="noopener"'}${Object.keys(x).length ? ` style="${styleText(x)}"` : ""}>${inner}</a>`; }
      if (r.field) return `<span data-oa-field="${r.field}"${Object.keys(x).length ? ` style="${styleText(x)}"` : ""}>${inner}</span>`;
      return Object.keys(x).length ? `<span style="${styleText(x)}">${inner}</span>` : inner;
    }).join("") || "<br>";

    // the bullet: to the left of the words, where the file has it
    let bullet = false;
    const marL = (para.marL || 0) * ctx.k, hang = -(para.indent || 0) * ctx.k, side = para.rtl ? "right" : "left";
    if (para.marR) d[para.rtl ? "margin-left" : "margin-right"] = px(para.marR * ctx.k);
    if (para.bu && main) {
      bullet = true;
      const b = para.bu, size = look.size;
      const em = b.num ? 1.1 : 0.85, more = opt.ours ? size * 0.2 : Math.max(0, Math.min(hang, marL) - size * em);
      d[`margin-${side}`] = px(marL - more);
      d[`padding-${side}`] = px(more);
      if (b.num) {
        const type = NUMBERS.find(([re]) => re.test(b.num))?.[1] || "decimal";
        d["list-style-type"] = type;
        const c = counts[lvl];
        if (!c || c.num !== b.num || c.start !== b.start) { counts[lvl] = { num: b.num, start: b.start, n: b.start }; d["counter-set"] = `list-item ${b.start}`; }
        else { c.n++; if (c.gap) { d["counter-set"] = `list-item ${c.n}`; c.gap = false; } }
        counts.length = lvl + 1;
        counts.forEach((x, i) => { if (x && i !== lvl) x.gap = true; });
      } else {
        const wing = /wingdings|symbol/i.test(String(para.buFont || "")), ch = [...b.char][0] || "•";
        const m = Object.hasOwn(MARK, ch) && (wing || !/[a-zàèØü§]/i.test(ch) || ch === "o" && /courier/i.test(String(para.buFont || ""))) ? MARK[ch] : null;
        const one = m || (wing ? "disc" : `"${[...b.char].filter((x) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(x) && !/["'\\<>&;{}]/.test(x)).slice(0, 3).join("") || "•"} "`);
        if (one !== "disc") d["list-style-type"] = one;
        for (const x of counts) if (x) x.gap = true;
      }
      // in its own colour, else the first words'
      const c = para.buClr ? colourIn(para.buClr, ctx.look) : null, want = c ? css(c, t.vars) : runs.find((r) => !r.br).look.color;
      if (want !== look.color) d["--bullet"] = want;
    } else {
      if (marL) d[`margin-${side}`] = px(marL);
      if (hang) d["text-indent"] = px(-hang);
      if (main) counts.length = Math.min(counts.length, lvl);
    }
    opt.spend?.(100);
    out.push({ d, cls: [cls, bullet ? "oa-bullet" : null].filter(Boolean).join(" "), words, spans: runs.some((r) => r.href) || !alone, links });
  });
  const tag = opt.tag || "p", middle = opt.anchor === "ctr" ? "center" : opt.anchor === "b" ? "flex-end" : null;
  const pad = (opt.pad || [0, 0, 0, 0]).map((v) => Math.max(0, v));
  const box = pad.some((v) => v > 0.005) ? { padding: pad.map(px).join(" ") } : {};
  const wide = opt.wrap === false ? { "white-space": "nowrap" } : {};
  if (out.length === 1 && !(middle && out[0].spans) && !(out[0].cls.includes("oa-bullet") && (middle || box.padding || opt.cell))) {
    const o = out[0];
    if (wide["white-space"] && o.d["white-space"]) wide["white-space"] = "pre";
    return { one: true, tag, cls: o.cls, decls: { ...(middle ? { display: "flex", "flex-direction": "column", "justify-content": middle } : {}), ...box, ...o.d, ...wide }, inner: o.words };
  }
  const inner = out.map((o) => `<${tag}${o.cls ? ` class="${o.cls}"` : ""}${Object.keys(o.d).length ? ` style="${styleText(o.d)}"` : ""}>${o.words}</${tag}>`).join("\n    ");
  return { one: false, decls: { ...(middle ? { display: "flex", "flex-direction": "column", "justify-content": middle } : {}), ...box, ...wide }, inner };
}
// The words alone, a line per paragraph (notes, and what a thing that can't be drawn says).
export const plainText = (body) => kids(body, "a:p").map((p) => p.c.map((r) => (r.n === "a:br" ? "\n" : r.n === "a:r" || r.n === "a:fld" ? kid(r, "a:t")?.t || "" : "")).join("")).join("\n").replace(/\u000b/g, "\n").replace(/(?<![ \t])[ \t]+\n/g, "\n").trim();
