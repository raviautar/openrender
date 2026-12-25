// OpenRender decks: an older version, shown in the version history's frame (slides.js with ?version=), marked against
// the version before it, now, or another (?compare=<version id>|now, picked in the bar outside: versions.js): its slides
// in the strip and the grid new, gone, moved or changed, a line where the other has slides this one doesn't; on a slide
// that changed, those boxes outlined. What changed in all, and on the slide shown which words and boxes, is said to
// the bar outside (behind its "Changes").
// The deck's slides are compared by their hashes (deck-compare.js), so only the slide shown has its two files read.

import { esc, SHOWN_VERSION } from "./ui.js";
import { compareDecks, deckMarks, deckWords, compareSlides, slideTitle, slideWords } from "./deck-compare.js";

const enc = encodeURIComponent;
const when = (v) => (v.current ? "Now" : v.name ? `“${v.name}”` : new Date(v.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }));
const pathKey = (p) => (p || []).join(".");

// host: {A, slides(), current(), overlay, toScreen(x, y), zoom(), layers(file), rects(file, paths), render()}
export function initDeckCompare(host) {
  const id = host.A.id, base = `/api/artifacts/${enc(id)}`;
  const want = new URLSearchParams(location.search).get("compare") || "";
  const C = { ready: false, marks: null, said: "", other: null, side: "newer", labels: null, slide: null, list: null, texts: new Map() };
  // (what changed on the slide shown goes to the bar outside, behind its "Changes": nothing here covers the slide)
  const outlines = document.createElement("div");
  outlines.className = "vc-boxes";
  host.overlay.append(outlines);
  let saidSlide = null;
  const card = { set hidden(h) { if (h && saidSlide !== "") { saidSlide = ""; tellSlide(""); } } };

  const get = async (url) => { const r = await fetch(url, { cache: "no-store" }); const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || r.statusText); return j; };
  const tell = (text) => { try { parent.postMessage({ oa: "vh-said", version: SHOWN_VERSION, text }, location.origin); } catch {} };
  const tellSlide = (slide) => { try { parent.postMessage({ oa: "vh-said", version: SHOWN_VERSION, slide }, location.origin); } catch {} };

  (async () => {
    try {
      const list = await get(`${base}/versions`);
      const i = list.findIndex((v) => v.id === SHOWN_VERSION);
      const o = want === "now" ? list.find((v) => v.current) : want ? list.find((v) => v.id === want) : list[i + 1];
      const shown = await get(`${base}/versions/${enc(SHOWN_VERSION)}/deck`);
      if (!o) { C.said = "The first version"; tell(C.said); return; }
      const other = o.current ? await get(`${base}/deck`) : await get(`${base}/versions/${enc(o.id)}/deck`);
      const newer = list.indexOf(o) > i ? "shown" : "other";
      const older = newer === "shown" ? other : shown, nw = newer === "shown" ? shown : other;
      const t0 = performance.now();
      const cmp = compareDecks(older, nw);
      C.side = newer === "shown" ? "newer" : "older";
      C.marks = deckMarks(cmp, older, nw, C.side);
      C.cmp = cmp; C.other = o; C.otherDeck = other;
      C.labels = { older: when(newer === "shown" ? o : list[i]), newer: when(newer === "shown" ? list[i] : o) };
      C.ms = performance.now() - t0;
      const say = (words) => { C.said = `${words[0].toUpperCase()}${words.slice(1)}, from ${C.labels.older} to ${C.labels.newer}`; tell(C.said); };
      C.ready = true;
      say(cmp.said);
      host.render();
      // ... and which slides those are that only one side has: their titles, from their files (up to four a kind are named)
      const titles = new Map(), sides = { new: [nw, newer], gone: [older, newer === "shown" ? "other" : "shown"] };
      await Promise.all(Object.entries(sides).flatMap(([kind, [from, side]]) => (cmp.which[kind].length > 4 ? [] : cmp.which[kind]).map(async (k) => {
        const t = slideTitle(await text(side === "shown" ? SHOWN_VERSION : o.current ? null : o.id, from.deck.slides[k - 1].file));
        if (t) titles.set(`${kind} ${k}`, t);
      }))).catch(() => {});
      if (titles.size) say(deckWords(cmp.which, titles));
    } catch (e) { C.said = ""; tell(""); }
  })();

  // A slide in the strip or the grid (el), at index i: its mark, and a line above it where the other has slides.
  function markItem(el, file, i) {
    el.classList.remove("v-new", "v-gone", "v-changed", "v-moved", "v-gap-new", "v-gap-gone", "v-gap-end-new", "v-gap-end-gone");
    el.removeAttribute("data-vtip");
    if (!C.ready) return;
    const k = C.marks.files.get(file), g = C.marks.gaps.get(i), n = host.slides().length, end = i === n - 1 ? C.marks.gaps.get(n) : null;
    if (k) el.classList.add(`v-${k}`);
    if (g) el.classList.add(`v-gap-${g.kind}`);
    if (end) el.classList.add(`v-gap-end-${end.kind}`);
    const tips = [];
    if (k) tips.push(k === "new" ? `Not in ${C.labels.older}` : k === "gone" ? `Not in ${C.labels.newer}` : k === "moved" ? "Moved" : "Changed");
    if (g) tips.push(`${g.n === 1 ? "A slide" : `${g.n} slides`} before this one only in ${when(C.other)}`);
    if (end) tips.push(`${end.n === 1 ? "A slide" : `${end.n} slides`} after this one only in ${when(C.other)}`);
    if (tips.length) el.setAttribute("data-vtip", tips.join(". "));
    el.title = tips.join(". ");
  }

  // The slide shown: what changed on it, in a line, and its boxes outlined.
  async function shown() {
    const s = host.current();
    if (!C.ready || !s) { card.hidden = true; outlines.replaceChildren(); return; }
    const k = C.marks.files.get(s.file);
    if (C.slide?.file !== s.file) { C.slide = { file: s.file, list: null }; outlines.replaceChildren(); }
    if (!k) { card.hidden = true; outlines.replaceChildren(); return; }
    if (k !== "changed") { show(k === "new" ? `This slide is new: it isn't in ${C.labels.older}` : k === "gone" ? `This slide is gone: it isn't in ${C.labels.newer}` : "This slide moved; nothing on it changed"); return; }
    if (!C.slide.list) {
      const at = C.slide;
      const mine = await text(SHOWN_VERSION, s.file);
      const o = C.otherDeck.deck.slides.find((x) => (x.id || x.file) === (s.id || s.file));
      const theirs = o ? await text(C.other.current ? null : C.other.id, o.file) : "";
      if (C.slide !== at) return;
      at.list = C.side === "newer" ? compareSlides(theirs, mine) : compareSlides(mine, theirs);
      const n = C.cmp.slides.get(s.id || s.file);
      at.words = (n?.notes ? "Its notes changed. " : "") + slideWords(at.list) + (n?.moved ? ". It moved too" : "");
    }
    show(`On this slide: ${C.slide.words}`);
    outline();
  }
  async function text(version, file) {
    const key = `${version || "now"} ${file}`;
    if (!C.texts.has(key)) C.texts.set(key, fetch(version ? `/a/${enc(id)}/v/${enc(version)}/files/project/${file.split("/").map(enc).join("/")}` : `/a/${enc(id)}/files/project/${file.split("/").map(enc).join("/")}`, { cache: "no-store" }).then((r) => (r.ok ? r.text() : "")).catch(() => ""));
    return C.texts.get(key);
  }
  function show(words) {
    if (saidSlide === words) return;
    saidSlide = words;
    tellSlide(words);
  }
  // The boxes the list names, on this side's slide, outlined where they are now on the screen.
  async function outline() {
    const at = C.slide;
    if (!at?.list?.length) return;
    const pathOf = (x) => (C.side === "newer" ? x.pathNew : x.pathOld);
    const want = at.list.filter((x) => pathOf(x));
    if (!want.length) return;
    const nodes = await host.layers(at.file).catch(() => []);
    const run = new Map(nodes.filter((n) => n.src).map((n) => [pathKey(n.src), n.run]));
    const runs = want.map((x) => run.get(pathKey(pathOf(x)))).filter(Boolean);
    if (!runs.length) return;
    const rects = await host.rects(at.file, runs).catch(() => null);
    if (C.slide !== at || !rects) return;
    at.rects = rects.filter((r) => r && (r.w || r.h));
    draw();
  }
  function draw() {
    outlines.replaceChildren();
    const at = C.slide;
    if (!at?.rects || host.current()?.file !== at.file) return;
    for (const r of at.rects) {
      const a = host.toScreen(r.x, r.y), z = host.zoom();
      const b = document.createElement("div");
      b.className = "vc-box";
      Object.assign(b.style, { left: a.x - 3 + "px", top: a.y - 3 + "px", width: r.w * z + 6 + "px", height: r.h * z + 6 + "px" });
      outlines.append(b);
    }
  }

  return { markItem, shown, draw, get said() { return C.said; }, get ms() { return C.ms; } };
}
