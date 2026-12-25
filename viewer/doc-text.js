// A doc as plain text: what it says, readable in any editor and in a message, with nothing of Markdown's marks. And a
// doc's links for outside OpenRender. No DOM.

import { readText, plainOf, prettyDate, LIST_TYPES, headings, tocOf, slug, notesIn, noteNumbers } from "./doc-md.js";
import { readArt, diagramKind } from "./doc-art.js";

const wide = (s) => Array.from(s).reduce((n, ch) => n + (/[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF\uFF00-\uFF60]|\p{Extended_Pictographic}/u.test(ch) ? 2 : 1), 0);

// Rows as columns that line up in a fixed-width font; a wide table keeps a tab between cells, for pasting into a sheet.
function table(rows, aligns = [], header = true) {
  const n = Math.max(0, ...rows.map((r) => r.length)), cells = rows.map((r) => Array.from({ length: n }, (_, k) => String(r[k] ?? "").replace(/\s+/g, (x) => (x.includes("\n") ? " " : x)).trim()));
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
    if (r.atom) { out += r.atom === "fn" ? `[${fn.get(r.id) ?? r.id}]` : r.atom === "img" ? `[Picture: ${r.alt || r.src}]` : atom(r); i++; continue; }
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
  const fn = noteNumbers(blocks), count = [];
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
      case "toc": put(tocOf(headings(blocks), b).map((h) => "  ".repeat(h.level - 1) + (h.text || "Untitled")).join("\n"), ""); break;
      case "image": put(`[${b.video ? "Video" : "Picture"}${b.alt && b.alt !== "video" ? `: ${b.alt}` : ""}]`, pad); break;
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

// Links for a file that leaves OpenRender: one to another render gets this server's address; one to a tab goes to its heading
// where the file has every tab (tabAt: Map(tab id -> that heading's slug)); one to a person, or to a tab that isn't there,
// is only words.
export function outwardLinks(blocks, origin = "", tabAt = new Map()) {
  const fix = (list) => (list || []).map((r) => {
    if (!r.link) return r;
    const ours = /^\/(?!\/)/.test(r.link);
    if (ours && origin) return { ...r, link: origin.replace(/\/$/, "") + r.link };
    const there = /^#tab=/.test(r.link) && tabAt.get(new URLSearchParams(r.link.slice(1)).get("tab"));
    if (there) return { ...r, link: `#${encodeURIComponent(there)}` };
    if (ours || /^#(person|tab)=/.test(r.link)) { const { link, tip, ...rest } = r; return rest; }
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
    // (A new page is the comment every reader hides; \newpage would stand there as text.)
    if (b.page && !/^\s*<!--/.test(b.raw || "<!--")) { out.push({ ...b, raw: null, dirty: true }); continue; }
    const x = { ...outwardLinks([b], origin)[0] };
    if (x.inl) x.inl = words(x.inl);
    if (x.rows) x.rows = x.rows.map((r) => r.map(words));
    if (down && /^h[1-6]$/.test(x.type)) x.type = "h" + Math.min(6, Number(x.type[1]) + down);
    const set = b.attrs?.align || b.attrs?.spacing || b.type === "callout" && !/^>\s*\[![A-Z]+\]\s*$/m.test(b.raw || "")
      || b.type === "table" && (b.header === false || b.borders !== "all" || b.width)
      // (A line inside a toggle read from <details> is indented by it, not by a setting.)
      || b.indent && !b.fromSrc && /\bindent=/.test(b.raw ?? "indent=");
    out.push(set || said(x) !== said(b) ? { ...x, attrs: {}, raw: null, dirty: true, bare: true } : b);
  }
  return out;
}

// What plainMarkdown leaves out of these tabs' blocks, for whoever takes the file: [{what, why}].
export function leftOfMarkdown(tabs) {
  const all = tabs.flat(), runsOf = (b) => [...(b.inl || []), ...(b.rows || []).flat(2)], out = [], some = (f) => all.some(f);
  const say = (has, what, why) => { if (has) out.push({ what, why }); };
  say(tabs.length > 1, "The doc's tabs", "a Markdown file is one text, so each is a part of it under its name");
  say(some((b) => b.type === "toc"), "The contents list", "Markdown has none");
  say(some((b) => runsOf(b).some((r) => r.color || r.bg || r.font || r.size)), "Colours and fonts", "Markdown has none");
  say(some((b) => b.attrs?.align || b.attrs?.spacing), "Alignment and spacing", "Markdown has none");
  say(some((b) => b.type === "table" && (b.header === false || b.borders !== "all" || b.width)), "A table's own settings", "its width, its lines and having no header row aren't in Markdown");
  say(some((b) => runsOf(b).some((r) => r.atom === "select")), "The choices in a dropdown", "the one picked is there as words");
  say(some((b) => runsOf(b).some((r) => /^#(person|tab)=/.test(r.link || ""))), "Links to people and tabs", "they lead nowhere outside OpenRender, so only their words are there");
  return out;
}

// Several tabs' blocks for one file: a footnote's name that an earlier tab has too gets one of its own, so each number goes
// to its own note.
export function apartNotes(tabs) {
  const used = new Set();
  return tabs.map((blocks) => {
    const ids = new Set(blocks.flatMap((b) => [...(b.type === "footnote" ? [b.fid] : []), ...notesIn(b).map((r) => r.id)])), to = new Map();
    for (const id of ids) if (used.has(id)) { let n = 2; const name = () => `${id.slice(0, 28)}-${n}`; while (used.has(name()) || ids.has(name())) n++; to.set(id, name()); used.add(name()); }
    for (const id of ids) used.add(to.get(id) || id);
    if (!to.size) return blocks;
    const fix = (list) => list.map((r) => (r.atom === "fn" && to.has(r.id) ? { ...r, id: to.get(r.id) } : r));
    return blocks.map((b) => (!(b.type === "footnote" && to.has(b.fid)) && !notesIn(b).some((r) => to.has(r.id)) ? b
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

// The links in a tab that go nowhere, as problems for whoever wrote them: to a heading this tab doesn't have
// ([x](#some-heading)), or to a tab the doc doesn't have ([x](#tab=t9)). tabs: the doc's.
export function deadLinks(blocks, tabs = null) {
  const slugs = headings(blocks).map((h) => h.slug), seen = new Set(), out = [];
  const look = (runs) => (runs || []).forEach((r) => {
    if (!r.link?.startsWith("#") || /^#(person=|comment-|fn-)/.test(r.link) || seen.has(r.link)) return;
    seen.add(r.link);
    const name = readText(runs.filter((x) => x.link === r.link)).trim(), say = (problem) => out.push({ block: "link", name, problem: `[${name}](${r.link}) goes nowhere: ${problem}` });
    if (/^#tab=/.test(r.link)) {
      const t = new URLSearchParams(r.link.slice(1)).get("tab");
      if (tabs && !tabs.some((x) => x.id === t)) say(`the doc has no tab ${t}; its tabs are ${tabs.map((x) => `${x.id} (${x.title})`).join(", ")}.`);
      return;
    }
    let to = r.link.slice(1);
    try { to = decodeURIComponent(to); } catch {}
    if (slugs.includes(to)) return;
    const meant = slugs.find((s) => s === slug(to)) || slugs.find((s) => to.length > 3 && (s.startsWith(to) || to.startsWith(s)));
    say(meant ? `write #${meant}.` : slugs.length ? `no heading in this tab has that address. The headings are ${slugs.slice(0, 12).map((s) => "#" + s).join(", ")}${slugs.length > 12 ? ` and ${slugs.length - 12} more` : ""}.` : "this tab has no headings.");
  });
  for (const b of blocks) if (b.rows) b.rows.forEach((r) => r.forEach(look)); else look(b.inl);
  return out;
}

// What is wrong with a picture's address, for whoever wrote it: no such file among these paths, or a kind of picture no
// page shows (an iPhone's HEIC, a TIFF). Null for a picture that is there, or one from elsewhere.
export function pictureTrouble(src, paths) {
  let p = String(src || "");
  if (!/^assets\//.test(p)) return null;
  try { p = decodeURIComponent(p); } catch {}
  if (/\.(heic|heif|tiff?)$/i.test(p)) return `${p} is a ${/hei/i.test(p) ? "HEIC" : "TIFF"}, which browsers don't show: put it in as a JPEG or a PNG`;
  return paths.includes(p) || paths.includes(src) ? null : `there is no file ${p}: write_file puts it there (path: ${JSON.stringify(p)}, from: where it is)`;
}
// The pictures and videos of a tab that can't show, as problems. paths: the files there are.
export function lostPictures(blocks, paths) {
  const seen = new Set(), out = [];
  const look = (src, alt) => {
    if (!src || seen.has(src)) return;
    seen.add(src);
    const problem = pictureTrouble(src, paths);
    if (problem) out.push({ block: "picture", name: alt || src, problem });
  };
  const inl = (runs) => (runs || []).forEach((r) => { if (r.atom === "img") look(r.src, r.alt); });
  for (const b of blocks) { if (b.type === "image") look(b.src, b.alt); else if (b.rows) b.rows.forEach((r) => r.forEach(inl)); else inl(b.inl); }
  return out;
}

// About how many pages blocks take when printed or as a PDF, as docPage lays them out (doc-md.js: 11 pt, 981 px to a page,
// 741 px across on a wide page and 640 else). A picture's height isn't known here: a landscape one is assumed.
export function roughPages(blocks, across = false) {
  return roughLayout(blocks, across ? PDF_WIDE : PDF).pages;
}
// (PAGE: the height of A4 within the print margins of doc-md.js, 20 and 18 mm, in CSS pixels)
const PDF = { W: 640, LINE: 23.5, PAGE: 931, after: 6, top: 70, tall: { h1: 70, h2: 55, h3: 44, h4: 40, h5: 38, h6: 38 }, list: 29, toc: 28 };
const PDF_WIDE = { ...PDF, W: 741 };
// The same for a Word file of the doc (lib/docx.mjs: 11 pt at 1.15 lines and 6 pt after, its headings' sizes and spaces),
// on a page w by h CSS pixels within its margins, with a title on top or not.
export const wordPage = (w, h, title = true) => ({ W: w, LINE: 19.4, PAGE: h, after: 8, top: title ? 62 : 0, tall: { h1: 64, h2: 52, h3: 44, h4: 38, h5: 34, h6: 32 }, list: 3, toc: 40 });
// pages: how many; at: the page each block starts on (a heading too near a page's foot to keep a line under it: the next).
export function roughLayout(blocks, m = PDF) {
  const { W, LINE, PAGE, tall } = m, hs = headings(blocks);
  const lines = (s, w = W, px = 6.6) => String(s).split("\n").reduce((n, l) => n + Math.max(1, Math.ceil((wide(l) * px) / Math.max(60, w))), 0);
  let pages = 0, y = m.top;
  const at = [];
  blocks.forEach((b, i) => {
    const text = b.inl ? readText(b.inl) : "", share = (b.width || 100) / 100, top = y;
    if (b.type === "divider") { if (b.page) { pages += Math.ceil(y / PAGE); y = 0; } else y += 37; }
    else if (tall[b.type]) y += tall[b.type];
    else if (b.type === "toc") y += tocOf(hs, b).length * LINE + m.toc;
    else if (b.type === "image") y += b.float ? 0 : W * share * 0.55 + 24;
    else if (b.type === "code") y += (b.text || "").split("\n").length * 20 + 48;
    else if (b.type === "chart") { const a = readArt(b); y += W * ((a.width || 100) / 100) * 0.52 + 80 + (a.caption ? 30 : 0); }
    else if (b.type === "diagram") y += 330;
    else if (b.rows) {
      // Columns share the width by their longest cell, none wider than it needs.
      const cells = b.rows.map((r) => r.map((c) => wide(readText(c)) * 6.6 + 19)), n = Math.max(1, ...cells.map((r) => r.length));
      const need = Array.from({ length: n }, (_, k) => Math.max(...cells.map((r) => r[k] || 0))), sum = need.reduce((a, c) => a + Math.sqrt(c), 0), fits = need.reduce((a, c) => a + c, 0) <= W;
      for (const r of cells) y += 13 + LINE * Math.max(1, ...r.map((c, k) => (fits ? 1 : Math.ceil((c - 19) / Math.max(40, Math.min(need[k], (W * Math.sqrt(need[k])) / sum) - 19)))));
      y += 24;
    } else if (b.type === "callout") y += lines(text, W - 52) * LINE + 40;
    else if (LIST_TYPES.includes(b.type)) y += lines(text, W - 40 - 24 * (b.indent || 0)) * LINE + (blocks[i - 1]?.type === b.type ? 0 : m.list);
    else y += lines(text) * LINE + m.after;
    const room = PAGE - (top % PAGE);
    at[i] = b.type === "divider" && b.page ? pages + 1 : pages + Math.floor(top / PAGE) + 1 + (tall[b.type] && room < tall[b.type] + 2 * LINE ? 1 : 0);
  });
  return { pages: Math.max(1, Math.ceil(pages + y / PAGE)), at };
}
