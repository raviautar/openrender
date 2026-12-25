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
//   soon()         the page has all it needs and draws: the first of them are on their way
//   quiet()        the page can be used: load the rest
//
// A part loaded only when it is used, for what few open: later(file, { rare: true }). One nearly everybody sees (a sheet's
// toolbar), before the others: { first: true }.
// site/lib/supabase/host.mjs and test/page-weight read the names out of later("./x.js").

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const TRIES = [400, 1500];                    // a load that fails is tried again after these
const parts = new Map();
let isQuiet = false, filling = null, asking = 0;

export function later(file, { rare = false, first = false } = {}) {
  const there = parts.get(file);
  if (there) return there;
  const url = new URL(file, import.meta.url).href;
  const waiting = [];
  let mod = null, going = null, failed = 0;
  async function load() {
    asking++;
    styles();
    try {
      for (let n = 0; ; n++) {
        // some browsers keep a script that failed as failed: another address asks for it anew
        try { const m = await import(failed > 1 ? `${url}?again=${failed}` : url); await styles(); return m; } catch (e) { failed++; if (n >= TRIES.length) throw e; await wait(TRIES[n]); }
      }
    } finally { asking--; }
  }
  const get = () => (mod ? Promise.resolve(mod) : going ||= load().then((m) => { going = null; mod = m; for (const f of waiting.splice(0)) f(m); return m; }, (e) => { going = null; if (isQuiet) again(); throw e; }));
  get.now = () => mod;
  get.when = (fn) => { if (mod) fn(mod); else waiting.push(fn); };
  Object.assign(get, { rare, first });
  parts.set(file, get);
  if (isQuiet) fill();
  return get;
}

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

// The rest, one after another, and never beside something somebody waits for.
function fill() {
  filling ||= (async () => {
    for (const get of [...parts.values()].sort((a, b) => b.first - a.first)) {
      if (get.now() || get.rare) continue;
      while (asking) await wait(60);
      try { await get(); } catch { break; }      // no line: again() goes on
    }
  })().finally(() => { filling = null; });
}
let timer = 0;
function again() { clearTimeout(timer); timer = setTimeout(() => { if (isQuiet) fill(); }, 8000); timer?.unref?.(); }

// The style files its first look goes without stand in the hosted page without an address (data-href, in their places
// among the others): they get it with the first part that is asked for, and no part is drawn before them, unless they
// take longer than STYLED. One that fails is asked for again.
const STYLED = 3000;
let styled = null;
const styles = () => (styled ||= Promise.race([wait(STYLED), Promise.all([...(globalThis.document?.querySelectorAll?.("link[data-href]") || [])].map(dress))]));
const dress = (l, n = 0) => new Promise((ok) => {
  l.onload = ok;
  l.onerror = async () => { await wait(TRIES[n] || 8000); const next = l.cloneNode(); l.replaceWith(next); dress(next, n + 1).then(ok); };
  l.href = l.dataset.href;
});

// Where the page came with the names of its later parts (the hosted site: "first ones | the rest"), they are asked for side
// by side: each is then there when its turn comes, also what it brings itself. soon(): the first ones, as the page's own
// scripts are all in and it draws; quiet() the rest, once those are there.
const names = () => (globalThis.document?.querySelector?.('meta[name="oa-later"]')?.content || "").split("|").map((x) => x.split(" ").filter(Boolean));
const gone = new Set();
function ahead(list = []) {
  for (const f of list) {
    if (gone.has(f)) continue;
    gone.add(f);
    const l = document.createElement("link");
    l.rel = "modulepreload"; l.href = new URL(f, import.meta.url).href;
    document.head.append(l);
  }
}
export const soon = () => ahead(names()[0]);

export function quiet() {
  if (isQuiet) return;
  const go = async () => {
    isQuiet = true;
    styles();
    const [first, rest] = names();
    ahead(first);
    if (first?.length) await Promise.all([...parts.values()].filter((p) => p.first).map((p) => p().catch(() => {})));
    ahead(rest);
    fill();
  };
  globalThis.addEventListener?.("online", () => { if (isQuiet) fill(); });
  if (typeof requestIdleCallback === "function") requestIdleCallback(go, { timeout: 1500 }); else setTimeout(go, 200);
}
