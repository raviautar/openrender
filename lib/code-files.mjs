// OpenRender code renders on disk: a web page, a React component, an SVG, a Mermaid diagram or a code file. This part
// is kept apart so the store can use it; lib/code.mjs has the rest. No dependencies.
//
//   project/code.json       {v: 1, kind, language, file}
//   project/<file>          the text itself: page.html, component.jsx, image.svg, diagram.mermaid or code.<ext>

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { cardLines } from "./doc-files.mjs";
import { KINDS, STARTER, fileOf, kindOf } from "../viewer/code-kinds.js";
import { languageOf } from "../viewer/code-langs.js";

export const CODE_INDEX = "project/code.json";
const FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9_-]{0,40}\.[A-Za-z0-9]{1,16}$/;

export const hashOf = (text) => crypto.createHash("sha256").update(text).digest("hex").slice(0, 16);

// {kind, language, file} as kept, whatever the file holds: an unknown kind reads as a code file.
export function normalizeCode(j) {
  const kind = kindOf(j?.kind) || "code";
  let language = KINDS[kind].language;
  if (kind === "code") language = languageOf(j?.language)?.id || "text";
  if (kind === "react" && /^(tsx|typescript)$/.test(j?.language)) language = "tsx";
  const file = typeof j?.file === "string" && FILE_NAME.test(j.file) && !/^code\.json$/i.test(j.file) ? j.file : fileOf(kind, language);
  return { v: 1, kind, language, file };
}
export const codeJson = (kind, language) => normalizeCode({ kind, language });
export const indexText = (c) => JSON.stringify({ v: 1, kind: c.kind, language: c.language, file: c.file }, null, 2) + "\n";

export function readCodeMeta(dir) {
  let j = null;
  try { j = JSON.parse(fs.readFileSync(path.join(dir, CODE_INDEX), "utf8")); } catch {}
  return normalizeCode(j);
}
export function readCodeFile(dir) {
  const c = readCodeMeta(dir);
  let text = "";
  try { text = fs.readFileSync(path.join(dir, "project", c.file), "utf8"); } catch {}
  return { ...c, text, hash: hashOf(text) };
}

export function writeNewCode(dir, { kind, language } = {}) {
  const c = codeJson(kind || "html", language);
  fs.mkdirSync(path.join(dir, "project"), { recursive: true });
  fs.writeFileSync(path.join(dir, "project", c.file), STARTER[c.kind]);
  fs.writeFileSync(path.join(dir, CODE_INDEX), indexText(c));
}

// Changes when the text or its kind does: the card's preview and picture are kept by it.
export function codeKey(dir) {
  const c = readCodeMeta(dir);
  try {
    const st = fs.statSync(path.join(dir, "project", c.file));
    return `${c.kind}:${c.language}:${st.mtimeMs}:${st.size}`;
  } catch { return `${c.kind}:${c.language}:none`; }
}
// The first lines, for a card without a picture. A Markdown file's card is its page, as its Preview shows it: page {title: its
// first heading, lines}.
export function codePreview(dir) {
  const c = readCodeMeta(dir);
  let head = "";
  try {
    const fd = fs.openSync(path.join(dir, "project", c.file), "r");
    try { const b = Buffer.alloc(6000); head = b.toString("utf8", 0, fs.readSync(fd, b, 0, b.length, 0)); } finally { fs.closeSync(fd); }
  } catch {}
  const page = () => { const lines = cardLines(head), h = lines[0]?.k === "h1" ? lines.shift().t : ""; return h || lines.length ? { page: { title: h, lines } } : {}; };
  return { code: { kind: c.kind, language: c.language, lines: head.split("\n").slice(0, 26).map((l) => l.slice(0, 90)) }, ...(c.kind === "code" && c.language === "markdown" ? page() : {}) };
}
