// OpenRender MCP tools to start a comment and to change what the agent wrote itself. Reading and answering the user's
// own are in mcp/tools.mjs (list_comments, reply_to_comment, resolve_comment).
//
// Where a comment sits is worked out here, from what the agent names (a board, a slide, words in a doc, a cell), into
// the anchor the pages make (lib/comments.mjs), so its pin opens in the same place. A name that isn't there is refused
// with the ones that are: a comment nobody can find is worse than none.

import { say } from "./say.mjs";
import { nearest } from "./args.mjs";
import { anchorSpan } from "../viewer/doc-edits.js";
import { isArt, artName } from "../viewer/doc-art.js";
import { parseDoc, plainOf, TEXT_TYPES } from "../viewer/doc-md.js";

const enc = encodeURIComponent;
const id = { type: "string" };
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

export const COMMENT_TOOLS = [
  {
    name: "add_comment",
    description: "Put a comment on a thing for the user to see there: a question, or something to check, where you'd rather not change it yourself. To answer one of theirs: reply_to_comment.",
    inputSchema: obj({
      id, text: { type: "string" },
      on: { type: "object", description: "A design: {board, x, y} in the board's pixels, {note} or {page, x, y}. Whiteboard: {item} or {page, x, y}. With w and h it's an area. Slides: {slide, x, y}. Doc: {quote, tab}, words as they read, or {chart: its name}. Sheet: {cell, sheet}. Code: {line} or {x, y} in the preview. Dashboard: {element: its id}. Design system: {section, name}. Left out: a message in its chat." },
    }, ["id", "text"]),
  },
  {
    name: "edit_comment",
    description: "Change, delete or bring back a comment or a reply you wrote yourself. Never someone else's: answer or resolve those.",
    inputSchema: obj({
      id, thread: { type: "string" }, message: { type: "string", description: "From list_comments; your last one in the thread when left out." },
      text: { type: "string" }, deleted: { type: "boolean", description: "true deletes it; false brings it back." },
    }, ["id", "thread"]),
  },
];

const KEYS = {
  design: ["board", "note", "page", "x", "y", "w", "h", "element"], whiteboard: ["item", "page", "x", "y", "w", "h"],
  slides: ["slide", "x", "y", "element"], doc: ["quote", "tab", "chart"], sheet: ["cell", "sheet"], code: ["line", "x", "y", "element"],
  data: ["element", "source", "field"], "design-system": ["section", "name"],
};
const SECTIONS = ["readme", "colors", "type", "spacing", "radius", "shadow", "components", "assets"];
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function makeCommentTools({ client, artifactLink, agent, ToolError }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const at = (aid) => `/api/artifacts/${enc(aid)}`;
  const fail = (m) => { throw new ToolError(`Nothing was written: ${m}`); };
  const list = (xs, n = 20) => (xs.length ? xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "") : "none");
  // One of the things there are, by its id or its name.
  function pick(want, all, what, names = (x) => [x.id, x.name]) {
    const w = String(want).trim().toLowerCase(), same = all.filter((x) => names(x).some((n) => n != null && String(n).toLowerCase() === w));
    if (same.length === 1 || (same.length && names(same[0])[0] === want)) return same[0];
    if (same.length) fail(`there are ${same.length} ${what}s called ${JSON.stringify(want)}; give the id: ${list(same.map((x) => names(x)[0]))}`);
    const near = nearest(want, all.flatMap((x) => names(x).filter(Boolean).map(String)));
    return fail(`no ${what} ${JSON.stringify(want)}${near ? `; did you mean ${near}?` : ""} There ${all.length === 1 ? "is" : "are"} ${list(all.map((x) => names(x).filter(Boolean).join(" ")))}.`);
  }
  // x, y (and w, h): given, else a little in from the top left corner.
  function spot(on, size, what) {
    for (const k of ["x", "y", "w", "h"]) if (on[k] != null && !isNum(on[k])) fail(`on.${k} is a number`);
    const area = on.w != null || on.h != null;
    if (area && !(on.w > 0 && on.h > 0 && isNum(on.x) && isNum(on.y))) fail("an area is x, y, w and h, the last two more than 0");
    const x = on.x ?? Math.min(24, (size?.w ?? 48) / 2), y = on.y ?? Math.min(24, (size?.h ?? 48) / 2);
    if (size && (x < 0 || y < 0 || x > size.w || y > size.h)) fail(`${x}, ${y} is outside ${what}, which is ${size.w} × ${size.h}`);
    return { x, y, ...(area ? { w: on.w, h: on.h } : {}) };
  }
  const pageIn = (c, page) => (page == null ? c.pages[0] : pick(page, c.pages, "page"))?.id;

  const where = {
    async design(a, on) {
      const c = JSON.parse((await client.call("GET", `${at(a.id)}/files/${a.index.split("/").map(enc).join("/")}`, null, { raw: true })).toString("utf8")), first = c.pages?.[0]?.id;
      if (on.board != null) {
        const files = Object.entries(c.boards || {}).map(([file, b]) => ({ ...b, file }));
        const b = pick(on.board, files, "board", (x) => [x.file, x.file.replace(/\.dc\.html$/i, ""), x.title]), s = spot(on, b, b.file);
        return { anchor: { board: b.file, ...s, cx: b.x + s.x, cy: b.y + s.y, ...(on.element ? { element: String(on.element) } : {}) }, page: b.page ?? first };
      }
      if (on.note != null) {
        const n = c.notes?.[on.note] || fail(`no note ${on.note}; get_canvas shows them`), s = spot(on, null);
        return { anchor: { note: String(on.note), ...s, cx: n.x + s.x, cy: n.y + s.y }, page: n.page ?? first };
      }
      if (!isNum(on.x) || !isNum(on.y)) fail("on is {board}, {note}, or {page, x, y} for a spot on the canvas");
      return { anchor: spot(on), page: pageIn(c, on.page) };
    },
    async whiteboard(a, on) {
      const { board: b } = await client.call("GET", `${at(a.id)}/board`), first = b.pages?.[0]?.id;
      if (on.item != null) {
        const it = b.items[on.item] || fail(`no item ${on.item}; get_whiteboard shows them`), s = spot(on, null), x = isNum(it.x) ? it.x : 0, y = isNum(it.y) ? it.y : 0;
        return { anchor: { item: String(on.item), ...s, cx: x + s.x, cy: y + s.y }, page: it.page ?? first };
      }
      if (!isNum(on.x) || !isNum(on.y)) fail("on is {item}, or {page, x, y} for a spot on the board");
      return { anchor: spot(on), page: pageIn(b, on.page) };
    },
    async slides(a, on) {
      const d = await client.call("GET", `${at(a.id)}/deck`), all = d.deck.slides;
      if (on.slide == null) fail("on is {slide: its number or id, x, y}");
      const n = Number(on.slide), s = all.find((x) => x.id === on.slide || x.file === on.slide) || (Number.isInteger(n) && all[n - 1]) || fail(`no slide ${on.slide}; there are ${all.length}`);
      return { anchor: { board: s.file, ...spot(on, { w: d.w || 1920, h: d.h || 1080 }, "the slide"), ...(on.element ? { element: String(on.element) } : {}) }, page: s.id };
    },
    async doc(a, on) {
      if ((on.quote == null) === (on.chart == null)) fail("on is {quote: words from the doc} or {chart: a chart's or diagram's name}, and tab when it isn't the first");
      const d = await client.call("GET", `${at(a.id)}/doc`), tabs = on.tab == null ? d.tabs : [pick(on.tab, d.tabs, "tab", (t) => [t.id, t.title])], found = [];
      const want = on.quote != null ? wordsOf(String(on.quote)) : String(on.chart).trim().toLowerCase(), charts = [];
      for (const t of tabs) {
        const blocks = parseDoc((await client.call("GET", `${at(a.id)}/doc/tabs/${enc(t.id)}`)).markdown);
        if (on.chart != null) blocks.forEach((b, i) => { if (isArt(b)) { charts.push(artName(b)); if (artName(b).toLowerCase() === want || anchorSpan(blocks, i, 0, i, 0).art?.id === on.chart) found.push([t, blocks, i, 0, i, 0]); } });
        else for (const f of placesOf(blocks, want)) found.push([t, blocks, ...f]);
      }
      const named = JSON.stringify(on.quote ?? on.chart);
      if (!found.length) fail(on.chart != null ? `no chart or diagram ${named}; there ${charts.length === 1 ? "is" : "are"} ${list(charts)}` : `${named.slice(0, 200)} isn't in the doc's words as they are now; copy them from get_doc, without the Markdown marks`);
      if (found.length > 1) fail(`${named.slice(0, 200)} is in the doc ${found.length} times; quote more of the words around it${on.tab == null && new Set(found.map((f) => f[0].id)).size > 1 ? ", or name the tab" : ""}`);
      const [t, ...f] = found[0];
      return { anchor: { tab: t.id, ...anchorSpan(...f) }, page: t.id };
    },
    async sheet(a, on) {
      if (typeof on.cell !== "string" || !/^\$?[A-Za-z]{1,3}\$?\d{1,7}$/.test(on.cell.trim())) fail("on is {cell: \"B4\", sheet: a tab's name}");
      const v = await client.call("GET", `${at(a.id)}/sheet/values?range=A1`), s = on.sheet == null ? v.sheets[0] : pick(on.sheet, v.sheets, "sheet");
      return { anchor: { sheet: s.id, cell: on.cell.trim().toUpperCase().replace(/\$/g, "") }, page: s.id };
    },
    async code(a, on) {
      if (on.line != null) {
        const lines = (await client.call("GET", `${at(a.id)}/code`)).text.split("\n"), n = Number(on.line);
        if (!(Number.isInteger(n) && n >= 1 && n <= lines.length)) fail(`line is a whole number from 1 to ${lines.length}`);
        return { anchor: { item: `L${n} ${lines[n - 1].trim().slice(0, 160)}`, x: 0, y: 0 }, page: "code" };
      }
      if (!isNum(on.x) || !isNum(on.y)) fail("on is {line} of the code, or {x, y} in its preview");
      return { anchor: { board: "preview", ...spot(on), ...(on.element ? { element: String(on.element) } : {}) }, page: "preview" };
    },
    async data(a, on) {
      if (on.element == null) fail("on is {element: the id of an element on the page}");
      const html = String((await client.call("GET", `${at(a.id)}/dash`)).files?.["index.html"] ?? ""), ids = [...html.matchAll(/\sid\s*=\s*["']?([^"'\s>]+)/gi)].map((m) => m[1]);
      if (on.element !== "page" && !ids.includes(on.element)) fail(`no element with the id ${JSON.stringify(on.element)} on the page; there ${ids.length === 1 ? "is" : "are"} ${list(ids)}. "page" is the whole page`);
      return { anchor: { el: on.element, what: "element", ...(on.source ? { source: String(on.source) } : {}), ...(on.field ? { field: String(on.field) } : {}) } };
    },
    async "design-system"(a, on) {
      const d = await client.call("GET", `${at(a.id)}/ds`), own = d.files.filter((f) => /^[^/]+\.md$/i.test(f.path)).map((f) => f.path.replace(/\.md$/i, "").toLowerCase());
      const sec = String(on.section ?? "").toLowerCase(), all = [...new Set([...SECTIONS, ...own])];
      if (!all.includes(sec)) fail(`on is {section, name}; the sections are ${list(all)}`);
      if (on.name != null && !d.files.some((f) => f.path.includes(on.name) || (f.text || "").includes(on.name))) fail(`nothing in this design system is called ${JSON.stringify(on.name)}; get_design_system shows what there is`);
      return { anchor: { ds: sec, what: sec[0].toUpperCase() + sec.slice(1), ...(on.name ? { name: String(on.name) } : {}) }, page: sec };
    },
  };

  const said = (aid, t, more = {}) => say({ thread: t.id, ...more, link: artifactLink(aid, t.kind === "chat" ? "#chat" : `#comment-${enc(t.id)}`) });
  return {
    handlers: {
      async add_comment({ id: aid, text, on }) {
        if (!aid) throw new ToolError("id is needed");
        if (typeof text !== "string" || !text.trim()) throw new ToolError("text is needed: what the comment says");
        const a = await client.call("GET", at(aid));
        if (on == null || !Object.keys(on).length) {
          const t = await client.call("POST", `${at(aid)}/comments`, { kind: "chat", text, ...as() });
          return said(aid, t, { message: t.messages[0].id, kind: "chat" });
        }
        const strange = Object.keys(on).filter((k) => !KEYS[a.type].includes(k));
        if (strange.length) fail(`on has no ${strange.join(", ")} for a ${a.type}; it takes ${KEYS[a.type].join(", ")}`);
        const t = await client.call("POST", `${at(aid)}/comments`, { text, ...(await where[a.type](a, on)), ...as() });
        return said(aid, t, { message: t.messages[0].id });
      },
      async edit_comment({ id: aid, thread, message, text, deleted }) {
        if (!aid || !thread) throw new ToolError("id and thread are needed");
        if ((text == null) === (deleted == null)) throw new ToolError("give text to change it, or deleted: true or false");
        const own = `${at(aid)}/comments/${enc(thread)}/messages`;
        if (deleted === false) {
          const t = await client.call("POST", `${own}/${enc(message || "last")}/restore`, as());
          return said(aid, t, { back: true });
        }
        if (!message) {
          const t = (await client.call("GET", `${at(aid)}/comments`)).threads.find((x) => x.id === thread);
          if (!t) throw new ToolError(`no comment thread ${thread} on ${aid}; list_comments shows them`);
          message = t.messages.filter((m) => m.author.kind === "agent" && m.author.name === as().name).at(-1)?.id;
          if (!message) throw new ToolError(`nothing in thread ${thread} was written by you (${as().name}); only your own words can be changed`);
        }
        const t = await client.call(deleted ? "DELETE" : "PATCH", `${own}/${enc(message)}`, { ...(deleted ? {} : { text }), ...as() });
        return deleted ? `Deleted. edit_comment {id: "${aid}", thread: "${thread}", message: "${message}", deleted: false} brings it back.` : said(aid, t, { message, changed: true });
      },
    },
  };
}

// The words of a quote without its Markdown marks, its spaces as one.
const wordsOf = (q) => { const p = parseDoc(q).filter((b) => TEXT_TYPES.includes(b.type)).map(plainOf).join("\n").trim(); return p || q.trim(); };

// Every place the words are in a doc: [block, start, block, end]. Words over several blocks have line breaks in them.
export function placesOf(blocks, want) {
  let all = "";
  const starts = [];
  blocks.forEach((b, i) => { if (TEXT_TYPES.includes(b.type)) { starts.push([i, all.length]); all += plainOf(b) + "\n"; } });
  const re = new RegExp(want.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"), "g"), out = [];
  const at = (n) => { const s = starts.filter(([, from]) => from <= n).at(-1); return [s[0], n - s[1]]; };
  if (want.trim()) for (const m of all.matchAll(re)) { const [b, s] = at(m.index), [b2, e] = at(m.index + m[0].length - 1); out.push([b, s, b2, e + 1]); }
  return out;
}
