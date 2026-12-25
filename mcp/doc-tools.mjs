// OpenRender MCP tools for docs: read a tab as Markdown, write or edit it, suggest changes the person accepts or
// rejects, and the version history. Every call goes through the server's HTTP API (lib/http.mjs), as the agent,
// so the person's open page shows each change at once and keeps their own words.

import { contentHash } from "../lib/base.mjs";
import { docChartsShown, docChartsTaken, chartLinesTaken } from "../viewer/chart-kinds.js";

// The pieces of a doc an edit names, with a chart's type as it is kept: only a piece that is a chart's, by its fence or
// another of a chart's settings beside its type line, so a line of words that starts with "Type:" stays as it is.
const CHART_PIECE = /```+[ \t]*chart|^[ \t]*(title|id|caption|alt|width|from|line)[ \t]*:/im;
const chartEdits = (list) => (Array.isArray(list) ? list.map((e) => (e && typeof e === "object" ? Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === "string" && ["find", "replace", "insert", "markdown", "append"].includes(k) && CHART_PIECE.test(v) ? chartLinesTaken(v) : v])) : e)) : list);
import { parseDoc, wordCount } from "../viewer/doc-md.js";
import { pendingIn } from "../viewer/doc-pending.js";
import { artName, artProblem } from "../viewer/doc-art.js";
import { applyEdits, changesSaid } from "../viewer/doc-edits.js";
import { deadLinks, lostPictures, roughPages } from "../viewer/doc-text.js";
import { makeSeen, baseArg, isStale, staleText, unreadText } from "./seen.mjs";
import { say } from "./say.mjs";
import { selectedNow } from "./selected.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string" };
const tab = str("Id or title; else the first.");

const edit = {
  type: "object",
  description: "One of: {find, replace}, {after_heading, insert}, {replace_section, markdown}, {move_section, before | after}, {fill, markdown}, {append}. Headings are named by their words; a section runs to the next heading of its level or above.",
  properties: {
    find: str("Exact Markdown from get_doc, there once unless all."), replace: str("\"\" removes it."),
    all: { type: "boolean" },
    after_heading: str("insert goes right under this heading."), insert: { type: "string" },
    replace_section: str("markdown replaces all under this heading, and the heading too when it starts with one."), markdown: str("For replace_section or fill (\"\" takes the placeholder out)."),
    move_section: str("This heading's section moves, as it is now. Not in suggest_doc."), before: str("The heading it goes in front of."), after: str("The heading whose section it goes behind."),
    fill: str("A [[pending: …]] placeholder's intent or its start."), under: str("fill, when two say the same: its heading."),
    append: str("At the tab's end."),
  },
  additionalProperties: false,
};
const edits = { type: "array", description: "Applied in order, all or none.", items: edit };
// What a client pays for: the forms in a line; readArgs holds each edit to edit's fields.
const said = { type: "array", description: "In order, all or none: {find, replace, all?} (exact, there once unless all), {after_heading, insert}, {replace_section, markdown}, {move_section, before|after}, {fill: a pending's start, markdown}, {append}; a heading by its words.", items: { type: "object" } };
// The same fields, said once: suggest_doc's reader has edit_doc's schema beside it.
const bare = { type: "array", items: { ...edit, description: "See edit_doc.", properties: Object.fromEntries(Object.entries(edit.properties).filter(([k]) => !["move_section", "before", "after"].includes(k)).map(([k, v]) => [k, { type: v.type }])) } };

export const DOC_TOOLS = [
  {
    name: "get_doc",
    description: "A doc's tab as Markdown, its tabs and base: GitHub's plus callouts (> [!note]), <details>, [[toc]], dates, [[select: A | *B]], ```chart and ```mermaid (keep their id line); see the docs skill.",
    inputSchema: obj({ id, tab, suggestions: { type: "boolean" }, version: { type: "string" }, plain: { type: "boolean", description: "Plain text; without tab the whole doc." } }, ["id"]),
  },
  {
    name: "write_doc",
    description: "Replace a whole tab, or add one (tab: \"new\"). A long doc: headings first, each with [[pending: what goes here]], then fill them with edit_doc.",
    inputSchema: obj({ id, tab: str("Id, title or \"new\"; else the first."), title: { type: "string" }, markdown: { type: "string" }, base: baseArg("the tab", "get_doc") }, ["id", "markdown"]),
  },
  {
    name: "edit_doc",
    description: "Change part of a tab on its latest text, keeping the user's words. The answer says what others changed (keep it) and what's left to fill.",
    inputSchema: obj({ id, tab, edits: said, suggest: { type: "boolean", description: "As suggestions: if asked, or on the user's words." } }, ["id", "edits"]),
    reads: { edits },
  },
  {
    name: "suggest_doc", also: "edit_doc",
    description: "edit_doc's edits as suggestions the user accepts or rejects: when they ask for them, or on words they wrote.",
    inputSchema: obj({ id, tab, edits: { type: "array", items: { type: "object" } } }, ["id", "edits"]),
    reads: { edits: bare },
  },
  {
    name: "answer_suggestion",
    description: "Reply to a suggestion in a doc, change or take back your own; only the user accepts one.",
    inputSchema: obj({ id, suggestion: { type: "string" }, reply: { type: "string" }, edit: { type: "object", description: "One, in place of yours." }, withdrawn: { type: "boolean", description: "false brings it back." } }, ["id", "suggestion"]),
  },
  {
    name: "set_doc_page",
    description: "A doc's page: wide (for wide tables; print follows) and fonts.",
    inputSchema: obj({ id, wide: { type: "boolean" }, fonts: { type: "object", description: "serif, sans, mono, Arial, Georgia...", properties: { headings: { type: "string" }, body: { type: "string" } }, additionalProperties: false } }, ["id"]),
  },
  {
    name: "export_doc", also: "get_doc",
    description: "A doc, or one tab, as plain text without Markdown's marks (charts as tables, diagrams as code), to read over or paste. For a Word, PDF, HTML or Markdown file: export_artifact.",
    inputSchema: obj({ id, tab: str("One tab (id or title). The whole doc when left out.") }, ["id"]),
  },
  {
    name: "list_versions",
    description: "Versions, newest first: when, who, what changed; get_sheet reads one.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "restore_version",
    description: "Earlier version back, only if asked; part: one doc part with those words; own: undo_change",
    inputSchema: obj({ id, version: { type: "string" }, base: str("A code render: from get_code."), part: { type: "string" } }, ["id", "version"]),
  },
];

// How long ago, in words an agent maps onto "this morning": "40 min ago", "8 h 5 min ago", "3 days ago".
export function agoOf(ms) {
  if (!(ms >= 0)) return "just now";
  const min = Math.round(ms / 60000), h = Math.floor(min / 60), d = Math.floor(h / 24);
  if (min < 1) return "just now";
  if (min < 60) return `${min} min ago`;
  if (h < 48) return `${h} h${min % 60 ? ` ${min % 60} min` : ""} ago`;
  return `${d} days ago`;
}

export function makeDocTools({ when = (t) => t, client, artifactLink, agent, ToolError, seen = makeSeen() }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const pretty = say;
  const base = (aid) => `/api/artifacts/${enc(aid)}/doc`;

  // Every type keeps versions, all at /api/artifacts/<id>/versions.
  async function versionsBase(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.readOnly) throw new ToolError(`${aid} is a pulled canvas and keeps no versions; duplicate_artifact makes an editable copy`);
    return { base: `/api/artifacts/${enc(aid)}`, type: a.type };
  }

  async function docOf(aid) {
    if (aid == null || aid === "") throw new ToolError("id is needed");
    const a = await client.call("GET", `/api/artifacts/${enc(aid)}`);
    if (a.type !== "doc") throw new ToolError(`${aid} is a ${a.type}; this tool works on docs`);
    return a;
  }

  async function tabId(aid, t, info = null) {
    if (t == null || t === "") return null;
    info ||= await client.call("GET", base(aid));
    const hit = info.tabs.find((x) => x.id === t) || info.tabs.find((x) => x.title.toLowerCase() === String(t).toLowerCase());
    if (!hit) throw new ToolError(`no tab ${JSON.stringify(t)}; the tabs are ${info.tabs.map((x) => `${x.id} (${x.title})`).join(", ")}`);
    return hit.id;
  }

  function checkEdits(list) {
    if (!Array.isArray(list) || !list.length) throw new ToolError("edits is a list with at least one edit, e.g. [{\"find\": \"old words\", \"replace\": \"new words\"}]");
  }

  // Charts and diagrams in a tab that can't be drawn and links that go nowhere, so the agent that wrote them can put them
  // right.
  async function problemsIn(aid, tid, { markdown, tabs }) {
    const drawn = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}/check`).then((r) => r.problems || [], () => []);
    const blocks = parseDoc(markdown), problems = [...drawn, ...deadLinks(blocks, tabs)];
    if (markdown.includes("assets/")) problems.push(...lostPictures(blocks, (await client.call("GET", `/api/artifacts/${enc(aid)}/files`)).map((f) => f.path)));
    return problems.length ? { problems } : {};
  }

  // The charts an edit suggests that don't draw, or not as meant; they are in no tab yet, so nothing else says it.
  function suggested(markdown, list) {
    let made;
    try { made = applyEdits(markdown, list); } catch { return {}; }
    const all = (md) => parseDoc(md).filter((b) => b.type === "chart"), was = new Set(all(markdown).map((b) => b.text));
    const problems = all(made).filter((b) => !was.has(b.text)).map((b) => ({ name: artName(b), problem: artProblem(b) })).filter((x) => x.problem);
    return problems.length ? { problems } : {};
  }

  // How long a tab of any length is, so nobody has to export it to find out.
  function lengthOf(markdown, wide) {
    const blocks = parseDoc(markdown), { words } = wordCount(blocks);
    return words > 1500 ? { length: `${words.toLocaleString("en-US")} words, about ${roughPages(blocks, wide)} pages as a PDF` } : {};
  }

  // The text of a tab as this connection last read or wrote it, and when: what others wrote since is told with the next
  // answer. (Gone after a reconnect, and on the hosted site, where every request is on its own: then nothing is said.)
  const known = new Map(), keyOf = (aid, tid) => `${aid}\0${tid}`;
  function know(aid, tid, text) {
    const k = keyOf(aid, tid);
    known.delete(k); known.set(k, { text, at: Date.now() });
    if (known.size > 40) known.delete(known.keys().next().value);
  }
  // {changedSinceYouRead: {by, where: [a line each]}} when `text` isn't what was known; by: everyone else in the versions
  // since (a version holds up to a minute, so it may name someone who wrote just before the read).
  async function news(aid, tid, text, after = []) {
    const was = known.get(keyOf(aid, tid));
    if (!was || was.text === text && !after.length) return {};
    const { said, more } = changesSaid(was.text, text), all = [...said, ...after.filter((l) => !said.includes(l))];
    if (!all.length) return {};
    const vs = await client.call("GET", `${base(aid)}/versions`).catch(() => []), me = as().name;
    const by = [...new Set(vs.filter((v) => Date.parse(v.at) >= was.at).flatMap((v) => (v.authors?.length ? v.authors : [v.author])).filter((a) => a && !(a.kind === "agent" && a.name === me)).map((a) => (a.kind === "agent" ? `${a.name} (agent)` : a.name === "You" ? "the user" : a.name)))];
    return { changedSinceYouRead: { ...(by.length ? { by: by.join(", ") } : {}), where: more ? [...all, `and ${more} more place${more === 1 ? "" : "s"}: get_doc shows the tab`] : all } };
  }
  // Edits of one tab sent side by side go one after another, so that one is never told of the other as someone else's.
  const line = new Map();
  function inTurn(k, fn) {
    const p = (line.get(k) || Promise.resolve()).then(fn, fn), done = p.then(() => {}, () => {}).then(() => { if (line.get(k) === done) line.delete(k); });
    line.set(k, done);
    return p;
  }
  // What is left to write in a tab, for the result of a write; nothing when no placeholder is left.
  const toCome = (md) => { const left = pendingIn(parseDoc(md)).map((p) => p.intent); return left.length ? { stillToCome: left } : {}; };

  // The fonts the page offers (viewer/doc-bars.js), under the names it keeps them by.
  const FONTS = ["serif", "sans", "mono", "Arial", "Courier New", "Georgia", "Helvetica", "Times New Roman", "Verdana"];
  const fontOf = (v) => FONTS.find((f) => f.toLowerCase() === String(v).trim().toLowerCase()) || v;
  const pageSaid = ({ wide, fonts }) => `Page: ${wide ? "wide" : "the usual width"}, headings ${fonts?.headings || "serif"}, body ${fonts?.body || "sans"}`;

  // A tab as it was in an earlier version, and what that version changed in it. It is no base to write on.
  async function older(a, version, t, suggestions) {
    if (suggestions) throw new ToolError("suggestions aren't kept in versions; leave version out to see the ones that are open");
    const v = await client.call("GET", `${base(a.id)}/versions/${enc(version)}`), tid = (await tabId(a.id, t, v)) || v.tabs[0].id;
    const md = v.md[tid] ?? "", was = v.previous?.md?.[tid], { said, more } = was == null || was === md ? { said: [], more: 0 } : changesSaid(was, md);
    return [
      `Doc “${a.title}” (${a.id}) as it was in version ${v.id}, ${when(v.at)}, by ${(v.authors?.length ? v.authors : [v.author]).filter(Boolean).map((x) => x.name + (x.kind === "agent" ? " (agent)" : "")).join(", ")}${v.current ? "; that is how it is now" : ""}`,
      `Tab ${tid} “${v.tabs.find((x) => x.id === tid).title}”; tabs then: ${v.tabs.map((x) => `${x.id} “${x.title}”`).join(", ")}`,
      ...(said.length ? [`What it changed in this tab:\n${said.map((l) => `- ${l}`).join("\n")}${more ? `\n- and ${more} more place${more === 1 ? "" : "s"}` : ""}`] : []),
      ...(v.current ? [] : ["Only to read: to put a part of it back, edit_doc on the doc as it is now."]),
      "---",
    ].join("\n") + `\n${md || "(this tab was empty)\n"}`;
  }

  const handlers = {
    async set_doc_page({ id: aid, wide, fonts: given }) {
      await docOf(aid);
      const fonts = given && Object.fromEntries(Object.entries(given).filter(([, v]) => v != null).map(([k, v]) => [k, fontOf(v)]));
      const other = Object.keys(fonts || {}).filter((k) => !["headings", "body"].includes(k));
      if (other.length) throw new ToolError(`Nothing was set: fonts has headings and body, not ${other.join(", ")}`);
      if (wide === undefined && !Object.keys(fonts || {}).length) throw new ToolError("say what to set: wide, fonts or both");
      const r = await client.call("PATCH", base(aid), { ...(wide !== undefined ? { wide } : {}), ...(fonts ? { fonts } : {}), ...as() });
      const own = [...new Set(Object.values(fonts || {}).filter((f) => !FONTS.includes(f)))];
      return pretty({ ...r, ...(own.length ? { note: `${own.join(" and ")} ${own.length === 1 ? "isn't a font" : "aren't fonts"} the page has: only a computer with ${own.length === 1 ? "it" : "them"} installed shows ${own.length === 1 ? "it" : "them"}, the others show Sans. The ones it has: ${FONTS.join(", ")}` } : {}), url: artifactLink(aid) });
    },

    async answer_suggestion({ id: aid, suggestion, reply, edit: one, withdrawn }) {
      await docOf(aid);
      if (reply == null && one == null && withdrawn == null) throw new ToolError("say what to do: reply, edit or withdrawn");
      if (withdrawn != null && (reply != null || one != null)) throw new ToolError("withdrawn goes alone: the card is gone with it, or comes back as it was");
      if (reply != null && !reply.trim()) throw new ToolError("reply is the words of your reply");
      const at = `${base(aid)}/suggestions/${enc(suggestion)}`, out = { suggestion };
      if (withdrawn != null) Object.assign(out, await client.call("POST", `${at}/${withdrawn ? "reject" : "restore"}`, as()).then(() => ({ withdrawn, ...(withdrawn ? { tell: "withdrawn: false brings it back" } : {}) })));
      if (one != null) {
        const it = (await client.call("GET", `${base(aid)}/suggestions?describe=1`)).find((s) => s.id === suggestion), was = it?.what;
        const { id: _same, ...now } = await client.call("PATCH", at, { edit: one, ...as() });
        Object.assign(out, { now, ...(was ? { was } : {}), ...(it?.tab ? suggested((await client.call("GET", `${base(aid)}/tabs/${enc(it.tab)}`)).markdown, [one]) : {}) });
      }
      if (reply != null) { await client.call("POST", `${at}/replies`, { text: reply, ...as() }); out.replied = true; }
      return pretty({ ...out, url: artifactLink(aid) });
    },

    async export_doc({ id: aid, tab: t }) {
      await docOf(aid);
      const tid = await tabId(aid, t);
      return client.call("GET", `${base(aid)}/export?format=txt${tid ? `&tab=${enc(tid)}` : ""}`, undefined, { raw: true }).then(String);
    },

    async get_doc({ id: aid, tab: t, suggestions, version, plain }) {
      if (plain) { if (version) throw new ToolError("plain is the doc as it is now; leave version out"); return this.export_doc({ id: aid, tab: t }); }
      const a = await docOf(aid);
      if (version) return older(a, version, t, suggestions);
      const info = await client.call("GET", `${base(aid)}?read=1`);
      const tid = (await tabId(aid, t, info)) || info.tabs[0].id;
      const r = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`);
      const hash = seen.note(aid, `doc/${r.tab}.md`, contentHash(r.markdown));
      const { changedSinceYouRead: ch } = await news(aid, r.tab, r.markdown);
      know(aid, r.tab, r.markdown);
      const tabs = r.tabs.map((x) => `${x.id} “${x.title}”${x.id === r.tab ? " (this one)" : ""}`).join(", ");
      const { selected: picked } = a.readOnly ? {} : await selectedNow(client, aid);
      const sg = await client.call("GET", `${base(aid)}/suggestions?describe=1&tab=${enc(r.tab)}`);
      // Whose words these are: the user's own are changed as suggestions unless they asked for a change outright (the docs
      // skill says so, but an agent on the site's connector may never read it).
      const wrote = whoWrote(info);
      const head = [
        `Doc “${a.title}” (${aid}) · ${artifactLink(aid)}`,
        `Tab ${r.tab} “${r.title}”; tabs: ${tabs}`,
        pageSaid(info),
        `base: ${hash}`,
        sg.length ? `${sg.length} suggestion${sg.length === 1 ? "" : "s"} waiting for the user${suggestions ? " (listed after the text)" : " (get_doc with suggestions: true lists them)"}` : null,
        picked ? `Selected: ${picked}` : null,
        wrote,
        ch ? `Changed${ch.by ? ` by ${ch.by}` : ""} since you last read it:\n${ch.where.map((l) => `- ${l}`).join("\n")}` : null,
        "---",
      ].filter(Boolean).join("\n");
      // a chart lying across reads as type: bar across, as an agent says it (viewer/chart-kinds.js); writes take it back
      let out = `${head}\n${docChartsShown(r.markdown) || "(this tab is empty)\n"}`;
      if (suggestions && sg.length) {
        out += "\n--- suggestions\n" + sg.map((s) => `${s.id} by ${s.by}${s.section ? ` in “${s.section}”` : ""}${s.lost ? " (waits: its line was taken out, or changed along with one like it)" : s.gone ? " (its words are gone)" : ""}: ${s.what}${s.replies.length ? `\n  replies: ${s.replies.map((x) => `${x.from}: ${x.text}`).join(" | ")}` : ""}`).join("\n");
      }
      return out;
    },

    async write_doc({ id: aid, tab: t, title, markdown, base: given }) {
      await docOf(aid);
      if (typeof markdown !== "string") throw new ToolError("markdown is needed: the tab's whole text");
      markdown = docChartsTaken(markdown);
      let tid, from;
      if (t === "new") {
        const n = await client.call("POST", `${base(aid)}/tabs`, { title: title || undefined, ...as() });
        tid = n.tab;
        from = contentHash("");
      } else {
        tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
        from = given ?? seen.get(aid, `doc/${tid}.md`);
      }
      const how = `Read it with get_doc (tab: "${tid}")`, alt = "To change part of it, edit_doc works on the latest text and keeps the rest.";
      if (from == null) {
        const cur = (await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`)).markdown;
        if (cur.trim()) throw new ToolError(unreadText(`tab ${tid}`, how, "write_doc", alt));
        from = contentHash(cur);
      }
      let r;
      try { r = await client.call("PUT", `${base(aid)}/tabs/${enc(tid)}`, { markdown, base: from, client: "mcp", ...as() }); } catch (e) {
        if (isStale(e)) throw new ToolError(staleText(`tab ${tid}`, how, "write_doc", alt));
        throw e;
      }
      const hash = seen.wrote(aid, `doc/${tid}.md`, contentHash(markdown));
      know(aid, tid, markdown);
      const { tabs, wide } = await client.call("GET", base(aid));
      return pretty({ tab: tid, written: !r.unchanged, version: r.version, base: hash, ...lengthOf(markdown, wide), ...toCome(markdown), ...(await problemsIn(aid, tid, { markdown, tabs })), url: artifactLink(aid) });
    },

    async edit_doc({ id: aid, tab: t, edits: list, suggest }) {
      if (suggest) return handlers.suggest_doc({ id: aid, tab: t, edits: list });
      await docOf(aid);
      checkEdits(list);
      list = chartEdits(list);
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      return inTurn(keyOf(aid, tid), async () => {
        const at = `${base(aid)}/tabs/${enc(tid)}`, { markdown: was } = await client.call("GET", at);
        const read = known.get(keyOf(aid, tid))?.text;
        const r = await client.call("POST", `${at}/edits`, { edits: list, client: "mcp", ...(read != null && read !== was ? { read } : {}), ...as() });
        seen.advance(aid, `doc/${tid}.md`, r.before, r.base);
        const now = await client.call("GET", at), still = (hash, text) => hash == null || hash === contentHash(text);
        // What the edits alone make of the text read before them. Someone who typed in the moment between shows as the
        // difference from it.
        let mine = null;
        if (!still(r.before, was) || !still(r.base, now.markdown)) try { mine = applyEdits(was, list); } catch {}
        const others = await news(aid, tid, was, mine == null ? [] : changesSaid(mine, now.markdown).said);
        know(aid, tid, now.markdown);
        return pretty({ tab: tid, changed: r.changed, version: r.version, ...others, ...lengthOf(now.markdown, now.wide), ...toCome(now.markdown), ...(await problemsIn(aid, tid, now)), url: artifactLink(aid) });
      });
    },

    async suggest_doc({ id: aid, tab: t, edits: list }) {
      await docOf(aid);
      checkEdits(list);
      list = chartEdits(list);
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      const { markdown: now } = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`);
      const r = await client.call("POST", `${base(aid)}/tabs/${enc(tid)}/edits`, { edits: list, suggest: true, client: "mcp", ...as() });
      const others = await news(aid, tid, now);
      if (known.has(keyOf(aid, tid))) know(aid, tid, now);
      return pretty({ tab: tid, suggestions: r.suggestions, ...(r.note ? { note: r.note } : {}), ...suggested(now, list), ...others, tell: "The user sees each one with Accept and Reject; get_doc with suggestions: true shows which are still open.", url: artifactLink(aid) });
    },

    // (used by get_doc)
    async list_versions({ id: aid }) {
      const { base: b } = await versionsBase(aid);
      const list = await client.call("GET", `${b}/versions?read=0`);
      // The person this is for, by name where the server has one (the site: their account's name; here "You"): their
      // versions say so, or a version of theirs reads as someone else's words.
      let you = null;
      try { you = (await client.call("GET", `/api/artifacts/${enc(aid)}/comments`))?.user?.name || null; } catch {}
      const who = (x) => x.name + (x.kind === "agent" ? " (agent)" : you && you !== "You" && x.name === you ? " (the user)" : "");
      const now = Date.now();
      return pretty(list.map((v) => ({ version: v.id, ...(v.name ? { name: v.name } : {}), at: when(v.at), ago: agoOf(now - Date.parse(v.at)), by: (v.authors?.length ? v.authors : [v.author]).filter(Boolean).map(who).join(", "), kind: [...new Set((v.authors?.length ? v.authors : [v.author]).filter(Boolean).map((x) => x.kind))].join(", ") || v.author?.kind, ...(v.changes ? { changes: v.changes } : {}), ...(v.current ? { current: true } : {}), ...(v.restoredFrom ? { restoredFrom: v.restoredFrom } : {}), ...(v.undoOf ? { undid: v.undid ? `${v.undid}'s change` : `the undo of ${v.putBack}'s change` } : {}) })));
    },

    async restore_version({ id: aid, version, base: hash, part }) {
      const { base: b, type } = await versionsBase(aid);
      if (!version) throw new ToolError("version is needed: an id from list_versions");
      if (part != null && type === "doc") {
        const r = await client.call("POST", `${b}/doc/versions/${enc(version)}/put-back`, { ...as(), part });
        for (const k of known.keys()) if (k.startsWith(`${aid}\0`)) known.delete(k);
        return pretty({ put: `${r.put} is back ${r.where}`, newVersion: r.version, url: artifactLink(aid) });
      }
      const r = await client.call("POST", `${b}/versions/${enc(version)}/restore`, { ...as(), ...(hash ? { base: hash } : {}) });
      // (Its own doing: no news to it.)
      for (const k of known.keys()) if (k.startsWith(`${aid}\0`)) known.delete(k);
      if (type === "doc") return pretty({ restored: r.restored, newVersion: r.version, tabs: r.tabs.map((x) => x.id), url: artifactLink(aid) });
      return pretty({ restored: r.restored ?? version, newVersion: r.version, ...(r.unchanged ? { note: "that is the current version already" } : {}), url: artifactLink(aid) });
    },
  };

  // Whose words a doc has, with what that means for edit_doc: "Written by the user; changed since by Claude (agent)...". It
  // is the one's who wrote it first: a word the user mended in an agent's doc doesn't make it theirs, only that word.
  function whoWrote({ authors }) {
    if (!Array.isArray(authors) || !authors.some((x) => x.kind !== "agent")) return null;
    const say = (x) => (x.kind === "agent" ? `${x.name} (agent)` : x.you || x.name === "You" ? "the user" : x.name), some = (l) => [...new Set(l.map(say))].join(", ");
    const people = authors.filter((x) => x.kind !== "agent"), agents = authors.filter((x) => x.kind === "agent");
    if (authors[0].kind === "agent") return `Written by ${say(authors[0])}; changed since by ${some(people)}: keep those changes.`;
    return `Written by ${some(people)}${agents.length ? `; changed since by ${some(agents)}` : ""}. Words the user wrote are changed with suggest: true, unless they asked you to change them outright.`;
  }

  // A doc's tabs, for the page tools shared with designs and whiteboards.
  const tabs = {
    async rename(aid, t, title) {
      const r = await client.call("PATCH", `${base(aid)}/tabs/${enc(await tabId(aid, t))}`, { title, ...as() });
      return pretty({ tab: r.tab, title: r.title, url: artifactLink(aid, `#tab=${enc(r.tab)}`) });
    },
    async remove(aid, t, given) {
      const info = await client.call("GET", base(aid)), tid = await tabId(aid, t, info), how = `Read it with get_doc (tab: "${tid}")`, what = `tab ${tid}`;
      if (info.tabs.length < 2) throw new ToolError("Nothing was deleted: a doc keeps at least one tab. delete_artifact moves the whole doc to the trash");
      let from = given ?? seen.get(aid, `doc/${tid}.md`);
      if (from == null) {
        if ((await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`)).markdown.trim()) throw new ToolError(`Nothing was deleted: there is text in ${what}, and it isn't clear that you read it as it is now. If you just did, call remove_page again with the base that read printed. Else: ${how} first.`);
        from = contentHash("");
      }
      try {
        const q = new URLSearchParams({ base: from, ...as() }), r = await client.call("DELETE", `${base(aid)}/tabs/${enc(tid)}?${q}`);
        return `Deleted tab ${tid} “${r.title}”${r.suggestions ? ` with the ${r.suggestions === 1 ? "suggestion" : `${r.suggestions} suggestions`} in it` : ""}. undo_change brings it back as it was.`;
      } catch (e) {
        if (isStale(e)) throw new ToolError(`Nothing was deleted: ${what} changed since you read it. ${how} and see what is new, then ask the user, or call remove_page again with the new base.`);
        throw e;
      }
    },
  };

  return { handlers, tabs };
}
