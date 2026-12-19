// OpenRender docs: the files of a new doc and the gallery's picture of one (lib/docs.mjs has the rest).
// Kept apart so the store can use them without importing the doc server.

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { parseDoc, readText } from "../viewer/doc-md.js";

export const TAB_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,40}$/;

function writeAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = path.join(path.dirname(file), `.oa-tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  fs.writeFileSync(tmp, data);
  fs.renameSync(tmp, file);
}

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

// The gallery's picture of a doc: the first blocks of the first tab, as kinds and words.
export function docPreview(dir) {
  const { meta, file } = previewFiles(dir);
  let md = "";
  try { md = fs.readFileSync(file, "utf8").slice(0, 20000); } catch {}
  const lines = [];
  for (const b of parseDoc(md)) {
    if (lines.length >= 14) break;
    const t = b.type === "table" ? b.rows.slice(0, 4).map((r) => r.map(readText).join(" · ")).join(" / ")
      : b.type === "code" ? (b.text || "").split("\n").slice(0, 3).join(" ") : readText(b.inl || []);
    lines.push({ k: b.type, t: String(t || "").slice(0, 120), ...(b.checked ? { c: 1 } : {}), ...(b.indent ? { n: b.indent } : {}) });
  }
  return { doc: true, title: meta.title || "", lines };
}
