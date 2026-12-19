// A doc as plain text: what it says, readable in any editor and in a message, with nothing of Markdown's marks. And a
// doc's links for outside OpenRender. No DOM.

import { readText, plainOf, prettyDate, LIST_TYPES, headings } from "./doc-md.js";
import { readArt, diagramKind } from "./doc-art.js";

const wide = (s) => Array.from(s).reduce((n, ch) => n + (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]|\p{Extended_Pictographic}/u.test(ch) ? 2 : 1), 0);

// Rows as columns that line up in a fixed-width font; a wide table keeps a tab between cells, for pasting into a sheet.
function table(rows, aligns = [], header = true) {
  const n = Math.max(0, ...rows.map((r) => r.length)), cells = rows.map((r) => Array.from({ length: n }, (_, k) => String(r[k] ?? "").replace(/\s*\n\s*/g, " ").trim()));
  const ws = Array.from({ length: n }, (_, k) => Math.max(...cells.map((r) => wide(r[k]))));
  if (ws.reduce((a, b) => a + b + 2, 0) > 120) return cells.map((r) => r.join("\t")).join("\n");
  const line = (r) => r.map((c, k) => (aligns[k] === "right" ? " ".repeat(ws[k] - wide(c)) + c : c + " ".repeat(ws[k] - wide(c)))).join("  ").trimEnd();
  const out = cells.map(line);
  if (header && out.length > 1) out.splice(1, 0, ws.map((w) => "-".repeat(w)).join("  "));
  return out.join("\n");
}

function runs(list, fn) {
  const atom = (r) => (r.atom === "date" ? prettyDate(r.value) : readText([r]));
  let out = "";
  for (let i = 0; i < (list || []).length;) {
    const r = list[i];
    if (r.atom) { out += r.atom === "fn" ? `[${fn.get(r.id) ?? r.id}]` : r.atom === "img" ? `[Image: ${r.alt || r.src}]` : atom(r); i++; continue; }
    if (!r.link) { out += r.text; i++; continue; }
    let j = i, words = "";
    while (j < list.length && list[j].link === r.link) { words += list[j].atom ? atom(list[j]) : list[j].text; j++; }
    // An address is said beside its words, unless the words are the address; one inside the doc has none to say.
    const bare = (s) => s.replace(/^(https?:\/\/|mailto:)/i, "").replace(/\/$/, "");
    out += /^#/.test(r.link) || bare(words.trim()) === bare(r.link) ? words : `${words} (${r.link.replace(/^mailto:/i, "")})`;
    i = j;
  }
  return out;
}

const alpha = (n) => String.fromCharCode(97 + ((n - 1) % 26));
export function plainText(title, blocks) {
  const fn = new Map(), count = [];
  for (const b of blocks) for (const r of b.inl || []) if (r.atom === "fn" && !fn.has(r.id)) fn.set(r.id, String(fn.size + 1));
  const out = title ? [title.trim(), "=".repeat(Math.min(72, wide(title.trim()) || 1)), ""] : [], notes = [];
  let was = null;
  const put = (text, pad, tight = false) => {
    if (out.length && out.at(-1) !== "" && !(tight && was?.tight)) out.push("");
    for (const l of String(text).split("\n")) out.push((l ? pad + l : "").trimEnd());
    was = { tight };
  };
  for (const b of blocks) {
    const lvl = b.indent || 0, pad = "  ".repeat(lvl), text = b.inl ? runs(b.inl, fn) : "";
    const item = LIST_TYPES.includes(b.type) || b.type === "toggle";
    if (!item && !lvl) count.length = 0;
    if (item) count.length = Math.min(count.length, lvl + 1);
    const hang = (mark) => put(mark + text.replace(/\n/g, "\n" + " ".repeat(mark.length)), pad, true);
    switch (b.type) {
      case "bullet": count[lvl] = 0; hang("• "); break;
      case "number": count[lvl] = (count[lvl] || (b.start || 1) - 1) + 1; hang(`${lvl % 3 === 1 ? alpha(count[lvl]) : count[lvl]}. `); break;
      case "check": hang(b.checked ? "[x] " : "[ ] "); break;
      case "toggle": hang("▸ "); break;
      case "quote": put(text.replace(/^/gm, "> "), pad); break;
      case "callout": put(`${(b.kind || "note")[0].toUpperCase()}${(b.kind || "note").slice(1)}: ${text}`, pad); break;
      case "h1": case "h2": put(`${text}\n${"-".repeat(Math.min(72, wide(text) || 1))}`, ""); break;
      case "code": put(b.text || "", pad + "    "); break;
      case "divider": put("* * *", ""); break;
      case "toc": put(headings(blocks).map((h) => "  ".repeat(h.level - 1) + (h.text || "Untitled")).join("\n"), ""); break;
      case "image": put(`[${b.video ? "Video" : "Image"}${b.alt && b.alt !== "video" ? `: ${b.alt}` : ""}]`, pad); break;
      case "footnote": notes.push(`[${fn.get(b.fid) ?? b.fid}] ${text}`); break;
      case "table": put(table(b.rows.map((r) => r.map((c) => runs(c, fn))), b.aligns, b.header !== false), pad); break;
      case "chart": { const a = readArt(b); put([a.title, a.big ? a.rows.map((r) => r.join(", ")).join("\n") : a.rows.length ? table(a.rows, ["", ...a.rows[0].slice(1).map(() => "right")]) : "", a.caption].filter(Boolean).join("\n"), pad); break; }
      case "diagram": { const a = readArt(b); put(`[${a.alt || diagramKind(a.code) || "Diagram"}]`, pad); put(a.code.trim(), pad + "    "); if (a.caption) put(a.caption, pad); break; }
      default: if (text.trim()) put(text, pad);
    }
  }
  if (notes.length) { put(notes.join("\n"), ""); }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

// Links for a file that leaves OpenRender: one to another render gets this server's address; one to a person, or to
// a tab of this doc, goes nowhere there and is only words.
export function outwardLinks(blocks, origin = "") {
  const fix = (list) => (list || []).map((r) => {
    if (!r.link) return r;
    if (/^\/(?!\/)/.test(r.link) && origin) return { ...r, link: origin.replace(/\/$/, "") + r.link };
    if (/^#(person|tab)=/.test(r.link)) { const { link, tip, ...rest } = r; return rest; }
    return r;
  });
  return blocks.map((b) => (b.inl ? { ...b, inl: fix(b.inl) } : b.rows ? { ...b, rows: b.rows.map((r) => r.map(fix)) } : b));
}

// Blocks for a Markdown file read outside OpenRender: a date and a choice are their words, the contents list goes, and so
// do colours, alignment and other settings no Markdown has (bare, for serializeDoc). down: how many levels lower the
// headings go. A block with none of these is the same object, so its text stays as it was written.
export function plainMarkdown(blocks, { origin = "", down = 0 } = {}) {
  const words = (list) => (list || []).map(({ color, bg, font, size, ...r }) => {
    if (r.atom !== "date" && r.atom !== "select") return r;
    const { atom, value, options, selected, ...marks } = r;
    return { ...marks, text: atom === "date" ? prettyDate(value) : options[selected] ?? "" };
  }).filter((r) => r.atom || r.text);
  const out = [], said = (b) => JSON.stringify([b.type, b.inl, b.rows]);
  for (const b of blocks) {
    if (b.type === "toc") continue;
    const x = { ...outwardLinks([b], origin)[0] };
    if (x.inl) x.inl = words(x.inl);
    if (x.rows) x.rows = x.rows.map((r) => r.map(words));
    if (down && /^h[1-6]$/.test(x.type)) x.type = "h" + Math.min(6, Number(x.type[1]) + down);
    const set = b.attrs?.align || b.attrs?.spacing || b.type === "callout" && !/^>\s*\[![A-Z]+\]\s*$/m.test(b.raw || "")
      || b.type === "table" && (b.header === false || b.borders !== "all" || b.width) || b.indent && /\bindent=/.test(b.raw ?? "indent=");
    out.push(set || said(x) !== said(b) ? { ...x, attrs: {}, raw: null, dirty: true, bare: true } : b);
  }
  return out;
}

// Several tabs' blocks for one file: a footnote's name that an earlier tab has too gets one of its own, so each number goes
// to its own note.
export function apartNotes(tabs) {
  const used = new Set(), runs = (b) => [...(b.inl || []), ...(b.rows || []).flat(2)];
  return tabs.map((blocks) => {
    const ids = new Set(blocks.flatMap((b) => [...(b.type === "footnote" ? [b.fid] : []), ...runs(b).filter((r) => r.atom === "fn").map((r) => r.id)])), to = new Map();
    for (const id of ids) if (used.has(id)) { let n = 2; const name = () => `${id.slice(0, 28)}-${n}`; while (used.has(name()) || ids.has(name())) n++; to.set(id, name()); used.add(name()); }
    for (const id of ids) used.add(to.get(id) || id);
    if (!to.size) return blocks;
    const fix = (list) => list.map((r) => (r.atom === "fn" && to.has(r.id) ? { ...r, id: to.get(r.id) } : r));
    return blocks.map((b) => (!(b.type === "footnote" && to.has(b.fid)) && !runs(b).some((r) => r.atom === "fn" && to.has(r.id)) ? b
      : { ...b, raw: null, dirty: true, ...(b.type === "footnote" ? { fid: to.get(b.fid) || b.fid } : {}), ...(b.inl ? { inl: fix(b.inl) } : {}), ...(b.rows ? { rows: b.rows.map((r) => r.map(fix)) } : {}) }));
  });
}

// A doc's tabs as one Markdown file: its title, then each tab under its name with its own headings below that. A first
// heading that says the title or the name again is left out. tabs: [{title, blocks}].
export function markdownTabs(title, tabs, origin = "") {
  const one = (s) => String(s).replace(/\s+/g, " ").trim(), head = (type, text) => ({ type, inl: [{ text: one(text) }], indent: 0, attrs: {} });
  return [head("h1", title), ...tabs.flatMap((t) => {
    const first = t.blocks[0], again = first?.type === "h1" && [one(title), one(t.title)].includes(one(plainOf(first)));
    const rest = again ? t.blocks.slice(1) : t.blocks, top = Math.min(...rest.map((b) => Number(/^h([1-6])$/.exec(b.type)?.[1] || 9)));
    return [head("h2", t.title), ...plainMarkdown(rest, { origin, down: Math.max(0, 3 - top) })];
  })];
}
