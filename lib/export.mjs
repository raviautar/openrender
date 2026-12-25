// OpenRender export: a board, or a whole page of a design or a whiteboard, as a PNG, taken on the server with
// the same Chrome or Chromium as the thumbnails (lib/thumbs.mjs). No dependencies.
//
// A board is taken at its full size, at 2x when that stays within MAX_PX on each side. A page is the artifact's
// own page in export mode (/a/<id>?export=<w>x<h>#page-<id>: no bars, every board live, fitted to that size), with the
// window as big as the page's things (at most MAX_PX).

import fs, { exportsDir } from "./files.mjs";
import path from "node:path";
import { spawn } from "node:child_process";
import { sweep, launchArgs, WROTE_FILE, logBrowserFailure, endedHow } from "./thumbs.mjs";
import { capture as cdpCapture, captureIn, cdpWanted, inTurn, launchEnv, openCdp, protocolArgs } from "./cdp.mjs";
import { StoreError } from "./store.mjs";
import { normalize as normalizeBoard, ordered as boardOrder, heldBy } from "../viewer/board-ops.js";
import { boxOf, route, boundsOfPoints } from "../viewer/board-geom.js";
import { boardSvg } from "./board-svg.mjs";
import { pdfOfPngs } from "./pdf-images.mjs";
import { fitPage, joinPdfs } from "./pdf-join.mjs";
import { zip } from "./zip.mjs";
import { roomFor, crop } from "./png.mjs";

const MAX_PX = 8000;               // the widest or tallest picture, in pixels
const MAX_ZIP_BOARDS = 60;   // boards in one .zip of PNGs (viewer/share.js says so before asking)
const PAGE_MAX = 4000;             // the widest or tallest page window, in CSS pixels
const PDF_PIXELS = 24e6;           // the pixels of one page of a design's PDF
const PAD = 40;
const TIMEOUT = 90000;
const MAX_PICKED = 8000;           // the letters of the ids of picked things, which go to the page in its address
const MAX_IN_SVG = 60 << 20;       // the bytes of pictures one .svg holds
const PICTURES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml", avif: "image/avif" };

// hold(): the flags that keep the browser from reaching anything but this app and the public web (lib/egress.mjs).
export function openExport({ store, browser, origin, hold = async () => [] }) {
  let running = 0;

  // settle: for a page with a lot on it, ms to wait for it to be painted; only the protocol can wait (lib/cdp.mjs).
  const capture = (...a) => inTurn(() => captureNow(...a));
  async function captureNow(url, w, h, scale, budget, settle = 0) {
    const room = roomFor(w, h), png = await shoot(url, room.w, room.h, scale, budget, settle);
    return room.w > w || room.h > h ? crop(png, w, h, scale) : png;
  }
  async function shoot(url, w, h, scale, budget, settle) {
    const held = await hold();
    return new Promise((resolve, reject) => {
      const BASE = exportsDir();
      fs.mkdirSync(BASE, { recursive: true });
      const dir = fs.mkdtempSync(path.join(BASE, "x-"));
      const profile = path.join(dir, "profile");
      const out = path.join(dir, "shot.png");
      const args = [
        "--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check",
        "--disable-extensions", "--disable-background-networking", "--disable-sync", "--use-mock-keychain",
        // A page's artboards are sandboxed frames: drawn in time for the picture only when they share its process.
        "--disable-features=IsolateSandboxedIframes",
        // And a web page shown inside an artboard (an <iframe> of another site): in a process of its own it is drawn at
        // half its size in a picture twice as sharp. (The profile is made for this one picture: there is nothing in it.)
        "--disable-site-isolation-trials",
        `--user-data-dir=${profile}`, `--window-size=${w},${h}`, `--force-device-scale-factor=${scale}`,
        `--virtual-time-budget=${budget}`, `--screenshot=${out}`, url,
      ];
      if (cdpWanted() || settle) {
        running++;
        cdpCapture(browser, launchArgs(args, held), { url, width: w, height: h, scale, budget, settle, kind: "png", timeout: TIMEOUT })
          .then(resolve, (e) => { logBrowserFailure("PNG export", e.said, e.message); reject(new StoreError(500, "the picture didn't come out. Try again.")); })
          .finally(() => { running--; sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {})); });
        return;
      }
      let p;
      try { p = spawn(browser, launchArgs(args, held), { env: launchEnv(process.env, args), stdio: ["ignore", "ignore", "pipe"] }); } catch (e) {
        fs.rm(dir, { recursive: true, force: true }, () => {});
        return reject(new StoreError(500, `couldn't start the browser: ${e.message}`));
      }
      running++;
      const since = Date.now();
      const written = () => { try { return fs.statSync(out).size > 0; } catch { return false; } };
      let done = false, said = "", how = "";
      const finish = (ok) => {
        if (done) return;
        done = true;
        running--;
        clearTimeout(timer);
        try { p.kill("SIGKILL"); } catch {}
        let buf = null;
        if (ok) try { buf = fs.readFileSync(out); } catch {}
        sweep([profile]).then(() => fs.rm(dir, { recursive: true, force: true }, () => {}));
        if (buf) resolve(buf);
        else { logBrowserFailure("PNG export", said, how); reject(new StoreError(500, "the picture didn't come out. Try again.")); }
      };
      const timer = setTimeout(() => { how = endedHow(null, null, since); finish(false); }, TIMEOUT);
      p.stderr.on("data", (d) => {
        said = (said + d).slice(-4000);
        if (WROTE_FILE.test(said)) setTimeout(() => finish(written()), 50);
      });
      p.on("error", (e) => { how ||= `could not start: ${e.message}`; finish(false); });
      p.on("exit", (code, signal) => { how ||= endedHow(code, signal, since); setTimeout(() => finish(written()), 20); });
    });
  }

  // A board: {png, name}. rect: {x, y, w, h} in the board takes only that part (an element: Copy as PNG).
  async function board(id, file, rect = null) {
    if (!browser) throw noBrowser();
    const a = store.get(id);
    if (a.type !== "design") throw new StoreError(400, `${id} is a ${a.type}; boards are in designs`);
    const { canvas } = store.readCanvas(id);
    const b = canvas.boards?.[file];
    if (!b) throw new StoreError(404, `no board ${file}`);
    const bw = Math.max(1, Math.round(b.w)), bh = Math.max(1, Math.round(b.h));
    const dir = a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "";
    const src = `/a/${encodeURIComponent(id)}/files/${(dir + file).split("/").map(encodeURIComponent).join("/")}`;
    let url = origin() + src, w = bw, h = bh;
    if (rect) {
      const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
      const x = Math.floor(num(rect.x)), y = Math.floor(num(rect.y));
      w = Math.ceil(num(rect.w) + (num(rect.x) - x)); h = Math.ceil(num(rect.h) + (num(rect.y) - y));
      if (![x, y, w, h].every(Number.isFinite) || w < 1 || h < 1) throw new StoreError(400, "rect is {x, y, w, h} inside the board");
      // The board in a page as big as the element, moved so the element is in the corner (viewer/thumb.html).
      url = `${origin()}/viewer/thumb.html?src=${encodeURIComponent(src)}&w=${bw}&h=${Math.max(bh, y + h)}&s=1&x=${x}&y=${y}`;
    }
    const scale = w * 2 <= MAX_PX && h * 2 <= MAX_PX ? 2 : w <= MAX_PX && h <= MAX_PX ? 1 : Math.min(MAX_PX / w, MAX_PX / h);
    const png = await capture(url, w, h, scale, 6000);
    return { png, name: `${b.title || file.replace(/\.dc\.html$/, "")}${rect ? " (part)" : ""}.png` };
  }

  // One board as a PDF of one page its own size (a poster to print): the board's own page, printed as the screen shows
  // it, words as words. {pdf, name}.
  async function boardPdf(id, file) {
    if (!browser) throw noBrowser();
    const a = store.get(id);
    if (a.type !== "design") throw new StoreError(400, `${id} is a ${a.type}; boards are in designs`);
    const b = store.readCanvas(id).canvas.boards?.[file];
    if (!b) throw new StoreError(404, `no board ${file}`);
    const w = Math.max(1, Math.round(b.w)), h = Math.max(1, Math.round(b.h));
    if (w > 20000 || h > 20000) throw new StoreError(400, "the board is too big for a page of a PDF (at most 20,000 px a side)");
    const dir = a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "";
    const url = `${origin()}/a/${encodeURIComponent(id)}/files/${(dir + file).split("/").map(encodeURIComponent).join("/")}`;
    const held = await hold();
    const BASE = exportsDir();
    fs.mkdirSync(BASE, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(BASE, "x-")), profile = path.join(tmp, "profile");
    const args = ["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
      "--disable-background-networking", "--disable-sync", "--use-mock-keychain", "--disable-features=IsolateSandboxedIframes", "--disable-site-isolation-trials",
      `--user-data-dir=${profile}`, `--window-size=${Math.min(w, PAGE_MAX)},${Math.min(h, PAGE_MAX)}`];
    running++;
    try {
      const pdf = await cdpCapture(browser, launchArgs(args, held), { url, width: Math.min(w, PAGE_MAX), height: Math.min(h, PAGE_MAX), budget: 6000, kind: "pdf", paper: { w, h }, timeout: TIMEOUT })
        .catch((e) => { logBrowserFailure("PDF of a board", e.said, e.message); throw new StoreError(500, "the PDF didn't come out. Try again."); });
      return { pdf: fitPage(pdf, { w, h }), name: `${b.title || file.replace(/\.dc\.html$/, "")}.pdf` };
    } finally { running--; sweep([profile]).then(() => fs.rm(tmp, { recursive: true, force: true }, () => {})); }
  }

  // Where a page of a design or a whiteboard is taken from, and how big: {url, w, h, name, many: its boards}.
  // only: ids of a whiteboard's items, for a picture of those alone.
  function pageAt(id, pageId, only = null) {
    const a = store.get(id);
    let ext, pages, name, many = 0, q = "";
    if (a.type === "design") {
      const { canvas } = store.readCanvas(id);
      pages = Array.isArray(canvas.pages) && canvas.pages.length ? canvas.pages : [{ id: "p1", name: "Page 1" }];
      const p = pages.find((x) => x.id === pageId) || pages.find((x) => x.id === canvas.launch?.page) || pages[0];
      const on = (x) => x && (x.page ?? pages[0].id) === p.id;
      if (![...Object.values(canvas.boards || {}), ...Object.values(canvas.notes || {})].some(on)) throw new StoreError(400, "this page is empty: nothing to export");
      ext = designExtent(canvas, p.id, pages[0].id);
      many = Object.values(canvas.boards || {}).filter(on).length;
      name = p.name; pageId = p.id;
    } else if (a.type === "whiteboard") {
      const { board: wb } = store.readBoard(id);
      const ids = only && pickedOn(wb, only), at = ids && (wb.items[ids[0]].page ?? wb.pages[0].id);
      const p = wb.pages.find((x) => x.id === (at ?? pageId)) || wb.pages[0];
      if (ids && ids.join().length > MAX_PICKED) throw new StoreError(400, "that's too many things for a picture of their own: export the whole page, or save them as SVG");
      ext = boardExtent(wb, p.id, ids);
      if (ids) q = `&items=${encodeURIComponent(ids.join())}`;
      name = p.name; pageId = p.id;
    } else throw new StoreError(400, `${a.type} can't be exported yet`);
    const z = Math.min(1, (PAGE_MAX - 2 * PAD) / ext.w, (PAGE_MAX - 2 * PAD) / ext.h);
    const w = Math.max(320, Math.round(ext.w * z + 2 * PAD)), h = Math.max(240, Math.round(ext.h * z + 2 * PAD));
    return { url: `${origin()}/a/${encodeURIComponent(id)}?export=${w}x${h}${q}#page-${encodeURIComponent(pageId)}`, w, h, name, many };
  }
  // {png, name}. scale: 2 by default, when it fits.
  async function page(id, pageId, { scale: want = null, only = null } = {}) {
    if (!browser) throw noBrowser();
    const { url, w, h, name, many } = pageAt(id, pageId, only);
    const a = store.get(id);
    const scale = want ?? (w * 2 <= MAX_PX && h * 2 <= MAX_PX ? 2 : 1);
    const png = await capture(url, w, h, scale, 15000, many > 10 ? Math.min(15000, 1000 + many * 100) : 0);
    return { png, name: `${a.title}${name ? ` - ${name}` : ""}${only ? " (part)" : ""}.png` };
  }

  // A page of a whiteboard, or the picked things on it, as an .svg file that stands alone: shapes as shapes, words as
  // words, its pictures inside. Made without a browser. {svg, name, left}.
  function boardFile(id, pageId, only = null) {
    const a = store.get(id);
    if (a.type !== "whiteboard") throw new StoreError(400, `${id} is a ${a.type}; an SVG of a page is for whiteboards`);
    const { board: raw } = store.readBoard(id), wb = normalizeBoard(raw), ids = only && pickedOn(wb, only), first = wb.pages[0].id;
    const p = wb.pages.find((x) => x.id === (ids ? wb.items[ids[0]].page ?? first : pageId)) || wb.pages[0];
    const left = [], root = store.rootOf(id);
    let total = 0;
    const src = (s) => {
      if (/^https?:/i.test(s || "")) { left.push({ what: "a picture from another site", why: "the file only has its address, so it shows where that can be reached" }); return s; }
      if (!/^assets\/[^/\\]+$/.test(s || "")) return null;
      try {
        const file = [path.join(root, "project", s), path.join(root, s)].find((f) => fs.existsSync(f)) || store.sharedBlob(path.basename(s).replace(/\.[^.]+$/, "")), type = PICTURES[path.extname(s).slice(1).toLowerCase()], size = fs.statSync(file).size;
        if (!type || !file) return null;
        if (total + size > MAX_IN_SVG) { left.push({ what: "a picture", why: "the file would be over 60 MB" }); return null; }
        total += size;
        return `data:${type};base64,${fs.readFileSync(file).toString("base64")}`;
      } catch { return null; }
    };
    const d = boardSvg(wb, ids || boardOrder(wb).filter((k) => (wb.items[k].page ?? first) === p.id), { src, whole: true });
    if (!d) throw new StoreError(400, "this page is empty: nothing to export");
    return { svg: d.svg, name: `${a.title}${p.name ? ` - ${p.name}` : ""}${ids ? " (part)" : ""}.svg`, left: [...left, ...d.left] };
  }

  // Pages of the app as they stand, each printed as a page of a PDF its own size, words as words, in one browser one after
  // the other. list: [{url, w, h}].
  async function printed(list, title) {
    const held = await hold(), BASE = exportsDir();
    fs.mkdirSync(BASE, { recursive: true });
    const tmp = fs.mkdtempSync(path.join(BASE, "x-")), profile = path.join(tmp, "profile");
    const args = launchArgs(["--headless", "--disable-gpu", "--hide-scrollbars", "--mute-audio", "--no-first-run", "--no-default-browser-check", "--disable-extensions",
      "--disable-background-networking", "--disable-sync", "--use-mock-keychain", `--user-data-dir=${profile}`], held);
    running++;
    let said = "", b = null;
    try {
      b = openCdp(browser, protocolArgs(args), { onStderr: (d) => { said = (said + d).slice(-4000); } });
      const out = [];
      for (const { url, w, h } of list) out.push(await captureIn(b, { url: url.replace("#", "&paper=1#"), width: w, height: h, budget: 15000, kind: "pdf", paper: { w, h }, timeout: TIMEOUT, close: true }));
      return joinPdfs(out, { title });
    } catch (e) { logBrowserFailure("PDF of a whiteboard", said, e.message); throw e; } finally { b?.close(); running--; sweep([profile]).then(() => fs.rm(tmp, { recursive: true, force: true }, () => {})); }
  }

  // A whole design or whiteboard as one PDF: a page for each of its pages that has anything on it, in order, as the page
  // export shows it. A whiteboard's words are words in it, to select and to search; a design's pages are pictures, taken a
  // few at a time, and so is a whiteboard that couldn't be printed. {pdf, name}.
  async function designPdf(id) {
    if (!browser) throw noBrowser();
    const a = store.get(id), wb = a.type === "whiteboard";
    if (a.type !== "design" && !wb) throw new StoreError(400, `${id} is a ${a.type}; a PDF of every page is for designs and whiteboards`);
    const c = wb ? store.readBoard(id).board : store.readCanvas(id).canvas;
    const pages = Array.isArray(c.pages) && c.pages.length ? c.pages : [{ id: "p1", name: "Page 1" }];
    const first = pages[0].id, used = new Set();
    for (const x of wb ? Object.values(c.items || {}) : [...Object.values(c.boards || {}), ...Object.values(c.notes || {})]) if (x) used.add(x.page ?? first);
    const list = pages.filter((p) => used.has(p.id));
    if (!list.length) throw new StoreError(400, `the ${a.type} is empty: nothing to put in a PDF`);
    if (wb) try { return { pdf: await inTurn(() => printed(list.map((p) => pageAt(id, p.id)), a.title)), name: `${a.title}.pdf` }; } catch {}
    const shots = new Array(list.length);
    let next = 0;
    // Twice as sharp as a screen shows it, or the words are blurred on paper; a very big page as sharp as PDF_PIXELS allows.
    const worker = async () => {
      while (next < list.length) {
        const i = next++, { w, h } = pageAt(id, list[i].id), scale = Math.max(1, Math.min(2, Math.floor(Math.sqrt(PDF_PIXELS / (w * h)) * 4) / 4));
        shots[i] = { png: (await page(id, list[i].id, { scale })).png, scale };
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, list.length) }, worker));
    return { pdf: pdfOfPngs(shots, { title: a.title }), name: `${a.title}.pdf` };
  }

  // Several boards at once: a .zip of their PNGs. {zip, name}.
  async function boards(id, files) {
    const list = [...new Set((files || []).map(String))];
    if (!list.length) throw new StoreError(400, "boards is a list of board files");
    if (list.length > MAX_ZIP_BOARDS) throw new StoreError(400, `at most ${MAX_ZIP_BOARDS} boards at once`);
    const used = new Set(), out = [];
    for (const f of list) {
      const r = await board(id, f);
      // A title is a file name in the zip: no folders ("Sign in / Sign up"), nothing a disk refuses, not too long.
      const base = r.name.replace(/\.png$/, "").replace(/[\/\\:*?"<>|\x00-\x1f]/g, "_").trim().slice(0, 120) || "board";
      r.name = `${base}.png`;
      let name = r.name, n = 1;
      // Home and home are one file on a Mac or Windows disk.
      while (used.has(name.toLowerCase())) name = r.name.replace(/\.png$/, ` (${++n}).png`);
      used.add(name.toLowerCase());
      out.push({ name, data: r.png });
    }
    return { zip: zip(out), name: `${store.get(id).title} boards.zip` };
  }

  return { available: !!browser, board, boardPdf, page, pageAt, boardFile, designPdf, boards, get running() { return running; } };
}

function noBrowser() {
  return new StoreError(501, "Export needs Chrome or Chromium where OpenRender runs");
}

function extentOf(boxes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) {
    if (![b.x, b.y, b.w, b.h].every(Number.isFinite)) continue;
    x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h);
  }
  return Number.isFinite(x0) ? { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) } : { x: 0, y: 0, w: 800, h: 600 };
}

// The page's things as boxes, notes measured roughly the way notes.js draws them.
export function designExtent(c, pageId, first) {
  const on = (it) => (it.page ?? first) === pageId;
  const boxes = [];
  for (const b of Object.values(c.boards || {})) if (b && on(b)) boxes.push({ x: b.x, y: b.y, w: b.w, h: b.h });
  for (const n of Object.values(c.notes || {})) {
    if (!n || !on(n)) continue;
    const kind = n.kind || "sticky";
    if (kind === "arrow" || kind === "line") boxes.push({ x: Math.min(n.x, n.x2), y: Math.min(n.y, n.y2), w: Math.abs(n.x2 - n.x), h: Math.abs(n.y2 - n.y) });
    else if (kind === "title1") {
      const size = Number(n.size) || 75;
      const w = Math.min(Number(n.maxW) || Infinity, Math.max(...String(n.text || "").split("\n").map((l) => l.length)) * size * 0.56);
      boxes.push({ x: n.x, y: n.y, w: w || size, h: String(n.text || "").split("\n").length * size * 1.2 });
    } else if (kind === "sticky") {
      const size = Number(n.size) || 16, w = Number(n.w) || 240;
      const per = Math.max(1, Math.floor((w - 24) / (size * 0.52)));
      const lines = String(n.text || "").split("\n").reduce((s, l) => s + Math.max(1, Math.ceil(l.length / per)), 0);
      boxes.push({ x: n.x, y: n.y, w, h: lines * size * 1.4 + 24 });
    } else boxes.push({ x: n.x, y: n.y, w: Number(n.w) || 0, h: Number(n.h) || 0 });
  }
  return extentOf(boxes);
}

// Things picked on a whiteboard, with what a picked section holds and the arrows between them; one page's.
export function pickedOn(b, want) {
  const all = new Set((Array.isArray(want) ? want : String(want).split(",")).map(String).filter((id) => b.items[id]));
  if (!all.size) throw new StoreError(404, "what was picked isn't on the board any more");
  for (const id of [...all]) if (b.items[id].kind === "section") for (const k of heldBy(b, id)) all.add(k);
  for (const [id, it] of Object.entries(b.items)) if (it.kind === "connector" && all.has(it.from?.item) && all.has(it.to?.item)) all.add(id);
  const first = b.pages[0].id, page = b.items[[...all][0]].page ?? first;
  return [...all].filter((id) => (b.items[id].page ?? first) === page);
}

// only: ids, for the room those take (a picked arrow's whole way, a picked section's title).
export function boardExtent(raw, pageId, only = null) {
  const b = normalizeBoard(raw);
  const boxes = [];
  if (only) {
    for (const id of only) {
      const it = b.items[id], bx = it.kind === "connector" ? boundsOfPoints(route(it, (k) => boxOf(b.items[k], k))) : boxOf(it, id);
      if (bx) boxes.push(it.kind === "section" ? { ...bx, y: bx.y - 40, h: bx.h + 40 } : bx);
    }
    return extentOf(boxes);
  }
  for (const id of boardOrder(b)) {
    const it = b.items[id];
    if ((it.page ?? b.pages[0].id) !== pageId) continue;
    const bx = boxOf(it, id);
    if (bx) boxes.push(bx);
    else if (it.kind === "connector") for (const e of [it.from, it.to]) if (e && Number.isFinite(e.x)) boxes.push({ x: e.x, y: e.y, w: 0, h: 0 });
  }
  if (b.pages && boxes.length) {
    const t = extentOf(boxes);
    return { ...t, y: t.y - 40, h: t.h + 40 };       // room for section titles above their frames
  }
  return extentOf(boxes);
}
