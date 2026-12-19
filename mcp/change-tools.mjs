// OpenRender MCP tools for what agents changed: list the changes (a burst of writes is one), and take one back without
// touching anything done since (lib/agent-changes.mjs). Every type has them, at /api/artifacts/<id>/agent.

import { say } from "./say.mjs";

const enc = encodeURIComponent;
const id = { type: "string" };

export const CHANGE_TOOLS = [
  {
    name: "list_changes",
    description: "What agents changed in an artifact, newest first. Writes less than a minute apart are one change. Without id: what you changed in the last day, everywhere.",
    inputSchema: { type: "object", properties: { id, change: { type: "string", description: "Only this one, in full: the text before and after, its last writes, and later edits on the same places." } }, required: [], additionalProperties: false },
  },
  {
    name: "undo_change",
    description: "Take back what an agent did and keep what everyone did since (restore_version would lose that). With only id: your last write (one tool call). The answer names your earlier ones that still stand: when the user meant those too, call again as it says. Where someone edited the same place after you, nothing is written and you get the list: ask the user, then call again with overlaps. Another agent's change only when the user asks.",
    inputSchema: {
      type: "object",
      properties: {
        id,
        change: { type: "string", description: "All of this change, from list_changes: an agent's writes less than a minute apart." },
        writes: { type: "integer", description: "Only the last so many of them." },
        only: { type: "array", items: { type: "string" }, description: "Only these places of it: a board, a note's or an item's id, a slide, a file." },
        overlaps: {
          description: "Where a later edit sits on the same place: \"keep\" it, or \"undo\" it too (only when the user said so); or one of them for each key you were given.",
          anyOf: [{ type: "string", enum: ["keep", "undo"] }, { type: "object", additionalProperties: { type: "string", enum: ["keep", "undo"] } }],
        },
      },
      required: ["id"], additionalProperties: false,
    },
  },
];

const DAY = 24 * 3600 * 1000, MOST = 30, PARTS = 30;
const clip = (s, n = 200) => { s = String(s ?? "").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// The overlaps as an agent reads them, and tells the user.
export const overlapText = (list) => list.map((o) => `- ${o.key}: ${o.label}${o.removed ? ", removed since" : ""}\n  you wrote: ${clip(o.agent) || "(nothing)"}\n  it says now: ${o.now == null ? "(gone)" : clip(o.now) || "(nothing)"}\n  before you: ${o.before == null ? "(it wasn't there)" : clip(o.before) || "(nothing)"}`).join("\n");

// What the agent did before the write it just took back, and how to take that back too.
const CALLS = 6;
export const stillText = (s, how = { all: `change: "${s.change}"`, one: "only id again" }) => `${s.writes === 1 ? "One earlier write of yours" : `${s.writes} earlier writes of yours`}, the last at ${s.at}: ${s.what.length ? `${s.what.slice(0, CALLS).map((w, i) => `${i + 1}. ${w}`).join("; ")}${s.writes > Math.min(CALLS, s.what.length) ? "; and more" : ""}` : s.summary}. If the user meant ${s.writes === 1 ? `that too: ${how.all}` : `those too: ${how.all} takes back all ${s.writes}; ${how.one} the newest of them`}.`;

export function makeChangeTools({ client, artifactLink, agent, ToolError }) {
  const base = (aid) => { if (aid == null || aid === "") throw new ToolError("id is needed"); return `/api/artifacts/${enc(aid)}/agent`; };
  const pretty = say;
  const brief = (c) => ({
    change: c.id, by: c.agent.name, at: c.at, writes: c.writes, what: c.summary || "nothing: it is back as it was", ...(c.places?.length > 1 && c.places.length <= 6 ? { places: c.places.map((p) => p.board || p.note || p.item || p.path || p.label || p.slide) } : {}), ...(c.lastWrite ? { lastWrite: c.lastWrite } : {}),
    ...(c.undoes ? { undoes: c.undoes } : {}), ...(c.again ? { putBack: c.again } : {}),
    ...(c.undone ? { undone: `by ${c.undone.by.name}, ${c.undone.at}` } : {}), ...(c.lost ? { cannotBeUndone: c.lost } : {}),
  });
  const placesOf = (list) => (list?.length && list.length <= 6 ? { places: list.map((p) => p.label || p.board || p.note || p.item || p.path || p.slide) } : {});
  return {
    handlers: {
      async list_changes({ id: aid, change }) {
        const newest = (list) => list.slice().sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
        if (!aid) {
          if (change) throw new ToolError("id is needed with change");
          // What this agent did in the last day, in every artifact.
          const all = (await client.call("GET", "/api/artifacts")).filter((a) => !a.readOnly && Date.now() - Date.parse(a.updatedAt) < DAY).slice(0, MOST);
          const out = [];
          for (const a of all) {
            const list = (await client.call("GET", `/api/artifacts/${enc(a.id)}/agent`).catch(() => null))?.changes || [];
            const mine = newest(list.filter((c) => c.agent.name === (agent() || "Agent") && Date.now() - Date.parse(c.at) < DAY)).map((c) => ({ ...brief(c), ...(c.mine === false ? { by: `${c.agent.name}, in another chat` } : {}) }));
            if (mine.length) out.push({ id: a.id, type: a.type, title: a.title, changes: mine });
          }
          return out.length ? pretty(out) : "Nothing by you in the last day.";
        }
        if (!change) return pretty(newest((await client.call("GET", base(aid))).changes).map(brief));
        const c = await client.call("GET", `${base(aid)}/changes/${enc(change)}`);
        const words = (p) => (p.before != null && p.before === p.after ? { same: "the words; its look, size, place or a link changed" } : { ...(p.before != null ? { before: clip(p.before, 1000) } : {}), ...(p.after != null ? { after: clip(p.after, 1000) } : {}) });
        return pretty({ ...brief(c), ...(c.lastWrites?.length > 1 ? { lastWrites: c.lastWrites } : {}), parts: c.parts.slice(0, PARTS).map((p) => ({ what: `${p.noun} ${p.what}`, where: p.label, ...((p.board || p.note || p.item || p.slide) ? { place: p.board || p.note || p.item || p.slide } : {}), ...words(p) })), ...(c.parts.length > PARTS ? { more: `${c.parts.length - PARTS} more parts, ${c.parts.length} in all` } : {}), ...(c.overlaps.length ? { editedSince: c.overlaps.map((o) => o.label) } : {}) });
      },
      async undo_change({ id: aid, change, writes, only, overlaps }) {
        const path = `${base(aid)}/changes/${enc(change || "latest")}`;
        try {
          const r = await client.call("POST", `${path}/undo`, { as: "agent", name: agent() || "Agent", ...(overlaps != null ? { overlaps } : {}), ...(writes != null ? { writes } : {}), ...(only != null ? { only } : {}) });
          return pretty({ undone: r.undone, ...(r.what ? { what: r.what, ...placesOf(r.places), writes: r.writes } : {}), version: r.version, ...(r.change ? { change: r.change } : {}), ...(r.unchanged ? { note: "nothing was left of it to take back" } : {}), ...(r.kept.length ? { keptAsEditedSince: r.kept } : {}), ...(r.notes.length ? { notes: r.notes } : {}), ...(r.still ? { stillThere: stillText(r.still) } : {}), url: artifactLink(aid) });
        } catch (e) {
          const list = e?.data?.overlaps;
          if (!list) throw e;
          throw new ToolError(`Nothing was undone: someone edited the same place after that change. Tell the user and ask: keep those edits (the rest is undone), or undo those parts too?\n${overlapText(list)}\nThen call undo_change again with change: "${e.data.change || change}"${(writes ?? e.data.writes) != null ? `, writes: ${writes ?? e.data.writes}` : ""}${only != null ? `, only: ${JSON.stringify(only)}` : ""} and overlaps: "keep", "undo", or {"<key>": "keep" | "undo"}.`);
        }
      },
    },
  };
}
