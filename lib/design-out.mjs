// OpenRender: a design taken out as one file that works on its own.
//
//   standalone(id, {board} | {page} | {})  -> {html, name, left}   one .html: a screen, a page of artboards, or the
//                                             whole design, opening from disk with the network off; a deck: its slides
//                                             played by viewer/standalone-deck.js, without notes and skipped slides
//   source(id)                             -> {zip, name, left}    the design's files as a .zip that comes back in as
//                                             the same design (lib/design-in.mjs)
//
// In the .html every artboard is kept as its own document and shown in a sandboxed frame by viewer/standalone.js, as the
// design page does. What an artboard loads is put inside: pictures, fonts, stylesheets, scripts, video, the design
// system's tokens and the tweaks as they are set. A file used twice is kept once: the artboards hold marks
// (or-<nonce>-<n>.) that the player turns into the file when it opens them.
//
// left: what can't come along, as [{what, why, boards: [title]}]. It is written in the file too. An address that could not
// be had stays as it was, so it works again where there is a network.
//
// Only the design's own files are read: its artboards, what lies beside them, its assets, and its design system's fonts
// and pictures. Never its comments, chat, versions or folder, another render's files, or where the design is kept.

import { firstPart, withoutTags } from "../viewer/tags-out.js";
import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError, safeRel, staysIn } from "./store.mjs";
import { fetchPublic } from "./fetch-public.mjs";
import { zip } from "./zip.mjs";
import { parse } from "../viewer/board-source.js";
import { cssOf } from "../viewer/tweaks.js";
import { dict } from "../viewer/own.js";

const MAX_ONE = 25 << 20;          // one file put inside
const MAX_ALL = 120 << 20;         // everything put inside one .html
const TOO_MUCH = `the file would be bigger than ${MAX_ALL >> 20} MB`;
const MAX_SHEETS = 1000;           // stylesheets opened for one .html, each @import counted
const MAX_SOURCE = 400 << 20;      // everything in one .zip

const MIME = dict({
  html: "text/html", css: "text/css", js: "text/javascript", mjs: "text/javascript", json: "application/json", svg: "image/svg+xml",
  png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", avif: "image/avif", ico: "image/x-icon", bmp: "image/bmp",
  woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", mp4: "video/mp4", webm: "video/webm", mov: "video/quicktime", m4v: "video/mp4",
  ogv: "video/ogg", mp3: "audio/mpeg", wav: "audio/wav", m4a: "audio/mp4", vtt: "text/vtt", pdf: "application/pdf", wasm: "application/wasm", txt: "text/plain",
});
// What a file is: by its first bytes, its name, then what the server it came from said.
export function mimeOf(buf, name = "", said = "") {
  const at = (i, t) => buf.toString("latin1", i, i + t.length) === t;
  if (at(0, "\x89PNG")) return MIME.png;
  if (at(0, "\xff\xd8\xff")) return MIME.jpg;
  if (at(0, "GIF8")) return MIME.gif;
  if (at(0, "RIFF") && at(8, "WEBP")) return MIME.webp;
  if (at(4, "ftypavif")) return MIME.avif;
  if (at(0, "wOF2")) return MIME.woff2;
  if (at(0, "wOFF")) return MIME.woff;
  const ext = path.posix.extname(String(name).split(/[?#]/)[0]).slice(1).toLowerCase();
  if (MIME[ext]) return MIME[ext];
  const t = String(said).split(";")[0].trim().toLowerCase();
  if (/^[\w.+-]+\/[\w.+-]+$/.test(t)) return t;
  return /^\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?<svg\b/i.test(buf.toString("utf8", 0, 600)) ? MIME.svg : "application/octet-stream";
}

// A title as a file's name: no folders, nothing a disk refuses, not too long.
export const diskName = (t, fallback = "design") => String(t || "").replace(/[\/\\:*?"<>|\x00-\x1f\x7f]+/g, "_").replace(/^\.+/, "").trim().match(/^.{0,120}/su)[0].toWellFormed().trim() || fallback;

const escAttr = (v) => String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
const escHtml = (v) => String(v).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const boardName = (b, file) => b?.title || file.replace(/\.dc\.html$/, "");
// Artboards row by row, as Play walks them (viewer/play.js, readingOrder).
const inOrder = (list) => list.sort((a, b) => (Math.abs(a.b.y - b.b.y) > 200 ? a.b.y - b.b.y : a.b.x - b.b.x));
// The colour a page's gradient starts with, for the moment before the artboard shows.
// A slide's title as a reader of the page hears it: its first heading, else its first words.
const headingOf = (html) => {
  const body = /<body\b[^>]*>([\s\S]*)/i.exec(html || "")?.[1] || "", h = firstPart(body, "h[1-3]") || firstPart(body, "p") || "";
  return withoutTags(h).replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim().slice(0, 120);
};
const firstOf = (html) => {
  for (const [rule] of (html || "").matchAll(/\bbody\s*\{[^{}]{0,1500}/gi)) { const c = /\bbackground(?:-image)?\s*:[^;}]*gradient\([^;}]*?(#[0-9a-f]{3,8}\b|rgba?\([^)]*\))/i.exec(rule); if (c) return c[1]; }
  return null;
};
const hostOf = (u) => { try { return new URL(u).host; } catch { return u; } };

// store, ds: the server's. fetchWeb: for the tests. viewer: the folder of viewer/.
export function openDesignOut({ store, ds, viewer, fetchWeb = fetchPublic }) {
  function open(id) {
    const a = store.get(id);
    // A deck: its slides that are shown, in their order, as artboards of one page.
    if (a.type === "slides") {
      const { deck, w, h } = store.readDeck(id), slides = deck.slides.filter((s) => !s.skip);
      const boards = Object.fromEntries(slides.map((s, i) => [s.file, { x: i * (w + 100), y: 0, w, h, title: `Slide ${i + 1}` }]));
      return { a, id, canvas: { boards, order: slides.map((s) => s.file) }, dir: "project/", pages: [{ id: "p1", name: "Slides" }], pageOf: () => "p1", boards, root: store.rootOf(id), deck: { slides, w, h } };
    }
    if (a.type !== "design") throw new StoreError(400, `${id} is a ${a.type}; this export is for designs and decks`);
    const { canvas } = store.readCanvas(id);
    const dir = a.index.includes("/") ? a.index.slice(0, a.index.lastIndexOf("/") + 1) : "";
    const pages = Array.isArray(canvas.pages) && canvas.pages.length ? canvas.pages : [{ id: "p1", name: "Page 1" }];
    const pageOf = (it) => it.page ?? pages[0].id;
    const boards = canvas.boards || {};
    return { a, id, canvas, dir, pages, pageOf, boards, root: store.rootOf(id) };
  }

  // The artboards an export is of: one, a page's, or all, page by page in reading order.
  function picked(d, { board = null, page = null } = {}) {
    if (board) {
      if (!d.boards[board]) throw new StoreError(404, `no board ${board}`);
      return [board];
    }
    const on = (pid) => inOrder(Object.entries(d.boards).filter(([, b]) => b && d.pageOf(b) === pid).map(([file, b]) => ({ file, b }))).map((x) => x.file);
    if (page) {
      if (!d.pages.some((p) => p.id === page)) throw new StoreError(404, `no page ${page}`);
      return on(page);
    }
    return d.pages.flatMap((p) => on(p.id));
  }

  const readBoard = (d, file) => {
    const f = d.deck ? path.join(d.root, d.dir, file) : store.boardFile(d.id, file);
    if (!staysIn(d.root, f)) return "";
    try { return fs.readFileSync(f, "utf8"); } catch { return ""; }
  };

  // ---------- where an address in an artboard leads: {file} on this disk, {css} the design system's tokens, {web: url},
  // {data} as it is, or {no: why}

  function systemOf(d) {
    const id = d.a.designSystem;
    if (!id) return null;
    try { return { id, title: store.get(id).title, css: ds.useCss(id, { before: ds.earlier(id, d.a.systemLook) }), root: store.rootOf(id) }; } catch { return null; }
  }
  const APP = "http://openrender.invalid";
  const baseOf = (d, file) => `${APP}/a/${encodeURIComponent(d.id)}/files/${(d.dir + file).split("/").map(encodeURIComponent).join("/")}`;

  function where(d, sys, ref, base) {
    ref = String(ref || "").trim();
    if (!ref || ref.startsWith("#")) return { data: true };
    if (/^(data|blob|about|javascript|mailto|tel):/i.test(ref)) return { data: true };
    let u;
    try { u = new URL(ref, base); } catch { return { no: "its address can't be read" }; }
    if (u.origin !== APP) return /^https?:$/.test(u.protocol) ? { web: u.href } : { no: "its address can't be read" };
    let p;
    try { p = decodeURIComponent(u.pathname); } catch { return { no: "its address can't be read" }; }
    const blob = /^(?:\/a\/[^/]+)?\/_blob\/([^/]+)$/.exec(p);
    if (blob) { const f = ownBlob(d, blob[1]) || store.sharedBlob(blob[1]); return f ? { file: f } : { no: "the file is missing" }; }
    if (sys && p === `/api/artifacts/${sys.id}/ds/tokens.css`) return { css: sys.css, base: u.href };
    const m = /^\/a\/([^/]+)\/files\/(.+)$/.exec(p);
    const rel = m && safeRel(m[2]);
    if (!rel) return { no: "it isn't one of the design's files" };
    const own = m[1] === d.id, system = sys && m[1] === sys.id;
    if (!own && !system) return { no: "it belongs to another render" };
    const fine = own ? (rel.startsWith(d.dir || "project/") || rel.startsWith("assets/") || (!d.dir && !rel.includes("/"))) && !/(^|\/)(canvas|tweaks|comments|timer|artifact|source)\.json$/i.test(rel)
      : /^project\/(fonts|assets|blobs)\//.test(rel);
    const root = own ? d.root : sys.root, f = path.join(root, rel);
    if (!fine || !staysIn(root, f)) return { no: "it isn't one of the design's files" };
    try { if (fs.statSync(f).isFile()) return { file: f, name: rel }; } catch {}
    // As the app does (lib/http.mjs): a picture named by its hash, in a board copied from another design.
    const kept = own && /^assets\/([0-9a-f]{32})\.[a-z0-9]{1,5}$/.exec(rel)?.[1], other = kept && store.sharedBlob(kept);
    return other ? { file: other } : { no: "the file is missing" };
  }
  // A picture of the design's own, by the name a board gives it without its ending.
  function ownBlob(d, name) {
    const dir = path.join(d.root, "assets");
    try { const e = fs.readdirSync(dir).find((x) => !x.startsWith(".") && x.replace(/\.[^.]+$/, "") === name), f = e && path.join(dir, e); return f && staysIn(d.root, f) && fs.statSync(f).isFile() ? f : null; } catch { return null; }
  }

  // ---------- one file that works on its own

  async function standalone(id, what = {}) {
    const d = open(id);
    const files = picked(d, what);
    const notesOn = (pid) => Object.values(d.canvas.notes || {}).some((n) => n && d.pageOf(n) === pid);
    if (!files.length && !(what.page ? notesOn(what.page) : d.pages.some((p) => notesOn(p.id)))) throw new StoreError(400, d.deck ? "the deck has no slides to export. Add one, or show a skipped one." : what.page ? "this page is empty: nothing to export" : "the design is empty: nothing to export");
    const sys = systemOf(d);
    const nonce = crypto.randomBytes(6).toString("hex");
    const table = [];              // a string: a data: address; {t}: text that may hold marks itself
    const byHash = new Map();
    let total = 0;
    const left = new Map();        // "what|why" -> {what, why, boards: Set}
    const leave = (thing, why, file) => {
      const key = `${thing}|${why}`;
      if (!left.has(key)) left.set(key, { what: thing, why, boards: new Set() });
      if (file) left.get(key).boards.add(boardName(d.boards[file], file));
    };
    const keep = (entry, hash) => {
      if (byHash.has(hash)) return byHash.get(hash);
      const mark = `or-${nonce}-${table.length}.`;
      table.push(entry);
      byHash.set(hash, mark);
      return mark;
    };
    const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
    // Where an address leads, looked up once: a picture stands on a page many times.
    const led = new Map();
    const leads = (ref, base) => { const key = `${base}\n${ref}`; if (!led.has(key)) led.set(key, where(d, sys, ref, base)); return led.get(key); };
    const keepText = (t) => keep({ t }, "t" + sha(t));
    const hashes = new Map();
    const keepFile = (buf, type) => {
      const h = type + (hashes.get(buf) || hashes.set(buf, sha(buf)).get(buf));
      if (byHash.has(h)) return byHash.get(h);
      total += buf.length;
      return keep(`data:${type};base64,${buf.toString("base64")}`, h);
    };

    // The bytes behind an address, once each: {buf, type, url} or {no}.
    const got = new Map(), waiting = [];
    let busy = 0, read = 0;        // a few at once, and none once there is more than a file can hold
    const turn = async () => { if (busy >= 8) await new Promise((r) => waiting.push(r)); else busy++; };
    const done = () => { if (waiting.length) waiting.shift()(); else busy--; };
    function bytes(w) {
      const key = w.file || w.web;
      if (!got.has(key)) got.set(key, (async () => {
        await turn();
        try {
          if (read > MAX_ALL) return { no: TOO_MUCH };
          if (w.file) {
            const { size } = fs.statSync(w.file);
            if (size > MAX_ONE) return { no: `it is bigger than ${MAX_ONE >> 20} MB` };
            const buf = fs.readFileSync(w.file);
            read += size;
            return { buf, type: mimeOf(buf, w.name || w.file) };
          }
          const r = await fetchWeb(w.web, { max: MAX_ONE });
          read += r.buf.length;
          return { buf: r.buf, type: mimeOf(r.buf, new URL(r.url || w.web).pathname, r.type), url: r.url || w.web };
        } catch (e) { return { no: e.code === "EPRIVATE" ? "its address is on a private network" : `it couldn't be loaded (${e.code || e.message})` }; } finally { done(); }
      })());
      return got.get(key);
    }

    // An address as a mark for the file it leads to, or null when it stays as it is.
    async function inside(ref, base, file, thing = null) {
      const w = leads(ref, base);
      if (w.data) return null;
      const name = thing || (w.web ? `A file from ${hostOf(w.web)}` : `“${String(ref).split(/[?#]/)[0].split("/").pop().slice(0, 80)}”`);
      if (w.no) { leave(name, w.no, file); return null; }
      const r = w.css != null ? { buf: Buffer.from(w.css), type: "text/css" } : await bytes(w);
      if (r.no) { leave(name, r.no, file); return null; }
      if (total + r.buf.length > MAX_ALL) { leave(name, TOO_MUCH, file); return null; }
      return keepFile(r.buf, r.type);
    }

    // The letters the artboards use, so only the parts of a web font that hold them are fetched.
    const letters = new Set();
    for (let c = 32; c < 127; c++) letters.add(c);
    const texts = new Map(files.map((f) => [f, readBoard(d, f)]));
    for (const t of texts.values()) for (const ch of t) letters.add(ch.codePointAt(0));
    for (const m of [...texts.values()].join("\n").matchAll(/&(#x[0-9a-f]+|#\d+);/gi)) letters.add(m[1][1].toLowerCase() === "x" ? parseInt(m[1].slice(2), 16) : parseInt(m[1].slice(1), 10));
    const holds = (range) => range.split(",").some((r) => {
      const m = /U\+([0-9a-f?]+)(?:-([0-9a-f]+))?/i.exec(r);
      if (!m) return true;
      const lo = parseInt(m[1].replace(/\?/g, "0"), 16), hi = m[2] ? parseInt(m[2], 16) : parseInt(m[1].replace(/\?/g, "f"), 16);
      if (hi - lo < letters.size) { for (let c = lo; c <= hi; c++) if (letters.has(c)) return true; return false; }
      for (const c of letters) if (c >= lo && c <= hi) return true;
      return false;
    });

    // CSS with everything it names put inside.
    async function css(text, base, file, chain = []) {
      let out = String(text);
      // An @import's own text, where it stood.
      const IMPORT = /@import\s+(?:url\(\s{0,99}(?:"([^"]*)"|'([^']*)'|([^()\s]*))\s{0,99}\)|"([^"]*)"|'([^']*)')\s{0,99}([^;]{0,2000});/gi;
      out = await replaceAsync(out, IMPORT, async (m) => {
        const ref = m.slice(1, 6).find((x) => x != null), media = (m[6] || "").trim();
        if (chain.length > 5) return m[0];
        const sheet = await sheetText(ref, base, file, chain);
        return sheet == null ? m[0] : asImported(sheet, media);
      });
      // Faces of a web font for letters no artboard uses are left out; of the files one face names, the first that is WOFF2.
      out = await replaceAsync(out, /@font-face\s*\{([^{}]*)\}/gi, async (m) => {
        const range = /unicode-range\s*:\s*([^;}]+)/i.exec(m[1]);
        if (range && !holds(range[1])) return "";
        const src = [...m[1].matchAll(/src\s*:\s*((?:url\([^()]*\)|[^;}])+)/gi)].pop();
        const urls = src ? [...src[1].matchAll(/url\(\s{0,99}(?:"([^"]*)"|'([^']*)'|([^()\s]*))\s{0,99}\)(?:\s*format\(([^)]*)\))?/gi)].map((u) => ({ ref: u[1] ?? u[2] ?? u[3], fmt: (u[4] || "").replace(/["']/g, "") })) : [];
        if (!urls.length) return m[0];
        const one = urls.find((u) => /woff2/i.test(u.fmt) || /\.woff2\b/i.test(u.ref)) || urls[0];
        if (one.ref.startsWith(`or-${nonce}-`)) return m[0];      // in already, with the sheet this one imports
        const fam = /font-family\s*:\s*["']?([^"';}]+)/i.exec(m[1])?.[1].trim();
        const mark = await inside(one.ref, base, file, fam ? `The font ${fam}` : null);
        if (!mark) return m[0];
        const local = src[1].match(/local\([^)]*\)/g) || [];
        return `@font-face {${m[1].replace(/src\s*:\s*(?:url\([^()]*\)|[^;}])+;?/gi, "").trim().replace(/;?$/, ";")} src: ${[...local, `url("${mark}")${one.fmt ? ` format("${one.fmt}")` : ""}`].join(", ")}; }`;
      });
      return replaceAsync(out, /url\(\s{0,99}(?:"([^"]*)"|'([^']*)'|([^()"'\s]*))\s{0,99}\)/gi, async (m) => {
        const ref = m[1] ?? m[2] ?? m[3];
        if (!ref || ref.startsWith(`or-${nonce}-`)) return m[0];
        const mark = await inside(ref, base, file);
        return mark ? `url("${mark}")` : m[0];
      });
    }
    // chain: the stylesheets this one is imported from. One that imports a sheet it is in gets nothing, as in a browser.
    const sheets = new Map();
    let opened = 0;
    async function sheetText(ref, base, file, chain = []) {
      const w = leads(ref, base);
      const name = w.web ? `A stylesheet from ${hostOf(w.web)}` : "A stylesheet";
      if (w.data) return null;
      if (w.no) { leave(name, w.no, file); return null; }
      const r = w.css != null ? { buf: Buffer.from(w.css) } : await bytes(w);
      if (r.no) { leave(/fonts\.googleapis/.test(w.web || "") ? "The web fonts (Google Fonts)" : name, r.no, file); return null; }
      const key = w.css != null ? "system" : w.file || w.web;
      if (chain.includes(key)) return "";
      if (++opened > MAX_SHEETS) { leave(name, "there are too many stylesheets", file); return null; }
      const make = () => css(r.buf.toString("utf8").replace(/^﻿/, ""), r.url || new URL(ref, base).href, file, [...chain, key]);
      if (chain.length) return make();      // never waits for another sheet's answer, which may be waiting for this one
      if (!sheets.has(key)) sheets.set(key, make());
      return sheets.get(key);
    }

    // What every artboard loads as support.js: the board shim as it is, after the tweaks as they are set now.
    const tweaks = (() => { try { const t = store.readTweaks(id); return t.tweaks.length ? cssOf(t.tweaks, t.values) : null; } catch { return null; } })();
    const shimText = (d.deck ? 'document.documentElement.classList.add("oa-present");\n' : "") + (tweaks ? `window.__OPENRENDER_TWEAKS=${JSON.stringify(tweaks)};\n` : "") + fs.readFileSync(path.join(viewer, "dc-shim.js"), "utf8");
    const shim = keepText(`<script>${scriptSafe(shimText)}</script>`);
    // A link to the web opens beside the file (in OpenRender it does nothing); one to an artboard is the shim's, or
    // told here for an artboard without one.
    const links = (has) => keepText(`<script>${scriptSafe(`addEventListener("click",function(e){var a=e.target&&e.target.closest?e.target.closest("a[href]"):null,h=a&&a.getAttribute("href")||"";if(/^(https?:|mailto:|tel:)/i.test(h)){e.preventDefault();e.stopPropagation();window.open(h,"_blank","noopener")}${has ? "" : `else if(/\\.dc\\.html([?#].*)?$/.test(h)){e.preventDefault();parent.postMessage({source:"oa-board",type:"navigate",href:h.replace(/[?#].*$/,"")},"*")}else if(/^#[^#\\s]+$/.test(h)){e.preventDefault();parent.postMessage({source:"oa-board",type:"navigate",href:h.slice(1),byName:true},"*")}`}},true);`)}</script>`);
    const tokens = sys ? keepText(`<style data-oa-ds>${styleSafe(await css(sys.css, `${APP}/api/artifacts/${sys.id}/ds/tokens.css`, null))}</style>`) : "";

    const NET = /\bfetch\s*\(|\bXMLHttpRequest\b|\bnew\s+(WebSocket|EventSource)\b|\bimport\s*\(/;
    async function boardDoc(file) {
      const s = texts.get(file);
      if (!s) { leave("The artboard's own file", "it is missing", file); return ""; }
      const root = parse(s);
      const edits = [];
      let base = baseOf(d, file), hasShim = false;
      const put = (start, end, text) => edits.push({ start, end, text });
      const setAttr = (a, v) => put(a.start, a.end, `${a.name}="${escAttr(v)}"`);
      const dropAttr = (a) => put(a.start, a.end, "");
      const at = (n, name) => n.attrs.find((a) => a.name === name);
      const rawOf = (n) => { const c = n.children.find((x) => x.text); return c ? s.slice(c.start, c.end) : ""; };
      const nodes = [];
      for (const next = [root]; next.length;) { const n = next.pop(); if (n !== root) nodes.push(n); for (let i = n.children.length - 1; i >= 0; i--) if (!n.children[i].text) next.push(n.children[i]); }
      const b0 = nodes.find((n) => n.tag === "base" && at(n, "href")?.value);
      if (b0) { try { base = new URL(at(b0, "href").value, base).href; } catch {} put(b0.start, b0.end, ""); }
      for (const n of nodes) {
        const src = at(n, "src"), href = at(n, "href") || at(n, "xlink:href");
        if (n.tag === "script") {
          const type = (at(n, "type")?.value || "").toLowerCase();
          if (src) {
            if (/(^|\/)support\.js([?#].*)?$/.test(src.value)) { put(n.start, n.end, shim); hasShim = true; continue; }
            const w = leads(src.value, base);
            const mark = await inside(src.value, base, file, w.web ? `A script from ${hostOf(w.web)}` : null);
            if (mark) {
              setAttr(src, mark);
              for (const name of ["integrity", "crossorigin", "nonce"]) { const a = at(n, name); if (a) dropAttr(a); }
              const r = got.get(w.file || w.web) && (await got.get(w.file || w.web));
              if (type === "module" && r?.buf && /^\s*(import|export)\b[^;]*from\s*["'](\.|\/)/m.test(r.buf.toString("utf8"))) leave("A script made of several files", "only its first file comes along", file);
            }
          } else if (!/json|text\/x-dc|text\/template|text\/html/.test(type)) {
            const code = rawOf(n);
            if (NET.test(code)) leave("What a script loads while it runs", "it still comes from the network", file);
            const c = n.children.find((x) => x.text);
            if (c) {
              const done = await replaceAsync(code, /(["'`])((?:\.{1,2}\/)*assets\/[\w.@%+ -]+|\/_blob\/[\w-]+)\1/g, async (m) => { const mark = await inside(m[2], base, file); return mark ? m[1] + mark + m[1] : m[0]; });
              if (done !== code) put(c.start, c.end, done);
            }
          }
          continue;
        }
        if (n.tag === "link") {
          const rel = (at(n, "rel")?.value || "").toLowerCase();
          if (/\bstylesheet\b/.test(rel) && href) {
            const text = await sheetText(href.value, base, file);
            const media = at(n, "media")?.value;
            if (text != null) put(n.start, n.end, keepText(`<style${media ? ` media="${escAttr(media)}"` : ""}>${styleSafe(text)}</style>`));
          } else if (/\b(icon|preconnect|dns-prefetch|preload|modulepreload|prefetch|manifest|apple-touch-icon|canonical)\b/.test(rel)) put(n.start, n.end, "");
          continue;
        }
        if (n.tag === "meta") { if (at(n, "http-equiv") && !/content-type/i.test(at(n, "http-equiv").value)) put(n.start, n.end, ""); continue; }
        if (n.tag === "style") {
          const c = n.children.find((x) => x.text);
          if (c) { const was = s.slice(c.start, c.end), now = await css(was, base, file); if (now !== was) put(c.start, c.end, styleSafe(now)); }
          continue;
        }
        if (n.tag === "iframe" || n.tag === "frame") {
          if (src && !leads(src.value, base).data) { const w = leads(src.value, base); leave(w.web ? `A page from ${hostOf(w.web)} shown inside` : "A page shown inside", "it can only be shown with the network", file); }
          continue;
        }
        if (n.tag === "use" && href && !href.value.startsWith("#")) leave("A drawing kept in another file", "a browser doesn't load it from inside a page", file);
        for (const a of n.attrs) {
          if (a.name === "style" && /url\(/i.test(a.value)) { const now = await css(a.value, base, file); if (now !== a.value) setAttr(a, now); }
          else if ((a.name === "src" && ["img", "source", "video", "audio", "track", "embed", "input"].includes(n.tag)) || a.name === "poster" || (a.name === "data" && n.tag === "object")
            || ((a.name === "href" || a.name === "xlink:href") && (n.tag === "image" || n.tag === "feimage"))) {
            const mark = await inside(a.value, base, file);
            if (mark) setAttr(a, mark);
          } else if (a.name === "srcset") {
            const list = /^\s*data:/i.test(a.value) ? null : a.value.split(/,\s+|,(?=[./h])/).map((x) => x.trim().split(/\s+/)).filter((x) => x[0]);
            if (!list) continue;
            const out = [];
            for (const [ref, ...size] of list) out.push([(await inside(ref, base, file)) || ref, ...size].join(" "));
            setAttr(a, out.join(", "));
          }
        }
      }
      let out = s;
      for (const e of edits.sort((x, y) => y.start - x.start || y.end - x.end)) out = out.slice(0, e.start) + e.text + out.slice(e.end);
      const head = links(hasShim) + (hasShim ? tokens : "");
      const m = /<head\b[^>]*>/i.exec(out) || /<html\b[^>]*>/i.exec(out) || /<!doctype[^>]*>/i.exec(out);
      return m ? out.slice(0, m.index + m[0].length) + head + out.slice(m.index + m[0].length) : head + out;
    }

    // ---------- the artboards and notes, as the player reads them

    const boards = {};
    let bgs = {};
    try { bgs = store.boardBackgrounds(id); } catch {}
    let next = 0;
    const docs = new Map();
    const worker = async () => { while (next < files.length) { const f = files[next++]; docs.set(f, await boardDoc(f)); } };
    await Promise.all(Array.from({ length: Math.min(6, files.length) }, worker));
    for (const f of files) {
      const b = d.boards[f];
      boards[f] = { title: boardName(b, f), page: d.pageOf(b), x: b.x, y: b.y, w: b.w, h: b.h, ...(b.radius ? { radius: b.radius } : {}), ...(b.is_interactive ? { play: 1 } : {}), bg: bgs[f] || firstOf(texts.get(f)) || "#fff", doc: docs.get(f) };
    }
    const pages = what.board ? [] : d.pages.filter((p) => !what.page || p.id === what.page).map((p) => ({ id: p.id, name: p.name || "Page" }));
    const notes = {}, noteOrder = [];
    if (!what.board) {
      const all = d.canvas.notes || {}, on = new Set(pages.map((p) => p.id));
      const order = [...new Set([...(d.canvas.noteOrder || []), ...Object.keys(all)])].filter((k) => all[k] && on.has(d.pageOf(all[k])));
      for (const k of order) {
        const n = all[k], key = `n${noteOrder.length}`;
        const { locked, group, handmade, ...rest } = n;
        notes[key] = { ...rest, page: d.pageOf(n) };
        if (n.kind === "image") {
          const mark = await inside(/^assets\//.test(n.src || "") ? `/a/${encodeURIComponent(id)}/files/${n.src}` : n.src, APP, null);
          if (mark) notes[key].src = mark; else { const blob = /^assets\/([0-9a-f]{16,64})\./.exec(n.src || ""); const again = blob && (await inside(`/_blob/${blob[1]}`, APP, null)); if (again) notes[key].src = again; }
        }
        noteOrder.push(key);
      }
      const names = new Map(order.map((k, i) => [`n:${k}`, `n:n${i}`]));
      for (const n of Object.values(notes)) for (const e of ["from", "to"]) if (n[e]?.startsWith("n:")) { if (names.has(n[e])) n[e] = names.get(n[e]); else delete n[e]; }
    }
    // Links to artboards that aren't in this file.
    if (what.board || what.page) {
      for (const f of files) {
        const out = [...(texts.get(f) || "").matchAll(/href\s*=\s*["']([^"'#?]{0,300}?([\w.-]{1,250}\.dc\.html))/gi)].map((m) => m[2]).filter((x) => !boards[x] && d.boards[x]);
        if (out.length) leave(`Links to ${[...new Set(out)].slice(0, 4).map((x) => `“${boardName(d.boards[x], x)}”`).join(", ")}${new Set(out).size > 4 ? " and more" : ""}`, what.board ? "only this artboard is in the file; export the page or the whole design for links that work" : "they are on other pages; export the whole design for links that work", f);
      }
    }

    if (d.deck) {
      const slides = d.deck.slides.map((x) => ({ id: x.id, file: x.file, title: headingOf(texts.get(x.file)), ...(x.transition ? { transition: x.transition } : {}), bg: boards[x.file].bg, doc: boards[x.file].doc }));
      const gone = [...left.values()].map((l) => ({ what: l.what, why: l.why, boards: [...l.boards] }));
      return { html: page({ title: d.a.title, about: comment(d.a.title, gone, files.length, "slide"), css: "standalone-deck.css", id: "deck", data: { v: 1, title: d.a.title, w: d.deck.w, h: d.deck.h, slides, left: gone, nonce, table }, scripts: ["present-parts.js", "standalone-deck.js"], no: "This deck needs JavaScript to show its slides." }), name: `${diskName(d.a.title)}.html`, left: gone };
    }

    const title = what.board ? boardName(d.boards[what.board], what.board) : what.page ? `${d.a.title}${d.pages.length > 1 ? ` - ${pages[0].name}` : ""}` : d.a.title;
    const gone = [...left.values()].map((l) => ({ what: l.what, why: l.why, boards: [...l.boards] }));
    const data = { v: 1, title, kind: what.board ? "board" : what.page ? "page" : "design", pages, boards, order: (d.canvas.order || []).filter((f) => boards[f]).concat(files.filter((f) => !(d.canvas.order || []).includes(f))),
      notes, noteOrder, start: pages.some((p) => p.id === d.canvas.launch?.page) ? d.canvas.launch.page : pages[0]?.id ?? null, left: gone, nonce, table };
    const html = page({ title, about: comment(title, gone, files.length), css: "standalone.css", id: "design", data, scripts: ["notes.js", "connectors.js", "standalone.js"], no: "This design needs JavaScript to show its artboards." });
    return { html, name: `${diskName(title)}.html`, left: gone };
  }

  const styleSafe = (t) => t.replace(/<\/(style)/gi, "<\\/$1");
  const scriptSafe = (t) => t.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
  // The one file: its data, its look and its player, whose modules each keep a scope of their own and give out what they
  // export.
  function page({ title, about, css, id, data, scripts, no }) {
    const read = (f) => fs.readFileSync(path.join(viewer, f), "utf8");
    const module = (f) => {
      const text = read(f);
      const names = [...text.matchAll(/^export (?:async )?(?:function|const|class|let) (\w+)/gm)].map((m) => m[1]);
      const body = text.replace(/^export (?=(async )?(function|const|class|let)\b)/gm, "");
      return names.length ? `const { ${names.join(", ")} } = (function () {\n${body}\nreturn { ${names.join(", ")} };\n})();` : body;
    };
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escHtml(title)}</title>
<!--
${about}
-->
<style>${styleSafe(read(css))}</style></head>
<body><noscript>${no}</noscript>
<script type="application/json" id="${id}">${JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029")}</script>
<script>(function () {
${scriptSafe(scripts.map(module).join("\n"))}
})();</script>
</body></html>
`;
  }

  const sentence = (l) => `${l.what}: ${l.why}${l.boards?.length ? ` (${l.boards.slice(0, 5).join(", ")}${l.boards.length > 5 ? ` and ${l.boards.length - 5} more` : ""})` : ""}.`;
  const comment = (title, gone, n, what = "artboard") => [`${title}: ${n} ${what}${n === 1 ? "" : "s"} from OpenRender in one file. It works on its own, with no network.`,
    ...(gone.length ? ["Not inside:", ...gone.map((l) => `  - ${sentence(l)}`)] : ["Everything it uses is inside."])].join("\n").replace(/-{2,}/g, "-").replace(/>/g, "›");

  // ---------- the design's own files, as a .zip

  function source(id) {
    const d = open(id);
    const files = [], left = [];
    let total = 0;
    const add = (name, data) => {
      total += data.length;
      if (total > MAX_SOURCE) throw new StoreError(413, `the design's files are bigger than ${MAX_SOURCE >> 20} MB together`);
      files.push({ name, data });
    };
    const texts = [];
    const take = (base, name) => {
      let list = [];
      try { list = fs.readdirSync(base, { withFileTypes: true }); } catch { return; }
      for (const e of list.sort((a, b) => a.name.localeCompare(b.name))) {
        const f = path.join(base, e.name), to = `${name}${e.name}`;
        if (e.name.startsWith(".") || !staysIn(d.root, f)) continue;
        if (e.isDirectory()) { if (d.dir) take(f, `${to}/`); continue; }
        if (!e.isFile() || !d.dir && !/\.dc\.html$|^(canvas|tweaks)\.json$/.test(e.name)) continue;
        if (/^project\/(comments|timer|artifact|source)\.json$|^project\/support\.js$/i.test(to)) continue;
        if (/\.dc\.html$/.test(e.name) && to === `project/${e.name}` && !d.boards[e.name]) continue;     // the file of a board that is gone
        const buf = fs.readFileSync(f);
        if (buf.length < 8 << 20 && !buf.includes(0)) texts.push(buf.toString("utf8"));
        add(to, buf);
      }
    };
    take(path.join(d.root, d.dir), "project/");
    // The files the design uses: its own by name, and ones kept with another render by their hash.
    const said = texts.join("\n");
    const have = new Set();
    const assets = path.join(d.root, "assets");
    let list = [];
    try { list = fs.readdirSync(assets, { recursive: true }).map((f) => String(f).split(path.sep).join("/")).sort(); } catch {}
    for (const rel of list) {
      const f = path.join(assets, rel), base = path.posix.basename(rel);
      if (!safeRel(rel) || !staysIn(d.root, f) || !fs.statSync(f).isFile()) continue;
      if (![base, encodeURI(base), encodeURIComponent(base), base.replace(/\.[^.]+$/, "").length >= 16 ? base.replace(/\.[^.]+$/, "") : base].some((n) => said.includes(n))) continue;
      add(`assets/${rel}`, fs.readFileSync(f));
      have.add(base.replace(/\.[^.]+$/, ""));
    }
    for (const m of said.matchAll(/(?:\/_blob\/|assets\/)([0-9a-f][\w-]{15,63})(?:\.([a-z0-9]{1,5}))?/gi)) {
      if (have.has(m[1])) continue;
      have.add(m[1]);
      const f = store.sharedBlob(m[1]);
      if (!f) { left.push({ what: `“${m[1]}”`, why: "the picture is missing", boards: [] }); continue; }
      const buf = fs.readFileSync(f);
      const ext = m[2] || path.extname(f).slice(1) || Object.keys(MIME).find((k) => MIME[k] === mimeOf(buf, f));
      add(`assets/${m[1]}${ext ? `.${ext}` : ""}`, buf);
    }
    const manifest = { openrender: 1, type: "design", title: d.a.title, ...(d.a.thumbnail && d.boards[d.a.thumbnail] ? { thumbnail: d.a.thumbnail } : {}) };
    // The design system it uses goes with it, so the copy looks the same on another computer.
    const sys = systemOf(d);
    if (sys) {
      manifest.designSystem = { id: sys.id, title: sys.title };
      const { body } = ds.exportFile(sys.id, "zip");
      add("design-system.zip", body);
    } else if (d.a.designSystem) left.push({ what: "Its design system", why: "it was deleted", boards: [] });
    files.unshift({ name: "openrender.json", data: JSON.stringify(manifest, null, 2) + "\n" });
    add("README.txt", Buffer.from(`${d.a.title}\n\nThe source of a design made with OpenRender.\n\n  project/canvas.json     its pages, artboards and notes\n  project/*.dc.html       one HTML file per artboard\n  assets/                 the pictures it uses\n${sys ? "  design-system.zip       the design system it uses\n" : ""}\nTo open it again: in OpenRender, New, Import a design, and pick this .zip\n(or: openrender import <this file>).\n`));
    return { zip: zip(files, new Date(), { deflate: true }), name: `${diskName(d.a.title)}.zip`, left };
  }

  return { standalone, source, open, picked, backgrounds: store.boardBackgrounds };
}

// An imported stylesheet's text where its @import stood, under what the @import said: layer, supports() and media.
export function asImported(sheet, said) {
  let rest = said.trim(), layer = null, supports = null;
  const l = /^layer(?:\(([^)]*)\))?(?![\w(-])/i.exec(rest);
  if (l) { layer = (l[1] || "").trim(); rest = rest.slice(l[0].length).trim(); }
  if (/^supports\(/i.test(rest)) {
    let i = 8, depth = 0;
    do { if (rest[i] === "(") depth++; else if (rest[i] === ")") depth--; i++; } while (depth && i < rest.length);
    supports = rest.slice(8, i);
    rest = rest.slice(i).trim();
  }
  if (rest) sheet = `@media ${rest} {\n${sheet}\n}`;
  if (supports) sheet = `@supports ${supports} {\n${sheet}\n}`;
  return layer == null ? sheet : `@layer ${layer} {\n${sheet}\n}`;
}

async function replaceAsync(s, re, fn) {
  const found = [...s.matchAll(re)];
  if (!found.length) return s;
  const parts = await Promise.all(found.map(fn));
  let out = "", at = 0;
  found.forEach((m, i) => { out += s.slice(at, m.index) + parts[i]; at = m.index + m[0].length; });
  return out + s.slice(at);
}
