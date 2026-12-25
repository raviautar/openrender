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
// The variables of given's own :root in their place in cur's (a :root in an @media stays where it is: it is for then only),
// imports first, other rules at the end. A font file of Google's that no style names any more is left out.
export function themeWith(cur, given) {
  const imports = [], vars = [], own = [], rest = [], out = cssPieces(cur), said = (x) => bare(x).trim();
  for (const x of cssPieces(bare(given)).map((x) => x.trim()).filter(Boolean)) {
    const root = /^:root\s*\{([\s\S]*)\}$/.exec(x);
    if (/^@import\b/i.test(x)) { if (!cur.includes(x)) imports.push(/;$/.test(x) ? x : `${x};`); } else if (!root) rest.push(x);
    else for (const d of cssPieces(root[1])) { const v = /^\s*(--[\w-]+)\s*:([\s\S]*?);?\s*$/.exec(d); if (v) vars.push([v[1], v[2].trim()]); else if (d.trim()) own.push(d.trim()); }
  }
  if (own.length) rest.unshift(`:root { ${own.join(" ")} }`);
  let at = out.findIndex((x) => !/^@(import|charset)\b/i.test(said(x)));
  if (at < 0) at = out.length;
  let r = out.findIndex((x) => /^:root\s*\{[\s\S]*\}$/.test(said(x)));
  if (vars.length && r < 0) { out.splice(at, 0, `${at ? "\n" : ""}:root {\n}${/^\s*\n/.test(out[at] || "") ? "" : "\n"}`); r = at; }
  if (vars.length) {
    const before = lead(out[r]), [, open, inside, shut] = /^(:root\s*\{)([\s\S]*)(\}\s*)$/.exec(out[r].slice(before.length)), body = cssPieces(inside), more = [];
    for (const [name, value] of vars) {
      const k = body.findLastIndex((d) => said(d).startsWith(name) && /^\s*:/.test(said(d).slice(name.length))), m = more.findIndex((x) => x[0] === name);
      if (k >= 0) body[k] = `${lead(body[k])}${name}: ${value};${/;$/.test(body[k]) ? "" : /\s*$/.exec(body[k])[0]}`;
      else if (m >= 0) more[m][1] = value; else more.push([name, value]);
    }
    let text = body.join("");
    if (more.length) text = `${text.trimEnd()}${/(^|;)$/.test(said(text)) ? "" : ";"}\n${more.map(([name, value]) => `  ${name}: ${value};\n`).join("")}`;
    out[r] = `${before}${open}${text}${shut}`;
  }
  if (imports.length) { const x = out[at] || ""; out[at] = `${lead(x)}${imports.join("\n")}\n${x.slice(lead(x).length)}`; }
  let css = out.join("");
  if (rest.length) css = `${css.trimEnd()}\n\n${rest.join("\n")}\n`;
  const words = css.replace(IMPORT, "").toLowerCase();
  return css.replace(IMPORT, (x) => { const names = /fonts\.googleapis\.com/.test(x) && !imports.includes(x.trim()) ? [...x.matchAll(/family=([^:&"')]+)/g)].map((m) => decodeURIComponent(m[1].replace(/\+/g, " ")).toLowerCase()) : []; return names.length && !names.some((n) => words.includes(n)) ? "" : x; });
}
