// A deck's theme.css, changed in part: what an agent gives (theme_css) put into the one that is there. No dependencies.

// CSS cut where a statement or a block ends, everything kept: ["@import ...;", "\n:root { ... }", ...]. Comments, strings,
// url(...) and what stands in brackets are whole, whatever signs they hold.
const TOKEN = /\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?|\burl\(\s*(?!["'\s])(?:\\[\s\S]|[^)\\])*\)?|[\s\S]/gi;
export function cssPieces(css) {
  const out = [];
  let now = "", deep = 0;
  for (const [t] of String(css).matchAll(TOKEN)) {
    now += t;
    if ("({[".includes(t)) deep++; else if (")}]".includes(t)) deep = Math.max(0, deep - 1);
    if (!deep && (t === ";" || t === "}")) { out.push(now); now = ""; }
  }
  return now ? [...out, now] : out;
}
const bare = (css) => String(css).replace(TOKEN, (t) => (t.startsWith("/*") ? "" : t));
const lead = (css) => /^(?:\s|\/\*[\s\S]*?\*\/)*/.exec(css)[0];
// What it says always: without what is only for the dark, for print or for a width (its @-blocks).
export const topCss = (css) => cssPieces(bare(css)).filter((x) => !/^\s*@/.test(x)).join("");

const IMPORT = /@import\s+(?:url\(\s*(?:"[^"]*"|'[^']*'|[^)]*)\s*\)|"[^"]*"|'[^']*')[^;]*;[ \t]*\n?/g;
const ROOT = /^(:root\s*\{)([\s\S]*)(\}\s*)$/;
const said = (x) => bare(x).trim();
const sets = (name) => (d) => said(d).startsWith(name) && /^\s*:/.test(said(d).slice(name.length));
const isOwn = (x) => /^:root\s*\{[\s\S]*\}$/.test(said(x)), forRoot = (x) => /^([^{@]*)\{/.exec(said(x))?.[1].split(",").some((s) => s.trim() === ":root");
const setIn = (x, name) => cssPieces(/\{([\s\S]*)\}\s*$/.exec(x)?.[1] || "").filter(sets(name));
// What a variable is for the whole page: the last :root that sets it says so.
export const rootValue = (css, name) => { const d = cssPieces(css).filter(forRoot).flatMap((x) => setIn(x, name)).at(-1); return d == null ? null : said(d).slice(name.length).replace(/^\s*:/, "").replace(/;$/, "").trim(); };
// name: value in a :root of its own (one piece of cssPieces): over the one that is there, or as its last.
function put(piece, name, value) {
  const before = lead(piece), [, open, inside, shut] = ROOT.exec(piece.slice(before.length)), body = cssPieces(inside), k = body.findLastIndex(sets(name));
  if (k >= 0) body[k] = `${lead(body[k])}${name}: ${value};${/;$/.test(body[k]) ? "" : /\s*$/.exec(body[k])[0]}`;
  const text = body.join("");
  return `${before}${open}${k >= 0 ? text : `${text.trimEnd()}${/(^|;)$/.test(said(text)) ? "" : ";"}\n  ${name}: ${value};\n`}${shut}`;
}
// The variables of given's own :root in their place in cur's (a :root in an @media stays where it is: it is for then only),
// imports first, other rules at the end. A variable goes where it counts: into the last :root that sets it, or into one
// after a rule for more than :root (":root, .light") that does.
// others: the words of the deck's other files, its slides too. A font file of Google's whose fonts only the variables
// changed here named, and none of those, is left out; without others nothing is, a slide may name it.
export function themeWith(cur, given, others = null) {
  const imports = [], vars = [], own = [], rest = [], out = cssPieces(cur);
  let named = "";
  for (const x of cssPieces(bare(given)).map((x) => x.trim()).filter(Boolean)) {
    const root = /^:root\s*\{([\s\S]*)\}$/.exec(x);
    if (/^@import\b/i.test(x)) { if (!cur.includes(x)) imports.push(/;$/.test(x) ? x : `${x};`); } else if (!root) rest.push(x);
    else for (const d of cssPieces(root[1])) { const v = /^\s*(--[\w-]+)\s*:([\s\S]*?);?\s*$/.exec(d); if (v) vars.push([v[1], v[2].trim()]); else if (d.trim()) own.push(d.trim()); }
  }
  if (own.length) rest.unshift(`:root { ${own.join(" ")} }`);
  // One never closed, at the end: a browser closes it there.
  if (/^:root\s*\{[^{}]*$/.test(said(out.at(-1) || ""))) out.push(`${out.pop()}}`);
  let at = out.findIndex((x) => !/^@(import|charset)\b/i.test(said(x)));
  if (at < 0) at = out.length;
  for (const [name, value] of vars) {
    const last = out.findLastIndex((x) => forRoot(x) && setIn(x, name).length);
    let r = last < 0 ? out.findIndex(isOwn) : isOwn(out[last]) ? last : out.findIndex((x, i) => i > last && isOwn(x));
    if (r < 0) out.splice(r = last < 0 ? at : last + 1, 0, last < 0 ? `${at ? "\n" : ""}:root {\n}${/^\s*\n/.test(out[at] || "") ? "" : "\n"}` : "\n:root {\n}");
    named += out.flatMap((x) => (forRoot(x) ? setIn(x, name) : [])).join("\n").toLowerCase();
    out[r] = put(out[r], name, value);
  }
  if (imports.length) { const x = out[at] || ""; out[at] = `${lead(x)}${imports.join("\n")}\n${x.slice(lead(x).length)}`; }
  let css = out.join("");
  if (rest.length) css = `${css.trimEnd()}\n\n${rest.join("\n")}\n`;
  if (others == null) return css;
  const words = `${css.replace(IMPORT, "")}\n${others}`.toLowerCase();
  return css.replace(IMPORT, (x) => { const names = /fonts\.googleapis\.com/.test(x) && !imports.includes(x.trim()) ? [...x.matchAll(/family=([^:&"')]+)/g)].map((m) => decodeURIComponent(m[1].replace(/\+/g, " ")).toLowerCase()) : []; return names.length && names.every((n) => named.includes(n) && !words.includes(n)) ? "" : x; });
}
