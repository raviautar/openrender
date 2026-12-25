// OpenRender: a deck exported, by the server's Chrome or Chromium (the one lib/thumbs.mjs found). No
// dependencies.
//
//   pdf    every slide that isn't skipped, one page each at slide size (viewer/deck-print.html, printed)
//   png    one slide (the first when none is named), at slide size
//   zip    every slide that isn't skipped, as PNGs in a .zip
//   pptx   PowerPoint (lib/pptx.mjs): fonts "current" or "basic" give an editable file, built from where Chrome
//          measured every text, shape, picture, table and chart (viewer/measure.js), with a picture of what PowerPoint
//          can't draw (a chart PowerPoint has goes as one of its own, with its numbers); "pictures" gives one
//          full-bleed picture per slide. Speaker notes go in the notes pages either
//          way. A design's PowerPoint (lib/design-pptx.mjs) is made with the same parts: measure and dress.
//
// Empty placeholders are hidden in every export, as when presenting.

import fs, { exportsDir } from "./files.mjs";
import path from "node:path";
import { spawn } from "node:child_process";
import http from "node:http";
import crypto from "node:crypto";
import { SECRET_HEADER, kindOf } from "./gate.mjs";
import { reachAt } from "./egress.mjs";
import { sweep, launchArgs, WROTE_FILE, logBrowserFailure } from "./thumbs.mjs";
import { capture as cdpCapture, cdpWanted, inTurn, launchEnv, openCdp, captureIn, protocolArgs } from "./cdp.mjs";
import { templateOut, ownMaster, TEMPLATE_ZIP, TEMPLATE_MOST } from "./pptx-template.mjs";
import { StoreError } from "./store.mjs";
import { zip, readZip } from "./zip.mjs";
import { pptx, imageExt, fontsToKnow } from "./pptx.mjs";
import { pixels, cutOut, roomFor, crop } from "./png.mjs";

const TIMEOUT = 90000;
const PARALLEL = 3;
const MAX_LAYERS = 8;              // pictures taken of one slide for what PowerPoint can't draw; past it the slide is one picture
// Slides measured in one page: as many as 120 full HD slides take, so a deck of 120 is measured in one start of the
// browser (each start is half a second; 12 to a page took 7.6 s for 120 slides, one page 1.7 s). Big boards of a design
// make fewer to a page. A browser page holds as much when it prints a deck's PDF.
const PAGE_AREA = 120 * 1920 * 1080, PAGE_FRAMES = 120;
export function measurePages(frames) {
  const pages = [];
  let cur = [], area = 0;
  for (const f of frames) {
    const a = Math.max(1, f.w) * Math.max(1, f.h);
    if (cur.length && (cur.length >= PAGE_FRAMES || area + a > PAGE_AREA)) { pages.push(cur); cur = []; area = 0; }
    cur.push(f); area += a;
  }
  if (cur.length) pages.push(cur);
  return pages;
}

// fn over the list, PARALLEL at a time, in order.
export async function few(list, fn) {
  const out = new Array(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL, list.length) }, async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i], i); } }));
  return out;
}

// hold(): see lib/export.mjs. secret: what this app asks of its own callers (lib/gate.mjs).
// appHost(): the address the app listens on (server.address().address): its own pictures are fetched from there.
// The deck's sections for a PowerPoint made of it: [{name, slides: [places in out, from 0]}]. Sections made on import
// from a file's section slides go only once someone made or renamed one: the file had none, and PowerPoint would show
// them (and one without a name before them) where its owner never made any.
export function sectionsOut(deck, out) {
  const made = Array.isArray(deck.sectionsMade) ? deck.sectionsMade : null;
  if (made && deck.sections.every((c) => made.some((m) => m.id === c.id && m.name === c.name))) return [];
  return deck.sections.map((c) => ({ name: c.name, slides: out.flatMap((s, i) => (s.section === c.id ? [i] : [])) })).filter((c) => c.slides.length);
}

export function openSlidesExport({ store, browser, origin, hold = async () => [], secret = null, appHost = () => null }) {

  // Run the browser once, in turn (lib/cdp.mjs); it writes `out` (a picture or a PDF), or prints the page (dump: true).
  // clear: a picture with nothing behind the page.
  const chrome = (url, opt) => inTurn(async () => {
    const room = opt.kind === "png" ? roomFor(opt.w, opt.h) : opt, got = await one(url, { ...opt, w: room.w, h: room.h });
    // (A clear one is a layer, which dress() cuts its things out of.)
    return !opt.clear && (room.w > opt.w || room.h > opt.h) ? crop(got, opt.w, opt.h, opt.scale || 1) : got;
  });
  async function one(url, { w, h, kind, budget = 8000, stop = null, scale = 1, clear = false }) {
    const held = await hold();
    return new Promise((resolve, reject) => {
      const BASE = exportsDir();
      fs.mkdirSync(BASE, { recursive: true });
      const dir = fs.mkdtempSync(path.join(BASE, "s-"));
      const profile = path.join(dir, "profile");
      const out = path.join(dir, kind === "pdf" ? "deck.pdf" : "shot.png");
      const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
        "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain",
        `--user-data-dir=${profile}`, `--window-size=${w},${h}`, `--force-device-scale-factor=${scale}`, `--virtual-time-budget=${budget}`,
        // The slides are sandboxed (lib/http.mjs SANDBOX) inside viewer/deck-print.html: laid out and printed only when
        // they share its process.
        "--disable-features=IsolateSandboxedIframes"];
      if (kind === "pdf") args.push("--no-pdf-header-footer", "--print-to-pdf-no-header", `--print-to-pdf=${out}`);
      else if (kind === "dom") args.push("--dump-dom");
      else args.push(`--screenshot=${out}`, ...(clear ? ["--default-background-color=00000000"] : []));
      args.push(url);
      if (cdpWanted()) {
        cdpCapture(browser, launchArgs(args, held), { url, width: w, height: h, scale, clear, budget, kind: kind === "pdf" ? "pdf" : kind === "dom" ? "dom" : "png", timeout: TIMEOUT })
          .then(resolve, (e) => { logBrowserFailure("deck export", e.said, e.message); reject(new StoreError(500, "the browser didn't finish the export. Try again.")); })
          .finally(() => sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {})));
        return;
      }
      let p;
      try { p = spawn(browser, launchArgs(args, held), { env: launchEnv(process.env, args), stdio: ["ignore", "pipe", "pipe"] }); } catch (e) {
        fs.rm(dir, { recursive: true, force: true }, () => {});
        return reject(new StoreError(500, `couldn't start the browser: ${e.message}`));
      }
      let done = false, said = "", stopped = false;
      const chunks = [];
      const written = () => { try { return fs.statSync(out).size > 0; } catch { return false; } };
      const finish = (ok) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { p.kill("SIGKILL"); } catch {}
        let buf = null;
        if (ok) { if (kind === "dom") buf = Buffer.concat(chunks); else try { buf = fs.readFileSync(out); } catch {} }
        sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
        if (buf && buf.length) resolve(buf);
        else { if (!stopped) logBrowserFailure("deck export", said); reject(new StoreError(500, "the browser didn't finish the export. Try again.")); }
      };
      const timer = setTimeout(() => finish(kind === "dom" ? chunks.length > 0 : written()), TIMEOUT);
      p.stdout.on("data", (d) => chunks.push(d));
      p.stderr.on("data", (d) => {
        said = (said + d).slice(-4000);
        if (kind !== "dom" && WROTE_FILE.test(said)) setTimeout(() => finish(written()), 80);
      });
      p.on("error", () => finish(false));
      p.on("exit", () => setTimeout(() => finish(kind === "dom" ? true : written()), 30));
      if (stop) stop.addEventListener("abort", () => { stopped = true; finish(false); });
    });
  }

  const slideUrl = (id, file, q) => `${origin()}/a/${encodeURIComponent(id)}/files/project/${encodeURIComponent(file)}?${q}`;

  // Every slide's picture, taken in one browser (a few for many slides) kept open for them (lib/cdp.mjs), not a browser
  // started for each: ten slides' .zip took 4.5 s that way, 2.3 s so. A slide one of them couldn't take is taken alone.
  const shot1 = (id, s, w, h) => chrome(slideUrl(id, s.file, "present=1"), { w, h, kind: "png", budget: 5000 });
  async function shots(id, list, w, h) {
    if (list.length < 2) return few(list, (s) => shot1(id, s, w, h));
    const out = new Array(list.length).fill(null), n = Math.min(PARALLEL, Math.ceil(list.length / 4));
    const groups = Array.from({ length: n }, (_, k) => list.map((s, i) => i).filter((i) => i % n === k));
    await Promise.all(groups.map((g) => inTurn(() => shotsIn(id, g.map((i) => list[i]), w, h).then((got) => g.forEach((i, j) => { out[i] = got[j]; })))));
    return Promise.all(out.map((png, i) => png || shot1(id, list[i], w, h)));
  }
  async function shotsIn(id, list, w, h) {
    const held = await hold(), BASE = exportsDir();
    fs.mkdirSync(BASE, { recursive: true });
    const dir = fs.mkdtempSync(path.join(BASE, "s-")), profile = path.join(dir, "profile");
    const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain", `--user-data-dir=${profile}`,
      "--disable-features=IsolateSandboxedIframes"];
    let said = "", b = null;
    const got = [];
    try {
      b = openCdp(browser, protocolArgs(launchArgs(args, held)), { onStderr: (d) => { said = (said + d).slice(-4000); } });
      for (const sl of list) {
        const png = await captureIn(b, { url: slideUrl(id, sl.file, "present=1"), width: w, height: h, budget: 5000, kind: "png", timeout: TIMEOUT, close: true })
          .catch((e) => { logBrowserFailure("deck export (a slide's picture)", said, e.message); return null; });
        got.push(Buffer.isBuffer(png) && png.length ? png : Array.isArray(png) && png[0]?.length ? png[0] : null);
      }
    } catch (e) {
      logBrowserFailure("deck export (slides' pictures)", said, e.message);
    } finally {
      b?.close();
      sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
    }
    return list.map((_, i) => got[i] || null);
  }

  // What Chrome measured on each frame, {file: data} (viewer/measure.js; null when it said nothing). frames: [{file, w, h}]
  // of the render's project. The measuring page (viewer/deck-print.html) asks for its frames and posts what they said back
  // (measured() below); the browser is closed as soon as it arrives.
  const waiting = new Map();
  async function measure(id, frames) {
    const all = {};
    for (const some of measurePages(frames)) Object.assign(all, await measureSome(id, some));
    return all;
  }
  // A page that didn't come back (what it measured too big to send, say, with pictures written into the slides) is
  // measured again in halves, down to 12 slides a page, before the export gives up.
  async function measureSome(id, some) {
    const data = await measurePage(id, some);
    if (data) return data;
    if (some.length <= 12) throw new StoreError(500, "the browser didn't measure the slides. Try again.");
    const half = Math.ceil(some.length / 2);
    return { ...(await measureSome(id, some.slice(0, half))), ...(await measureSome(id, some.slice(half))) };
  }
  async function measurePage(id, some) {
    const token = crypto.randomBytes(12).toString("hex");
    let got;
    const arrived = new Promise((resolve) => { got = resolve; });
    waiting.set(token, { id, got, frames: some });
    const ctl = new AbortController();
    try {
      const run = chrome(`${origin()}/viewer/deck-print.html?id=${encodeURIComponent(id)}&mode=measure&token=${token}`, { w: Math.max(...some.map((f) => f.w)), h: Math.max(...some.map((f) => f.h)), kind: "dom", budget: 60000, stop: ctl.signal })
        .then(() => null, () => null);
      const data = await Promise.race([arrived, run]);
      ctl.abort();
      return data || null;
    } finally { waiting.delete(token); }
  }
  const job = (id, token) => { const w = waiting.get(String(token || "")); return w && w.id === id ? w : null; };
  const framesOf = (id, token) => job(id, token)?.frames || null;
  function measured(id, token, data) {
    const w = job(id, token);
    if (!w) return false;
    w.got(data && typeof data === "object" ? data : {});
    return true;
  }

  // The pictures of a measured slide, in its items as bytes (it.data): the files it names, and a cut-out for what
  // PowerPoint can't draw. url: the slide's own address. False when the slide is better as one picture.
  const layerScale = (w, h) => { const want = Math.max(w, h) <= 1000 ? 3 : 2; return Math.max(w, h) * want <= 8000 ? want : Math.max(w, h) <= 8000 ? 1 : 0; };
  const layerUrl = (url, i) => `${url}${url.includes("?") ? "&" : "?"}measure=1&layer=${i}`;
  const dressable = (got) => !!got && Array.isArray(got.items) && !(got.layers > MAX_LAYERS);
  // The part of the slide a cut-out is taken of: on the slide, in whole pixels; null when none of it is.
  const clipOf = (it, w, h) => {
    const x0 = Math.max(0, Math.floor(it.x)), y0 = Math.max(0, Math.floor(it.y)), x1 = Math.min(w, Math.ceil(it.x + it.w)), y1 = Math.min(h, Math.ceil(it.y + it.h));
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
  };
  // cuts: the cut-outs taken already (layerShots: item -> png of its part of its layer), else the layers are taken here.
  async function dress(url, w, h, got, cuts = null) {
    if (!dressable(got)) return false;
    const scale = layerScale(w, h);
    if (got.layers && !scale) return false;
    const layers = cuts ? [] : await few(Array.from({ length: got.layers || 0 }, (_, i) => i), async (i) => pixels(await chrome(layerUrl(url, i), { w, h, kind: "png", budget: 6000, scale, clear: true })));
    for (const it of got.items) if (it.kind === "pic") {
      if (it.shot === undefined) { it.data = await bytesOf(it.src); if (!imageExt(it.data)) return false; continue; }
      let c = null;
      if (cuts) {
        const at = clipOf(it, w, h);
        if (at && !cuts.has(it)) return false;      // a part that couldn't be taken: the slide as one picture
        const got1 = at && cutOut(pixels(cuts.get(it)), 0, 0, at.w * scale, at.h * scale);
        c = got1 && { ...got1, x: got1.x + at.x * scale, y: got1.y + at.y * scale };
      } else c = layers[it.shot] && cutOut(layers[it.shot], it.x * scale, it.y * scale, it.w * scale, it.h * scale);
      if (!c) { it.w = 0; continue; }
      Object.assign(it, { data: c.png, x: c.x / scale, y: c.y / scale, w: c.w / scale, h: c.h / scale });
    }
    got.items = got.items.filter((it) => it.kind !== "pic" || it.data);
    return true;
  }

  // Every cut-out an export needs: each layer in turn on a page of its own that goes when its parts are taken, only
  // those parts (clips) taken, in a browser kept open for them (lib/cdp.mjs); the layers shared over up to three such
  // browsers at once (a page that isn't the one in front of its browser may wait for good for its picture). A browser
  // started for each layer, and each whole layer decoded here to cut its parts out, took most of the time
  // (every-kind.pptx's 7 slides: 3.9 s). [{url, w, h, scale, items}] -> Map(item -> png); a layer that can't be taken
  // has none of its items in it.
  async function layerShots(list) {
    const out = new Map(), todo = list.filter((r) => r.items.some((it) => clipOf(it, r.w, r.h)));
    const n = Math.min(PARALLEL, Math.ceil(todo.length / 2)), groups = Array.from({ length: n }, (_, k) => todo.filter((_, i) => i % n === k));
    await Promise.all(groups.map((g) => inTurn(() => takeLayers(g, out))));
    return out;
  }
  async function takeLayers(list, out) {
    const held = await hold();
    const BASE = exportsDir();
    fs.mkdirSync(BASE, { recursive: true });
    const dir = fs.mkdtempSync(path.join(BASE, "l-")), profile = path.join(dir, "profile");
    const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
      "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain", `--user-data-dir=${profile}`,
      "--disable-features=IsolateSandboxedIframes"];
    let said = "", b = null;
    try {
      b = openCdp(browser, protocolArgs(launchArgs(args, held)), { onStderr: (d) => { said = (said + d).slice(-4000); } });
      for (const r of list) {
        const parts = r.items.map((it) => ({ it, at: clipOf(it, r.w, r.h) })).filter((x) => x.at);
        const pngs = await captureIn(b, { url: r.url, width: r.w, height: r.h, scale: r.scale, clear: true, budget: 6000, kind: "png", timeout: TIMEOUT, close: true, clips: parts.map((x) => x.at) })
          .catch((e) => { logBrowserFailure("deck export (a layer)", said, e.message); return null; });
        if (pngs) parts.forEach((x, i) => { if (pngs[i]?.length) out.set(x.it, pngs[i]); });
      }
    } catch (e) {
      logBrowserFailure("deck export (layers)", said, e.message);
    } finally {
      b?.close();
      sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
    }
  }

  // A picture's bytes: from this server, or a data: URL. Others are left out (the export is local).
  // One of the app's own files, from where it listens, under the name it answers to (127.0.0.1). null when it isn't there.
  function own(u, headers) {
    return new Promise((done) => {
      const q = http.get({ host: reachAt(appHost()), port: u.port, path: u.pathname + u.search, headers: { ...headers, host: u.host }, timeout: 10000 }, (r) => {
        if (r.statusCode !== 200) { r.resume(); return done(null); }
        const parts = [];
        r.on("data", (d) => parts.push(d)).on("end", () => done(Buffer.concat(parts))).on("error", () => done(null));
      });
      q.on("timeout", () => q.destroy()).on("error", () => done(null));
    });
  }

  async function bytesOf(src) {
    try {
      if (/^data:image\/[a-z+]+;base64,/i.test(src)) return Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
      const u = new URL(src);
      const mine = new URL(origin());
      if (u.host !== mine.host || kindOf(decodeURIComponent(u.pathname)) !== "file") return null;   // a picture, nothing of the API
      return await own(u, secret ? { [SECRET_HEADER]: secret } : {});
    } catch { return null; }
  }

  async function run(id, { format = "pdf", slide = null, fonts = null } = {}) {
    if (!browser) throw new StoreError(501, "Export needs Chrome or Chromium where OpenRender runs");
    const a = store.get(id);
    const { deck, w, h } = store.readDeck(id);
    const title = a.title || "Presentation";
    const shown = deck.slides.filter((s) => !s.skip);
    if (format === "pdf") {
      if (!shown.length) throw new StoreError(400, "the deck has no slides to export. Add one, or show a skipped one.");
      const body = await chrome(`${origin()}/viewer/deck-print.html?id=${encodeURIComponent(id)}&mode=print&title=${encodeURIComponent(title)}`, { w, h, kind: "pdf", budget: 15000 });
      return { body, type: "application/pdf", name: `${title}.pdf` };
    }
    if (format === "png") {
      const s = slide ? deck.slides.find((x) => x.id === slide || x.file === slide) || deck.slides[Number(slide) - 1] : deck.slides[0];
      if (!s) throw new StoreError(slide ? 404 : 400, slide ? `no slide ${slide}; the deck has ${deck.slides.length}` : "the deck has no slides");
      const [body] = await shots(id, [s], w, h);
      return { body, type: "image/png", name: `${title} - ${deck.slides.indexOf(s) + 1}.png` };
    }
    if (format === "zip") {
      if (!shown.length) throw new StoreError(400, "the deck has no slides to export. Add one, or show a skipped one.");
      const pics = await shots(id, shown, w, h);
      const pad = String(shown.length).length;
      // Numbered as they come out, like a PDF's pages: a number left out would say a slide was.
      const body = zip(pics.map((data, i) => ({ name: `${String(i + 1).padStart(pad, "0")}.png`, data })));
      return { body, type: "application/zip", name: `${title}.zip` };
    }
    if (format === "pptx") {
      if (!shown.length) throw new StoreError(400, "the deck has no slides to export. Add one, or show a skipped one.");
      const kind = fonts === "basic" || fonts === "pictures" ? fonts : "current";
      // Every slide goes, a skipped one as a hidden slide (PowerPoint's own), so the deck comes back the same.
      const out = deck.slides, left = [], flat = [];
      let slides, colours;
      if (kind === "pictures") {
        const pics = await shots(id, out, w, h);
        slides = out.map((s, i) => ({ w, h, picture: pics[i], notes: s.notes, transition: s.transition, skip: !!s.skip }));
      } else {
        const m = await measure(id, out.map((s) => ({ file: s.file, w, h })));
        colours = m[shown[0].file]?.colours;
        // The cut-outs of every slide's layers at once, in one browser.
        const scale = layerScale(w, h), asks = [];
        if (scale) for (const s of out) {
          const got = m[s.file];
          if (dressable(got)) for (let i = 0; i < (got.layers || 0); i++) asks.push({ url: layerUrl(slideUrl(id, s.file, "present=1"), i), w, h, scale, items: got.items.filter((it) => it.kind === "pic" && it.shot === i) });
        }
        const cuts = await layerShots(asks);
        slides = await few(out, async (s) => {
          const got = m[s.file], more = { id: s.id, notes: s.notes, transition: s.transition, skip: !!s.skip };
          if (await dress(slideUrl(id, s.file, "present=1"), w, h, got, scale ? cuts : null)) return { w, h, bg: got.bg || deck.background, items: got.items, ...more };
          flat.push(deck.slides.indexOf(s) + 1);
          return { w, h, picture: (await shots(id, [s], w, h))[0], ...more };
        });
        if (flat.length) left.push({ what: "Text you can edit", why: "these slides went over as pictures, because PowerPoint can't draw them the same", boards: flat.sort((x, y) => x - y).map((n) => `slide ${n}`) });
        // charts not made as PowerPoint charts: as they look, without their numbers
        const pictured = out.filter((s) => m[s.file]?.chartsAsPictures?.length && !flat.includes(deck.slides.indexOf(s) + 1));
        if (pictured.length) {
          const names = [...new Set(pictured.flatMap((s) => m[s.file].chartsAsPictures))];
          left.push({ what: `Charts you can edit: ${names.slice(0, 5).map((n) => `"${n}"`).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""}`, why: "A line over bars that show shares of a whole isn't made as a PowerPoint chart, so these went over as pictures; their numbers stay in OpenRender", boards: pictured.map((s) => `slide ${deck.slides.indexOf(s) + 1}`) });
        }
        if (kind === "current") left.push(...fontsToKnow(slides.flatMap((s) => s.items || [])));
      }
      const sections = sectionsOut(deck, out);
      // (it names the deck and when it went out: it can come back onto it, lib/deck-back.mjs)
      const stamp = Date.now().toString(36);
      const places = [];
      // A deck from somebody's PowerPoint goes out on that file's own masters and layouts (lib/pptx-template.mjs), each
      // slide on its own layout, a slide made here on the file's layout of its kind.
      let template = null;
      try {
        const bytes = (rel) => { const r = store.readFile(id, rel); return Buffer.isBuffer(r) ? r : fs.readFileSync(r.file); };
        const kept = new Map(readZip(bytes(TEMPLATE_ZIP), { max: TEMPLATE_MOST + (4 << 20), files: 802 }).map((f) => [f.name, f.data]));
        const t = templateOut(JSON.parse(String(kept.get("pptx/template.json"))), (f) => kept.get(f) || null, { w, h });
        if (t) {
          template = { ...t, on: out.map((s) => t.layoutFor({ part: s.pptxLayout, layout: s.layout })) };
          const decor = (part) => (Array.isArray(deck.pptxLayouts) ? deck.pptxLayouts : []).find((l) => l?.part === part)?.decor || "";
          out.forEach((s, i) => {
            if (!slides[i] || slides[i].picture) return;
            let html = null;
            try { html = String(bytes(`project/${s.file}`)); } catch {}
            if (html != null && ownMaster(html, decor(t.partFor({ part: s.pptxLayout, layout: s.layout })))) slides[i] = { ...slides[i], ownMaster: true };
          });
        }
      } catch {}
      const body = pptx({ title, w, h, slides, sections, colours, fonts: kind === "basic" ? "basic" : "current", source: `${id} ${stamp}`, places, template });
      const suffix = kind === "pictures" ? " (pictures)" : kind === "basic" ? " (basic fonts)" : "";
      return { body, type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", name: `${title}${suffix}.pptx`, left, stamp, places };
    }
    throw new StoreError(400, "format is pdf, png, zip or pptx");
  }

  return { available: !!browser, run, measure, measured, framesOf, dress };
}
