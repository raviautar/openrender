// OpenRender MCP tools for slides: read a deck, add, write, change, move and remove slides, and set the deck's
// size, background and theme. Every call goes through the server's HTTP API (POST /api/artifacts/<id>/deck/ops),
// as small operations on the latest deck, so a person editing the same deck keeps their work and sees each change.

import { userOn } from "./user-on.mjs";
import { selectedNow } from "./selected.mjs";
import crypto from "node:crypto";
import { LAYOUTS, LAYOUT_IDS, rescaleSlide, layoutKeys, slideParts, bodyClass, layoutHtml, themeCss, TEXT_STYLES, sizeOf } from "../viewer/slide-layouts.js";
import { drawCharts, staleCharts } from "../viewer/chart-from.js";
import { agentKind, kindSaid } from "../viewer/chart-kinds.js";
import { fillFigures, staleFigures, sayFigure, valuesGot } from "../viewer/sheet-figures.js";
import { lookOf } from "../viewer/slide-chart.js";
import { systemLook } from "../viewer/chart-system.js";
import { chartsOnSystem } from "../viewer/deck-looks.js";
import { liftAside } from "../viewer/deck-ops.js";
export { liftAside };
import { contentHash, sameBase } from "../lib/base.mjs";
import { makeCopier } from "./copy.mjs";
import { themeWith, topCss, rootValue } from "./theme-css.mjs";
import { makeSeen, baseArg, isStale, staleText, unreadText, whoChanged } from "./seen.mjs";
import { say } from "./say.mjs";

const enc = encodeURIComponent;
// How many versions the artifact keeps (list_versions lists them).
async function versionCount(client, aid) { try { return (await client.call("GET", `/api/artifacts/${enc(aid)}/versions`)).length; } catch { return 0; } }
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string" };
// A chart's numbers in few words: each series with its value at each label, the first ones where there are many.
const chartWords = (c) => c.series.slice(0, 8).map((s) => `${s.name || "values"} ${s.values.slice(0, 12).map((v, i) => `${c.labels[i] ?? i + 1} ${v ?? "none"}`).join(", ")}${s.values.length > 12 ? ", ..." : ""}`).join("; ") + (c.series.length > 8 ? "; ..." : "");
const slide = str("Id, or number from 1.");
const transition = { type: "string", enum: ["none", "fade", "push", "magic"] };
const layoutHelp = LAYOUTS.map((l) => `${l.id}${layoutKeys(l).length ? ` (${layoutKeys(l).map((k) => k.key).join(", ")})` : ""}`).join("; ");
export const styleHelp = TEXT_STYLES.map((s) => `${s.cls} ${s.size}px`).join(", ");

export const SLIDE_TOOLS = [
  {
    name: "get_deck",
    description: "A deck: size, sections, and each slide's number, id, file, layout, words and notes.",
    inputSchema: obj({ id, html: { type: "boolean", description: "Each slide's HTML too." }, slide: str("Only this one.") }, ["id"]),
  },
  {
    name: "add_slide",
    description: `Add a slide: a layout and its words, html, or copy_of. Layouts (keys): ${layoutHelp.replace("figure1, label1, figure2, label2, figure3, label3, figure4, label4", "figure1-4, label1-4")}.`,
    inputSchema: obj({
      id, layout: { type: "string" },
      text: { type: "object", description: "{\"title\": \"Q3\", \"points\": [\"Up\"]}; a table: rows.", additionalProperties: true },
      html: { type: "string" },
      copy_of: { type: "string" }, from: str("copy_of's deck, if another."),
      after: str("0: first; else last."), notes: { type: "string" }, transition,
    }, ["id"]),
    reads: { layout: { type: "string" } },
  },
  {
    name: "write_slide", also: "deck_ops",
    description: "Replace a slide's whole HTML (read it first: get_deck with html: true). Part of one: edit_file on project/<its file>.",
    inputSchema: obj({ id, slide, html: str("A whole HTML file, or markup for its body."), base: baseArg("the slide", "get_deck") }, ["id", "slide", "html"]),
  },
  {
    name: "update_slide", also: "deck_ops",
    description: "Change a slide's notes, transition or section, or skip it. Its words: edit_file or write_slide.",
    inputSchema: obj({ id, slide, notes: { type: "string" }, notes_base: baseArg("the notes", "get_deck"), skip: { type: "boolean", description: "Left out when presenting and exporting." }, transition, section: str("A section's name (made when new); \"\" for none.") }, ["id", "slide"]),
  },
  {
    name: "move_slide", also: "deck_ops",
    description: "Move a slide: after another, or to a number.",
    inputSchema: obj({ id, slide, after: str("The slide to put it after; 0: first."), to: { type: "integer", description: "Its new number, from 1." } }, ["id", "slide"]),
  },
  {
    name: "remove_slide", also: "deck_ops",
    description: "Remove a slide. Only when the user asks, or one you made yourself.",
    inputSchema: obj({ id, slide, base: str("Only after a refusal, when the user still wants it gone: the base get_deck {html: true} prints.") }, ["id", "slide"]),
  },
  {
    name: "set_deck", also: "deck_ops",
    description: "Set a deck's size (what is placed by position scales with it), background, or theme.css: the fonts, colours and text styles of every slide (its :root alone: rest kept).",
    inputSchema: obj({ id, size: str("16:9, 4:3, or one with 1080 as its short side, like 1728x1080."), background: str("A CSS colour."), theme_css: { type: "string" }, theme_base: baseArg("project/theme.css", "read_file") }, ["id"]),
  },
];

export function makeSlideTools({ client, artifactLink, agent, ToolError, seen = makeSeen() }) {
  const pretty = say;
  const base = (aid) => `/api/artifacts/${enc(aid)}`;

  async function deckOf(aid, read = null) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", base(aid));
    if (a.type !== "slides") throw new ToolError(`${aid} is a ${a.type}; this tool works on slides`);
    const d = await client.call("GET", `${base(aid)}/deck${read ? `?read=${enc(JSON.stringify(read))}` : ""}`);
    return { a, d };
  }
  // A slide named by id, file or number.
  function find(d, ref, what = "slide") {
    if (ref == null || ref === "") throw new ToolError(`${what} is needed`);
    const list = d.deck.slides;
    const s = list.find((x) => x.id === String(ref) || x.file === String(ref)) || (/^\d+$/.test(String(ref)) ? list[Number(ref) - 1] : null);
    if (!s) throw new ToolError(`no slide ${JSON.stringify(ref)}; the deck has ${list.length} slide${list.length === 1 ? "" : "s"}${list.length ? `: ${list.slice(0, 30).map((x, i) => `${i + 1} ${x.id}`).join(", ")}${list.length > 30 ? ", ..." : ""}` : ""}`);
    return s;
  }
  const afterOf = (d, ref) => {
    if (ref == null || ref === "") return {};
    if (String(ref) === "0") return { index: 0 };
    return { after: find(d, ref, "after").id };
  };
  const readSlide = async (aid, file) => (await client.call("GET", `${base(aid)}/files/project/${enc(file)}`, null, { raw: true })).toString("utf8");
  const slidePath = (file) => `project/${file}`, notesPath = (sid) => `notes/${sid}`, THEME = "project/theme.css";
  // A range of a sheet, for a chart or a number drawn from it: {rows: as shown, values: what the cells hold, at, sheet}; with
  // at (when the slide read it), where its cells are now (viewer/chart-line.js valuesGot).
  async function sheetRows(sheet, tab, range, at = null) {
    try { return valuesGot(await client.call("GET", `${base(sheet)}/sheet/values?${new URLSearchParams({ range, raw: "1", ...(tab ? { sheet: tab } : {}), ...(at ? { since: `${at.run}:${at.seq}` } : {}) })}`)); }
    catch (e) { throw new Error(/^no |not found|404/i.test(e.message) ? `no sheet ${sheet} (from.sheet is a sheet's id)` : e.message); }
  }
  // What a chart on this deck is drawn with: its theme's colours and font, or its design system's by name.
  async function chartLook(aid, d) {
    let css = "", sy = null;
    try { css = (await client.call("GET", `${base(aid)}/files/${THEME}`, null, { raw: true })).toString("utf8"); } catch {}
    try { sy = await client.call("GET", `${base(aid)}/system`); } catch {}
    return systemLook({ ...lookOf(css, d.deck.background), slideW: sizeOf(d.deck.size).w }, sy);
  }
  // The deck's charts from before it had its design system's colours (viewer/deck-looks.js chartsOnSystem), drawn in them
  // when draw is true: what the answer of use_design_system says of them, "" when there are none.
  async function olderCharts(aid, draw) {
    const { d } = await deckOf(aid), look = await chartLook(aid, d), found = [];
    if (!look.system) return "";
    for (let i = 0; i < d.deck.slides.length; i += 8) await Promise.all(d.deck.slides.slice(i, i + 8).map(async (s, k) => {
      const text = await readSlide(aid, s.file).catch(() => ""), r = /data-oa-chart/.test(text) ? chartsOnSystem(text, look) : { n: 0 };
      if (r.n) found.push({ at: i + k, s, n: r.n, html: r.html, base: contentHash(text), read: seen.get(aid, slidePath(s.file)) === contentHash(text) });
    }));
    if (!found.length) return "";
    found.sort((a, b) => a.at - b.at);
    const n = found.reduce((x, f) => x + f.n, 0), where = `${n} chart${n === 1 ? "" : "s"} on slide${found.length === 1 ? "" : "s"} ${found.map((f) => f.at + 1).join(", ")}`;
    if (!draw) return ` ${where} ${n === 1 ? "was" : "were"} drawn before and keep${n === 1 ? "s its" : " their"} colours; charts: true draws ${n === 1 ? "it" : "them"} in the system's.`;
    const r = await ops(aid, found.map((f) => ({ op: "slide.html", slide: f.s.id, html: f.html, base: f.base })));
    // (a slide it had read as it was counts as read as it is now)
    for (const f of found) if (f.read) seen.wrote(aid, slidePath(f.s.file), r.bases?.[f.s.file] ?? r.hashes?.[f.s.file]);
    return ` ${where} ${n === 1 ? "is" : "are"} drawn in its colours now; undo_change takes that back.`;
  }
  // An empty <svg data-oa-chart> in a slide's html drawn (viewer/chart-from.js), with its numbers or a sheet's.
  // said: a list the kinds of the charts drawn go in, as what the tool answers says they became
  async function withCharts(aid, d, html, said = null) {
    if (typeof html !== "string" || !/data-oa-(chart|from)/.test(html)) return html;
    // A number from a sheet's cell or sum, written empty, gets the sheet's number.
    if (/data-oa-from/.test(html)) {
      const f = await fillFigures(html, { get: sheetRows });
      if (f.problems.length) throw new ToolError(`Nothing was written: ${f.problems.join("; ")}`);
      html = f.html;
      if (!/data-oa-chart/.test(html)) return html;
    }
    const look = await chartLook(aid, d);
    const r = await drawCharts(html, { get: sheetRows, look });
    if (r.problems.length) throw new ToolError(`Nothing was written: ${r.problems.join("; ")}`);
    if (said) for (const k of r.kinds) said.push(kindSaid(k) || agentKind(k));
    return r.html;
  }
  async function ops(aid, list, extra = {}) {
    return client.call("POST", `${base(aid)}/deck/ops`, { ops: list, client: "mcp", as: "agent", name: agent() || "Agent", ...extra });
  }
  // --slide-bg in theme.css is only a fallback: the deck's own background is set over it. Written there anew by an agent
  // giving the theme its colours, it becomes the deck's background, or it would never show. A colour of the theme's own
  // (var(--name)) is read from the same text. Answers {background}, or {} when the theme says nothing new of it.
  async function groundOf(aid, was, now) {
    // (what it says for the dark or for print, in an @media, isn't the deck's)
    const said = (css, name) => rootValue(css, `--${name}`) ?? new RegExp(`(?:^|[\\s;{])--${name}\\s*:\\s*([^;}]+)`).exec(css)?.[1].trim();
    const read = (all) => { const css = topCss(all); let v = said(css, "slide-bg"); for (let k = 0, m; k < 4 && (m = /^var\(\s*--([\w-]+)\s*\)$/.exec(v || "")); k++) v = said(css, m[1]) || (k = 4, v); return v; };
    const to = read(now);
    if (!to || to === read(was)) return {};
    const { d } = await deckOf(aid);
    if (d.deck.background === to) return {};
    await ops(aid, [{ op: "deck.update", background: to }]);
    return { background: to };
  }
  const STYLES = /\.t-(?:display|h1|h2|h3|body)\b/;
  // The words of the deck's other files, where a font of the theme's may be named: its slides, a component, a stylesheet
  // or a script of its own. Null when they can't all be read.
  async function otherWords(aid) {
    try {
      const list = (await client.call("GET", `${base(aid)}/files`)).map((f) => f.path).filter((p) => p.startsWith("project/") && p !== THEME && /\.(html?|css|m?js|jsx?|json|svg)$/i.test(p));
      let out = "";
      for (const p of list) out += (await client.call("GET", `${base(aid)}/files/${p.split("/").map(enc).join("/")}`, null, { raw: true })).toString("utf8");
      return out;
    } catch { return null; }
  }
  // css put into the deck's theme. Nothing else in it changes, so it needs no reading first; ground: --slide-bg becomes
  // the deck's background, unless one was given.
  async function addTheme(aid, css, ground = true) {
    for (let again = false; ; again = true) {
      const cur = await client.call("GET", `${base(aid)}/files/${THEME}`, null, { raw: true }).catch((e) => { if (/^no file/.test(e.message)) return null; throw e; });
      const was = cur?.toString("utf8") ?? "", from = contentHash(cur);
      let now = themeWith(was, css);
      if (themeWith(was, css, "") !== now) now = themeWith(was, css, await otherWords(aid));      // (a font may go: only then are they read)
      try { await client.call("PUT", `${base(aid)}/files/${THEME}?${new URLSearchParams({ as: "agent", name: agent() || "Agent", base: from })}`, now, { raw: true, type: "text/css" }); } catch (e) { if (isStale(e) && !again) continue; throw e; }
      if (was === themeCss() || seen.get(aid, THEME) === from) seen.wrote(aid, THEME, contentHash(now));
      return { theme: "written, the rest of the theme kept", ...(ground ? await groundOf(aid, was, now) : {}) };
    }
  }
  // What a slide's whole html, or all of its notes, is written over: the base given, else the last read, else what is
  // there when there is nothing in it to lose.
  async function slideBase(aid, d, s, given, tool) {
    const from = given ?? seen.get(aid, slidePath(s.file));
    if (from != null) return from;
    // Only a slide as its layout left it, or an empty one, has nothing to lose (a chart drawn in svg has no words).
    const cur = await readSlide(aid, s.file);
    const layout = s.layout || /layout-([\w-]+)/.exec(bodyClass(cur))?.[1];
    const plain = LAYOUT_IDS.includes(layout) ? layoutHtml(layout) : null;
    if (cur.trim() && cur !== plain && cur !== layoutHtml("blank")) throw new ToolError(unreadText(`slide ${s.id}`, `Read it with get_deck (html: true, slide: "${s.id}")`, tool));
    return d.hashes[s.file];
  }
  function notesBase(aid, s, given, tool) {
    const from = given ?? seen.get(aid, notesPath(s.id));
    if (from == null && s.notes) throw new ToolError(unreadText(`slide ${s.id}'s notes`, `Read them with get_deck (slide: "${s.id}")`, tool));
    return from ?? contentHash("");
  }
  const copier = makeCopier({ client, agent, ToolError });
  // A slide as it is, for add_slide: {html, more: the fields that go with it, notes, said}.
  async function copied(aid, { a, d }, ref, from) {
    if (ref == null) throw new ToolError("from goes with copy_of: the slide to copy there");
    const other = from != null && from !== aid, src = other ? await deckOf(from) : { a, d }, s = find(src.d, ref, "copy_of");
    let html = rescaleSlide(liftAside(await readSlide(src.a.id, s.file)).html, src.d.deck.size, d.deck.size), said = [];
    if (other) { const got = await copier.bring(from, aid, [html]); html = got.fix(html); said = [...copier.systems(src.a, a), ...got.notes]; }
    return { html, notes: s.notes || null, said, more: { ...(s.layout ? { layout: s.layout } : {}), ...(s.transition ? { transition: s.transition } : {}) }, after: other ? null : s };
  }

  const handlers = {
    async get_deck({ id: aid, html, slide: only }) {
      const at = only == null ? null : find((await deckOf(aid)).d, only).id, { a, d } = await deckOf(aid, { html: !!html, ...(at ? { slide: at } : {}) });
      const { deck } = d;
      const list = only != null ? [find(d, only)] : deck.slides;
      const slides = [];
      for (const s of list) {
        const text = await readSlide(aid, s.file).catch(() => "");
        const hash = html ? seen.note(aid, slidePath(s.file), contentHash(text)) : null;
        const notesHash = seen.note(aid, notesPath(s.id), contentHash(s.notes || ""));
        const words = slideParts(text).map((p) => p.image ? (p.empty ? `[picture placeholder]` : `[picture ${p.src}]`)
          : p.missing && !p.words ? `[missing: ${p.placeholder}${p.chart ? `; its numbers: ${chartWords(p.chart)}` : ""}]` : p.chart ? `[${agentKind(p.chart.type)} chart${p.chart.title ? ` "${p.chart.title}"` : ""}: ${chartWords(p.chart)}]`
          : p.shape && !p.words ? `[shape ${p.shape}]` : p.empty ? `[placeholder: ${p.placeholder}]` : p.words);
        // a slide on a layout of the deck's own PowerPoint file says that layout's name
        const own = s.pptxLayout && Array.isArray(deck.pptxLayouts) ? deck.pptxLayouts.find((l) => l.part === s.pptxLayout)?.name : null;
        const layout = own || s.layout || /layout-([\w-]+)/.exec(bodyClass(text))?.[1] || null;
        // A chart drawn from a sheet that now says otherwise.
        const behind = /data-oa-chart/.test(text) ? (await staleCharts(text, sheetRows)).map((c) => `"${c.spec.title || "chart"}" (sheet ${c.spec.from.sheet} ${c.spec.from.range}): ${c.changes.join("; ")}`) : [];
        const numbers = /data-oa-from/.test(text) ? (await staleFigures(text, sheetRows)).map((f) => `${sayFigure(f)} (sheet ${f.from.sheet})`) : [];
        slides.push({
          number: deck.slides.indexOf(s) + 1, id: s.id, file: s.file, ...(layout ? { layout } : {}), words,
          notes: s.notes || "", ...(s.notes ? { notes_base: notesHash } : {}), ...(s.skip ? { skip: true } : {}), ...(s.transition ? { transition: s.transition } : {}),
          ...(s.section ? { section: deck.sections.find((x) => x.id === s.section)?.name || s.section } : {}),
          ...(behind.length ? { charts_behind_their_sheet: behind } : {}),
          ...(numbers.length ? { numbers_behind_their_sheet: numbers } : {}),
          ...(html ? { base: hash, html: text } : {}),
        });
      }
      const on = await userOn(client, aid), picked = a.readOnly ? {} : await selectedNow(client, aid);
      return pretty({
        ...(on ? { the_user: on } : {}), ...picked,
        deck: `${a.title} (${aid})`, url: artifactLink(aid), size: `${deck.size} (${d.w} × ${d.h})`, background: deck.background,
        versions: await versionCount(client, aid),
        ...(a.designSystem ? { designSystem: { id: a.designSystem, url: artifactLink(a.designSystem), note: `Every slide loads this design system's tokens.css first and takes its ground, ink, accent, lines and body font: use var(--name) and its type classes. Read it with get_design_system ${a.designSystem}.` } } : {}),
        sections: deck.sections.map((s) => s.name || s.id),
        ...(Array.isArray(deck.pptxLayouts) && deck.pptxLayouts.length ? { its_powerpoint_layouts: { names: [...new Set(deck.pptxLayouts.map((l) => l.name).filter(Boolean))], note: "This deck came from a PowerPoint file, and these are that file's own layouts. A new slide \"in their template\": add_slide with layout set to one of these names (and text, as for a layout of ours); it goes out to PowerPoint on that layout. Don't copy a slide to get a layout." } } : {}),
        slides,
        ...(deck.slides.length ? {} : { tip: "The deck is empty: add_slide with layout \"title\" makes the first slide." }),
      });
    },

    async add_slide({ id: aid, layout, text, html, after, notes, transition: tr, copy_of, from }) {
      const at = await deckOf(aid), { d } = at, isCopy = copy_of != null || from != null;
      if (isCopy && (layout != null || text != null || html != null)) throw new ToolError("copy_of copies a slide as it is: leave layout, text and html out, and change the copy after");
      const place = afterOf(d, after), copy = isCopy ? await copied(aid, at, copy_of, from) : null;
      if (copy) { html = copy.html; notes ??= copy.notes; }
      // A bare <aside> or <aside class="notes"> is speaker notes (as in reveal.js): it goes to the notes, not on the slide.
      const charts = [];
      if (html != null) { const l = liftAside(html); html = await withCharts(aid, d, l.html, charts); if (l.notes) notes = notes ? `${notes}\n\n${l.notes}` : l.notes; }
      if (layout == null && html == null) layout = "blank";
      const op = { op: "slide.add", ...(layout != null ? { layout } : {}), ...(text ? { text } : {}), ...(html != null ? { html } : {}), ...place, ...copy?.more };
      // Beside the original, it is in its section too.
      if (copy?.after && after == null) Object.assign(op, { after: copy.after.id, ...(copy.after.section ? { section: copy.after.section } : {}) });
      if (notes != null) op.notes = notes;
      if (tr != null) op.transition = tr;
      const r = await ops(aid, [op]);
      const made = r.results[0];
      const s = r.deck.slides.find((x) => x.id === made.id);
      if (s) { seen.wrote(aid, slidePath(s.file), r.bases?.[s.file]); seen.wrote(aid, notesPath(s.id), contentHash(s.notes || "")); }
      // The first slide from a layout, on the look every new deck has: a small model left ten decks in it.
      const plain = layout != null && html == null && !d.deck.slides.length && !at.a.designSystem && (await client.call("GET", `${base(aid)}/files/${THEME}`, null, { raw: true }).catch(() => "")).toString("utf8") === themeCss();
      return pretty({ added: made.id, number: made.index + 1, of: r.deck.slides.length, ...(plain ? { next: 'The deck still has the plain theme, dark on white like any other. Give it this talk\'s look now, taken from its subject: deck_ops deck.update {theme_css: ":root { --font: ...; --ink: ...; --ink-2: ...; --accent: ...; --slide-bg: ... }"}, with an @import for a web font; the rest of the theme is kept.' } : {}), ...(charts.length ? { charts_drawn_as: charts } : {}), ...(copy?.said.length ? { notes: copy.said } : {}), url: `${artifactLink(aid)}#slide-${made.id}` });
    },

    async write_slide({ id: aid, slide: ref, html, base: given }) {
      let { d } = await deckOf(aid);
      const s = find(d, ref);
      if (typeof html !== "string" || !html.trim()) throw new ToolError("html is needed: the slide's whole file");
      const how = `Read it with get_deck (html: true, slide: "${s.id}")`;
      const from = await slideBase(aid, d, s, given, "write_slide");
      const l = liftAside(html), charts = [];
      l.html = await withCharts(aid, d, l.html, charts);
      let r;
      for (let tries = 0; ; tries++) {
        const notes = d.deck.slides.find((x) => x.id === s.id)?.notes || "";
        const batch = [{ op: "slide.html", slide: s.id, html: l.html, base: from }];
        // Notes written in the slide go after the ones that are there.
        if (l.notes) batch.push({ op: "slide.update", slide: s.id, notes: notes ? `${notes}\n\n${l.notes}` : l.notes, notesBase: contentHash(notes) });
        try { r = await ops(aid, batch); break; } catch (e) {
          if (!isStale(e)) throw e;
          // Only the notes moved meanwhile: put these after the newest.
          if (/notes changed/.test(e.message) && tries < 3) { ({ d } = await deckOf(aid)); continue; }
          throw new ToolError(staleText(`slide ${s.id}`, how, "write_slide"));
        }
      }
      const hash = seen.wrote(aid, slidePath(s.file), r.bases?.[s.file] ?? r.hashes[s.file]);
      if (l.notes) seen.note(aid, notesPath(s.id), null);
      return pretty({ written: s.id, number: r.deck.slides.findIndex((x) => x.id === s.id) + 1, base: hash, ...(charts.length ? { charts_drawn_as: charts } : {}), url: `${artifactLink(aid)}#slide-${s.id}` });
    },

    async update_slide({ id: aid, slide: ref, notes, notes_base: given, skip, transition: tr, section }) {
      const { d } = await deckOf(aid);
      const s = find(d, ref);
      const op = { op: "slide.update", slide: s.id }, batch = [op];
      const how = `Read them with get_deck (slide: "${s.id}")`;
      if (notes != null) { op.notes = notes; op.notesBase = notesBase(aid, s, given, "update_slide"); }
      if (skip != null) op.skip = !!skip;
      if (tr != null) op.transition = tr;
      let made = null;
      if (section === "") op.section = null;
      else if (section != null) {
        const hit = d.deck.sections.find((x) => x.id === section || x.name.toLowerCase() === String(section).toLowerCase());
        // A new section is made in the same write, so a refused change leaves no empty one behind.
        if (!hit) batch.unshift({ op: "section.add", id: (made = `sec${crypto.randomBytes(5).toString("hex")}`), name: section });
        op.section = hit ? hit.id : made;
      }
      if (Object.keys(op).length === 2) throw new ToolError("give notes, skip, transition or section to change");
      // The section it was the last slide of goes: the page wouldn't show it, and get_deck would go on listing it.
      let emptied = null;
      if ("section" in op && s.section && s.section !== op.section && !d.deck.slides.some((x) => x !== s && x.section === s.section)) {
        batch.push({ op: "section.remove", id: s.section });
        emptied = d.deck.sections.find((x) => x.id === s.section)?.name || s.section;
      }
      let r;
      try { r = await ops(aid, batch); } catch (e) {
        if (isStale(e)) throw new ToolError(staleText(`slide ${s.id}'s notes`, how, "update_slide"));
        throw e;
      }
      const base = notes != null ? seen.wrote(aid, notesPath(s.id), contentHash(r.deck.slides.find((x) => x.id === s.id)?.notes || "")) : null;
      // (said: a section someone else may have made goes with its last slide)
      return pretty({ updated: s.id, ...(made ? { new_section: made } : {}), ...(emptied != null ? { section_gone: `“${emptied}” had no other slide, so it went` } : {}), ...(base ? { notes_base: base } : {}) });
    },

    async move_slide({ id: aid, slide: ref, after, to }) {
      const { d } = await deckOf(aid);
      const s = find(d, ref);
      let place;
      if (to != null) place = { index: Math.max(0, Number(to) - 1) };
      else if (after != null) place = afterOf(d, after);
      else throw new ToolError("give after (a slide, or 0 for first) or to (a number)");
      const r = await ops(aid, [{ op: "slide.move", slide: s.id, ...place }]);
      return pretty({ moved: s.id, number: r.results[0].index + 1 });
    },

    async remove_slide({ id: aid, slide: ref, base: given }) {
      const { d } = await deckOf(aid);
      const s = find(d, ref), from = given ?? seen.get(aid, slidePath(s.file));
      let r;
      try { r = await ops(aid, [{ op: "slide.remove", slide: s.id, ...(from != null ? { base: from } : {}) }]); } catch (e) {
        if (!isStale(e)) throw e;
        // Changed since by this agent alone (another chat of its, a second connection): its own, so it goes.
        const w = await whoChanged(client, aid, seen.when(aid, slidePath(s.file)), agent() || "Agent");
        if (!w.own) throw new ToolError(`Nothing was removed: ${w.by ? `${w.by} changed slide ${s.id}` : `slide ${s.id} changed`} since you read it. Read it with get_deck (slide, html: true), ask whether it can still go, then call remove_slide (or deck_ops, slide.remove) with the base that read prints.`);
        r = await ops(aid, [{ op: "slide.remove", slide: s.id }]);
      }
      return pretty({ removed: s.id, left: r.deck.slides.length });
    },

    async set_deck({ id: aid, size, background, theme_css, theme_base: given }) {
      await deckOf(aid);
      const out = {};
      const how = "Read it with read_file (path: \"project/theme.css\")";
      let from = null, was = null, part = false;
      if (theme_css != null) {
        if (typeof theme_css !== "string" || !theme_css.trim()) throw new ToolError("theme_css is the whole theme.css as text");
        const cur = await client.call("GET", `${base(aid)}/files/${THEME}`, null, { raw: true }).catch((e) => { if (/^no file/.test(e.message)) return null; throw e; });
        was = cur?.toString("utf8") ?? "";
        part = !STYLES.test(theme_css) && STYLES.test(was) && /:root\s*\{[^{}]*\}/.test(was);
        from = given ?? seen.get(aid, THEME);
        if (from == null && !part) {
          if (cur != null && cur.toString("utf8").trim() && cur.toString("utf8") !== themeCss()) throw new ToolError(unreadText("the deck's theme.css", how, "set_deck"));
          from = contentHash(cur);
        }
        // Refused before anything else changes.
        if (!part && !sameBase(from, cur)) throw new ToolError(staleText("the deck's theme.css", how, "set_deck"));
      }
      if (size != null || background != null) {
        const op = { op: "deck.update" };
        if (size != null) op.size = size;
        if (background != null) op.background = background;
        const r = await ops(aid, [op]);
        Object.assign(out, { size: r.deck.size, background: r.deck.background });
      }
      if (part) Object.assign(out, await addTheme(aid, theme_css, background == null));
      else if (theme_css != null) {
        const q = new URLSearchParams({ as: "agent", name: agent() || "Agent", base: from });
        try { await client.call("PUT", `${base(aid)}/files/${THEME}?${q}`, theme_css, { raw: true, type: "text/css" }); } catch (e) {
          const said = Object.keys(out).length ? " (The size and background were set.)" : "";
          if (isStale(e)) throw new ToolError(staleText("the deck's theme.css", how, "set_deck") + said);
          throw new ToolError(e.message + said);
        }
        out.theme = "written";
        out.theme_base = seen.wrote(aid, THEME, contentHash(theme_css));
        if (background == null) Object.assign(out, await groundOf(aid, was, theme_css));
      }
      if (!Object.keys(out).length) throw new ToolError("give size, background or theme_css");
      return pretty({ ...out, url: artifactLink(aid) });
    },
  };
  return { handlers, deck: { deckOf, find, ops, slideBase, notesBase, withCharts, groundOf, addTheme, olderCharts } };
}
