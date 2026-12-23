// What agents made since a time, for the open pages that say so (viewer/tabs.js): the renders an agent session made
// (artifact.json's session, and its agent's name). The local app reads them from its store, the hosted site from the
// person's rows (site/lib/supabase/host.mjs); both answer through madeSince.

export const MADE_MAX = 50;
// A page a few seconds behind the server's clock asks with its own last "now": a little before that is read again, and
// the page drops what it has said already.
const SLACK_MS = 5000;

// since: the ISO time the page last asked (its "now"); none: only the server's now, so nothing made before the page
// opened is said. list: renders as the store lists them ({id, type, title, createdAt, session?, agent?}).
export function madeSince(since, list) {
  const now = new Date().toISOString();
  const t = Date.parse(since || "");
  if (!Number.isFinite(t)) return { now, made: [] };
  const made = list
    .filter((a) => typeof a.session === "string" && Date.parse(a.createdAt) > t - SLACK_MS && !a.archivedAt)
    .sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt))
    .slice(-MADE_MAX)
    .map((a) => ({ id: a.id, type: a.type, title: a.title, ...(a.kind ? { kind: a.kind } : {}), agent: typeof a.agent === "string" ? a.agent : null, session: a.session, createdAt: a.createdAt, url: `/a/${encodeURIComponent(a.id)}` }));
  return { now, made };
}
