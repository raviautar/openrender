// OpenRender MCP tools to start a comment and to change what the agent wrote itself. Reading and answering the user's
// own are in mcp/tools.mjs (list_comments, reply_to_comment, resolve_comment).
//
// Where a comment sits is worked out here, from what the agent names (a board, a slide, words in a doc, a cell), into
// the anchor the pages make (lib/comments.mjs), so its pin opens in the same place. A name that isn't there is refused
// with the ones that are: a comment nobody can find is worse than none.

import { say } from "./say.mjs";
import { pick as pickOne, listed as list } from "./parts.mjs";
import { anchorSpan } from "../viewer/doc-edits.js";
import { anchorCell, cellText } from "../viewer/doc-art-edits.js";
import { isArt, isPicture, artName } from "../viewer/doc-art.js";
import { parseDoc, plainOf, TEXT_TYPES } from "../viewer/doc-md.js";
import { layoutOf, spanOf, stateOf } from "../viewer/motion-time.js";
import { findEl, nameOf } from "../viewer/motion-ops.js";
import { kindWords } from "./kinds.mjs";

const enc = encodeURIComponent;
const id = { type: "string" };
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

export const COMMENT_TOOLS = [
  {
    name: "add_comment",
    description: "Comment on a thing: a question or something to check.",
    inputSchema: obj({
      id, text: { type: "string" },
      on: { type: "object", description: "{board, x, y}, {note}, {page, x, y}, {item}, {slide, x, y} (w, h: an area), {quote, tab}, {chart}, {picture}, {cell: B4:D9, sheet}, {tour}, {line}, {element}, {scene, time}, {section, name}; else a chat message." },
    }, ["id", "text"]),
  },
  {
    name: "edit_comment",
    description: "Change, delete or bring back a comment or reply of yours.",
    inputSchema: obj({
      id, thread: { type: "string" }, message: { type: "string", description: "Else your last one there." },
      text: { type: "string" }, deleted: { type: "boolean", description: "false brings it back." },
    }, ["id", "thread"]),
  },
];

const KEYS = {
  design: ["board", "note", "page", "x", "y", "w", "h", "element"], whiteboard: ["item", "page", "x", "y", "w", "h"],
  slides: ["slide", "x", "y", "w", "h", "element"], doc: ["quote", "tab", "chart", "picture"], sheet: ["cell", "sheet", "tour"], code: ["line", "x", "y", "element"],
  motion: ["scene", "time", "element", "x", "y", "w", "h"], data: ["element", "source", "field"], "design-system": ["section", "name"],
};
const SECTIONS = ["readme", "colors", "type", "spacing", "radius", "shadow", "components", "assets"];
const isNum = (v) => typeof v === "number" && Number.isFinite(v);

export function makeCommentTools({ client, artifactLink, agent, ToolError }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const at = (aid) => `/api/artifacts/${enc(aid)}`;
  const fail = (m) => { throw new ToolError(`Nothing was written: ${m}`); };
  const pick = (want, all, what, names) => pickOne(want, all, what, fail, names);
  // x, y (and w, h): given, else a little in from the top left corner.
  function spot(on, size, what) {
    for (const k of ["x", "y", "w", "h"]) if (on[k] != null && !isNum(on[k])) fail(`on.${k} is a number`);
    const area = on.w != null || on.h != null;
    if (area && !(on.w > 0 && on.h > 0 && isNum(on.x) && isNum(on.y))) fail("an area is x, y, w and h, the last two more than 0");
    const x = on.x ?? Math.min(24, (size?.w ?? 48) / 2), y = on.y ?? Math.min(24, (size?.h ?? 48) / 2);
    if (size && (x < 0 || y < 0 || x > size.w || y > size.h)) fail(`${x}, ${y} is outside ${what}, which is ${size.w} × ${size.h}: x and y count from its own top left corner`);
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
      if ([on.quote, on.chart, on.picture].filter((x) => x != null).length !== 1) fail("on is {quote: words from the doc}, {chart: a chart's or diagram's name} or {picture: its description or file name}, and tab when it isn't the first");
      const d = await client.call("GET", `${at(a.id)}/doc`), tabs = on.tab == null ? d.tabs : [pick(on.tab, d.tabs, "tab", (t) => [t.id, t.title])], found = [];
      const want = on.quote != null ? wordsOf(String(on.quote)) : String(on.chart ?? on.picture).trim().toLowerCase(), charts = [], pics = [];
      const file = (b) => String(b.src || "").replace(/^.*\//, "").toLowerCase();
      for (const t of tabs) {
        const blocks = parseDoc((await client.call("GET", `${at(a.id)}/doc/tabs/${enc(t.id)}`)).markdown);
        if (on.chart != null) blocks.forEach((b, i) => { if (isArt(b)) { charts.push(artName(b)); if (artName(b).toLowerCase() === want || anchorSpan(blocks, i, 0, i, 0).art?.id === on.chart) found.push([t, blocks, i, 0, i, 0]); } });
        else if (on.picture != null) blocks.forEach((b, i) => { if (isPicture(b)) { pics.push(b.alt || file(b)); if ((b.alt || "").trim().toLowerCase() === want || file(b) === want || String(b.src).toLowerCase() === want) found.push([t, blocks, i, 0, i, 0]); } });
        else for (const f of placesOf(blocks, want)) found.push([t, blocks, ...f]);
      }
      // Words in a table's cell: the comment goes on them there (as a person's does).
      const cells = [];
      if (!found.length && on.quote != null && String(on.quote).trim()) {
        const q = String(on.quote).trim();
        for (const t of tabs) {
          const blocks = parseDoc((await client.call("GET", `${at(a.id)}/doc/tabs/${enc(t.id)}`)).markdown);
          blocks.forEach((b, i) => { if (b.type === "table") (b.rows || []).forEach((row, r) => row.forEach((_, c) => { const x = cellText(b, r, c).indexOf(q); if (x >= 0) cells.push([t, blocks, i, r, c, x, x + q.length]); })); });
        }
        if (cells.length === 1) { const [t, blocks, ...f] = cells[0]; return { anchor: { tab: t.id, ...anchorCell(blocks, ...f) }, page: t.id }; }
        if (cells.length > 1) fail(`${JSON.stringify(q).slice(0, 200)} is in ${cells.length} of the doc's table cells; quote more of a cell's words`);
      }
      const named = JSON.stringify(on.quote ?? on.chart ?? on.picture);
      if (!found.length && on.picture != null) fail(pics.length ? `no picture ${named}; there ${pics.length === 1 ? "is" : "are"} ${list(pics)}` : "the doc has no pictures");
      if (!found.length) fail(on.chart != null ? `no chart or diagram ${named}; there ${charts.length === 1 ? "is" : "are"} ${list(charts)}` : `${named.slice(0, 200)} isn't in the doc's words as they are now; copy them from get_doc, without the Markdown marks`);
      if (found.length > 1) fail(`${named.slice(0, 200)} is in the doc ${found.length} times; quote more of the words around it${on.tab == null && new Set(found.map((f) => f[0].id)).size > 1 ? ", or name the tab" : ""}`);
      const [t, ...f] = found[0];
      return { anchor: { tab: t.id, ...anchorSpan(...f) }, page: t.id };
    },
    async sheet(a, on) {
      const m = typeof on.cell === "string" && /^\s*(\$?[A-Za-z]{1,3}\$?\d{1,7})(?:\s*:\s*(\$?[A-Za-z]{1,3}\$?\d{1,7}))?\s*$/.exec(on.cell);
      if (!m) fail("on is {cell: \"B4\", sheet: a tab's name}, or a range of cells: {cell: \"B4:D9\"}");
      const v = await client.call("GET", `${at(a.id)}/sheet/values?range=A1`), s = on.sheet == null ? v.sheets[0] : pick(on.sheet, v.sheets, "sheet");
      const plain = (x) => x.toUpperCase().replace(/\$/g, "");
      return { anchor: { sheet: s.id, cell: plain(m[1]), ...(m[2] && plain(m[2]) !== plain(m[1]) ? { to: plain(m[2]) } : {}) }, page: s.id };
    },
    async code(a, on) {
      if (on.line != null) {
        const lines = (await client.call("GET", `${at(a.id)}/code`)).text.split("\n"), n = Number(on.line);
        if (!(Number.isInteger(n) && n >= 1 && n <= lines.length)) fail(`line is a whole number from 1 to ${lines.length}`);
        return { anchor: { item: `L${n} ${lines[n - 1].trim().slice(0, 160)}`, x: 0, y: 0 }, page: "code" };
      }
      // An element of the page by its id or its words, without a place in the preview: the line of the code it is on.
      if (on.element != null && !isNum(on.x)) {
        const lines = (await client.call("GET", `${at(a.id)}/code`)).text.split("\n"), want = String(on.element).trim(), q = want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const by = [new RegExp(`\\bid\\s*=\\s*[{"'\`]*${q.replace(/^#/, "")}(?![\\w-])`), new RegExp(q)].map((re) => lines.flatMap((l, i) => (want && re.test(l) ? [i] : []))).find((l) => l.length) || [];
        if (by.length !== 1) fail(`${JSON.stringify(want).slice(0, 120)} is ${by.length ? `on ${by.length} lines` : "on no line"} of the code; give {line}, or {x, y} in its preview`);
        return { anchor: { item: `L${by[0] + 1} ${lines[by[0]].trim().slice(0, 160)}`, x: 0, y: 0 }, page: "code" };
      }
      if (!isNum(on.x) || !isNum(on.y)) fail("on is {line} of the code, {element: its id or words}, or {x, y} in its preview");
      return { anchor: { board: "preview", ...spot(on), ...(on.element ? { element: String(on.element) } : {}) }, page: "preview" };
    },
    // A place of the frame at a moment of a scene: where an element is once it has come in, or x, y at a time:
    // seconds into the scene that is named, or from the start of the animation when none is.
    async motion(a, on) {
      const m = (await client.call("GET", `${at(a.id)}/motion`)).motion, [W, H] = m.size, runs = layoutOf(m).scenes, r3 = (v) => Math.round(v * 1000) / 1000;
      if (!runs.length) fail("the animation has no scenes yet");
      if (on.time != null && !isNum(on.time)) fail("on.time is a number of seconds from the start");
      const byTime = isNum(on.time) ? runs.findLast((r) => r.start <= on.time) || runs[0] : null, scene = on.scene == null ? null : m.scenes.find((x) => x.id === on.scene) || m.scenes.find((x) => x.name === on.scene) || fail(`no scene ${JSON.stringify(String(on.scene)).slice(0, 80)}; the scenes are ${list(m.scenes.map((x) => x.id))}`);
      let run = scene ? runs.find((r) => r.scene === scene) : byTime, f = null, t = isNum(on.time) ? on.time - (scene ? 0 : run?.start ?? 0) : null, x = on.x, y = on.y;
      if (on.element != null) {
        f = findEl(m, String(on.element)) || fail(`no element ${JSON.stringify(String(on.element)).slice(0, 120)}; get_motion shows their ids`);
        if (f.scene) run = runs.find((r) => r.scene === f.scene);
        run ||= runs[0];
        const c = { scene: run, W, H }, sp = spanOf(f.el, c);
        // Half a second after it has come in, or halfway when it is there for less.
        t = isNum(on.time) ? on.time : Math.min(sp.from + (f.el.in?.length ?? 0.6) + 0.5, (sp.from + Math.min(sp.to, run.length)) / 2);
        if (!isNum(x) || !isNum(y)) {
          x = y = 0;
          for (let e = f.el, n = 0; e && n < 20; e = e.parent && findEl(m, e.parent)?.el, n++) { const st = stateOf(e, Math.max(t, spanOf(e, c).from), c); x += st?.x ?? 0; y += st?.y ?? 0; }
          x = Math.max(0, Math.min(W, x)); y = Math.max(0, Math.min(H, y));
        }
      } else if (!run) fail(`on is {element: its id} or {scene, time: seconds into it, x, y}; the scenes are ${list(m.scenes.map((s) => s.id))}`);
      const s = spot({ ...on, x: x ?? W / 2, y: y ?? H / 2 }, { w: W, h: H }, "the frame");
      return { anchor: { board: run.scene.id, ...s, t: r3(Math.max(0, Math.min(t ?? run.length / 2, run.length - 1 / m.fps))), ...(f ? { element: nameOf(f.el) } : {}) }, page: run.scene.id };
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
        // a guided tour of the sheet: a chat message that carries it, which the page shows step by step (lib/sheet-tour.mjs)
        if (a.type === "sheet" && on.tour !== undefined) {
          if (Object.keys(on).length > 1) fail("on is {tour} alone: each step names its own cells");
          const t = await client.call("POST", `${at(aid)}/comments`, { kind: "chat", text, tour: on.tour ?? [], ...as() });
          return say({ thread: t.id, message: t.messages[0].id, steps: t.messages[0].tour.steps.length, shown: "in the sheet the user has open, else when they open the link", link: artifactLink(aid, `#tour=${enc(t.id)}`) });
        }
        const strange = Object.keys(on).filter((k) => !KEYS[a.type].includes(k));
        if (strange.length) fail(`on has no ${strange.join(", ")} for ${kindWords(a.type)}; it takes ${KEYS[a.type].join(", ")}`);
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
