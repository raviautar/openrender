// OpenRender: a page's words without its tags, gone through once whatever is in it. The same as
//   html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, " ")   withoutParts(html, ["script", "style"])
//   html.replace(/<[^>]+>/g, " ")                            withoutTags(html)
// which look for the end anew from every tag that isn't closed: seconds for a page of 100 KB cut off in the wrong place,
// minutes for one of a megabyte, and on the hosted site others wait meanwhile.

export function withoutParts(html, names, by = " ") {
  const open = new RegExp(`<(${names.join("|")})\\b`, "gi"), none = new Set();
  let out = "", at = 0;
  for (let m; (m = open.exec(html));) {
    const name = m[1].toLowerCase();
    if (none.has(name)) continue;
    const end = new RegExp(`</${name}>`, "gi");
    end.lastIndex = open.lastIndex;
    if (!end.exec(html)) { none.add(name); continue; }      // (nor from any further on)
    out += html.slice(at, m.index) + by;
    at = open.lastIndex = end.lastIndex;
  }
  return out + html.slice(at);
}

export function withoutTags(html, by = " ") {
  let out = "", at = 0;
  for (let i = 0, a; (a = html.indexOf("<", i)) >= 0;) {
    if (html[a + 1] === ">") { i = a + 1; continue; }
    const b = html.indexOf(">", a + 1);
    if (b < 0) break;
    out += html.slice(at, a) + by;
    at = i = b + 1;
  }
  return out + html.slice(at);
}

// What is in the first element of that name (a pattern: "h[1-3]"), null without one that is closed: the first match of
// /<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]>/i. Where the first isn't closed, none after it is.
export function firstPart(html, name) {
  const open = new RegExp(`<(?:${name})\\b`, "i").exec(html), at = open ? html.indexOf(">", open.index) + 1 : 0;
  if (!at) return null;
  const end = new RegExp(`</(?:${name})\\s*>`, "gi");
  end.lastIndex = at;
  const e = end.exec(html);
  return e ? html.slice(at, e.index) : null;
}
