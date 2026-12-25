// The libraries, styles and fonts a web page loads from the web (code-frame.mjs SCRIPT_HOSTS, FONT_HOSTS), kept beside it
// the first time it is opened: the page then opens without a connection, and with the very files it was made with. No
// dependencies.
//
// The page's text stays as its author wrote it. In the document its frame gets, an address of those hosts becomes one in
// the frame's own folder, /a/<id>/run/libs/<host>/<path>, with the rest of the address as it was, so what a library
// names beside itself (a module, a font) comes the same way. A file that isn't kept yet is fetched by the server, kept
// and sent; one that can't be (no answer, too big, no room left) is sent for where it was, as before. A server that
// wants an access token leaves the addresses as they are: a sandboxed frame asks for modules and fonts without a cookie.
//
//   <render>/.libs/index.json     {address without https:// : {file, type, size, at} | {to: the address it leads to}},
//                                 old: true when it is to be fetched anew, and kept until that worked
//   <render>/.libs/<file>         the bytes as they came
//
// near(text, id, host) -> the page's text with those addresses; openLibs({store, fetchWeb}) -> {get, kept, renew}

import crypto from "node:crypto";
import fs from "./files.mjs";
import path from "node:path";
import { writeAtomic } from "./atomic.mjs";
import { fetchPublic } from "./fetch-public.mjs";
import { SCRIPT_HOSTS, FONT_HOSTS } from "./code-frame.mjs";

const HOSTS = [...SCRIPT_HOSTS, ...FONT_HOSTS], ANY = HOSTS.map((h) => h.replace(/\./g, "\\.")).join("|");
const DIR = ".libs", MAX_FILE = 16 << 20, MAX_ALL = 64 << 20, MAX_FILES = 400, WAIT = 12000;
export const libsAt = (id) => `/a/${encodeURIComponent(id)}/run/libs/`;

const AT = `(?:https?:)?//(${ANY})(?=[/?"'\\s>)]|$)`;
const moved = (id) => (_m, before, host) => `${before}${libsAt(id)}${host}`;
// (each form up to the address, then the address's host)
const TAG = new RegExp(`((?:^|\\s)(?:src|href)\\s{0,9}=\\s{0,9}["']?\\s{0,9})${AT}`, "i");
const CSS = new RegExp(`((?:url\\(\\s{0,9}["']?|@import\\s{1,9}["'])\\s{0,9})${AT}`, "gi");
const JS = new RegExp(`((?:\\bfrom|\\bimport|\\bimport\\s{0,9}\\(|\\.(?:src|href)\\s{0,9}=|\\bsetAttribute\\s{0,9}\\(\\s{0,9}["'](?:src|href)["']\\s{0,9},)\\s{0,9}["'\`])${AT}`, "g");
// (a worker made from a text has no address of its own to go by, so its scripts are named whole)
const WORKER = new RegExp(`(\\bimportScripts\\s{0,9}\\(\\s{0,9}["'\`])${AT}`, "g");
const MAP = new RegExp(`(["'])${AT}`, "g");
const attr = (tag, name) => new RegExp(`\\s${name}\\s{0,9}=\\s{0,9}(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag)?.slice(1).find((x) => x != null) ?? null;
// A file whose hash the page names must come byte for byte: one we would write our addresses into stays where it is.
const sealed = (tag) => /\sintegrity\s*=/i.test(tag) && /\+esm\b|[?&]module\b/.test(tag);
const inTag = (tag, id) => (sealed(tag) ? tag : tag.replace(TAG, moved(id)));

export function near(text, id, host = null) {
  const s = String(text);
  // (a page that says itself where it may load from names those hosts, not this one)
  if (!new RegExp(`//(?:${ANY})`, "i").test(s) || /<meta\b[^>]{0,200}\bcontent-security-policy\b/i.test(s)) return s;
  // Tag by tag, each to its own end, so the time taken grows with the text and no faster. What stands in a comment, a
  // title or a text box, and an address a script only shows, stays as it is.
  const start = /<(?:!--|script\b|style\b|link\b|title\b|textarea\b)/gi;
  let out = "", last = 0;
  for (let m; (m = start.exec(s));) {
    const kind = m[0].slice(1).toLowerCase(), end = kind === "!--" ? s.indexOf("-->", m.index) : s.indexOf(">", m.index);
    if (end < 0) break;
    if (kind === "!--") { start.lastIndex = end + 3; continue; }
    const tag = s.slice(m.index, end + 1);
    let body = "", stop = end + 1;
    if (kind !== "link") {
      const close = new RegExp(`</${kind}\\s*>`, "gi");
      close.lastIndex = stop;
      const c = close.exec(s);
      if (!c) { if (kind !== "script" && kind !== "style") break; stop = s.length; } else stop = c.index;
      body = s.slice(end + 1, stop);
    }
    start.lastIndex = stop;
    if (kind === "title" || kind === "textarea") continue;
    if (kind === "link" && /\b(?:preconnect|dns-prefetch|canonical|icon)\b/i.test(attr(tag, "rel") || "")) continue;
    const type = (attr(tag, "type") || "").toLowerCase();
    const now = kind === "style" ? body.replace(CSS, moved(id)) : kind !== "script" || (type && !/^(?:module|importmap|text\/babel|text\/jsx|(?:text|application)\/(?:x-)?(?:java|ecma)script)$/.test(type)) ? body
      : inScript(body, type, id, host);
    out += s.slice(last, m.index) + (kind === "style" ? tag : inTag(tag, id)) + now;
    last = stop;
  }
  return out + s.slice(last);
}

const HERE = /^(?:127\.0\.0\.1|localhost)(?::\d{1,5})?$/;
function inScript(js, type, id, host) {
  if (type === "importmap") return js.replace(MAP, moved(id));
  const out = js.replace(JS, moved(id));
  return HERE.test(host || "") ? out.replace(WORKER, (_m, before, h) => `${before}http://${host}${libsAt(id)}${h}`) : out;
}

// What a kept file names itself by an address of the web, in our folder too: Google's styles name each font, a module of
// jsDelivr or unpkg the next one.
function within(entry, host, buf, id) {
  if (/css/.test(entry.type)) { const s = buf.toString("utf8"), t = s.replace(CSS, moved(id)); return t === s ? buf : Buffer.from(t); }
  if (!/javascript/.test(entry.type)) return buf;
  const s = buf.toString("latin1");
  if (!/\+esm|\?module|https:\/\/(?:unpkg|cdn\.jsdelivr)/.test(s)) return buf;
  const t = s.replace(JS, moved(id)).replace(/(\b(?:from|import|import\s?\()\s?["'])\/(npm|gh)\//g, (_m, a, k) => `${a}${libsAt(id)}${host}/${k}/`);
  return t === s ? buf : Buffer.from(t, "latin1");
}

const TYPES = { js: "text/javascript", mjs: "text/javascript", cjs: "text/javascript", css: "text/css", json: "application/json", map: "application/json", wasm: "application/wasm", woff2: "font/woff2", woff: "font/woff", ttf: "font/ttf", otf: "font/otf", eot: "application/vnd.ms-fontobject", svg: "image/svg+xml", txt: "text/plain" };
// Only what a page loads as a script, a style, a font or data: an address that answers with a web page isn't kept.
function typeOf(said, key) {
  const t = String(said || "").split(";")[0].trim().toLowerCase(), byName = TYPES[/\.([a-z0-9]{2,5})(?:\?.*)?$/i.exec(key)?.[1]?.toLowerCase()] || null;
  if (/html/.test(t)) return null;
  const type = /javascript|ecmascript/.test(t) ? "text/javascript" : t === "text/css" || t === "application/json" || t === "application/wasm" || /^font\//.test(t) ? t : byName;
  return type && (/^(?:text|application\/json)/.test(type) ? `${type}; charset=utf-8` : type);
}

export function openLibs({ store, fetchWeb = fetchPublic, wait = WAIT }) {
  const dirOf = (id) => path.join(store.rootOf(id), DIR);
  const read = (id) => { try { const j = JSON.parse(fs.readFileSync(path.join(dirOf(id), "index.json"), "utf8")); return j && typeof j === "object" && !Array.isArray(j) ? j : {}; } catch { return {}; } };
  const files = (index) => Object.values(index).filter((e) => e?.file);
  const under = new Map();        // what is being fetched: "id address" -> promise

  function held(id, key, index = read(id)) {
    let old = false;
    for (let k = key, n = 0; n < 4; n++) {
      const e = Object.hasOwn(index, k) ? index[k] : null;
      if (!e) return null;
      old ||= !!e.old;
      if (e.to) { k = e.to; continue; }
      if (!/^[0-9a-f]{20}$/.test(e.file || "")) return null;
      if (k !== key) return { to: k, old };
      try { return { buf: fs.readFileSync(path.join(dirOf(id), e.file)), entry: e, old }; } catch { return null; }
    }
    return null;
  }

  async function fetchIt(id, key) {
    const got = await fetchWeb(`https://${key}`, { max: MAX_FILE, timeout: wait }), at = new URL(got.url || `https://${key}`);
    const last = at.host + at.pathname + at.search, type = typeOf(got.type, last);
    if (at.protocol !== "https:" || !HOSTS.includes(at.host) || !type) throw new Error("not a library of these hosts");
    // (read again: other files of the same page came in meanwhile)
    const index = read(id), dir = dirOf(id), file = crypto.createHash("sha256").update(last).digest("hex").slice(0, 20);
    const full = () => { const all = files(index).filter((e) => e.file !== file); return all.length >= MAX_FILES || all.reduce((n, e) => n + (e.size || 0), 0) + got.buf.length > MAX_ALL; };
    // (one nothing has asked for since they were to be fetched anew makes room)
    for (const [k, e] of Object.entries(index)) if (e?.old && e.file && e.file !== file && full()) { delete index[k]; try { fs.rmSync(path.join(dir, path.basename(e.file)), { force: true }); } catch {} }
    if (full()) throw new Error("no room left beside this page");
    fs.mkdirSync(dir, { recursive: true });
    writeAtomic(path.join(dir, file), got.buf);
    index[last] = { file, type, size: got.buf.length, at: new Date().toISOString() };
    if (last !== key) index[key] = { to: last };
    writeAtomic(path.join(dir, "index.json"), JSON.stringify(index, null, 1) + "\n");
  }

  // What the page's frame gets for one address: {buf, type}, or {to: the address to ask instead, here or on the web}.
  // rest: "/npm/chart.js?x" as the browser sent it.
  async function get(id, host, rest) {
    if (!HOSTS.includes(host)) return null;
    const key = host + (rest.startsWith("/") ? rest : `/${rest}`), web = { to: `https://${key}`, web: true };
    if (key.length > 4000) return web;
    let h = held(id, key);
    if (!h || h.old) {
      const k = `${id} ${key}`;
      if (!under.has(k)) under.set(k, fetchIt(id, key).finally(() => under.delete(k)));
      try { await under.get(k); h = held(id, key); } catch {}
    }
    if (!h) return web;
    return h.to ? { to: libsAt(id) + h.to } : { buf: within(h.entry, host, h.buf, id), type: h.entry.type };
  }

  // {files, bytes, hosts: [host]} of what is kept beside a page, or null.
  function kept(id) {
    const index = read(id), all = files(index);
    return all.length ? { files: all.length, bytes: all.reduce((n, e) => n + (e.size || 0), 0), hosts: [...new Set(Object.keys(index).filter((k) => index[k].file).map((k) => k.split("/")[0]))] } : null;
  }
  // To be fetched anew the next time the page is opened. What is there stays, and is what the page gets when that fails.
  function renew(id) {
    const index = read(id);
    if (Object.keys(index).length) writeAtomic(path.join(dirOf(id), "index.json"), JSON.stringify(Object.fromEntries(Object.entries(index).map(([k, e]) => [k, { ...e, old: true }])), null, 1) + "\n");
    return kept(id);
  }

  return { get, kept, renew };
}
