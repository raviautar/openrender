// What a render's page loads after its first look: menus, side panels, find, export and the like. The page is there to be
// read and typed in first; its other parts come by themselves as soon as it is quiet, the likeliest first, so a press
// finds them in. One pressed before that is loaded at once, before the rest, and does what it was pressed for.
//
//   const menus = later("./artifact-more.js")     a part, by its file; nothing is loaded yet
//   menus()        -> its module, loaded once; asked again after a failure (the line dropped, the site just changed)
//   menus.now()    -> its module if it is in, else null
//   menus.when(fn)  fn(module) once it is in, whatever asked for it
//   press(menus, (m) => m.open(...), { say, typing })   does it now, or as soon as the part is in; the latest press counts.
//                  typing: what it opens has a box, and words typed meanwhile are for that (⌘F, then a word at once)
//   soon()         the page's own scripts are nearly in: the first of them are on their way right behind
//   quiet()        the page can be used: load the rest
//   whenIn(menus)  -> its module, asked for until it comes
//   whenGone(fn)   fn() each time one of the rest doesn't come: the line dropped, or the app has other files now
//
// later(file, { first: true })  what is pressed first (the ··· menu, a sheet's menus): right behind the page's own scripts
//                { next: true }  pressed soon after (Present): the first of the others
//                { last: true }  nobody presses it: after the others
//                { rare: true }  loaded only when it is used, for what few open
//                { plain: true } drawn with the styles the page has from the start: it waits for no others
// site/lib/supabase/host.mjs and test/page-weight read these out of the files, so they are written just like this.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TRIES = [400, 1500];                    // a load that fails is tried again after these
const parts = new Map();
let isQuiet = false, filling = null, asking = 0, gone = null;
export const whenGone = (fn) => { gone = fn; };

export function later(file, { rare = false, first = false, next = false, last = false, plain = false } = {}) {
  const there = parts.get(file);
  if (there) return there;
  const url = new URL(file, import.meta.url).href;
  const waiting = [];
  let mod = null, going = null, failed = 0;
  async function load() {
    asking++;
    ahead(brings(file));
    const dressed = styles();
    try {
      for (let n = 0; ; n++) {
        // some browsers keep a script that failed as failed: another address asks for it anew
        try { const m = await import(failed > 1 ? `${url}?again=${failed}` : url); if (!plain) await dressed; return m; } catch (e) { failed++; if (n >= TRIES.length) throw e; await wait(TRIES[n]); }
      }
    } finally { asking--; }
  }
  const get = () => (mod ? Promise.resolve(mod) : going ||= load().then((m) => { going = null; mod = m; for (const f of waiting.splice(0)) f(m); return m; }, (e) => { going = null; if (isQuiet) again(); throw e; }));
  get.now = () => mod;
  get.when = (fn) => { if (mod) fn(mod); else waiting.push(fn); };
  Object.assign(get, { file, rare, turn: first ? 0 : next ? 1 : last ? 3 : 2 });
  parts.set(file, get);
  if (isQuiet) fill();
  return get;
}

// Its module however long the line is down: for what is drawn on the page as soon as it can be (an equation, a diagram).
export async function whenIn(part) {
  for (;;) try { return await part(); } catch { await lineBack(); }
}
// The browser says it is back online, or it is time to look whether it is.
export const lineBack = () => new Promise((r) => { globalThis.addEventListener?.("online", r, { once: true }); setTimeout(r, 15000)?.unref?.(); });

let turn = 0;
export function press(part, does, { say = null, typing = false } = {}) {
  const mine = ++turn, m = part.now();
  if (m) return does(m);
  const typed = typing ? keep(() => turn++) : null, slow = setTimeout(() => { if (mine === turn) say?.("wait"); }, 1200);
  return part().then((x) => (mine === turn ? does(x) : undefined), () => { if (mine === turn) say?.("failed", () => press(part, does, { say, typing })); })
    .finally(() => { clearTimeout(slow); typed?.(mine === turn); });
}
// Keys pressed from now on are kept, not taken by the page: a word typed for a box that isn't there yet is no word for the
// cell or the line behind it. Escape, or a press elsewhere, leaves it (off). -> done(put): what was typed goes into the box
function keep(off) {
  const keys = [];
  const stop = () => { removeEventListener("keydown", onKey, true); removeEventListener("pointerdown", left, true); };
  const left = () => { off(); stop(); keys.length = 0; };
  const onKey = (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    if (e.key !== "Escape" && e.key !== "Enter" && e.key !== "Backspace" && e.key.length !== 1) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key === "Escape") return left();
    if (e.key === "Backspace") keys.pop(); else keys.push(e.key);
  };
  addEventListener("keydown", onKey, true);
  addEventListener("pointerdown", left, true);
  return (put) => {
    stop();
    const box = document.activeElement;
    if (!put || !keys.length || !box?.matches?.("input, textarea")) return;
    for (const k of keys) {
      if (k === "Enter") box.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", code: "Enter", bubbles: true, cancelable: true }));
      else { box.setRangeText(k, box.selectionStart, box.selectionEnd, "end"); box.dispatchEvent(new InputEvent("input", { bubbles: true, data: k, inputType: "insertText" })); }
    }
  };
}

// The rest, one after another, each with the files of the one after it on their way behind it, and never beside something
// somebody waits for: what is pressed then has the line nearly to itself.
function fill() {
  filling ||= (async () => {
    const left = () => [...parts.values()].filter((p) => !p.now() && !p.rare).sort((a, b) => a.turn - b.turn);
    while (left().length) {
      while (asking) await wait(40);
      const [get, next] = left();
      if (!get) break;
      const loaded = get();
      if (next) ahead(brings(next.file));
      try { await loaded; } catch { gone?.(); return; }      // no line: again() goes on
    }
    styles(true);
  })().finally(() => { filling = null; });
}
let timer = 0;
function again() { clearTimeout(timer); timer = setTimeout(() => { if (isQuiet) fill(); }, 8000); timer?.unref?.(); }

// The style files its first look goes without stand in the hosted page without an address (data-href, in their places
// among the others). Those its own later parts are drawn with (data-near) get it with the first part that is asked for,
// and no part is drawn before them, unless they take longer than STYLED; the other kinds' (all) come last of everything.
// One that fails is asked for again.
const STYLED = 3000;
let near = null, all = null;
const bare = (which) => [...(globalThis.document?.querySelectorAll?.(which) || [])].map((l) => dress(l));
function styles(every = false) {
  near ||= Promise.race([wait(STYLED), Promise.all(bare("link[data-near]:not([href])"))]);
  return every ? (all ||= Promise.all(bare("link[data-href]:not([href])"))) : near;
}
const dress = (l, n = 0) => new Promise((ok) => {
  l.onload = ok;
  l.onerror = async () => { await wait(TRIES[n] || 8000); const next = l.cloneNode(); l.replaceWith(next); dress(next, n + 1).then(ok); };
  l.href = l.dataset.href;
});

// The hosted page comes with the names of its later parts, in their order, each with every file it brings: "its own file
// and the others | the next || the rest", the first ones before the "||". A part's files are asked for side by side.
let named = null;
const names = () => (named ||= (globalThis.document?.querySelector?.('meta[name="oa-later"]')?.content || "").split("||").map((half) => half.split("|").map((x) => x.split(" ").filter(Boolean)).filter((l) => l.length)));
const brings = (file) => names().flat().find((l) => `./${l[0]}` === file) || [];
const sent = new Set();
function ahead(list) {
  for (const f of list) {
    if (sent.has(f)) continue;
    sent.add(f);
    const l = document.createElement("link");
    l.rel = "modulepreload"; l.href = new URL(f, import.meta.url).href;
    document.head.append(l);
  }
}
export const soon = () => names()[0].forEach(ahead);

export function quiet() {
  if (isQuiet) return;
  const go = () => { isQuiet = true; styles(); fill(); };
  globalThis.addEventListener?.("online", () => { if (isQuiet) fill(); });
  if (typeof requestIdleCallback === "function") requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 200);
}
