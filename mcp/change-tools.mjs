// OpenRender MCP tools for what agents changed: list the changes (a burst of writes is one), and take one back without
// touching anything done since (lib/agent-changes.mjs). Every type has them, at /api/artifacts/<id>/agent.

import { say } from "./say.mjs";
import { sameAgent } from "./seen.mjs";

const enc = encodeURIComponent;
const id = { type: "string" };

export const CHANGE_TOOLS = [
  {
    name: "list_changes",
    description: "What agents changed in an artifact, newest first; without id, what you changed today.",
    inputSchema: { type: "object", properties: { id, change: { type: "string", description: "This one in full." } }, required: [], additionalProperties: false },
  },
  {
    name: "undo_change",
    description: "Take back an agent's change, keeping what others did since; with only id, your last call. If someone edited it after, ask the user, then call with overlaps.",
    inputSchema: {
      type: "object",
      properties: {
        id,
        change: { type: "string", description: "From list_changes." },
        writes: { type: "integer", description: "Only its last so many." },
        only: { type: "array", items: { type: "string" }, description: "Only these places." },
        overlaps: { description: "keep or undo the later edits; or {key: keep|undo}." },
        asked: {},
      },
      required: ["id"], additionalProperties: false,
    },
    reads: { overlaps: { anyOf: [{ type: "string", enum: ["keep", "undo"] }, { type: "object", additionalProperties: { type: "string", enum: ["keep", "undo"] } }] } },
  },
];

const DAY = 24 * 3600 * 1000, MOST = 30, PARTS = 30;
const clip = (s, n = 200) => { s = String(s ?? "").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };

// The overlaps as an agent reads them, and tells the user.
export const overlapText = (list) => list.map((o) => `- ${o.key}: ${o.label}${o.removed ? ", removed since" : ""}\n  you wrote: ${clip(o.agent) || "(nothing)"}\n  it says now: ${o.now == null ? "(gone)" : clip(o.now) || "(nothing)"}\n  before you: ${o.before == null ? "(it wasn't there)" : clip(o.before) || "(nothing)"}`).join("\n");

// What the agent did before the write it just took back, and how to take that back too.
const CALLS = 6;
export const stillText = (s, how = { all: `change: "${s.change}"`, one: "only id again" }) => `${s.writes === 1 ? "One earlier write of yours" : `${s.writes} earlier writes of yours`}, the last at ${s.at}: ${s.what.length ? `${s.what.slice(0, CALLS).map((w, i) => `${i + 1}. ${w}`).join("; ")}${s.writes > Math.min(CALLS, s.what.length) ? "; and more" : ""}` : s.summary}. If the user meant ${s.writes === 1 ? `that too: ${how.all}` : `those too: ${how.all} takes back all ${s.writes}; ${how.one} the newest of them`}.`;

export function makeChangeTools({ when = (t) => t, client, artifactLink, agent, ToolError }) {
  const base = (aid) => { if (aid == null || aid === "") throw new ToolError("id is needed"); return `/api/artifacts/${enc(aid)}/agent`; };
  const pretty = say;
  const brief = (c) => ({
    change: c.id, by: c.agent.name, at: when(c.at), writes: c.writes, what: c.summary || "nothing: it is back as it was", ...(c.places?.length > 1 && c.places.length <= 6 ? { places: c.places.map((p) => p.board || p.note || p.item || p.path || p.label || p.slide) } : {}), ...(c.lastWrite ? { lastWrite: c.lastWrite } : {}),
    ...(c.undoes ? { undoes: c.undoes } : {}), ...(c.again ? { putBack: c.again } : {}),
    ...(c.undone ? { undone: `by ${c.undone.by.name}, ${when(c.undone.at)}` } : {}), ...(c.lost ? { cannotBeUndone: c.lost } : {}),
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
        // One line for what was done the same way to many: what only went to another place, and a look that changed alike.
        const same = (p) => p.before != null && p.before === p.after, LONG = 1000;
        // Around the first letter that differs, when the start of a long text is the same.
        const near = (p, x) => { const a = String(p.before ?? ""), b = String(p.after ?? ""); if (p.before == null || p.after == null || Math.max(a.length, b.length) <= LONG) return clip(x, LONG); let k = 0; while (k < a.length && a[k] === b[k]) k++; return (k > 300 ? "…" : "") + clip(String(x).slice(k > 300 ? k - 100 : 0), LONG); };
        const words = (p) => (p.looks && (same(p) || p.path) ? { look: p.looks } : same(p) ? { same: "the words; its look, size, place or a link changed" } : { ...(p.before != null ? { before: near(p, p.before) } : {}), ...(p.after != null ? { after: near(p, p.after) } : {}), ...(p.looks ? { look: p.looks } : {}) });
        const place = (p) => p.board || p.note || p.item || p.slide, groups = new Map();
        // (a design's artboards and the files they share come before its notes)
        const last = (p) => (p.noun === "note" ? 1 : 0);
        for (const p of c.parts.slice().sort((a, b) => last(a) - last(b))) {
          const alike = p.moved != null ? `moved ${p.noun} ${p.moved}` : p.looks && same(p) ? `look ${p.noun} ${p.looks.join()}` : p.key;
          (groups.get(alike) || groups.set(alike, []).get(alike)).push(p);
        }
        const parts = [...groups.values()].map((g) => {
          const [p] = g, what = p.moved != null ? `moved${p.moved ? ` to the page ${p.moved}` : ""}` : p.what;
          if (g.length === 1) return { what: `${p.noun} ${what}`, where: p.label, ...(place(p) ? { place: place(p) } : {}), ...(p.moved != null ? {} : words(p)) };
          return { what: `${g.length} ${p.noun}s ${what}`, where: g.map((q) => (q.board ? `${q.label} (${q.board.replace(/\.dc\.html$/, "")})` : clip(q.label, 40))), ...(p.moved != null ? {} : words(p)) };
        });
        return pretty({ ...brief(c), ...(c.lastWrites?.length > 1 ? { lastWrites: c.lastWrites } : {}), parts: parts.slice(0, PARTS), ...(parts.length > PARTS ? { more: `${parts.length - PARTS} more parts, ${parts.length} in all` } : {}), ...(c.overlaps.length ? { editedSince: c.overlaps.map((o) => o.label) } : {}) });
      },
      async undo_change({ id: aid, change, writes, only, overlaps, asked }) {
        const path = `${base(aid)}/changes/${enc(change || "latest")}`;
        // Another agent's change is taken back only when the user asks (the words alone said it, and were trimmed from the
        // list): without asked: true it is refused with that rule. Said in the call, so it holds where each call is new
        // (the hosted connector, other instances). One by this agent's name is its own when the server says so (mine:
        // its session, or one of the same name that was done before this one began); another chat of the name at work
        // meanwhile is another agent.
        if (change && change !== "latest" && asked !== true) {
          const c = (await client.call("GET", base(aid)).catch(() => null))?.changes?.find((x) => x.id === change), me = agent() || "Agent";
          const same = c && sameAgent(c.agent?.name, me);
          if (c && (!same || c.mine === false)) throw new ToolError(`Nothing was undone: that change is ${same ? `from another chat named ${c.agent.name}, at work while you were` : `${c.agent?.name || "another agent"}'s`}. Take back another agent's change only when the user asks you to; if they did, call undo_change again with asked: true.`);
        }
        try {
          const r = await client.call("POST", `${path}/undo`, { as: "agent", name: agent() || "Agent", ...(overlaps != null ? { overlaps } : {}), ...(writes != null ? { writes } : {}), ...(only != null ? { only } : {}) });
          return pretty({ undone: r.undone, ...(r.what ? { what: r.what, ...placesOf(r.places), writes: r.writes } : {}), version: r.version, ...(r.change ? { change: r.change } : {}), ...(r.unchanged ? { note: "nothing was left of it to take back" } : {}), ...(r.kept.length ? { keptAsEditedSince: r.kept } : {}), ...(r.notes.length ? { notes: r.notes } : {}), ...(r.still ? { stillThere: stillText({ ...r.still, at: when(r.still.at) }) } : {}), url: artifactLink(aid) });
        } catch (e) {
          const list = e?.data?.overlaps;
          if (!list) throw e;
          throw new ToolError(`Nothing was undone: someone edited the same place after that change. Tell the user and ask: keep those edits (the rest is undone), or undo those parts too?\n${overlapText(list)}\nThen call undo_change again with change: "${e.data.change || change}"${(writes ?? e.data.writes) != null ? `, writes: ${writes ?? e.data.writes}` : ""}${only != null ? `, only: ${JSON.stringify(only)}` : ""} and overlaps: "keep", "undo", or {"<key>": "keep" | "undo"}.`);
        }
      },
    },
  };
}
