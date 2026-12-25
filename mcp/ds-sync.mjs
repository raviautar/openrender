// OpenRender: a design system brought in from a code folder on this computer, and again when the code changes. Used by the
// MCP tool sync_design_system and by `openrender ds-sync`. The folder is read here, as text (lib/ds-from-code.mjs): its
// files go to the server, its place on the disk doesn't (only the folder's name and a hash that knows it again).

import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readCodeFolder } from "../lib/ds-from-code.mjs";

const enc = encodeURIComponent;
const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const some = (list, n = 12) => `${list.slice(0, n).join(", ")}${list.length > n ? ` and ${list.length - n} more` : ""}`;

export const keyOf = (dir) => crypto.createHash("sha256").update(`openrender-ds|${dir}`).digest("hex").slice(0, 32);

// call(method, path, body) -> the answer, or throws with .status and the server's words. who: {as, name}.
// -> {id, title, made, found, notes, ...the server's answer}
export async function syncFolder({ call, folder, id = null, title = null, edits = "ask", who = {} }) {
  if (!folder) throw new Error("folder is needed: the code folder with the design system in it");
  const at = path.resolve(String(folder).replace(/^~(?=$|\/)/, os.homedir()));
  let real;
  try { real = fs.realpathSync(at); } catch (e) { throw new Error(e.code === "ENOENT" ? `there is no folder ${folder}` : `cannot read ${folder}: ${e.code || e.message}`); }
  const read = readCodeFolder(real, title ? { title } : {});
  const f = read.found, n = (f.colors || 0) + (f.type || 0) + (f.spacing || 0) + (f.radius || 0) + (f.shadow || 0) + (f.fonts || 0) + (f.components || 0) + (f.assets || 0);
  if (!n) throw new Error(`nothing of a design system was found in ${path.basename(real)}: no colour, size or font variables in CSS, SCSS, a Tailwind config or JSON tokens, and no components; give the folder that has them, or write the system with write_design_system${read.notes.length ? `. ${read.notes.slice(0, 3).join(". ")}` : ""}`);
  const files = Object.fromEntries(Object.entries(read.files).map(([p, v]) => [p, typeof v === "string" ? v : { base64: v.toString("base64") }]));
  const key = keyOf(real), source = { name: path.basename(real) || "code", key };

  // The system this folder was synced to before: the oldest, where one was duplicated since.
  if (!id) {
    const all = (await call("GET", "/api/artifacts")).filter((a) => a.type === "design-system" && !a.readOnly).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    for (const a of all) {
      const ds = await call("GET", `/api/artifacts/${enc(a.id)}/ds`).catch((e) => {
        if (e.status === 404) return null;      // deleted since the list was read
        throw new Error(`could not look in the design system "${a.title}" (${a.id}) for the one this folder was synced to, so nothing was made: ${e.message}`);
      });
      if (ds?.index?.source?.key === key) { id = a.id; break; }
    }
  }
  const made = !id;
  if (made) id = (await call("POST", "/api/artifacts", { type: "design-system", title: title || read.title })).id;
  try {
    const r = await call("POST", `/api/artifacts/${enc(id)}/ds/sync`, { files, source, ...(read.unread.length ? { unread: read.unread } : {}), edits, client: "mcp", ...who });
    return { ...r, id, made, title: r.title || title || read.title, found: f, notes: read.notes, name: source.name };
  } catch (e) {
    if (made) await call("DELETE", `/api/artifacts/${enc(id)}`).catch(() => {});      // all of it or nothing
    throw e;
  }
}

// What a sync did, in lines for an agent or a terminal.
export function syncLines(r, link, { again = "sync again" } = {}) {
  const f = r.found, has = [["colour", f.colors], ["text style", f.type], ["spacing step", f.spacing], ["corner radius", f.radius, "corner radii"], ["shadow", f.shadow], ["font", f.fonts], ["component", f.components], ["asset", f.assets]].filter(([, k]) => k).map(([w, k, many]) => count(k, w, many));
  const out = [`${r.made ? "Made" : r.unchanged ? "Nothing changed in" : "Updated"} the design system "${r.title}" (${r.id}) from ${r.name}: ${has.join(", ")}`, link];
  if (!r.made && r.wrote?.length) out.push(`changed: ${some(r.wrote)}`);
  if (r.removed?.length) out.push(`gone from the code, so gone here: ${some(r.removed)}`);
  if (r.kept?.length) out.push(`edited here and kept as they are: ${some(r.kept)}`);
  // Which tokens, and that the code still says otherwise there: the code didn't change them since the last sync, so even
  // "code" keeps them; they go back to the code's only by an edit here.
  if (r.differs?.length) out.push(`tokens that stay as edited here, not as in the code: ${some(r.differs)}. The code didn't change them since the last sync, so syncing with the code's changes leaves them; set them here to take the code's`);
  if (r.took?.length) out.push(`edited here, now as in the code: ${some(r.took)} (the version before has them)`);
  for (const n of r.notes) out.push(`- ${n}`);
  if (r.drops?.length) out.push(`${count(r.drops.length, "value")} not used: get_design_system lists them`);
  out.push(`Run it again after the code changes: ${again}. Edits made here stay unless the code changed the same thing; then it asks.`);
  return out;
}
