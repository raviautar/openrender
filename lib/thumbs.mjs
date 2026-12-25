// OpenRender board thumbnails: a small picture of each board, so a design zoomed out to fit shows its
// screens in miniature without a live frame per board. No dependencies.
//
// When Google Chrome or Chromium is on this machine, the server takes the pictures itself in the background:
// the browser opens the board (or viewer/thumb.html, the board scaled down, when it is wider than 480 px) with
// --headless --screenshot. Chrome writes the picture in a second or two (fifteen or more on a busy machine) but
// can take ten more to shut down, so it is stopped as soon as the file is written. Pictures are kept in
// <data>/cache/thumbs/<hash of the board file>-<w>x<h>.jpg, so a board that changes gets a new one and an
// unchanged board is never taken twice. Without a browser there are none, and the canvas loads live frames instead.
//
// The browser is not started in a session of its own: headless Chrome started that way (setsid) doesn't render
// on macOS. So it is stopped by its process id plus every process whose command line holds its own, new profile
// folder (its helpers and crash handler). A capture that fails or takes too long is tried again a minute later,
// then five minutes later, three tries in all for a board as it is now.
//
// OPENRENDER_BROWSER names the browser to use, or "none" for no thumbnails. OPENRENDER_THUMB_WORKERS is how many pictures are
// taken at once (2).

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn, execFile, execFileSync } from "node:child_process";
import { captureIn, cdpWanted, launchEnv, openCdp, protocolArgs } from "./cdp.mjs";
import { dashKey, readDoc, DASH_DIR } from "./dash-files.mjs";
import { codeKey, readCodeMeta } from "./code-files.mjs";
import { cssKeyOf } from "./ds.mjs";
import { motionKey } from "./motion-files.mjs";
import { writeAtomic, diskError } from "./atomic.mjs";

export const THUMB_W = 480;        // widest picture
const MAX_H = 3200;                // tallest picture
const TIMEOUT = 60000;             // one capture, start to picture
const RETRY = [60000, 300000];     // the waits before the second and the third try
const NAME = /^[0-9a-f]{16}-\d{1,5}x\d{1,5}(-dark)?\.jpg$/;      // -dark: a dashboard in the dark theme
const PS = ["-Ao", "pid=,args="];

export function findBrowser(env = process.env) {
  const want = (env.OPENRENDER_BROWSER || "").trim();
  if (want === "none") return null;
  const runnable = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };
  if (want) return runnable(want) ? want : null;
  for (const f of [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
  ]) if (runnable(f)) return f;
  for (const dir of (env.PATH || "").split(path.delimiter)) {
    if (!dir) continue;
    for (const n of ["chromium", "chromium-browser", "google-chrome", "google-chrome-stable"]) {
      const f = path.join(dir, n);
      if (runnable(f)) return f;
    }
  }
  return null;
}

// Flags every browser this starts gets first: OPENRENDER_BROWSER_ARGS, a JSON array or words split on spaces. A server
// whose browser needs its own (a serverless Chromium: --no-sandbox, --single-process, ...) sets them there.
export function browserArgs(env = process.env) {
  const v = (env.OPENRENDER_BROWSER_ARGS || "").trim();
  if (!v) return [];
  if (v.startsWith("[")) { try { const a = JSON.parse(v); return Array.isArray(a) ? a.map(String) : []; } catch { return []; } }
  return v.split(/\s+/);
}

// The command line of one start: OPENRENDER_BROWSER_ARGS, then `held` (the flags that hold it in, lib/egress.mjs), then
// its own. Light whatever the computer it runs on is set to: what is exported on a Mac in dark mode looks as anywhere else.
// A browser takes only the last --disable-features it is given, so they are joined into one.
const LIGHT = "--blink-settings=preferredColorScheme=1";
// Nothing fetched for itself: no component updates, no Optimization Guide models (50 MB a profile), no safe-browsing
// lists. A browser started here only draws what it is given.
const QUIET = ["--disable-component-update", "--disable-background-networking", "--disable-default-apps", "--disable-domain-reliability",
  "--disable-client-side-phishing-detection", "--safebrowsing-disable-auto-update",
  "--disable-features=OptimizationGuideModelDownloading,OptimizationHintsFetching,OptimizationTargetPrediction,OptimizationHints"];
export function launchArgs(args, held = [], env = process.env) {
  const all = [LIGHT, ...QUIET.filter((a) => a.startsWith("--disable-features=") || !args.includes(a)), ...browserArgs(env), ...held, ...args], off = "--disable-features=";
  const names = all.filter((a) => a.startsWith(off)).flatMap((a) => a.slice(off.length).split(",")).filter(Boolean);
  if (!names.length) return all;
  return [`${off}${[...new Set(names)].join(",")}`, ...all.filter((a) => !a.startsWith(off))];
}

// What a browser says once it has written a screenshot or a PDF: "<n> bytes written to file <path>" (Chrome),
// "Written to file <path>" (chrome-headless-shell, the serverless one).
export const WROTE_FILE = /bytes written to file|Written to file/i;

// A capture that came to nothing: the browser's last words, for the server's log (they say why).
// how: what ended it, e.g. "exit 1 after 2.1 s" or "no picture after 90 s".
export function logBrowserFailure(what, said, how = "") {
  const tail = String(said || "").trim().split("\n").slice(-30).join("\n").slice(-4000);
  console.error(`openrender: ${what} failed${how ? ` (${how})` : ""}${tail ? `; the browser said:\n${tail}` : "; the browser said nothing"}`);
}

// "exit 1 after 2.1 s", "signal SIGKILL after 60.0 s".
export function endedHow(code, signal, since) {
  const after = `after ${((Date.now() - since) / 1000).toFixed(1)} s`;
  return signal ? `signal ${signal} ${after}` : code == null ? `no picture ${after}` : `exit ${code} ${after}`;
}

export function workersFrom(env = process.env) {
  const n = Number.parseInt(env.OPENRENDER_THUMB_WORKERS, 10);
  return n > 0 ? Math.min(n, 16) : 2;
}

// The ids of the processes whose command line holds one of `marks`, from `ps -Ao pid=,args=` output.
export function pidsHolding(psOut, marks) {
  const pids = [];
  for (const line of String(psOut).split("\n")) {
    const m = line.match(/^\s*(\d+)\s+(.*)$/);
    if (!m || Number(m[1]) === process.pid) continue;
    if (marks.some((k) => m[2].includes(k))) pids.push(Number(m[1]));
  }
  return pids;
}

function killAll(pids) {
  for (const pid of pids) try { process.kill(pid, "SIGKILL"); } catch {}
}

// Stop every process that holds one of `marks` (profile folders) on its command line.
export function sweep(marks) {
  if (!marks.length || process.platform === "win32") return Promise.resolve();
  return new Promise((resolve) => execFile("ps", PS, { maxBuffer: 32 << 20 }, (err, out) => {
    if (!err) killAll(pidsHolding(out, marks));
    resolve();
  }));
}
function sweepNow(marks) {
  if (!marks.length || process.platform === "win32") return;
  try { killAll(pidsHolding(execFileSync("ps", PS, { encoding: "utf8", maxBuffer: 32 << 20 }), marks)); } catch {}
}

export function openThumbs({
  store, dataDir, emit = () => {}, origin, browser: given, workers = workersFrom(), extraKey = () => "",
  timeout = TIMEOUT, retry = RETRY, again = 3600000, hold = async () => [],
  stillUrl = null,                 // an animation's frame as a page (lib/motion.mjs)
  drawsNothing = () => false,      // a code render whose text didn't compile when its card's picture was taken
}) {
  // The Chrome found here takes its pictures kept warm over the protocol, as on the hosted site: 124 board pictures in 20 to
  // 24 s instead of 67 to 82 s with a browser started for each (round 26, this Mac, twice each). A browser given (a
  // stand-in that only knows --screenshot) is started for each, as is any with OPENRENDER_BROWSER_CDP=0.
  const browser = given === undefined ? findBrowser() : given, ownBrowser = given === undefined;
  const warmHere = () => ownBrowser && process.env.OPENRENDER_BROWSER_CDP !== "0";
  const DIR = path.join(dataDir, "cache", "thumbs");
  const PROFILES = path.join(DIR, ".profiles");
  const tries = retry.length + 1;  // per board as it is now
  const hashes = new Map();        // board file path -> {key, hash}
  const queue = [];                // jobs, the next one first
  const jobs = new Map();          // name -> job (queued, running or waiting to be tried again)
  const failed = new Map();        // name -> failed tries so far
  const gaveUp = new Map();        // name -> when: left alone for an hour, as a browser that was being updated works again
  const isGivenUp = (name) => {
    if (Date.now() - gaveUp.get(name) < again) return true;
    if (gaveUp.delete(name)) failed.delete(name);
    return false;
  };
  const timers = new Set();        // waits before a retry
  const live = new Map();          // profile folder -> browser process, until both are gone
  const slots = new Set();         // browser profiles in use
  let active = 0, closed = false;
  // the design system a design or a deck uses, as part of its pictures' names: "" when none
  const sysKey = (id) => { try { const k = extraKey(id); return k ? `|${k}` : ""; } catch { return ""; } };

  // Is this picture there? One a page asks for is marked as asked for today: the ones nobody does go (lib/tidy.mjs).
  function there(name) {
    const f = path.join(DIR, name);
    let st;
    try { st = fs.statSync(f); } catch { return false; }
    if (Date.now() - st.mtimeMs > 86400000) { try { fs.utimesSync(f, new Date(), new Date()); } catch {} }
    return true;
  }

  function hashOf(file) {
    let st;
    try { st = fs.statSync(file); } catch { return null; }
    const key = `${st.size}:${st.mtimeMs}`;
    const hit = hashes.get(file);
    if (hit && hit.key === key) return hit.hash;
    let hash;
    try { hash = crypto.createHash("sha1").update(fs.readFileSync(file)).digest("hex").slice(0, 16); } catch { return null; }
    if (hashes.size > 20000) hashes.clear();
    hashes.set(file, { key, hash });
    return hash;
  }

  // The thumbnails of a page's boards: {available, thumbs: {file: url}, pending}. Missing ones are queued,
  // this page's first.
  // A deck's slides: each picture is of the slide file, the deck's theme.css and its background and size together.
  function slideJob(id, file, deck) {
    const { w, h } = deck;
    let hash = hashOf(store.slideFile(id, file));
    if (!hash) return null;
    const theme = hashOf(store.slideFile(id, "theme.css")) || "";
    hash = crypto.createHash("sha1").update(`${hash}|${theme}|${deck.deck.background}|${w}x${h}${sysKey(id)}`).digest("hex").slice(0, 16);
    const name = `${hash}-${w}x${h}.jpg`;
    return { name, id, file, src: `/a/${encodeURIComponent(id)}/files/project/${encodeURIComponent(file)}`, w, h };
  }

  function forDeck(id, { queue: take = true } = {}) {
    const deck = store.readDeck(id);
    const thumbs = {}, todo = [];
    for (const s of deck.deck.slides) {
      const t = slideJob(id, s.file, deck);
      if (!t) continue;
      if (there(t.name)) thumbs[s.file] = `/thumbs/${t.name}`;
      else if (browser && !isGivenUp(t.name)) todo.push(t);
    }
    if (!take) return { available: !!browser, thumbs, pending: todo.length };
    // In deck order: the first slides first.
    for (const t of todo) {
      const j = jobs.get(t.name);
      if (j) { if (!j.targets.some((x) => x.id === id && x.file === t.file)) j.targets.push({ id, file: t.file }); continue; }
      const job = { ...t, targets: [{ id, file: t.file }], running: false, waiting: false };
      jobs.set(t.name, job);
      queue.push(job);
    }
    pump();
    return { available: !!browser, thumbs, pending: todo.length };
  }

  // queue: false only says which are there and how many are missing. only: the boards to take now (those in view and
  // just around it), the others when somebody gets there. more: so many missing ones besides, from anywhere in the
  // design (the page's own first, then the other pages in order), taken a few at a time while the page is left alone.
  // -> {available, thumbs: {file: url}, pending, missing: [the files queued], left: missing in the whole design}
  function forPage(id, pageId, { queue: take = true, only = null, more = 0 } = {}) {
    const a = store.get(id);
    if (a.type === "slides") return forDeck(id, { queue: take });
    if (a.type !== "design") return { available: !!browser, thumbs: {}, pending: 0 };
    const { canvas } = store.readCanvas(id);
    const pages = Array.isArray(canvas.pages) ? canvas.pages : [];
    const page = pageId || canvas.launch?.page || pages[0]?.id;
    const dir = a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "";
    const thumbs = {}, todo = [];
    // The design's tweaks show in every board, so a picture is of the board file and the tweaks together.
    let tweaks = null;
    try { tweaks = store.tweaksFile ? hashOf(store.tweaksFile(id)) : null; } catch {}
    const sk = sysKey(id);
    if (sk) tweaks = (tweaks || "") + sk;
    // The extra ones come from the pages nearest this one, the next before the one before it, so going on to the next
    // page finds its pictures taken.
    const order = pages.map((x) => x.id), at = order.indexOf(page), rank = (b) => { const i = order.indexOf(b.page ?? pages[0]?.id); return i === at ? -1 : i > at ? (i - at) * 2 - 1 : (at - i) * 2; };
    const extra = [];
    let left = 0;
    for (const [file, b] of Object.entries(canvas.boards || {}).sort(([, a], [, c]) => (more ? rank(a) - rank(c) : 0))) {
      const here = b && (b.page ?? pages[0]?.id) === page;
      if (!b) continue;
      const w = Math.round(Number(b.w)), h = Math.round(Number(b.h));
      if (!(w > 0 && h > 0)) continue;
      let hash = hashOf(store.boardFile(id, file));
      if (!hash) continue;
      if (tweaks) hash = crypto.createHash("sha1").update(hash + tweaks).digest("hex").slice(0, 16);
      const name = `${hash}-${w}x${h}.jpg`;
      if (there(name)) { if (here) thumbs[file] = `/thumbs/${name}`; continue; }
      if (!browser || isGivenUp(name)) continue;
      left++;
      const job = { name, id, file, src: `/a/${encodeURIComponent(id)}/files/${(dir + file).split("/").map(encodeURIComponent).join("/")}`, w, h };
      if (here && (!only || only.has(file))) todo.push(job);
      else if (extra.length < more && !jobs.has(name)) extra.push(job);
    }
    todo.push(...extra);
    const missing = todo.map((t) => t.file);
    if (!take) return { available: !!browser, thumbs, pending: todo.length, missing, left };
    // This page's boards go to the front, in the order of the canvas. One waiting to be tried again keeps waiting.
    for (const t of todo.reverse()) {
      const j = jobs.get(t.name);
      if (j) {
        if (!j.targets.some((x) => x.id === id && x.file === t.file)) j.targets.push({ id, file: t.file });
        if (!j.running && !j.waiting) { queue.splice(queue.indexOf(j), 1); queue.unshift(j); }
        continue;
      }
      const job = { ...t, targets: [{ id, file: t.file }], running: false, waiting: false };
      jobs.set(t.name, job);
      queue.unshift(job);
    }
    pump();
    return { available: !!browser, thumbs, pending: todo.length, missing, left };
  }

  // Has this picture, or sees to it that it is taken: its url, or null while it isn't there. wide: see picture() below.
  function want(job, { first = false } = {}) {
    if (!job) return null;
    if (there(job.name)) return `/thumbs/${job.name}`;
    if (!browser || isGivenUp(job.name) || closed) return null;
    const j = jobs.get(job.name);
    if (j) { if (!j.targets.some((x) => x.id === job.id && x.file === job.file)) j.targets.push({ id: job.id, file: job.file }); return null; }
    const it = { ...job, targets: [{ id: job.id, file: job.file }], running: false, waiting: false };
    jobs.set(job.name, it);
    if (first) queue.unshift(it); else queue.push(it);
    pump();
    return null;
  }

  // A dashboard's card: the page as it shows, 1280 × 800, taken from /a/<id>?embed=1 once its data has loaded.
  // dark: the same page in the dark theme, for a home shown dark.
  function dashJob(id, dark = false) {
    if (store.get(id).type !== "data") return null;
    const w = 1280, h = 800;
    let key = dashKey(store.rootOf(id));
    // the design system its look follows is in the picture too
    const system = readDoc(path.join(store.rootOf(id), DASH_DIR, "look.json")).value?.system?.designSystem;
    if (system) {
      let now = "";
      try { now = store.get(system).type === "design-system" ? cssKeyOf(store.rootOf(system)) : ""; } catch {}
      key = crypto.createHash("sha1").update(`${key}|${system}|${now}`).digest("hex").slice(0, 16);
    }
    return { name: `${key}-${w}x${h}${dark ? "-dark" : ""}.jpg`, id, file: "index.html", src: `/a/${encodeURIComponent(id)}?embed=1${dark ? "&theme=dark" : ""}`, w, h, wait: 9000,
      // the page runs in a sandboxed frame; headless --screenshot only paints it in the same process
      args: ["--disable-features=IsolateSandboxedIframes"],
      drawn: "[window, window.frames[0]].some((w) => { try { return w.openRenderDrawn; } catch { return false; } })" };
  }
  const coverDash = (id, { dark = false } = {}) => { try { return want(dashJob(id, dark)); } catch { return null; } };

  // A code render's card: the render alone, 1280 x 800, from /a/<id>?embed=1. A code file has none (its first lines show).
  function codeJob(id) {
    if (store.get(id).type !== "code" || readCodeMeta(store.rootOf(id)).kind === "code") return null;
    const w = 1280, h = 800;
    const name = `${crypto.createHash("sha1").update(`code|${id}|${codeKey(store.rootOf(id))}`).digest("hex").slice(0, 16)}-${w}x${h}.jpg`;
    // Over the DevTools protocol, which waits until the frame has drawn: the command line's --screenshot often fires
    // first. The frame stays in a process of its own, apart from OpenRender's page.
    return { name, id, file: "preview", src: `/a/${encodeURIComponent(id)}?embed=1`, w, h, wait: 1500, cdp: { until: "window.frames[0]?.openRenderDrawn", settle: 1600 } };
  }
  const coverCode = (id) => { try { return want(codeJob(id)); } catch { return null; } };

  // An animation's card: the frame that stands for it (lib/motion.mjs cover), in its own shape.
  function motionJob(id) {
    if (!stillUrl || store.get(id).type !== "motion") return null;
    const { url, w, h } = stillUrl(id, { width: 960 });
    return { name: `${crypto.createHash("sha1").update(`motion|${id}|${motionKey(store.rootOf(id))}|${sysKey(id)}`).digest("hex").slice(0, 16)}-${w}x${h}.jpg`, id, file: "preview", src: url, w, h, wait: 2000, cdp: { until: "window.openRenderDrawn", settle: 100 } };
  }
  const coverMotion = (id) => { try { return want(motionJob(id)); } catch { return null; } };

  // A board of a design as it is now: its picture's name and where it is taken from.
  function boardJob(id, file) {
    const a = store.get(id);
    if (a.type === "slides") return slideJob(id, file, store.readDeck(id));
    if (a.type !== "design") return null;
    const b = store.readCanvas(id).canvas.boards?.[file];
    if (!b) return null;
    const w = Math.round(Number(b.w)), h = Math.round(Number(b.h));
    if (!(w > 0 && h > 0)) return null;
    const dir = a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "";
    let hash = hashOf(store.boardFile(id, file));
    if (!hash) return null;
    let tweaks = null;
    try { tweaks = store.tweaksFile ? hashOf(store.tweaksFile(id)) : null; } catch {}
    const sk = sysKey(id);
    if (sk) tweaks = (tweaks || "") + sk;
    if (tweaks) hash = crypto.createHash("sha1").update(hash + tweaks).digest("hex").slice(0, 16);
    return { name: `${hash}-${w}x${h}.jpg`, id, file, src: `/a/${encodeURIComponent(id)}/files/${(dir + file).split("/").map(encodeURIComponent).join("/")}`, w, h };
  }
  // The picture of the board an artifact shows on its gallery card ("Set as thumbnail"): its url, or null while
  // it is being taken (it is queued after the boards someone is looking at) or when there is no browser.
  const cover = (id, file) => { try { return want(boardJob(id, file)); } catch { return null; } };

  // The picture that goes with a link to a render (lib/page-head.mjs): up to 1200 wide, of its first or chosen board or
  // slide, else of its page without the bars. Taken when somebody asks for it: -> its file, or null after `ms`.
  function pictureJob(id) {
    const a = store.get(id);
    let job = null;
    if (a.type === "slides") job = boardJob(id, a.thumbnail || store.readDeck(id).deck.slides.find((s) => !s.skip)?.file);
    else if (a.type === "design") {
      const { canvas } = store.readCanvas(id), page = canvas.launch?.page || canvas.pages?.[0]?.id, all = Object.entries(canvas.boards || {});
      const on = all.filter(([, b]) => (b?.page ?? canvas.pages?.[0]?.id) === page).sort(([, p], [, q]) => p.y - q.y || p.x - q.x);
      job = boardJob(id, a.thumbnail || (on[0] || all[0])?.[0]);
    } else if (a.type === "data") job = dashJob(id);
    else if (a.type === "code") job = codeJob(id);
    else if (a.type === "motion") job = motionJob(id);
    const key = job ? job.name : `plain2|${id}|${a.updatedAt}`;
    job ||= { id, file: "page", src: `/a/${encodeURIComponent(id)}?embed=1&plain=1`, w: 1200, h: 630, wait: 2500, cdp: { until: "document.body.dataset.ready === '1'", settle: 700 } };
    // A whiteboard is far smaller here than it is worked on: twice as sharp, or its thin lines break up; and as its export
    // shows it, in the middle of the picture.
    if (a.type === "whiteboard") Object.assign(job, { src: `/a/${encodeURIComponent(id)}?export=1200x630`, cdp: { ...job.cdp, scale: 2 } });
    const W = Math.min(1200, job.w), H = Math.round(Math.min((job.h * W) / job.w, W < 600 ? MAX_H : W * 0.66));
    return { ...job, name: `${crypto.createHash("sha1").update(`picture|${key}`).digest("hex").slice(0, 16)}-${W}x${H}.jpg`, W, H };
  }
  async function picture(id, ms = 25000) {
    let job;
    try { job = pictureJob(id); } catch { return null; }
    const end = Date.now() + ms;
    for (;;) {
      if (want(job, { first: true })) return path.join(DIR, job.name);
      if (!jobs.has(job.name) || jobs.get(job.name).waiting || Date.now() > end) return null;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  function pump() {
    while (!closed && active < workers && queue.length) {
      const job = queue.shift();
      job.running = true;
      active++;
      const slot = [...Array(workers).keys()].find((i) => !slots.has(i));
      slots.add(slot);
      // A disk that is full stops it before there is a browser: that is a picture missing, never the server's end.
      take(job, slot).catch((e) => { job.disk = !!diskError(e); if (!job.disk || !failed.has(job.name)) logBrowserFailure(`board picture ${job.name}`, "", e.message); return false; }).then((ok) => {
        active--;
        slots.delete(slot);
        job.running = false;
        if (ok) { jobs.delete(job.name); failed.delete(job.name); }
        else if (!closed) later(job);
        pump();
      });
    }
  }

  // A failed capture: tried again after a while, until it has had its tries.
  function later(job) {
    const n = Math.min((failed.get(job.name) || 0) + 1, job.disk ? tries - 1 : tries);      // there may be room again later
    failed.set(job.name, n);
    if (n >= tries) {
      for (const name of [...gaveUp.keys()]) isGivenUp(name);      // the ones nobody asks for again go too
      gaveUp.set(job.name, Date.now()); jobs.delete(job.name);
      return;
    }
    job.waiting = true;
    const t = setTimeout(() => {
      timers.delete(t);
      if (closed) return;
      job.waiting = false;
      queue.push(job);
      pump();
    }, retry[n - 1]);
    t.unref?.();
    timers.add(t);
  }

  // Over the protocol (the hosted site's way, and a code render's or an animation's card): one browser kept running
  // between pictures (one for each set of flags), each picture in a browser context of its own. A browser started for
  // every picture cost a second or more and a burst of processes each time. It is closed after WARM_IDLE_MS with
  // nothing to do, when a picture went wrong in it, or with close().
  const WARM_IDLE_MS = 60000;
  const warm = new Map();       // flags -> {key, profile, b, said, users, idle, dead}
  function warmBrowser(flags, held) {
    const key = [...held, ...flags].join(" ");
    let w = warm.get(key);
    if (w && !w.dead && !w.b.ended) { clearTimeout(w.idle); w.users++; return w; }
    if (w) retireWarm(w);
    fs.mkdirSync(PROFILES, { recursive: true });
    const profile = fs.mkdtempSync(path.join(PROFILES, "warm-"));
    w = { key, profile, said: "", users: 1, idle: null, dead: false };
    const args = ["--headless", "--disable-gpu", "--enable-unsafe-swiftshader", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain", `--user-data-dir=${profile}`, ...flags];
    w.b = openCdp(browser, protocolArgs(launchArgs(args, held)), { onStderr: (d) => { w.said = (w.said + d).slice(-4000); } });
    live.set(profile, { kill() { w.b.close(); } });
    warm.set(key, w);
    return w;
  }
  function retireWarm(w) { w.dead = true; if (warm.get(w.key) === w) warm.delete(w.key); }
  function closeWarm(w) {
    if (w.closed) return;
    w.closed = true;
    clearTimeout(w.idle);
    w.b.close();
    sweep([w.profile]).then(() => { live.delete(w.profile); fs.rm(w.profile, { recursive: true, force: true }, () => {}); });
  }
  function doneWithWarm(w, drop) {
    w.users--;
    if (drop || w.b.ended) retireWarm(w);
    if (w.users > 0) return;
    if (w.dead) return closeWarm(w);
    clearTimeout(w.idle);
    w.idle = setTimeout(() => { if (!w.users) { retireWarm(w); closeWarm(w); } }, WARM_IDLE_MS);
    w.idle.unref?.();
  }
  async function shootWarm(flags, held, opts) {
    for (let tries = 0; ; tries++) {
      const w = warmBrowser(flags, held);
      let context;
      try { ({ browserContextId: context } = await w.b.send("Target.createBrowserContext", { disposeOnDetach: false })); } catch (e) {
        doneWithWarm(w, true);
        if (tries) { e.said = w.said; throw e; }
        continue;   // the browser kept running had ended: once more with a new one
      }
      let drop = false;
      try { return await captureIn(w.b, { ...opts, context }); } catch (e) {
        drop = true;   // a page that never ends, or a browser that went wrong: the next picture gets a new one
        e.said = w.said;
        throw e;
      } finally {
        if (!drop) await w.b.send("Target.disposeBrowserContext", { browserContextId: context }).catch(() => { drop = true; });
        doneWithWarm(w, drop);
      }
    }
  }

  async function take(job, slot) {
    let held;
    try { held = await hold(); } catch (e) { logBrowserFailure(`board picture ${job.name}`, "", e.message); return false; }
    if (closed) return false;
    return new Promise((resolve) => {
      fs.mkdirSync(DIR, { recursive: true });
      const s = Math.min(1, (job.W || THUMB_W) / job.w);
      const W = job.W || Math.max(1, Math.round(job.w * s)), H = job.H || Math.max(1, Math.min(MAX_H, Math.round(job.h * s)));
      const tmp = path.join(DIR, `.tmp-${slot}-${job.name}`);
      // A new profile each time: a browser stopped early can leave its profile locked. Its path also marks the
      // browser's processes, to stop them all.
      fs.mkdirSync(PROFILES, { recursive: true });
      const profile = fs.mkdtempSync(path.join(PROFILES, `w${slot}-`));
      const url = s === 1 ? origin() + job.src : `${origin()}/viewer/thumb.html?src=${encodeURIComponent(job.src)}&w=${job.w}&h=${job.h}&s=${s}`;
      const args = [
        "--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
        "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain",
        `--user-data-dir=${profile}`,
        `--window-size=${W},${H}`, "--force-device-scale-factor=1", `--virtual-time-budget=${job.wait || 5000}`,
        ...(job.args || []), `--screenshot=${tmp}`, url,
      ];
      if (job.cdp || cdpWanted() || warmHere()) {
        fs.rm(profile, { recursive: true, force: true }, () => {});
        const kind = /\.jpe?g$/i.test(job.name) ? "jpeg" : "png";
        shootWarm(job.args || [], held, { url, width: W, height: H, budget: job.wait || 5000, kind, timeout, frames: !job.cdp, settle: 80, ...(job.drawn ? { until: job.drawn } : {}), ...job.cdp })
          .then((buf) => {
            if (closed) return resolve(false);
            // A blank picture of code that doesn't compile isn't kept: the card shows its lines and says so instead.
            if (job.file === "preview" && (() => { try { return store.get(job.id).type === "code" && drawsNothing(job.id); } catch { return false; } })()) return resolve(false);
            writeAtomic(path.join(DIR, job.name), buf, { sync: false });
            for (const t of job.targets) emit({ type: "thumb", id: t.id, file: t.file, url: `/thumbs/${job.name}` });
            resolve(true);
          }).catch((e) => { job.disk = !!diskError(e); if (!closed) logBrowserFailure(`board picture ${job.name}`, e.said, e.message); resolve(false); });
        return;
      }
      let p;
      // Not detached: see the top of this file.
      try { p = spawn(browser, launchArgs(args, held), { env: launchEnv(process.env, args), stdio: ["ignore", "ignore", "pipe"] }); } catch {
        fs.rm(profile, { recursive: true, force: true }, () => {});
        return resolve(false);
      }
      live.set(profile, p);
      const since = Date.now();
      let how = "";
      // The browser and its helper processes.
      const kill = () => { try { p.kill("SIGKILL"); } catch {} return sweep([profile]); };
      const timer = setTimeout(() => { how = endedHow(null, null, since); kill(); }, timeout);
      // (all of it: a full disk takes a part, and half a picture would be shown from then on)
      const written = () => { try { return fs.statSync(tmp).size >= (Number(/(\d+) bytes written to file/i.exec(said)?.[1]) || 1); } catch { return false; } };
      // "<n> bytes written to file <path>": the picture is done; the rest is Chrome shutting down.
      let said = "", done = false;
      p.stderr.on("data", (d) => {
        said = (said + d).slice(-4000);
        if (!done && WROTE_FILE.test(said)) {
          done = true;
          setTimeout(() => { if (written()) end(true); kill(); }, 50);
        }
      });
      let ended = false;
      const end = (ok) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        // Helpers can outlive the browser for a moment: stop what is left, then drop the profile.
        if (!closed) {
          setTimeout(() => sweep([profile]).then(() => {
            live.delete(profile);
            fs.rm(profile, { recursive: true, force: true }, () => {});
          }), 1500).unref?.();
        }
        if (ok && !closed) {
          try {
            fs.renameSync(tmp, path.join(DIR, job.name));
            for (const t of job.targets) emit({ type: "thumb", id: t.id, file: t.file, url: `/thumbs/${job.name}` });
            return resolve(true);
          } catch {}
        }
        try { fs.unlinkSync(tmp); } catch {}
        if (!closed) logBrowserFailure(`board picture ${job.name}`, said, how);
        resolve(false);
      };
      p.on("error", (e) => { how ||= `could not start: ${e.message}`; end(false); });
      p.on("exit", (code, signal) => { how ||= endedHow(code, signal, since); end(code === 0 && written()); });
    });
  }

  // The picture file behind /thumbs/<name>, or null.
  function file(name) {
    if (!NAME.test(name)) return null;
    const f = path.join(DIR, name);
    return fs.existsSync(f) ? f : null;
  }

  // Stops every browser this has started, helpers included, before it returns.
  function close() {
    closed = true;
    for (const w of warm.values()) { retireWarm(w); clearTimeout(w.idle); }
    queue.length = 0;
    for (const t of timers) clearTimeout(t);
    timers.clear();
    for (const p of live.values()) try { p.kill("SIGKILL"); } catch {}
    const marks = [...live.keys()];
    sweepNow(marks);
    for (const m of marks) try { fs.rmSync(m, { recursive: true, force: true }); } catch {}
    live.clear();
  }

  return {
    available: !!browser, browser, workers, forPage, forDeck, cover, coverDash, coverCode, coverMotion, picture, file, close,
    get pending() { return queue.length + active; },
    get waiting() { return timers.size; },
  };
}
