// What the hosted site does of its own around a render's page and its Turn into. No state.

import path from "node:path";
import { pathToFileURL } from "node:url";

// A render's page with its own title and the tab icon of its kind (lib/page-head.mjs), from its row: so the tab says what
// it is before its scripts run. Only for a row read as its owner's; the site sends nothing of a render to anybody else,
// so there is no picture or text in it for a link's preview.
export function openPageHead({ repoRoot }) {
  let mod = null;
  return async function titled(r, row, url) {
    if (r.status !== 200 || !r.body?.length || typeof row?.title !== "string") return r;
    try {
      mod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "page-head.mjs")).href);
      const at = new URL(url, "http://localhost");
      const body = Buffer.from(mod.pageHead(r.body.toString("utf8"), { type: row.kind, title: row.title, words: [], url: `${at.origin}/a/${encodeURIComponent(row.id)}`, picture: null }));
      const headers = { ...r.headers, "content-length": body.length };
      delete headers.etag;
      return { ...r, headers, body };
    } catch (e) { console.error("renders: page title", e.message); return r; }
  };
}

// Why the site doesn't turn this kind into another, or null when it does (or the app itself says why not). A dashboard
// is read off its own page by a browser on the server, and the function that answers here has none.
export function cantTurnHere(kind, body) {
  if (kind !== "data") return null;
  let to = null;
  try { to = JSON.parse(body?.toString() || "{}")?.to; } catch {}
  if (to !== "doc" && to !== "slides") return null;
  return `A dashboard can't be turned into ${to === "doc" ? "a doc" : "slides"} on the hosted site yet: that needs a browser to read its page. Ask your agent to write ${to === "doc" ? "it" : "them"} from the dashboard (Turn into, Ask the agent to do it), or do it in OpenRender on your own computer.`;
}
