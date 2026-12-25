// OpenRender: a name for a version ("Sent to Anna"), the same in every kind's Version history. A named version stays when
// the history is thinned, and the next edit makes a version of its own. (A doc's own is in doc-side.js, with its tabs.)
//
//   verLabel(v, when)            how a version is called: its name, else its time
//   noVersions(missed, text)     the list with nothing in it, or that couldn't be read
//   nameLine(v)                  its name over its time in the list
//   nameNow(list, readOnly)      the line over the list: Name the current version
//   nameButton(v, readOnly)      the button in an older version's bar
//   askName(id, v)               asks for the name and keeps it -> true once it changed; v has it then

import { esc, promptDialog, toast } from "./ui.js";

export const verLabel = (v, when) => (v.name ? `“${v.name}”` : when(v.at));
// an empty list. missed: it couldn't be read, which isn't the same as none
export const noVersions = (missed, text) => `<p class="dp-empty">${missed ? "<strong>The versions can't be read right now</strong><br>Open this again when OpenRender can be reached." : text}</p>`;
export const nameLine = (v) => (v.name ? `<div class="ver-name">${esc(v.name)}</div>` : "");
export const nameNow = (list, readOnly) => (readOnly || !list.length ? "" : `<div class="ver-now"><button type="button" class="ver-name-btn">${list[0].name ? "Rename the current version" : "Name the current version"}</button></div>`);
export const nameButton = (v, readOnly) => (readOnly ? "" : `<button type="button" class="btn ver-name-it">${v.name ? "Rename" : "Name"}</button>`);
// The window that asks. An empty field takes a name off.
export const askWords = (v) => promptDialog({ title: v.name ? "Rename this version" : "Name this version", label: "Name", placeholder: v.name ? "No name" : "Sent to Anna", value: v.name || "", confirm: "Save", note: v.name ? "Left empty, the name goes. Without one it may be thinned out with the old versions." : "A version with a name is always kept.", empty: !!v.name });
export async function askName(id, v) {
  const name = await askWords(v);
  if (name == null || name.trim() === (v.name || "")) return false;
  try {
    const res = await fetch(`/api/artifacts/${encodeURIComponent(id)}/versions/${encodeURIComponent(v.id)}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: name.trim() }) }), r = await res.json().catch(() => null);
    if (!res.ok) throw new Error(r?.error || "OpenRender couldn't do that just now. Try again.");
    if (r.name) v.name = r.name; else delete v.name;
    toast(r.name ? `Named “${r.name}”` : "Name taken off");
    return true;
  } catch (e) { toast(e.message, { error: true }); return false; }
}
