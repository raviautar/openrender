// A whiteboard read as a text: what stands together, in the order a person reads it, as doc blocks (viewer/doc-md.js).
// Turn into (lib/turn-into.mjs) writes them as a doc, or makes slides of them (turn-deck.mjs). No files here.
//
//   boardParts(board, {title, to: "doc" | "slides", draw}) -> {parts: [{title, blocks}], left: [what isn't in them]}
//   draw.svg(ids, alt) -> an image block, for a doc; draw.src(path) -> a picture's address; draw.html(ids, opts), a slide
//
// What the board says is taken from how it's laid out:
//   - the biggest text at the top is the title, the texts right under it the lead;
//   - a section is a heading with what's in it, and so is a big or bold text above a cluster of items;
//   - items joined by arrows are a flow. In a doc a plain one (shapes and stickies with a few words, up to two dozen, no arrows back) is
//     a diagram, which can be edited there; any other is drawn as on the board, and written out as steps, along the
//     arrows (steps below);
//   - stickies and loose shapes are points, a table is a table, pen lines are a drawing;
//   - stickers count as votes on what they sit on;
//   - what a colour stands for, when the board says so ("Blue is Facilities, green is HR", a section of named, coloured
//     boxes called Legend, Teams or the like, or a row of small ones): in a doc it is written after the words of what has
//     that colour, unless they say it themselves.
// Colours nobody explains, cell colours and links to pages that aren't in the doc are named in left.
// On slides the words of the steps are in the notes: the drawing says them.

import { ordered, pageOfItem, FILLS } from "../viewer/board-ops.js";
import { boxOf, union } from "../viewer/board-geom.js";
import { plainRefs, REF, DELETED } from "../viewer/page-refs.js";
import { headings } from "../viewer/doc-md.js";
import { under } from "../viewer/votes.js";
import { drawable } from "./board-svg.mjs";

const run = (text, marks = {}) => ({ text, ...marks });
const para = (inl) => ({ type: "p", indent: 0, inl });
const head = (n, text) => ({ type: `h${n}`, indent: 0, inl: [run(text.replace(/\s+/g, (x) => (x.includes("\n") ? " " : x)))] });
const clip = (s, n = 60) => { const t = String(s).replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };
const right = (b) => b.x + b.w, bottom = (b) => b.y + b.h;
const gap = (a, b) => ({ x: Math.max(0, b.x - right(a), a.x - right(b)), y: Math.max(0, b.y - bottom(a), a.y - bottom(b)) });
const inside = (o, b) => { const w = Math.min(right(o), right(b)) - Math.max(o.x, b.x), h = Math.min(bottom(o), bottom(b)) - Math.max(o.y, b.y); return w > 0 && h > 0 && w * h >= 0.6 * Math.max(1, b.w * b.h); };
const STICKER = { "thumbs-up": "thumbs-up", heart: "heart", star: "star", check: "check", cross: "cross", question: "question mark", idea: "idea", me: "vote" };

// The everyday name of a colour: a fill's name, or the one nearest to a CSS colour. Null for white and none.
const HUES = [[15, "red"], [40, "orange"], [70, "yellow"], [170, "green"], [255, "blue"], [300, "purple"], [345, "pink"], [361, "red"]];
const COLOURS = "yellow|orange|pink|green|blue|purple|gr[ae]y|red";
export function colourName(v) {
  const hex = FILLS[v] || v, word = new RegExp(COLOURS, "i").exec(v || "");
  if (!FILLS[v] && word) return word[0].toLowerCase().replace("gray", "grey");
  let m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex || "");
  if (!m || hex === FILLS.white) return null;
  const [r, g, b] = (m[1].length === 3 ? [...m[1]].map((c) => c + c) : m[1].match(/../g)).map((c) => parseInt(c, 16)), hi = Math.max(r, g, b), lo = Math.min(r, g, b), d = hi - lo;
  if (d < 20) return hi > 245 ? null : "grey";
  const hue = (60 * (hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4)) % 360;
  return HUES.find(([to]) => hue < to)[1];
}
const cssOf = (v) => String(FILLS[v] || v || "").toLowerCase();
const fillName = (it) => (it.kind === "sticky" ? colourName(it.fill ?? "yellow") : it.kind === "shape" ? colourName(it.fill ?? "grey") : null);

// Whether words say themselves what their colour stands for: "Finance", "Finance: sign the lease", "Sign it (Finance)".
const tells = (own, w) => { const a = own.trim().toLowerCase(), b = w.toLowerCase(); return a === b || a.split("\n")[0] === b || a.includes(`(${b})`) || (a.startsWith(b) && /^\s*[:,–—-]/.test(a.slice(b.length))); };

// Small boxes side by side or under each other, each with its own colour and a short name: {id: [colour, name]}. They say
// what colours stand for when other things on the board have those colours, and they are small (80 px high at most) and
// three or more, or a text beside them names two of the colours or says Legend or the like.
function legendRow(board, say) {
  const all = Object.entries(board.items), page = (it) => pageOfItem(board, it), out = new Map(), names = new Map();
  const joined = new Set(all.flatMap(([, it]) => (it.kind === "connector" ? [it.from?.item, it.to?.item] : [])));
  const boxes = all.filter(([, it]) => (it.kind === "shape" || it.kind === "sticky") && it.w > 0 && it.h > 0);
  const coloured = new Map();       // colour -> how many things have it
  for (const [, it] of all) for (const c of [fillName(it), ...Object.values(it.kind === "table" ? it.fills || {} : {}).map(colourName)]) if (c) coloured.set(c, (coloured.get(c) || 0) + 1);
  const near = (a, b) => page(a) === page(b) && Math.abs(a.h - b.h) < 8 && Math.abs(a.w - b.w) < Math.max(a.w, b.w) && ((Math.abs(a.y - b.y) < 8 && gap(a, b).x <= 48) || (Math.abs(a.x - b.x) < 8 && gap(a, b).y <= 48));
  const pairs = [];
  // (By page and height, so a large board isn't compared with itself.)
  const alike = new Map();
  for (const e of boxes) for (const k of [0, 1]) { const at = `${page(e[1])} ${Math.floor(e[1].h / 8) + k}`; if (!alike.has(at)) alike.set(at, []); alike.get(at).push(e); }
  for (const l of alike.values()) if (l.length <= 400) l.forEach(([a, x], i) => { for (const [b, y] of l.slice(i + 1)) if (near(x, y)) pairs.push([a, b]); });
  for (const ids of groupsOf(boxes.map(([id]) => id), pairs)) {
    if (ids.length < 2 || ids.length > 10) continue;
    const its = ids.map((id) => board.items[id]), cs = its.map(fillName), words = its.map((it) => say(it.text));
    if (cs.some((c) => !c) || new Set(cs).size < cs.length || words.some((w) => !w || w.length > 24 || w.includes("\n") || w.split(" ").length > 3) || ids.some((id) => joined.has(id))) continue;
    if (!its.every((it) => Math.abs(it.y - its[0].y) < 8) && !its.every((it) => Math.abs(it.x - its[0].x) < 8)) continue;
    if (cs.filter((c) => coloured.get(c) > 1).length < cs.length / 2) continue;
    const whole = union(its);
    const said = all.some(([, t]) => t.kind === "text" && page(t) === page(its[0]) && gap(whole, boxOf(t)).x <= 60 && gap(whole, boxOf(t)).y <= 60 && (/\b(legend|key|colou?rs?)\b/i.test(say(t.text)) || new Set((say(t.text).match(new RegExp(`\\b(${COLOURS})\\b`, "gi")) || []).map((c) => c.toLowerCase().replace("gray", "grey")).filter((c) => cs.includes(c))).size > 1));
    if (!said && (cs.includes("grey") || ids.length < 3 || its.some((it) => it.h > 80))) continue;
    ids.forEach((id, i) => { out.set(id, [cs[i], words[i]]); names.set(cs[i], (names.get(cs[i]) || new Set()).add(words[i].toLowerCase())); });
  }
  // (A colour with one name here and another there says nothing.)
  for (const [id, [c]] of out) if (names.get(c).size > 1) out.delete(id);
  return out;
}

// What the board says its colours stand for: {means: colour -> words, from: the section that says it, or null, row: what
// legendRow found, fills: colour -> the very fill it has there, lane: (id) -> the name of the row an item stands in, or
// null}. The named boxes of that section are the names of rows when they
// stand under each other and most of what is coloured like one of them, in the sections beside it, stands level with it.
function legendOf(board, say) {
  const means = new Map(), fills = new Map(), all = Object.entries(board.items), row0 = legendRow(board, say);
  for (const [id, [c, w]] of row0) { means.set(c, w); fills.set(c, cssOf(board.items[id].fill)); }
  const says = new RegExp(`\\b(${COLOURS})\\b\\s*(?:=|:|\\bis\\b|\\bare\\b|\\bmeans?\\b|\\bstands for\\b|\\bfor\\b)\\s*([^,.;\\n]+?)(?=\\s+and\\s+(?:${COLOURS})\\b|[,.;\\n]|$)`, "gi");
  for (const [, it] of all) {
    const found = [...say(it.text || it.title).matchAll(says)].map((m) => [m[1].toLowerCase().replace("gray", "grey"), m[2].trim()]);
    if (new Set(found.map(([c]) => c)).size > 1) for (const [c, w] of found) if (!means.has(c)) means.set(c, w);
  }
  let from = null;
  for (const [id, it] of all) {
    if (it.kind !== "section" || !/\b(legend|key|colou?rs?|teams?|owners?|who|people|lanes?)\b/i.test(say(it.title))) continue;
    const named = all.filter(([, x]) => x.parent === id && fillName(x) && say(x.text) && say(x.text).split("\n")[0].length <= 40).map(([, x]) => [fillName(x), say(x.text).split("\n")[0]]);
    if (named.length < 2 || new Set(named.map(([c]) => c)).size !== named.length) continue;
    from = id;
    for (const [c, w] of named) if (!means.has(c)) means.set(c, w);
  }
  const under = from ? all.filter(([, x]) => x.parent === from && means.get(fillName(x)) === say(x.text).split("\n")[0]).map(([, x]) => ({ x: x.x, y: x.y, name: means.get(fillName(x)) })).sort((a, b) => a.y - b.y) : [];
  const rows = under.length > 1 && under.every((o, i) => Math.abs(o.x - under[0].x) < 40 && (!i || o.y > under[i - 1].y + 20)) ? under : [];
  const beside = (it) => { const a = board.items[from], b = board.items[it.parent]; return rows.length && it.parent !== from && b?.kind === "section" && pageOfItem(board, a) === pageOfItem(board, b) && Math.abs(a.y - b.y) < 40 && Math.abs(a.h - b.h) < 40 && (it.x >= a.x + a.w || it.x + it.w <= a.x); };
  const row = (it) => (beside(it) && it.y >= rows[0].y - 20 ? rows.filter((o) => o.y <= it.y + it.h / 2).pop()?.name ?? null : null);
  const tried = all.map(([, it]) => it).filter((it) => fillName(it) && beside(it) && rows.some((o) => o.name === means.get(fillName(it))));
  const holds = tried.length > 2 && tried.filter((it) => row(it) === means.get(fillName(it))).length >= 0.8 * tried.length;
  return { means, fills, from, row: row0, lane: (id) => (holds && fillName(board.items[id]) ? row(board.items[id]) : null) };
}

// The lines of one item run into one: a line that is its own ("Lead: Ada") starts a sentence.
const oneLine = (ls) => ls.reduce((a, l) => (a ? a + (/^(?:[\p{L} ]{1,24}:(?:\s|$)|[-•]\s)/u.test(l) && !/[.,:;!?]$/.test(a) ? ". " : " ") + l : l), "");

function groupsOf(keys, pairs) {
  const up = new Map(keys.map((k) => [k, k]));
  const root = (k) => { while (up.get(k) !== k) { up.set(k, up.get(up.get(k))); k = up.get(k); } return k; };
  for (const [a, b] of pairs) if (up.has(a) && up.has(b)) up.set(root(a), root(b));
  const out = new Map();
  for (const k of keys) { const r = root(k); if (!out.has(r)) out.set(r, []); out.get(r).push(k); }
  return [...out.values()];
}

// Left to right, then down: boxes that overlap in height for a good part stand in one row.
export function reading(ids, boxFor) {
  const list = ids.map((id) => ({ id, b: boxFor(id) })).sort((a, b) => a.b.y - b.b.y || a.b.x - b.b.x);
  const rows = [];
  for (const e of list) {
    const row = rows.find((r) => Math.min(r.y1, bottom(e.b)) - Math.max(r.y0, e.b.y) > 0.5 * Math.min(e.b.h, r.y1 - r.y0));
    if (row) { row.items.push(e); row.y1 = Math.max(row.y1, Math.min(bottom(e.b), row.y0 + (row.y1 - row.y0) * 1.5)); } else rows.push({ y0: e.b.y, y1: bottom(e.b), items: [e] });
  }
  return rows.sort((a, b) => a.y0 - b.y0).flatMap((r) => r.items.sort((a, b) => a.b.x - b.b.x).map((e) => e.id));
}

export function boardParts(board, { title, to = "doc", draw }) {
  const left = [];
  const list = board.pages;
  const pageName = (id) => board.pages.find((p) => p.id === id)?.name ?? null;
  const legend = to === "doc" ? legendOf(board, (s) => plainRefs(String(s ?? ""), pageName).trim()) : null;
  const unsaid = new Set();      // colours in use that nobody explains
  const withItems = list.filter((p) => Object.values(board.items).some((it) => pageOfItem(board, it) === p.id));
  const parts = withItems.map((p, i) => ({ title: p.name, ...readPage(p, withItems.length > 1, i) }));
  const bare = list.filter((p) => !withItems.includes(p));
  if (bare.length && withItems.length) left.push(`${bare.length === 1 ? `an empty page, “${clip(bare[0].name)}”` : `${bare.length} empty pages`}`);
  if (unsaid.size) left.push(`what the colours of stickies and shapes (${[...unsaid].join(", ")}) stand for: it is read from a text like “Blue is Facilities, green is HR”, or from a row of small boxes, each in one colour with its name in it`);
  const linked = new Set();      // the mentions of pages in the words that are links in the doc
  if (to === "doc") linkPages();
  const refs = to === "doc" ? Object.values(board.items).reduce((n, it) => n + [it.text, ...(it.rows || []).flat()].reduce((m, t) => m + [...String(t ?? "").matchAll(REF)].length, 0), 0) - linked.size : 0;
  if (refs) left.push(`${refs === 1 ? "a link" : `${refs} links`} to a page in the words: the page's name is there, without the link`);
  return { parts, left: [...new Set(left)] };

  // A card to a page and a mention of one go to that page's heading, or to its first one.
  function linkPages() {
    const all = parts.flatMap((p) => p.blocks), hs = headings(all);
    const at = new Map(parts.map((p, i) => [withItems[i].id, hs.find((h) => p.blocks.includes(all[h.index]))?.slug]));
    for (const b of all) for (const r of [...(Array.isArray(b.inl) ? b.inl : []), ...(b.rows || []).flat(2)]) {
      if (!("page" in r)) continue;
      if (at.get(r.page)) { r.link = `#${at.get(r.page)}`; if (r.ref) linked.add(r.ref); }
      else if (!r.ref) left.push(`the card that opens the page “${clip(pageName(r.page) || "deleted page")}”: that page isn't in the doc`);
      delete r.page;
      delete r.ref;
    }
  }

  // The mentions of pages in some words, as runs of their own that linkPages makes links of. lists: the runs those words
  // became; raw: the words as they are on the board; key: whose words.
  function mentions(lists, raw, key) {
    if (to !== "doc") return lists;
    const runs = lists.flat(), whole = runs.map((r) => r.text).join("");
    [...String(raw ?? "").matchAll(REF)].forEach((m, i) => {
      const name = pageName(m[3]) ?? DELETED, before = plainRefs(String(raw).slice(0, m.index), pageName);
      let at = -1;
      for (let n = before.split(name).length; n > 0; n--) { at = whole.indexOf(name, at + 1); if (at < 0) return; }
      for (const l of lists) for (let k = 0; k < l.length; at -= l[k++].text.length) {
        const r = l[k], end = at + name.length;
        if (at < 0 || end > r.text.length) continue;
        if (r.link || "page" in r) return;
        l.splice(k, 1, ...[{ ...r, text: r.text.slice(0, at) }, { ...r, text: name, page: m[3], ref: `${key} ${i}` }, { ...r, text: r.text.slice(end) }].filter((x) => x.text));
        return;
      }
    });
    return lists;
  }

  function readPage(page, many, nth) {
    const I = board.items;
    const ids = ordered(board).filter((id) => pageOfItem(board, I[id]) === page.id);
    const boxes = new Map(ids.filter((id) => I[id].kind !== "connector").map((id) => [id, boxOf(I[id], id)]));
    const box = (id) => boxes.get(id);
    const kind = (id) => I[id].kind;
    const name = (id) => board.pages.find((p) => p.id === id)?.name ?? null;
    const say = (s) => plainRefs(String(s ?? ""), name).replace(/(?<![ \t])[ \t]+$/gm, "").trim();
    const textOf = (id) => say(kind(id) === "section" ? I[id].title : I[id].text);
    const sections = ids.filter((id) => kind(id) === "section");

    // The section each thing is in: the one it belongs to, else the smallest that holds it.
    const sec = new Map();
    for (const [id, b] of boxes) {
      const p = I[id].parent;
      if (p && I[p]?.kind === "section" && boxes.has(p)) { sec.set(id, p); continue; }
      const own = sections.filter((s) => s !== id && inside(box(s), b) && (kind(id) !== "section" || box(s).w * box(s).h > b.w * b.h)).sort((a, z) => box(a).w * box(a).h - box(z).w * box(z).h)[0];
      if (own) sec.set(id, own);
    }
    // A summary or a note written right under a section, as wide as it or narrower and lined up with it, goes with it: a
    // section's own words often stand below its box. (Not a section, a heading or something that holds things itself.)
    const UNDER = 120;
    for (const [id, b] of boxes) {
      if (sec.has(id) || ["section", "connector", "sticker", "stroke"].includes(kind(id)) || I[id].parent) continue;
      if (kind(id) === "text" && (I[id].size || 16) >= 24) continue;
      const near = sections.filter((s) => {
        const o = box(s), over = Math.min(o.x + o.w, b.x + b.w) - Math.max(o.x, b.x);
        return b.y >= o.y + o.h - 4 && b.y - (o.y + o.h) <= UNDER && over >= b.w * 0.8;
      }).sort((a, z) => (b.y - box(a).y - box(a).h) - (b.y - box(z).y - box(z).h))[0];
      if (near) sec.set(id, near);
    }

    // Stickers are votes on what's under them.
    const votes = new Map();
    const stray = [];
    for (const id of ids) {
      if (kind(id) !== "sticker") continue;
      const on = under(box(id), boxes, kind);
      const what = STICKER[I[id].name] || String(I[id].name || "sticker").replace(/-/g, " ");
      if (!on) { stray.push(what); continue; }
      const v = votes.get(on) || {};
      v[what] = (v[what] || 0) + 1;
      votes.set(on, v);
    }
    const voted = (id) => { const v = votes.get(id); return v ? ` (${Object.entries(v).map(([k, n]) => `${n} ${k}${n > 1 ? "s" : ""}`).join(", ")})` : ""; };
    // Whose words each note is, where two people or more wrote on it; "You" (a person with no name) is never said.
    const writers = new Set(ids.map((id) => I[id].author).filter((a) => a && a !== "You"));

    // What its colour stands for, unless its own words or its section's title say that.
    const meaning = (id) => {
      const s = sec.get(id);
      if (!legend || (s && s === legend.from)) return "";
      if (legend.row.has(id)) return ` (${legend.row.get(id)[0]})`;
      const said = [...new Set([legend.lane(id), legend.means.get(fillName(I[id]))])].filter((w) => w && !tells(textOf(id), w) && !(s && textOf(s).toLowerCase() === w.toLowerCase()));
      return said.length ? ` (${said.join(", ")})` : "";
    };
    const besides = (id) => voted(id) + (kind(id) === "sticky" && writers.size > 1 && writers.has(I[id].author) ? ` (${I[id].author})` : "");

    const NAMED = { image: () => "a picture", table: () => "a table", video: () => "a video", pagecard: (it) => `the page “${name(it.target) || "deleted page"}”` };
    // An item's words: the first of several lines is its name.
    const wordsFor = (id, { whole = true } = {}) => {
      const it = I[id], lines = (textOf(id) || (kind(id) === "section" ? "a section" : NAMED[kind(id)]?.(it) || "")).split("\n").map((l) => l.trim()).filter(Boolean);
      const marks = it.link && /^(https?:|mailto:|tel:)/i.test(it.link) ? { link: it.link } : {};
      if (!whole) return [run(clip(lines[0] || "an empty shape"), marks)];
      const rest = oneLine(lines.slice(1));
      const out = !lines.length ? [] : rest && rest.length <= 6 && /[.\w)]$/.test(lines[0]) ? [run(`${lines[0]} (${rest})`, marks)]
        : lines.length === 1 || lines[0].length > 70 || rest.split(" ").length < 3 ? [run(oneLine(lines), marks)] : [run(lines[0], { b: true, ...marks }), run(/[.:!?]$/.test(lines[0]) ? ` ${rest}` : `: ${rest}`, marks)];
      mentions([out], I[id].text, id);
      const more = meaning(id) + besides(id);
      if (more && out.length) out.push(run(more, { i: true }));
      return out;
    };

    const used = new Set();
    const take = (id) => used.add(id);
    const isText = (id) => kind(id) === "text" && textOf(id);
    const sizeOf = (id) => I[id].size || 16;
    const isHead = (id) => isText(id) && textOf(id).length <= 120 && (sizeOf(id) >= 24 || (I[id].bold && textOf(id).length <= 60));

    // ---------- the title and the lines under it
    const blocks = [];
    let pageTitle = null;
    const things = [...boxes.keys()].filter((id) => kind(id) !== "sticker");
    const tops = things.filter((id) => isText(id) && !sec.has(id) && sizeOf(id) >= 24);
    const big = tops.sort((a, b) => sizeOf(b) - sizeOf(a) || box(a).y - box(b).y)[0];
    if (big && things.every((id) => id === big || box(id).y >= box(big).y - 30 || !sec.has(id) && kind(id) === "text" && sizeOf(id) < sizeOf(big) && gap(box(big), box(id)).x > 0) && textOf(big).length <= 140) {
      pageTitle = textOf(big).replace(/\s+/g, (x) => (x.includes("\n") ? " " : x));
      take(big);
    }
    // (A doc shows its own title over the text: a first heading that says it again is left out.)
    const plain = (t) => clip(t, 300).replace(/ \([a-z]+\)$/, "").toLowerCase();
    if (to === "slides" || (pageTitle ? nth > 0 || plain(pageTitle) !== plain(title) : many)) blocks.push(head(1, pageTitle || (many ? page.name : title)));
    if (pageTitle) {
      let last = box(big);
      const rest = reading(things.filter((id) => id !== big && !sec.has(id) && kind(id) !== "section"), box);
      for (const id of rest) {
        const b = box(id);
        if (!isText(id) || Math.abs(b.x - last.x) > 60 || b.y < bottom(last) - 12 || b.y - bottom(last) > 60 || sizeOf(id) > sizeOf(big)) continue;
        // (A line with items right under it heads those, not the page.)
        const under = things.filter((k) => k !== id && !isText(k) && kind(k) !== "section" && box(k).y >= bottom(b) - 4 && box(k).y - bottom(b) < 40 && gap(b, box(k)).x === 0);
        if (isHead(id) && sizeOf(id) < 28 && under.length) break;
        // (A list stays one: a plan under the title is its steps, not one line of them.)
        const lines = I[id].list === "bullet" || I[id].list === "number" ? textOf(id).split("\n").filter((l) => l.trim()) : [];
        if (lines.length > 1) mentions(lines.map((l) => [run(l.trim())]), I[id].text, id).forEach((inl) => blocks.push({ type: I[id].list, indent: 0, inl }));
        else blocks.push(para(wordsFor(id).map((r) => ({ ...r, b: undefined }))));
        take(id);
        last = b;
      }
    }

    // ---------- flows
    const conns = ids.filter((id) => kind(id) === "connector");
    const endOf = (e) => (e?.item != null && boxes.has(e.item) ? e.item : null);
    const edges = conns.map((id) => ({ id, from: endOf(I[id].from), to: endOf(I[id].to), label: say(I[id].label).replace(/\n/g, " "), head: I[id].head || "end" })).filter((e) => e.from && e.to && e.from !== e.to);
    const joined = [...new Set(edges.flatMap((e) => [e.from, e.to]))];
    const flows = groupsOf(joined, edges.map((e) => [e.from, e.to])).map((nodes) => {
      const set = new Set(nodes);
      const es = edges.filter((e) => set.has(e.from));
      const homes = new Set(nodes.map((n) => (kind(n) === "section" ? "" : sec.get(n) || "")));
      return { nodes, set, edges: es, home: homes.size === 1 && !homes.has("") ? [...homes][0] : null, b: union(nodes.map(box)) };
    });

    const reads = (fl, only = null) => steps(only ? fl.nodes.filter((n) => only.has(n)) : fl.nodes, only ? fl.edges.filter((e) => only.has(e.from) && only.has(e.to)) : fl.edges);
    // Text and drawing around a flow goes with it.
    const around = (fl, scope) => things.filter((id) => !used.has(id) && !fl.set.has(id) && !joined.includes(id) && kind(id) !== "section" && (sec.get(id) || null) === scope && drawable(I[id]) && !isHead(id) && kind(id) !== "sticky" && (() => { const g = gap(fl.b, box(id)); return g.x <= 40 && g.y <= (kind(id) === "text" ? 125 : 20); })());
    const looseConns = (b) => conns.filter((id) => !used.has(id) && !edges.some((e) => e.id === id) && [I[id].from, I[id].to].every((e) => { const p = endOf(e) ? box(e.item) : e && Number.isFinite(e.x) ? { x: e.x, y: e.y, w: 0, h: 0 } : null; return p && gap(b, p).x <= 60 && gap(b, p).y <= 60; }));

    // A flow along its arrows: where it starts (what no arrow goes to; in a ring, what is read first), what each leads to,
    // the arrows that go back, and everything in the order the arrows reach it. rank: after all that leads to it.
    function along(nodes, es) {
      const order = reading(nodes, box), outs = new Map(nodes.map((n) => [n, []])), entered = new Set(es.map((e) => e.to));
      for (const e of es) outs.get(e.from).push(e);
      for (const l of outs.values()) l.sort((a, b) => { const p = box(a.to), q = box(b.to); return p.y - q.y || p.x - q.x; });
      const back = new Set(), open = new Set(), seen = [], done = [], been = new Set();
      const walk = (n) => {
        been.add(n); seen.push(n); open.add(n);
        for (const e of outs.get(n)) if (open.has(e.to)) back.add(e); else if (!been.has(e.to)) walk(e.to);
        open.delete(n); done.push(n);
      };
      const starts = [...order.filter((n) => !entered.has(n)), ...order].filter((n) => !been.has(n) && (walk(n), true));
      return { starts, outs, back, order: seen, rank: new Map(done.reverse().map((n, i) => [n, i])) };
    }

    // Steps in words, along the arrows: a run of steps is a list, and where it splits each branch goes under the step it
    // leaves, after its label. Where the branches come together the list goes on after them, with all that follows from
    // there. An arrow to a step that is written elsewhere names it: → “Plan”. Lines without a direction, or with two, are each item with what it is joined to.
    function steps(nodes, es) {
      const { starts, outs, back, order, rank } = along(nodes, es), list = [];
      const line = (n, indent, label) => { const b = { type: "bullet", indent, inl: [...(label ? [run(label.replace(/:?$/, ":"), { i: true }), run(" ")] : []), ...(wordsFor(n).length ? wordsFor(n) : [run("an empty shape", { i: true })])] }; list.push(b); return b; };
      if (es.some((e) => e.head !== "end")) {
        for (const n of order) {
          line(n, 0, "");
          for (const e of outs.get(n)) list.push({ type: "bullet", indent: 1, inl: [...(e.label ? [run(e.label, { i: true }), run(" ")] : []), run(e.head === "both" ? "↔ " : e.head === "none" ? "– " : "→ "), ...wordsFor(e.to, { whole: false })] });
        }
        return list;
      }
      const written = new Set(), later = [], free = (n) => !written.has(n) && !later.some((l) => l.has(n));
      const goesTo = (e) => [...(e.label ? [run(e.label, { i: true }), run(" ")] : []), run(`→ “${wordsFor(e.to, { whole: false })[0].text}”`)];
      const reach = (n) => { const all = new Set([n]); for (const x of all) for (const e of outs.get(x)) if (!back.has(e) && free(e.to)) all.add(e.to); return all; };
      // Where branches come together: the first step all of them reach, or the one that is left when the others go elsewhere.
      const meet = (to) => {
        const ways = [...new Set(to)].filter(free);
        if (ways.length < 2) return to.length > 1 ? ways[0] ?? null : null;
        const [one, ...rest] = ways.map(reach);
        return [...one].filter((n) => rest.every((r) => r.has(n))).sort((a, b) => rank.get(a) - rank.get(b))[0] ?? null;
      };
      const write = (first, label, indent, top) => {
        const run1 = [];       // the lines of this run that stand under each other
        for (let n = first, l = label, more = true; more; ) {
          written.add(n);
          const lead = n === first && !top, b = line(n, lead || top ? indent : indent + 1, l), ways = outs.get(n);
          if (!lead) run1.push([n, b]);
          more = false;
          if (ways.length === 1 && free(ways[0].to)) { n = ways[0].to; l = ways[0].label; more = true; continue; }
          if (ways.length === 1) { b.inl.push(run(" "), ...goesTo(ways[0])); continue; }
          const on = lead ? null : meet(ways.map((e) => e.to));
          if (on) later.push(reach(on));
          for (const e of ways) if (free(e.to)) write(e.to, e.label, b.indent + 1, false); else list.push({ type: "bullet", indent: b.indent + 1, inl: goesTo(e) });
          if (on) { later.pop(); n = on; l = ""; more = true; }
        }
        if (run1.length > 1 && !run1.some(([n]) => /^\s*(\d+|[a-z])\s*[·.):-]/i.test(textOf(n)))) for (const [, b] of run1) b.type = "number";
      };
      if (starts.length === 1) write(starts[0], "", 0, true);
      else {
        const on = meet(starts);
        if (on) later.push(reach(on));
        for (const n of starts) if (free(n)) write(n, "", 0, false);
        if (on) { later.pop(); write(on, "", 0, true); }
      }
      return list;
    }
    const plainSteps = (bs) => bs.map((b) => `${"  ".repeat(b.indent)}- ${b.inl.map((r) => r.text).join("")}`).join("\n");

    // A flow as a diagram block: Mermaid, with the items' colours and the sections as boxes around them. Null when it
    // holds more than that can say.
    function diagram(fl, frames, idsIn) {
      const known = new Set([...fl.nodes, ...fl.edges.map((e) => e.id), ...frames]);
      if (to !== "doc" || fl.nodes.length > 24 || fl.edges.length > 40 || idsIn.some((id) => !known.has(id) && !isText(id))) return null;
      if (!fl.nodes.every((n) => ["shape", "sticky", "text"].includes(kind(n)) && textOf(n) && textOf(n).length <= 140 && !I[n].link) || frames.some((s) => frames.includes(sec.get(s)))) return null;
      // (Mermaid shows its own escapes as they are in some labels, so what it would read as its own is written another way.)
      const esc = (t) => t.replace(/"([^"]*)"/g, "“$1”").replace(/"/g, "”").replace(/`/g, "'").replace(/<(?=[\w/!?])([^<>]*)>/g, "‹$1›").replace(/<(?=[\w/!?])/g, "‹").replace(/([#&%\\])(?=[\w#%])/g, "$1\u2060");
      const words = (t) => t.split("\n").map((l) => l.trim()).filter(Boolean).map(esc).join("<br/>");
      // Arrows that go round, or cross a lot, were laid out with care on the board: that drawing says it better.
      const todo = new Set(fl.nodes), goes = fl.edges.filter((e) => e.head !== "none");
      for (let n; (n = [...todo].find((x) => !goes.some((e) => e.to === x && todo.has(e.from)))); ) todo.delete(n);
      if (todo.size || fl.edges.length > fl.nodes.length + 2 || fl.edges.some((e) => e.head === "both")) return null;
      const order = reading(fl.nodes, box), key = new Map(order.map((n, i) => [n, `n${i + 1}`]));
      const ROUND = ["(", ")"], SHAPED = { pill: ["([", "])"], ellipse: ["([", "])"], diamond: ["{", "}"], hexagon: ["{{", "}}"], parallelogram: ["[/", "/]"], cylinder: ["[(", ")]"], queue: ["[[", "]]"], cloud: ROUND, person: ROUND };
      const node = (n) => { const [a, b] = (kind(n) === "shape" && SHAPED[I[n].shape]) || ["[", "]"]; return `${key.get(n)}${a}"${words(textOf(n) + besides(n))}"${b}`; };
      // Across when the arrows run across and the row fits a page; else down.
      let dx = 0, dy = 0;
      for (const e of fl.edges) { const a = box(e.from), b = box(e.to); dx += Math.abs(b.x + b.w / 2 - a.x - a.w / 2); dy += Math.abs(b.y + b.h / 2 - a.y - a.h / 2); }
      const depth = new Map(order.map((n) => [n, 1]));
      for (let i = 0; i < order.length; i++) for (const e of goes) depth.set(e.to, Math.max(depth.get(e.to), depth.get(e.from) + 1));
      const out = [`flowchart ${dx > dy && Math.max(...depth.values()) <= 5 ? "LR" : "TD"}`];
      const free = order.filter((n) => !frames.includes(sec.get(n)));
      out.push(...free.map((n) => `  ${node(n)}`));
      frames.forEach((s, i) => out.push(`  subgraph s${i + 1}["${words(textOf(s)) || " "}"]`, ...order.filter((n) => sec.get(n) === s).map((n) => `    ${node(n)}`), "  end"));
      for (const e of fl.edges) out.push(`  ${key.get(e.from)} ${{ both: "<-->", none: "---" }[e.head] || "-->"}${e.label ? `|"${words(e.label)}"|` : ""} ${key.get(e.to)}`);
      for (const n of order) {
        const it = I[n], fill = FILLS[it.fill] || (/^#[0-9a-f]{6}$/i.test(it.fill || "") ? it.fill : kind(n) === "sticky" ? FILLS.yellow : null);
        if (fill && fill !== FILLS.white) out.push(`  style ${key.get(n)} fill:${fill},stroke:#9aa3b2,color:#1f2433`);
      }
      return { type: "diagram", indent: 0, text: out.join("\n") };
    }

    function drawing(idsIn, words, alt, plain = null) {
      if (plain) return [plain];
      const all = idsIn.filter((id) => drawable(I[id]));
      if (to === "doc") return [draw.svg(all, alt), ...words].filter(Boolean);
      const b = draw.html(all, { note: plainSteps(words.filter((w) => w.inl)) });
      return b ? [b] : words;
    }

    // What an arrow joins but no drawing can hold (a table, a page card, a video) comes whole under the flow, so its words
    // aren't lost with it.
    const undrawn = (nodes) => { const ids = nodes.filter((n) => !drawable(I[n])); return ids.length ? items(ids, 3) : []; };

    // ---------- what isn't joined by arrows, as points and paragraphs in reading order
    function items(list, level) {
      const out = [];
      const cards = [];
      const flush = () => {
        if (!cards.length) return;
        if (to === "slides") out.push({ type: "cards", items: cards.map((id) => ({ inl: wordsFor(id), fill: FILLS[I[id].fill] || (/^#[0-9a-f]{3,8}$/i.test(I[id].fill || "") ? I[id].fill : kind(id) === "sticky" ? FILLS.yellow : FILLS.grey) })) });
        else for (const id of cards) {
          const marks = I[id].list === "bullet" || I[id].list === "number" ? textOf(id).split("\n").filter((l) => l.trim()) : null;
          if (marks && marks.length > 1) mentions(marks.map((l) => [run(l.trim())]), I[id].text, id).forEach((inl) => out.push({ type: I[id].list, indent: 0, inl })); else out.push({ type: "bullet", indent: 0, inl: wordsFor(id) });
        }
        cards.length = 0;
      };
      const strokes = list.filter((id) => kind(id) === "stroke");
      const used = new Set(list.map((id) => fillName(I[id])).filter((c) => c && c !== "grey"));
      if (legend && used.size > 1) for (const c of used) if (!legend.means.has(c)) unsaid.add(c);
      for (const id of reading(list.filter((x) => kind(x) !== "stroke"), box)) {
        take(id);
        const it = I[id];
        if (it.kind === "sticky" || it.kind === "shape") { if (textOf(id)) cards.push(id); continue; }
        if (it.kind === "text" && !textOf(id)) continue;
        flush();
        if (it.kind === "text") {
          if (isHead(id)) out.push(head(level, textOf(id)));
          else if (it.list === "bullet" || it.list === "number") mentions(textOf(id).split("\n").filter((l) => l.trim()).map((l) => [run(l.trim())]), it.text, id).forEach((inl) => out.push({ type: it.list, indent: 0, inl }));
          else mentions(textOf(id).split(/\n\s*\n/).map((p) => [run(p.trim(), it.link && /^https?:/i.test(it.link) ? { link: it.link } : {})]), it.text, id).forEach((inl) => out.push(para(inl)));
          if (voted(id)) out.push(para([run(voted(id).trim(), { i: true })]));
        } else if (it.kind === "table") {
          const n = Math.max(1, ...it.rows.map((r) => r.length)), told = cellColours(id, n, out);
          out.push({ type: "table", indent: 0, rows: it.rows.map((r, y) => Array.from({ length: n }, (_, i) => (say(r[i]) ? [...mentions([[run(say(r[i]).replace(/\n/g, " "))]], r[i], `${id} ${y},${i}`)[0], ...(told.has(`${y},${i}`) ? [run(` (${told.get(`${y},${i}`)})`, { i: true })] : [])] : []))), ...(it.header === false ? { header: false } : {}), aligns: Array.from({ length: n }, (_, i) => ((it.heat || []).includes(i) ? "right" : null)) });
        } else if (it.kind === "image" || it.kind === "video") {
          const src = draw.src(it.src);
          if (src) out.push({ type: "image", indent: 0, src, alt: it.kind === "video" ? "video" : say(it.alt), video: it.kind === "video" }); else left.push(`a ${it.kind === "video" ? "video" : "picture"} whose file isn't there`);
        } else if (it.kind === "pagecard") out.push(to === "doc" ? para([run("See the page "), { text: name(it.target) || "deleted page", page: it.target }, run(".")]) : para([run(`See the page “${name(it.target) || "deleted page"}”.`)]));
        if (it.kind !== "text" && voted(id)) out.push(para([run(voted(id).trim(), { i: true })]));
      }
      flush();
      if (strokes.length) {
        strokes.forEach(take);
        const d = drawing(strokes, [], "Drawn by hand");
        out.push(...d);
      }
      return out;
    }

    // What the colours of a table's cells stand for: "row,column" -> words, once for a row of one colour and not where the
    // cell says it. Those with no meaning are in left, with the table named by its section's title, or the heading above it.
    function cellColours(id, n, above) {
      const it = I[id], out = new Map(), own = `the table “${clip(say(it.rows[0][0]) || "untitled", 30)}”`, s = sec.get(id);
      if (!legend) return out;
      const under = (s && textOf(s)) || above.findLast((b) => /^h[1-3]$/.test(b.type))?.inl.map((r) => r.text).join("");
      const alone = !s || ids.filter((k) => kind(k) === "table" && sec.get(k) === s).length === 1;
      const title = !under ? own : alone ? `the table under “${clip(under)}”` : `${own} under “${clip(under)}”`;
      let lost = 0;
      it.rows.forEach((r, y) => {
        const row = Array.from({ length: n }, (_, x) => (it.fills?.[`${y},${x}`] ? colourName(it.fills[`${y},${x}`]) : null)), whole = row[0] && row.every((c) => c === row[0]);
        row.forEach((c, x) => {
          if (!c || c === "grey") return;
          // (A table's red and green often say good and bad: one of a row of boxes counts for the very same colour.)
          const w = legend.fills.has(c) && legend.fills.get(c) !== cssOf(it.fills[`${y},${x}`]) ? null : legend.means.get(c);
          if (!w) lost++; else if ((!whole || x === 0) && !(whole ? r : [r[x]]).some((t) => tells(say(t), w))) out.set(`${y},${x}`, w);
        });
      });
      if (lost) left.push(`the colours of ${lost} cell${lost === 1 ? "" : "s"} in ${title}`);
      if (it.heat?.length) left.push(`the heat map shading in ${title}`);
      return out;
    }

    // A heading with nothing under it is a line of bold words.
    function noBareHeads(bs) {
      if (to !== "doc") return bs;
      for (let i = bs.length - 1; i >= 0; i--) {
        const l = /^h([23])$/.exec(bs[i].type)?.[1], next = /^h([1-6])$/.exec(bs[i + 1]?.type || "h0")?.[1];
        if (l && (i === bs.length - 1 || (next && next <= l))) bs[i] = para(bs[i].inl.map((r) => ({ ...r, b: true })));
      }
      return bs;
    }
    // A section's title and the one heading written at its top are one heading in a doc.
    function underHead(level, t, out) {
      const deep = out.filter((b) => b.type === `h${Math.min(level + 1, 3)}`);
      if (to === "doc" && level < 3 && deep.length === 1 && out[0] === deep[0]) {
        const own = deep[0].inl.map((r) => r.text).join("");
        if (t.length + own.length < 120) return [head(level, own.toLowerCase().includes(t.toLowerCase()) ? own : `${t.replace(/[\s:]+$/, "")}: ${own}`), ...out.slice(1)];
      }
      return [head(level, t), ...out];
    }

    // ---------- each section, each flow across sections, and each cluster of loose things, by where it starts
    const pieces = [], later = [];
    const addPiece = (b, make) => pieces.push({ b, make });

    for (const fl of flows.filter((f) => !f.home)) {
      const frames = sections.filter((s) => fl.nodes.some((n) => sec.get(n) === s || n === s));
      const named = frames.filter((s) => textOf(s));
      // Sections that each hold a part of the flow on its own are told one by one; else the flow is told as a whole.
      const own = (s) => new Set(fl.nodes.filter((n) => sec.get(n) === s));
      const apart = named.length >= 2 && named.every((s) => { const o = own(s); return o.size >= 2 && groupsOf([...o], fl.edges.filter((e) => o.has(e.from) && o.has(e.to)).map((e) => [e.from, e.to])).length === 1 && !fl.edges.some((e) => o.has(e.from) && !o.has(e.to)); });
      const also = [...around(fl, null), ...frames.flatMap((s) => around(fl, s).concat(things.filter((id) => sec.get(id) === s && !fl.set.has(id) && kind(id) === "text" && !joined.includes(id) && !isHead(id))))].filter((id, i, a) => a.indexOf(id) === i);
      const loose = looseConns(fl.b);
      const idsIn = [...frames, ...fl.nodes, ...fl.edges.map((e) => e.id), ...also, ...loose];
      const outer = also.filter((id) => !sec.get(id) || !apart);
      fl.nodes.forEach(take); fl.edges.forEach((e) => take(e.id)); loose.forEach(take); outer.forEach(take);
      frames.forEach((s) => { fl.framed = (fl.framed || new Set()).add(s); });
      const all = union([fl.b, ...frames.map(box)]);
      addPiece({ ...all, y: all.y - 0.5 }, () => {
        const out = [];
        const texts = reading(outer.filter((id) => isText(id)), box).map((id) => para(wordsFor(id)));
        const words = [];
        if (apart) {
          const free = new Set(fl.nodes.filter((n) => !named.includes(sec.get(n))));
          if (free.size) for (const n of along(fl.nodes, fl.edges).order.filter((x) => free.has(x))) {
            const to = fl.edges.filter((e) => e.from === n);
            words.push({ type: "bullet", indent: 0, inl: [...wordsFor(n)] });
            for (const e of to) words.push({ type: "bullet", indent: 1, inl: [...(e.label ? [run(e.label, { i: true }), run(" ")] : []), run("→ "), ...wordsFor(e.to, { whole: false }), ...(sec.get(e.to) && textOf(sec.get(e.to)) ? [run(`, under “${clip(textOf(sec.get(e.to)))}”`)] : [])] });
          }
        } else {
          words.push(...reads(fl));
          for (const s of named) words.push(para([run(clip(textOf(s), 100), { b: true }), run(` holds ${reading(fl.nodes.filter((n) => sec.get(n) === s), box).map((n) => `“${clip(textOf(n).split("\n")[0], 40)}”`).join(", ")}.`)]));
        }
        const plain = apart ? null : diagram(fl, frames, idsIn);
        const d = drawing(idsIn, [...words, ...texts], pageTitle || title, plain);
        out.push(...d, ...(plain ? texts : []), ...undrawn(apart ? fl.nodes.filter((n) => !named.includes(sec.get(n))) : fl.nodes));
        // Small print on a slide: the sections the flow runs through come again, larger.
        if (to === "slides" && !apart && d[0]?.smallest < 18) for (const s of named) {
          const o = own(s);
          if (o.size < 3) continue;
          const inner = [...o, ...fl.edges.filter((e) => o.has(e.from) && o.has(e.to)).map((e) => e.id), ...also.filter((id) => sec.get(id) === s)];
          later.push([head(2, textOf(s)), ...drawing(inner, reads(fl, o), textOf(s))]);
        }
        return out;
      });
      for (const s of frames) {
        if (!apart) continue;
        const o = own(s);
        const texts = things.filter((id) => sec.get(id) === s && also.includes(id));
        const rest = () => things.filter((id) => sec.get(id) === s && !used.has(id) && !joined.includes(id) && kind(id) !== "section");
        take(s);
        texts.forEach(take);
        addPiece(box(s), () => {
          const inner = [...o, ...fl.edges.filter((e) => o.has(e.from) && o.has(e.to)).map((e) => e.id), ...texts];
          const words = [...reads(fl, o), ...reading(texts.filter(isText), box).map((id) => para(wordsFor(id)))];
          // (A doc has the whole drawing above already; a slide of its own shows this part larger.)
          return [head(2, textOf(s)), ...(to === "slides" ? drawing(inner, words, textOf(s)) : words), ...undrawn([...o]), ...items(rest(), 3)];
        });
      }
    }

    for (const s of sections.filter((x) => !sec.has(x) || !sections.includes(sec.get(x)))) sectionPiece(s, 2);
    function sectionPiece(s, level) {
      if (used.has(s)) return;
      take(s);
      const mine = () => things.filter((id) => sec.get(id) === s && !used.has(id));
      const make = () => {
        const t = textOf(s), out = [];
        const lists = Math.min(level + 1, 3), loneItem = (id) => kind(id) !== "section";
        const told = flows.filter((f) => f.home === s).map((fl) => {
          const also = around(fl, s), loose = looseConns(fl.b);
          fl.nodes.forEach(take); fl.edges.forEach((e) => take(e.id)); also.forEach(take); loose.forEach(take);
          return { fl, also, loose };
        });
        // What stands above a flow (its heading) comes before it.
        if (told.length) out.push(...items(mine().filter((id) => loneItem(id) && bottom(box(id)) <= Math.min(...told.map((x) => x.fl.b.y)) + 8), lists));
        for (const { fl, also, loose } of told) {
          const idsIn = [...fl.nodes, ...fl.edges.map((e) => e.id), ...also, ...loose], plain = diagram(fl, [], idsIn);
          const texts = reading(also.filter(isText), box).map((id) => para(wordsFor(id)));
          out.push(...drawing(idsIn, [...reads(fl), ...texts], t || pageTitle || title, plain), ...(plain ? texts : []), ...undrawn(fl.nodes));
        }
        const kids = mine().filter((id) => kind(id) === "section");
        out.push(...items(mine().filter(loneItem), lists));
        for (const k of reading(kids, box)) { take(k); const inner = []; const was = pieces.length; used.delete(k); sectionPiece(k, Math.min(level + 1, 3)); for (const p of pieces.splice(was)) inner.push(...p.make()); out.push(...inner); }
        if (!out.length && (!t || flows.some((f) => f.framed?.has(s)))) return [];
        return t ? underHead(level, t, out.length ? out : [para([run("(empty)", { i: true })])]) : out;
      };
      // Claimed now, so no cluster takes them; made later, in order.
      addPiece(box(s), make);
    }

    const loose = things.filter((id) => !used.has(id) && !sec.has(id) && kind(id) !== "section" && !joined.includes(id));
    const near = [];
    for (let i = 0; i < loose.length; i++) for (let j = i + 1; j < loose.length; j++) {
      const a = loose[i], b = loose[j], g = gap(box(a), box(b));
      if ((I[a].group && I[a].group === I[b].group) || (g.x <= 48 && g.y <= 48)) near.push([a, b]);
    }
    for (const c of groupsOf(loose, near)) addPiece(union(c.map(box)), () => {
      // A cluster's heading comes first, whatever stands beside it.
      const order = reading(c, box), h = order.find((id) => isHead(id));
      if (!h || order[0] === h) return items(c, 2);
      take(h);
      return [head(2, textOf(h)), ...items(c.filter((id) => id !== h), 3)];
    });

    const key = new Map(pieces.map((p, i) => [String(i), p]));
    // What has no heading comes first, or it would read as part of the one before it.
    const made = reading([...key.keys()], (i) => key.get(i).b).map((k) => key.get(k).make());
    const headed = (bs) => /^h[1-3]$/.test(bs[0]?.type || "");
    blocks.push(...noBareHeads([...made.filter((bs) => !headed(bs)).flat(), ...made.filter(headed).flat(), ...later.flat()]));

    // ---------- what isn't there
    const gone = conns.filter((id) => !used.has(id) && !edges.some((e) => e.id === id));
    for (const id of gone) { const at = endOf(I[id].from) || endOf(I[id].to), l = say(I[id].label); left.push(`an arrow ${l ? `“${clip(l)}” ` : ""}${at ? `at “${clip(textOf(at).split("\n")[0] || "an empty shape", 40)}” ` : ""}that joins nothing at its other end`); }
    if (stray.length) left.push(`${stray.length === 1 ? `a ${stray[0]} sticker` : `${stray.length} stickers`} on no item`);
    return { blocks };
  }
}
