// Find and replace in a slide's words: only in what the slide shows (text between tags, in its body, not in a script,
// a style or an attribute), as find matches them: any case. Pure, for the page and its tests.
//
// replaceWords(html, q, w, {only?}) -> {html, n}: every match, or only the only-th (from 0) in the slide's order.
// countWords(html, q) -> how many matches replaceWords sees.
// replaceText(text, q, w, {only?}) -> {text, n}: the same in plain words (notes).

import { readText } from "./slide-units.js";

// the raw text cut into what it shows: a sign written as a code (&eacute;, &#8364;) is one piece that shows one letter
const pieces = (raw) => (raw.match(/&(?:#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);|[\s\S]/gi) || []).map((r) => ({ r, t: r.length > 1 ? readText(r) : r }));
const encode = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/\u00a0/g, "&nbsp;");
const pattern = (q) => new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");

export function replaceText(text, q, w, { only = null, seen = { k: 0 } } = {}) {
  if (!q) return { text, n: 0 };
  let n = 0;
  const out = String(text).replace(pattern(q), (m) => {
    const k = seen.k++;
    if (only != null && k !== only) return m;
    n++;
    return w;
  });
  return { text: out, n };
}

export function replaceWords(html, q, w, { only = null } = {}) {
  if (!q) return { html, n: 0 };
  const src = String(html);
  const b = src.search(/<body[\s>]/i), start = b < 0 ? 0 : src.indexOf(">", b) + 1;
  const seen = { k: 0 };
  let n = 0, out = src.slice(0, start), i = start, skip = null;
  const tag = /<!--[\s\S]*?-->|<[^>]*>/g;
  tag.lastIndex = start;
  for (let m; (m = tag.exec(src)); ) {
    out += words(src.slice(i, m.index));
    const t = m[0], name = /^<\/?\s*([a-z0-9-]+)/i.exec(t)?.[1]?.toLowerCase();
    // (not in a script, a style, or a chart's drawing: its words come from its numbers, as find leaves them)
    if (!skip && (name === "script" || name === "style" || name === "svg") && t[1] !== "/" && !t.endsWith("/>")) skip = name;
    else if (skip && t[1] === "/" && name === skip) skip = null;
    out += t;
    i = m.index + t.length;
  }
  out += words(src.slice(i));
  return { html: out, n };

  // only the letters that match change; every other piece stays as it was written (its codes too)
  function words(seg) {
    if (!seg || skip || !/\S/.test(seg)) return seg;
    const ps = pieces(seg), at = [];
    let plain = "";
    ps.forEach((p, k) => { for (let c = 0; c < p.t.length; c++) at.push(k); plain += p.t; });
    let out = "", from = 0, last = 0;
    const re = pattern(q);
    for (let m; (m = re.exec(plain)); ) {
      if (!m[0].length) { re.lastIndex++; continue; }
      const k = seen.k++;
      if (only != null && k !== only) continue;
      // the pieces the match covers, whole
      const a = at[m.index], b = at[m.index + m[0].length - 1];
      if (a < last) continue;
      out += ps.slice(from, a).map((p) => p.r).join("") + encode(w);
      from = b + 1; last = b + 1; n++;
    }
    if (from === 0 && !out) return seg;
    return out + ps.slice(from).map((p) => p.r).join("");
  }
}

export const countWords = (html, q) => replaceWords(html, q, "", {}).n;
