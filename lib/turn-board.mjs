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
//     a diagram, which can be edited there; any other is drawn as on the board, and written out as steps (branches under
//     what they leave, with the arrow's label; a board whose arrows go round, as each item with where it leads);
//   - stickies and loose shapes are points, a table is a table, pen lines are a drawing;
//   - stickers count as votes on what they sit on;
//   - what a colour stands for, when the board says so ("Blue is Facilities, green is HR", or a section of named,
//     coloured boxes called Legend, Teams or the like): in a doc it is written after the words of what has that colour.
// Colours nobody explains, cell colours and cards to pages that aren't in the doc are named in left.
// On slides the words of the steps are in the notes: the drawing says them.

import { ordered, pageOfItem, FILLS } from "../viewer/board-ops.js";
import { boxOf, union } from "../viewer/board-geom.js";
import { plainRefs, REF } from "../viewer/page-refs.js";
import { headings } from "../viewer/doc-md.js";
import { drawable } from "./board-svg.mjs";

const run = (text, marks = {}) => ({ text, ...marks });
const para = (inl) => ({ type: "p", indent: 0, inl });
const head = (n, text) => ({ type: `h${n}`, indent: 0, inl: [run(text.replace(/\s*\n\s*/g, " "))] });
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
const fillName = (it) => (it.kind === "sticky" ? colourName(it.fill ?? "yellow") : it.kind === "shape" ? colourName(it.fill ?? "grey") : null);

// What the board says its colours stand for: {means: colour -> words, from: the section that says it, or null, lane:
// (id) -> the name of the row an item stands in, or null}. The named boxes of that section are the names of rows when they
// stand under each other and most of what is coloured like one of them, in the sections beside it, stands level with it.
function legendOf(board, say) {
  const means = new Map(), all = Object.entries(board.items);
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
  return { means, from, lane: (id) => (holds && fillName(board.items[id]) ? row(board.items[id]) : null) };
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
  const parts = withItems.map((p) => ({ title: p.name, ...readPage(p, withItems.length > 1) }));
  const bare = list.filter((p) => !withItems.includes(p));
  if (bare.length && withItems.length) left.push(`${bare.length === 1 ? `an empty page, “${clip(bare[0].name)}”` : `${bare.length} empty pages`}`);
  if (unsaid.size) left.push(`the colours of stickies and shapes (${[...unsaid].join(", ")}): the board doesn't say what they stand for`);
  const refs = to === "doc" ? Object.values(board.items).reduce((n, it) => n + [it.text, ...(it.rows || []).flat()].reduce((m, t) => m + [...String(t ?? "").matchAll(REF)].length, 0), 0) : 0;
  if (refs) left.push(`${refs === 1 ? "a link" : `${refs} links`} to a page in the words: the page's name is there, without the link`);
  if (to === "doc") linkPages();
  return { parts, left: [...new Set(left)] };

  // A card to a page goes to that page's heading.
  function linkPages() {
    const hs = headings(parts.flatMap((p) => p.blocks)), all = parts.flatMap((p) => p.blocks);
    const at = new Map(parts.map((p, i) => [withItems[i].id, hs.find((h) => all[h.index] === p.blocks[0] && h.level === 1)?.slug]));
    for (const b of all) for (const r of Array.isArray(b.inl) ? b.inl : []) {
      if (!("page" in r)) continue;
      if (at.get(r.page)) r.link = `#${at.get(r.page)}`;
      else left.push(`the card that opens the page “${clip(pageName(r.page) || "deleted page")}”: that page isn't in the doc`);
      delete r.page;
    }
  }

  function readPage(page, many) {
    const I = board.items;
    const ids = ordered(board).filter((id) => pageOfItem(board, I[id]) === page.id);
    const boxes = new Map(ids.filter((id) => I[id].kind !== "connector").map((id) => [id, boxOf(I[id], id)]));
    const box = (id) => boxes.get(id);
    const kind = (id) => I[id].kind;
    const name = (id) => board.pages.find((p) => p.id === id)?.name ?? null;
    const say = (s) => plainRefs(String(s ?? ""), name).replace(/[ \t]+$/gm, "").trim();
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

    // Stickers are votes on what's under them.
    const votes = new Map();
    const stray = [];
    for (const id of ids) {
      if (kind(id) !== "sticker") continue;
      const b = box(id), c = { x: b.x + b.w / 2, y: b.y + b.h / 2 };
      const on = [...boxes].filter(([k, o]) => !["sticker", "stroke", "section"].includes(kind(k)) && c.x >= o.x - 12 && c.x <= right(o) + 12 && c.y >= o.y - 12 && c.y <= bottom(o) + 12).map(([k]) => k).pop();
      const what = STICKER[I[id].name] || String(I[id].name || "sticker").replace(/-/g, " ");
      if (!on) { stray.push(what); continue; }
      const v = votes.get(on) || {};
      v[what] = (v[what] || 0) + 1;
      votes.set(on, v);
    }
    const voted = (id) => { const v = votes.get(id); return v ? ` (${Object.entries(v).map(([k, n]) => `${n} ${k}${n > 1 ? "s" : ""}`).join(", ")})` : ""; };
    const writers = new Set(ids.map((id) => I[id].author).filter(Boolean));

    // What its colour stands for, unless its own words or its section's title say that.
    const meaning = (id) => {
      const s = sec.get(id), own = [textOf(id).split("\n")[0], s ? textOf(s) : ""].map((w) => w.toLowerCase());
      if (!legend || (s && s === legend.from)) return "";
      const said = [...new Set([legend.lane(id), legend.means.get(fillName(I[id]))])].filter((w) => w && !own.includes(w.toLowerCase()));
      return said.length ? ` (${said.join(", ")})` : "";
    };
    const besides = (id) => voted(id) + (kind(id) === "sticky" && writers.size > 1 && I[id].author ? ` (${I[id].author})` : "");

    const NAMED = { image: () => "a picture", table: () => "a table", video: () => "a video", pagecard: (it) => `the page “${name(it.target) || "deleted page"}”` };
    // An item's words: the first of several lines is its name.
    const wordsFor = (id, { whole = true } = {}) => {
      const it = I[id], lines = (textOf(id) || (kind(id) === "section" ? "a section" : NAMED[kind(id)]?.(it) || "")).split("\n").map((l) => l.trim()).filter(Boolean);
      const marks = it.link && /^(https?:|mailto:|tel:)/i.test(it.link) ? { link: it.link } : {};
      if (!whole) return [run(clip(lines[0] || "an empty shape"), marks)];
      const rest = oneLine(lines.slice(1));
      const out = !lines.length ? [] : rest && rest.length <= 6 && /[.\w)]$/.test(lines[0]) ? [run(`${lines[0]} (${rest})`, marks)]
        : lines.length === 1 || lines[0].length > 70 || rest.split(" ").length < 3 ? [run(oneLine(lines), marks)] : [run(lines[0], { b: true, ...marks }), run(/[.:!?]$/.test(lines[0]) ? ` ${rest}` : `: ${rest}`, marks)];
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
      pageTitle = textOf(big).replace(/\s*\n\s*/g, " ");
      take(big);
    }
    // (One page whose title is the render's own needs no heading that says it again.)
    if (many || to === "slides" || (pageTitle && clip(pageTitle, 300).toLowerCase() !== clip(title, 300).toLowerCase())) blocks.push(head(1, pageTitle || (many ? page.name : title)));
    if (pageTitle) {
      let last = box(big);
      const rest = reading(things.filter((id) => id !== big && !sec.has(id) && kind(id) !== "section"), box);
      for (const id of rest) {
        const b = box(id);
        if (!isText(id) || Math.abs(b.x - last.x) > 60 || b.y < bottom(last) - 12 || b.y - bottom(last) > 60 || sizeOf(id) > sizeOf(big)) continue;
        // (A line with items right under it heads those, not the page.)
        const under = things.filter((k) => k !== id && !isText(k) && kind(k) !== "section" && box(k).y >= bottom(b) - 4 && box(k).y - bottom(b) < 40 && gap(b, box(k)).x === 0);
        if (isHead(id) && sizeOf(id) < 28 && under.length) break;
        blocks.push(para(wordsFor(id).map((r) => ({ ...r, b: undefined }))));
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

    // Steps in words. A flow without loops or joins is a tree: a run of steps is a list, a branch goes under the step it
    // leaves. Any other is each item with where it leads.
    function steps(nodes, es) {
      const out = (n) => es.filter((e) => e.from === n).sort((a, b) => { const p = box(a.to), q = box(b.to); return p.y - q.y || p.x - q.x; });
      const into = (n) => es.filter((e) => e.to === n);
      const order = reading(nodes, box);
      const roots = order.filter((n) => !into(n).length);
      const seen = new Set();
      const tree = es.every((e) => e.head === "end") && nodes.every((n) => into(n).length <= 1) && roots.length && (() => { const walk = (n) => { if (seen.has(n)) return; seen.add(n); out(n).forEach((e) => walk(e.to)); }; roots.forEach(walk); return seen.size === nodes.length; })();
      const list = [];
      const item = (n, indent, label, type = "bullet") => list.push({ type, indent, inl: [...(label ? [run(label.replace(/:?$/, ":"), { i: true }), run(" ")] : []), ...(wordsFor(n).length ? wordsFor(n) : [run("an empty shape", { i: true })])] });
      if (tree) {
        const numbered = (chain) => chain.length > 1 && !chain.some((c) => /^\s*(\d+|[a-z])\s*[·.):-]/i.test(textOf(c.n)));
        const follow = (n, label) => { const chain = [{ n, label }]; for (let e; (e = out(chain[chain.length - 1].n)).length === 1; ) chain.push({ n: e[0].to, label: e[0].label }); return chain; };
        const emit = (n, label, indent, top) => {
          const chain = follow(n, label);
          if (top) { const type = numbered(chain) ? "number" : "bullet"; chain.forEach((c) => item(c.n, indent, c.label, type)); } else {
            item(chain[0].n, indent, label);
            const rest = chain.slice(1), type = numbered(rest) ? "number" : "bullet";
            rest.forEach((c) => item(c.n, indent + 1, c.label, type));
          }
          const last = chain[chain.length - 1].n, deep = indent + (top || chain.length === 1 ? 1 : 2);
          for (const e of out(last)) emit(e.to, e.label, deep, false);
        };
        roots.forEach((r) => emit(r, "", 0, roots.length === 1));
        return list;
      }
      for (const n of order) {
        item(n, 0, "");
        for (const e of out(n)) list.push({ type: "bullet", indent: 1, inl: [...(e.label ? [run(e.label, { i: true }), run(" ")] : []), run(e.head === "both" ? "↔ " : e.head === "none" ? "– " : "→ "), ...wordsFor(e.to, { whole: false })] });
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
          if (marks && marks.length > 1) marks.forEach((l) => out.push({ type: I[id].list, indent: 0, inl: [run(l.trim())] })); else out.push({ type: "bullet", indent: 0, inl: wordsFor(id) });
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
          else if (it.list === "bullet" || it.list === "number") textOf(id).split("\n").filter((l) => l.trim()).forEach((l) => out.push({ type: it.list, indent: 0, inl: [run(l.trim())] }));
          else for (const p of textOf(id).split(/\n\s*\n/)) out.push(para([run(p.trim(), it.link && /^https?:/i.test(it.link) ? { link: it.link } : {})]));
          if (voted(id)) out.push(para([run(voted(id).trim(), { i: true })]));
        } else if (it.kind === "table") {
          const n = Math.max(1, ...it.rows.map((r) => r.length)), told = cellColours(it, n);
          out.push({ type: "table", indent: 0, rows: it.rows.map((r, y) => Array.from({ length: n }, (_, i) => (say(r[i]) ? [run(say(r[i]).replace(/\n/g, " ")), ...(told.has(`${y},${i}`) ? [run(` (${told.get(`${y},${i}`)})`, { i: true })] : [])] : []))), ...(it.header === false ? { header: false } : {}), aligns: Array.from({ length: n }, (_, i) => ((it.heat || []).includes(i) ? "right" : null)) });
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

    // What the colours of a table's cells stand for: "row,column" -> words, once for a row of one colour. Those with no
    // meaning are in left.
    function cellColours(it, n) {
      const out = new Map(), title = `the table “${clip(say(it.rows[0][0]) || "untitled", 30)}”`;
      if (!legend) return out;
      let lost = 0;
      it.rows.forEach((r, y) => {
        const row = Array.from({ length: n }, (_, x) => (it.fills?.[`${y},${x}`] ? colourName(it.fills[`${y},${x}`]) : null)), whole = row[0] && row.every((c) => c === row[0]);
        row.forEach((c, x) => {
          if (!c || c === "grey") return;
          if (!legend.means.has(c)) lost++; else if (!whole || x === 0) out.set(`${y},${x}`, legend.means.get(c));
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
          if (free.size) for (const n of reading([...free], box)) {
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
