// OpenRender dashboards: a change made by hand as a change to the text of the page's file, the ids around it left as they
// are. No DOM, no Node.
//
//   partAt(text, id) -> {at, end, tag, name} or null     the element with that id, not one a script writes
//   isWide(tag), widened(tag, on), sized(tag, width)     a card across the whole row, or so many columns: its opening tag
//   lastPart(text) -> where the page's last chart or figure ends (one that can be shown elsewhere), else its last part, or -1
//   without(text, id) -> {text} or null                  a part deleted. One a script fills by its id stays in the file, out of
//                                                        sight: gone, that script would stop there, and the figures it
//                                                        fills after it would stay empty
//   withFilter(text, f, col, {esc}) -> {text, own}       the first filter on a page that has none: what read every row reads
//                                                        the rows it lets through. own: how many calcs still read the
//                                                        source itself, and so count every row
//   handPlan(text), firstFilter(text)                    what the page is made of; f above is what firstFilter gives

// a tag with its attributes: a > in quotes is part of a value
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`;
const idOf = (tag) => { for (const m of tag.matchAll(/\s([^\s=>"']+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/g)) if (m[1].toLowerCase() === "id") return m[2] ?? m[3] ?? m[4]; return null; };
export const inScript = (text, i) => { const a = text.lastIndexOf("<script", i), b = text.lastIndexOf("</script", i); return a > b; };

export function partAt(text, id) {
  if (!/^[\w-]+$/.test(id || "")) return null;
  const open = new RegExp(`<([a-zA-Z][\\w-]*)(?=[\\s>/])${ATTRS}>`, "g");
  let m;
  while ((m = open.exec(text)) && (idOf(m[0]) !== id || inScript(text, m.index)));
  if (!m) return null;
  const name = m[1].toLowerCase();
  if (/^(script|style|html|body|head)$/.test(name)) return null;
  const tags = new RegExp(`<${name}(?=[\\s>/])${ATTRS}>|</${name}\\s*>`, "gi");
  tags.lastIndex = m.index;
  let depth = 0, x;
  while ((x = tags.exec(text))) { if (x[0][1] === "/") { if (--depth === 0) return { at: m.index, end: tags.lastIndex, tag: m[0], name }; } else depth++; }
  return null;
}
// a card's width in the grid, in its opening tag: "" (its own place), "grid-column:span 2", or WIDE, across the whole row.
// The style it has goes on, in whichever quotes it is written; the width it had goes, or the later of two would hold.
export const WIDE = "grid-column:1/-1";
export const isWide = (tag) => /[;"'\s]grid-column\s*:\s*1\s*\/\s*-1/i.test(tag);
const STYLE = /^(<[\w-]+(?:\s+(?!style\s*=)[^\s=>"']+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*)(\s+style\s*=\s*(["']))/i;
export function sized(tag, width) {
  const st = STYLE.exec(tag);
  if (!st) return width ? tag.replace(/\s*\/?>$/, ` style="${width}">`) : tag;
  const from = st[0].length, to = tag.indexOf(st[3], from), rest = tag.slice(from, to).split(";").filter((x) => !/^\s*grid-column\s*:/i.test(x)).join(";").trim();
  if (!width && !rest) return st[1] + tag.slice(to + 1);
  return st[0] + [width, rest].filter(Boolean).join(";") + tag.slice(to);
}
export const widened = (tag, on) => sized(tag, on ? WIDE : "");
// a part with the line break after it
export const cutOf = (text, p) => ({ at: p.at, end: text[p.end] === "\n" ? p.end + 1 : p.end });

const GONE = '<div hidden style="display:none" data-deleted>';
const goneAt = (text, i) => { const a = text.lastIndexOf(GONE, i); return a >= 0 && (partEnd(text, a) ?? 0) > i; };
function partEnd(text, at) {
  const tags = new RegExp(`<div(?=[\\s>/])${ATTRS}>|</div\\s*>`, "gi");
  tags.lastIndex = at;
  let depth = 0, x;
  while ((x = tags.exec(text))) { if (x[0][1] === "/") { if (--depth === 0) return tags.lastIndex; } else depth++; }
  return null;
}
export function lastPart(text) {
  const ids = [...text.matchAll(new RegExp(`<section(?=[\\s>/])${ATTRS}>`, "g"))].filter((m) => idOf(m[0]) && !inScript(text, m.index) && !goneAt(text, m.index));
  const last = [...ids].reverse().find((m) => /\sdata-embeddable\b/.test(m[0])) || ids.at(-1);
  return (last && partAt(text, idOf(last[0]))?.end) ?? -1;
}

const scripts = (text) => [...text.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]).join("\n");
// whether a script looks one of these ids up itself. The page's own way of drawing a part goes by data-draw, and just
// doesn't draw one that isn't there.
function reachedFor(text, ids) {
  const js = scripts(text);
  return ids.some((id) => {
    if (new RegExp(`#${id}(?![\\w-])`).test(js)) return true;
    for (const m of js.matchAll(new RegExp(`(["'\`])${id}\\1`, "g"))) if (!/(?:dash\.\w+\(|inputs:\s*\[[^\]]*|\(el,\s*)$/.test(js.slice(Math.max(0, m.index - 200), m.index))) return true;
    return false;
  });
}

export function without(text, id) {
  const p = partAt(text, id);
  if (!p) return null;
  const cut = cutOf(text, p), piece = text.slice(p.at, p.end);
  let out = text.slice(0, cut.at) + text.slice(cut.end);
  // one added by hand takes its lines in the script along
  if (/^hand\d+$/.test(id)) {
    const mine = new RegExp(`^\\s*dash\\.(calc|draw)\\("${id}(_\\w+)?"`), lines = out.split("\n"), kept = [];
    for (let i = 0; i < lines.length; i++) {
      if (!mine.test(lines[i])) { kept.push(lines[i]); continue; }
      // a calc goes on to its fn: line
      if (/^\s*dash\.calc\(/.test(lines[i]) && /^\s*fn:/.test(lines[i + 1] || "")) i++;
    }
    return { text: kept.join("\n") };
  }
  const ids = [...piece.matchAll(new RegExp(`<[a-zA-Z][\\w-]*(?=[\\s>/])${ATTRS}>`, "g"))].map((m) => idOf(m[0])).filter((x) => x && /^[\w-]+$/.test(x));
  if (reachedFor(text, ids)) out = `${text.slice(0, p.at)}${GONE}${piece}</div>${text.slice(p.end)}`;
  return { text: out };
}

export function withFilter(text, f, col, { esc }) {
  const R = f.plan.rowsId, shown = R.replace(/_rows$/, "_shown");
  text = text.slice(0, f.head.index + f.head[0].length) + `<div class="filters" id="filters" role="group" aria-label="Filters">\n<label>${esc(col)} <select data-draw="pick1" aria-label="${esc(col)}"></select></label>\n</div>\n` + text.slice(f.head.index + f.head[0].length);
  // what read every row reads the rows the filter lets through, however it names them (an agent's own calc: inputs of
  // two, dash.data(…), a name kept first); the count at the top and the calc of the rows itself keep every row
  const every = (all, i) => /(?:countedNote\(el, |dash\.calc\()$/.test(all.slice(Math.max(0, i - 20), i)) || (/data-source=$/.test(all.slice(0, i)) && /id="counted"/.test(all.slice(all.lastIndexOf("<", i), i)));
  text = text.replace(new RegExp(`(["'\`])${R}\\1`, "g"), (m, q, i, all) => (every(all, i) ? m : `${q}${shown}${q}`));
  const c = new RegExp(`dash\\.calc\\("${R}", [^\\n]*\\n[^\\n]*\\n`).exec(text), cut = c.index + c[0].length;
  text = text.slice(0, cut) + `dash.calc("${shown}", {inputs: ["${R}"], title: "As filtered", description: "The rows the filters at the top let through.",\n  fn: (rows) => picked(rows, ${JSON.stringify({ pick1: col })})});\n` + text.slice(cut);
  const end = text.lastIndexOf("</script>");
  text = text.slice(0, end) + `dash.draw("pick1", (el) => choices(el, "${R}", ${JSON.stringify(col)}, "pick1"));\n` + text.slice(end);
  // the ones that read the source itself, past the page's own reading of it
  const js = scripts(text).replace(c[0], ""), raw = [...js.matchAll(new RegExp(`(["'\`])${f.plan.raw}\\1`, "g"))].filter((m) => /(?:inputs:\s*\[[^\]]*|dash\.data\(\s*|\(el,\s*)$/.test(js.slice(Math.max(0, m.index - 200), m.index)));
  return { text, own: raw.length };
}

// What a page made from a sheet is made of (kept(): cols, words; their units; the label and time its figures go by), or null
// for a page written another way.
export function handPlan(text) {
  const counted = /dash\.draw\("counted", \(el\) => countedNote\(el, "([\w]+)"/.exec(text), rowsId = counted?.[1];
  if (!rowsId) return null;
  const keep = new RegExp(`dash\\.calc\\("${rowsId}", \\{inputs: \\["([\\w]+)"\\][^\\n]*\\n\\s*fn: \\(rows\\) => kept\\(rows, \\{ \\.\\.\\.(\\{[^\\n]*?\\}), other:`).exec(text);
  let K = null;
  try { K = keep && JSON.parse(keep[2]); } catch {}
  if (!K || !Array.isArray(K.cols) || !Array.isArray(K.words)) return null;
  const shown = rowsId.replace(/_rows$/, "_shown"), src = text.includes(`dash.calc("${shown}"`) ? shown : rowsId;
  const units = {};
  try { for (const c of JSON.parse(new RegExp(`rowsInto\\(el, "${src}", (\\[[^\\n]*?\\]), \\[`).exec(text)?.[1] || "[]")) if (c?.field) units[c.field] = c; } catch {}
  const fig = /\.map\(\(m\) => headline\(rows, ("[^"\n]*"|null), m, ("[^"\n]*"|null|undefined)\)\)/.exec(text);
  let figs = [];
  try { figs = JSON.parse(/dash\.calc\("figures"[^\n]*\n\s*fn: \(rows\) => (\[[^\n]*?\])\.map\(\(m\) => headline/.exec(text)?.[1] || "[]"); } catch {}
  const label = fig ? JSON.parse(fig[1] === "undefined" ? "null" : fig[1]) : K.words[0] || null, time = fig && fig[2] !== "undefined" ? JSON.parse(fig[2]) : null;
  return { rowsId, raw: keep[1], src, words: K.words, nums: K.cols.filter((c) => !K.words.includes(c)), units, label, time, figs };
}

// A page made without a filter: what adding the first one needs, and the word columns it can go by. null when the page has
// one, or was written another way.
export function firstFilter(text) {
  if (/picked\(rows, \{/.test(text)) return null;
  const plan = handPlan(text);
  if (!plan || plan.src !== plan.rowsId) return null;
  const head = /<p class="note" id="counted"[^>]*><\/p>\n?/.exec(text) || /<h1\b[^>]*>[^\n]*<\/h1>\n?/.exec(text);
  const calc = new RegExp(`dash\\.calc\\("${plan.rowsId}", [^\\n]*\\n[^\\n]*\\n`).exec(text);
  if (!head || !calc) return null;
  return { fresh: true, plan, head, calc, left: plan.words };
}
