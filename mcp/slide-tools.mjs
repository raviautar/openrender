// OpenRender MCP tools for slides: read a deck, add, write, change, move and remove slides, and set the deck's
// size, background and theme. Every call goes through the server's HTTP API (POST /api/artifacts/<id>/deck/ops),
// as small operations on the latest deck, so a person editing the same deck keeps their work and sees each change.

import crypto from "node:crypto";
import { LAYOUTS, LAYOUT_IDS, layoutKeys, slideParts, bodyClass, layoutHtml, themeCss, TEXT_STYLES } from "../viewer/slide-layouts.js";
import { contentHash, sameBase } from "../lib/base.mjs";
import { makeSeen, baseArg, isStale, staleText, unreadText } from "./seen.mjs";

const enc = encodeURIComponent;
// How many versions the artifact keeps (list_versions lists them).
async function versionCount(client, aid) { try { return (await client.call("GET", `/api/artifacts/${enc(aid)}/versions`)).length; } catch { return 0; } }
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string", description: "The deck's id, as list_artifacts or create_artifact gives it." };
const slide = str("The slide: its id (from get_deck) or its number (1 is the first).");
const transition = { type: "string", enum: ["none", "fade", "push", "magic"], description: "How the slide comes in when presenting: none, fade, push, or magic (Magic move: elements both slides show, matched by id or the same words, move and resize; the rest fade)." };
const layoutHelp = LAYOUTS.map((l) => `${l.id}${layoutKeys(l).length ? ` (${layoutKeys(l).map((k) => k.key).join(", ")})` : ""}`).join("; ");
const styleHelp = TEXT_STYLES.map((s) => `${s.cls} ${s.name} ${s.size}px`).join(", ");

export const SLIDE_TOOLS = [
  {
    name: "get_deck",
    description: "A deck of slides: its size, background, sections, and each slide's number, id, layout, its words in reading order (empty placeholders shown as [placeholder: …]), notes and whether it is skipped. html: true adds each slide's file. Read it before you change a deck: the user edits it too.",
    inputSchema: obj({ id, html: { type: "boolean", description: "Also give each slide's whole HTML file." }, slide: str("Only this slide (id or number).") }, ["id"]),
  },
  {
    name: "add_slide",
    description: `Add a slide: from a layout with its placeholders filled (text: {key: words}; a list for points, rows of cells for a table), or from your own html (a whole file, or markup for the slide's body). Layouts and their keys: ${layoutHelp}. A slide is 1920 × 1080 (16:9) or 1440 × 1080 (4:3) and loads the deck's theme.css, with the text styles ${styleHelp}. Goes at the end unless after names a slide.`,
    inputSchema: obj({
      id, layout: { type: "string", enum: LAYOUT_IDS, description: "The layout. Leave it out with html." },
      text: { type: "object", description: "Words for the layout's placeholders by key (or by the placeholder's words), e.g. {\"title\": \"Q3 in one line\", \"points\": [\"Revenue up\", \"Churn down\"]}.", additionalProperties: true },
      html: str("Your own slide: a whole HTML file (keep <link rel=\"stylesheet\" href=\"./theme.css\"> and <script src=\"./support.js\">), or markup for its body, which is a flex column with padding."),
      after: str("The slide (id or number) to put it after; 0 puts it first."), notes: str("Speaker notes."), transition,
    }, ["id"]),
  },
  {
    name: "write_slide",
    description: "Replace a slide's whole HTML file. Read it first (get_deck with html: true): your write is refused if the slide changed since you read it, so the user's edits are never lost; read it again and redo your change.",
    inputSchema: obj({ id, slide, html: str("The slide's whole HTML file, or markup for its body."), base: baseArg("the slide's html", "get_deck (html: true)") }, ["id", "slide", "html"]),
  },
  {
    name: "update_slide",
    description: "Change a slide's speaker notes, skip it in the presentation, set its transition or its section (a section's name, made when new; \"\" takes it out of its section).",
    inputSchema: obj({ id, slide, notes: str("Speaker notes: all of them, so start from what get_deck shows."), notes_base: baseArg("the notes, as notes_base", "get_deck"), skip: { type: "boolean", description: "Skip the slide when presenting and exporting." }, transition, section: str("The section's name or id; \"\" for none.") }, ["id", "slide"]),
  },
  {
    name: "move_slide",
    description: "Move a slide: after another slide, or to a position (1 is first).",
    inputSchema: obj({ id, slide, after: str("The slide (id or number) to put it after; 0 puts it first."), to: { type: "integer", description: "The new number of the slide (1 is first)." } }, ["id", "slide"]),
  },
  {
    name: "remove_slide",
    description: "Remove a slide and its file. Only when the user asked for it.",
    inputSchema: obj({ id, slide }, ["id", "slide"]),
  },
  {
    name: "set_deck",
    description: "Set the deck's size (16:9 or 4:3; things placed by position move and scale with it), its background (a CSS colour) or its whole theme.css (fonts, colours and the eight text styles .t-display .t-h1 .t-h2 .t-h3 .t-lead .t-eyebrow .t-body .t-caption; every slide uses it).",
    inputSchema: obj({ id, size: { type: "string", enum: ["16:9", "4:3"] }, background: str("A CSS colour, e.g. #ffffff."), theme_css: str("The deck's whole theme.css. Read it first with read_file, project/theme.css."), theme_base: baseArg("project/theme.css", "read_file") }, ["id"]),
  },
  {
    name: "turn_into",
    description: "Make a new doc or design from a deck, beside it; the deck stays as it is. A doc gets one section per slide (the title as a heading, the words as paragraphs and lists, tables, pictures, the speaker notes quoted under Notes; skipped slides left out). A design gets one artboard per slide at the deck's size, in rows, each a copy of the slide, titled “Slide n: <title>”. Returns the new artifact's id and link.",
    inputSchema: obj({ id, to: { type: "string", enum: ["doc", "design"], description: "doc or design." } }, ["id", "to"]),
  },
];

export function makeSlideTools({ client, artifactLink, agent, ToolError, seen = makeSeen() }) {
  const pretty = (v) => JSON.stringify(v, null, 2);
  const base = (aid) => `/api/artifacts/${enc(aid)}`;

  async function deckOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", base(aid));
    if (a.type !== "slides") throw new ToolError(`${aid} is a ${a.type}; this tool works on slides`);
    const d = await client.call("GET", `${base(aid)}/deck`);
    return { a, d };
  }
  // A slide named by id, file or number.
  function find(d, ref, what = "slide") {
    if (ref == null || ref === "") throw new ToolError(`${what} is needed`);
    const list = d.deck.slides;
    const s = list.find((x) => x.id === String(ref) || x.file === String(ref)) || (/^\d+$/.test(String(ref)) ? list[Number(ref) - 1] : null);
    if (!s) throw new ToolError(`no slide ${JSON.stringify(ref)}; the deck has ${list.length} slide${list.length === 1 ? "" : "s"}${list.length ? `: ${list.map((x, i) => `${i + 1} ${x.id}`).join(", ")}` : ""}`);
    return s;
  }
  const afterOf = (d, ref) => {
    if (ref == null || ref === "") return {};
    if (String(ref) === "0") return { index: 0 };
    return { after: find(d, ref, "after").id };
  };
  const readSlide = async (aid, file) => (await client.call("GET", `${base(aid)}/files/project/${enc(file)}`, null, { raw: true })).toString("utf8");
  const slidePath = (file) => `project/${file}`, notesPath = (sid) => `notes/${sid}`, THEME = "project/theme.css";
  async function ops(aid, list, extra = {}) {
    return client.call("POST", `${base(aid)}/deck/ops`, { ops: list, client: "mcp", as: "agent", name: agent() || "Agent", ...extra });
  }

  const handlers = {
    async get_deck({ id: aid, html, slide: only }) {
      const { a, d } = await deckOf(aid);
      const { deck } = d;
      const list = only != null ? [find(d, only)] : deck.slides;
      const slides = [];
      for (const s of list) {
        const text = await readSlide(aid, s.file).catch(() => "");
        const hash = html ? seen.note(aid, slidePath(s.file), contentHash(text)) : null;
        const notesHash = seen.note(aid, notesPath(s.id), contentHash(s.notes || ""));
        const words = slideParts(text).map((p) => p.image ? (p.empty ? `[picture placeholder]` : `[picture ${p.src}]`)
          : p.shape && !p.words ? `[shape ${p.shape}]` : p.empty ? `[placeholder: ${p.placeholder}]` : p.words);
        const layout = s.layout || /layout-([\w-]+)/.exec(bodyClass(text))?.[1] || null;
        slides.push({
          number: deck.slides.indexOf(s) + 1, id: s.id, file: s.file, ...(layout ? { layout } : {}), words,
          notes: s.notes || "", ...(s.notes ? { notes_base: notesHash } : {}), ...(s.skip ? { skip: true } : {}), ...(s.transition ? { transition: s.transition } : {}),
          ...(s.section ? { section: deck.sections.find((x) => x.id === s.section)?.name || s.section } : {}),
          ...(html ? { base: hash, html: text } : {}),
        });
      }
      return pretty({
        deck: `${a.title} (${aid})`, url: artifactLink(aid), size: `${deck.size} (${d.w} × ${d.h})`, background: deck.background,
        versions: await versionCount(client, aid),
        ...(a.designSystem ? { designSystem: { id: a.designSystem, url: artifactLink(a.designSystem), note: `Every slide loads this design system's tokens.css first and takes its ground, ink, accent, lines and body font: use var(--name) and its type classes. Read it with get_design_system ${a.designSystem}.` } } : {}),
        sections: deck.sections.map((s) => s.name || s.id), slides,
        ...(deck.slides.length ? {} : { tip: "The deck is empty: add_slide with layout \"title\" makes the first slide." }),
      });
    },

    async add_slide({ id: aid, layout, text, html, after, notes, transition: tr }) {
      const { d } = await deckOf(aid);
      // A bare <aside> or <aside class="notes"> is speaker notes (as in reveal.js): it goes to the notes, not on the slide.
      if (html != null) { const l = liftAside(html); html = l.html; if (l.notes) notes = notes ? `${notes}\n\n${l.notes}` : l.notes; }
      if (layout == null && html == null) layout = "blank";
      const op = { op: "slide.add", ...(layout != null ? { layout } : {}), ...(text ? { text } : {}), ...(html != null ? { html } : {}), ...afterOf(d, after) };
      if (notes != null) op.notes = notes;
      if (tr != null) op.transition = tr;
      const r = await ops(aid, [op]);
      const made = r.results[0];
      const s = r.deck.slides.find((x) => x.id === made.id);
      if (s) { seen.wrote(aid, slidePath(s.file), r.bases?.[s.file]); seen.wrote(aid, notesPath(s.id), contentHash(s.notes || "")); }
      return pretty({ added: made.id, number: made.index + 1, of: r.deck.slides.length, url: `${artifactLink(aid)}#slide-${made.id}` });
    },

    async write_slide({ id: aid, slide: ref, html, base: given }) {
      let { d } = await deckOf(aid);
      const s = find(d, ref);
      if (typeof html !== "string" || !html.trim()) throw new ToolError("html is needed: the slide's whole file");
      const how = `Read it with get_deck (html: true, slide: "${s.id}")`;
      const from = given ?? seen.get(aid, slidePath(s.file));
      if (from == null) {
        // Only a slide as its layout left it, or an empty one, has nothing to lose (a chart drawn in svg has no words).
        const cur = await readSlide(aid, s.file);
        const layout = s.layout || /layout-([\w-]+)/.exec(bodyClass(cur))?.[1];
        const plain = LAYOUT_IDS.includes(layout) ? layoutHtml(layout) : null;
        if (cur.trim() && cur !== plain && cur !== layoutHtml("blank")) throw new ToolError(unreadText(`slide ${s.id}`, how, "write_slide"));
      }
      const l = liftAside(html);
      let r;
      for (let tries = 0; ; tries++) {
        const notes = d.deck.slides.find((x) => x.id === s.id)?.notes || "";
        const batch = [{ op: "slide.html", slide: s.id, html: l.html, base: from ?? d.hashes[s.file] }];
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
      return pretty({ written: s.id, number: r.deck.slides.findIndex((x) => x.id === s.id) + 1, base: hash, url: `${artifactLink(aid)}#slide-${s.id}` });
    },

    async update_slide({ id: aid, slide: ref, notes, notes_base: given, skip, transition: tr, section }) {
      const { d } = await deckOf(aid);
      const s = find(d, ref);
      const op = { op: "slide.update", slide: s.id }, batch = [op];
      const how = `Read them with get_deck (slide: "${s.id}")`;
      if (notes != null) {
        const from = given ?? seen.get(aid, notesPath(s.id));
        if (from == null && s.notes) throw new ToolError(unreadText(`slide ${s.id}'s notes`, how, "update_slide"));
        op.notes = notes;
        op.notesBase = from ?? contentHash("");
      }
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
      let r;
      try { r = await ops(aid, batch); } catch (e) {
        if (isStale(e)) throw new ToolError(staleText(`slide ${s.id}'s notes`, how, "update_slide"));
        throw e;
      }
      const base = notes != null ? seen.wrote(aid, notesPath(s.id), contentHash(r.deck.slides.find((x) => x.id === s.id)?.notes || "")) : null;
      return pretty({ updated: s.id, ...(made ? { new_section: made } : {}), ...(base ? { notes_base: base } : {}) });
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

    async remove_slide({ id: aid, slide: ref }) {
      const { d } = await deckOf(aid);
      const s = find(d, ref);
      const r = await ops(aid, [{ op: "slide.remove", slide: s.id }]);
      return pretty({ removed: s.id, left: r.deck.slides.length });
    },

    async set_deck({ id: aid, size, background, theme_css, theme_base: given }) {
      await deckOf(aid);
      const out = {};
      const how = "Read it with read_file (path: \"project/theme.css\")";
      let from = null;
      if (theme_css != null) {
        if (typeof theme_css !== "string" || !theme_css.trim()) throw new ToolError("theme_css is the whole theme.css as text");
        const cur = await client.call("GET", `${base(aid)}/files/${THEME}`, null, { raw: true }).catch((e) => { if (/^no file/.test(e.message)) return null; throw e; });
        from = given ?? seen.get(aid, THEME);
        if (from == null) {
          if (cur != null && cur.toString("utf8").trim() && cur.toString("utf8") !== themeCss()) throw new ToolError(unreadText("the deck's theme.css", how, "set_deck"));
          from = contentHash(cur);
        }
        // Refused before anything else changes.
        if (!sameBase(from, cur)) throw new ToolError(staleText("the deck's theme.css", how, "set_deck"));
      }
      if (size != null || background != null) {
        const op = { op: "deck.update" };
        if (size != null) op.size = size;
        if (background != null) op.background = background;
        const r = await ops(aid, [op]);
        Object.assign(out, { size: r.deck.size, background: r.deck.background });
      }
      if (theme_css != null) {
        const q = new URLSearchParams({ as: "agent", name: agent() || "Agent", base: from });
        try { await client.call("PUT", `${base(aid)}/files/${THEME}?${q}`, theme_css, { raw: true, type: "text/css" }); } catch (e) {
          const said = Object.keys(out).length ? " (The size and background were set.)" : "";
          if (isStale(e)) throw new ToolError(staleText("the deck's theme.css", how, "set_deck") + said);
          throw new ToolError(e.message + said);
        }
        out.theme = "written";
        out.theme_base = seen.wrote(aid, THEME, contentHash(theme_css));
      }
      if (!Object.keys(out).length) throw new ToolError("give size, background or theme_css");
      return pretty({ ...out, url: artifactLink(aid) });
    },

    async turn_into({ id: aid, to }) {
      await deckOf(aid);
      if (to !== "doc" && to !== "design") throw new ToolError("to is doc or design");
      const r = await client.call("POST", `${base(aid)}/turn-into`, { to, as: "agent", name: agent() || "Agent" });
      return pretty({ id: r.id, type: r.type, title: r.title, url: artifactLink(r.id), tell: "Give the user this link. The deck is unchanged." });
    },
  };
  return { handlers };
}

// A slide's speaker-notes asides (a bare <aside>, or <aside class="notes">, as in reveal.js), taken out:
// {html without them, notes (their words)}. An aside with another class (a sidebar, a callout) stays on the slide.
export function liftAside(html) {
  const notes = [];
  const out = String(html).replace(/<aside(?:\s+class\s*=\s*(["'])(?:[^"']*\s)?notes(?:\s[^"']*)?\1)?\s*>([\s\S]*?)<\/aside>\s*/gi, (_, q, inner) => {
    const words = inner.replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|li|div)>/gi, "\n").replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&")
      .split("\n").map((x) => x.trim()).filter(Boolean).join("\n");
    if (words) notes.push(words);
    return "";
  });
  return { html: out, notes: notes.join("\n\n") };
}
