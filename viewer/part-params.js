// The parameters of a 3D part in its own code: where each one's value stands, so a change made beside the part goes into the
// text and nothing else of it moves. No dependencies; the server and the page can both use it.
//
//   setParam(text, name, value) -> {text, was} or null when that value isn't a plain one written there (it is worked out)
//   the code has  export const params = { width: 60, wall: { value: 2, min: 1, max: 6 } }  (or defaultParams, as replicad's
//   examples call it)

// Past a string, a template, a comment or a regex-free run of code from i: the place after it.
function skip(t, i) {
  const c = t[i];
  if (c === '"' || c === "'" || c === "`") {
    for (i++; i < t.length && t[i] !== c; i++) if (t[i] === "\\") i++;
    return i + 1;
  }
  if (c === "/" && t[i + 1] === "/") { const e = t.indexOf("\n", i); return e < 0 ? t.length : e; }
  if (c === "/" && t[i + 1] === "*") { const e = t.indexOf("*/", i + 2); return e < 0 ? t.length : e + 2; }
  return i + 1;
}
// The entries of an object literal that opens at i: [{key, from, to}], from and to around the value as written.
function entries(t, i) {
  const out = [];
  let key = null, depth = 0, from = -1, last = -1;
  const end = () => { if (key != null && from >= 0) out.push({ key, from, to: last + 1 }); key = null; from = -1; };
  for (i++; i < t.length;) {
    const c = t[i];
    if (/\s/.test(c)) { i++; continue; }
    if (c === "/" && /[/*]/.test(t[i + 1] || "")) { i = skip(t, i); continue; }
    if (!depth && (c === "}" || c === ",")) { end(); if (c === "}") return { out, end: i }; i++; continue; }
    if (key == null && !depth) {
      const m = /^(?:([A-Za-z_$][\w$]*)|"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)')\s*:/.exec(t.slice(i, i + 200));
      if (m) { key = m[1] ?? m[2] ?? m[3]; i += m[0].length; continue; }
      key = ""; from = i; last = i;       // a spread, a getter: something that isn't "name: value"
    }
    if (from < 0) from = i;
    if ("{[(".includes(c)) depth++; else if ("}])".includes(c)) depth--;
    const n = skip(t, i);
    last = n - 1; i = n;
  }
  return null;
}
// The text with blanks for its comments and strings, so what is only written in one isn't taken for code.
function bare(t) {
  let out = "";
  for (let i = 0; i < t.length;) {
    const n = skip(t, i), one = n === i + 1 && !/["'`]/.test(t[i]);
    out += one ? t[i] : " ".repeat(Math.min(n, t.length) - i);
    i = n;
  }
  return out;
}
const PLAIN = /^(?:-?\s*(?:\d[\d_]*\.?\d*|\.\d+)(?:[eE][-+]?\d+)?|true|false|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\$]|\\.)*`)$/;
const valueOf = (s) => (/^(true|false)$/.test(s) ? s === "true" : /^["'`]/.test(s) ? s.slice(1, -1).replace(/\\(.)/g, "$1") : Number(s.replace(/[\s_]/g, "")));

export function setParam(text, name, value) {
  const t = String(text);
  for (const m of bare(t).matchAll(/\b(?:params|defaultParams)\s*(?::[^=\n]{0,200})?=\s*(?=\{)/g)) {
    const all = entries(t, m.index + m[0].length), one = all?.out.find((e) => e.key === name);
    if (!one) continue;
    let { from, to } = one;
    if (t[from] === "{") {
      const own = entries(t, from)?.out, v = own?.find((e) => e.key === "value") || own?.find((e) => e.key === "default") || own?.find((e) => e.key === "initial");
      if (!v) return null;
      ({ from, to } = v);
    }
    const was = t.slice(from, to);
    if (!PLAIN.test(was)) return null;
    const is = valueOf(was);
    if (typeof is !== typeof value || (typeof value === "number" && !Number.isFinite(value))) return null;
    return { text: t.slice(0, from) + (typeof value === "string" ? JSON.stringify(value) : String(value)) + t.slice(to), was: is };
  }
  return null;
}
