// OpenRender page links on whiteboards: a mention or a link to a page, written in an item's words, and a page
// card (an item of kind pagecard). Plain JavaScript, no imports, runs in Node and browsers.
//
// In the words of a sticky, a text, a shape or a table cell:
//   @[Page name](page:<id>)    a mention: a chip with the pages icon and the page's name
//   [Page name](page:<id>)     a link: the page's name as a link
// The name is the page's name when it was written; renaming the page rewrites it (board-ops.js), and a page that
// is gone shows as "Deleted page". A click on either opens the page.
//
// An agent reads them as `@Page name (page <id>)` and `[Page name] (page <id>)` (describeRefs) and may write
// either form back (storeRefs).

export const REF = /(@?)\[([^[\]\n]*)\]\(page:([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\)/g;
export const DELETED = "Deleted page";

// A page's name as it can stand inside the brackets.
export const cleanName = (s) => String(s ?? "").replace(/[[\]\n\r]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "Page";

export const mention = (page) => `@[${cleanName(page.name)}](page:${page.id})`;
export const pageLink = (page) => `[${cleanName(page.name)}](page:${page.id})`;

// The words split into plain text and refs: [{text} | {ref: "mention" | "link", id, name}].
export function parseRefs(text) {
  const s = String(text ?? "");
  const out = [];
  let last = 0;
  for (const m of s.matchAll(REF)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push({ ref: m[1] ? "mention" : "link", name: m[2], id: m[3] });
    last = m.index + m[0].length;
  }
  if (last < s.length || !out.length) out.push({ text: s.slice(last) });
  return out;
}

export const hasRefs = (text) => typeof text === "string" && text.includes("](page:") && new RegExp(REF.source).test(text);

// The ids of the pages the words point at.
export function refIds(text) {
  const out = new Set();
  if (!hasRefs(text)) return out;
  for (const m of String(text).matchAll(REF)) out.add(m[3]);
  return out;
}

// The words with every ref to page `id` carrying `name`.
export function renameRefs(text, id, name) {
  if (!hasRefs(text)) return text;
  const n = cleanName(name);
  return String(text).replace(REF, (all, at, _old, pid) => (pid === id ? `${at}[${n}](page:${pid})` : all));
}

// The words as a person reads them: each ref as the page's name now ("Deleted page" when it is gone).
export function plainRefs(text, nameOf = () => null) {
  if (!hasRefs(text)) return text ?? "";
  return String(text).replace(REF, (_all, _at, old, pid) => nameOf(pid) ?? DELETED);
}

// The words as an agent reads them: `@Page name (page <id>)` and `[Page name] (page <id>)`.
export function describeRefs(text, nameOf = () => null) {
  if (!hasRefs(text)) return text;
  return String(text).replace(REF, (_all, at, old, pid) => {
    const name = nameOf(pid);
    const shown = name == null ? DELETED : cleanName(name);
    return at ? `@${shown} (page ${pid})` : `[${shown}] (page ${pid})`;
  });
}

// The words an agent wrote, stored: `@Name (page <id>)` and `[Name] (page <id>)` become refs when <id> is one of
// `pages`; the stored forms pass as they are.
export function storeRefs(text, pages = []) {
  if (typeof text !== "string" || !text.includes("(page ")) return text;
  const ids = new Map(pages.map((p) => [p.id, p]));
  let s = text.replace(/\[([^\]\n]*)\] \(page ([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\)/g, (all, name, pid) => (ids.has(pid) ? pageLink(ids.get(pid)) : all));
  // (A page's own name first: it may have round brackets in it.)
  for (const p of pages) s = s.split(`@${cleanName(p.name)} (page ${p.id})`).join(mention(p));
  // A mention's name runs from the @ to " (page <id>)"; names are short, so look back at most 200 characters.
  s = s.replace(/@([^@\n()[\]]{1,200}?) \(page ([A-Za-z0-9][A-Za-z0-9_.-]{0,63})\)/g, (all, _name, pid) => (ids.has(pid) ? mention(ids.get(pid)) : all));
  return s;
}

// The fields of an item that hold words with refs, and a function over them: (text) => text.
export function mapItemWords(it, fn) {
  if (!it || typeof it !== "object") return it;
  let out = it;
  if (typeof it.text === "string") { const t = fn(it.text); if (t !== it.text) out = { ...out, text: t }; }
  if (Array.isArray(it.rows)) {
    let changed = false;
    const rows = it.rows.map((r) => (Array.isArray(r) ? r.map((c) => { if (typeof c !== "string") return c; const t = fn(c); if (t !== c) changed = true; return t; }) : r));
    if (changed) out = { ...out, rows };
  }
  return out;
}
