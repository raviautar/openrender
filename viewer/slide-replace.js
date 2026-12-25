// Find and replace in a slide's words: only in what the slide shows (text between tags, in its body, not in a script,
// a style or an attribute), as find matches them: any case. Pure, for the page and its tests.
//
// replaceWords(html, q, w, {only?}) -> {html, n}: every match, or only the only-th (from 0) in the slide's order.
// countWords(html, q) -> how many matches replaceWords sees.
// replaceText(text, q, w, {only?}) -> {text, n}: the same in plain words (notes).

const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === "#") { const c = e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return Number.isFinite(c) && c > 0 && c < 0x110000 ? String.fromCodePoint(c) : m; }
  return NAMED[e.toLowerCase()] ?? m;
});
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
    if (!skip && (name === "script" || name === "style") && t[1] !== "/") skip = name;
    else if (skip && t[1] === "/" && name === skip) skip = null;
    out += t;
    i = m.index + t.length;
  }
  out += words(src.slice(i));
  return { html: out, n };

  function words(seg) {
    if (!seg || skip || !/\S/.test(seg)) return seg;
    const plain = seg.includes("&") ? decode(seg) : seg;
    const r = replaceText(plain, q, w, { only, seen });
    if (!r.n) return seg;
    n += r.n;
    return encode(r.text);
  }
}

export const countWords = (html, q) => replaceWords(html, q, "", {}).n;
