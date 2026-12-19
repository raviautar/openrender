// OpenRender: a deck exported, by the server's Chrome or Chromium (the one lib/thumbs.mjs found). No
// dependencies.
//
//   pdf    every slide that isn't skipped, one page each at slide size (viewer/deck-print.html, printed)
//   png    one slide (the first when none is named), at slide size
//   zip    every slide that isn't skipped, as PNGs in a .zip
//   pptx   PowerPoint (lib/pptx.mjs): fonts "current" or "basic" give an editable file, built from where Chrome
//          measured every text, shape, picture and table (?measure in viewer/dc-shim.js); "pictures" gives one
//          full-bleed picture per slide. Speaker notes go in the notes pages either way.
//
// Empty placeholders are hidden in every export, as when presenting.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import { SECRET_HEADER, kindOf } from "./gate.mjs";
import { sweep, launchArgs, WROTE_FILE, logBrowserFailure } from "./thumbs.mjs";
import { capture as cdpCapture, cdpWanted } from "./cdp.mjs";
import { StoreError } from "./store.mjs";
import { zip } from "./zip.mjs";
import { pptx } from "./pptx.mjs";

const TIMEOUT = 90000;
const PARALLEL = 3;

// hold(): see lib/export.mjs. secret: what this app asks of its own callers (lib/gate.mjs).
export function openSlidesExport({ store, browser, origin, hold = async () => [], secret = null }) {
  const BASE = path.join(os.tmpdir(), "openrender-export");

  // Run the browser once; it writes `out` (a picture or a PDF), or prints the page (dump: true).
  async function chrome(url, { w, h, kind, budget = 8000, stop = null }) {
    const held = await hold();
    return new Promise((resolve, reject) => {
      fs.mkdirSync(BASE, { recursive: true });
      const dir = fs.mkdtempSync(path.join(BASE, "s-"));
      const profile = path.join(dir, "profile");
      const out = path.join(dir, kind === "pdf" ? "deck.pdf" : "shot.png");
      const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
        "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain",
        `--user-data-dir=${profile}`, `--window-size=${w},${h}`, "--force-device-scale-factor=1", `--virtual-time-budget=${budget}`,
        // The slides are sandboxed (lib/http.mjs SANDBOX) inside viewer/deck-print.html: laid out and printed only when
        // they share its process.
        "--disable-features=IsolateSandboxedIframes"];
      if (kind === "pdf") args.push("--no-pdf-header-footer", "--print-to-pdf-no-header", `--print-to-pdf=${out}`);
      else if (kind === "dom") args.push("--dump-dom");
      else args.push(`--screenshot=${out}`);
      args.push(url);
      if (cdpWanted()) {
        cdpCapture(browser, launchArgs(args, held), { url, width: w, height: h, budget, kind: kind === "pdf" ? "pdf" : kind === "dom" ? "dom" : "png", timeout: TIMEOUT })
          .then(resolve, (e) => { logBrowserFailure("deck export", e.said, e.message); reject(new StoreError(500, "the browser did not finish the export; try again")); })
          .finally(() => sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {})));
        return;
      }
      let p;
      try { p = spawn(browser, launchArgs(args, held), { stdio: ["ignore", "pipe", "pipe"] }); } catch (e) {
        fs.rm(dir, { recursive: true, force: true }, () => {});
        return reject(new StoreError(500, `could not start the browser: ${e.message}`));
      }
      let done = false, said = "";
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
        else { logBrowserFailure("deck export", said); reject(new StoreError(500, "the browser did not finish the export; try again")); }
      };
      const timer = setTimeout(() => finish(kind === "dom" ? chunks.length > 0 : written()), TIMEOUT);
      p.stdout.on("data", (d) => chunks.push(d));
      p.stderr.on("data", (d) => {
        said = (said + d).slice(-4000);
        if (kind !== "dom" && WROTE_FILE.test(said)) setTimeout(() => finish(written()), 80);
      });
      p.on("error", () => finish(false));
      p.on("exit", () => setTimeout(() => finish(kind === "dom" ? true : written()), 30));
      if (stop) stop.addEventListener("abort", () => finish(false));
    });
  }

  const slideUrl = (id, file, q) => `${origin()}/a/${encodeURIComponent(id)}/files/project/${encodeURIComponent(file)}?${q}`;

  async function shots(id, list, w, h) {
    const out = new Array(list.length);
    let next = 0;
    const worker = async () => {
      while (next < list.length) {
        const i = next++;
        out[i] = await chrome(slideUrl(id, list[i].file, "present=1"), { w, h, kind: "png", budget: 5000 });
      }
    };
    await Promise.all(Array.from({ length: Math.min(PARALLEL, list.length) }, worker));
    return out;
  }

  // What Chrome measured on each slide: {w, h, slides: [{id, file, notes, data: {bg, items}}]}. The measuring page
  // posts it back (measured() below); the browser is closed as soon as it arrives.
  const waiting = new Map();
  async function measure(id) {
    const { w, h } = store.readDeck(id);
    const token = crypto.randomBytes(12).toString("hex");
    let got;
    const arrived = new Promise((resolve) => { got = resolve; });
    waiting.set(token, { id, got });
    const ctl = new AbortController();
    try {
      const run = chrome(`${origin()}/viewer/deck-print.html?id=${encodeURIComponent(id)}&mode=measure&token=${token}`, { w, h, kind: "dom", budget: 60000, stop: ctl.signal })
        .then(() => null, () => null);
      const data = await Promise.race([arrived, run]);
      ctl.abort();
      if (!data) throw new StoreError(500, "the browser did not measure the slides; try again");
      return data;
    } finally { waiting.delete(token); }
  }
  function measured(id, token, data) {
    const w = waiting.get(String(token || ""));
    if (!w || w.id !== id) return false;
    w.got(data);
    return true;
  }

  // A picture's bytes: from this server, or a data: URL. Others are left out (the export is local).
  async function bytesOf(src) {
    try {
      if (/^data:image\/[a-z+]+;base64,/i.test(src)) return Buffer.from(src.slice(src.indexOf(",") + 1), "base64");
      const u = new URL(src);
      const mine = new URL(origin());
      if (u.host !== mine.host || kindOf(decodeURIComponent(u.pathname)) !== "file") return null;   // a picture, nothing of the API
      const r = await fetch(u, { signal: AbortSignal.timeout(10000), headers: secret ? { [SECRET_HEADER]: secret } : {} });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    } catch { return null; }
  }

  async function run(id, { format = "pdf", slide = null, fonts = null } = {}) {
    if (!browser) throw new StoreError(501, "Export needs Google Chrome or Chromium on the computer that runs OpenRender");
    const a = store.get(id);
    const { deck, w, h } = store.readDeck(id);
    const title = a.title || "Presentation";
    const shown = deck.slides.filter((s) => !s.skip);
    if (format === "pdf") {
      if (!shown.length) throw new StoreError(400, "the deck has no slides to export");
      const body = await chrome(`${origin()}/viewer/deck-print.html?id=${encodeURIComponent(id)}&mode=print`, { w, h, kind: "pdf", budget: 15000 });
      return { body, type: "application/pdf", name: `${title}.pdf` };
    }
    if (format === "png") {
      const s = slide ? deck.slides.find((x) => x.id === slide || x.file === slide) : deck.slides[0];
      if (!s) throw new StoreError(slide ? 404 : 400, slide ? `no slide ${slide}` : "the deck has no slides");
      const [body] = await shots(id, [s], w, h);
      return { body, type: "image/png", name: `${title} - ${deck.slides.indexOf(s) + 1}.png` };
    }
    if (format === "zip") {
      if (!shown.length) throw new StoreError(400, "the deck has no slides to export");
      const pics = await shots(id, shown, w, h);
      const pad = String(shown.length).length;
      const body = zip(pics.map((data, i) => ({ name: `${String(deck.slides.indexOf(shown[i]) + 1).padStart(pad, "0")}.png`, data })));
      return { body, type: "application/zip", name: `${title}.zip` };
    }
    if (format === "pptx") {
      if (!shown.length) throw new StoreError(400, "the deck has no slides to export");
      const kind = fonts === "basic" || fonts === "pictures" ? fonts : "current";
      let slides;
      if (kind === "pictures") {
        const pics = await shots(id, shown, w, h);
        slides = shown.map((s, i) => ({ w, h, picture: pics[i], notes: s.notes, transition: s.transition }));
      } else {
        const m = await measure(id);
        slides = [];
        for (const s of shown) {
          const got = m.slides.find((x) => x.file === s.file)?.data;
          const items = Array.isArray(got?.items) ? got.items : [];
          for (const it of items) if (it.kind === "pic") it.data = await bytesOf(it.src);
          slides.push({ w, h, bg: got?.bg || deck.background, items, notes: s.notes, transition: s.transition });
        }
      }
      const body = pptx({ title, w, h, slides, fonts: kind === "basic" ? "basic" : "current" });
      const suffix = kind === "pictures" ? " (pictures)" : kind === "basic" ? " (basic fonts)" : "";
      return { body, type: "application/vnd.openxmlformats-officedocument.presentationml.presentation", name: `${title}${suffix}.pptx` };
    }
    throw new StoreError(400, "format is pdf, png, zip or pptx");
  }

  return { available: !!browser, run, measure, measured };
}
