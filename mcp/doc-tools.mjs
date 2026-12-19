// OpenRender MCP tools for docs: read a tab as Markdown, write or edit it, suggest changes the person accepts or
// rejects, and the version history. Every call goes through the server's HTTP API (lib/http.mjs), as the agent,
// so the person's open page shows each change at once and keeps their own words.

import { contentHash } from "../lib/base.mjs";
import { parseDoc, wordCount } from "../viewer/doc-md.js";
import { pendingIn } from "../viewer/doc-pending.js";
import { applyEdits, changesSaid } from "../viewer/doc-edits.js";
import { deadLinks, roughPages } from "../viewer/doc-text.js";
import { makeSeen, baseArg, isStale, staleText, unreadText } from "./seen.mjs";
import { say } from "./say.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string" };
const tab = str("The tab's id (t1) or title. The first when left out.");

const edit = {
  type: "object",
  description: "One of: {find, replace}, {after_heading, insert}, {replace_section, markdown}, {move_section, before | after}, {fill, markdown}, {append}. Headings are named by their words; a section runs to the next heading of its level or above.",
  properties: {
    find: str("Exact Markdown from get_doc; must be there once unless all."), replace: str("\"\" removes it."),
    all: { type: "boolean", description: "Every place it is." },
    after_heading: str("Insert goes right under this heading."), insert: { type: "string" },
    replace_section: str("Markdown replaces all under this heading, and the heading itself when it starts with the same one."), markdown: str("For replace_section or fill (\"\" takes the placeholder away)."),
    move_section: str("This heading's section moves as it is now, the user's newest words with it. Not in suggest_doc."), before: str("The heading it goes in front of."), after: str("The heading whose whole section it goes behind."),
    fill: str("A [[pending: …]] placeholder's intent or its start. Refused when the user took it out."), under: str("With fill, when two say the same: the heading it is under."),
    append: str("Markdown for the tab's end."),
  },
  additionalProperties: false,
};
const edits = { type: "array", description: "Applied in order, all or none.", items: edit };
// The same fields, said once: suggest_doc's reader has edit_doc's schema beside it.
const bare = { type: "array", description: "Edits as edit_doc takes them; no move_section. Each is made on the tab as it is now.", items: { ...edit, description: "See edit_doc.", properties: Object.fromEntries(Object.entries(edit.properties).filter(([k]) => !["move_section", "before", "after"].includes(k)).map(([k, v]) => [k, { type: v.type }])) } };

export const DOC_TOOLS = [
  {
    name: "get_doc",
    description: "A doc's tab as Markdown, with the list of tabs and the base write_doc takes. Read it before you change it: the user writes in it too. The format is GitHub's Markdown plus callouts (> [!note] text), toggles (<details>), [[toc]], <!-- pagebreak -->, dates (@2026-12-10), dropdowns ([[select: A | *B]]), pictures (assets/x.png), ```chart and ```mermaid blocks (keep their id line: comments find them by it) and {align=center} at a block's end; the docs skill has it all.",
    inputSchema: obj({ id, tab, suggestions: { type: "boolean", description: "Also list the suggestions waiting for the user." } }, ["id"]),
  },
  {
    name: "write_doc",
    description: "Replace a whole tab, or add one (tab: \"new\"). For a part of a tab edit_doc is safer. Refused when the user changed the tab since your base: read it again and redo your change. A longer doc: write the headings first, each with a line [[pending: Goals: what we want this quarter]] (a short intent) where its part goes, then fill them with edit_doc; the user sees what is still to come. The result lists those left in stillToCome, and under problems what can't be drawn and links that go nowhere: fix those.",
    inputSchema: obj({ id, tab: str("The tab (id or title), or \"new\". The first when left out."), title: str("With tab: \"new\": its title."), markdown: str("The tab's whole Markdown."), base: baseArg("the tab", "get_doc") }, ["id", "markdown"]),
  },
  {
    name: "edit_doc",
    description: "Change part of a tab, on its latest text, so what the user writes elsewhere stays. One number of a chart is a find and replace too. The result has changedSinceYouRead (what others wrote here since your last read or write: keep those words), stillToCome (placeholders to fill or take out before you're done) and problems to fix.",
    inputSchema: obj({ id, tab, edits }, ["id", "edits"]),
  },
  {
    name: "suggest_doc",
    description: "Edits as in edit_doc, each landing as a suggestion the user accepts or rejects. For when they asked for suggestions, or for words they wrote themselves.",
    inputSchema: obj({ id, tab, edits: bare }, ["id", "edits"]),
  },
  {
    name: "set_doc_page",
    description: "A doc's page, for the whole doc: wide (room for wide tables, charts and diagrams; print and PDF follow) and fonts. Leave out what stays.",
    inputSchema: obj({ id, wide: { type: "boolean", description: "false: the usual column." }, fonts: { type: "object", description: "serif, sans, mono or a font's name.", properties: { headings: { type: "string" }, body: { type: "string" } }, additionalProperties: false } }, ["id"]),
  },
  {
    name: "export_doc",
    description: "A doc, or one tab, as plain text without Markdown's marks (charts as tables, diagrams as code), to read over or paste. For a Word, PDF, HTML or Markdown file: export_artifact.",
    inputSchema: obj({ id, tab: str("One tab (id or title). The whole doc when left out.") }, ["id"]),
  },
  {
    name: "list_versions",
    description: "An artifact's versions, newest first: when, who, what changed where that is known, which one is current. One holds up to a minute of edits (a code render: every write). Older ones are thinned out.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "restore_version",
    description: "Bring an earlier version back, as a new one, so nothing is lost. Only when the user asks; to take back your own change: undo_change.",
    inputSchema: obj({ id, version: { type: "string" }, base: str("A code render: the hash from get_code.") }, ["id", "version"]),
  },
];

export function makeDocTools({ client, artifactLink, agent, ToolError, seen = makeSeen() }) {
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
    if (a.type !== "doc") throw new ToolError(`${aid} is a ${a.type}; this tool works on docs (get_canvas and get_whiteboard read the others)`);
    return a;
  }

  async function tabId(aid, t) {
    if (t == null || t === "") return null;
    const info = await client.call("GET", base(aid));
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
    const problems = [...drawn, ...deadLinks(parseDoc(markdown), tabs)];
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

  const handlers = {
    async set_doc_page({ id: aid, wide, fonts }) {
      await docOf(aid);
      if (wide === undefined && !fonts) throw new ToolError("say what to set: wide, fonts or both");
      const r = await client.call("PATCH", base(aid), { ...(wide !== undefined ? { wide } : {}), ...(fonts ? { fonts } : {}), ...as() });
      return pretty({ ...r, url: artifactLink(aid) });
    },

    async export_doc({ id: aid, tab: t }) {
      await docOf(aid);
      const tid = await tabId(aid, t);
      return client.call("GET", `${base(aid)}/export?format=txt${tid ? `&tab=${enc(tid)}` : ""}`, undefined, { raw: true }).then(String);
    },

    async get_doc({ id: aid, tab: t, suggestions }) {
      const a = await docOf(aid);
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      const r = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`);
      const hash = seen.note(aid, `doc/${r.tab}.md`, contentHash(r.markdown));
      const { changedSinceYouRead: ch } = await news(aid, r.tab, r.markdown);
      know(aid, r.tab, r.markdown);
      const tabs = r.tabs.map((x) => `${x.id} “${x.title}”${x.id === r.tab ? " (this one)" : ""}`).join(", ");
      const sg = await client.call("GET", `${base(aid)}/suggestions?describe=1&tab=${enc(r.tab)}`);
      const head = [
        `Doc “${a.title}” (${aid}) · ${artifactLink(aid)}`,
        `Tab ${r.tab} “${r.title}”; tabs: ${tabs}`,
        `base: ${hash}`,
        sg.length ? `${sg.length} suggestion${sg.length === 1 ? "" : "s"} waiting for the user${suggestions ? " (listed after the text)" : " (get_doc with suggestions: true lists them)"}` : null,
        ch ? `Changed${ch.by ? ` by ${ch.by}` : ""} since you last read it:\n${ch.where.map((l) => `- ${l}`).join("\n")}` : null,
        "---",
      ].filter(Boolean).join("\n");
      let out = `${head}\n${r.markdown || "(this tab is empty)\n"}`;
      if (suggestions && sg.length) {
        out += "\n--- suggestions\n" + sg.map((s) => `${s.id} by ${s.by}${s.section ? ` in “${s.section}”` : ""}${s.gone ? " (its words are gone)" : ""}: ${s.what}${s.replies.length ? `\n  replies: ${s.replies.map((x) => `${x.from}: ${x.text}`).join(" | ")}` : ""}`).join("\n");
      }
      return out;
    },

    async write_doc({ id: aid, tab: t, title, markdown, base: given }) {
      await docOf(aid);
      if (typeof markdown !== "string") throw new ToolError("markdown is needed: the tab's whole text");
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

    async edit_doc({ id: aid, tab: t, edits: list }) {
      await docOf(aid);
      checkEdits(list);
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      return inTurn(keyOf(aid, tid), async () => {
        const at = `${base(aid)}/tabs/${enc(tid)}`, { markdown: was } = await client.call("GET", at);
        const r = await client.call("POST", `${at}/edits`, { edits: list, client: "mcp", ...as() });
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
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      const { markdown: now } = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`);
      const r = await client.call("POST", `${base(aid)}/tabs/${enc(tid)}/edits`, { edits: list, suggest: true, client: "mcp", ...as() });
      const others = await news(aid, tid, now);
      if (known.has(keyOf(aid, tid))) know(aid, tid, now);
      return pretty({ tab: tid, suggestions: r.suggestions, ...(r.note ? { note: r.note } : {}), ...others, tell: "The user sees each one with Accept and Reject; get_doc with suggestions: true shows which are still open.", url: artifactLink(aid) });
    },

    async list_versions({ id: aid }) {
      const { base: b } = await versionsBase(aid);
      const list = await client.call("GET", `${b}/versions`);
      return pretty(list.map((v) => ({ version: v.id, at: v.at, by: (v.authors?.length ? v.authors : [v.author]).filter(Boolean).map((x) => x.name + (x.kind === "agent" ? " (agent)" : "")).join(", "), kind: v.author?.kind, ...(v.changes ? { changes: v.changes } : {}), ...(v.current ? { current: true } : {}), ...(v.restoredFrom ? { restoredFrom: v.restoredFrom } : {}), ...(v.undoOf ? { undid: v.undid ? `${v.undid}'s change` : `the undo of ${v.putBack}'s change` } : {}) })));
    },

    async restore_version({ id: aid, version, base: hash }) {
      const { base: b, type } = await versionsBase(aid);
      if (!version) throw new ToolError("version is needed: an id from list_versions");
      const r = await client.call("POST", `${b}/versions/${enc(version)}/restore`, { ...as(), ...(hash ? { base: hash } : {}) });
      // (Its own doing: no news to it.)
      for (const k of known.keys()) if (k.startsWith(`${aid}\0`)) known.delete(k);
      if (type === "doc") return pretty({ restored: r.restored, newVersion: r.version, tabs: r.tabs.map((x) => x.id), url: artifactLink(aid) });
      return pretty({ restored: r.restored ?? version, newVersion: r.version, ...(r.unchanged ? { note: "that is the current version already" } : {}), url: artifactLink(aid) });
    },
  };

  return { handlers };
}
