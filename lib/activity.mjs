// OpenRender activity and storage, for an artifact's Details menu. No dependencies.
//
//   <data>/activity/<id>.json   {views, days: {"YYYY-MM-DD": n}, viewers: {key: {name, views, first, last}}}
//
// A view is one open of the artifact's page (POST /api/artifacts/<id>/opened, which only the page sends: an agent's
// reads never count). A viewer is a distinct name, or a browser that opened a share link (the public address). A
// browser says its own name, so anyone who reaches the page can make up new ones: at most KEEP_VIEWERS are kept by name,
// the longest away dropped first, and `more` counts the dropped ones. The total of views is always whole.
// Storage is what the artifact's folder holds on disk, by what takes the room.

import fs from "./files.mjs";
import path from "node:path";

const KEEP_DAYS = 400;
export const KEEP_VIEWERS = 500;
const isoDay = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export function openActivity({ dataDir, store }) {
  const DIR = path.join(dataDir, "activity");
  const fileOf = (id) => path.join(DIR, `${id}.json`);

  function read(id) {
    try {
      const j = JSON.parse(fs.readFileSync(fileOf(id), "utf8"));
      return { views: j.views | 0, days: j.days && typeof j.days === "object" ? j.days : {}, viewers: j.viewers && typeof j.viewers === "object" ? j.viewers : {}, more: j.more | 0 };
    } catch { return { views: 0, days: {}, viewers: {}, more: 0 }; }
  }

  // One view by `viewer` (a name) or, on a share link, by the browser `visitor`.
  function record(id, { viewer, visitor, shared = false } = {}, now = Date.now()) {
    store.get(id);   // throws for an artifact that is not there
    const a = read(id);
    const clean = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
    let key, name;
    if (shared) {
      const v = clean(visitor, 32).replace(/[^A-Za-z0-9]/g, "") || "anonymous";
      key = `visitor:${v}`;
      name = clean(viewer, 60) || `Visitor ${v.slice(0, 4)}`;
    } else {
      name = clean(viewer, 60) || "You";
      key = `name:${name.toLowerCase()}`;
    }
    const at = new Date(now).toISOString();
    const day = isoDay(now);
    a.views += 1;
    a.days[day] = (a.days[day] || 0) + 1;
    const v = a.viewers[key] || { name, views: 0, first: at };
    v.name = name;
    v.views += 1;
    v.last = at;
    a.viewers[key] = v;
    const keys = Object.keys(a.viewers);
    if (keys.length > KEEP_VIEWERS) {
      // People by name stay before made-up visitors go.
      const rank = (k) => `${k.startsWith("name:") ? 1 : 0} ${a.viewers[k].last || ""}`;
      for (const k of keys.filter((k) => k !== key).sort((x, y) => (rank(x) < rank(y) ? -1 : 1)).slice(0, keys.length - KEEP_VIEWERS)) { delete a.viewers[k]; a.more += 1; }
    }
    if (!a.more) delete a.more;
    const days = Object.keys(a.days).sort();
    for (const d of days.slice(0, Math.max(0, days.length - KEEP_DAYS))) delete a.days[d];
    fs.mkdirSync(DIR, { recursive: true });
    const tmp = `${fileOf(id)}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(a));
    fs.renameSync(tmp, fileOf(id));
    return summary(id, { now, a });
  }

  // Viewers, views and the views of each of the last `span` days (oldest first), with the viewers by name.
  function summary(id, { now = Date.now(), span = 30, a = null } = {}) {
    store.get(id);
    a ||= read(id);
    const days = [];
    for (let i = span - 1; i >= 0; i--) {
      const d = isoDay(now - i * 86400000);
      days.push({ date: d, views: a.days[d] || 0 });
    }
    const people = Object.values(a.viewers).sort((x, y) => y.views - x.views || String(y.last).localeCompare(String(x.last)))
      .map((v) => ({ name: v.name, views: v.views, last: v.last }));
    return { viewers: Object.keys(a.viewers).length + (a.more || 0), views: a.views, days, people };
  }

  // The folder's size, by part: the artifact's own content, pictures and media, fonts, versions, comments, the rest.
  function storage(id) {
    const meta = store.get(id);
    const root = store.rootOf(id);
    const parts = new Map();
    const add = (label, n) => parts.set(label, (parts.get(label) || 0) + n);
    const main = { design: "Artboards", whiteboard: "Board", doc: "Text", slides: "Slides", sheet: "Cells", data: "Data and page", "design-system": "Tokens and components", code: "Code", motion: "Scenes" }[meta.type] || "Content";
    const walk = (dir, rel) => {
      let list = [];
      try { list = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of list) {
        const full = path.join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) { walk(full, r); continue; }
        if (!e.isFile()) continue;
        let n = 0;
        try { n = fs.statSync(full).size; } catch { continue; }
        if (r.startsWith(".runtime/storage/")) add("Saved data", n);
        else if (r.startsWith(".runtime/files/")) add("Files", n);
        else if (/(^|\/)\.[a-z-]*history(\/|$)|(^|\/)\.history\//.test(r) || /(^|\/)\.(sheet|dash|ds)-history\//.test(r)) add("Versions", n);
        else if (r.startsWith(".versions/")) add("Versions", n);
        else if (r.startsWith(".kept/")) add("Kept files", n);
        else if (r === "comments.json") add("Comments", n);
        else if (/(^|\/)fonts\//.test(r) || /\.(woff2?|ttf|otf)$/i.test(r)) add("Fonts", n);
        else if (/(^|\/)(assets|blobs)\//.test(r) || meta.type !== "code" && /\.(png|jpe?g|gif|webp|avif|svg|mp4|webm|mov|ogv|m4v)$/i.test(r)) add("Pictures and media", n);
        else if (/^(artifact\.json|source\.json|timer\.json)$/.test(r) || r.startsWith(".")) add("Settings", n);
        else add(main, n);
      }
    };
    walk(root, "");
    const order = [main, "Pictures and media", "Fonts", "Saved data", "Files", "Versions", "Kept files", "Comments", "Settings"];
    const out = [...parts].map(([label, bytes]) => ({ label, bytes })).sort((x, y) => order.indexOf(x.label) - order.indexOf(y.label));
    return { total: out.reduce((s, p) => s + p.bytes, 0), parts: out };
  }

  return { record, summary, storage };
}
