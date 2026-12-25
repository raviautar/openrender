// OpenRender MCP: the words of a picture an agent puts in (a logo's name as <text> in an SVG) go in as outlines of
// their typeface (lib/letters.mjs), and the answer says so: a picture loads no web font.

import { drawWords, hasWords } from "../lib/letters.mjs";

const PICTURE = /^assets\/.*\.svg$/i;
// files: {path: text or anything else}, under the paths the pictures lie at. Gives {files, lines}: the files to write and
// what to say. who and own: drawWords.
export async function wordsDrawn(files, { who, own } = {}) {
  const until = Date.now() + 12000, job = {}, out = { ...files }, drawn = new Map(), left = new Map(), add = (m, k, p) => (m.has(k) ? m.get(k).push(p) : m.set(k, [p]));
  for (const [p, v] of Object.entries(files)) {
    if (!PICTURE.test(p) || !hasWords(v)) continue;
    const r = await drawWords(v, { who, own, until, job });
    out[p] = r.svg;
    for (const d of r.drawn) add(drawn, `“${d.words}” in ${d.family} ${d.weight}${d.asked ? ` (it has no ${d.asked})` : ""}, ink from x ${d.box[0]} to ${d.box[2]} and y ${d.box[1]} to ${d.box[3]}`, p);
    for (const l of r.left) add(left, `${l.words ? `“${l.words}”` : "its words"} stay${l.words ? "s" : ""} text, for ${l.why}`, p);
  }
  const names = (ps) => (ps.length > 3 ? `${ps.slice(0, 3).join(", ")} and ${ps.length - 3} more` : ps.join(", ")), some = (m, n) => [...m].slice(0, n);
  const lines = [];
  if (drawn.size) lines.push(`Drawn as outlines, so they look the same in a picture, in print and on a sign (to change the words, write the file with <text> again): ${some(drawn, 8).map(([k, ps]) => `${names(ps)}: ${k}`).join("; ")}${drawn.size > 8 ? `; and ${drawn.size - 8} more` : ""}.`);
  for (const [k, ps] of some(left, 8)) lines.push(`${names(ps)}: ${k}. A picture loads no web font: they show in another letter. Name a family on Google Fonts, or put its .ttf in fonts/ first.`);
  return { files: out, lines };
}
