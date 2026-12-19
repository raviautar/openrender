// OpenRender MCP tools for the home page: search inside every render, folders and the archive. Used by mcp/tools.mjs.

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

export const HOME_TOOLS = [
  {
    name: "search_artifacts",
    description: "Find artifacts by the words inside them, not only their titles: docs, sheets (values as shown), slides and their notes, designs (artboards and stickies), whiteboards, dashboards and the rows behind them, design systems, and comments and chat as their own kind of hit. Each result has up to 3 hits: where it sits, the words around it with the match in **bold**, and a link that opens there. Every word must be in the artifact; case and accents don't matter. Archived artifacts are found too (archived: true); trashed ones never. Use it before list_artifacts when the user describes something by what it says.",
    inputSchema: obj({
      query: str("The words to look for."),
      type: { type: "array", items: { type: "string" }, description: "Only these types, e.g. [\"doc\", \"slides\"]. Optional." },
      folder: str("Only in this folder: its id or name. Optional."),
      limit: { type: "number", description: "How many artifacts at most (20 by default, 100 at most)." },
    }, ["query"]),
  },
  {
    name: "list_folders",
    description: "The folders on the user's home page: id, name, the folder each sits in (parent), and how many artifacts are in it.",
    inputSchema: obj({}),
  },
  {
    name: "edit_folder",
    description: "Make, rename, move or delete a folder on the home page. action create: name (and parent, to make it inside another folder). update: folder, with a new name, or parent to move it into another folder (null: to the top). delete: folder; the artifacts and folders in it are never deleted, they move to the folder above it. Delete only when the user asks.",
    inputSchema: obj({
      action: { type: "string", enum: ["create", "update", "delete"], description: "What to do." },
      folder: str("update, delete: the folder's id or name."),
      name: str("create, update: the folder's name."),
      parent: { type: ["string", "null"], description: "The folder to put it in, by id or name; null for the top. Optional." },
    }, ["action"]),
  },
  {
    name: "organize_artifact",
    description: "Put an artifact in a folder, archive it, or pin it. Only what you give changes, and none of it counts as an edit. An archived artifact leaves the home page but is kept, and search still finds it. Only when the user asks, or for what you made yourself.",
    inputSchema: obj({
      id: str("The artifact's id."),
      folder: { type: ["string", "null"], description: "The folder to put it in, by id or name; null takes it out. Optional." },
      archived: { type: "boolean", description: "true archives it, false brings it back. Optional." },
      pinned: { type: "boolean", description: "true shows it first on the home page. Optional." },
    }, ["id"]),
  },
];

// A hit's words with the match in bold.
export function boldHit(h, on = "**", off = on) {
  let out = "", i = 0;
  for (const [s, e] of h.marks || []) { out += h.text.slice(i, s) + on + h.text.slice(s, e) + off; i = e; }
  return out + h.text.slice(i);
}

export function makeHomeTools({ client, link, ToolError }) {
  const pretty = (v) => JSON.stringify(v, null, 2);
  const folders = () => client.call("GET", "/api/folders");
  const handlers = {
    async search_artifacts({ query, type, folder, limit }) {
      if (typeof query !== "string" || !query.trim()) throw new ToolError("query is needed: the words to look for");
      const types = (Array.isArray(type) ? type : type ? [type] : []).join(",");
      const q = new URLSearchParams({ q: query, limit: String(Math.max(1, Math.min(100, Number(limit) || 20))), ...(types ? { type: types } : {}), ...(folder ? { folder } : {}) });
      const r = await client.call("GET", `/api/search?${q}`);
      const unread = r.unread ? `${r.unread} older artifact${r.unread === 1 ? " that may hold it wasn't" : "s that may hold it weren't"} looked into: search again with one more word.` : "";
      if (!r.total && unread) return `Nothing found yet for ${JSON.stringify(query)}. ${unread}`;
      if (!r.total) return `Nothing holds ${JSON.stringify(query)}. Try fewer or other words, or list_artifacts.`;
      return pretty({
        total: r.total, ...(unread ? { notAll: unread } : {}),
        results: r.results.map((a) => ({
          id: a.id, type: a.type, title: a.title, updatedAt: a.updatedAt, ...(a.archivedAt ? { archived: true } : {}), url: link(a.url),
          hits: a.hits.map((h) => ({ kind: h.kind, ...(h.where ? { where: h.where } : {}), text: boldHit(h), url: link(h.url) })),
          ...(a.more ? { moreHits: a.more } : {}),
        })),
      });
    },
    async list_folders() { return pretty(await folders()); },
    async edit_folder({ action, folder, name, parent }) {
      if (action === "create") {
        if (!name) throw new ToolError("name is needed");
        return pretty(await client.call("POST", "/api/folders", { name, ...(parent != null ? { parent } : {}) }));
      }
      if (action !== "update" && action !== "delete") throw new ToolError("action is create, update or delete");
      if (!folder) throw new ToolError("folder is needed: its id or name, as list_folders gives it");
      if (action === "update") {
        if (name == null && parent === undefined) throw new ToolError("give a new name, or parent to move it");
        return pretty(await client.call("PATCH", `/api/folders/${enc(folder)}`, { ...(name != null ? { name } : {}), ...(parent !== undefined ? { parent } : {}) }));
      }
      const r = await client.call("DELETE", `/api/folders/${enc(folder)}`);
      return `Deleted the folder “${r.name}”. Nothing in it was deleted: ${r.renders.length} artifact${r.renders.length === 1 ? "" : "s"} and ${r.folders.length} folder${r.folders.length === 1 ? "" : "s"} moved ${r.parent ? "to the folder above it" : "out of it"}.`;
    },
    async organize_artifact({ id, folder, archived, pinned }) {
      if (!id) throw new ToolError("id is needed");
      const patch = { ...(folder !== undefined ? { folder } : {}), ...(archived != null ? { archived } : {}), ...(pinned != null ? { pinned } : {}) };
      if (!Object.keys(patch).length) throw new ToolError("give folder, archived or pinned");
      const a = await client.call("PATCH", `/api/artifacts/${enc(id)}`, patch);
      const f = a.folder ? (await folders()).find((x) => x.id === a.folder) : null;
      return pretty({ id: a.id, title: a.title, folder: f ? { id: f.id, name: f.name } : null, archived: !!a.archivedAt, pinned: a.pinned, url: link(`/a/${enc(a.id)}`) });
    },
  };
  return { handlers };
}
