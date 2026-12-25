// Renders that belong together: what one agent session made, from the session its tools send (lib/store.mjs related), and
// what was made from what (a copy, a doc turned into a deck). The home page lists what a session made (?together=).

import { api, icon, inkOf, openMenu, oneOf, TYPES } from "./ui.js";
import { ownIcon } from "./render-icon.js";
import { openRender } from "./tabs.js";

export const togetherUrl = (session) => `/?together=${encodeURIComponent(session)}`;
// How many of a list were made in each session, for the ones that have company.
export function groupsOf(list) {
  const out = new Map();
  for (const a of list) if (a.session) out.set(a.session, (out.get(a.session) || 0) + 1);
  for (const [k, n] of out) if (n < 2) out.delete(k);
  return out;
}

// A render's Related list (lib/http.mjs /related): what it was made from, what was made from it (copies, what it was
// turned into), and what its agent session made with it. A small arrow beside the title opens it, as the title's
// dropdown does on Claude, and Details in the ··· menu has it too. Nothing shows while it has no relations.
// home(): whether the home page can show what a session made as a list. changed(): the list came or is another one.
// Each render once, under the first heading it belongs to.
export function relatedSections(r) {
  const seen = new Set();
  const once = (list) => (list || []).filter((a) => !seen.has(a.id) && seen.add(a.id));
  return [
    ["Made from", once(r?.from ? [r.from] : [])],
    ["Uses this design system", once(r?.used)],
    ["Made from it", once(r?.made)],
    ["Also made in the same agent session", once(r?.together)],
  ].filter(([, list]) => list.length);
}
export const relatedCount = (r) => relatedSections(r).reduce((n, [, list]) => n + list.length, 0);

export function initRelated(A, { home = () => true, changed = () => {} } = {}) {
  let rel = null, btn = null, timer = null;
  const go = (a) => () => openRender(a);       // Cmd+click: beside, in the row
  // only: "used", those that use this design system
  const items = (only = null) => {
    const out = [];
    for (const [head, list] of only ? [[null, rel?.[only] || []]] : relatedSections(rel)) {
      if (head) out.push({ head });
      for (const a of list) out.push({ label: a.title, ...(ownIcon(a) ? { iconHtml: inkOf(a, 16) } : { icon: TYPES[a.type] ? a.type : "copy" }), hint: a.archivedAt ? "Archived" : !a.url ? "Deleted" : TYPES[a.type] ? oneOf(a) : "", disabled: !a.url, onSelect: go(a) });
    }
    if (!only && rel?.together?.length && A.session && home()) out.push("-", { label: "Show them on the home page", icon: "home", onSelect: () => { location.href = togetherUrl(A.session); } });
    return out;
  };
  function draw() {
    const n = relatedCount(rel);
    if (!n) { btn?.remove(); btn = null; return; }
    if (!btn) {
      btn = document.createElement("button");
      btn.type = "button";
      btn.id = "together-btn";
      btn.className = "icon-btn caret";
      btn.setAttribute("aria-haspopup", "menu");
      btn.dataset.tip = "Related";
      btn.innerHTML = icon("down", 12);
      btn.addEventListener("click", () => openMenu(btn, items(), { label: "Related" }));
      document.querySelector(".title-wrap").after(btn);
    }
    btn.setAttribute("aria-label", `Related: ${n} ${n === 1 ? "render" : "renders"}`);
  }
  async function load(fresh = false) {
    let now;
    try { now = await api.related(A.id, fresh); } catch { return; }       // (a server from before this, or no answer: as it was)
    if (!now || typeof now !== "object" || JSON.stringify(now) === JSON.stringify(rel)) return;
    const known = (a) => !!a && typeof a.title === "string";
    rel = { from: known(now.from) ? now.from : null, made: (now.made || []).filter(known), together: (now.together || []).filter(known), used: (now.used || []).filter(known) };
    draw();
    changed();
  }
  load();
  // something was made from this one (viewer/tabs.js): the hosted site's list is a minute old otherwise
  addEventListener("or-made-from-here", () => { clearTimeout(timer); timer = setTimeout(() => load(true), 300); });
  return {
    items,
    count: () => relatedCount(rel),
    used: () => rel?.used || null,
    // Another one was made, renamed or deleted; on a design system, one began to use it.
    onEvent(evt) { if (/^(created|deleted|renamed)$/.test(evt.type) || (A.type === "design-system" && evt.type === "changed" && evt.id !== A.id && /(^|\/)(artifact|look)\.json$/.test(evt.path || ""))) { clearTimeout(timer); timer = setTimeout(load, 300); } },
  };
}
