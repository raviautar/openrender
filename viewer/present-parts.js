// OpenRender presenting: the parts that need no page of OpenRender around them, shared by the player (present.js) and the
// deck taken out as one .html (standalone-deck.js, lib/design-out.mjs, which puts this file's text inside).

// Magic move's pairs: each element of the slide coming in with the first one not yet taken of the slide going out
// that has the same key (dc-shim.js: the same id, words, or a shape's kind or a picture's source, in order).
export function pairUp(from, to) {
  const used = new Set(), items = [];
  for (const b of to || []) {
    if (!b.key) continue;
    const k = (from || []).findIndex((x, n) => x.key === b.key && !used.has(n));
    if (k < 0) continue;
    used.add(k);
    items.push({ path: b.path, from: from[k].rect });
  }
  return items;
}

// Where the show is. Quick presses add up, and it goes straight to the last place asked for, not through each one on
// the way. show(i, dir) shows a slide; the next one waits for it. -> {to(i), step(by), at, settled}
export function walker({ count, at, show }) {
  let want = at, moving = false;
  async function walk(i, dir) {
    moving = true;
    for (;;) {
      const from = at;
      at = i;
      // false: it couldn't go there (the slide can't load), and stays where it was
      let ok;
      try { ok = await show(i, dir); } catch (e) { console.error(e); }
      if (ok === false) { at = want = from; break; }
      if (want === at) break;
      dir = want > at ? 1 : -1;
      i = want;
    }
    moving = false;
  }
  return {
    start: () => walk(at, 1),
    to(i) { want = Math.max(0, Math.min(count - 1, i)); if (!moving && want !== at) walk(want, want > at ? 1 : -1); },
    step(by) { this.to(want + by); },
    get at() { return at; },
    get settled() { return want === at; },
  };
}

// A finger's swipe over an element: on(1) to the left, on(-1) to the right. Not a drag up or down, not two fingers,
// and not while the page is zoomed in (the finger moves around in it then).
export function onSwipe(el, on) {
  let from = null;
  el.addEventListener("touchstart", (e) => {
    const t = e.touches[0];
    from = e.touches.length === 1 && !((window.visualViewport?.scale || 1) > 1.01) ? { x: t.clientX, y: t.clientY } : null;
  }, { passive: true });
  el.addEventListener("touchcancel", () => { from = null; });
  el.addEventListener("touchend", (e) => {
    const a = from, t = e.changedTouches[0];
    from = null;
    if (!a || !t) return;
    const dx = t.clientX - a.x, dy = t.clientY - a.y;
    if (Math.abs(dx) >= 48 && Math.abs(dx) > 1.5 * Math.abs(dy)) on(dx < 0 ? 1 : -1, e);
  });
}

// An iPhone has no full screen for a page.
export const canFullScreen = () => typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled !== false;

// The presenter window needs a screen beside the one the room sees: a phone opens it as a tab over the slides.
export const canPresenterView = () => !(matchMedia("(hover: none) and (pointer: coarse)").matches && Math.min(screen.width, screen.height) < 600);

// Where a link on a slide goes: another slide of the show ({slide: its place}), an address opened in a tab of its own
// ({open}), or nowhere (null). What the slide's frame says is checked here, not believed.
export function linkGoal(href, list) {
  const s = /^#slide-([\w-]{1,80})$/.exec(String(href || ""));
  if (s) { const i = list.findIndex((x) => x.id === s[1] || x.file === `slide-${s[1]}.html`); return i >= 0 ? { slide: i } : null; }
  try { const u = new URL(String(href)); return /^(https?|mailto|tel):$/.test(u.protocol) ? { open: u.href } : null; } catch { return null; }
}

// Keys of a word being composed (Japanese, Chinese, Korean) are the keyboard's: its Enter ends the word and nothing else.
export const composing = (e) => !!e.isComposing || e.keyCode === 229;

// While the room's window presents, its tab keeps the slide it is at: a reload goes back to the slides (viewer/present.js).
export const PRESENTING = (id) => `oa-presenting-${id}`;
export function presentingAfterReload(id) {
  try { const v = JSON.parse(sessionStorage.getItem(PRESENTING(id)) || "null"); return v && typeof v.slide === "string" ? v : null; } catch { return null; }
}
