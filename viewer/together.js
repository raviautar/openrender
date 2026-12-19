// Renders made together: what one agent session made, from the session its tools send (lib/store.mjs together). On a
// render's page a small arrow beside the title goes to the others, and Details in the ··· menu lists them too. Nothing
// shows for one that was made alone, by a person, or by an agent that names no session.

import { api, icon, openMenu, oneOf, TYPES } from "./ui.js";

export const togetherUrl = (session) => `/?together=${encodeURIComponent(session)}`;
// How many of a list were made in each session, for the ones that have company.
export function groupsOf(list) {
  const out = new Map();
  for (const a of list) if (a.session) out.set(a.session, (out.get(a.session) || 0) + 1);
  for (const [k, n] of out) if (n < 2) out.delete(k);
  return out;
}

// home(): whether the home page can show them as a list. changed(): the list came or is another one.
export function initTogether(A, { home = () => true, changed = () => {} } = {}) {
  if (!A.session) return { items: () => [], onEvent() {} };
  let list = [], btn = null, timer = null;

  const items = () => (list.length < 2 ? [] : [
    ...list.map((a) => ({
      label: a.title, icon: a.type, hint: a.archivedAt ? "Archived" : oneOf(a), checked: a.id === A.id,
      onSelect: () => { if (a.id !== A.id) location.href = a.url; },
    })),
    ...(home() ? ["-", { label: "Show them on the home page", icon: "home", onSelect: () => { location.href = togetherUrl(A.session); } }] : []),
  ]);
  function draw() {
    if (list.length < 2) { btn?.remove(); btn = null; return; }
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "together-btn";
      btn.className = "icon-btn caret";
      btn.setAttribute("aria-haspopup", "menu");
      btn.dataset.tip = "Made together";
      btn.innerHTML = icon("down", 12);
      btn.addEventListener("click", () => openMenu(btn, [{ head: "Made together by an agent" }, ...items()], { label: "Made together" }));
      document.querySelector(".title-wrap").after(btn);
    }
    btn.setAttribute("aria-label", `Made together: ${list.length} renders`);
  }
  async function load() {
    let now;
    try { now = await api.together(A.id); } catch { return; }       // (a server from before this, or no answer: as it was)
    if (!Array.isArray(now) || JSON.stringify(now) === JSON.stringify(list)) return;
    list = now.filter((a) => TYPES[a.type]);
    draw();
    changed();
  }
  load();
  return {
    items,
    // Another one was made, renamed or deleted.
    onEvent(evt) { if (/^(created|deleted|renamed)$/.test(evt.type)) { clearTimeout(timer); timer = setTimeout(load, 300); } },
  };
}
