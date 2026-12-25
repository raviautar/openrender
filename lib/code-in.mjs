// OpenRender: a web page, a React component or a Mermaid diagram brought in from its file, as the code render it is
// (what Claude's artifacts, and most tools that make pages, give as a download). No dependencies.
//
// isCodeFile(name)      whether a file is one, by its name
// bring(buf, {title, file, name, author}) -> {id, kind, by, skipped: [sentence], notes: [], made: [id]}
//
// The text stays as it is in the file. The title is the one asked for, else the page's own, else the file's name. Files
// that lie beside it (style.css, logo.png) aren't in it: they are named, and the rest comes in. Brought in by the person it
// counts as written outside OpenRender (by), since they may not have: that is what a question about Claude, files or
// tools then says of its code (lib/runtime.mjs).

import { StoreError } from "./store.mjs";
import { decodeText } from "../viewer/dash-page.js";
import { MAX_TEXT, guessKind } from "../viewer/code-kinds.js";

export const isCodeFile = (name) => /\.(html?|jsx|tsx|mermaid|mmd)$/i.test(String(name || ""));

const ENT = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const plain = (s) => s.replace(/&(#x?[0-9a-f]{1,6}|[a-z]+);/gi, (m, e) => {
  if (e[0] !== "#") return ENT[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
  return n > 31 && n <= 0x10ffff && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : "";
}).replace(/\s+/g, " ").trim().slice(0, 200);
// A page without its <tag> parts: each up to its own end; one that isn't closed stays, and with it all after it.
function without(html, tag, but = null) {
  const open = new RegExp(`<${tag}\\b[^>]{0,2000}>`, "gi"), close = new RegExp(`</${tag}\\s{0,9}>`, "gi");
  let out = "", at = 0;
  for (let m; (m = open.exec(html));) {
    if (but?.test(m[0])) continue;
    close.lastIndex = open.lastIndex;
    const end = close.exec(html);
    if (!end) break;
    out += html.slice(at, m.index);
    at = open.lastIndex = close.lastIndex;
  }
  return out + html.slice(at);
}
// What a page calls itself, unless that is what an editor puts there.
export function pageTitle(html) {
  const head = html.slice(0, 200_000), t = plain((/<title\b[^>]{0,200}>([^<]{0,1000})<\/title/i.exec(without(head, "svg")) || [])[1] || "");
  return /^(document|untitled|untitled document|new page|index|title|vite \+ react(?: \+ ts)?|react app)$/i.test(t) ? "" : t;
}
// The files of its own a page loads from beside it: a plain path in its tags, no address, nothing it makes itself.
export function besideIt(html) {
  const out = [];
  for (const m of without(html, "script", /\bsrc\s*=/i).matchAll(/<(link|script|img|source|video|audio|iframe)\b[^>]{0,2000}?\s(?:href|src)\s{0,9}=\s{0,9}(?:"([^"]{1,400})"|'([^']{1,400})'|([^\s"'>]{1,400}))/gi)) {
    const v = (m[2] || m[3] || m[4]).trim().split(/[?#]/)[0];
    if (!v || /^[a-z][a-z0-9+.-]*:|^\/\/|[{}$]/i.test(v) || !/\.[a-z0-9]{1,8}$/i.test(v)) continue;
    if (!out.includes(v)) out.push(v);
  }
  return out;
}

export function openCodeIn({ store, code }) {
  async function bring(buf, { title = null, file = "", name = "", author = null } = {}) {
    if (buf.length > MAX_TEXT) throw new StoreError(413, "a web page can be up to 23 MB");
    const text = decodeText(buf).replace(/^\ufeff/, "");
    const odd = (text.slice(0, 1_000_000).match(/[\x00-\x08\x0e-\x1f\ufffd]/g) || []).length;
    if (text.includes("\0") || odd > 3 + Math.min(text.length, 1_000_000) / 100) throw new StoreError(400, "Can't read this file: it isn't text");
    if (!text.trim()) throw new StoreError(400, `The file ${String(name || file).slice(0, 80)} is empty`);
    const { kind, language } = guessKind(text, name);
    const by = author?.kind === "agent" ? author : { name: "Brought in from a file", kind: "file" };
    const a = store.create({ type: "code", kind, language, title: String(title || "").trim() || (kind === "html" && pageTitle(text)) || file });
    try { await code.write(a.id, { text }, { author: by }); } catch (e) { try { store.unmake(a.id); } catch {} throw e; }
    const not = kind === "html" ? besideIt(text) : [], more = not.length - 5;
    return {
      id: a.id, kind, by, notes: [], made: [a.id],
      skipped: not.length ? [`${not.length === 1 ? "A file" : `${not.length} files`} the page loads from beside it didn't come with it: ${not.slice(0, 5).join(", ")}${more > 0 ? ` and ${more} more` : ""}. A page saved as one file has them in it.`] : [],
    };
  }
  return { bring };
}
