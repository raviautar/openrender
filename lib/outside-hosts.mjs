// The other addresses a design's files or a doc load from as they open (scripts, styles, fonts, pictures, frames, a
// meta refresh), by host, so an import can say where they are. Links to click are no load and aren't named.
//
//   hostsIn(text) -> Set of hosts           (HTML, CSS or Markdown; text up to 2 MB is read)
//   outsideLine(hosts) -> a sentence or null

const HOST = /^(?:https?:)?\/\/([^/\s"'<>?#\\]+)/i;
const LOADS = [
  // a tag that loads what it names (not <a href>)
  /<(?:script|link|img|iframe|frame|source|video|audio|track|embed|object|image|use|input)\b[^>]*?\s(?:src|href|srcset|poster|data|xlink:href)\s*=\s*["']?\s*((?:https?:)?\/\/[^"'\s>]+)/gi,
  // srcset's later candidates
  /,\s*((?:https?:)?\/\/[^\s,"'>]+)\s+\d+(?:\.\d+)?[wx]/gi,
  // CSS
  /url\(\s*["']?\s*((?:https?:)?\/\/[^"')\s]+)/gi,
  /@import\s+["']\s*((?:https?:)?\/\/[^"']+)/gi,
  // a meta refresh
  /<meta\b[^>]*?http-equiv\s*=\s*["']?refresh[^>]*?content\s*=\s*["'][^"']*?url\s*=\s*['"]?((?:https?:)?\/\/[^"'\s>]+)/gi,
  // Markdown pictures
  /!\[[^\]]*\]\(\s*<?((?:https?:)?\/\/[^)\s>]+)/g,
];

export function hostsIn(text, into = new Set()) {
  const s = String(text || "").slice(0, 2 << 20);
  if (!/\/\//.test(s)) return into;
  for (const re of LOADS) for (const m of s.matchAll(re)) {
    const h = HOST.exec(m[1])?.[1]?.replace(/^[^@]*@/, "").replace(/:\d+$/, "").toLowerCase();
    if (h && /^[a-z0-9.-]+$|^\[[0-9a-f:.]+\]$/.test(h) && h.length <= 253) into.add(h);
  }
  return into;
}

export function outsideLine(hosts) {
  const all = [...hosts].sort();
  if (!all.length) return null;
  const some = all.slice(0, 5), more = all.length - some.length;
  return `As it opens it loads from ${all.length === 1 ? "another address" : "other addresses"}: ${some.join(", ")}${more ? ` and ${more} more` : ""}. Those load only while you're online.`;
}
