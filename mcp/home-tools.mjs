// OpenRender MCP tools for the home page: search inside every render, folders and the archive. Used by mcp/tools.mjs.

import { say } from "./say.mjs";
import { boardIn, slideIn } from "./parts.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });
const obj = (properties, required = []) => ({ type: "object", properties, required, additionalProperties: false });

export const HOME_TOOLS = [
  {
    name: "search_artifacts",
    description: "Find artifacts by the words in them: titles, the text of every type (a sheet's values as shown, a dashboard's rows), speaker notes, comments and chat. An artifact has to hold every word, anywhere in it; \"words in quotes\" have to stand together. Case and accents don't matter. Each result has up to 3 hits: where, the words around the match (in **bold**) and a link that opens there. Archived artifacts are found too, trashed ones aren't.",
    inputSchema: obj({
      query: str("The words; a phrase in \"quotes\"."),
      type: { type: "array", items: { type: "string" }, description: "E.g. [\"doc\", \"slides\"]." },
      folder: str("A folder's id or name."),
      id: str("One artifact: any text in its files instead, styles and code too (does a colour still stand anywhere?)."),
      limit: { type: "number", description: "20 when left out, at most 100." },
    }, ["query"]),
  },
  {
    name: "restore_artifact",
    description: "Bring an artifact back from the trash, as it was. Without id: what is in the trash. Only what you deleted yourself, or when the user asks. Deleting for good is the user's, on the Trash page.",
    inputSchema: obj({ id: str("Its id; or its trashId when it was deleted more than once.") }),
  },
  {
    name: "list_folders",
    description: "The folders on the user's home page: id, name, parent, and how many artifacts are in each.",
    inputSchema: obj({}),
  },
  {
    name: "edit_folder",
    description: "Make, rename, move or delete a folder on the home page. Deleting one deletes nothing in it: that moves up. Delete only when the user asks.",
    inputSchema: obj({
      action: { type: "string", enum: ["create", "update", "delete"] },
      folder: str("update, delete: its id or name."), name: str("create, or a new name."),
      parent: { type: ["string", "null"], description: "The folder to put it in, by id or name; null for the top." },
      artifacts: { type: "array", items: { type: "string" }, description: "create: the ids to put in it." },
    }, ["action"]),
  },
  {
    name: "organize_artifact",
    description: "Put an artifact in a folder, archive it (off the home page, still found), pin it or choose its card's picture. Only when the user asks, or for what you made yourself.",
    inputSchema: obj({
      id: { type: "string" },
      folder: { type: ["string", "null"], description: "Its id or name; null takes it out." },
      archived: { type: "boolean" }, pinned: { type: "boolean" },
      thumbnail: { type: ["string", "null"], description: "The board or slide its card shows; null for the usual." },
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
  const pretty = say;
  const folders = () => client.call("GET", "/api/folders");
  // What a card shows, by the file it is kept as; and the one it showed before.
  async function cover(id, want) {
    const at = `/api/artifacts/${enc(id)}`, a = await client.call("GET", at), was = a.thumbnail ?? null, fail = (m) => { throw new ToolError(m); };
    if (a.type !== "design" && a.type !== "slides") fail(`a ${a.type}'s card has no picture to choose; thumbnail is for designs and slides`);
    if (want == null || want === "") return { thumbnail: null, was };
    if (a.type === "slides") return { thumbnail: slideIn((await client.call("GET", `${at}/deck`)).deck.slides, want, fail).file, was };
    return { thumbnail: boardIn((await client.call("GET", `${at}/canvas`)).canvas, want, fail), was };
  }
  // Any text in one artifact's files, as it is written there.
  async function inFiles(id, query, limit) {
    const at = `/api/artifacts/${encodeURIComponent(id)}/files`, q = query.trim().toLowerCase(), found = [];
    const all = (await client.call("GET", at)).filter((f) => /\.(md|txt|json|m?js|jsx|tsx?|css|html?|svg|xml|csv|tsv)$/i.test(f.path)), big = all.filter((f) => f.size > 4 << 20);
    let places = 0;
    for (const f of all) {
      if (big.includes(f)) continue;
      const text = (await client.call("GET", `${at}/${f.path.split("/").map(encodeURIComponent).join("/")}`, null, { raw: true })).toString("utf8"), hits = [];
      // (A few letters change length in small letters: there the text is taken as written.)
      const small = text.toLowerCase(), low = small.length === text.length ? small : text;
      let n = 0;
      for (let i = low.indexOf(q); i >= 0; i = low.indexOf(q, i + q.length)) {
        n++;
        if (hits.length < 3) hits.push(`line ${text.slice(0, i).split("\n").length}: ${text.slice(Math.max(0, i - 50), i + q.length + 50).replace(/\s+/g, " ").trim()}`);
      }
      places += n;
      if (n) found.push({ path: f.path, places: n, hits });
    }
    const left = big.length ? ` Not looked into, too big: ${big.map((f) => f.path).join(", ")}.` : "";
    if (!found.length) return `${JSON.stringify(query)} is nowhere in the ${all.length - big.length} files of ${id}.${left}`;
    return pretty({ places, files: found.slice(0, limit), ...(found.length > limit ? { moreFiles: found.length - limit } : {}), ...(left ? { note: left.trim() } : {}) });
  }
  const handlers = {
    async search_artifacts({ query, type, folder, limit, id }) {
      if (typeof query !== "string" || !query.trim()) throw new ToolError("query is needed: the words to look for");
      if (id) return inFiles(id, query, Math.max(1, Math.min(100, Number(limit) || 20)));
      const types = (Array.isArray(type) ? type : type ? [type] : []).join(",");
      const q = new URLSearchParams({ q: query, limit: String(Math.max(1, Math.min(100, Number(limit) || 20))), ...(types ? { type: types } : {}), ...(folder ? { folder } : {}) });
      const r = await client.call("GET", `/api/search?${q}`);
      const unread = r.unread ? `${r.unread} older artifact${r.unread === 1 ? " that may hold it wasn't" : "s that may hold it weren't"} looked into: search again with one more word.` : "";
      if (!r.total && unread) return `Nothing found yet for ${JSON.stringify(query)}. ${unread}`;
      if (!r.total) return `Nothing holds ${JSON.stringify(query)}. Try fewer or other words, or list_artifacts. (Only words people see: with id it looks in one artifact's files, styles and code too.)`;
      return pretty({
        total: r.total, ...(unread ? { notAll: unread } : {}),
        results: r.results.map((a) => ({
          id: a.id, type: a.type, title: a.title, updatedAt: a.updatedAt, ...(a.archivedAt ? { archived: true } : {}), url: link(a.url),
          ...(a.titleMarks?.length ? { titleMatches: true } : {}),
          hits: a.hits.map((h) => ({ kind: h.kind, ...(h.where ? { where: h.where } : {}), text: boldHit(h), url: link(h.url) })),
          ...(a.more ? { moreHits: a.more } : {}),
        })),
      });
    },
    async restore_artifact({ id }) {
      const all = await client.call("GET", "/api/trash"), brief = (x) => ({ id: x.id, trashId: x.trashId, type: x.type, title: x.title, deletedAt: x.deletedAt });
      if (id == null || id === "") return all.length ? pretty(all.map(brief)) : "The trash is empty.";
      const same = all.filter((x) => x.trashId === id || x.id === id);
      if (!same.length) {
        const there = await client.call("GET", `/api/artifacts/${enc(id)}`).catch(() => null);
        throw new ToolError(there ? `${id} (“${there.title}”) isn't in the trash: it's on the home page, ${link(there.url)}` : `nothing in the trash has the id ${id}; without an id this lists what is there`);
      }
      if (same.length > 1) throw new ToolError(`${id} was deleted ${same.length} times; give the trashId of the one to bring back:\n${pretty(same.map(brief))}`);
      const a = await client.call("POST", `/api/trash/${enc(same[0].trashId)}/restore`, {});
      return pretty({ id: a.id, type: a.type, title: a.title, url: link(a.url), ...(a.id !== same[0].id ? { note: `its own id was taken, so it has a new one; it was ${same[0].id}` } : {}) });
    },
    async list_folders() { return pretty(await folders()); },
    async edit_folder({ action, folder, name, parent, artifacts }) {
      if (action === "create") {
        if (!name) throw new ToolError("name is needed");
        return pretty(await client.call("POST", "/api/folders", { name, ...(parent != null ? { parent } : {}), ...(artifacts?.length ? { renders: artifacts } : {}) }));
      }
      if (action !== "update" && action !== "delete") throw new ToolError("action is create, update or delete");
      if (!folder) throw new ToolError("folder is needed: its id or name, as list_folders gives it");
      if (action === "update") {
        if (name == null && parent === undefined) throw new ToolError("give a new name, or parent to move it");
        return pretty(await client.call("PATCH", `/api/folders/${enc(folder)}`, { ...(name != null ? { name } : {}), ...(parent !== undefined ? { parent } : {}) }));
      }
      const r = await client.call("DELETE", `/api/folders/${enc(folder)}`);
      return `Deleted the folder “${r.name}”. Nothing in it was deleted: ${r.renders.length} artifact${r.renders.length === 1 ? "" : "s"} and ${r.folders.length} folder${r.folders.length === 1 ? "" : "s"} moved ${r.parent ? "to the folder above it" : "out of it"}.`
        + ` To undo: edit_folder ${JSON.stringify({ action: "create", name: r.name, ...(r.parent ? { parent: r.parent } : {}), ...(r.renders.length ? { artifacts: r.renders } : {}) })}${r.folders.length ? `, then update ${r.folders.join(", ")} with it as parent` : ""}.`;
    },
    async organize_artifact({ id, folder, archived, pinned, thumbnail }) {
      if (!id) throw new ToolError("id is needed");
      let cut;
      if (thumbnail !== undefined) ({ thumbnail, was: cut } = await cover(id, thumbnail));
      const patch = { ...(folder !== undefined ? { folder } : {}), ...(archived != null ? { archived } : {}), ...(pinned != null ? { pinned } : {}), ...(thumbnail !== undefined ? { thumbnail } : {}) };
      if (!Object.keys(patch).length) throw new ToolError("give folder, archived, pinned or thumbnail");
      const had = await client.call("GET", `/api/artifacts/${enc(id)}`), a = await client.call("PATCH", `/api/artifacts/${enc(id)}`, patch);
      const was = Object.fromEntries(Object.keys(patch).map((k) => [k, k === "archived" ? !!had.archivedAt : k === "thumbnail" ? cut : had[k] ?? (k === "pinned" ? false : null)]));
      const f = a.folder ? (await folders()).find((x) => x.id === a.folder) : null;
      return pretty({ id: a.id, title: a.title, folder: f ? { id: f.id, name: f.name } : null, archived: !!a.archivedAt, pinned: a.pinned, ...(thumbnail !== undefined ? { thumbnail } : {}), was, url: link(`/a/${enc(a.id)}`) });
    },
  };
  return { handlers };
}
