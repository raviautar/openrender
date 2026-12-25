// A chart drawn from a sheet (viewer/chart-from.js), or a number from a sheet's cell or sum (viewer/sheet-figures.js),
// says in one quiet line over its slide when the sheet no longer has what it shows: which chart or number, which sheet,
// what differs; with one click to draw the chart again, or to take the slide's numbers from the sheet as it is now. That
// goes through the deck's own run(), so Undo takes it back. Its × says no for the sheet as it is now. When slides other
// than the shown one are behind too, it is said once for the whole deck: one line, and Take them all puts every slide's
// numbers and charts as their sheets say now, in one run (one Undo).
//
// chartLine({stage, id, readOnly, slide(): {id, file, hash} | null, slides(): [{id, file, hash, plain}], run(ops, label),
//   look(): Promise<look>, slideW(), shown()})
//   -> {check(force?), onOther(evt)}
//
// A slide's file is asked for once per hash, and not at all where plain says that nothing in it is from a sheet: a check
// comes with every change of the deck, and one call per slide each time held the next save up for seconds on the site.

import { icon, esc, toast, confirmDialog } from "./ui.js";
import { staleCharts, redraw, chartTags, chartFrom } from "./chart-from.js";

// What reads the numbers a slide has from a sheet: loaded with the first slide that has any, or a chart from one.
let figureTags, staleFigures, setFigure, sayFigure, valuesGot, reading = null;
const loadFigures = () => (reading ||= import("./sheet-figures.js").then((m) => { ({ figureTags, staleFigures, setFigure, sayFigure, valuesGot } = m); }, (e) => { reading = null; throw e; }));

const enc = encodeURIComponent;
const FROM_SHEET = /data-oa-(chart|from)/;
const quote = (t) => `“${t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t}”`;
const getJson = (url) => fetch(url).then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || `${r.status}`); return j; });

// A range of the sheet (GET sheet/values), as chart-from.js and sheet-figures.js ask for it: {rows: as shown, values: what the
// cells hold, at: when, sheet: its tab}; with at (when the slide read it), where its cells are now: followed, gone or lost.
export const sheetRows = (sheet, tab, range, at = null) => getJson(`/api/artifacts/${enc(sheet)}/sheet/values?${new URLSearchParams({ range, raw: "1", ...(tab ? { sheet: tab } : {}), ...(at ? { since: `${at.run}:${at.seq}` } : {}) })}`).then(async (j) => { await loadFigures(); return valuesGot(j); });

// The line's words: {lead, it}.
export function sayBehind(c, sheetTitle) {
  const what = c.spec.title ? `The chart ${quote(c.spec.title)}` : "This slide's chart";
  return { lead: `${what} no longer matches its sheet`, it: c.now ? `${c.changes.join("; ")}.` : c.gone ? `${c.gone}.` : "its numbers can't be read from the sheet now.", sheet: sheetTitle };
}
// The same for the whole deck: deck [{n: the slide's number, list: its charts behind, numbers}] -> {lead, it, sheet, take}.
export function sayDeck(deck, titleOf) {
  const charts = deck.reduce((t, d) => t + d.list.length, 0), nums = deck.reduce((t, d) => t + d.numbers.length, 0), all = charts + nums;
  const sids = new Set(deck.flatMap((d) => [...d.list.map((c) => c.spec.from.sheet), ...d.numbers.map((f) => f.from.sheet)]));
  const what = [nums ? (nums === 1 ? "a number" : `${nums} numbers`) : "", charts ? (charts === 1 ? "a chart" : `${charts} charts`) : ""].filter(Boolean).join(" and ").replace(/^a/, "A");
  const where = deck.length === 1 ? `slide ${deck[0].n}` : deck.length <= 4 ? `slides ${deck.slice(0, -1).map((d) => d.n).join(", ")} and ${deck.at(-1).n}` : `${deck.length} slides`;
  const said = deck.flatMap((d) => [...d.list.map((c) => `slide ${d.n}: ${c.spec.title ? `the chart ${quote(c.spec.title)}` : "its chart"}`), ...d.numbers.map((f) => `slide ${d.n}: ${sayFigure(f)}`)]);
  return {
    lead: `${what} on ${where} ${all === 1 ? "no longer matches its sheet" : sids.size === 1 ? "no longer match their sheet" : "no longer match their sheets"}`,
    it: `${said.slice(0, 3).join("; ")}${said.length > 3 ? "; …" : ""}.`, sheet: sids.size === 1 ? { id: [...sids][0], title: titleOf([...sids][0]) } : null,
    take: deck.reduce((t, d) => t + d.list.filter((c) => c.now).length + d.numbers.filter((f) => f.now != null).length, 0),
  };
}
// The same for the numbers of one slide from one sheet: {lead, it, take: how many can be taken in}.
export function sayNumbers(list, sheetTitle) {
  const take = list.filter((f) => f.now != null).length;
  return { lead: list.length === 1 ? "A number on this slide no longer matches its sheet" : `${list.length} numbers on this slide no longer match their sheet`,
    it: `${list.slice(0, 3).map(sayFigure).join("; ")}${list.length > 3 ? "; …" : ""}.`, sheet: sheetTitle, take };
}

export function chartLine({ stage, id, readOnly = false, slide, slides = null, run, look, slideW = () => 1920, shown = () => {} }) {
  const line = document.createElement("div");
  line.className = "deck-from-doc chart-behind";
  line.setAttribute("role", "status");
  line.hidden = true;
  stage.append(line);
  let got = null, busy = false, asked = { key: null, at: 0, found: null }, timer = null;
  const no = new Set();             // "file|chart|numbers now" the person said no to
  const sheets = new Set();         // the sheets the shown slide's charts are from, for onOther
  const titles = new Map();

  const keyOf = (file, c) => (c.spec ? `${file}|${c.index}|${JSON.stringify(c.now?.series || null)}` : `${file}|n${c.index}|${c.now}`);
  // got: {slide, list: the charts behind, numbers: the figures behind, of the first sheet that has any}, or {deck: [{slide,
  // n, list, numbers}]} when slides other than the shown one are behind
  function paint() {
    const was = line.hidden ? -1 : line.offsetHeight;
    const c = got?.list?.[0], nums = got?.numbers || [];
    const x = (sid) => `<button type="button" class="icon-btn deck-imported-x" aria-label="Not now" data-tip="Not now: it isn't said again for the sheet as it is">${icon("x", 14)}</button>`;
    if (got?.deck && !readOnly) {
      const s = sayDeck(got.deck, (sid) => titles.get(sid) || "the sheet");
      line.innerHTML = `<span class="lead">${esc(s.lead)}${s.sheet ? ` <a href="/a/${enc(s.sheet.id)}">${esc(quote(s.sheet.title))}</a>` : ""}:</span><span class="it">${esc(s.it)}</span>`
        + (s.take ? `<button type="button" class="text-btn" data-all ${busy ? "disabled" : ""}>${busy ? "Taking them in…" : s.take === 1 ? "Take it in" : "Take them all"}</button>` : "") + x();
      line.hidden = false;
    } else if ((!c && !nums.length) || readOnly) line.hidden = true;
    else if (c) {
      const s = sayBehind(c, titles.get(c.spec.from.sheet) || "the sheet");
      line.innerHTML = `<span class="lead">${esc(s.lead)} <a href="/a/${enc(c.spec.from.sheet)}">${esc(quote(s.sheet))}</a>:</span><span class="it">${esc(s.it)}</span>`
        + (c.now ? `<button type="button" class="text-btn" data-redraw ${busy ? "disabled" : ""}>${busy ? "Drawing it…" : "Draw it again"}</button>` : "") + x();
      line.hidden = false;
    } else {
      const s = sayNumbers(nums, titles.get(nums[0].from.sheet) || "the sheet");
      line.innerHTML = `<span class="lead">${esc(s.lead)} <a href="/a/${enc(nums[0].from.sheet)}">${esc(quote(s.sheet))}</a>:</span><span class="it">${esc(s.it)}</span>`
        + (s.take ? `<button type="button" class="text-btn" data-take ${busy ? "disabled" : ""}>${busy ? "Taking it in…" : s.take === 1 ? "Take the new number" : "Take the new numbers"}</button>` : "") + x();
      line.hidden = false;
    }
    if ((line.hidden ? -1 : line.offsetHeight) !== was) shown();
  }
  const fileAt = (file) => `/api/artifacts/${enc(id)}/files/project/${enc(file)}`;
  const textOf = (file) => fetch(fileAt(file), { cache: "no-store" }).then((r) => (r.ok ? r.text() : ""));

  // file -> {hash, text: a promise of its words, "" when nothing in them is from a sheet}
  const texts = new Map();
  function heldText(x) {
    if (x.plain) return "";
    const had = texts.get(x.file);
    if (had && x.hash != null && had.hash === x.hash) return had.text;
    const text = fetch(fileAt(x.file), { cache: "no-store" }).then((r) => { if (!r.ok) throw new Error(`${r.status}`); return r.text(); }).then((t) => (FROM_SHEET.test(t) ? t : ""));
    texts.set(x.file, { hash: x.hash, text });
    text.catch(() => { if (texts.get(x.file)?.text === text) texts.delete(x.file); });
    return text;
  }

  // A sheet's range read once in a check, however many numbers and charts on the slides read it.
  const memo = () => { const m = new Map(); return (sheet, tab, range, at) => { const k = `${sheet}|${tab || ""}|${range}|${at ? `${at.run}:${at.seq}` : ""}`; if (!m.has(k)) m.set(k, sheetRows(sheet, tab, range, at)); return m.get(k); }; };
  // Every slide's charts and numbers against their sheets (again after 4 s, or when asked to): [{slide, n, list, numbers}].
  async function behindIn(all, force) {
    const key = all.map((x) => `${x.file}:${x.hash}`).join(",");
    if (!force && asked.key === key && asked.found && Date.now() - asked.at < 4000) return asked.found;
    const get = memo(), found = [];
    sheets.clear();
    for (let i = 0; i < all.length; i++) {
      const x = all[i];
      let text = "";
      try { text = await heldText(x); } catch { continue; }
      if (!text) continue;
      try { await loadFigures(); } catch { continue; }
      const froms = [...chartTags(text).map((t) => chartFrom(t.spec)), ...figureTags(text).map((t) => t.from)].filter(Boolean);
      for (const f of froms) sheets.add(f.sheet);
      if (!froms.length) continue;
      const list = (await staleCharts(text, get).catch(() => [])).filter((c) => !no.has(keyOf(x.file, c)));
      const numbers = (await staleFigures(text, get).catch(() => [])).filter((f) => !no.has(keyOf(x.file, f)));
      if (list.length || numbers.length) found.push({ slide: x, n: i + 1, list, numbers });
    }
    asked = { key, at: Date.now(), found };
    return found;
  }

  async function check(force = false) {
    const s = slide();
    if (readOnly || busy || !s) { if (got) { got = null; paint(); } return; }
    const all = slides?.() || [s];
    const found = await behindIn(all.some((x) => x.file === s.file) ? all : [...all, s], force);
    if (slide()?.file !== s.file) return;             // another slide by now: its own check paints
    for (const sid of sheets) if (!titles.has(sid)) titles.set(sid, (await getJson(`/api/artifacts/${enc(sid)}`).catch(() => null))?.title || "the sheet");
    const here = found.find((d) => d.slide.file === s.file);
    if (!found.length) got = null;
    else if (found.length === 1 && here) {
      let numbers = here.numbers;
      if (numbers.length) numbers = numbers.filter((f) => f.from.sheet === numbers[0].from.sheet);
      got = { slide: s, list: here.list, numbers };
    } else got = { deck: found };
    paint();
  }

  // Every slide's numbers and charts as their sheets say now, in one run: one Undo takes it all back.
  async function takeAll(deck = got?.deck) {
    if (!deck || busy) return;
    busy = true;
    paint();
    let n = 0, c = 0, k = 0;
    try {
      const done = await run(async () => {
        const get = memo(), lk = { ...(await look()), slideW: slideW() }, ops = [];
        for (const d of deck) {
          const was = await textOf(d.slide.file);
          let text = was;
          for (const it of (await staleCharts(text, get)).reverse()) if (it.now && !no.has(keyOf(d.slide.file, it))) { text = redraw(text, it.index, it.now, lk); c++; }
          for (const f of (await staleFigures(text, get)).reverse()) if (f.now != null && !no.has(keyOf(d.slide.file, f))) { text = setFigure(text, f.index, f.now, f.to); n++; }
          if (text !== was) ops.push({ op: "slide.html", slide: d.slide.id, html: text });
        }
        k = ops.length;
        return ops;
      }, "Take the sheets' numbers on every slide");
      const what = [n ? (n === 1 ? "1 number" : `${n} numbers`) : "", c ? (c === 1 ? "1 chart" : `${c} charts`) : ""].filter(Boolean).join(" and ");
      if (done) toast(`${what} on ${k === 1 ? "1 slide" : `${k} slides`} ${n + c === 1 ? "is" : "are"} as the sheets say now. Undo takes it all back.`, { ms: 6000 });
    } catch (e) { toast(e.message, { error: true }); }
    finally { busy = false; got = null; paint(); check(true); }
  }

  async function again() {
    const c = got?.list[0], s = got?.slide;
    if (!c?.now || busy) return;
    busy = true;
    paint();
    try {
      const done = await run(async () => {
        const text = await textOf(s.file);
        const now = await staleCharts(text, sheetRows);
        const it = now.find((x) => x.index === c.index) || now[0];
        if (!it?.now) return [];
        return [{ op: "slide.html", slide: s.id, html: redraw(text, it.index, it.now, { ...(await look()), slideW: slideW() }) }];
      }, "Draw the chart again from its sheet");
      if (done) toast("The chart has the sheet's numbers now. Undo takes it back.", { ms: 6000 });
    } catch (e) { toast(e.message, { error: true }); }
    finally { busy = false; got = null; paint(); check(true); }
  }

  // The slide's numbers from that sheet, each as the sheet says now.
  async function take() {
    const s = got?.slide, sid = got?.numbers?.[0]?.from.sheet;
    if (!sid || busy) return;
    busy = true;
    paint();
    let n = 0;
    const many = got.numbers.filter((f) => f.now != null).length > 1;
    try {
      const done = await run(async () => {
        let text = await textOf(s.file);
        for (const f of (await staleFigures(text, sheetRows)).reverse()) if (f.now != null && f.from.sheet === sid) { text = setFigure(text, f.index, f.now, f.to); n++; }
        return n ? [{ op: "slide.html", slide: s.id, html: text }] : [];
      }, many ? "Take the new numbers from the sheet" : "Take the new number from the sheet");
      if (done) toast(`${n === 1 ? "The number is" : `${n} numbers are`} as the sheet says now. Undo takes it back.`, { ms: 6000 });
    } catch (e) { toast(e.message, { error: true }); }
    finally { busy = false; got = null; paint(); check(true); }
  }

  line.addEventListener("click", (e) => {
    if (e.target.closest("[data-redraw]")) { again(); return; }
    if (e.target.closest("[data-take]")) { take(); return; }
    if (e.target.closest("[data-all]")) { takeAll(); return; }
    if (!e.target.closest(".deck-imported-x") || !got) return;
    if (got.deck) for (const d of got.deck) for (const it of [...d.list, ...d.numbers]) no.add(keyOf(d.slide.file, it));
    else for (const it of got.list.length ? [got.list[0]] : got.numbers) no.add(keyOf(got.slide.file, it));
    got = null;
    paint();
    check(true);
  });
  // Back on the page (from the sheet, in another tab): asked again.
  const back = () => { if (!document.hidden) check(true); };
  addEventListener("focus", back);
  document.addEventListener("visibilitychange", back);
  // Before the deck goes out (PDF, PowerPoint, a picture, a show): figures older than their sheets are said, with one
  // press to take them first; nothing is changed unless asked. -> false when he would rather not go on.
  async function beforeOut() {
    if (readOnly || busy || !slides) return true;
    let found = [];
    try { found = await behindIn(slides() || [], true); } catch { return true; }
    const deck = found.map((d) => ({ ...d, list: d.list.filter((c) => c.now), numbers: d.numbers.filter((f) => f.now != null) })).filter((d) => d.list.length || d.numbers.length);
    if (!deck.length) return true;
    for (const sid of sheets) if (!titles.has(sid)) titles.set(sid, (await getJson(`/api/artifacts/${enc(sid)}`).catch(() => null))?.title || "the sheet");
    const said = sayDeck(deck, (sid) => titles.get(sid) || "the sheet");
    const a = await confirmDialog({ title: `${said.lead} ${said.sheet ? quote(said.sheet.title) : ""}`.trim(), body: `${said.it} Take the sheet's numbers first?`, confirm: "Take them, then go on", other: "Go on as it is" });
    if (a === false) return false;
    if (a === true) await takeAll(deck);
    return true;
  }
  return {
    check,
    beforeOut,
    // A sheet a shown chart is from changed (this server's events): asked again a moment later, once.
    onOther(evt) {
      if (!sheets.has(evt.id) || !/^(changed|renamed)$/.test(evt.type)) return;
      clearTimeout(timer);
      timer = setTimeout(() => check(true), 1200);
    },
  };
}
