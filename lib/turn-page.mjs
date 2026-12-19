// A dashboard's page as a doc or slides (lib/turn-into.mjs). A dashboard is a program, so what it says is read off the
// page once its data is in: the server's own browser opens it, and viewer/dash-take.js in its frame answers with the
// words, figures, tables and drawings it shows, as plain data.
//
//   openPageTake({browser, origin, hold}) -> {take(id, {params, w}) -> {parts, left}}     waits for the browser
//   pageParts(taken, {title, to, svgFile(svg) -> src, picture(src) -> src | null}) -> {title, blocks, left}
//
// What only works on the page (pickers, hints like "Click a bar to see its orders") stays behind and is named in left. For
// slides a long table keeps its first rows (cut: how many there are in all, as the page says it), cards beside each other
// stay a set, and a list of terms is a point each; turn-deck.mjs lays them out.
//
// The frame's answer is a stranger's word: every block is checked and cut here, and a drawing is written anew from the
// tags and attributes allowed below.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StoreError } from "./store.mjs";
import { capture } from "./cdp.mjs";
import { launchArgs, logBrowserFailure, sweep } from "./thumbs.mjs";

export function openPageTake({ browser, origin, hold = async () => [] }) {
  const BASE = path.join(os.tmpdir(), "openrender-export");
  let running = 0;
  async function take(id, { params = {}, w = 900 } = {}) {
    if (!browser) throw new StoreError(501, "reading a dashboard's page needs Chrome or Chromium on this computer");
    if (running >= 2) throw new StoreError(429, "other dashboards are being read; try again in a moment");
    running++;
    const held = await hold();
    fs.mkdirSync(BASE, { recursive: true });
    const dir = fs.mkdtempSync(path.join(BASE, "t-")), profile = path.join(dir, "profile");
    try {
      const url = `${origin()}/a/${encodeURIComponent(id)}?embed=1&take=${encodeURIComponent(JSON.stringify(params || {}).slice(0, 4000))}`;
      const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
        "--disable-background-networking", "--disable-sync", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", `--user-data-dir=${profile}`];
      const html = String(await capture(browser, launchArgs(args, held), { url, width: w, height: 1000, budget: 12000, kind: "dom", until: "document.getElementById('oa-taken')", timeout: 60000 }));
      const m = /<script type="application\/json" id="oa-taken">([\s\S]*?)<\/script>/.exec(html);
      const got = m ? JSON.parse(m[1]) : null;
      if (!got?.page) throw Object.assign(new Error(got?.error || "the page didn't answer"), { said: "" });
      return got.page;
    } catch (e) {
      logBrowserFailure("reading a dashboard", e.said || "", e.message);
      throw e instanceof StoreError ? e : new StoreError(500, "the dashboard could not be read; try again");
    } finally {
      running--;
      sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
    }
  }
  return { take };
}

// ---------- drawings

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const TAGS = new Set(["svg", "g", "path", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan", "textPath", "title", "desc", "defs", "linearGradient", "radialGradient", "stop", "clipPath", "mask", "pattern", "marker", "symbol", "use"]);
const ATTRS = new Set(["x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "width", "height", "d", "points", "dx", "dy", "rotate", "transform", "viewBox", "preserveAspectRatio", "overflow", "offset", "gradientUnits", "gradientTransform", "clipPathUnits", "maskUnits", "patternUnits", "patternTransform", "clip-path", "mask", "id", "href", "markerWidth", "markerHeight", "refX", "refY", "orient", "marker-end", "marker-start", "textLength", "pathLength",
  "fill", "stroke", "stroke-width", "stroke-dasharray", "stroke-linecap", "stroke-linejoin", "fill-opacity", "stroke-opacity", "opacity", "font-size", "font-weight", "font-style", "font-family", "text-anchor", "dominant-baseline", "letter-spacing", "stop-color", "stop-opacity", "fill-rule", "mix-blend-mode",
  "paint-order", "stroke-dashoffset", "stroke-miterlimit", "vector-effect", "clip-rule", "visibility", "word-spacing", "writing-mode", "text-decoration", "alignment-baseline", "baseline-shift"]);
const FONT = "Public Sans, system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";

// A colour as the frame worked it out: rgb() in most cases, but any CSS colour with nothing else in it will do.
const COLOUR = /^(?:#[0-9a-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\([\w\d.,%/+\- ]{1,120}\))$/i;

const colourOf = (it) => (COLOUR.test(String(it?.color ?? "")) ? String(it.color) : "#8a96b0");

// The smallest and the largest words in a drawing, as tall as they stood on the page.
export function wordSizes(b) {
  const box = String(b.tree?.a?.viewBox || "").trim().split(/[\s,]+/).map(Number), k = box.length === 4 && box[2] > 0 && box[3] > 0 ? Math.min(b.w / box[2], b.h / box[3]) : 1;
  const all = [];
  const go = (x, size) => {
    if (!x || typeof x !== "object" || all.length > 5000) return;
    const own = parseFloat(x.a?.["font-size"]) || size;
    if (/^(text|tspan)$/.test(x.t) && (x.k || []).some((t) => typeof t === "string" && t.trim())) all.push(own * k);
    for (const c of Array.isArray(x.k) ? x.k : []) go(c, own);
  };
  go(b.tree, 16);
  return all.length ? { min: all.reduce((a, x) => Math.min(a, x)), max: all.reduce((a, x) => Math.max(a, x)) } : null;
}

// own: before every id, as two drawings on one slide may use the same ones.
export function svgOf(b, own, legend = null) {
  let n = 0;
  const go = (x) => {
    if (typeof x === "string") return esc(x);
    if (!x || typeof x !== "object" || !TAGS.has(x.t) || ++n > 25000) return "";
    let a = "";
    for (const [k, v0] of Object.entries(x.a || {})) {
      if (!ATTRS.has(k)) continue;
      let v = String(v0).slice(0, 200000);
      if (k === "id") v = own + v;
      else if (k === "href") { if (!/^#/.test(v)) continue; v = `#${own}${v.slice(1)}`; }
      else if (/url\(/i.test(v)) { const m = /^url\(\s*["']?[^"')#]*#([^"')]+)["']?\s*\)/.exec(v); if (!m) continue; v = `url(#${own}${m[1]})`; }
      a += ` ${k}="${esc(v)}"`;
    }
    return `<${x.t}${a}>${(x.k || []).map(go).join("")}</${x.t}>`;
  };
  const w = Math.max(1, Math.min(8000, Number(b.w) || 600)), h = Math.max(1, Math.min(8000, Number(b.h) || 300));
  // the colours' names over the drawing, as they stood on the page
  let keys = "", top = 0;
  if (legend?.length) {
    let x = 0, y = 12;
    for (const it of legend) {
      const text = String(it.text).slice(0, 60), wide = 20 + text.length * 6.7 + 16;
      if (x && x + wide > w) { x = 0; y += 20; }
      keys += `<rect x="${x}" y="${y - 10}" width="11" height="11" rx="3" fill="${esc(colourOf(it))}"></rect><text x="${x + 17}" y="${y}" font-size="12.5" fill="#5b6886">${esc(text)}</text>`;
      x += wide;
    }
    top = y + 14;
  }
  const a = b.tree?.a || {};
  const inner = go({ ...b.tree, t: "svg", a: { ...a, x: "0", y: String(top), overflow: "visible", width: String(w), height: String(h), viewBox: a.viewBox || `0 0 ${w} ${h}` } });
  const alt = String(b.alt || "").slice(0, 300);
  return { w, h: h + top, alt, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 0 ${w + 18} ${h + top}" width="${w + 18}" height="${h + top}" font-family="${FONT}">${keys}${inner}</svg>` };
}

// ---------- the page's blocks as a doc's, or a deck's

const txt = (inl) => (inl || []).map((r) => r.text).join("").replace(/\s+/g, " ").trim();
const clean = (inl) => (Array.isArray(inl) ? inl : []).slice(0, 400).map((r) => ({
  text: String(r?.text ?? "").slice(0, 20000), ...(r?.b ? { b: true } : {}), ...(r?.i ? { i: true } : {}), ...(r?.code ? { code: true } : {}), ...(/^https?:\/\//i.test(r?.link || "") ? { link: String(r.link).slice(0, 2000) } : {}),
})).filter((r) => r.text);


// Part of some runs, from letter a to letter z, their styles kept.
function slice(inl, a, z) {
  const out = [];
  let at = 0;
  for (const r of inl) {
    const t = r.text.slice(Math.max(0, a - at), Math.max(0, z - at));
    if (t) out.push({ ...r, text: t });
    at += r.text.length;
  }
  if (out.length) { out[0].text = out[0].text.trimStart(); out.at(-1).text = out.at(-1).text.trimEnd(); }
  return out.filter((r) => r.text);
}
// Where each sentence starts and ends.
function sentences(text) {
  const out = [];
  let from = 0;
  for (const m of text.matchAll(/[.!?]["”’)\]]*(?=\s|$)/g)) { const z = m.index + m[0].length; if (z < text.length && (/(?:^|\s)(?:e\.g|i\.e|etc|vs|approx|ca)\.$/i.test(text.slice(from, z)) || (/\sno\.$/i.test(text.slice(from, z)) && /^\s*\d/.test(text.slice(z))))) continue; out.push([from, z]); from = z; }
  if (text.slice(from).trim()) out.push([from, text.length]);
  return out;
}

// A sentence that tells what to do with the page ("Search to reach the others.", "Click a bar for its orders."): it says
// nothing where there's nothing to press. One that only starts with such a word ("Search traffic is up.", "Choose a
// supplier before March.") stays.
const HAND = "click|tap|hover|press|drag|scroll|swipe|search|filter|type|sort|zoom|toggle|expand", TAKE = "pick|select|choose", WITH = "use|change|switch|move|open|try";
const SMALL = "(?: (?:on|over|in|into|a|an|the|any|each|one|another|your|these|those|this|that|by|across|along|down|up|for|with|from))";
const PART = "(?:rows?|bars?|charts?|columns?|headers?|headings?|filters?|buttons?|menus?|legends?|lines?|points?|dots?|tabs?|cards?|map|sliders?|drop-?downs?|pickers?|fields?|search|box(?:es)?|checkbox(?:es)?|controls?|arrows?|links?|table)";
const SEE = "(?:see|show|reach|filter|find|narrow|compare|zoom|sort|read|view|highlight|reveal|expand|open|load|jump|explore)";
const HINT = new RegExp(`^(?:or |then |you can |please )?(?:(?:${HAND}|${TAKE}|${WITH})(?! (?:in|of)\\b)(?:${SMALL}{1,4}(?: [\\w-]+)? ${PART}| (?:above|below|here))\\b|(?:(?:${HAND})(?:,? or (?:${HAND}))*|(?:${TAKE})(?=${SMALL}))(?:${SMALL}{1,4}(?: [\\w-]+){0,3})? to ${SEE}\\b)`, "i");
export const isHint = (t) => HINT.test(String(t).trim());

// A number that counts: whole, its thousands apart or not ("1,400", "1.400", "1400"). NaN for "1.25".
const num = (t) => { const x = String(t).replace(/[.,'’\s]+$/, ""); return /^\d+$|^\d{1,3}(?:([.,'’\u00a0\u202f])(?:\d{2,3}\1)*\d{3})$/.test(x) ? Number(x.replace(/\D/g, "")) : NaN; };
const NUM = "\\d[\\d.,'’\\u00a0\\u202f]*";
// What after a number makes it another one ("1.25 million", "100%"), and the words that name no rows ("2026 so far").
const MORE = /^\s*(?:hundred|thousand|million|billion|duizend|miljoen|miljard|tausend|millionen|milliarden?|mln|mio|mrd|bn|[kmb])\b|^\s?[%‰]|^\p{L}/iu;
const SMALL_WORD = /^(?:so|to|till|until|up|by|in|on|at|for|from|with|without|and|or|as|per|that|which|who|we|is|are|was|were|has|have|had|sorted|ranked|ordered|compared|versus|vs|only|alone|ytd|tot|op|van|met|en|naar|zijn|die|dat|bis|nach|mit|und|von)$/i;
// What the page says about a table's rows: "The 25 biggest of 1,400 orders.", "Showing 1–25 of 1,400", "1,400 orders."
// {all, of}: how many there are in all, and what of. null when it says no more than the rows show. 1900 to 2100 without a
// comma is a year ("the top 20 orders of 2026"), unless rows are named after it ("of 2000 orders") or it ends "1-20 of".
export function totalIn(text, drawn) {
  const t = text.trim(), year = (x) => /^(?:19\d\d|20\d\d|2100)[.,]?$/.test(x);
  for (const m of t.matchAll(new RegExp(`(?:^|\\s)(?:all |the |about )*of (?:all |the |about )*(${NUM})(?: ([\\p{L}-]+(?: [\\p{L}-]+(?=[.,;:)]|$))?))?`, "giu"))) {
    const before = t.slice(0, m.index), all = num(m[1]), next = (m[2] || "").split(" ")[0];
    if (!(all >= drawn) || MORE.test(t.slice(m.index).replace(/^.*?\d[\d.,'’\u00a0\u202f]*/su, "")) || ![...before.matchAll(new RegExp(NUM, "g"))].some((x) => num(x[0]) === drawn)) continue;
    const named = next && !SMALL_WORD.test(next) && (/^(?:rows|items|records)$/i.test(next) || !/\d\s+(?:[\p{L}-]+ )*\p{L}+s$/u.test(before));
    if (year(m[1]) && !named && !/\d\s?[-–—]\s?\d+$/.test(before)) continue;
    return { all, of: m[2] || "rows" };
  }
  const lone = new RegExp(`^((?:all |the )*)(${NUM}) ([\\p{L}-]+(?: [\\p{L}-]+)?)( in all| in total)?[.:]?$`, "iu").exec(t);
  return lone && num(lone[2]) >= drawn && !MORE.test(` ${lone[3]}`) && (!SMALL_WORD.test(lone[3].split(" ")[0]) || /^in (?:all|total)$/i.test(lone[3])) && (!year(lone[2]) || lone[1] || lone[4]) ? { all: num(lone[2]), of: lone[3] } : null;
}

const HEAD = /^h[1-3]$/;
const SHOW = 10, WHOLE = 14;        // a table longer than WHOLE rows shows its first SHOW on a slide
const FIGURES = 60, PAIRS = 60, COLS = 40;        // the most of each that comes along; what is past it is named in left
// A table's rows apart: its names, its rows, its foot, and what its last line says about how many there are.
// "The first 1,000 of 1,234 rows" is no row; another line over all columns stays with the foot.
function rowsOf(b) {
  const rows = Array.isArray(b.rows) ? b.rows : [], text = b.note ? txt(clean(rows.at(-1)?.[0])) : "";
  const most = Math.max(0, Math.min(3, rows.length - 1)), feet = Math.min(most, Math.max(b.note ? 1 : 0, Math.floor(Number(b.foot)) || 0));
  const said = text ? totalIn(text, rows.length - 1 - feet) : null;
  return { rows, count: rows.length - 1 - feet, foot: feet ? rows.slice(rows.length - feet, said ? -1 : undefined) : [], said };
}
// Set to all there is ("All regions"), not to all but a part ("All except refunds").
const isAll = (v) => /^(?:all|alle|alles|any)(?![\p{L}\p{N}])/iu.test(v) && !/(?<!\p{L})(?:except|but|others?|without|minus|excl\.?|excluding|behalve|zonder|außer|ohne)(?!\p{L})/iu.test(v);

export function pageParts(page, { title, to, svgFile, picture }) {
  const left = (Array.isArray(page.left) ? page.left : []).slice(0, 40).map((t) => String(t).slice(0, 200)), out = [];
  const slides = to === "slides", MOST = 300;
  let nth = 0, hid = 0;

  // A legend belongs to the drawing after it, or else to the one before; one over a row of charts to the row.
  function keyed(bs) {
    const used = new Set(), got = [...bs];
    bs.forEach((b, i) => {
      if (b.type !== "legend") return;
      const drawn = (k) => got[k]?.type === "drawing" || (got[k]?.type === "set" && got[k].kind === "drawing");
      let j = [i + 1, i + 2, i + 3].find((k) => drawn(k) && !bs.slice(i + 1, k).some((y) => HEAD.test(y.type)));
      if (j == null) j = [i - 1, i - 2].find((k) => drawn(k) && !got[k].keys);
      if (j == null) return;
      got[j] = { ...got[j], keys: b.items.filter(Boolean).slice(0, 24) };
      used.add(i);
    });
    return got.filter((_, i) => !used.has(i));
  }

  // What a row of cards holds, when it's one thing in all of them: a chart each, a table each, or words (with a number
  // or a name each). null: they're no set, and follow each other.
  function kindOf(cards) {
    const kind = (bs) => {
      const heads = bs.filter((b) => HEAD.test(b.type)), rest = bs.filter((b) => !HEAD.test(b.type) && b.type !== "end");
      if (heads.length > 1 || (heads.length && !HEAD.test(bs[0].type)) || !rest.length) return null;
      const n = (t) => rest.filter((b) => b.type === t).length, few = rest.every((b) => ["p", "legend", "drawing", "image", "table"].includes(b.type)) && n("p") <= 2;
      const art = n("drawing") + rest.filter((b) => b.type === "image" && b.w && b.h).length, big = heads.length && Number(heads[0].type[1]) < 3;
      if (few && !big && art === 1 && !n("table") && !(n("image") && !art)) return "drawing";
      if (few && !big && n("table") === 1 && !art && !n("image")) return "table";
      if (rest.every((b) => ["p", "figures", "pairs", "bullet", "number"].includes(b.type)) && n("figures") <= 1 && rest.every((b) => b.type !== "figures" || b.items?.length === 1) && (heads.length || n("figures"))) return "text";
      return null;
    };
    const ks = new Set(cards.map(kind));
    return ks.size === 1 ? [...ks][0] : null;
  }
  // The blocks in order, every set that is none opened up into what it holds.
  function flat(blocks, depth = 0) {
    const got = [];
    for (const b of (Array.isArray(blocks) ? blocks : []).slice(0, 4000)) {
      if (!b || typeof b !== "object") continue;
      if (["legend", "figures"].includes(b.type) && !Array.isArray(b.items)) continue;
      if (b.type !== "set") { got.push(b); continue; }
      const cards = (Array.isArray(b.cards) ? b.cards : []).slice(0, 12).map((c) => (depth < 6 ? keyed(flat(c, depth + 1)) : [])).filter((c) => c.length);
      const kind = kindOf(cards);
      if (kind && (cards.length > 1 || kind === "text")) { got.push({ type: "set", kind, cards }); continue; }
      for (const c of cards) {
        const tops = c.filter((x) => HEAD.test(x.type)).map((x) => Number(x.type[1]));
        got.push(...c, ...(tops.length ? [{ type: "end", level: Math.min(...tops) }] : []));
      }
    }
    return got;
  }
  // How many rows there are, as the page says it near a long table; on a slide that line is said anew.
  function counted(bs) {
    if (!slides) return bs;
    const got = [...bs];
    bs.forEach((b, i) => {
      const drawn = b.type === "table" ? rowsOf(b).count : 0;
      if (drawn <= WHOLE) return;
      for (const j of [i - 1, i - 2, i + 1, i + 2]) {
        const p = got[j];
        if (p?.type !== "p" || (Math.abs(j - i) > 1 && got[(i + j) / 2]?.type !== "p")) continue;
        const text = p.inl.map((r) => r.text).join("");
        for (const [a, z] of sentences(text)) {
          const t = totalIn(text.slice(a, z), drawn);
          if (!t) continue;
          got[i] = { ...b, ...t };
          const inl = [...slice(p.inl, 0, a), ...(a && z < text.length ? [{ text: " " }] : []), ...slice(p.inl, z, text.length)];
          got[j] = { ...p, inl };
          return;
        }
      }
    });
    return got;
  }
  // Words without what tells how to work the page.
  function said(inl0) {
    const inl = clean(inl0), text = inl.map((r) => r.text).join(""), all = sentences(text), keep = all.filter(([a, z]) => !isHint(text.slice(a, z)));
    if (keep.length === all.length) return inl;
    for (const [a, z] of all) if (isHint(text.slice(a, z))) left.push(`what to do on the page (“${text.slice(a, z).trim().slice(0, 100)}”)`);
    return keep.flatMap(([a, z], i) => [...(i ? [{ text: " " }] : []), ...slice(inl, a, z)]);
  }
  // "Revenue: what was kept. Order value: units times price. ...": a list of terms, for a slide a point each.
  function terms(inl) {
    if (!slides) return null;
    const text = inl.map((r) => r.text).join(""), all = sentences(text), term = /^\s*\p{Lu}[^:.]{1,40}: \S/u;
    if (text.length > 1100 || all.length < 3 || all.length > 8 || all.filter(([a, z]) => term.test(text.slice(a, z))).length < Math.max(3, all.length * 0.6)) return null;
    return all.map(([a, z]) => { const one = slice(inl, a, z), t = one.map((r) => r.text).join(""), at = term.test(t) ? t.indexOf(":") + 1 : 0; return at ? [...slice(one, 0, at).map((r) => ({ ...r, b: true })), { text: " " }, ...slice(one, at, t.length)] : one; });
  }

  const turned = (blocks, base) => {
    const got = [];
    const bs = counted(keyed(flat(blocks).map((b) => (["p", "bullet", "number", "quote"].includes(b.type) ? { ...b, inl: said(b.inl) } : b))));
    // The headings that what comes next stands under, and the one it would seem to: after a card has ended, what follows
    // is under the heading of the section around it again, and that is said once more.
    const open = {};
    let last = null, closed = 0, pickers = [];
    const push = (b) => got.push({ indent: 0, ...b });
    const name = () => { const l = [3, 2, 1].find((k) => open[k]); return l ? open[l].text : base || ""; };
    const end = (level) => { for (let l = 3; l >= level; l--) { if (open[l] && open[l] === last) closed = l; delete open[l]; } };
    const place = (i) => {
      if (!closed) return;
      // (a line or two of words after a card needs no heading for itself)
      let much = false;
      for (let j = i; bs[j] && !HEAD.test(bs[j].type) && bs[j].type !== "end"; j++) if (!["p", "shown", "divider"].includes(bs[j].type)) { much = true; break; }
      if (!much) { if (!slides) { push({ type: "divider" }); last = null; closed = 0; } return; }
      const l = [3, 2, 1].find((k) => open[k]), over = l ? open[l] : null;
      if (slides) push({ type: l > 1 ? `h${l}` : "h2", inl: [{ text: over?.text || base }], again: true, of: over?.id || 0 });
      else if (l > 1) push({ type: `h${Math.max(l, closed)}`, inl: [{ text: over.text }], again: true });
      else push({ type: "divider" });
      last = over; closed = 0;
    };
    const flush = () => { if (pickers.length) { push({ type: "p", inl: [{ text: pickers.join(", "), i: true }] }); pickers = []; } };
    bs.forEach((b, i) => {
      if (b.type === "shown") {
        const [what, v] = String(b.text).split("\u0001");
        if (v && !isAll(v)) pickers.push(what && !v.toLowerCase().includes(what.toLowerCase()) ? `${what}: ${v}` : v);
        return;
      }
      if (b.type === "end") { end(Number(b.level) || 3); return; }
      if (b.type === "name") {
        if (!slides || !b.text) return;
        const h = { text: String(b.text).slice(0, 80), id: ++hid };
        end(2); open[2] = last = h; closed = 0;
        push({ type: "h2", inl: [{ text: h.text }], again: true, id: h.id });
        return;
      }
      if (HEAD.test(b.type)) {
        flush();
        const inl = clean(b.inl), level = Number(b.type[1]);
        if (!txt(inl)) return;
        for (let l = level; l <= 3; l++) delete open[l];
        open[level] = last = { text: txt(inl), id: ++hid };
        closed = 0;
        push({ type: b.type, inl, id: hid });
        return;
      }
      if (b.type === "set") {
        const tops = b.cards.flatMap((c) => c.filter((x) => HEAD.test(x.type)).map((x) => Number(x.type[1])));
        if (tops.length) end(Math.min(...tops));
        if (slides || !tops.length) place(i);
        flush();
        if (slides) { const s = { type: "set", kind: b.kind, ...(b.keys ? { keys: keysOf(b.keys) } : {}), cards: b.cards.map(cardOf) }; if (s.cards.some((c) => c.blocks.length)) push(s); return; }
        if (b.keys) push({ type: "p", inl: [{ text: b.keys.map((x) => String(x.text)).join(" · ") }] });
        // In a doc a card with a number is a bold line with its name and the number, and one with words or a chart has a heading.
        let heads = 0;
        for (const c of b.cards) {
          const d = cardOf(c), v = d.blocks[0]?.value ? d.blocks.shift() : null;
          if (v) push({ type: "p", inl: [{ text: d.title ? `${txt(d.title).replace(/:$/, "")}: ${txt(v.inl)}` : txt(v.inl), b: true }] });
          else if (d.title) { heads++; push({ type: `h${d.level}`, inl: d.title }); }
          got.push(...d.blocks.map(({ value, ...x }) => x));
        }
        if (heads) { closed = Math.min(3, ...tops); last = null; }
        return;
      }
      place(i);
      flush();
      turn(b, push, name());
    });
    flush();
    // A short line right over a chart or a table, with no stop after it, is its name: they stay together.
    if (slides) got.forEach((b, i) => { if (b.type === "p" && ["svg", "table", "image", "set"].includes(got[i + 1]?.type) && txt(b.inl).length < 90 && !/[.!?]$/.test(txt(b.inl))) b.names = true; });
    return got;
  };
  const keysOf = (items) => items.filter(Boolean).slice(0, 24).map((x) => ({ text: String(x.text || "").slice(0, 80), color: colourOf(x) }));

  // One card of a set: its name, and its blocks. A number's label is its name when it has no other.
  function cardOf(c) {
    const head = HEAD.test(c[0]?.type) ? c[0] : null, blocks = [];
    let title = head ? clean(head.inl) : null;
    if (title && !txt(title)) title = null;
    for (const b of c) {
      if (b === head || b.type === "end" || HEAD.test(b.type)) continue;
      if (b.type === "figures") {
        const x = figs(b.items)[0];
        if (!x) continue;
        const lines = x.sub ? x.sub.split("\n") : [];
        if (x.label) { if (title) lines.unshift(x.label); else title = [{ text: x.label }]; }
        blocks.push({ type: slides ? "value" : "p", indent: 0, value: true, inl: [{ text: x.value, b: true }] }, ...lines.map((t) => ({ type: "p", indent: 0, inl: [{ text: t }] })));
        continue;
      }
      const inl = b.inl ? said(b.inl) : null;
      turn(inl ? { ...b, inl } : b, (x) => blocks.push({ indent: 0, ...x }), title ? txt(title) : "");
    }
    return { title, level: head ? Number(head.type[1]) : 3, blocks };
  }
  const most = (n, max, what) => { if (n > max) left.push(`the last ${(n - max).toLocaleString("en-US")} of ${n.toLocaleString("en-US")} ${what}`); };
  const figs = (items) => (Array.isArray(items) ? items : []).filter(Boolean).slice(0, FIGURES).map((x) => ({ value: String(x.value || "").slice(0, 60), label: String(x.label || "").slice(0, 120), sub: String(x.sub || "").slice(0, 300).split("\n").filter((t) => !isHint(t)).join("\n") })).filter((x) => x.value);

  // One block as a doc's or a deck's.
  function turn(b, push, near) {
    if (["p", "bullet", "number", "quote"].includes(b.type)) {
      const inl = clean(b.inl);
      if (!txt(inl)) return;
      const many = b.type === "p" ? terms(inl) : null;
      if (many) for (const t of many) push({ type: "bullet", inl: t }); else push({ type: b.type, inl });
    } else if (b.type === "divider") push({ type: "divider" });
    else if (b.type === "code") push({ type: "code", lang: "", text: String(b.text || "").slice(0, 100000) });
    else if (b.type === "figures") {
      const items = figs(b.items);
      if (!items.length) return;
      most(b.items.filter(Boolean).length, FIGURES, "figures");
      if (slides) push({ type: "figures", items });
      else for (const x of items) push({ type: "bullet", inl: [{ text: x.label ? `${x.label.replace(/:$/, "")}: ` : "" }, { text: x.value, b: true }, { text: x.sub ? ` (${x.sub.replace(/\.$/, "").replace(/\n/g, "; ")})` : "" }].filter((r) => r.text) });
    } else if (b.type === "pairs") {
      const rows = (Array.isArray(b.rows) ? b.rows : []).filter(Array.isArray).slice(0, PAIRS).map(([k, v]) => [String(k || "").slice(0, 120), String(v || "").slice(0, 120)]).filter(([k, v]) => k || v);
      most(Array.isArray(b.rows) ? b.rows.filter(Array.isArray).length : 0, PAIRS, "names with a value");
      if (slides) { if (rows.length) push({ type: "pairs", rows }); } else for (const [k, v] of rows) push({ type: "bullet", inl: [{ text: k ? `${k.replace(/:$/, "")}${v ? ": " : ""}` : "" }, { text: v, b: true }].filter((r) => r.text) });
    } else if (b.type === "legend") {
      if (slides) push({ type: "legend", items: keysOf(b.items) }); else push({ type: "p", inl: [{ text: b.items.filter(Boolean).slice(0, 24).map((x) => String(x.text)).join(" · ") }] });
    } else if (b.type === "drawing") {
      const d = svgOf(b, `d${++nth}-`, b.keys), alt = d.alt || near || "Chart";
      push(slides ? { type: "svg", svg: d.svg, w: d.w, h: d.h, alt, ...(wordSizes(b) ? { words: wordSizes(b) } : {}) } : { type: "image", src: svgFile(d.svg), alt });
    } else if (b.type === "image") {
      const src = picture(String(b.src || "")), w = Number(b.w), h = Number(b.h);
      if (src) push({ type: "image", src, alt: String(b.alt || near).slice(0, 300), ...(slides && w > 0 && h > 0 ? { w, h } : {}) }); else left.push(`a picture${b.alt ? ` (${String(b.alt).slice(0, 80)})` : ""}`);
    } else if (b.type === "table") {
      const { rows: every, count, foot, said } = rowsOf(b);
      if (!every.length) return;
      const tidy = (r) => (Array.isArray(r) ? r : []).slice(0, COLS).map((c) => clean(c)), first = (n) => [...every.slice(0, n + 1), ...foot].map(tidy);
      const all = Math.max(count, Number(b.all) || said?.all || 0), of = /^[\p{L} -]{1,40}$/u.test(b.of || "") ? b.of : "rows", rows = count > MOST ? first(MOST) : every.map(tidy);
      most(every.reduce((n, r) => Math.max(n, Array.isArray(r) ? r.length : 0), 0), COLS, "columns of a table");
      const table = { type: "table", ...(Array.isArray(b.right) && b.right.some(Boolean) ? { aligns: rows[0].map((_, j) => (b.right[j] ? "right" : null)) } : {}) };
      if (slides) { push(count > WHOLE ? { ...table, rows: first(SHOW), cut: { all, drawn: count, of, name: near, ...(foot.length ? { foot: foot.length } : {}) } } : { ...table, rows }); return; }
      push({ ...table, rows });
      if (count > MOST) { push({ type: "p", inl: [{ text: `The first ${MOST} of ${all.toLocaleString("en-US")} rows.`, i: true }] }); left.push(`${(all - MOST).toLocaleString("en-US")} more rows${near ? ` of “${near.slice(0, 80)}”` : ""}`); }
    }
  }

  const parts = (page.parts || []).slice(0, 40).map((p) => ({ title: p.title ? String(p.title).slice(0, 120) : null, blocks: turned(p.blocks, p.title ? String(p.title).slice(0, 120) : title) }));
  const tabs = parts.filter((p) => p.title);
  const heads = parts.filter((p) => !p.title).flatMap((p) => p.blocks);
  const own = (b, type) => b.type === type && !b.again;
  let name = title, top = null;
  // the page's own title, when it is one and not a part's
  if (/^h[12]$/.test(heads[0]?.type) && !heads[0].again && (tabs.length || heads.filter((b) => own(b, heads[0].type)).length === 1)) { name = txt(heads[0].inl); top = heads[0].id; out.push({ ...heads[0], type: "h1" }, ...heads.slice(1)); }
  else out.push({ type: "h1", indent: 0, inl: [{ text: title }] }, ...heads.map((b) => (b.type === "h1" ? { ...b, type: "h2" } : b)));
  // A heading said again for the page itself, or a section's name, is as large as the page's other sections.
  const levels = out.slice(1).filter((b) => HEAD.test(b.type) && !b.again).map((b) => Number(b.type[1])), level = `h${levels.length ? Math.max(2, Math.min(...levels)) : 2}`;
  for (const b of out) if (b.again && slides && (b.id || !b.of || b.of === top)) { b.type = level; if (b.of === top && top) b.inl = [{ text: name }]; }
  // Tabs: a heading each, what is in them a level down. A tab's own first heading that says the same is left out.
  for (const p of tabs) {
    const same = (b) => { const a = txt(b.inl).toLowerCase(), t = p.title.toLowerCase(); return a && (t.includes(a) || a.includes(t)); };
    const first = p.blocks[0], alone = /^h[12]$/.test(first?.type || "") && !first.again && p.blocks.filter((b) => own(b, first.type)).length === 1;
    const mine = alone || (HEAD.test(first?.type || "") && !first.again && same(first));
    const head = [{ text: mine && !same(first) ? `${p.title}: ${txt(first.inl)}` : p.title }];
    out.push({ type: "h2", indent: 0, inl: head });
    for (const b of mine ? p.blocks.slice(1) : p.blocks) {
      if (slides && b.again && !b.id && (!b.of || (mine && b.of === first.id))) out.push({ ...b, type: "h2", inl: head });
      else out.push(/^h[12]$/.test(b.type) ? { ...b, type: "h3" } : b);
    }
  }
  for (const b of out) { delete b.id; delete b.of; if (!slides) delete b.again; }
  // A doc has its own title over the text: one that says the same again is left out.
  if (to === "doc" && name.trim().toLowerCase() === title.replace(/ \([a-z]+\)$/, "").trim().toLowerCase()) out.shift();
  return { title: name, blocks: out, left: [...new Set(left)] };
}
