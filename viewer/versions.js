// OpenRender version history of a design, a whiteboard, a deck or a code render: the History panel on the right, and an
// earlier version shown read-only over the live page, with "Back to current" and "Restore this version".
// The version itself is this same page in a frame, at /a/<id>?version=<v> (artifact.js starts it read-only, with
// its files read from the version: ui.js artifactFileUrl). Restoring makes a new version, so nothing is lost.

import { icon, esc, toast } from "./ui.js";
import { face, shown } from "./threads.js";
import { askName, nameButton, nameLine, nameNow, noVersions, verLabel } from "./version-name.js";

const enc = encodeURIComponent;
const KEEP = "Every version of the last day is kept, then one an hour for a week, then one a day. A named one stays.";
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
// Whether nothing is older than v.
const isFirst = (list, v) => !!Date.parse(v.at) && !list.some((x) => x.id !== v.id && !(Date.parse(x.at) >= Date.parse(v.at)));
// What a version is compared with as it opens: the one before; the first one, which has none, with now.
export const startWith = (list, v) => (isFirst(list, v) && list.some((x) => x.current && x.id !== v.id) ? "now" : "");
export function compareSelect(list, v, value, labelOf) {
  const cur = list.find((x) => x.current && x.id !== v.id);
  const rest = list.filter((x) => x.id !== v.id && x !== cur);
  const opt = (id, label) => `<option value="${esc(id)}"${id === (value || "") ? " selected" : ""}>${esc(label)}</option>`;
  // (the first version has none before it: that row says so, as its Changes do)
  const first = isFirst(list, v);
  return `<label class="vb-cmp"><span>Compared with</span><select>${opt("", first ? "No version before it" : "The version before")}${cur ? opt("now", "Now") : ""}${rest.length ? `<optgroup label="Another version">${rest.map((x) => opt(x.id, labelOf(x))).join("")}</optgroup>` : ""}</select></label>`;
}

// "Changes" in a version's bar: what changed between the two versions, and what the colours mean, behind one word, so
// the bar stays one line and covers nothing. changesButton() goes in the bar's HTML; setChanges(bar, html) fills it
// (no html: no button); wireChanges(bar) once the bar is in the page.
export const changesButton = () => `<span class="vb-chg"><button type="button" class="btn vb-chg-btn" aria-expanded="false" hidden>Changes</button><div class="vb-chg-pop" role="dialog" aria-label="What changed" hidden></div></span>`;
export function setChanges(bar, html) {
  const b = bar?.querySelector(".vb-chg-btn"), p = bar?.querySelector(".vb-chg-pop");
  if (!b) return;
  p.innerHTML = html || "";
  b.hidden = !html;
  if (!html) { p.hidden = true; b.setAttribute("aria-expanded", "false"); }
  inSight(p, bar);
}
// It hangs under the button's right end; one wider than there is room for moves right, so its start is read. On a phone it
// is as wide as the screen, under the whole bar: over it, it would cover the button that closes it.
function inSight(p, bar) {
  p.style.right = p.style.top = "";
  if (p.hidden) return;
  if (getComputedStyle(p).position === "fixed") { p.style.top = `${Math.round(bar.getBoundingClientRect().bottom)}px`; return; }
  const left = p.getBoundingClientRect().left;
  if (left < 12) p.style.right = `${Math.floor(left - 12)}px`;
}
export function wireChanges(bar) {
  const b = bar.querySelector(".vb-chg-btn"), p = bar.querySelector(".vb-chg-pop");
  if (!b) return;
  const set = (open) => { p.hidden = !open; b.setAttribute("aria-expanded", String(open)); inSight(p, bar); };
  b.addEventListener("click", () => set(p.hidden));
  // (Escape closes it, not the version; a click elsewhere closes it too)
  bar.addEventListener("keydown", (e) => { if (e.key === "Escape" && !p.hidden) { e.preventDefault(); e.stopPropagation(); set(false); b.focus(); } });
  document.addEventListener("pointerdown", (e) => { if (!p.hidden && !e.target.closest?.(".vb-chg")) set(false); }, true);
}
export const legend = (keys) => `<div class="vb-legend">${keys.map(([k, word]) => `<span class="v-leg"><span class="v-key ${k}"></span>${word}</span>`).join("")}</div>`;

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
    S.missed = false;
    try { S.list = await req("GET", base); } catch (e) { S.missed = true; toast(e.message, { error: true }); }
    render();
  }

  function render() {
    const p = S.el;
    if (!p) return;
    p.innerHTML = `<div class="dp-head"><span class="title">Version history</span><span class="grow"></span><button type="button" class="icon-btn dp-close" aria-label="Close">${icon("x", 16)}</button></div>${nameNow(S.list, A.readOnly)}
      <div class="dp-list" role="list"></div>
      <p class="vh-foot">${esc(KEEP)}</p>`;
    const box = p.querySelector(".dp-list");
    if (!S.list.length) box.innerHTML = noVersions(S.missed, `<strong>No versions yet</strong><br>A version is kept for each minute of editing, by you or an agent. This ${NOUN[A.type] || "render"}'s history starts at its next change.`);
    for (const v of S.list) {
      const it = document.createElement("button");
      it.type = "button";
      it.setAttribute("role", "listitem");
      it.className = "dp-item ver" + (S.open === v.id || (!S.open && v.current) ? " on" : "");
      const first = authorsOf(v)[0];
      it.innerHTML = `${nameLine(v)}<div class="ver-when">${esc(whenText(v.at))}${v.current ? '<span class="cur">Current</span>' : ""}</div>
        <div class="mc-head"><span class="avatar" style="background:${avatarColor(first)}">${face(first)}</span><span class="name">${esc(whoText(v))}</span></div>
        ${v.restoredFrom ? `<div class="dp-n">Restored an earlier version</div>` : v.undoOf ? `<div class="dp-n">${v.undid ? `Undid ${esc(v.undid)}'s change` : `Put back ${esc(v.putBack)}'s change`}</div>` : v.changes ? `<div class="dp-n ver-what">${esc(v.changes)}</div>` : ""}`;
      it.addEventListener("click", () => show(v));
      box.append(it);
    }
    p.querySelector(".dp-close").addEventListener("click", close);
    p.querySelector(".ver-name-btn")?.addEventListener("click", async () => { if (await askName(A.id, S.list[0])) render(); });
  }

  // The version over the live page: a bar that says which, and the page as it was, read-only.
  // A deck's version is marked against another (deck-versions.js in the frame): the one before, now, or one picked.
  const compares = A.type === "slides";
  const labelOf = (x) => (x.current ? "Now" : verLabel(x, whenText));
  function show(v, against = compares ? startWith(S.list, v) : "") {
    if (v.current) { closeVersion(); render(); return; }
    S.open = v.id;
    render();
    closeVersion(false);
    const view = document.createElement("div");
    view.className = "vh-view";
    view.innerHTML = `<div class="vh-bar" role="status"><span class="vh-what" title="The version from ${esc(whenIn(v.at))} by ${esc(whoText(v))}">${esc(verLabel(v, whenText))} · ${esc(whoText(v))}</span><span class="grow"></span>
      ${compares ? changesButton() : ""}${compares && S.list.length > 1 ? compareSelect(S.list, v, against, labelOf) : ""}${nameButton(v, A.readOnly)}<button type="button" class="btn vh-back">Back to current</button>${A.readOnly ? "" : `<button type="button" class="btn primary vh-restore" title="Restore this version">Restore</button>`}</div>`;
    view.querySelector(".vb-cmp select")?.addEventListener("change", (e) => show(v, e.target.value));
    wireChanges(view.querySelector(".vh-bar"));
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
        if (!document.querySelector("dialog[open]")) frame.focus();       // not from under a name being typed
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
    view.querySelector(".ver-name-it")?.addEventListener("click", async (e) => {
      const b = e.currentTarget;
      if (!await askName(A.id, v)) return;
      b.textContent = v.name ? "Rename" : "Name";
      view.querySelector(".vh-what").textContent = `${verLabel(v, whenText)} · ${whoText(v)}`;
      const had = S.list.find((x) => x.id === v.id);
      if (had) { if (v.name) had.name = v.name; else delete had.name; }
      render();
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
    // the whole deck's change, and on the slide shown which words and boxes
    const D = S.view.deck ||= {};
    if ("text" in e.data) D.text = String(e.data.text || "");
    if ("slide" in e.data) D.slide = String(e.data.slide || "");
    const html = D.text ? `${legend([["chg", "changed"], ["add", "new"], ["del", "gone"], ["mov", "moved"]])}<p class="vb-said">${esc(D.text)}</p>${D.slide ? `<p class="vb-slide">${esc(D.slide)}</p>` : ""}` : "";
    setChanges(S.view.querySelector(".vh-bar"), html);
  });

  addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.target.closest?.("input, textarea, [contenteditable], dialog, .menu")) return;
    // Escape steps back: from a version shown to the list, from the list to the design.
    if (S.view) { closeVersion(); render(); }
    else if (S.el && S.el.contains(document.activeElement) && !document.querySelector(".menu")) close();   // only from the list itself
  });

  return { open, close, changed, get isOpen() { return !!S.el; }, get viewing() { return !!S.view; } };
}
