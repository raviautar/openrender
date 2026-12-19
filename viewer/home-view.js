// OpenRender home: what shows and in what order. Plain data in, plain data out (no page here), so the tests run it.
//
// The choice a person makes (kept per browser as oa-home-show):
//   {types: [type], pinned: bool, mine: bool, within: 0 | 1 | 7 | 30 (days since it was last changed), sort}

export const SORTS = { recent: "Last used", opened: "Last opened", edited: "Last edited", name: "Name" };
export const WITHIN = { 0: "Any time", 1: "Today", 7: "7 days", 30: "30 days" };
export const PLAIN = { types: [], pinned: false, mine: false, within: 0, sort: "recent" };

// What was kept, with anything it can't be put back to how it starts.
export function readShow(text) {
  let j = null;
  try { j = JSON.parse(text || "null"); } catch {}
  if (!j || typeof j !== "object" || Array.isArray(j)) return { ...PLAIN, types: [] };
  return {
    types: Array.isArray(j.types) ? [...new Set(j.types.filter((t) => typeof t === "string"))].slice(0, 30) : [],
    pinned: j.pinned === true, mine: j.mine === true,
    within: Object.hasOwn(WITHIN, String(j.within)) ? Number(j.within) : 0,
    sort: Object.hasOwn(SORTS, String(j.sort)) ? j.sort : "recent",
  };
}

export const isFiltered = (s) => !!(s.types.length || s.pinned || s.mine || s.within);

const time = (iso) => Date.parse(iso || 0) || 0;
// "Today" is since midnight here, not the last 24 hours; the others count whole days back from now.
export function since(days, now = new Date()) {
  if (!days) return 0;
  if (days === 1) return new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  return now.getTime() - days * 86400000;
}

export function passes(a, show, now = new Date()) {
  return (!show.types.length || show.types.includes(a.type)) && (!show.pinned || !!a.pinned) && (!show.mine || !a.readOnly)
    && (!show.within || time(a.updatedAt) >= since(show.within, now));
}

// Pinned ones first, whatever the order. A render never opened (an agent made it) counts as opened when it was made.
export function sorted(list, sort = "recent") {
  const opened = (a) => Math.max(time(a.openedAt), time(a.createdAt)), edited = (a) => time(a.updatedAt);
  const name = (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base", numeric: true });
  const by = { name, opened: (a, b) => opened(b) - opened(a), edited: (a, b) => edited(b) - edited(a), recent: (a, b) => Math.max(opened(b), edited(b)) - Math.max(opened(a), edited(a)) }[sort];
  return [...list].sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || by(a, b) || name(a, b));
}

// The renders of a place: home (all but the archive), a folder, or the archive.
// What one agent session made shows whole, wherever each was put since.
export const inPlace = (a, place) => (place.together ? a.session === place.together : place.archive ? !!a.archivedAt : !a.archivedAt && (!place.folder || a.folder === place.folder));

// Folders as a tree, in the order they show: [{...folder, depth}].
export function folderTree(folders) {
  const out = [];
  const add = (parent, depth) => { for (const f of folders) if ((f.parent || null) === parent) { out.push({ ...f, depth }); add(f.id, depth + 1); } };
  add(null, 0);
  return out;
}
// A folder and every folder inside it.
export function under(folders, id) {
  const out = [id];
  for (let i = 0; i < out.length; i++) for (const f of folders) if (f.parent === out[i] && !out.includes(f.id)) out.push(f.id);
  return out;
}

// "Docs and sheets, pinned, changed in the last 7 days"
export function describe(show, label = (t) => t) {
  const types = show.types.map((t) => label(t).toLowerCase());
  const list = types.length > 1 ? `${types.slice(0, -1).join(", ")} and ${types[types.length - 1]}` : types[0];
  const parts = [list || "renders", show.pinned && "pinned", show.mine && "you can edit", show.within && (show.within === 1 ? "changed today" : `changed in the last ${show.within} days`)].filter(Boolean);
  const s = parts.join(", ");
  return s[0].toUpperCase() + s.slice(1);
}
