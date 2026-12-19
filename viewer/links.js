// OpenRender links: the one check for every address that becomes a link, in docs, design-system notes, whiteboards,
// designs, slides and dashboards. Shared by the page and Node. Used where an address is read (doc-md.js,
// board-ops.js), where it's set (the link cards, a paste) and where it's drawn.
//
//   schemeOf(v)   "javascript" for " JaVa\tscript:…", as a browser reads it; null for a relative address
//   safeHref(v)   the address when it may be a link, else null: http, https, mailto, tel, or an address in this app
//                 (#heading, /a/<id>, assets/x.pdf, Detail.dc.html)
//   webHref(v)    the same, but only a whole address with its scheme (a whiteboard item's link)
//   typedHref(v)  what someone typed in a link card: example.com and localhost:3000 get their http(s)://
//   htmlHref(v)   a board's or a slide's href as typed: safeHref, and localhost:3000 gets its http://
//   runsScript(v) whether an address runs script when a page follows it

const OK = new Set(["http", "https", "mailto", "tel"]);
const SCRIPT = new Set(["javascript", "vbscript", "livescript"]);
import { own } from "./own.js";

const NAMED = { colon: ":", tab: "\t", newline: "\n", lpar: "(", sol: "/", amp: "&" };

// The browser drops control characters and spaces before an address, and tabs and line breaks anywhere in it.
const bare = (v) => v.replace(/^[\u0000-\u0020\s]+/, "").replace(/[\t\n\r]/g, "");
const unEntity = (v) => v.replace(/&#x0*([0-9a-f]{1,6});?|&#0*(\d{1,7});?|&([a-z]+);/gi, (all, hex, dec, name) => {
  if (name) return own(NAMED, name.toLowerCase()) ?? all;
  const n = hex ? parseInt(hex, 16) : parseInt(dec, 10);
  return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : "";
});
const scheme = (v) => /^([a-z][a-z0-9+.-]*):/i.exec(bare(v))?.[1].toLowerCase() ?? null;

// An address still holding HTML entities (a source read without decoding them) counts as what they spell.
export function schemeOf(v) {
  let s = String(v ?? "");
  let found = scheme(s);
  for (let i = 0; i < 3 && !found && s.includes("&"); i++) {
    const t = unEntity(s);
    if (t === s) break;
    s = t;
    found = scheme(s);
  }
  return found;
}

export function safeHref(v) {
  if (typeof v !== "string" || !v.trim()) return null;
  const s = schemeOf(v);
  return s && !OK.has(s) ? null : v;
}

export function webHref(v) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  return /^(https?:\/\/|mailto:|tel:)\S+$/i.test(t) ? t : null;
}

// host:port, with or without a path: "localhost:3000", "example.com:8080/x", "[::1]:3000".
const HOST_PORT = /^(?:[\w-]+(?:\.[\w-]+)*|\[[0-9a-f:.]+\]):\d{1,5}(?=[/?#]|$)/i;
const LOCAL = /^(?:localhost|(?:[\w-]+\.)+localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1\])(?=[:/?#]|$)/i;
const withScheme = (t) => (LOCAL.test(t) ? "http://" : "https://") + t;

export function typedHref(v) {
  const t = String(v ?? "").trim();
  if (!t) return null;
  if (/^[#/]/.test(t)) return safeHref(t);
  if (!/^(?:mailto|tel):/i.test(t) && HOST_PORT.test(t)) return withScheme(t);
  return schemeOf(t) ? safeHref(t) : withScheme(t);
}

export function htmlHref(v) {
  const t = String(v ?? "").trim();
  if (!t) return null;
  return !/^(?:mailto|tel):/i.test(t) && HOST_PORT.test(t) ? withScheme(t) : safeHref(t);
}

export const runsScript = (v) => SCRIPT.has(schemeOf(v));
