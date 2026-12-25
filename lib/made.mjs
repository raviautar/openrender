// What agents made since a time, for the open pages that say so (viewer/tabs.js): the renders an agent session made
// (artifact.json's session, and its agent's name). The local app reads them from its store, the hosted site from the
// person's rows (site/lib/supabase/host.mjs); both answer through madeSince.

export const MADE_MAX = 50;

// since: the "now" of the page's last look (the server's own time); none: only the server's now, so nothing made before
// the page opened is said. list: renders as the store lists them ({id, type, title, createdAt, session?, agent?}).
// More than MADE_MAX: the oldest, now is the last of them and more is true, so the page asks again from there.
export function madeSince(since, list, now = new Date().toISOString()) {
  const t = Date.parse(since || "");
  if (!Number.isFinite(t)) return { now, made: [] };
  const all = list
    .filter((a) => typeof a.session === "string" && Date.parse(a.createdAt) > t && !a.archivedAt)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const made = all.slice(0, MADE_MAX).map(said), more = all.length > MADE_MAX;
  return { now: more ? made.at(-1).createdAt : now, made, ...(more ? { more } : {}) };
}
const said = (a) => ({ id: a.id, type: a.type, title: a.title, ...(a.kind ? { kind: a.kind } : {}), ...(a.icon ? { icon: a.icon } : {}), agent: typeof a.agent === "string" ? a.agent : null, session: a.session, ...(typeof a.origin?.duplicatedFrom === "string" ? { from: a.origin.duplicatedFrom } : {}), createdAt: a.createdAt, url: `/a/${encodeURIComponent(a.id)}` });
