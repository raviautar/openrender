// OpenRender MCP tools for what agents changed: list the changes (a burst of writes is one), and take one back without
// touching anything done since (lib/agent-changes.mjs). Every type has them, at /api/artifacts/<id>/agent.

const enc = encodeURIComponent;
const id = { type: "string", description: "The artifact's id, as list_artifacts or create_artifact gives it." };

export const CHANGE_TOOLS = [
  {
    name: "list_changes",
    description: "What agents changed in an artifact, newest first, for every type: your writes less than a minute apart are one change, with what it touched and whether it was undone. change: an id shows that one in full, with the text before and after each part and the later edits it overlaps. Use it to see what you did, or to find the change the user means.",
    inputSchema: { type: "object", properties: { id, change: { type: "string", description: "One change's id, to see it in full." } }, required: ["id"], additionalProperties: false },
  },
  {
    name: "undo_change",
    description: "Take back just one change an agent made (your latest one, unless you name another) and keep everything the user and anyone else did since, in the same doc, sheet, design or deck too. Use it when you got something wrong, or when the user asks to undo what you did; restore_version would also lose their later work. It becomes a new version, and can itself be taken back (undo_change on the change it returns). When someone edited the same words, cells or things after you, nothing is written and you get the list: ask the user, then call again with overlaps. Another agent's change only when the user asks for it.",
    inputSchema: {
      type: "object",
      properties: {
        id,
        change: { type: "string", description: "The change's id from list_changes. Leave it out for your own latest one." },
        overlaps: {
          description: "What to do where a later edit sits on the same place: \"keep\" leaves those parts as they are now, \"undo\" takes those later edits away too (only when the user said so), or {key: \"keep\" | \"undo\"} with the keys you were given.",
          anyOf: [{ type: "string", enum: ["keep", "undo"] }, { type: "object", additionalProperties: { type: "string", enum: ["keep", "undo"] } }],
        },
      },
      required: ["id"], additionalProperties: false,
    },
  },
];

const clip = (s, n = 200) => { s = String(s ?? "").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// The overlaps as an agent reads them, and tells the user.
export const overlapText = (list) => list.map((o) => `- ${o.key}: ${o.label}${o.removed ? ", removed since" : ""}\n  you wrote: ${clip(o.agent) || "(nothing)"}\n  it says now: ${o.now == null ? "(gone)" : clip(o.now) || "(nothing)"}\n  before you: ${o.before == null ? "(it wasn't there)" : clip(o.before) || "(nothing)"}`).join("\n");

export function makeChangeTools({ client, artifactLink, agent, ToolError }) {
  const base = (aid) => { if (aid == null || aid === "") throw new ToolError("id is needed"); return `/api/artifacts/${enc(aid)}/agent`; };
  const pretty = (v) => JSON.stringify(v, null, 2);
  const brief = (c) => ({
    change: c.id, by: c.agent.name, at: c.at, writes: c.writes, what: c.summary,
    ...(c.undoes ? { undoes: c.undoes } : {}), ...(c.again ? { putBack: c.again } : {}),
    ...(c.undone ? { undone: `by ${c.undone.by.name}, ${c.undone.at}` } : {}), ...(c.lost ? { cannotBeUndone: c.lost } : {}),
  });
  return {
    handlers: {
      async list_changes({ id: aid, change }) {
        if (!change) return pretty((await client.call("GET", base(aid))).changes.map(brief));
        const c = await client.call("GET", `${base(aid)}/changes/${enc(change)}`);
        return pretty({ ...brief(c), parts: c.parts.map((p) => ({ what: `${p.noun} ${p.what}`, where: p.label, ...(p.before != null ? { before: clip(p.before, 1000) } : {}), ...(p.after != null ? { after: clip(p.after, 1000) } : {}) })), ...(c.overlaps.length ? { editedSince: c.overlaps.map((o) => o.label) } : {}) });
      },
      async undo_change({ id: aid, change, overlaps }) {
        const path = `${base(aid)}/changes/${enc(change || "latest")}`;
        try {
          const r = await client.call("POST", `${path}/undo`, { as: "agent", name: agent() || "Agent", ...(overlaps != null ? { overlaps } : {}) });
          return pretty({ undone: r.undone, ...(r.what ? { what: r.what } : {}), version: r.version, ...(r.change ? { change: r.change } : {}), ...(r.unchanged ? { note: "nothing was left of it to take back" } : {}), ...(r.kept.length ? { keptAsEditedSince: r.kept } : {}), ...(r.notes.length ? { notes: r.notes } : {}), url: artifactLink(aid) });
        } catch (e) {
          const list = e?.data?.overlaps;
          if (!list) throw e;
          throw new ToolError(`Nothing was undone: someone edited the same place after that change. Tell the user and ask: keep those edits (the rest is undone), or undo those parts too?\n${overlapText(list)}\nThen call undo_change again with change: "${e.data.change || change}" and overlaps: "keep", "undo", or {"<key>": "keep" | "undo"}.`);
        }
      },
    },
  };
}
