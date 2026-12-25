// What the hosted site does of its own around a render's page and its Turn into. No state.

import path from "node:path";
import { pathToFileURL } from "node:url";

// A render's page with its own title, the tab icon of its kind and its picture (lib/page-head.mjs), from its row: so the
// tab and a link to it say what it is before its scripts run. Only for a row read as its owner's, and the picture's
// address answers only them too; the site sends nothing of a render to anybody else, so a link's preview made by
// somebody signed out (a chat's server) gets none of it. No words from inside it. picture: the site has a browser to
// take it.
export function openPageHead({ repoRoot, picture = false }) {
  let mod = null, app = null;
  return async function titled(r, row, url) {
    if (r.status !== 200 || !r.body?.length || typeof row?.title !== "string") return r;
    try {
      mod ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "page-head.mjs")).href);
      app ||= await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "app-manifest.mjs")).href);
      const at = new URL(url, "http://localhost");
      // Installable as an app of its own, in its own window, as on a computer (appManifest below answers its manifest).
      const body = Buffer.from(mod.pageHead(r.body.toString("utf8"), { type: row.kind, icon: row.icon, title: row.title, words: [], url: `${at.origin}/a/${encodeURIComponent(row.id)}`, picture: picture ? `${at.origin}/a/${encodeURIComponent(row.id)}/picture.jpg` : null, app: { manifest: app.manifestUrl(row.id), icon: app.appIcon(row.kind) } }));
      const headers = { ...r.headers, "content-length": body.length };
      delete headers.etag;
      return { ...r, headers, body };
    } catch (e) { console.error("renders: page title", e.message); return r; }
  };
}

// The web app manifest of one render, from its row (lib/app-manifest.mjs): a window of its own that opens on it, its name
// and the icon of its kind, and nothing more. Only for a row read as its owner's.
export async function appManifestOf(repoRoot, row) {
  const { appManifest } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "app-manifest.mjs")).href);
  return appManifest({ id: row.id, type: row.kind, title: row.title, icon: row.icon });
}
export async function appIconOf(repoRoot, row) {
  const { appIconSvg } = await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ pathToFileURL(path.join(repoRoot, "lib", "app-manifest.mjs")).href);
  return appIconSvg(row);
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
