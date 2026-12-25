// OpenRender: a render as a picture, for whoever can't see the page (an agent checking its own work): an artboard, a
// slide, a canvas page, a sheet, a dashboard, a doc, a design system or a code render, taken by the server's own Chrome
// or Chromium (the one lib/thumbs.mjs found). What is taller than a part comes in parts. No dependencies.
//
//   openLook({store, browser, origin, hold, pageAt}) -> {
//     look(id, {board, slide, page, sheet, part, width, theme, format, tweaks, params, saved}) -> {image, type, w, h, part, parts, what, notes, aside?}
//     look(null, {url, width, steps, part, format}) a page on this computer (127.0.0.1, localhost, [::1]): what an agent built
//     run(id, {of, params, watch, saved})   opens a dashboard or a code render once, so it reports how it ran
//                  (viewer/dash.js, viewer/code.js) -> {why?: why it couldn't, report?}. of: what is run (the last write);
//                  a run of something older isn't shared. With a dashboard's filters (params) the report is the answer,
//                  and is kept nowhere. watch: seconds a code render is watched
//   }
//   saved: a code render may read what it saved for the person on this computer (never write it)
//   }
//
// A sheet comes in parts of whole rows and columns, with what is below and beside the picture and the texts that are cut
// off in notes (lib/sheet-look.mjs).
// notes: what is wrong to the eye and can be measured on an artboard or a slide: words cut off, past the edge, or on
// top of other words, a table past its column, an artboard much taller or shorter than what is on it. aside: what was
// asked for and does nothing here.

import fs, { exportsDir } from "./files.mjs";
import os from "node:os";
import path from "node:path";
import { StoreError } from "./store.mjs";
import { pdfPages } from "./docs.mjs";
import { openCdp } from "./cdp.mjs";
import { cssOf } from "../viewer/tweaks.js";
import { readCodeMeta } from "./code-files.mjs";
import { readModel } from "./sheet-files.mjs";
import { gridOf, gridPart } from "./sheet-look.mjs";
import { launchArgs, logBrowserFailure, sweep } from "./thumbs.mjs";

const PHONE = 390;
const PART = 1400;             // how much of a tall page one picture holds, in its own pixels
const SIDE = 1568;             // the longest side of a picture: what a model sees without it being made smaller again
const READ = 0.6;             // a design's or a whiteboard's page shown smaller than this is cut into parts: its notes can be read in them
const TALL = 14000;            // the tallest page laid out whole
const OVER = 12;               // slides in one picture of a whole deck
const ARGS = ["--headless", "--disable-gpu", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
  "--disable-background-networking", "--disable-sync", "--use-mock-keychain"];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function openLook({ store, browser, origin, hold = async () => [], pageAt, stillUrl }) {
  // Where an export's work goes: the person's own folder on a shared server (lib/files.mjs), asked for each time.
  const base = () => exportsDir();
  let running = 0;
  const live = new Set();       // the browsers open now
  const waiting = [];
  // Two browsers at once, the rest in turn.
  const turn = () => (running < 2 ? (running++, Promise.resolve()) : new Promise((r) => waiting.push(r)));
  const free = () => { const next = waiting.shift(); if (next) next(); else running--; };

  // Links between artboards that lead nowhere, which nobody sees until they click.
  function deadLinks(id, dir, canvas, files) {
    const there = new Set(Object.keys(canvas.boards || {})), out = [];
    for (const f of files) {
      let html;
      try { html = fs.readFileSync(path.join(store.rootOf(id), dir, f), "utf8"); } catch { continue; }
      const gone = [...new Set([...html.matchAll(/<a\b[^>]*?\bhref\s*=\s*["'](?:\.\/)?([\w.-]+\.dc\.html)(?:#[^"']*)?["']/gi)].map((m) => m[1]))].filter((t) => !there.has(t));
      if (gone.length) out.push(`${f} links to ${gone.join(" and ")}, which ${gone.length === 1 ? "isn't" : "aren't"} there`);
    }
    return out.slice(0, 12);
  }
  // A design's tweaks turned to other values, for this picture only.
  function tweaked(id, values) {
    const t = store.readTweaks(id), known = new Set(t.tweaks.map((x) => x.id));
    for (const k of Object.keys(values)) if (!known.has(k)) throw new StoreError(404, `no tweak ${JSON.stringify(k)}; the tweaks are ${[...known].join(", ") || "none yet"}`);
    return cssOf(t.tweaks, { ...t.values, ...values });
  }

  // Where a picture is taken from: {url, w, h, what, until?, tall?, measure?, apart?}.
  function where(id, o) {
    if (o.url != null) return pageHere(o);
    const a = store.get(id), at = `${origin()}/a/${encodeURIComponent(id)}`, files = `${at}/files/`;
    const width = Math.min(2560, Math.max(320, Math.round(Number(o.width)) || 1280));
    if (o.tweaks && !(a.type === "design" && o.board)) throw new StoreError(400, `tweaks show on one board of a design: ${a.type === "design" ? "give board too" : `${id} is a ${a.type}`}`);
    const dark = o.theme === "dark" ? "&theme=dark" : "";
    const params = o.params && Object.keys(o.params).length ? o.params : null;
    if (params && a.type !== "data") throw new StoreError(400, `params are a dashboard's filters; ${id} is a ${a.type}`);
    if (o.draft && a.type !== "data") throw new StoreError(400, `only a dashboard has drafts; ${id} is a ${a.type}`);
    const steps = o.steps == null ? null : checkSteps(o.steps);
    if (steps && a.type !== "data" && !(a.type === "design" && o.board) && (a.type !== "code" || !["html", "react"].includes(readCodeMeta(store.rootOf(id)).kind))) throw new StoreError(400, `steps go with a web page, a React component, a dashboard or a design's board (with board); ${id} is ${a.type === "code" ? `a ${readCodeMeta(store.rootOf(id)).kind} render` : `a ${a.type}`}${a.type === "design-system" ? ": dark: true shows its second theme, part the rest of it" : ""}`);
    if (a.type === "design" && o.board) {
      const { canvas } = store.readCanvas(id), file = /\.dc\.html$/i.test(o.board) ? o.board : `${o.board}.dc.html`;
      const b = canvas.boards?.[file];
      if (!b) throw new StoreError(404, `no board ${file}; the boards are ${Object.keys(canvas.boards || {}).join(", ") || "none yet"}`);
      const dir = a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "";
      const url = (f) => files + (dir + f).split("/").map(encodeURIComponent).join("/");
      // With steps it is used as in play mode: a link to another board opens that board, and the picture is where they ended.
      const boards = steps ? Object.fromEntries(Object.entries(canvas.boards).map(([f, x]) => [f, { url: url(f), w: Math.max(1, Math.round(x.w)), h: Math.max(1, Math.round(x.h)), title: x.title || "" }])) : null;
      return { url: url(file), w: Math.max(1, Math.round(b.w)), h: Math.max(1, Math.round(b.h)), measure: true, what: `artboard ${file}${steps ? ` after ${steps.length} step${steps.length === 1 ? "" : "s"}` : ""}`, notes: deadLinks(id, dir, canvas, [file]), ...(o.tweaks ? { css: tweaked(id, o.tweaks) } : {}), ...(steps ? { steps, boards } : {}) };
    }
    if (a.type === "slides" && String(o.slide ?? "").toLowerCase() === "all") {
      // Every slide small, in one picture (OVER at most; part takes the next), to check a deck in one look.
      const { deck, w, h } = store.readDeck(id), n = deck.slides.length;
      if (!n) throw new StoreError(404, "the deck has no slides");
      const parts = Math.ceil(n / OVER), part = Math.min(parts, Math.max(1, Math.round(Number(o.part)) || 1)), list = deck.slides.slice((part - 1) * OVER, part * OVER);
      const cols = list.length <= 4 ? 2 : 3, gap = 24, label = 30, tw = Math.floor((SIDE - gap * (cols + 1)) / cols), th = Math.round((tw * h) / w), rows = Math.ceil(list.length / cols);
      const slides = list.map((s) => ({ n: deck.slides.indexOf(s) + 1, id: s.id, url: `${files}project/${encodeURIComponent(s.file)}?present=1` }));
      return { url: slides[0].url, overview: { cols, gap, label, tw, th, w, h, slides }, w: SIDE, h: gap + rows * (label + th + gap), whole: true, part, parts, until: "window.openRenderAllIn", settle: 800,
        what: `slides ${slides[0].n} to ${slides.at(-1).n} of ${n}` };
    }
    if (a.type === "slides") {
      const { deck, w, h } = store.readDeck(id), ref = o.slide == null ? "1" : String(o.slide);
      const s = deck.slides.find((x) => x.id === ref || x.file === ref) || deck.slides[Number(ref) - 1];
      if (!s) throw new StoreError(404, deck.slides.length ? `no slide ${ref}; the deck has ${deck.slides.length}` : "the deck has no slides");
      return { url: `${files}project/${encodeURIComponent(s.file)}?present=1`, w, h, measure: true, slide: true, what: `slide ${deck.slides.indexOf(s) + 1} (${s.id})` };
    }
    if (a.type === "design" || a.type === "whiteboard") {
      let pid = null;
      if (o.page) {
        const pages = (a.type === "design" ? store.readCanvas(id).canvas.pages : store.readBoard(id).board.pages) || [], want = String(o.page).toLowerCase();
        pid = (pages.find((x) => x.id === o.page) || pages.find((x) => String(x.name).toLowerCase() === want))?.id;
        if (!pid && pages.length) throw new StoreError(404, `no page ${JSON.stringify(o.page)}; the pages are ${pages.map((x) => `${x.id} (${x.name})`).join(", ")}`);
      }
      const p = pageAt(id, pid);
      let notes = [];
      if (a.type === "design") { const { canvas } = store.readCanvas(id); notes = deadLinks(id, a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "", canvas, Object.keys(canvas.boards || {})); }
      return { url: p.url, w: p.w, h: p.h, whole: true, tiles: true, settle: 1500 + Math.min(8000, p.many * 150), what: `page ${p.name}`, notes };
    }
    if (a.type === "data") return { url: `${at}?embed=1&run=1${steps ? "&steps=1" : ""}${dark}${params ? `&params=${encodeURIComponent(JSON.stringify(params))}` : ""}${o.draft ? `&draft=${encodeURIComponent(o.draft)}` : ""}`, w: width, h: PART, tall: true, dark: true, until: "document.body.dataset.ran", phone: true, what: `the dashboard${o.draft ? `'s drafts/${o.draft}` : ""}${params ? ` with ${JSON.stringify(params)}` : ""}${steps ? ` after ${steps.length} step${steps.length === 1 ? "" : "s"}` : ""}`, run: true, settle: 500, ...(steps ? { steps, apart: true } : {}) };
    if (a.type === "motion") {
      const s = stillUrl(id, { times: o.times, width: o.width ? Number(o.width) : null }), many = s.times.length > 1;
      return { url: origin() + s.url, w: s.w, h: s.h, whole: true, dark: false, until: "window.openRenderDrawn", settle: 60, says: "window.openRenderNotes", what: many ? `${s.times.length} frames of the animation` : `the animation at ${Math.round(s.times[0] * 100) / 100} s` };
    }
    const kind = a.type === "code" ? readCodeMeta(store.rootOf(id)).kind : null;
    if (kind === "code") throw new StoreError(400, "a code file is shown as text: get_code reads it");
    // In a process of its own, as its card is (lib/thumbs.mjs): how tall it is, it says itself (openRenderPart).
    if (a.type === "code") return { url: `${at}?embed=1${o.saved ? "&saved=1" : ""}${o.watch ? `&watch=${o.watch}` : ""}${kind === "part" ? "&views=4" : ""}${dark}`, w: width, h: steps || kind === "part" ? Math.min(PART, Math.round(width < 600 ? width * 2.2 : width * 0.65)) : PART, dark: kind === "mermaid" || kind === "part", whole: true, scrolls: !steps && kind !== "part", steps, watch: o.watch, until: "window.openRenderDrawn", apart: true, settle: o.watch ? 0 : 1200, checks: ["html", "react"].includes(kind), phone: ["html", "react"].includes(kind), what: steps ? `the render after ${steps.length} step${steps.length === 1 ? "" : "s"}` : kind === "part" ? "the part from above, at an angle, from the front and from the side" : "the render", run: true };
    if (a.type === "sheet") {
      let model;
      try { model = readModel(store.rootOf(id)); } catch (e) { throw new StoreError(e.status || 500, e.message); }
      const all = model.book.sheets, want = String(o.sheet ?? "").toLowerCase();
      const tab = o.sheet ? all.find((x) => x.id === o.sheet) || all.find((x) => x.name.toLowerCase() === want) : all.find((x) => !x.hidden) || all[0];
      if (!tab) throw new StoreError(404, `no sheet ${JSON.stringify(o.sheet)}; the sheets are ${all.map((x) => `${x.id} (${x.name})`).join(", ")}`);
      if (tab.hidden && all.some((x) => !x.hidden)) throw new StoreError(400, `the sheet ${tab.name} is hidden, so nobody sees it; sheet.hide {sheet, hidden: false} shows it`);
      return { url: `${at}?embed=1${dark}#sheet=${encodeURIComponent(tab.id)}`, grid: gridOf(model, tab.id), wide: o.width ? width : null, w: width, h: 900, whole: true, until: "document.body.dataset.ready === '1'", settle: 900, what: `the sheet ${tab.name}` };
    }
    return { url: `${at}?embed=1${dark}`, w: width, h: PART, tall: true, until: "document.body.dataset.ready === '1'", settle: 900, what: a.type === "doc" ? "the doc" : "the page", ...(a.type === "doc" ? { prints: { url: `${origin()}/api/artifacts/${encodeURIComponent(id)}/doc/export?format=print`, title: a.title } } : {}), ...(a.type === "design-system" ? { dark: "document.body.dataset.night" } : {}) };
  }

  // A page on this computer, at its own address: what an agent is building, seen as a browser here shows it. It may go
  // to another address of this computer (a link, a redirect); never elsewhere (local, in shoot).
  function pageHere(o) {
    const url = localUrl(o.url);
    const width = Math.min(2560, Math.max(320, Math.round(Number(o.width)) || 1280));
    const steps = o.steps == null ? null : checkSteps(o.steps);
    return { url, w: width, h: Math.round(width < 600 ? width * 2.165 : width * 0.625), tall: true, local: true, settle: 900, steps,
      what: `the page at ${url}${steps ? ` after ${steps.length} step${steps.length === 1 ? "" : "s"}` : ""}` };
  }

  // One browser kept running between pictures (one for each set of flags), each picture in a browser context of its own,
  // whose storage, cache and cookies nobody else's picture shares. A browser started for every picture cost a few seconds
  // and a burst of processes each time. It is closed after IDLE_MS with nothing to do, when it went wrong, or with the
  // server.
  const IDLE_MS = 60000;
  const warm = new Map();       // flags -> {key, b, dir, said, users, idle, dead}
  async function warmBrowser(apart) {
    const key = apart ? "apart" : "together";
    let w = warm.get(key);
    if (w && !w.dead && !w.b.ended) { clearTimeout(w.idle); w.users++; return w; }
    if (w) retire(w);
    fs.mkdirSync(base(), { recursive: true });
    const dir = fs.mkdtempSync(path.join(base(), "l-"));
    w = { key, dir, said: "", users: 1, idle: null, dead: false };
    w.b = openCdp(browser, launchArgs([...ARGS, ...(apart ? [] : ["--disable-features=IsolateSandboxedIframes"]), `--user-data-dir=${path.join(dir, "profile")}`], await hold()), { onStderr: (d) => { w.said = (w.said + d).slice(-4000); } });
    live.add(w.b);
    warm.set(key, w);
    return w;
  }
  // A picture done with it. drop: it went wrong (ended, a script that never ends): the next picture gets a new one.
  function doneWith(w, drop = false) {
    w.users--;
    if (drop || w.b.ended) retire(w);
    if (w.users > 0) return;
    if (w.dead) return close1(w);
    clearTimeout(w.idle);
    w.idle = setTimeout(() => { if (!w.users) { retire(w); close1(w); } }, IDLE_MS);
    w.idle.unref?.();
  }
  function retire(w) { w.dead = true; if (warm.get(w.key) === w) warm.delete(w.key); }
  function close1(w) {
    if (w.closed) return;
    w.closed = true;
    clearTimeout(w.idle);
    w.b.close(); live.delete(w.b);
    sweep([path.join(w.dir, "profile")]).then(() => fs.rm(w.dir, { recursive: true, force: true }, () => {}));
  }

  // Folders of browsers that were stopped with the server.
  try { for (const f of fs.readdirSync(base())) if (f.startsWith("l-") && Date.now() - fs.statSync(path.join(base(), f)).mtimeMs > 3600000) fs.rm(path.join(base(), f), { recursive: true, force: true }, () => {}); } catch {}

  // How many pages a doc prints on (all its tabs, on the paper it has): asked for one page, an agent made a PDF of it, and
  // another after each change, only to count. null when it isn't known; the picture doesn't wait longer than this for it.
  async function printed(b, context, { url, title }) {
    const { sessionId } = await b.page(816, 1056, 1, context);
    const count = async () => {
      await b.load(sessionId, url, { timeout: 4000, settle: 0 });
      const ready = `Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete || new Promise((r) => { i.onload = i.onerror = r; }))]), new Promise((r) => setTimeout(r, 2500))]).then(() => document.contentType === "text/html" && document.title.trim())`;
      const got = (await b.send("Runtime.evaluate", { expression: ready, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      if (got !== String(title).trim()) return null;      // another page than the doc's (a sign-in, an error)
      return pdfPages(Buffer.from((await b.send("Page.printToPDF", { printBackground: false, preferCSSPageSize: true }, sessionId)).data, "base64"));
    };
    let timer;
    return Promise.race([count(), new Promise((r) => { timer = setTimeout(r, 6000, null); })]).finally(() => clearTimeout(timer));
  }

  // gone: aborted when whoever asked has left; the browser is free for the next one then.
  async function shoot(id, o, { picture = true, gone = null } = {}) {
    if (!browser) throw new StoreError(501, "a picture needs Chrome or Chromium where OpenRender runs");
    const at = where(id, o);
    await turn();
    let w = null, b = null, context = null, drop = false, watched = null, here = null;
    try {
      if (gone?.aborted) throw new StoreError(499, "nobody waits for this picture any more");
      // The browser kept running may have ended since: then once more with a new one.
      for (let tries = 0; ; tries++) {
        w = await warmBrowser(!!at.apart);
        b = w.b;
        try { ({ browserContextId: context } = await b.send("Target.createBrowserContext", { disposeOnDetach: false })); break; } catch (e) {
          doneWith(w, true); w = null;
          if (tries) throw e;
        }
      }
      let timer;
      const work = async () => {
        const { sessionId } = await b.page(at.w, at.h, 1, context);
        const run = async (expression, more = {}) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, ...more }, sessionId)).result?.value;
        // (a web page is in a process of its own: its frame is watched from the start, to be measured as on a phone after)
        const narrow = at.phone && picture && !at.steps && at.w > 600;
        if (at.steps || (narrow && at.apart)) watched = at.boards || at.local ? await watchBoard(b, sessionId, at.boards) : await watchFrame(b, sessionId);
        here = at.local ? await stayHere(b, sessionId) : null;
        const away = here?.away;
        const elsewhere = () => new StoreError(422, `${at.url} sends the browser to ${away[0]}, which isn't this computer: no picture`);
        await b.load(sessionId, at.url, { timeout: 30000, settle: 0 }).catch((e) => { throw !at.local ? e : away.length ? elsewhere() : new StoreError(422, `nothing answers at ${at.url} (is its server running?)`); });
        if (away?.length) throw elsewhere();
        // A page whose script never ends answers nothing.
        let awake;
        await Promise.race([run("1"), new Promise((_, no) => { awake = setTimeout(() => no(new StoreError(422, "its script never ends (an endless loop?), so there is no picture")), 8000); })]).finally(() => clearTimeout(awake));
        if (at.overview) await run(`(${overviewPage})(${JSON.stringify(at.overview)})`);
        let drawn = !at.until;
        for (const end = Date.now() + 30000; at.until && Date.now() < end;) { if ((drawn = !!(await run(`!!(${at.until})`)))) break; await sleep(80); }
        await run("Promise.race([Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.complete || new Promise((r) => { i.onload = i.onerror = r; }))]), new Promise((r) => setTimeout(r, 4000))]).then(() => 1)");
        await sleep(at.settle ?? 400);
        for (const end = Date.now() + (at.watch || 0) * 1000 + 5000; !picture && drawn && at.watch && Date.now() < end && !(await run("!!window.openRenderWatched"));) await sleep(100);
        if (!picture) return { drawn, report: await run(`JSON.parse(document.getElementById("oa-ran")?.textContent || "null")`) };
        const did = at.steps && drawn ? await doSteps(b, sessionId, watched, at.steps) : [];
        // A board's steps that went on to other boards: the picture is of the last, at its size.
        const went = watched?.went || [];
        if (went.length) {
          const last = at.boards[went.at(-1)];
          at.what += `, then ${went.map((f) => { const n = f.replace(/\.dc\.html$/, ""), t = at.boards[f].title; return t && t !== n ? `${n} (${t})` : n; }).join(", then ")} where the steps left it`;
          if (last.w !== at.w || last.h !== at.h) { at.w = last.w; at.h = last.h; await b.send("Emulation.setDeviceMetricsOverride", { width: at.w, height: at.h, deviceScaleFactor: 1, mobile: false }, sessionId); await sleep(300); }
        }
        let night = null;
        const aside = o.theme !== "dark" || at.dark === true ? null
          : !at.dark ? "dark did nothing: only a dashboard, a Mermaid diagram and a design system's previews have a dark picture."
          : (night = await run(at.dark)) ? null : "dark did nothing: this design system has one theme.";
        if (night) at.what += ` in its theme ${JSON.stringify(night)}`;
        let sheet = null;
        const page = at.scrolls && drawn ? await run(`window.openRenderPart(${Math.round(Number(o.part)) || 1})`) : null;
        if (at.scrolls && !page) at.what += " (how tall it is isn't known: more may be below)";
        if (page?.parts > 1) { at.what += ` (${page.h} px tall)`; await sleep(500); }
        if (at.grid) {
          const around = (await run(`(() => { const s = document.querySelector(".sg-scroll"); return s && [innerWidth - s.clientWidth, innerHeight - s.clientHeight]; })()`)) || [0, 0];
          sheet = gridPart(at.grid, { around, wide: at.wide, part: Math.round(Number(o.part)) || 1, side: SIDE, tall: PART });
          at.w = sheet.w; at.h = sheet.h;
          await b.send("Emulation.setDeviceMetricsOverride", { width: at.w, height: at.h, deviceScaleFactor: 1, mobile: false }, sessionId);
          await sleep(400);
          await run(`(() => { const s = document.querySelector(".sg-scroll"); if (s) { s.scrollLeft = ${sheet.x}; s.scrollTop = ${sheet.y}; } })()`);
          await sleep(400);
        }
        if (at.css) { await run(`(() => { const t = ${JSON.stringify(at.css)}, r = document.documentElement; for (const k in t.vars) r.style.setProperty("--" + k, t.vars[k]); for (const k in t.attrs) r.setAttribute("data-" + k, t.attrs[k]); })()`); await sleep(400); }
        const notes = at.says ? (await run(at.says)) || [] : sheet ? sheet.notes : at.measure ? (await run(`(${measure})(${at.w}, ${at.h}, ${!!at.slide})`)) || [] : at.overview ? await overviewNotes(b, sessionId, at.overview) : [];
        // A web page or component: what of it shows nothing, once the frame has looked (data that comes a little later counts)
        if (at.checks && picture) {
          for (const end = Date.now() + 4000; Date.now() < end && !(await run("Array.isArray(window.openRenderChecked)")); ) await sleep(150);
          for (const t of (await run("window.openRenderChecked || []")) || []) notes.push(`Shows nothing: ${t}`);
        }
        if (at.steps) {
          await sleep(300);
          notes.push(...did);

          const kept = await run(KEPT).catch(() => null);
          if (kept?.length) notes.push(`What it saved meanwhile, kept in this look only (nothing reached what it really keeps): ${kept.join("; ")}`);
          if (watched.said.length) notes.push(`In its console: ${watched.said.join(" | ")}`);
          const where = await inFrame(b, watched, "[Math.round(scrollY), Math.round(document.documentElement.scrollHeight)]").catch(() => null);
          if (where && where[1] > at.h) at.what += ` (from y ${where[0]} of its ${where[1]} px, where the steps left it)`;
        }
        const tried = [...(away || []), ...(here?.opened || [])];
        if (tried.length) notes.push(`It tried to go to ${[...new Set(tried)].join(", ")}, which isn't this computer: it was stopped, and stayed where it was`);
        let H = at.h;
        if (at.tall || at.measure) {
          // The page and, for a render drawn in a frame, what the frame holds.
          H = Math.max(H, Number(await run(tallest)) || 0);
          if (at.tall) for (const f of (await b.send("Page.getFrameTree", {}, sessionId)).frameTree.childFrames || []) {
            const { executionContextId } = await b.send("Page.createIsolatedWorld", { frameId: f.frame.id }, sessionId).catch(() => ({}));
            if (executionContextId) H = Math.max(H, Number(await run("document.documentElement.scrollHeight", { contextId: executionContextId }).catch(() => 0)) || 0);
            // a list in a box of its own shows part of its rows in the picture: which, and how many
            if (executionContextId) for (const x of (await run(partly, { contextId: executionContextId }).catch(() => null)) || []) notes.push(x);
          }
          if (at.measure) H = at.h;       // an artboard is what its frame shows
          if (H > TALL) notes.push(`It is ${Math.ceil(H)} px tall; only the first ${TALL} can be shown.`);
          H = Math.min(TALL, Math.ceil(H));
          if (H > at.h) { await b.send("Emulation.setDeviceMetricsOverride", { width: at.w, height: H, deviceScaleFactor: 1, mobile: false }, sessionId); await sleep(700); }
        }
        // A big page of a design or a whiteboard: shown whole it is too small to read, so part 1, 2... are pieces of it,
        // left to right, then down, each at READ of the canvas's own size; without part, the whole page says so.
        let tile = null, cut = null;
        if (at.tiles) {
          const v = await run("window.openRender?.view ? { ...window.openRender.view } : null").catch(() => null);
          const z = v?.z || 1, s = Math.min(2, Math.max(1, READ / z)), T = Math.floor(SIDE / s), cols = Math.ceil(at.w / T), rows = Math.ceil(at.h / T), n = cols * rows;
          // (the pieces split the page evenly, so the last one is not a near-empty strip)
          const Tw = Math.ceil(at.w / cols), Th = Math.ceil(at.h / rows);
          if (v && n > 1 && z * Math.min(1, SIDE / Math.max(at.w, at.h)) < READ) {
            const k = Math.round(Number(o.part)) || 0;
            if (k >= 1) {
              const i = Math.min(n, k) - 1, x = (i % cols) * Tw, y = Math.floor(i / cols) * Th, w = Math.min(Tw, at.w - x), h = Math.min(Th, at.h - y), c = (px, t) => Math.round((px - t) / z);
              tile = { x, y, w, h, s, part: i + 1, parts: n, where: `This part is the canvas from x ${c(x, v.tx)} to ${c(x + w, v.tx)}, y ${c(y, v.ty)} to ${c(y + h, v.ty)}, at ${Math.round(z * s * 100)}%.` };
            } else cut = `The whole page, at ${Math.round(z * Math.min(1, SIDE / Math.max(at.w, at.h)) * 100)}%: too small to read its notes. part 1 to ${n} shows it in ${cols} × ${rows} pieces, left to right, then down.`;
          }
        }
        const parts = tile ? tile.parts : at.overview ? at.parts : sheet ? sheet.parts : page ? page.parts : at.whole ? 1 : Math.max(1, Math.ceil((H - 60) / PART)), part = tile ? tile.part : at.overview ? at.part : sheet ? sheet.part : page ? page.part : Math.min(parts, Math.max(1, Math.round(Number(o.part)) || 1));
        const y = at.whole ? 0 : (part - 1) * PART, h = at.whole ? H : parts === 1 ? H : Math.min(PART, H - y), scale = Math.min(1, SIDE / Math.max(at.w, h));
        const clip = tile ? { x: tile.x, y: tile.y, width: tile.w, height: tile.h, scale: tile.s } : { x: 0, y, width: at.w, height: h, scale };
        const { data } = await b.send("Page.captureScreenshot", { format: o.format === "png" ? "png" : "jpeg", ...(o.format === "png" ? {} : { quality: 82 }), clip, captureBeyondViewport: false }, sessionId);
        const said = [aside, tile?.where, cut].filter(Boolean).join(" ");
        if (narrow && drawn && part === 1) notes.push(...await onPhone(b, sessionId, watched).catch(() => []));
        const pages = at.prints && drawn && part === 1 ? await printed(b, context, at.prints).catch(() => null) : null;
        if (pages) at.what += `, which prints on ${pages} page${pages === 1 ? "" : "s"}`;
        return { image: Buffer.from(data, "base64"), type: o.format === "png" ? "image/png" : "image/jpeg", w: Math.round(clip.width * clip.scale), h: Math.round(clip.height * clip.scale), part, parts, what: sheet?.cells ? `${at.what}, ${sheet.cells}` : at.what, ...(said ? { aside: said } : {}), notes: drawn ? [...(at.notes || []), ...notes] : [...(at.notes || []), ...notes, "It was still drawing after 30 seconds, so this is how far it got."] };
      };
      return await Promise.race([work(), new Promise((_, no) => gone?.addEventListener("abort", () => no(new StoreError(499, "nobody waits for this picture any more")), { once: true })), new Promise((_, no) => { timer = setTimeout(() => no(new Error("no picture after 80 s")), 80000 + (at.watch || 0) * 1000); })]).finally(() => clearTimeout(timer));
    } catch (e) {
      // A page whose script never ends, or a browser that went wrong: the next picture starts a new one.
      drop = !(e instanceof StoreError) || e.status === 422 || e.status === 499;
      if (e instanceof StoreError) throw e;
      logBrowserFailure("a look", w?.said || "", e.message);
      throw new StoreError(500, "the browser did not take the picture; try again");
    } finally {
      watched?.off();
      here?.off();
      if (context && b && !b.ended && !drop) b.send("Target.disposeBrowserContext", { browserContextId: context }).catch(() => {});
      if (w) doneWith(w, drop);
      free();
    }
  }

  const under = new Map();      // the runs under way: what is run -> {of, p}, the last one asked for
  function run(id, { of = null, params = null, draft = null, watch = 0, saved = false } = {}) {
    // (A dashboard's runs follow each other, so an older one's report is never the last; a code render's says which text it is of.)
    const key = JSON.stringify([id, params, draft, watch, saved, watch ? of : null]), was = under.get(key);
    if (was && was.of === of) return was.p;
    const p = (was ? was.p.catch(() => {}) : Promise.resolve()).then(() => shoot(id, { params, draft, watch, saved }, { picture: false }))
      .then((r) => ({ ...r, ...(r.drawn ? {} : { why: "it was still starting after 30 seconds (does something in it never end?)" }) }),
        (e) => { if (params || draft) throw e; return { why: e.status === 422 ? "its script never ends (an endless loop?)" : "OpenRender's browser stopped before it was done" }; });
    const mine = { of, p };
    under.set(key, mine);
    const gone = () => { if (under.get(key) === mine) under.delete(key); };
    p.then(gone, gone);
    return p;
  }
  const close = () => {
    for (const w of warm.values()) { retire(w); clearTimeout(w.idle); fs.rm(w.dir, { recursive: true, force: true }, () => {}); }
    for (const b of live) { try { b.process.kill("SIGKILL"); } catch {} }
  };
  return { available: !!browser, close, look: (id, o = {}, gone = null) => shoot(id, o, { gone }), run, where };
}

// ---------- steps: a web page used before its picture is taken
//
// steps: [{click: "words on it, or a CSS selector" | [x, y]}, {type: "text", into?: "a field's label, placeholder or a
// selector"}, {press: "Enter" | "ArrowLeft" | "a" ...}, {wait: ms | "words to wait for"}], 20 at most. Real mouse and key
// input, in the frame the render runs in. What the page saves meanwhile stays in this look (viewer/render-host.js, its
// trial storage): it starts from a copy of what is saved and nothing goes back.

const MAX_STEPS = 20, MAX_WAIT = 20000;
export function checkSteps(v) {
  let steps = v;
  if (typeof steps === "string") try { steps = JSON.parse(steps); } catch { throw new StoreError(400, "steps is a list: [{click}, {type, into?}, {press}, {wait}]"); }
  if (!Array.isArray(steps) || !steps.length) throw new StoreError(400, "steps is a list: [{click}, {type, into?}, {press}, {wait}]");
  if (steps.length > MAX_STEPS) throw new StoreError(400, `at most ${MAX_STEPS} steps`);
  steps.forEach((st, i) => {
    const one = st && typeof st === "object" && !Array.isArray(st) ? ["click", "type", "press", "wait"].filter((k) => st[k] != null) : [];
    if (one.length !== 1) throw new StoreError(400, `step ${i + 1}: one of click, type (with into), press or wait`);
    const c = st.click;
    if (c != null && !(typeof c === "string" && c.trim()) && !(Array.isArray(c) && c.length === 2 && c.every((n) => Number.isFinite(Number(n))))) throw new StoreError(400, `step ${i + 1}: click is words on it, a CSS selector, or [x, y] in the page`);
    if (st.type != null && typeof st.type !== "string") throw new StoreError(400, `step ${i + 1}: type is text`);
    if (st.press != null && !(typeof st.press === "string" && (KEYS[st.press] || [...st.press].length === 1))) throw new StoreError(400, `step ${i + 1}: press is one key: ${Object.keys(KEYS).join(", ")} or one character`);
    if (st.wait != null && !(typeof st.wait === "string" ? st.wait.trim() : Number(st.wait) >= 0)) throw new StoreError(400, `step ${i + 1}: wait is milliseconds or words to wait for`);
  });
  return steps;
}

const KEYS = { Enter: [13, "Enter", "\r"], Tab: [9, "Tab"], Escape: [27, "Escape"], Backspace: [8, "Backspace"], Delete: [46, "Delete"], Space: [32, "Space", " "], " ": [32, "Space", " "],
  ArrowLeft: [37, "ArrowLeft"], ArrowUp: [38, "ArrowUp"], ArrowRight: [39, "ArrowRight"], ArrowDown: [40, "ArrowDown"], Home: [36, "Home"], End: [35, "End"], PageDown: [34, "PageDown"], PageUp: [33, "PageUp"] };

// The frame the render runs in, attached before the page loads, and what goes wrong in it: uncaught errors, console.error
// and what the browser logs as an error (a file that didn't load, a rule that refused something).
async function watchFrame(b, top) {
  const said = [], seen = new Set(), kids = [];
  const add = (t) => { t = String(t || "").replace(/\s+/g, " ").trim().slice(0, 300); if (t && !seen.has(t) && said.length < 12) { seen.add(t); said.push(t); } };
  const off = b.on((m) => {
    if (m.method === "Target.attachedToTarget" && m.sessionId === top && m.params.targetInfo?.type === "iframe") {
      const sid = m.params.sessionId;
      kids.push(sid);
      Promise.all([b.send("Runtime.enable", {}, sid), b.send("Log.enable", {}, sid)]).catch(() => {}).finally(() => b.send("Runtime.runIfWaitingForDebugger", {}, sid).catch(() => {}));
    } else if (m.method === "Target.detachedFromTarget" && m.sessionId === top) {
      const i = kids.indexOf(m.params.sessionId);
      if (i >= 0) kids.splice(i, 1);
    } else if (kids.includes(m.sessionId)) {
      const p = m.params;
      if (m.method === "Runtime.exceptionThrown") { const d = p.exceptionDetails || {}; add(`${(d.exception?.description || d.text || "an error").split("\n")[0]}${d.lineNumber != null ? ` (line ${d.lineNumber + 1})` : ""}`); }
      else if (m.method === "Runtime.consoleAPICalled" && (p.type === "error" || p.type === "assert")) add(`console.error: ${(p.args || []).map((x) => x.value ?? x.description ?? "").join(" ")}`);
      // (a directive of OpenRender's own policy that this Chrome doesn't know is no fault of the page)
      else if (m.method === "Log.entryAdded" && p.entry?.level === "error" && !/^Unrecognized Content-Security-Policy directive/.test(p.entry.text)) add(`${p.entry.text}${p.entry.url ? ` (${p.entry.url.slice(0, 120)})` : ""}`);
    }
  });
  await b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true }, top);
  return { said, frame: () => kids[kids.length - 1] || null, off };
}
// A page's address on this computer, or a refusal in one line.
const HERE = new Set(["127.0.0.1", "localhost", "[::1]"]);
export function localUrl(v) {
  let u;
  try { u = new URL(String(v || "").trim()); } catch { throw new StoreError(400, "url is a page's address on this computer, like http://127.0.0.1:3000/"); }
  if (!/^https?:$/.test(u.protocol) || !HERE.has(u.hostname) || u.username || u.password) throw new StoreError(400, `url is a page on this computer (127.0.0.1 or localhost, any port), not ${u.protocol}//${u.host}${u.protocol === "file:" ? ". To see a file you made, put it on the artifact it is for (write_file with from; a design system's drawing: write_design_system, assets/...) and look at that" : ""}`);
  return u.href;
}
// Every page the browser would open (a link, a redirect, a frame) stays on this computer; one elsewhere is stopped and
// its address kept in the list returned.
async function stayHere(b, top) {
  const away = [];
  const off = b.on((m) => {
    if (m.method !== "Fetch.requestPaused" || m.sessionId !== top) return;
    const { requestId, request } = m.params;
    let ok = false;
    try { const u = new URL(request.url); ok = /^https?:$/.test(u.protocol) && HERE.has(u.hostname) || u.protocol === "about:" || u.protocol === "data:"; } catch {}
    if (ok) b.send("Fetch.continueRequest", { requestId }, top).catch(() => {});
    else { try { away.push(new URL(request.url).host || request.url.slice(0, 80)); } catch { away.push(request.url.slice(0, 80)); } b.send("Fetch.failRequest", { requestId, errorReason: "BlockedByClient" }, top).catch(() => {}); }
  });
  await b.send("Fetch.enable", { patterns: [{ urlPattern: "*", resourceType: "Document", requestStage: "Request" }] }, top);
  // A window the page opens (window.open, a link with a target) is a new tab the rule above doesn't see: one going
  // elsewhere isn't opened, and its address is kept in opened. One on this computer opens as before.
  const opened = [];
  const offOpen = b.on((m) => { if (m.method === "Runtime.bindingCalled" && m.sessionId === top && m.params.name === "__openRenderAway" && opened.length < 20) opened.push(String(m.params.payload).slice(0, 80)); });
  await b.send("Runtime.enable", {}, top).catch(() => {});
  await b.send("Runtime.addBinding", { name: "__openRenderAway" }, top);
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `(${opensHere})(${JSON.stringify([...HERE])})` }, top);
  return { away, opened, off: () => { off(); offOpen(); } };
}

// In the page, before its own script: window.open and a click on a link with a target, to an address that isn't this
// computer, open nothing and tell stayHere where they went.
function opensHere(here) {
  const away = (u) => {
    try {
      const x = new URL(String(u), location.href);
      if (x.protocol === "about:" || x.protocol === "data:" || x.protocol === "blob:" || (/^https?:$/.test(x.protocol) && here.includes(x.hostname) && !x.username && !x.password)) return false;
      try { window.__openRenderAway(x.host || x.href.slice(0, 80)); } catch (e) {}
      return true;
    } catch (e) { return false; }
  };
  const open = window.open;
  window.open = function (u) { if (u != null && String(u) !== "" && away(u)) return null; return open.apply(this, arguments); };
  addEventListener("click", (e) => {
    const a = e.target && e.target.closest ? e.target.closest("a[href], area[href]") : null;
    if (!a) return;
    const t = (a.getAttribute("target") || "").toLowerCase(), samePage = !t || t === "_self" || t === "_top" || t === "_parent";
    if (samePage && !e.metaKey && !e.ctrlKey && !e.shiftKey && e.button !== 1) return;
    if (away(a.href)) e.preventDefault();
  }, true);
}

// A design's board, opened on its own: the page itself is where the steps go. A link to another board (dc-shim.js asks
// its parent, here the page itself) is kept by the page and followed after the step (go), as play mode does; went:
// the boards it went on to.
// A page on this computer (boards null) is used the same way, without the boards.
async function watchBoard(b, top, boards) {
  const said = [], went = [];
  const off = b.on((m) => {
    if (m.sessionId !== top) return;
    const p = m.params;
    if (m.method === "Runtime.exceptionThrown") { const d = p.exceptionDetails || {}; const t = `${(d.exception?.description || d.text || "an error").split("\n")[0]}`; if (said.length < 12 && !said.includes(t)) said.push(t); }
  });
  await b.send("Runtime.enable", {}, top).catch(() => {});
  if (boards) await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("message", (e) => { const d = e.data; if (d && d.source === "oa-board" && d.type === "navigate") window.__openRenderGo = { href: String(d.href || ""), byName: !!d.byName }; });` }, top);
  const named = (name) => {
    if (!boards) return null;
    name = decodeURIComponent(String(name || "")).replace(/^#/, "").replace(/[?#].*$/, "").split("/").pop();
    if (!name) return null;
    if (boards[name]) return name;
    if (boards[name + ".dc.html"]) return name + ".dc.html";
    const low = name.toLowerCase();
    return Object.keys(boards).find((f) => boards[f].title.toLowerCase() === low || f.toLowerCase() === low + ".dc.html") || null;
  };
  // -> a line when the link goes to no board, else null (and the board is open).
  const go = async () => {
    const r = (await b.send("Runtime.evaluate", { expression: "(() => { const g = window.__openRenderGo; window.__openRenderGo = null; return g; })()", returnByValue: true }, top).catch(() => null))?.result?.value;
    if (!r) return null;
    const f = named(r.href);
    if (!f) return `its link goes to ${JSON.stringify(r.href)}, which is no board of this design, so it stayed`;
    await b.load(top, boards[f].url, { timeout: 15000, settle: 400 });
    went.push(f);
    return null;
  };
  return { said, went, go: boards ? go : null, frame: () => top, top: true, off };
}
async function inFrame(b, watched, expression) {
  const sid = watched.frame();
  if (!sid) throw new Error("the page's frame isn't there");
  const r = await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sid);
  if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception?.description || r.exceptionDetails.text || "").split("\n")[0]);
  return r.result?.value;
}

// In the frame: the element a step names, scrolled to the middle, and its centre there; null when there is none.
// field: a place to type, by its label, placeholder, aria-label or name.
const FIND = String.raw`(q, field) => {
  const shown = (e) => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 0 && r.height > 0 && s.visibility !== "hidden"; };
  const words = (e) => String(e.getAttribute("aria-label") || (e.type === "button" || e.type === "submit" ? e.value : "") || e.alt || e.innerText || e.textContent || "").replace(/\s+/g, " ").trim().toLowerCase();
  let list = [];
  try { list = [...document.querySelectorAll(q)].filter(shown); } catch {}
  if (!list.length) {
    const w = q.replace(/\s+/g, " ").trim().toLowerCase();
    if (field) {
      for (const l of document.querySelectorAll("label")) if (words(l).includes(w) && l.control) list.push(l.control);
      list.push(...[...document.querySelectorAll("input, textarea, select, [contenteditable]")].filter((e) => [e.placeholder, e.getAttribute("aria-label"), e.name, e.id].some((v) => v && v.toLowerCase().includes(w))));
    } else {
      const hit = [...document.querySelectorAll("body *")].filter((e) => !/^(SCRIPT|STYLE|HTML|BODY|HEAD|svg)$/.test(e.tagName) && words(e).includes(w));
      const inner = hit.filter((e) => !hit.some((o) => o !== e && e.contains(o)));
      list = [...inner.filter((e) => words(e) === w), ...inner.filter((e) => words(e) !== w)];
    }
    list = list.filter(shown);
  }
  const e = list[0];
  if (!e) return null;
  e.scrollIntoView({ block: "center", inline: "center" });
  const r = e.getBoundingClientRect();
  return { x: r.x + r.width / 2, y: r.y + r.height / 2, select: e.tagName === "SELECT" };
}`;
// In the frame: the focused list takes the option of these words or this value, and a date, time, colour or slider field
// these words as its value (typing reaches none of them). true when it did; "none: <its options>" or "format: <what it
// takes>" when it can't; false for a field that is typed into.
const CHOOSE = String.raw`(t) => {
  const e = document.activeElement;
  const set = (v) => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), "value").set.call(e, v); e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); };
  if (e && e.tagName === "SELECT") {
    const w = t.trim().toLowerCase(), all = [...e.options];
    const o = all.find((x) => x.text.trim().toLowerCase() === w || x.value === t) || all.find((x) => x.text.toLowerCase().includes(w)) || all.find((x) => x.text.trim() && w.includes(x.text.trim().toLowerCase()));
    if (!o) return "none: " + all.slice(0, 12).map((x) => JSON.stringify(x.text.trim())).join(", ") + (all.length > 12 ? " and " + (all.length - 12) + " more" : "");
    set(o.value);
    return true;
  }
  const FORMATS = { date: "2027-01-02", time: "14:30", "datetime-local": "2027-01-02T14:30", month: "2027-01", week: "2027-W01", color: "#cc3300", range: "a number from " + (e?.min || 0) + " to " + (e?.max || 100) };
  if (!e || e.tagName !== "INPUT" || !(e.type in FORMATS)) return false;
  set(t.trim());
  return e.value === "" && t.trim() ? "format: a " + e.type + " field takes words like " + JSON.stringify(FORMATS[e.type]) : true;
}`;
const DIALOGS = String.raw`(() => { if (window.__openRenderDialogs) return; const said = window.__openRenderDialogs = []; for (const k of ["alert", "confirm", "prompt"]) { const f = window[k]; window[k] = function (m) { said.push(k + "(" + JSON.stringify(String(m ?? "")).slice(0, 100) + ")"); return f.apply(this, arguments); }; } })()`;
// In the page: what the render saved in this look (render-host.js keeps it in window.openRenderKept, a dashboard's rows
// dash.js), a line a key.
const KEPT = String.raw`(() => { const k = window.openRenderKept; if (!k) return null; const out = []; for (const [scope, m] of Object.entries(k)) for (const [key, v] of m) out.push((scope === "shared" ? "shared " : "") + key + (v == null ? (scope === "rows" ? "" : " deleted") : " = " + (v.length > 160 ? v.slice(0, 160) + "… (" + v.length + " characters)" : v))); return out.slice(0, 12); })()`;

// The steps, done; -> what went wrong in them, a line each.
async function doSteps(b, top, watched, steps) {
  const out = [];
  const frameAt = async () => watched.top ? [0, 0] : (await b.send("Runtime.evaluate", { expression: `(() => { const f = [...document.querySelectorAll("iframe")].filter((x) => !x.classList.contains("next") && x.getClientRects().length).pop(); if (!f) return null; const r = f.getBoundingClientRect(); return [r.x + f.clientLeft, r.y + f.clientTop]; })()`, returnByValue: true }, top)).result?.value || [0, 0];
  const click = async (x, y) => {
    const [fx, fy] = await frameAt();
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await b.send("Input.dispatchMouseEvent", { type, x: fx + x, y: fy + y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 }, top);
  };
  const find = (q, field) => inFrame(b, watched, `(${FIND})(${JSON.stringify(q)}, ${field})`);
  // alert, confirm and prompt do nothing in a render's frame (it may not open dialogs): a step that calls one is said.
  await inFrame(b, watched, DIALOGS).catch(() => {});
  let waited = 0;
  for (const [i, st] of steps.entries()) {
    const n = `Step ${i + 1}`;
    try {
      if (st.click != null) {
        if (Array.isArray(st.click)) await click(Number(st.click[0]), Number(st.click[1]));
        else {
          const at = await find(String(st.click), false);
          if (!at) { out.push(`${n}: nothing shown says or matches ${JSON.stringify(st.click)}, so nothing was clicked`); continue; }
          await click(at.x, at.y);
        }
      } else if (st.type != null) {
        if (st.into != null) {
          const at = await find(String(st.into), true);
          if (!at) { out.push(`${n}: no field is called ${JSON.stringify(st.into)}, so nothing was typed`); continue; }
          await click(at.x, at.y);
        }
        const chose = await inFrame(b, watched, `(${CHOOSE})(${JSON.stringify(st.type)})`);
        if (typeof chose === "string" && chose.startsWith("none")) out.push(`${n}: the list has no ${JSON.stringify(st.type)}; it has ${chose.slice(6)}`);
        else if (typeof chose === "string") out.push(`${n}: nothing was set: ${chose.slice(8)}`);
        else if (!chose) await b.send("Input.insertText", { text: st.type.slice(0, 2000) }, top);
      } else if (st.press != null) {
        // keys go to what has the focus: the page's frame, if nothing in it was clicked yet
        if (!watched.top) await b.send("Runtime.evaluate", { expression: `(() => { const f = [...document.querySelectorAll("iframe")].filter((x) => !x.classList.contains("next")).pop(); if (f && document.activeElement !== f) f.focus(); })()` }, top);
        const k = KEYS[st.press], ch = k ? k[2] : st.press, code = k ? k[1] : /^[a-z]$/i.test(ch) ? `Key${ch.toUpperCase()}` : /^\d$/.test(ch) ? `Digit${ch}` : "";
        const vk = k ? k[0] : ch.toUpperCase().charCodeAt(0), key = k ? (k[1] === "Space" ? " " : k[1]) : ch;
        await b.send("Input.dispatchKeyEvent", { type: ch ? "keyDown" : "rawKeyDown", key, code, windowsVirtualKeyCode: vk, ...(ch ? { text: ch } : {}) }, top);
        await b.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode: vk }, top);
      } else if (typeof st.wait === "string") {
        const start = Date.now(), most = Math.max(0, Math.min(5000, MAX_WAIT - waited));
        let seen = false;
        while (!(seen = !!(await inFrame(b, watched, `document.body.innerText.toLowerCase().includes(${JSON.stringify(st.wait.toLowerCase())})`).catch(() => false))) && Date.now() - start < most) await sleep(150);
        waited += Date.now() - start;
        if (!seen) out.push(`${n}: ${JSON.stringify(st.wait)} didn't show within ${Math.round(most / 1000)} s`);
      } else {
        const ms = Math.min(5000, Number(st.wait), MAX_WAIT - waited);
        waited += ms;
        await sleep(ms);
      }
      await sleep(200);
      if (watched.go) {
        const stayed = await watched.go();
        if (stayed) out.push(`${n}: ${stayed}`);
        else await inFrame(b, watched, DIALOGS).catch(() => {});
      }
      const asked = await inFrame(b, watched, "(window.__openRenderDialogs || []).splice(0)").catch(() => []);
      for (const d of asked || []) out.push(`${n}: the page called ${d}, which does nothing in an OpenRender page (it can't open dialogs), so it went on as if nobody said yes: ask in the page itself`);
      const linked = (await b.send("Runtime.evaluate", { expression: "(window.openRenderSaid || []).splice(0)", returnByValue: true }, top).catch(() => null))?.result?.value;
      for (const t of linked || []) out.push(`${n}: ${t}`);
    } catch (e) { out.push(`${n}: ${e.message}`); }
  }
  return out;
}

// ---------- run in the page

// A deck's slides side by side, each in a frame of its own at its own size, shown small, on a page of the same site (the
// first slide's, emptied), so the frames stay in this process and can be measured. window.openRenderAllIn once every
// frame has loaded.
function overviewPage({ cols, gap, label, tw, th, w, h, slides }) {
  document.documentElement.innerHTML = "<head></head><body></body>";
  document.body.style.cssText = `margin:0;background:#eef0f3;font:600 16px system-ui,sans-serif;color:#334155;display:grid;grid-template-columns:repeat(${cols},${tw}px);gap:${gap}px;padding:${gap}px`;
  let left = slides.length;
  for (const s of slides) {
    const cell = document.createElement("div"), name = document.createElement("div"), box = document.createElement("div"), f = document.createElement("iframe");
    name.textContent = `${s.n}  ·  ${s.id}`;
    name.style.cssText = `height:${label}px;line-height:${label}px`;
    box.style.cssText = `width:${tw}px;height:${th}px;overflow:hidden;background:#fff;box-shadow:0 0 0 1px #cbd5e1`;
    f.style.cssText = `border:0;width:${w}px;height:${h}px;transform:scale(${tw / w});transform-origin:0 0`;
    f.onload = f.onerror = () => { if (--left === 0) setTimeout(() => { window.openRenderAllIn = true; }, 300); };
    f.src = s.url;
    box.append(f); cell.append(name, box); document.body.append(cell);
  }
}
// What is wrong on each slide of an overview, as measure finds it on one, with its number in front.
async function overviewNotes(b, sessionId, { w, h, slides }) {
  // By the slide's file: the address a frame reports may be written another way than the one it was given.
  const file = (u) => { try { return decodeURIComponent(new URL(u).pathname.split("/").pop()); } catch { return ""; } };
  const out = [], byFile = new Map(slides.map((s) => [file(s.url), s.n]));
  for (const f of (await b.send("Page.getFrameTree", {}, sessionId)).frameTree.childFrames || []) {
    const n = byFile.get(file(f.frame.url));
    const { executionContextId } = n ? await b.send("Page.createIsolatedWorld", { frameId: f.frame.id }, sessionId).catch(() => ({})) : {};
    if (!executionContextId) continue;
    const got = (await b.send("Runtime.evaluate", { expression: `(${measure})(${w}, ${h}, true)`, returnByValue: true, contextId: executionContextId }, sessionId).catch(() => null))?.result?.value || [];
    for (const x of got) out.push({ n, x });
  }
  return out.sort((a, c) => a.n - c.n).slice(0, 30).map(({ n, x }) => `slide ${n}: ${x}`);
}

// The tables in a box that scrolls on its own, with more rows than the box shows: "“Every row” shows 12 of its 19 rows ...".
const partly = `(() => { const out = []; for (const e of document.querySelectorAll("*")) { if (out.length > 5 || !/auto|scroll/.test(getComputedStyle(e).overflowY) || e.scrollHeight <= e.clientHeight + 4) continue; const rows = [...e.querySelectorAll("tbody tr")]; if (rows.length < 2) continue; const b = e.getBoundingClientRect(), seen = rows.filter((r) => r.getBoundingClientRect().bottom <= b.bottom + 2).length; if (seen >= rows.length) continue; const h = (e.closest("section, .card, article") || e.parentElement)?.querySelector("h1, h2, h3, h4, caption"), name = (h?.textContent || "").trim().replace(/\\s+/g, " ").slice(0, 60); out.push((name ? "“" + name + "”" : "A table") + " shows " + seen + " of its " + rows.length.toLocaleString("en-US") + " rows; the rest scroll inside its box on the page"); } return out; })()`;
// The page as wide as a phone, for a moment: what of it runs off the side there, and the words of its drawings that can't
// be read there, a line each or none.
async function onPhone(b, sessionId, watched) {
  await b.send("Emulation.setDeviceMetricsOverride", { width: PHONE, height: 844, deviceScaleFactor: 1, mobile: false }, sessionId);
  await sleep(500);      // (a chart that draws itself anew at another width)
  const over = [], cramped = [], both = `({ over: (${offSide})(), cramped: (${crampedWords})() })`, take = (x) => { over.push(...(x?.over || [])); cramped.push(...(x?.cramped || [])); };
  if (watched) take(await inFrame(b, watched, both));
  else for (const f of (await b.send("Page.getFrameTree", {}, sessionId)).frameTree.childFrames || []) {
    const { executionContextId } = await b.send("Page.createIsolatedWorld", { frameId: f.frame.id }, sessionId).catch(() => ({}));
    if (executionContextId) take((await b.send("Runtime.evaluate", { expression: both, returnByValue: true, contextId: executionContextId }, sessionId).catch(() => null))?.result?.value);
  }
  return [...(over.length ? [`On a phone (${PHONE} px wide) this runs off the side: ${over.slice(0, 4).join("; ")}. width: ${PHONE} shows it.`] : []),
    ...(cramped.length ? [`On a phone (${PHONE} px wide) these can't be read: ${cramped.slice(0, 5).join("; ")}. width: ${PHONE} shows it.`] : [])];
}
// In the page: drawings whose words come out too small, since the whole drawing is made wider and shrunk to fit, or stand
// over each other.
function crampedWords() {
  const out = [], words = (e) => (e?.textContent || "").replace(/\s+/g, " ").trim(), short = (t) => `“${t.length > 40 ? t.slice(0, 39) + "…" : t}”`;
  if (document.documentElement.clientWidth > 500) return [];
  for (const svg of [...document.querySelectorAll("svg")].filter((s) => !s.ownerSVGElement)) {
    const box = svg.getBoundingClientRect(), c = getComputedStyle(svg);
    if (box.width < 120 || box.height < 40 || c.visibility === "hidden" || svg.closest("button, a, [hidden]")) continue;
    const all = [...svg.querySelectorAll("text")].slice(0, 250).map((e) => { const m = e.getScreenCTM(); return { s: words(e), r: e.getBoundingClientRect(), px: parseFloat(getComputedStyle(e).fontSize) * (m ? Math.hypot(m.a, m.b) : 1), o: +getComputedStyle(e).opacity }; }).filter((x) => x.s && x.r.width > 1 && x.o > 0.1);
    if (!all.length) continue;
    let head = null;
    for (let p = svg.parentElement; p && !head; p = p.parentElement) head = p.querySelector("h1,h2,h3,h4,figcaption,caption");
    const name = `the drawing${words(head) ? ` in ${short(words(head))}` : ""}`, small = all.filter((x) => x.px < 8);
    if (small.length * 2 >= all.length) { out.push(`${name}: its words are ${Math.max(1, Math.round(small[0].px))} px high, since it is drawn wider than its place and shrunk (draw it as wide as its element, el.clientWidth, with fewer names)`); continue; }
    // two of them over each other, by a good part of the smaller one (the same words twice are an outline)
    const over = new Set();
    for (const [i, a] of all.entries()) for (const b of all.slice(i + 1)) {
      const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (a.s !== b.s && w > 3 && h > 3 && w * h > 0.12 * Math.min(a.r.width * a.r.height, b.r.width * b.r.height)) { over.add(a.s); over.add(b.s); }
    }
    if (over.size > 2) { out.push(`${name}: ${[...over].slice(0, 4).map(short).join(", ")} stand over each other (leave some out)`); continue; }
    // side by side on one line with less than a space between them: "AugSep" (not a figure and its sign)
    const next = new Set(), line = all.filter((x) => x.s.length > 1);
    for (const [i, a] of line.entries()) for (const b of line.slice(i + 1)) {
      const gap = Math.max(a.r.left, b.r.left) - Math.min(a.r.right, b.r.right), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
      if (Math.abs(a.px - b.px) < 0.5 && gap > -4 && gap < 0.15 * a.px && h > 0.6 * Math.min(a.r.height, b.r.height)) { next.add(a.s); next.add(b.s); }
    }
    if (next.size > 1) out.push(`${name}: ${[...next].slice(0, 4).map(short).join(", ")} run into each other (leave some out)`);
  }
  return out;
}
// In the page: the widest things past its right edge, by name. What scrolls in a box of its own, or is cut there, is fine.
function offSide() {
  const W = document.documentElement.clientWidth, out = [], hit = [], words = (e) => (e?.textContent || "").replace(/\s+/g, " ").trim(), short = (t) => `“${t.length > 40 ? t.slice(0, 39) + "…" : t}”`;
  if (W > 500) return [];      // (a frame that isn't the page's own)
  for (const e of document.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(e.tagName) || (e.ownerSVGElement && e.ownerSVGElement !== e)) continue;
    const r = e.getBoundingClientRect(), c = getComputedStyle(e);
    let right = r.right;
    if (right <= W + 6 && e.scrollWidth > e.clientWidth + 6 && c.overflowX === "visible" && [...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) { const t = document.createRange(); t.selectNodeContents(e); right = t.getBoundingClientRect().right; }      // (words that don't wrap leave a box that fits)
    if (right <= W + 6 || r.width < 8 || r.height < 6 || r.left >= W + 40 || c.visibility === "hidden" || +c.opacity === 0) continue;
    let own = false;
    for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) if (/auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p.getBoundingClientRect().right <= W + 6) { own = true; break; }
    if (own || /^(fixed|sticky)$/.test(c.position)) continue;
    hit.push([e, Math.round(right - W)]);
  }
  for (const [e, by] of hit) {
    if (hit.some(([x]) => x !== e && e.contains(x))) continue;      // the thing itself, not the boxes it stretches
    const drawn = /^(svg|canvas|IMG|VIDEO|TABLE)$/i.test(e.tagName) || e.closest("table"), box = drawn ? e.closest("table") || e : e;
    let head = null;
    if (drawn) for (let p = box.parentElement; p && !head; p = p.parentElement) head = p.querySelector("h1,h2,h3,h4,figcaption,caption");
    const name = drawn ? `the ${box.tagName === "TABLE" ? "table" : /^(IMG|VIDEO)$/.test(box.tagName) ? "picture" : "drawing"}${words(head) ? ` in ${short(words(head))}` : ""}` : words(e) ? short(words(e)) : `a <${e.tagName.toLowerCase()}>`;
    const line = `${name}, by ${by} px`;
    if (!out.some((x) => x.startsWith(name))) out.push(line);
  }
  return out;
}
// How tall the page is: itself, or the tallest thing in it that scrolls.
const tallest = `(() => { let h = document.documentElement.scrollHeight; for (const e of document.querySelectorAll("*")) if (e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 200 && /auto|scroll/.test(getComputedStyle(e).overflowY)) h = Math.max(h, innerHeight + e.scrollHeight - e.clientHeight); return h; })()`;

// Words nobody can read: past the edge of the w × h they are drawn on, cut by a box, on top of other words. A table
// past its slide's column. How high what is on an artboard is, when that is more than the artboard or much less; on a
// slide a bottom half with nothing on it.
function measure(W, H, slide) {
  const out = [], seen = new Set(), texts = [], short = (s) => { s = s.replace(/\s+/g, " ").trim(); return "“" + (s.length > 60 ? s.slice(0, 59) + "…" : s) + "”"; };
  const add = (s) => { if (!seen.has(s) && out.length < 12) { seen.add(s); out.push(s); } };
  let low = 0, high = H, under = null;        // where what can be seen starts and ends, and the first words below the edge
  const see = (c) => { if (c.width > 2 && c.height > 2 && c.bottom > 0) { low = Math.max(low, c.bottom); high = Math.min(high, c.top); } };
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = walk.nextNode()) && texts.length < 600;) {
    const el = n.parentElement;
    if (!n.data.trim() || !el || el.closest("script,style,template,[aria-hidden=true],[hidden]")) continue;
    const st = getComputedStyle(el);
    if (st.visibility !== "visible" || st.display === "none" || Number(st.opacity) === 0 || st.color === "rgba(0, 0, 0, 0)" || parseFloat(st.fontSize) < 2) continue;
    const r = document.createRange();
    r.selectNodeContents(n);
    const rects = [...r.getClientRects()].filter((c) => c.width > 1 && c.height > 1);
    if (!rects.length) continue;
    const box = { l: Math.min(...rects.map((c) => c.left)), t: Math.min(...rects.map((c) => c.top)), r: Math.max(...rects.map((c) => c.right)), b: Math.max(...rects.map((c) => c.bottom)) };
    // What of it a box of its own shows, up the page; words a person can scroll to are fine.
    let clip = null, scrolls = false, fixed = false, faded = false;
    for (let p = el; p && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p), c = p.getBoundingClientRect();
      if (s.position === "fixed" || s.position === "sticky") fixed = true;
      if (Number(s.opacity) < 0.15) faded = true;
      if (p === document.body) break;
      if (/auto|scroll/.test(s.overflowX + s.overflowY)) { scrolls = true; see(c); break; }
      if (/hidden|clip/.test(s.overflowX + s.overflowY) && s.textOverflow !== "ellipsis" && s.webkitLineClamp === "none") {
        // A line's box is taller than its letters.
        const over = Math.max(4, 0.35 * parseFloat(st.fontSize));
        if ((box.r > c.right + 3 || box.b > c.bottom + over || box.l < c.left - 3 || box.t < c.top - over) && c.width > 2 && c.height > 2) clip = clip || p;
      } else if (/hidden|clip/.test(s.overflowX + s.overflowY)) { scrolls = true; break; }
    }
    if (faded) continue;
    if (!scrolls) {
      // (a box as high as the board cuts it as the board's own edge does)
      const below = box.b > H + 3 && (!clip || clip.getBoundingClientRect().height > 0.9 * H);
      if (below) { if (box.t <= H - 2) add(short(n.data) + " is cut off at the bottom edge"); if (!under) under = box.t > H - 2 ? short(n.data) : ""; }
      else if (clip) add(short(n.data) + " is cut off by the box around it");
      else if (box.r > W + 2 || box.l < -2) add(short(n.data) + " runs past the " + (box.l < -2 ? "left" : "right") + " edge");
      if (below || !clip) rects.forEach(see);
      texts.push({ el, rects, data: n.data, fixed, size: parseFloat(st.fontSize) });
    }
  }
  for (let i = 0; i < texts.length && out.length < 12; i++) for (let j = i + 1; j < texts.length && out.length < 12; j++) {
    const a = texts[i], b = texts[j];
    if (a.fixed !== b.fixed || a.el.contains(b.el) || b.el.contains(a.el)) continue;
    let most = 0;
    for (const p of a.rects) for (const q of b.rects) {
      const w = Math.min(p.right, q.right) - Math.max(p.left, q.left), h = Math.min(p.bottom - 0.2 * p.height, q.bottom - 0.2 * q.height) - Math.max(p.top + 0.2 * p.height, q.top + 0.2 * q.height);
      if (w > 4 && h > 0.2 * Math.min(p.height, q.height)) most = Math.max(most, (w * h) / (0.6 * Math.min(p.width * p.height, q.width * q.height)));
    }
    if (most > 0.15) add(short(a.data) + " and " + short(b.data) + " are on top of each other");
  }
  // A table wider than the room it has: its column, or the slide's inside its margins.
  if (slide) for (const t of document.querySelectorAll("table")) {
    const c = t.getBoundingClientRect();
    if (c.width < 2 || t.closest("[hidden],[data-oa-ui]")) continue;
    let room = null;
    for (let p = t; p && p !== document.documentElement && !(p !== t && /auto|scroll|hidden|clip/.test(getComputedStyle(p).overflowX) && p !== document.body); p = p.parentElement) {
      const s = getComputedStyle(p), b = p.getBoundingClientRect();
      if (p !== t) { const r = { l: b.left + parseFloat(s.paddingLeft), r: b.right - parseFloat(s.paddingRight) }; if (c.right > r.r + 4 || c.left < r.l - 4) room = { ...r, over: Math.round(Math.max(c.right - r.r, r.l - c.left)), side: c.right - r.r >= r.l - c.left ? "right" : "left", page: p === document.body }; }
      if (/absolute|fixed/.test(s.position)) break;       // placed by hand: only what it stands in counts
    }
    if (room) add("the table from " + short(t.querySelector("th,td")?.textContent || "") + " runs " + room.over + " px past the " + (room.page ? "slide's " + room.side + " margin" : room.side + " of its column") + ": it is " + Math.round(c.width) + " wide, the room for it " + Math.round(room.r - room.l));
  }
  // A chart of a few bars with no numbers on it (nobody can point at a bar in a room), and a target drawn as one more bar.
  if (slide) for (const e of document.querySelectorAll("svg[data-oa-chart]")) {
    if (out.length >= 12) break;
    let c; try { c = JSON.parse(e.getAttribute("data-oa-chart")); } catch { continue; }
    if (!c || !/^(bar|column|stacked)$/.test(c.type) || !Array.isArray(c.series)) continue;
    const name = c.title || c.series[0]?.name || "the chart", bars = (c.labels || []).length * c.series.filter((s) => !s.line).length;
    if (!c.values && bars && bars <= 12) add("the chart " + short(String(name)) + " has no numbers on its bars: \"values\": true writes them");
    const aim = c.series.find((s) => !s.line && /\b(target|goal|plan|budget)\b/i.test(s.name || ""));
    if (aim) add("in the chart " + short(String(name)) + ", " + short(String(aim.name)) + " is one more bar: a target is a line over the bars (\"line\": true on its series)");
  }
  // (on a slide, its footer, date and number and the shapes of its master don't fill it: data-oa-ph, data-oa-master)
  const frame = (e) => slide && !!e.closest("[data-oa-ph],[data-oa-master]");
  const boxes = () => {
    for (const e of document.querySelectorAll("img,svg,canvas,video,table,[data-oa-shape],[data-oa-image]")) if (!frame(e)) see(e.getBoundingClientRect());
    for (const e of document.querySelectorAll("body *")) { if (frame(e)) continue; const s = getComputedStyle(e), c = e.getBoundingClientRect(); if ((s.backgroundImage !== "none" || !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(s.backgroundColor) || parseFloat(s.borderTopWidth) > 0) && c.height < H * 0.98) see(c); }
  };
  if (under != null) {
    boxes();
    const all = Math.max(low, document.documentElement.scrollHeight, document.body.scrollHeight);
    out.unshift("what is on it is " + Math.ceil(all) + " high, the " + (slide ? "slide " : "board ") + H + (under ? ": from " + under + " on it is below the edge" : ""));
  } else if (!slide && H > 600 && (texts.length || document.querySelector("img,svg,canvas,video"))) {
    boxes();
    if (low > 0 && low < H * 0.75 && high < (H - low) * 0.6) add("what is on it is " + Math.ceil(low) + " high, the board " + H + ": its lower " + Math.round((1 - low / H) * 100) + "% is empty");
  }
  if (slide && texts.length && out.length < 12) {
    low = 0; high = H;
    for (const t of texts) if (!frame(t.el)) t.rects.forEach(see);
    boxes();
    // (a third of a slide empty at the bottom shows from the back of a room too)
    if (high < H * 0.35 && low < H * 0.62) add("nothing is on the lower " + Math.round((1 - low / H) * 100) + "% of the slide: a picture, a chart, bigger words (t-h2, t-lead) or another layout would fill it");
  }
  return out;
}
