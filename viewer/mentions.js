// "@" in a comment or reply box: a short list of the people on this page (whoever wrote here, you, the agent), and
// a pick puts "@Name " in the words. A posted comment shows the names it points at in colour.
//
// mentionBox(ta, people) -> {open()}: people() -> [{name, kind}] is read on each "@".
//   Its keys (arrows, Enter, Tab, Escape) come before the box's own while the list is open.
// mentionHtml(escapedText, people): the escaped words with each "@Name" of a known person in a span.

import { esc, shownBottom, shownTop } from "./ui.js";
import { avatarColor, face } from "./threads.js";

// Where the list goes for a box at r: under it, above it when there's no room, and never out of what shows (a phone's
// keyboard up may have scrolled the page: what shows then starts at `top`, not at 0).
export function listTop(r, h, { top, bottom }) {
  if (r.bottom + 4 + h + 8 <= bottom) return r.bottom + 4;
  return Math.max(top + 8, Math.min(r.top, bottom) - h - 4);
}

const AT = /(^|[\s(])@([^\s@]{0,30})$/u;

export function mentionBox(ta, people) {
  let list = null, items = [], pick = 0, start = -1;
  const away = (e) => { if (list && !list.contains(e.target) && e.target !== ta) close(); };
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  let composing = false;
  ta.addEventListener("compositionstart", () => { composing = true; });
  ta.addEventListener("compositionend", () => { composing = false; });
  const close = () => { list?.remove(); list = null; vv?.removeEventListener("resize", put); vv?.removeEventListener("scroll", put); items = []; start = -1; document.removeEventListener("pointerdown", away, true); };
  const choose = (p) => {
    // A phone's keyboard may still be composing the name typed so far: leaving the box ends that, or the keyboard
    // writes the word again after the name.
    if (composing && document.activeElement === ta) {
      const at = ta.selectionStart;
      ta.blur();
      ta.focus({ preventScroll: true });
      ta.setSelectionRange(at, at);
      composing = false;
    }
    // Where the "@" is now (the caret may have moved since the list was drawn).
    const m = ta.isConnected && p ? AT.exec(ta.value.slice(0, ta.selectionStart)) : null;
    if (!m) { close(); return; }
    start = ta.selectionStart - m[2].length - 1;
    const caret = ta.selectionStart;
    // The whole word is the name typed so far, letters after the caret too.
    const before = ta.value.slice(0, start), after = ta.value.slice(caret).replace(/^[^\s@]*/, "");
    const put = `@${p.name} `;
    ta.value = before + put + after.replace(/^ /, "");
    const at = before.length + put.length;
    ta.setSelectionRange(at, at);
    close();
    ta.dispatchEvent(new Event("input", { bubbles: true }));
    ta.focus({ preventScroll: true });
  };
  const draw = () => {
    if (!items.length) { close(); return; }
    if (!list) {
      list = document.createElement("div");
      list.className = "menu mention-list";
      list.setAttribute("role", "listbox");
      list.setAttribute("aria-label", "People");
      // A press keeps the caret (and a phone's keyboard) in the box.
      list.addEventListener("pointerdown", (e) => e.preventDefault());
      list.addEventListener("mousedown", (e) => e.preventDefault());
      list.addEventListener("click", (e) => { const b = e.target.closest("button[data-i]"); if (b) choose(items[+b.dataset.i]); });
      document.body.append(list);
      // A tap anywhere else (the send arrow, the page) closes it.
      document.addEventListener("pointerdown", away, true);
      // A phone's keyboard came, went or scrolled the page: the list goes with the box.
      vv?.addEventListener("resize", put);
      vv?.addEventListener("scroll", put);
    }
    list.innerHTML = items.map((p, i) => `<button type="button" role="option" data-i="${i}" aria-selected="${i === pick}"${i === pick ? ' class="on"' : ""}><span class="avatar sm" style="background:${avatarColor(p)}">${face(p)}</span><span class="grow">${esc(p.name)}</span>${p.kind === "agent" ? '<span class="faint">agent</span>' : ""}</button>`).join("");
    put();
  };
  function put() {
    if (!list) return;
    if (!ta.isConnected) { close(); return; }
    const r = ta.getBoundingClientRect();
    const h = list.offsetHeight, w = Math.max(200, Math.min(280, r.width));
    list.style.width = w + "px";
    list.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px";
    // Above the box when there's no room under it (a phone's keyboard, the bottom of a card).
    list.style.top = listTop(r, h, { top: shownTop(), bottom: shownBottom() }) + "px";
  }
  const update = () => {
    if (!ta.isConnected || document.activeElement !== ta || ta.selectionStart !== ta.selectionEnd) { close(); return; }
    const m = AT.exec(ta.value.slice(0, ta.selectionStart));
    if (!m) { close(); return; }
    const q = m[2].toLowerCase();
    start = ta.selectionStart - m[2].length - 1;
    const seen = new Set();
    items = people().filter((p) => p?.name && !seen.has(p.name.toLowerCase()) && seen.add(p.name.toLowerCase()))
      .filter((p) => !q || p.name.toLowerCase().split(/[\s._-]+/).some((w) => w.startsWith(q)) || p.name.toLowerCase().startsWith(q))
      .slice(0, 6);
    pick = Math.min(pick, Math.max(0, items.length - 1));
    draw();
  };
  ta.addEventListener("input", () => { pick = 0; update(); });
  ta.addEventListener("click", update);
  // The caret moved (arrows, Home, End) or the box was emptied by a send: the list follows, or goes.
  ta.addEventListener("keyup", (e) => { if (list && !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) update(); });
  ta.addEventListener("change", update);
  ta.addEventListener("blur", () => setTimeout(() => { if (document.activeElement !== ta) close(); }, 0));
  // Capture, so these keys are taken before the box sends on Enter or closes on Escape.
  ta.addEventListener("keydown", (e) => {
    if (!list || e.isComposing || e.keyCode === 229) return;
    if (!ta.isConnected) { close(); return; }
    const take = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { take(); pick = (pick + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length; draw(); }
    else if (e.key === "Enter" || e.key === "Tab") { take(); choose(items[pick]); }
    else if (e.key === "Escape") { take(); close(); }
  }, true);
  return { close };
}

export function mentionHtml(html, people) {
  const names = [...new Set(people().map((p) => p?.name).filter(Boolean))].sort((a, b) => b.length - a.length);
  if (!names.length) return html;
  const alt = names.map((n) => esc(n).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return html.replace(new RegExp(`(^|[\\s(])@(${alt})(?![\\p{L}\\p{N}])`, "gu"), (_, pre, n) => `${pre}<span class="mention">@${n}</span>`);
}
