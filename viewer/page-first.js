// What a render's page does as it opens, though the parts it belongs to come later (viewer/later.js): the visit is counted
// (details.js shows it), a toolbar somebody hid stays hidden (details.js has the row), and the browser's one offer to
// install the page is kept (install.js asks with it).

import { store, toast } from "./ui.js";
import { K, pressed } from "./keys.js";

// The browser says once, when it likes, that the page can be installed.
export const offered = { event: null, done: false };
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); offered.event = e; });
addEventListener("appinstalled", () => { offered.event = null; offered.done = true; });

// ---------- the viewer: a name (the person's, or one this browser was given) or this browser as a visitor

function visitorId() {
  let v = store("oa-visitor");
  if (!v || !/^[A-Za-z0-9]{8,32}$/.test(v)) {
    const b = new Uint8Array(12);
    crypto.getRandomValues(b);
    v = [...b].map((x) => (x % 36).toString(36)).join("");
    store("oa-visitor", v);
  }
  return v;
}

// The page was opened: one view, counted by the server.
export function countView(id) {
  const body = { visitor: visitorId() };
  const name = store("oa-viewer-name");
  if (name) body.viewer = name;
  return fetch(`/api/artifacts/${encodeURIComponent(id)}/opened`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json()).catch(() => null);
}

// ---------- the bottom toolbar, hidden per viewer and type (⌥⌘.)

const tbKey = (type) => `oa-hide-toolbar:${type}`;
export const toolbarHidden = () => document.body.classList.contains("oa-hide-toolbar");
let tbType = null;
export function hideToolbar(on, { quiet = false } = {}) {
  document.body.classList.toggle("oa-hide-toolbar", on);
  if (tbType) store(tbKey(tbType), on ? "1" : "");
  if (!quiet) toast(on ? `Bottom toolbar hidden. ${K("⌥⌘.")} shows it` : "Bottom toolbar shown");
}
// Types with a bottom toolbar: the shortcut, and the choice read back.
export function initToolbarToggle(type) {
  tbType = type;
  if (store(tbKey(type)) === "1") hideToolbar(true, { quiet: true });
  addEventListener("keydown", (e) => {
    if (pressed(type, e).has("toolbar")) { e.preventDefault(); hideToolbar(!toolbarHidden()); }
  });
}
