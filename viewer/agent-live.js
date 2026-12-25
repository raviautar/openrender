// OpenRender: an agent at work, on every type's page. While its writes arrive the top bar says who is writing and where,
// and what it just changed is outlined for a moment. When it stops, a card says "<Agent> changed this", with Undo (that
// change only: lib/agent-changes.mjs) and a way to look at what changed.
//
//   const live = initAgentLive(A, {design, reread})   once the artifact's page has started; reread: reads the render again,
//                         for a page that hears no events (the hosted site)
//   live.onEvent(evt)     an "agent" event from /api/events
//   live.load()           after the stream came back: what it missed
//   live.openChanges()    the list of changes, for the title's menu
//
// What is shown when is createLive(), with no page around it. Where things are on each kind of page is in outliner().

import { esc, icon, relTime, toast, touchOnly, keyboardUp } from "./ui.js";

export const WRITING_MS = 6000;       // how long after its last write an agent still counts as writing
export const READING_MS = 45000;      // how long after its last read an agent still counts as at work (it can think half a minute)
const READ_SAY_MS = 6000;             // "is reading" this long after a read, then "is working"
const BUSY_MS = 10 * 60000;           // asked something and never said done (its Stop hook didn't run): at work this long at most
const QUIET_MS = 120000;              // and asked but not heard from this long (stopped by hand, no done comes): not at work any more
const MARK_MS = 2600;                 // how long an outline stays
const FRESH_MS = 24 * 3600 * 1000;    // a change older than this gets no card when the page opens
const SEEN_MS = 3000;                 // a card this long on the screen has been seen: it doesn't come again on the next open
const FOLD_MS = 6000;                 // and folds into the top bar this long after it came, or at the first touch, key or scroll elsewhere
const GONE_MS = 120000;               // from where its mark goes this long after (the ··· menu keeps the list)
const enc = encodeURIComponent;

// ---------- words

export const nameOf = (a) => String(a?.name || "Agent").trim().slice(0, 40) || "Agent";
const clip = (s, n) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
const listOf = (names) => (names.length < 2 ? names[0] || "" : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
// Where an agent is, from the last thing it wrote: the section of a doc, else the thing itself.
// (a sheet's: the cells written over a column's width, "F3:H14 on Summary" rather than "Sizes on Summary")
export const whereOf = (places) => { const p = places?.findLast((x) => x.noun !== "size") || places?.at(-1); return p ? clip(p.section || p.label, 48) : ""; };
// "is writing in the Plan section", "is writing on slide 20"
export const writingIn = (where) => (!where ? "" : /^Slide \d+$/.test(where) ? ` on ${where.toLowerCase()}` : ` in ${where}`);

// ---------- what is shown when

// seen: {get(), set(v)}, kept in this browser: {gone: {change: at}, shown: {change: at}}.
export function createLive({ now = () => Date.now(), seen = { get: () => null, set: () => {} } } = {}) {
  let changes = [];                   // newest first, as the server lists them
  const writing = new Map();          // change id -> {agent, places, until}
  const reading = new Map();          // agent name -> {agent, at, short}: read here and hasn't written since
  const wrote = new Map();            // agent name -> when it last wrote here
  const busy = new Map();             // agent name -> {agent, at}: asked something (its hook) and not done yet
  const heardOf = new Map();          // agent name -> when it was last heard from here (a read, a write, asked)
  const readUntil = (r) => r.until || r.at + (r.short ? READ_SAY_MS : READING_MS);
  const fresh = new Set();            // the changes whose card may show
  let loaded = false;
  let undone = null;                  // {change, by, mine}: the undo just seen, shown instead of the card
  const kept = () => { const v = seen.get() || {}; return { gone: v.gone || {}, shown: v.shown || {} }; };
  const few = (o) => Object.fromEntries(Object.entries(o).slice(-80));
  const keep = (k, ids) => {
    const v = kept();
    for (const id of ids) { const c = changes.find((x) => x.id === id); delete v[k][id]; v[k][id] = c?.at || new Date(now()).toISOString(); }
    seen.set({ gone: few(v.gone), shown: few(v.shown) });
  };
  const byAgent = (c) => !c.undoes && c.agent?.kind === "agent";
  // A render's first writing by the agent that made it (c.first) is how it began, not a change: no card.
  const open = (c) => byAgent(c) && !c.undone && !c.first;

  function put(c) {
    const i = changes.findIndex((x) => x.id === c.id);
    if (i >= 0) changes.splice(i, 1);
    changes.unshift(c);
    changes.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  }

  // Returns where an agent wrote since the last time it was read, on a page that hears no events (the hosted site).
  function load(list) {
    const was = loaded && new Map(changes.map((c) => [c.id, c.at]));
    loaded = true;
    const t = now(), ahead = Date.parse(list.now) - t || 0;      // the server's clock, where it differs from this one
    changes = list.changes || [];
    writing.clear();
    for (const w of list.writing || []) writing.set(w.change, { agent: w.agent, places: w.places || [], until: t + WRITING_MS - (w.ago || 0) });
    const { gone, shown } = kept();
    for (const c of changes) {
      const age = t + ahead - Date.parse(c.at);
      if (!open(c) || gone[c.id] === c.at || age > FRESH_MS || (shown[c.id] === c.at && !fresh.has(c.id))) { if (!open(c) || gone[c.id] === c.at) fresh.delete(c.id); continue; }
      fresh.add(c.id);
    }
    for (const id of [...fresh]) if (!changes.some((c) => c.id === id)) fresh.delete(id);
    return was ? (list.writing || []).filter((w) => was.get(w.change) !== changes.find((c) => c.id === w.change)?.at).flatMap((w) => w.places || []) : [];
  }

  function event(evt, { mine = false } = {}) {
    const from = evt.agent || evt.change?.agent;
    if (from) heardOf.set(nameOf(from), now());
    // An agent read this: at work here, before any write of its own.
    // (Once it has written, a read is it looking at what it did, or about to end: "is reading" for a moment, not "working".)
    // (It sent something: a write's own event comes a moment later, so "working" holds a second and a half, then goes.)
    if (evt.state === "did") { const k = nameOf(evt.agent); if (reading.has(k)) reading.set(k, { ...reading.get(k), at: now() - READ_SAY_MS, short: true, until: now() + 1500 }); wrote.set(k, now()); return; }
    if (evt.state === "reading") { const k = nameOf(evt.agent); reading.set(k, { agent: evt.agent, at: now(), short: now() - (wrote.get(k) || -Infinity) < 120000, where: typeof evt.where === "string" ? evt.where : null }); return; }
    // He asked it something (its hook, bin/at-work.mjs): at work here from this moment, before its first read.
    // Until it is done it stays at work here, also between a write and its next call.
    if (evt.state === "asked") { const k = nameOf(evt.agent); busy.set(k, { agent: evt.agent, at: now() }); reading.set(k, { agent: evt.agent, at: now() - READ_SAY_MS, short: false }); return; }
    if (evt.state === "done") { const k = nameOf(evt.agent); busy.delete(k); if (reading.has(k)) reading.set(k, { ...reading.get(k), at: now() - READ_SAY_MS, short: true, until: now() + 1500 }); return; }
    const c = evt.change;
    if (!c?.id) return;
    if (evt.state === "wrote" || evt.state === "again") { const k = nameOf(evt.agent || c.agent); reading.delete(k); wrote.set(k, now()); }
    if (evt.state === "undone") {
      put(c);
      writing.delete(c.id);
      fresh.delete(c.id);
      undone = { change: c, by: evt.by || c.undone?.by || null, mine };
      return;
    }
    put(c);
    fresh.add(c.id);
    undone = null;
    if (evt.state === "wrote") writing.set(c.id, { agent: evt.agent || c.agent, places: evt.places?.length ? evt.places : c.places || [], until: now() + WRITING_MS });
  }

  function view() {
    const t = now();
    for (const [id, w] of writing) if (w.until <= t) writing.delete(id);
    for (const [k, r] of reading) if (readUntil(r) <= t) reading.delete(k);
    for (const [k, b] of busy) if (t - b.at > BUSY_MS || t - Math.max(b.at, heardOf.get(k) || 0) > QUIET_MS) busy.delete(k);
    const at = [...writing.values()];
    // While an agent is still at work on what he asked (its hooks said asked, not done yet, and it was heard from lately), its
    // own cards wait till it's done: between two writes far apart the card came up for a moment and went again at the next.
    const waiting = changes.filter((c) => fresh.has(c.id) && open(c) && !writing.has(c.id) && !busy.has(nameOf(c.agent)));
    const rd = [...reading.entries()].filter(([k]) => !at.some((w) => nameOf(w.agent) === k));
    for (const k of busy.keys()) if (!rd.some(([x]) => x === k) && !at.some((w) => nameOf(w.agent) === k)) rd.push([k, { at: -Infinity }]);
    return {
      writing: at.length ? { names: [...new Set(at.map((w) => nameOf(w.agent)))], where: at.length === 1 ? whereOf(at[0].places) : "", place: at.at(-1).places.at(-1) || null } : null,
      reading: !at.length && rd.length ? { names: rd.map(([k]) => k), fresh: rd.some(([, r]) => t - r.at < READ_SAY_MS), ...(rd.length === 1 && rd[0][1].where && t - rd[0][1].at < READ_SAY_MS ? { where: rd[0][1].where } : {}) } : null,
      undone,
      card: waiting[0] || null,
      more: Math.max(0, waiting.length - 1),
    };
  }

  return {
    load, event, view, put,
    get changes() { return changes.filter(byAgent); },
    // When view() next changes by itself, in ms, or null.
    next() {
      const t = now(), until = [...writing.values()].map((w) => w.until - t);
      for (const r of reading.values()) until.push(t - r.at < READ_SAY_MS ? r.at + READ_SAY_MS - t : readUntil(r) - t);
      for (const [k, b] of busy) until.push(Math.min(b.at + BUSY_MS, Math.max(b.at, heardOf.get(k) || 0) + QUIET_MS) - t);
      return until.length ? Math.max(0, Math.min(...until)) : null;
    },
    shown(ids) { keep("shown", ids); },
    // The card was closed: it and the ones waiting behind it stay away until they grow.
    dismiss() { const ids = [...fresh]; if (ids.length) keep("gone", ids); fresh.clear(); undone = null; },
  };
}

// A colour in words ("red", "light grey", a token's own name), or null when it isn't one colour.
const HUES = [[15, "red"], [40, "orange"], [65, "yellow"], [160, "green"], [195, "teal"], [250, "blue"], [290, "purple"], [345, "pink"], [360, "red"]];
export function colourWords(v) {
  v = String(v || "").trim().toLowerCase().replace(/\s*!important$/, "");
  const tok = /^var\(--([\w-]+)\)$/.exec(v);
  if (tok) return tok[1].replace(/[-_]+/g, " ");
  if (v === "transparent" || v === "none") return "none";
  let rgb = null;
  const hex = /^#([0-9a-f]{3,8})$/.exec(v)?.[1];
  if (hex && (hex.length === 3 || hex.length === 4)) rgb = [...hex.slice(0, 3)].map((c) => parseInt(c + c, 16));
  else if (hex && (hex.length === 6 || hex.length === 8)) rgb = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
  else { const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/.exec(v); if (m) rgb = m.slice(1, 4).map(Number); }
  if (!rgb) return /^[a-z]+$/.test(v) && !/^(inherit|initial|unset|currentcolor|auto)$/.test(v) ? v : null;
  const [r, g, b] = rgb.map((x) => x / 255), max = Math.max(r, g, b), min = Math.min(r, g, b), l = (max + min) / 2, d = max - min;
  if (d < 0.08) return l >= 0.96 ? "white" : l >= 0.78 ? "light grey" : l >= 0.45 ? "grey" : l >= 0.1 ? "dark grey" : "black";
  const h = (max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4) * 60;
  const hue = HUES.find(([to]) => h < to)[1];
  return `${l > 0.72 ? "light " : l < 0.25 ? "dark " : ""}${hue}`;
}
const PROPS = { background: "background", "background-color": "background", color: "text colour", "border-color": "border colour", border: "border", fill: "fill", stroke: "line", "font-size": "text size", "font-weight": "weight", "font-family": "font", opacity: "opacity", "border-radius": "corners" };
const TAGS = { header: "the header", footer: "the footer", nav: "the menu", h1: "the heading", h2: "a heading", h3: "a heading", h4: "a heading", p: "a paragraph", a: "a link", button: "a button", body: "the page", img: "a picture", li: "a list item", input: "a field", section: "a section", main: "the main part", table: "the table" };
// A look that changed ({before, after, at}, lib/undo-files.mjs lookOf) in words: ["The header's background: red to
// light grey", ...]; null when its declarations can't be read as such.
export function lookWords(look) {
  const decls = (t) => { const out = new Map(); for (const d of String(t || "").split(";")) { if (!d.trim()) continue; const i = d.indexOf(":"); if (i < 1) return null; out.set(d.slice(0, i).trim().toLowerCase(), d.slice(i + 1).trim()); } return out; };
  const A = decls(look?.before), B = decls(look?.after);
  if (!A || !B || (!A.size && !B.size)) return null;
  const tag = String(look.at || "").match(/(?:^|[\s>+~])([a-z][a-z0-9]*)(?=[.#:[]|[^\s>+~]*$)/g)?.at(-1)?.trim().match(/^[a-z][a-z0-9]*/)?.[0];
  const whose = TAGS[tag] ? `${TAGS[tag][0].toUpperCase()}${TAGS[tag].slice(1)}'s ` : "";
  const say = (k, v) => (v == null ? "none" : /colou?r|background|fill|stroke|^border$/.test(k) ? colourWords(v) || v : k === "font-weight" ? ({ 400: "regular", normal: "regular", 700: "bold", bold: "bold", 600: "semibold", 300: "light" }[v] || v) : v.replace(/px$/, " px"));
  const lines = [];
  for (const k of new Set([...A.keys(), ...B.keys()])) {
    if (A.get(k) === B.get(k)) continue;
    const name = PROPS[k] || k;
    lines.push({ what: whose ? `${whose}${name}` : `${name[0].toUpperCase()}${name.slice(1)}`, before: say(k, A.get(k)), after: say(k, B.get(k)) });
  }
  return lines.length ? lines : null;
}

// What differs between two texts, with the same start and end around it: [start, before, after, end].
export function middle(a, b) {
  a = String(a ?? ""); b = String(b ?? "");
  const A = a.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [], B = b.match(/\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu) || [];
  let s = 0, e = 0;
  while (s < A.length && s < B.length && A[s] === B[s]) s++;
  while (e < A.length - s && e < B.length - s && A[A.length - 1 - e] === B[B.length - 1 - e]) e++;
  return [A.slice(0, s).join(""), A.slice(s, A.length - e).join(""), B.slice(s, B.length - e).join(""), A.slice(A.length - e).join("")];
}

// The block a place in a doc names: where it was written, or where those words are by now. -1: not there.
export function blockAt(texts, place) {
  if (place.block == null) return -1;
  const words = String(place.words || "").replace(/…$/, "").trim();
  const is = (i) => { const t = String(texts[i] ?? "").replace(/\s+/g, " ").trim(); return words ? t.startsWith(words) : true; };
  if (place.block < texts.length && is(place.block)) return place.block;
  for (let d = 1; d < texts.length; d++) for (const i of [place.block - d, place.block + d]) if (words && i >= 0 && i < texts.length && is(i)) return i;
  return -1;
}

// The parts of a dashboard's page that differ: the innermost elements with an id or a data-source whose markup isn't
// in the page before. null: something changed that no such part holds.
export function partsChanged(before, after, doc = (html) => new DOMParser().parseFromString(html, "text/html")) {
  if (before === after) return { ids: [], sources: [] };
  const A = doc(before || ""), B = doc(after || "");
  const old = new Map();
  const key = (el) => (el.id ? `#${el.id}` : `~${el.getAttribute("data-source")}`);
  const all = (d) => [...d.querySelectorAll("[id], [data-source]")].filter((el) => !/^(SCRIPT|STYLE|HEAD|HTML|BODY)$/i.test(el.tagName));
  for (const el of all(A)) { const k = key(el); if (!old.has(k)) old.set(k, new Set()); old.get(k).add(el.outerHTML); }
  const differ = all(B).filter((el) => !old.get(key(el))?.has(el.outerHTML));
  const inner = differ.filter((el) => !differ.some((x) => x !== el && el.contains(x)));
  if (!inner.length) return null;
  return { ids: inner.filter((el) => el.id).map((el) => el.id).slice(0, 20), sources: inner.filter((el) => !el.id).map((el) => el.getAttribute("data-source")).slice(0, 20) };
}

// ---------- where things are: one per kind of page
//
//   ready()         called when an event arrives, before the page has taken it in: what to compare with later
//   mark(places)    outlines them for a moment; true when it found one. Asked again while the page still draws.
//   go(place)       shows it on screen
//   can(place)      whether it can be shown
//   settled()       resolves true once this page's own edits are saved, false when they aren't after a while

const still = () => { try { return matchMedia("(prefers-reduced-motion: reduce)").matches; } catch { return false; } };

// Elements of the page itself: a class for a moment.
function flash(els) {
  let n = 0;
  for (const el of els) {
    if (!el) continue;
    n++;
    el.classList.remove("al-mark");
    void el.offsetWidth;              // so an outline still there starts over
    el.classList.add("al-mark");
    clearTimeout(el._alTimer);
    el._alTimer = setTimeout(() => el.classList.remove("al-mark"), MARK_MS);
  }
  return n > 0;
}

// Boxes over a page that pans, zooms or is drawn on a canvas: rectOf(item) gives where each is now, or null.
function boxes(layer, onMove) {
  let list = [];
  const put = () => {
    for (const b of list) {
      const r = b.rect();
      b.el.hidden = !r;
      if (r) Object.assign(b.el.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` });
    }
  };
  onMove(put);
  return (rects) => {
    const here = rects.filter((rect) => rect());
    for (const rect of here.slice(0, 40)) {
      const el = document.createElement("div");
      el.className = "al-box";
      el.setAttribute("aria-hidden", "true");
      layer.append(el);
      const b = { el, rect };
      list.push(b);
      setTimeout(() => { el.remove(); list = list.filter((x) => x !== b); }, MARK_MS);
    }
    put();
    return here.length > 0;
  };
}

const waitFor = async (ok, ms = 5000) => { const end = Date.now() + ms; while (!ok()) { if (Date.now() > end) return false; await new Promise((r) => setTimeout(r, 80)); } return true; };

export function outliner(type, design) {
  const none = { ready: () => null, mark: () => true, go() {}, can: () => false, settled: async () => true };
  if (!design) return none;
  const scroll = (el) => { el?.scrollIntoView({ block: "center", behavior: still() ? "auto" : "smooth" }); };

  if (type === "doc") {
    const E = design.E;
    // (A chart or a diagram by its own text: what shows is a picture.)
    const texts = () => E.blocks.map((b) => (b.type === "chart" || b.type === "diagram" ? b.text : null) ?? E.els.get(b.id)?.querySelector(".tx")?.textContent ?? E.els.get(b.id)?.textContent ?? "");
    // Under a folded heading or in a hidden part: the nearest thing above it that shows.
    const elOf = (p) => { let i = blockAt(texts(), p); while (i > 0 && E.els.get(E.blocks[i].id)?.classList.contains("hidden")) i--; return i < 0 ? null : E.els.get(E.blocks[i].id); };
    const here = (p) => !p.tab || p.tab === design.currentTab();
    return {
      ...none,
      mark(places) { const own = places.filter((p) => here(p) && p.block != null); if (!own.length) return true; return flash(new Set(own.map(elOf).filter(Boolean))); },
      can: (p) => p.block != null || (!!p.tab && p.noun === "tab" && p.what !== "removed"),
      async go(p) {
        if (!here(p)) { location.hash = `#tab=${enc(p.tab)}`; await waitFor(() => here(p), 4000); await new Promise((r) => setTimeout(r, 120)); }
        const el = elOf(p);
        scroll(el);
        flash([el]);
      },
      // What is typed goes up first; when it can't, nothing is undone under it.
      async settled() { try { await design.flush?.(); } catch { return false; } return !design.unsaved?.(); },
    };
  }

  if (type === "design" || type === "whiteboard" || type === "slides") {
    const host = design.commentHost();
    const layer = document.createElement("div");
    layer.className = "al-layer";
    document.querySelector("#overlay")?.append(layer);
    const show = boxes(layer, (fn) => { host.onView(fn); host.onRender(fn); });
    const world = (b) => { const a = host.toScreen(b.x, b.y), z = host.z(); return { x: a.x - 3, y: a.y - 3, w: b.w * z + 6, h: b.h * z + 6 }; };
    const boxOf = (p) => {
      if (type === "slides") return p.file ? host.board(p.file) : null;
      const at = p.board ? host.board(p.board) : p.note ? host.note(p.note) : p.item ? host.item(p.item) : null;
      if (!at) return null;
      return { ...(p.board ? at : { ...at.box, page: at.page }), page: at.page };
    };
    const settled = () => waitFor(() => !design.saving?.());
    if (type === "slides") {
      const strip = (f) => [...document.querySelectorAll(`#slide-strip .strip-item[data-file="${CSS.escape(f)}"] .thumb, #slide-grid .grid-slide[data-file="${CSS.escape(f)}"]`)];
      return {
        ...none, settled,
        mark(places) {
          const files = [...new Set(places.filter((p) => p.file && p.what !== "removed").map((p) => p.file))];
          if (!files.length) return true;
          const a = flash(files.flatMap(strip));
          const cur = files.find((f) => boxOf({ file: f })?.page === host.pageId());
          const b = cur ? show([() => { const x = host.board(cur); return x && x.page === host.pageId() && !host.focusOpen() ? world(x) : null; }]) : false;
          return a || b;
        },
        can: (p) => !!p.file && p.what !== "removed" && !!host.board(p.file),
        go(p) { const b = host.board(p.file); if (!b) return; host.go(b.page); host.centerOn(); strip(p.file)[0]?.scrollIntoView({ block: "nearest" }); setTimeout(() => this.mark([p]), 80); },
      };
    }
    return {
      ...none, settled,
      mark(places) {
        const own = places.filter((p) => (p.board || p.note || p.item) && p.what !== "removed");
        if (!own.length) return true;
        const found = own.filter((p) => boxOf(p));
        if (!found.length) return false;
        show(found.map((p) => () => { const b = boxOf(p); return b && b.page === host.pageId() && !host.focusOpen() ? world(b) : null; }));
        return true;
      },
      can: (p) => p.what !== "removed" && (!!boxOf(p) || (p.noun === "page" && !!p.page)),
      onView: (fn) => host.onView(fn),
      // What it made or changed is all out of his view (or on another page): the card says so, with Go there.
      away(places) {
        const bs = places.filter((p) => p.what !== "removed").map(boxOf).filter(Boolean);
        if (!bs.length || host.focusOpen()) return false;
        const r = host.stage.getBoundingClientRect(), a = host.toWorld(r.left, r.top), z = host.toWorld(r.right, r.bottom);
        return bs.every((b) => b.page !== host.pageId() || b.x > z.x || b.x + b.w < a.x || b.y > z.y || b.y + b.h < a.y);
      },
      go(p) {
        const b = boxOf(p);
        if (!b) { if (p.page) host.go(p.page); return; }
        if (host.focusOpen()) host.leaveFocus?.();
        if (b.page !== host.pageId()) host.go(b.page);
        const r = host.stage.getBoundingClientRect();
        const z = Math.min(1, Math.max(0.05, Math.min((r.width - 80) / Math.max(1, b.w), (r.height - 120) / Math.max(1, b.h))));
        host.centerOn(b.x + b.w / 2, b.y + b.h / 2, Math.min(z, Math.max(host.z(), z * 0.6)));
        setTimeout(() => this.mark([p]), 80);
      },
    };
  }

  if (type === "sheet") {
    const V = design.agentView;
    if (!V) return none;
    const show = boxes(V.over, (fn) => V.onDraw(fn));
    const rect = (sid, text) => () => { if (V.sid() !== sid) return null; const g = V.range(text); if (!g) return null; const b = V.box(g); return b.w > 0 && b.h > 0 ? { x: b.x - 1, y: b.y - 1, w: b.w + 1, h: b.h + 1 } : null; };
    return {
      ...none,
      mark(places) {
        const own = places.filter((p) => p.sheet);
        if (!own.length) return true;
        flash([...new Set(own.map((p) => p.sheet))].filter((s) => s !== V.sid()).map(V.tab));
        show(own.flatMap((p) => (p.ranges || []).map((r) => rect(p.sheet, r))));
        return true;
      },
      can: (p) => !!p.sheet && V.has(p.sheet),
      go(p) {
        if (V.sid() !== p.sheet) V.open(p.sheet);
        const g = p.ranges?.length ? V.range(p.ranges[0]) : null;
        if (g) V.reveal(g.r1, g.c1);
        this.mark([p]);
      },
      settled: () => V.settled(),
    };
  }

  if (type === "data") {
    const S = design._state;
    const frame = () => S.frame?.el?.contentWindow;
    const busy = () => !!S.next || !S.frame?.ready;
    const tell = (m) => frame()?.postMessage({ oa: "dash", t: "agent", ms: MARK_MS, ...m }, "*");
    let html = S.docs?.files?.["index.html"] ?? null;
    const isPage = (p) => p.path === "project/files/index.html";
    const parts = (was) => { const cur = S.docs?.files?.["index.html"] ?? null; if (cur == null || cur === was) return null; html = cur; try { return partsChanged(was, cur) || { ids: [], sources: [], all: true }; } catch { return { ids: [], sources: [], all: true }; } };
    return {
      ...none,
      ready: () => ({ html }),
      mark(places, was) {
        const sources = [...new Set(places.filter((p) => p.source).map((p) => p.source))];
        const page = places.some(isPage);
        if (!sources.length && !page) { html = S.docs?.files?.["index.html"] ?? html; return true; }
        if (busy() || (page && was && S.docs?.files?.["index.html"] === was.html)) return false;
        const d = page ? parts(was?.html) : null;
        tell({ sources: [...sources, ...(d?.sources || [])], ids: d?.ids || [], all: !!d?.all && !sources.length });
        return true;
      },
      can: (p) => !!p.source && p.what !== "removed",
      go(p) { tell({ sources: [p.source], ids: [], go: true }); },
    };
  }

  if (type === "design-system") {
    const col = () => document.querySelector(".ds-col");
    const rows = () => new Map([...(col()?.querySelectorAll("[data-row]") || [])].map((r) => [`${r.closest("[data-sec]")?.dataset.sec}|${r.dataset.row}`, r]));
    const text = (r) => `${r.dataset.find}|${[...r.querySelectorAll("input")].map((i) => i.value).join("|")}|${r.querySelector("[style]")?.getAttribute("style") || ""}`;
    const snap = () => new Map([...rows()].map(([k, r]) => [k, text(r)]));
    const sec = (p) => {
      const rel = String(p.path || "").replace(/^project\//, "");
      const md = col()?.querySelector(`[data-md="${CSS.escape(rel)}"]`)?.closest("[data-sec]");
      const id = rel === "README.md" ? "readme" : /^components\//.test(rel) ? "components" : /^(assets|fonts)\//.test(rel) ? "assets" : null;
      return md || (id && col()?.querySelector(`[data-sec="${id}"]`)) || null;
    };
    return {
      ...none,
      ready: snap,
      mark(places, was) {
        const cur = rows(), tokens = places.some((p) => /tokens\.json$/.test(p.path || ""));
        const own = was ? [...cur].filter(([k, r]) => was.get(k) !== text(r)).map(([, r]) => r) : [];
        const secs = places.map(sec).filter((s) => s && !own.some((r) => s.contains(r)));
        if (!own.length && tokens) return false;              // still the rows from before: asked again
        return flash([...own.slice(0, 40), ...new Set(secs)]);
      },
      can: (p) => p.what !== "removed" && (!!sec(p) || /tokens\.json$/.test(p.path || "")),
      go(p) { const el = sec(p) || col()?.querySelector('[data-sec="colors"]'); scroll(el); flash([el]); },
    };
  }

  // An animation goes to the scene, and what changed is selected there.
  if (type === "motion") return { ...none, mark: () => flash([design.el.view]), can: (p) => p.what !== "removed" && !!(p.item || p.scene), go: (p) => design.show({ id: p.item, scene: p.scene }), settled: () => design.settled() };

  // A code render is one text: all of it is outlined. What is typed goes up first, as in a doc.
  if (type === "code") return {
    ...none,
    mark: () => flash([document.querySelector("#code-stage")]),
    async settled() { try { await design.flush?.(); } catch { return false; } return !design.unsaved?.(); },
  };
  return none;
}

// ---------- the page

const WHAT = { added: "Added", removed: "Removed", changed: "Changed", sorted: "Sorted" };

// firstRead: nobody had opened the render before this page (its openedAt was empty when read): what the agent wrote
// before is how it came, not a change made under somebody's eyes, so it gets no card, now or on the next open (What
// changed still lists it). What it writes while the page is open does.
// comments(change) -> {asks, open()} or null: a comment its agent answered or opened while it worked, for the card to
// name (artifact.js).
export function initAgentLive(A, { design = null, undo = !A.readOnly, reread = async () => {}, firstRead = false, comments = null } = {}) {
  const base = `/api/artifacts/${enc(A.id)}/agent`;
  const CLIENT = "al-" + Math.random().toString(36).slice(2, 10);
  const key = `oa-agent-seen-${A.id}`;
  const seen = {
    get: () => { try { return JSON.parse(localStorage.getItem(key) || "null"); } catch { return null; } },
    set: (v) => { try { localStorage.setItem(key, JSON.stringify(v)); } catch {} },
  };
  const L = createLive({ seen });
  const out = outliner(A.type, design);
  let busy = false, timer = null, undoneTimer = null, drawn = "";
  // He moved the view: whether what the card is about is in view now (Go there comes or goes).
  let viewTimer = null;
  out.onView?.(() => { clearTimeout(viewTimer); viewTimer = setTimeout(() => { if (!card.hidden) render(); }, 250); });

  const req = async (method, path, body) => {
    const r = await fetch(base + path, { method, headers: body ? { "content-type": "application/json" } : {}, ...(body ? { body: JSON.stringify(body) } : {}) });
    const j = await r.json().catch(() => null);
    if (!r.ok) throw Object.assign(new Error(j?.error || "OpenRender couldn't do that just now. Try again."), { status: r.status, data: j });
    return j;
  };

  // The sign in the top bar; a click shows where.
  const sign = document.createElement("button");
  sign.type = "button";
  sign.className = "al-sign";
  sign.hidden = true;
  sign.innerHTML = `<span class="al-dot" aria-hidden="true"></span><span class="al-who"></span><span class="al-where"></span>`;
  document.querySelector(".topbar .spacer")?.after(sign);
  sign.addEventListener("click", () => { const p = L.view().writing?.place; if (p && out.can(p)) out.go(p); });
  // Said once for who can't see it, not at every write.
  const said = document.createElement("div");
  said.className = "al-said";
  said.setAttribute("role", "status");
  const card = document.createElement("section");
  card.className = "al-card";
  card.hidden = true;
  card.setAttribute("aria-label", "What an agent changed");
  document.body.append(said, card);
  // The card's mark in the top bar; a tap on it shows the card. It waits there from the start where the card would lie over
  // the place the page was opened at (a search's hit, a comment, a board's link) or was taken to, over cells, or over words.
  const chip = document.createElement("button");
  chip.type = "button";
  chip.className = "al-chip";
  chip.hidden = true;
  (sign.isConnected ? sign : document.querySelector(".topbar .spacer"))?.after(chip);
  chip.addEventListener("click", () => { placed = false; asked = idOf(L.view().card); folded = null; render(); card.querySelector("[data-al]")?.focus({ preventScroll: true }); });
  const takenTo = () => /[?&]find=/.test(location.search) || /^#(?!page-|tab=|chat$)./.test(location.hash);
  const idOf = (c) => (c ? `${c.id} ${c.at}` : null);
  let placed = takenTo(), asked = null, folded = null;      // the change whose card was asked for; the one whose card folded
  // The card is 300 px wide at the bottom left (a phone: the whole width): a sheet's cells and a dashboard's figures are
  // there, a doc's words and a design system's where the page is narrow.
  const over = () => {
    if (A.type === "sheet" || A.type === "data") return true;
    if (A.type === "design-system") return globalThis.innerWidth < 1300;
    const r = A.type === "doc" ? document.querySelector(".doc-editor")?.getBoundingClientRect() : null;
    return !!r?.width && r.left < 330;
  };
  globalThis.addEventListener?.("hashchange", () => { if (takenTo() && !card.hidden) { placed = true; asked = null; render(); } });
  // Seen: SEEN_MS on the screen, the page in view. It folds into the bar after FOLD_MS (not while it is pointed at or has
  // the focus), or at the next touch, key or scroll elsewhere.
  let up = null, wasSeen = false, seenTimer = null, foldTimer = null, goneTimer = null;
  function watchCard(id) {
    if (id === up) return;
    clearTimeout(seenTimer); clearTimeout(foldTimer);
    up = id; wasSeen = false;
    if (!id) return;
    clearTimeout(goneTimer);
    seenTimer = setTimeout(function look() { if (document.visibilityState === "hidden") { seenTimer = setTimeout(look, SEEN_MS); return; } L.shown([id]); wasSeen = true; }, SEEN_MS);
    foldTimer = setTimeout(function look() { if (document.visibilityState === "hidden" || card.matches(":hover, :focus-within")) { foldTimer = setTimeout(look, 2000); return; } fold(); }, FOLD_MS);
  }
  function fold() {
    const c = L.view().card;
    if (!c) return;
    folded = idOf(c); asked = null;
    if (wasSeen) goneTimer = setTimeout(() => { if (folded === idOf(L.view().card)) { L.dismiss(); render(); } }, GONE_MS);
    render();
  }
  const elsewhere = (e) => {
    if (!up || card.hidden || e.target?.closest?.(".al-card, .al-chip, dialog, .menu")) return;
    if (e.type === "keydown" && /^(Shift|Control|Alt|Meta|Tab)$/.test(e.key)) return;
    fold();
  };
  for (const t of ["pointerdown", "keydown", "wheel"]) document.addEventListener(t, elsewhere, { capture: true, passive: true });

  function render() {
    const v = L.view();
    clearTimeout(timer);
    const next = L.next();
    if (next != null) timer = setTimeout(render, next + 20);
    sign.hidden = !v.writing && !v.reading;
    document.body.classList.toggle("al-writing", !!v.writing);
    if (!v.writing && v.reading) {
      // Read and not written yet: "Claude is reading", then "is working" while it thinks.
      const who = listOf(v.reading.names), are = v.reading.names.length > 1 ? "are" : "is", what = v.reading.fresh ? `reading${v.reading.where ? ` ${v.reading.where}` : ""}` : "working";
      sign.querySelector(".al-who").textContent = who;
      sign.querySelector(".al-where").textContent = `${are} ${what}`;
      sign.setAttribute("aria-label", `${who} ${are} ${what}`);
      sign.classList.add("al-reading");
      if (said.dataset.who !== who + what) { said.dataset.who = who + what; said.textContent = `${who} ${are} ${what}`; }
    } else sign.classList.remove("al-reading");
    if (v.writing) {
      const who = listOf(v.writing.names);
      sign.querySelector(".al-who").textContent = who;
      sign.querySelector(".al-where").textContent = `${v.writing.names.length > 1 ? "are" : "is"} writing${writingIn(v.writing.where)}`;
      sign.setAttribute("aria-label", `${who} ${v.writing.names.length > 1 ? "are" : "is"} writing${writingIn(v.writing.where)}. Show where`);
      if (said.dataset.who !== who) { said.dataset.who = who; said.textContent = `${who} ${v.writing.names.length > 1 ? "are" : "is"} writing`; }
    } else if (said.dataset.who && !v.reading) { said.dataset.who = ""; said.textContent = v.card ? `${nameOf(v.card.agent)} changed this: ${v.card.summary}` : ""; }
    renderCard(v);
  }

  const BTN = (act, label, cls = "") => `<button type="button" class="${cls}" data-al="${act}" ${busy ? "disabled" : ""}>${esc(label)}</button>`;
  const close = `<button type="button" class="icon-btn al-x" data-al="close" aria-label="Close">${icon("x", 14)}</button>`;
  function renderCard(v) {
    let html = "";
    if (v.undone) {
      const c = v.undone.change, by = v.undone.by;
      const who = v.undone.mine ? "You" : by?.kind === "agent" && by.name === c.agent.name ? nameOf(c.agent) : by?.kind === "agent" ? nameOf(by) : by?.name || "Someone";
      const its = who === nameOf(c.agent) ? "its own" : `${nameOf(c.agent)}'s`;
      html = `<div class="al-t"><strong>${esc(`${who} undid ${its} change`)}</strong></div>${close}<div class="al-b">${undo && c.undone?.change ? BTN("back", "Put back", "btn") : ""}</div>`;
    } else if (v.card) {
      const c = v.card;
      // ...and the comment it answered or asked on meanwhile, which the card would otherwise leave unsaid.
      const talk = !c.again && comments?.(c);
      const away = !!out.away?.(c.places || []) && (c.places || []).some((p) => out.can(p));
      html = `<div class="al-t"><strong>${esc(c.again ? `${nameOf(c.agent)}'s change is back` : `${nameOf(c.agent)} changed this`)}</strong><span>${esc(c.summary || "")}${away ? ". Not in view." : ""}</span>${talk ? `<span class="al-talk">${talk.asks ? "It asks you something in a comment." : "It answered a comment."}</span>` : ""}</div>${close}
        <div class="al-b">${undo && !c.lost ? BTN("undo", busy ? "Undoing…" : "Undo", "btn") : ""}${away ? BTN("go", "Go there", "text-btn") : ""}${BTN("look", "See what changed", "text-btn")}${talk ? BTN("talk", "Open comment", "text-btn") : ""}${v.more ? `<span class="al-more">${BTN("look", `${v.more} more`, "text-btn")}</span>` : ""}</div>`;
    }
    const inBar = !!v.card && !v.undone && chip.isConnected && asked !== idOf(v.card) && (placed || folded === idOf(v.card) || over());
    chip.hidden = !inBar;
    if (inBar) {
      const asks = !v.card.again && comments?.(v.card)?.asks, t = `${nameOf(v.card.agent)} ${asks ? "asks you something" : "changed this"}`;
      if (chip.dataset.t !== t) { chip.dataset.t = t; chip.innerHTML = `<span class="al-dot still" aria-hidden="true"></span><span class="al-chip-t">${esc(t)}</span><span class="al-chip-s" aria-hidden="true">${asks ? "Asks you" : "Changed"}</span>`; chip.setAttribute("aria-label", `${t}. Show what`); }
      html = "";
    }
    card.hidden = !html;
    document.body.classList.toggle("al-carded", !!html);
    watchCard(v.card && !v.undone && !inBar ? v.card.id : null);      // (the mark in the bar is no card seen)
    if (html === drawn) return;
    drawn = html;
    const had = card.contains(document.activeElement) ? document.activeElement.dataset.al : null;
    card.innerHTML = html;
    if (had && html) (card.querySelector(`[data-al="${had}"]`) || card.querySelector("[data-al]"))?.focus();
    clearTimeout(undoneTimer);
    if (v.undone) undoneTimer = setTimeout(() => { if (!card.matches(":hover, :focus-within")) { L.dismiss(); render(); } }, 12000);
  }
  card.addEventListener("click", (e) => {
    const b = e.target.closest?.("[data-al]");
    // On a phone the card is one line: its words open what changed.
    if (!b && touchOnly() && e.target.closest?.(".al-t") && card.querySelector('[data-al="look"]')) { openChanges(L.view().card?.id); return; }
    if (!b || busy) return;
    const v = L.view();
    if (b.dataset.al === "close") { L.dismiss(); render(); }
    else if (b.dataset.al === "undo" && v.card) takeBack(v.card);
    else if (b.dataset.al === "back" && v.undone) putBack(v.undone.change);
    else if (b.dataset.al === "look") openChanges(v.card?.id);
    else if (b.dataset.al === "go" && v.card) { const p = (v.card.places || []).find((x) => out.can(x)); if (p) out.go(p); render(); }
    else if (b.dataset.al === "talk" && v.card) { const t = comments?.(v.card); L.dismiss(); render(); t?.open(); }
  });
  card.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Escape") { L.dismiss(); render(); } });

  // ---------- undoing

  // True when it was undone. Later edits in the same place are asked about, one by one; nothing is undone meanwhile.
  // only: the places of it to undo (a row of What changed), the rest stays.
  async function post(c, { put = false, only = null } = {}) {
    if (busy) return false;
    busy = true;
    render();
    try {
      if (!(await out.settled())) { toast("Some of your own edits aren't saved yet. Try again once they are.", { error: true }); return false; }
      let overlaps = null, again = false;
      for (;;) {
        try {
          const r = await req("POST", `/changes/${enc(c.id)}/undo`, { client: CLIENT, ...(overlaps ? { overlaps } : {}), ...(only ? { only } : {}) });
          const said = r.unchanged ? (put ? "Nothing was left to put back" : "Nothing was left of it to undo") : r.notes?.length ? r.notes.map((n) => n[0].toUpperCase() + n.slice(1)).join(". ") : r.kept?.length ? `Undone, except what was edited since: ${clip(r.kept.join(", "), 120)}` : null;
          if (said) toast(said, { ms: 6000 });
          return true;
        } catch (e) {
          if (!e.data?.overlaps) throw e;
          overlaps = await choose(c, e.data, { put, again });
          if (!overlaps) return false;
          again = true;
        }
      }
    } catch (e) { toast(e.status ? e.message : "Couldn't reach OpenRender, so nothing was undone. Try again.", { error: true, ms: 6000 }); return false; }
    finally {
      busy = false;
      await load();
      Promise.resolve(reread()).catch((e) => console.error(e));
      // Where no event says so (the hosted site), the card does.
      const mine = !put && L.changes.find((x) => x.id === c.id);
      if (mine?.undone && !L.view().undone && mine.undone.by?.kind !== "agent") { L.event({ state: "undone", change: mine, by: mine.undone.by }, { mine: true }); render(); }
    }
  }
  const takeBack = (c) => post(c);
  const putBack = (c) => (c.undone?.change ? post({ ...c, id: c.undone.change }, { put: true }) : false);

  // Somebody edited the same words, cells or things after the change: keep that or undo it too, for each.
  function choose(c, { overlaps }, { put, again }) {
    const who = nameOf(c.agent);
    return new Promise((resolve) => {
      const d = document.createElement("dialog");
      d.className = "oa-dialog al-dialog";
      d.setAttribute("aria-labelledby", "al-ask-t");
      const line = (k, v, none) => `<div class="al-v"><span>${esc(k)}</span><p>${v == null || v === "" ? `<em>${esc(none)}</em>` : esc(clip(v, 400))}</p></div>`;
      d.innerHTML = `<form method="dialog"><h2 id="al-ask-t">${esc(again ? "It changed again meanwhile" : put ? "Some of this was edited since" : `Some of this was edited after ${who}`)}</h2>
        <p>${overlaps.length === 1 ? "Keep the later edit here" : `Keep the later edits in these ${overlaps.length} places`}, or undo ${overlaps.length === 1 ? "it" : "them"} too? Everything else edited since stays either way.</p>
        ${overlaps.length > 1 ? `<div class="al-all"><button type="button" class="text-btn" data-all="keep">Keep all</button><button type="button" class="text-btn" data-all="undo">Undo all</button></div>` : ""}
        <ul class="al-list">${overlaps.map((o, i) => `<li><fieldset><legend>${esc(o.label || "A part of it")}</legend>
          ${line("Now", o.now, "It's gone")}${line(put ? "Put back" : "Before", o.before, "It wasn't there")}
          <div class="al-pick"><label><input type="radio" name="o${i}" value="keep" checked> Keep what's there now</label><label><input type="radio" name="o${i}" value="undo"> ${put ? "Put back here too" : "Undo it here too"}</label></div></fieldset></li>`).join("")}</ul>
        <div class="actions"><button type="button" class="btn" data-no>Cancel</button><button type="submit" class="btn primary">${put ? "Put back" : "Undo"}</button></div></form>`;
      document.body.append(d);
      let answer = null;
      d.querySelector("[data-no]").addEventListener("click", () => d.close());
      for (const b of d.querySelectorAll("[data-all]")) b.addEventListener("click", () => { for (const r of d.querySelectorAll(`input[value="${b.dataset.all}"]`)) r.checked = true; });
      d.querySelector("form").addEventListener("submit", (e) => {
        e.preventDefault();
        answer = Object.fromEntries(overlaps.map((o, i) => [o.key, d.querySelector(`input[name="o${i}"][value="undo"]`).checked ? "undo" : "keep"]));
        d.close();
      });
      d.addEventListener("keydown", (e) => e.stopPropagation());
      d.addEventListener("close", () => { d.remove(); resolve(answer); });
      d.showModal();
      d.querySelector("input")?.focus();
    });
  }

  // ---------- what changed

  // The change of an agent's that changed this place (b:<artboard>, n:<note>, i:<item>) by then (an answer's time):
  // its newest such one that began before, or null.
  function changeFor(key, at) {
    const t = Number.isFinite(at) ? at + 5000 : Infinity;
    return L.changes.find((c) => !c.undoes && Date.parse(c.startedAt || c.at) <= t && (c.places || []).some((p) => p.key === key))?.id ?? null;
  }
  // The first change to a place after at (ms): what was there then is its before.
  function changeSince(key, at) {
    return L.changes.filter((c) => !c.undoes && Date.parse(c.at || c.startedAt) > at && (c.places || []).some((p) => p.key === key)).at(-1)?.id ?? null;
  }
  // key: that place's part shown first, marked.
  let CD = null;       // code-diff.js, for a code render only
  async function openChanges(cid = null, { key = null } = {}) {
    if (A.type === "code") CD ||= await import("./code-diff.js");
    if (!L.changes.length) await load();
    const all = L.changes;
    if (!all.length) { toast("No agent has changed this yet"); return; }
    let at = Math.max(0, cid ? all.findIndex((c) => c.id === cid) : 0);
    const d = document.createElement("dialog");
    d.className = "oa-dialog al-dialog al-look";
    d.setAttribute("aria-labelledby", "al-look-t");
    document.body.append(d);
    d.addEventListener("close", () => d.remove());
    d.addEventListener("keydown", (e) => e.stopPropagation());
    d.addEventListener("click", async (e) => {
      if (e.target === d) return d.close();
      const b = e.target.closest?.("button");
      if (!b) return;
      if (b.dataset.step) { at += Number(b.dataset.step); draw(); }
      // (On a phone the card would sit over what is shown: it goes, the list in the title's menu still has it.)
      else if (b.dataset.show) { const p = parts[Number(b.dataset.show)]; d.close(); if (innerWidth <= 640 && !card.hidden) { L.dismiss(); render(); } out.go(p); }
      // A code render: those lines only, back as they were before the change, if they are still as it left them.
      else if (b.dataset.hunk) {
        const h = blocks[Number(b.dataset.hunk)];
        if (!h) return;
        b.disabled = true;
        try {
          const now = await (await fetch(`/api/artifacts/${encodeURIComponent(A.id)}/code`)).json();
          const all = [];
          for (let i = now.text.indexOf(h.now); i >= 0 && h.now; i = now.text.indexOf(h.now, i + 1)) all.push(i);
          const lineOf = (i) => now.text.slice(0, i).split("\n").length, i = all.sort((x, y) => Math.abs(lineOf(x) - h.at) - Math.abs(lineOf(y) - h.at))[0];
          if (i == null) { toast("Those lines were changed again since, so they weren't put back. Change them by hand.", { error: true }); b.disabled = false; return; }
          const r = await fetch(`/api/artifacts/${encodeURIComponent(A.id)}/code`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: now.text.slice(0, i) + h.was + now.text.slice(i + h.now.length), base: now.hash }) });
          if (!r.ok) throw new Error((await r.json().catch(() => null))?.error || "That didn't work. Try again.");
          b.textContent = "Put back";
          toast(`Put back line ${h.line} as it was`, { ms: 4000 });
        } catch (er) { b.disabled = false; toast(er.message, { error: true }); }
      }
      // That part only: the rest of the change stays, and so does this list, drawn again.
      else if (b.dataset.part) {
        const c = L.changes[at], p = parts[Number(b.dataset.part)];
        if (!c || !p) return;
        b.disabled = true;
        if (await post(c, { only: [p.key] })) toast(`Undone: ${p.label}`, { ms: 4000 });
        at = Math.max(0, L.changes.findIndex((x) => x.id === c.id));
        if (d.open) draw();
      }
      else if (b.dataset.do) {
        const c = L.changes[at];
        d.close();
        if (b.dataset.do === "undo") await takeBack(c); else if (b.dataset.do === "back") await putBack(c);
      }
    });
    let parts = [];
    // A code render's text: the lines that changed, each with a line around it, as the code's own Changes shows them.
    // undoable: each block has its own Undo, that puts back those lines only (undoLines).
    let blocks = [];
    const codeLines = (before, after, undoable) => {
      const lines = CD.diffLines(before ?? "", after ?? ""), list = CD.hunks(lines, 1);
      const first = (h) => { const l = h.lines.find((x) => x.op !== " "); return l?.b ?? l?.a ?? h.b; };
      blocks = list.map((h) => ({ was: h.lines.filter((l) => l.op !== "+").map((l) => l.text).join("\n"), now: h.lines.filter((l) => l.op !== "-").map((l) => l.text).join("\n"), at: h.b, line: first(h) }));
      let n = 0;
      const html = list.map((h, i) => (undoable ? `<div class="al-hunk"><span>Line ${first(h)}</span><button type="button" class="text-btn" data-hunk="${i}" title="Put back these lines as they were; the rest of the change stays">Undo these lines</button></div>` : "") + h.lines.map((l) => (++n > 400 ? "" : `<div class="al-cl${l.op === "+" ? " add" : l.op === "-" ? " del" : ""}"><span class="n">${l.op === "-" ? l.a : l.b ?? ""}</span><span class="op">${l.op === "-" ? "−" : l.op === "+" ? "+" : ""}</span><code>${esc(l.text.length > 300 ? `${l.text.slice(0, 300)}…` : l.text)}</code></div>`)).join("")).join(undoable ? "" : `<div class="al-cl gap">⋯</div>`);
      return `<div class="al-code-diff" role="table" aria-label="Changed lines">${html || `<div class="al-cl">No lines changed</div>`}</div>`;
    };
    const text = (p) => {
      if (A.type === "code" && (p.before != null || p.after != null)) { const c = L.changes[at]; return codeLines(p.before, p.after, undo && c && !c.undone && !c.lost && !c.first); }
      // A doc's words as they read (p.shown), not their Markdown; only their look changed: said so.
      const before = p.shown ? p.shown.before : p.before, after = p.shown ? p.shown.after : p.after;
      if (before == null && after == null) return "";
      if (before == null) return `<p class="al-text"><ins>${esc(after)}</ins></p>`;
      if (after == null) return `<p class="al-text"><del>${esc(before)}</del></p>`;
      if (before === after && p.look) {
        const said = lookWords(p.look);
        return said ? `<p class="al-sub">The words are the same; how it looks changed:</p><ul class="al-looks" title="${esc(`${p.look.before} → ${p.look.after}`)}">${said.map((l) => `<li>${esc(l.what)}: <del>${esc(l.before)}</del> <ins>${esc(l.after)}</ins></li>`).join("")}</ul>`
          : `<p class="al-sub">The words are the same; how it looks changed:</p><p class="al-text al-code"><del>${esc(p.look.before)}</del> <ins>${esc(p.look.after)}</ins></p>`;
      }
      if (before === after && p.before !== p.after) return `<p class="al-text">${esc(after.length > 320 ? after.slice(0, 300) + "…" : after)}</p><p class="al-sub">Only how it looks changed.</p>`;
      const [s, was, now, end] = middle(before, after);
      const head = s.length > 160 ? "…" + s.slice(-150) : s, tail = end.length > 160 ? end.slice(0, 150) + "…" : end;
      return `<p class="al-text">${esc(head)}${was ? `<del>${esc(was)}</del>` : ""}${now ? `<ins>${esc(now)}</ins>` : ""}${esc(tail)}</p>`;
    };
    async function draw() {
      const c = L.changes[at];
      if (!c) return d.close();
      const n = L.changes.length;
      const top = `<div class="al-h"><h2 id="al-look-t">${esc(`What ${nameOf(c.agent)} changed`)}</h2>${n > 1 ? `<span class="al-nav"><button type="button" class="icon-btn" data-step="-1" aria-label="Newer change" ${at ? "" : "disabled"}>${icon("left", 14)}</button><span>${at + 1} of ${n}</span><button type="button" class="icon-btn" data-step="1" aria-label="Older change" ${at < n - 1 ? "" : "disabled"}>${icon("right", 14)}</button></span>` : ""}</div>
        <p class="al-sub">${esc([relTime(c.at) === "now" ? "Just now" : relTime(c.at), c.summary].filter(Boolean).join(" · "))}</p>`;
      const state = c.undone ? `Undone by ${c.undone.by?.name || "someone"}` : c.lost ? `Can't be undone on its own any more: ${c.lost}` : c.first ? `How ${nameOf(c.agent)} first wrote it` : "";
      const foot = `<div class="actions"><span class="al-state">${esc(state)}</span><button type="button" class="btn" data-do="close">Close</button>${undo && c.undone?.change ? `<button type="button" class="btn primary" data-do="back">Put back</button>` : undo && !c.undone && !c.lost && !c.first ? `<button type="button" class="btn primary" data-do="undo">Undo this change</button>` : ""}</div>`;
      const body = (html) => { d.innerHTML = `${top}${html}${foot}`; };
      if (!d.childNodes.length) body(`<p class="al-wait">Loading…</p>`);
      let full = null;
      try { full = await req("GET", `/changes/${enc(c.id)}`); } catch (e) { if (L.changes[at]?.id === c.id) body(`<p class="al-wait">${esc(e.message)}</p>`); return; }
      if (L.changes[at]?.id !== c.id) return;
      parts = full.parts || [];
      // A part on its own, where the rest stays: an artboard, a note, an item, a slide; not a doc's words or a sheet's cells.
      const one = undo && ["design", "whiteboard", "slides", "doc"].includes(A.type) && !c.undone && !c.lost && !c.first && parts.length > 1;
      body(`${full.overlaps?.length ? `<p class="al-note">${full.overlaps.length === 1 ? "One part was" : `${full.overlaps.length} parts were`} edited since. Undo asks what to do there.</p>` : ""}
        <ul class="al-list">${parts.map((p, i) => `<li${key && p.key === key ? ' class="al-focus"' : ""}><div class="al-p"><span class="al-what" data-what="${esc(p.what)}">${esc(WHAT[p.what] || p.what)}</span><strong>${esc(A.type === "code" ? A.title || p.label : p.label)}</strong>${p.section && p.section !== p.label ? `<span class="al-in">in ${esc(p.section)}</span>` : ""}${out.can(p) ? `<button type="button" class="text-btn" data-show="${i}" aria-label="${esc(`Show ${p.label}`)}">Show</button>` : ""}${one && (/^[bnis]:/.test(p.key || "") || p.tab != null) ? `<button type="button" class="text-btn al-one" data-part="${i}" aria-label="${esc(`Undo ${p.label} only`)}" title="Undo this part only">Undo</button>` : ""}</div>${text(p)}</li>`).join("") || `<li class="al-wait">Nothing of it is left.</li>`}</ul>`);
    }
    d.showModal();
    await draw();
    d.querySelector(".al-focus")?.scrollIntoView({ block: "nearest" });
  }

  // ---------- events

  // The page reads what changed after the event, so the outline waits for it to be there.
  function outline(places) {
    if (!places?.length || document.visibilityState === "hidden") return;
    const was = out.ready();
    let tries = 0;
    const go = () => { let ok = true; try { ok = out.mark(places, was); } catch (e) { console.error(e); } if (!ok && ++tries < 10) setTimeout(go, 300); };
    setTimeout(go, 350);
  }
  function onEvent(evt) {
    heard++;
    L.event(evt, { mine: evt.client === CLIENT });
    if (evt.state !== "undone") outline(evt.places);
    render();
  }
  let heard = 0;
  async function load() {
    for (let i = 0; i < 3; i++) {
      const at = heard;
      let list;
      try { list = await req("GET", ""); } catch { break; }
      if (at !== heard) continue;                 // an event came in meanwhile: what was read may be older
      outline(L.load(list));
      if (firstRead) { firstRead = false; L.dismiss(); }
      break;
    }
    render();
  }

  // With a phone's keyboard up there is no room for the card: it comes back when the keyboard goes.
  const vv = globalThis.visualViewport;
  vv?.addEventListener("resize", () => card.classList.toggle("al-kb", innerWidth <= 640 && keyboardUp()));

  load();
  // A page in the background has its timers held back by the browser: what it says is drawn again as it comes back,
  // so "is writing" never outlasts the agent there either.
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") render(); });
  globalThis.addEventListener?.("pageshow", () => render());
  globalThis.addEventListener?.("focus", () => render());
  // An earlier version was restored: the agents' changes on the card were made to what isn't there any more, so the card
  // and its Undo go (their versions stay in the history).
  function restored() { L.dismiss(); render(); }
  return { onEvent, load, openChanges, changeFor, changeSince, restored, get has() { return L.changes.length > 0; }, _live: L };
}
