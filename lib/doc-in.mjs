// OpenRender: a Markdown file brought in as a doc: a new doc whose only tab is the file's text. No dependencies.
//
// isMarkdown(name)             whether a file is one, by its name: nothing in the text says so
// A .txt comes here too (plain): its words as they are, nothing in them read as Markdown.
// bring(buf, {title, file, author}) -> {id, words, skipped: [sentence], notes: [the other hosts its pictures load from], made: [id]}
//
// The doc's title is the one asked for, else the settings' at the top of the file, else its first heading, else the
// file's name. A first heading that is the title goes out of the text, for the page shows the title above it; a doc
// exported as Markdown has it there. The rest stays as it was written (viewer/doc-md.js). What a doc has and Markdown
// doesn't (colours, a contents list, tabs) is not in an exported file, and the export says so (viewer/doc-text.js).
// Pictures that lie beside the file aren't in it: they are named, and the rest comes in.

import { StoreError } from "./store.mjs";
import { parseDoc, serializeDoc, plainOf, wordCount } from "../viewer/doc-md.js";
import { decodeText } from "../viewer/dash-page.js";
import { lettersLost, LOST } from "../viewer/old-letters.js";
import { hostsIn, outsideLine } from "./outside-hosts.mjs";

const MAX_BYTES = 5 << 20;       // what a tab holds (lib/docs.mjs)
export const isMarkdown = (name) => /\.(md|markdown|mdown|mkdn?|mdwn)$/i.test(String(name || ""));
export const bareName = (name) => String(name || "").split(/[\\/]/).pop().replace(/\.(md|markdown|mdown|mkdn?|mdwn|[a-z]{3,4})$/i, "");

const oneLine = (v) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, 200);
const unquoted = (v) => { const m = /^(["'])(.*)\1$/.exec(v); return m ? m[2] : v; };
const outside = (src) => /^(https?:)?\/\//i.test(src) || /^data:/i.test(src);

// A Markdown text as a doc has it: {title, blocks, beside: the pictures it names that aren't in it}.
function titled(blocks, { title = null, file = null } = {}) {
  const front = blocks[0]?.front ? blocks[0] : null, first = blocks[front ? 1 : 0];
  const named = oneLine(unquoted(oneLine(/^title\s*[:=](.*)$/im.exec(front?.text || "")?.[1])));
  const heading = first?.type === "h1" ? oneLine(plainOf(first)) : "";
  const called = oneLine(title) || named || heading || oneLine(bareName(file)) || "Imported doc";
  if (heading && heading === called) blocks = blocks.filter((b) => b !== first);
  const beside = new Set();
  for (const b of blocks) {
    if (b.type === "image" && b.src && !outside(b.src)) beside.add(b.src);
    for (const r of [...(b.inl || []), ...(b.rows || []).flat(2)]) if (r?.atom === "img" && r.src && !outside(r.src)) beside.add(r.src);
  }
  return { title: called, blocks, beside: [...beside] };
}
export const readMarkdown = (text, opt) => titled(parseDoc(String(text).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n")), opt);

export function openDocIn({ store, docs }) {
  function bring(buf, { title = null, file = null, author, plain = false } = {}) {
    if (buf.length > MAX_BYTES) throw new StoreError(413, `a ${plain ? "text" : "Markdown"} file can be up to 5 MB`);
    if (buf.subarray(0, 5).toString("latin1") === "%PDF-") throw new StoreError(400, "Can't read this file: it isn't text but a PDF, whatever its name says. Open it and copy its words into a doc");
    const text = decodeText(buf).replace(/^\ufeff/, "").replace(/\r\n?/g, "\n");
    const odd = (text.match(/[\x00-\x08\x0e-\x1f\ufffd]/g) || []).length;
    if (text.includes("\0") || odd > 3 + text.length / 100) throw new StoreError(400, "Can't read this file: it isn't text");
    // A plain text file: its words as they are, a paragraph per gap between lines, nothing in it read as a mark.
    let blocks = plain ? text.split(/\n[ \t]*\n+/).map((t) => t.replace(/\s+$/, "")).filter((t) => t.trim()).map((t) => ({ type: "p", inl: [{ text: t }], attrs: {}, indent: 0 })) : parseDoc(text);
    const { title: called, blocks: rest, beside: pics } = titled(blocks, { title, file });
    const more = pics.length - 5;
    const a = store.create({ type: "doc", title: called });
    try {
      const md = serializeDoc(rest);
      if (md.trim()) docs.writeTab(a.id, null, md, author ? { author } : {});
    } catch (e) {
      try { store.unmake(a.id); } catch {}
      throw e;
    }
    return {
      id: a.id, words: wordCount(rest).words, notes: [outsideLine(hostsIn(text)), lettersLost(buf, text) ? `${LOST.replace("CSV UTF-8", "UTF-8")}.` : null].filter(Boolean), made: [a.id],
      skipped: pics.length ? [`${pics.length === 1 ? "A picture is" : `${pics.length} pictures are`} named in the file but didn't come with it: ${pics.slice(0, 5).join(", ")}${more > 0 ? ` and ${more} more` : ""}. Add ${pics.length === 1 ? "it" : "them"} by hand.`] : [],
    };
  }
  return { bring };
}
