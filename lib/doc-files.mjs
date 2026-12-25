// OpenRender docs: the files of a new doc and the gallery's picture of one (lib/docs.mjs has the rest).
// Kept apart so the store can use them without importing the doc server.

import fs from "./files.mjs";
import path from "node:path";
import { parseDoc, readText } from "../viewer/doc-md.js";
import { isArt, readArt, artName, chartMarks } from "../viewer/doc-art.js";
import { withoutPending } from "../viewer/doc-pending.js";
import { writeAtomic } from "./atomic.mjs";

export const TAB_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,40}$/;

export function emptyDoc(title) {
  return { v: 1, title, tabs: [{ id: "t1", title: "Tab 1" }] };
}

export function writeNewDoc(dir, title) {
  writeAtomic(path.join(dir, "doc.json"), JSON.stringify(emptyDoc(title), null, 2) + "\n");
  writeAtomic(path.join(dir, "doc", "t1.md"), "");
}

// The files that decide a doc's picture, for knowing when it changed.
export function previewFiles(dir) {
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(dir, "doc.json"), "utf8")) || {}; } catch {}
  const tab = Array.isArray(meta.tabs) && meta.tabs[0]?.id && TAB_RE.test(meta.tabs[0].id) ? meta.tabs[0].id : "t1";
  return { meta, file: path.join(dir, "doc", `${tab}.md`) };
}

// The gallery's picture of a doc: the first blocks of the first tab, as kinds and words (not what is still to come).
export function docPreview(dir) {
  const { meta, file } = previewFiles(dir);
  let md = "";
  try { md = fs.readFileSync(file, "utf8").slice(0, 20000); } catch {}
  return { doc: true, title: meta.title || "", lines: cardLines(md, meta.title) };
}
// The first blocks of a Markdown text for a card, as kinds and words. title: the name the card has over them.
export function cardLines(md, title = "") {
  const lines = [];
  // A numbered item's number, counted per depth as the doc shows it: a list starts at its start (or 1) and any
  // other block ends it.
  let nums = [];
  for (const b of withoutPending(parseDoc(md))) {
    if (lines.length >= 14) break;
    // A first heading that repeats the title is the title: the card shows it once.
    if (!lines.length && b.type === "h1" && readText(b.inl || []).trim() === String(title || "").trim()) continue;
    const d = b.indent || 0;
    let num;
    if (b.type === "number") { nums = nums.slice(0, d + 1); num = nums[d] = nums[d] != null ? nums[d] + 1 : (b.start ?? 1); }
    else if (b.type === "bullet" || b.type === "check") nums = nums.slice(0, d);
    else nums = [];
    if (isArt(b)) {
      lines.push({ k: b.type, t: artName(b).slice(0, 120), ...(b.type === "chart" ? chartMarks(readArt(b)) : {}) });
      continue;
    }
    const t = b.type === "table" ? b.rows.slice(0, 4).map((r) => r.map(readText).join(" · ")).join(" / ")
      : b.type === "code" ? (b.text || "").split("\n").slice(0, 3).join(" ") : readText(b.inl || []);
    lines.push({ k: b.type, t: String(t || "").slice(0, 120), ...(b.checked ? { c: 1 } : {}), ...(b.indent ? { n: b.indent } : {}), ...(num ? { num } : {}) });
  }
  return lines;
}
