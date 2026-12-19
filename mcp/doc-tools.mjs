// OpenRender MCP tools for docs: read a tab as Markdown, write or edit it, suggest changes the person accepts or
// rejects, and the version history. Every call goes through the server's HTTP API (lib/http.mjs), as the agent,
// so the person's open page shows each change at once and keeps their own words.

import { contentHash } from "../lib/base.mjs";
import { parseDoc } from "../viewer/doc-md.js";
import { pendingIn } from "../viewer/doc-pending.js";
import { makeSeen, baseArg, isStale, staleText, unreadText } from "./seen.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });
const id = { type: "string", description: "The doc's id, as list_artifacts or create_artifact gives it." };
const tab = str("The tab: its id (t1) or its title. Leave it out for the first tab.");

const edit = {
  type: "object",
  description: "One edit. {find, replace}: exact text of the Markdown (copy it from get_doc), replaced; it must be there once unless all is true. {after_heading, insert}: Markdown put right under that heading. {replace_section, markdown}: the section under that heading (up to the next heading of its level or above) replaced; start markdown with the same heading to replace the heading too. {fill, markdown}: the placeholder with that intent (or the only one starting with it) replaced by markdown; refused when it isn't there any more. {append}: Markdown added at the end.",
  properties: {
    find: str("Exact text to find in the tab's Markdown."), replace: str("What it becomes (\"\" removes it)."),
    all: { type: "boolean", description: "With find: replace every place it is." },
    after_heading: str("A heading's words, e.g. Risks."), insert: str("Markdown to put under that heading."),
    replace_section: str("A heading's words: the section to replace."), markdown: str("With replace_section: the section's new Markdown. With fill: what goes where the placeholder is (its heading isn't repeated; \"\" takes the placeholder away)."),
    fill: str("A placeholder's intent, or the start of it, e.g. Goals: the part to write now."),
    append: str("Markdown to add at the end of the tab."),
  },
  additionalProperties: false,
};
const edits = { type: "array", description: "The edits, applied in order, all or none.", items: edit };

export const DOC_TOOLS = [
  {
    name: "get_doc",
    description: "A doc's tab as Markdown, with the list of tabs and its base (write_doc takes it). Read it before you change it: the user writes in it too. The format is CommonMark with GitHub task lists and tables, plus callouts (> [!note] text), toggles (<details><summary>…</summary> … </details>), footnotes ([^1]), [[toc]], dates (@2026-12-10), dropdowns ([[select: A | *B]]), images (![alt](assets/x.png)), charts (a ```chart block: type, title, caption, then CSV), diagrams and timelines (a ```mermaid block), links to other renders ([Title](/a/<id>)) and {align=center} at the end of a block; see the docs skill. A chart's or diagram's id line is how comments find it: keep it. suggestions: true also lists the open suggestions.",
    inputSchema: obj({ id, tab, suggestions: { type: "boolean", description: "Also list the suggestions waiting for the user." } }, ["id"]),
  },
  {
    name: "write_doc",
    description: "Replace a whole tab with your Markdown. Read the tab first (get_doc): your write is refused when the user changed it since you read it, so their words are never lost; read it again and redo your change. The user's open page takes it in without losing what they are typing. For a change to part of a tab, edit_doc is safer. tab: \"new\" with title adds a tab. For a longer doc, write the headings first with a line [[pending: Goals: what we want this quarter]] where each part goes (a short intent, on a line of its own): the user sees what is still to come, can remove one, and no export has them. Then fill them one by one with edit_doc. The result lists the ones left in stillToCome, and charts and diagrams that can't be drawn under problems: fix those.",
    inputSchema: obj({ id, tab: str("The tab (id or title), or \"new\" to add one. Leave it out for the first tab."), title: str("With tab: \"new\": the new tab's title."), markdown: str("The tab's whole Markdown."), base: baseArg("the tab", "get_doc") }, ["id", "markdown"]),
  },
  {
    name: "edit_doc",
    description: "Change part of a tab: find and replace exact text, insert under a heading, replace a section, fill a [[pending: …]] placeholder, or append. Applied to the latest text on the server, so the user's edits elsewhere stay. One number of a chart or one line of a diagram is a find and replace too; keep its id line. The result lists the placeholders left in stillToCome: fill them all, or take out the ones that won't be written, before you say the doc is done.",
    inputSchema: obj({ id, tab, edits }, ["id", "edits"]),
  },
  {
    name: "suggest_doc",
    description: "The same edits as edit_doc, but they land as suggestions the user accepts or rejects (insertions outlined in green, deletions struck through, each with a card), signed with your name. Each edit is one suggestion, made on the tab as it is now: a {find, replace} inside a paragraph shows in place, an {after_heading, insert} right under the heading. Use it when the user asked for suggestions, or for changes to words they wrote themselves.",
    inputSchema: obj({ id, tab, edits }, ["id", "edits"]),
  },
  {
    name: "set_doc_page",
    description: "How a doc's page is set, for the whole doc: wide (room for wide tables, charts and diagrams; print and PDF follow) and its fonts. Leave out what stays. The user sees it at once and can switch it back in the doc's menu.",
    inputSchema: obj({ id, wide: { type: "boolean", description: "true: a wide page; false: the usual column." }, fonts: { type: "object", description: "serif, sans, mono or a font's name.", properties: { headings: str("For headings."), body: str("For the text.") }, additionalProperties: false } }, ["id"]),
  },
  {
    name: "export_doc",
    description: "A doc, or one tab of it, as plain text: what it says without Markdown's marks, charts as their tables, diagrams as their description and their code. For pasting somewhere else, or to read it over. Word, PDF and HTML files: the Export menu on the doc's page, or openrender doc-export.",
    inputSchema: obj({ id, tab: str("One tab (id or title). Leave it out for the whole doc.") }, ["id"]),
  },
  {
    name: "list_versions",
    description: "An artifact's versions, newest first, for every type (designs, whiteboards, docs, slides, sheets, dashboards, design systems, code): when, who (the user or an agent), what changed where that is known, and whether it is the current one. A version holds up to a minute of edits and names everyone who edited in it; in a code render each write by an agent is a version of its own (diff_code compares two). Old ones are thinned: all of the last day, then one an hour for a week, then one a day.",
    inputSchema: obj({ id }, ["id"]),
  },
  {
    name: "restore_version",
    description: "Bring an artifact of any type back to a version from list_versions. It becomes a new version, so nothing is lost. Only when the user asks for it.",
    inputSchema: obj({ id, version: str("The version id from list_versions."), base: str("Code renders only, and needed there: the hash get_code gave you, so a newer edit isn't replaced unseen.") }, ["id", "version"]),
  },
];

export function makeDocTools({ client, artifactLink, agent, ToolError, seen = makeSeen() }) {
  const as = () => ({ as: "agent", name: agent() || "Agent" });
  const pretty = (v) => JSON.stringify(v, null, 2);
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

  // Charts and diagrams in a tab that can't be drawn, so the agent that wrote them can put them right.
  async function problemsIn(aid, tid) {
    try { const { problems } = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}/check`); return problems?.length ? { problems } : {}; } catch { return {}; }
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
      const tabs = r.tabs.map((x) => `${x.id} “${x.title}”${x.id === r.tab ? " (this one)" : ""}`).join(", ");
      const sg = await client.call("GET", `${base(aid)}/suggestions?describe=1&tab=${enc(r.tab)}`);
      const head = [
        `Doc “${a.title}” (${aid}) · ${artifactLink(aid)}`,
        `Tab ${r.tab} “${r.title}”; tabs: ${tabs}`,
        `base: ${hash}`,
        sg.length ? `${sg.length} suggestion${sg.length === 1 ? "" : "s"} waiting for the user${suggestions ? " (listed after the text)" : " (get_doc with suggestions: true lists them)"}` : null,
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
      return pretty({ tab: tid, written: !r.unchanged, version: r.version, base: hash, ...toCome(markdown), ...(await problemsIn(aid, tid)), url: artifactLink(aid) });
    },

    async edit_doc({ id: aid, tab: t, edits: list }) {
      await docOf(aid);
      checkEdits(list);
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      const r = await client.call("POST", `${base(aid)}/tabs/${enc(tid)}/edits`, { edits: list, client: "mcp", ...as() });
      seen.advance(aid, `doc/${tid}.md`, r.before, r.base);
      const { markdown: now } = await client.call("GET", `${base(aid)}/tabs/${enc(tid)}`);
      return pretty({ tab: tid, changed: r.changed, version: r.version, ...toCome(now), ...(await problemsIn(aid, tid)), url: artifactLink(aid) });
    },

    async suggest_doc({ id: aid, tab: t, edits: list }) {
      await docOf(aid);
      checkEdits(list);
      const tid = (await tabId(aid, t)) || (await client.call("GET", base(aid))).tabs[0].id;
      const r = await client.call("POST", `${base(aid)}/tabs/${enc(tid)}/edits`, { edits: list, suggest: true, client: "mcp", ...as() });
      return pretty({ tab: tid, suggestions: r.suggestions, ...(r.note ? { note: r.note } : {}), tell: "The user sees each one with Accept and Reject; get_doc with suggestions: true shows which are still open.", url: artifactLink(aid) });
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
      if (type === "doc") return pretty({ restored: r.restored, newVersion: r.version, tabs: r.tabs.map((x) => x.id), url: artifactLink(aid) });
      return pretty({ restored: r.restored ?? version, newVersion: r.version, ...(r.unchanged ? { note: "that is the current version already" } : {}), url: artifactLink(aid) });
    },
  };

  return { handlers };
}
