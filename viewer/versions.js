// OpenRender version history of a design, a whiteboard, a deck or a code render: the History panel on the right, and an
// earlier version shown read-only over the live page, with "Back to current" and "Restore this version".
// The version itself is this same page in a frame, at /a/<id>?version=<v> (artifact.js starts it read-only, with
// its files read from the version: ui.js artifactFileUrl). Restoring makes a new version, so nothing is lost.

import { icon, esc, toast } from "./ui.js";
import { face, shown } from "./threads.js";

const enc = encodeURIComponent;
const KEEP = "Every version of the last day is kept, then one an hour for a week, then one a day.";
const NOUN = { design: "design", whiteboard: "whiteboard", slides: "deck", code: "render", motion: "animation" };

async function req(method, url, body) {
  const res = await fetch(url, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  let data = null;
  try { data = await res.json(); } catch {}
  if (!res.ok) throw new Error(data?.error || "OpenRender couldn't do that just now. Try again.");
  return data;
}

// "Today at 3:04 PM", "Yesterday at ...", "Dec 9 at ..."
export function whenText(iso, n = new Date()) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  if (d.toDateString() === n.toDateString()) return `Today at ${t}`;
  const y = new Date(n); y.setDate(n.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `Yesterday at ${t}`;
  return `${d.toLocaleDateString("en-US", { month: "short", day: "numeric", ...(d.getFullYear() !== n.getFullYear() ? { year: "numeric" } : {}) })} at ${t}`;
}
const whenIn = (iso) => whenText(iso).replace(/^(Today|Yesterday)/, (d) => d.toLowerCase());      // inside a sentence
const authorsOf = (v) => (v.authors?.length ? v.authors : v.author ? [v.author] : []);
const whoText = (v) => authorsOf(v).map(shown).map((a) => (a.name || "someone") + (a.kind === "agent" ? " (agent)" : "")).join(", ") || "someone";
const COLORS = ["#3d6df2", "#7b61ff", "#d0405a", "#0e8a6a", "#c26a12", "#1d8fcf", "#a03fb5"];
const avatarColor = (a) => (a?.kind === "agent" ? "var(--agent)" : COLORS[[...String(shown(a)?.name || "?")].reduce((s, c) => s + c.charCodeAt(0), 0) % COLORS.length]);

// "Compared with" in a version's bar, the same on a doc, a sheet and a deck: the version before (value ""), now (value
// "now": whatever is current when it is picked, also after someone wrote while the bar was open), or another he picks. list: the versions, newest first; v: the one shown.
// labelOf(x): how a version is named. Returns the HTML; the select's change gives the value picked.
export function compareSelect(list, v, value, labelOf) {
  const cur = list.find((x) => x.current && x.id !== v.id);
  const rest = list.filter((x) => x.id !== v.id && x !== cur);
  const opt = (id, label) => `<option value="${esc(id)}"${id === (value || "") ? " selected" : ""}>${esc(label)}</option>`;
  return `<label class="vb-cmp"><span>Compared with</span><select>${opt("", "The version before")}${cur ? opt("now", "Now") : ""}${rest.length ? `<optgroup label="Another version">${rest.map((x) => opt(x.id, labelOf(x))).join("")}</optgroup>` : ""}</select></label>`;
}

// A: the artifact; onPanel(which): the page closes its other panels; where(): what the version's address ends with
// (the page or slide shown now, and on a design where on it); onRestored(): after a restore; readOnly: no Restore.
export function initVersions(A, { onPanel = () => {}, where = () => "", onRestored = () => {} } = {}) {
  const base = `/api/artifacts/${enc(A.id)}/versions`;
  const S = { el: null, list: [], open: null, view: null, timer: null };

  async function open() {
    onPanel("history");
    if (!S.el) {
      const p = document.createElement("aside");
      p.className = "doc-panel vh-panel";
      p.setAttribute("aria-label", "Version history");
      document.body.append(p);
      document.body.classList.add("vh-open");
      S.el = p;
    }
    render();
    await load();
  }

  function close() {
    closeVersion();
    S.el?.remove();
    S.el = null;
    S.open = null;
    document.body.classList.remove("vh-open");
  }

  async function load() {
    if (!S.el) return;
    try { S.list = await req("GET", base); } catch (e) { toast(e.message, { error: true }); }
    render();
  }

  function render() {
    const p = S.el;
    if (!p) return;
    p.innerHTML = `<div class="dp-head"><span class="title">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>
      <div class="dp-list" role="list"></div>
      <p class="vh-foot">${esc(KEEP)}</p>`;
    const box = p.querySelector(".dp-list");
    if (!S.list.length) box.innerHTML = `<p class="dp-empty"><strong>No versions yet</strong><br>A version is kept for each minute of editing, by you or an agent. This ${NOUN[A.type] || "render"}'s history starts at its next change.</p>`;
    for (const v of S.list) {
      const it = document.createElement("button");
      it.type = "button";
      it.setAttribute("role", "listitem");
      it.className = "dp-item ver" + (S.open === v.id || (!S.open && v.current) ? " on" : "");
      const first = authorsOf(v)[0];
      it.innerHTML = `<div class="ver-when">${esc(whenText(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
        <div class="mc-head"><span class="avatar" style="background:${avatarColor(first)}">${face(first)}</span><span class="name">${esc(whoText(v))}</span></div>
        ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : v.undoOf ? `<div class="dp-n">${v.undid ? `Undid ${esc(v.undid)}'s change` : `Put back ${esc(v.putBack)}'s change`}</div>` : v.changes ? `<div class="dp-n ver-what">${esc(v.changes)}</div>` : ""}`;
      it.addEventListener("click", () => show(v));
      box.append(it);
    }
    p.querySelector(".dp-close").addEventListener("click", close);
  }

  // The version over the live page: a bar that says which, and the page as it was, read-only.
  // A deck's version is marked against another (deck-versions.js in the frame): the one before, now, or one picked.
  const compares = A.type === "slides";
  const labelOf = (x) => (x.current ? "Now" : whenText(x.at));
  function show(v, against = "") {
    if (v.current) { closeVersion(); render(); return; }
    S.open = v.id;
    render();
    closeVersion(false);
    const view = document.createElement("div");
    view.className = "vh-view";
    view.innerHTML = `<div class="vh-bar" role="status"><div class="vh-text"><span class="vh-what">Viewing the version from ${esc(whenIn(v.at))} by ${esc(whoText(v))}</span>${compares ? `<span class="vh-said"></span>` : ""}</div><span class="grow"></span>
      ${compares && S.list.length > 1 ? compareSelect(S.list, v, against, labelOf) : ""}<button type="button" class="btn vh-back">Back to current</button>${A.readOnly ? "" : `<button type="button" class="btn primary vh-restore">Restore this version</button>`}</div>`;
    view.querySelector(".vb-cmp select")?.addEventListener("change", (e) => show(v, e.target.value));
    const frame = document.createElement("iframe");
    frame.className = "vh-frame";
    frame.title = `The version from ${whenIn(v.at)}`;
    const cmp = against ? `&compare=${against === "now" || S.list.find((x) => x.id === against)?.current ? "now" : enc(against)}` : "";
    frame.src = `/a/${enc(A.id)}?version=${enc(v.id)}${cmp}${where() || ""}`;
    view.append(frame);
    // The keys go to the version shown (it scrolls), not to the design under it.
    // Escape there goes back to the current version, as it does from this page.
    frame.addEventListener("load", () => {
      try {
        frame.focus();
        // An Escape the version used itself (its page list, zoom menu, a menu, a field) stays there. What was open is
        // read first, in the capture phase: the version's own handlers close it before this listener runs.
        const win = frame.contentWindow, doc = frame.contentDocument;
        let wasOpen = false;
        win.addEventListener("keydown", (e) => { if (e.key === "Escape") wasOpen = !!doc?.querySelector("#page-list:not([hidden]), #zoom-menu:not([hidden]), .menu"); }, true);
        win.addEventListener("keydown", (e) => {
          if (e.key !== "Escape" || e.defaultPrevented || S.view !== view || wasOpen) return;
          if (e.target.closest?.("input, textarea, [contenteditable], dialog, .menu")) return;
          closeVersion(); render();
          S.el?.querySelector(".dp-item.on, .dp-close")?.focus();
        });
      } catch {}
    });
    view.querySelector(".vh-back").addEventListener("click", () => { closeVersion(); render(); });
    view.querySelector(".vh-restore")?.addEventListener("click", () => restore(v));
    document.body.append(view);
    document.body.classList.add("vh-viewing");
    S.view = view;
  }

  function closeVersion(clear = true) {
    if (clear) S.open = null;
    if (!S.view) return;
    S.view.remove();
    S.view = null;
    document.body.classList.remove("vh-viewing");
  }

  async function restore(v) {
    const btn = S.view?.querySelector(".vh-restore");
    if (btn) btn.disabled = true;
    try {
      await req("POST", `${base}/${enc(v.id)}/restore`, {});
      closeVersion();
      onRestored();
      toast(`Restored. The ${NOUN[A.type] || "render"} as it was before is kept as a version too.`);
      await load();
    } catch (e) {
      if (btn) btn.disabled = false;
      toast(e.message, { error: true });
    }
  }

  // Something changed: the list again, a moment later.
  function changed() {
    if (!S.el) return;
    clearTimeout(S.timer);
    S.timer = setTimeout(load, 400);
  }

  // What the version shown changed, as its frame says it.
  addEventListener("message", (e) => {
    if (e.origin !== location.origin || e.data?.oa !== "vh-said" || !S.view || e.data.version !== S.open) return;
    const said = S.view.querySelector(".vh-said");
    if (said) { said.textContent = String(e.data.text || ""); said.title = said.textContent; }
  });

  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.target.closest?.("input, textarea, [contenteditable], dialog, .menu")) return;
    // Escape steps back: from a version shown to the list, from the list to the design.
    if (S.view) { closeVersion(); render(); }
    else if (S.el && S.el.contains(document.activeElement) && !document.querySelector(".menu")) close();   // only from the list itself
  });

  return { open, close, changed, get isOpen() { return !!S.el; }, get viewing() { return !!S.view; } };
}
