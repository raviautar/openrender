// OpenRender: words on a Markdown file's page, and the same words in the file. Someone picks "the first bed" on the page and
// the file says `the **first** bed`: a comment keeps the words as the file has them (an agent looks for them there), and
// the page marks them where it shows them. No page here, so a test runs it in Node.
//
//   align(raw, shown)      raw: a block as the file has it; shown: its words as the page shows them. -> for each letter of
//                          shown where it is in raw (-1 for a space), or null when the two don't go together
//   inFile(raw, shown, a, b)   the letters a to b of shown -> [from, to] in raw, or null
//   onPage(raw, shown, from, to)   the piece from to to of raw -> [a, b] of shown, or null when it shows nothing
//   sentences(shown)       its sentences: [[a, b]]; a line of the file that just goes on doesn't end one
//   said(raw)              a piece of the file as a person reads it: no stars, no brackets, no list marks; a line stays a line

import { parseInline, readText } from "./doc-md.js";

// What a line starts with that the page doesn't show: a list's mark and its box, a heading's, a quote's.
const LEAD = /^[ \t]*(?:(?:[-*+]|\d{1,9}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?|#{1,6}[ \t]+|(?:>[ \t]?)+)+/;
const FENCE = /^[ \t]*(?:(`{3,})[^`\n]*|(~{3,})[^\n]*)\n/;
const MARK = /[\s*_~`[\]()#>|\\{}=^$:+<!-]/;
// Whole pieces the page shows as something else, or not at all.
const PICTURE = /^!\[[^\]\n]*\]\([^)\n]*\)/, TARGET = /^\](?:\([^)\n]*\)|\[[^\]\n]*\])/, TAG = /^<(?:\/?[a-z][^>\n]*|!--[^]*?--)>/i, AUTO = /^<(?:[a-z][a-z\d+.-]*:|[^\s<>@]+@)/i, ENTITY = /^&(?:#\d{1,7}|#x[\da-f]{1,6}|[a-z][a-z\d]{1,30});/i;

export function align(raw, shown) {
  const out = new Array(shown.length).fill(-1);
  // Code, a fence or in a line, is shown letter for letter: from i to end, then on at after.
  let i = 0, end = -1, after = 0;
  const line = () => {
    i += LEAD.exec(raw.slice(i, i + 200))?.[0].length ?? 0;
    const m = FENCE.exec(raw.slice(i, i + 1000)), mark = m && (m[1] || m[2]);
    if (!m) return;
    i += m[0].length;
    const close = new RegExp(`(?:^|\\n)[ \\t>]*${mark[0]}{${mark.length},}[ \\t]*(?=\\n|$)`).exec(raw.slice(i));
    [end, after] = close ? [i + close.index, i + close.index + close[0].length] : [raw.length, raw.length];
  };
  const inLine = () => {
    const rest = raw.slice(i, i + 3000).split(/\n[ \t]*\n/)[0], n = /^`+/.exec(rest)[0].length;
    for (const m of rest.slice(n).matchAll(/`+/g)) if (m[0].length === n) { i += n; end = i + m.index; after = end + n; return true; }
    return false;
  };
  line();
  for (let j = 0; j < shown.length; j++) {
    const c = shown[j];
    if (/\s/.test(c)) continue;
    for (;;) {
      if (i >= raw.length) return null;
      const r = raw[i];
      let m;
      if (end >= 0) {
        if (i >= end) { i = after; end = -1; }
        else if (r === c) { out[j] = i++; break; }
        else if (/[\s>]/.test(r)) i++;
        else return null;
        continue;
      }
      if (r === "`" && inLine()) continue;
      if (r === "!" && (m = PICTURE.exec(raw.slice(i, i + 2000)))) { i += m[0].length; continue; }
      if (r === "]" && (m = TARGET.exec(raw.slice(i, i + 3000)))) { i += m[0].length; continue; }
      if (r === "<" && !AUTO.test(raw.slice(i, i + 200)) && (m = TAG.exec(raw.slice(i, i + 3000)))) { i += m[0].length; continue; }
      if (r === "&" && (m = ENTITY.exec(raw.slice(i, i + 40)))) { out[j] = i; i += m[0].length; break; }
      if (r === "\\" && raw[i + 1] === c) { out[j] = i + 1; i += 2; break; }
      if (r === c) { out[j] = i++; break; }
      if (r === "\n") { i++; line(); continue; }
      if (!MARK.test(r)) return null;
      i++;
    }
  }
  return out;
}

// (Half a bold word picked leaves its stars on one side: those go too.)
export const said = (raw) => String(raw ?? "").split("\n").map((l) => readText(parseInline(l.replace(LEAD, ""))).replace(/\*\*|__|`/g, "")).join("\n");

export function inFile(raw, shown, a, b) {
  const at = align(raw, shown);
  if (!at) return null;
  let from = -1, to = -1;
  for (let j = Math.max(0, a); j < Math.min(b, shown.length); j++) if (at[j] >= 0) { if (from < 0) from = at[j]; to = at[j] + 1; }
  return from < 0 ? null : [from, to];
}

export function onPage(raw, shown, from, to) {
  const at = align(raw, shown);
  if (!at) return null;
  let a = -1, b = -1;
  for (let j = 0; j < shown.length; j++) if (at[j] >= from && at[j] < to) { if (a < 0) a = j; b = j + 1; }
  return a < 0 ? null : [a, b];
}

const cutter = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter(undefined, { granularity: "sentence" }) : null;
export function sentences(shown) {
  const flat = shown.replace(/\s/g, " "), out = [];
  const put = (a, b) => { while (a < b && flat[a] === " ") a++; while (b > a && flat[b - 1] === " ") b--; if (b > a) out.push([a, b]); };
  if (cutter) for (const { index, segment } of cutter.segment(flat)) put(index, index + segment.length);
  else { let a = 0; for (const m of flat.matchAll(/[.!?…]+["'”’)\]]*\s+|[。！？]+/g)) { put(a, m.index + m[0].length); a = m.index + m[0].length; } put(a, flat.length); }
  return out;
}
