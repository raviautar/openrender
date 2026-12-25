// OpenRender play mode for a design: one board, live, at #play-<board>. Links inside it to another board open that
// board here, and the browser's back and forward walk through them. The second bar holds ← (back to the canvas) and
// the screen's name with a menu of every board on its page, then full screen, Fill | Fit, reload, and the bar's own
// tweaks, comments and Share. Fit shows the board at its own size, scaled down to the window when it is bigger, centred
// (playFit); Fill gives it the whole area. Either way the bottom toolbar keeps only Ask agent. Play ▾ on the canvas lists the prototypes (boards marked
// is_interactive) and the static artboards.

import { icon, esc, decoded, openMenu } from "./ui.js";
import { K, singleKeys } from "./keys.js";
import { askedFor } from "./frame-in.js";

const $ = (s) => document.querySelector(s);
const enc = encodeURIComponent;
const MODE_KEY = "oa-play-fit";

// "#play-Home" or "#play-Home.dc.html" -> "Home.dc.html" when the design has it; null otherwise.
export function playTarget(hash, boards) {
  const m = /^#play-(.+)$/.exec(hash || "");
  if (!m) return null;
  return boardNamed(decoded(m[1]), boards);
}
// A board by its file, its file without .dc.html, or its title (links may use any of them).
export function boardNamed(name, boards) {
  name = String(name || "").replace(/^#/, "").replace(/[?#].*$/, "").split("/").pop();
  if (!name) return null;
  if (boards[name]) return name;
  if (boards[name + ".dc.html"]) return name + ".dc.html";
  const low = name.toLowerCase();
  return Object.keys(boards).find((f) => (boards[f].title || "").toLowerCase() === low || f.toLowerCase() === low + ".dc.html") || null;
}
// Fit: the scale s (never above 1) and the board's height in its own pixels that shows. The whole board fits when
// that keeps it at least 60% as big as fitting its width; a taller one fits its width and scrolls inside.
export function playFit(bw, bh, rw, rh) {
  bw = bw > 0 ? bw : rw; bh = bh > 0 ? bh : rh;
  const sw = Math.min(1, Math.max(120, rw) / bw);
  const sAll = Math.min(sw, Math.max(120, rh) / bh);
  const s = sAll >= sw * 0.6 ? sAll : sw;
  return { s, w: bw, h: Math.min(bh, Math.max(120, rh) / s) };
}

export const playHash = (file) => `#play-${enc(String(file).replace(/\.dc\.html$/, ""))}`;

// Boards in reading order: rows top to bottom (boards within 200 px of each other's top share a row), then left to
// right. Play's arrows, the Screens menu and N on the canvas all walk them this way.
export function readingOrder(list) {
  return [...list].sort((a, b) => (Math.abs(a.b.y - b.b.y) > 200 ? a.b.y - b.b.y : a.b.x - b.b.x));
}

// Play ▾: the prototypes (the first with ⌘↩) and the static artboards, page by page in order. Given pageName and
// boards on more than one page, the static artboards come under their page's name, so same-named boards
// ("S1.1 …") on different pages can be told apart.
export function playMenuItems(boardsInOrder, go, pageName = null) {
  const proto = boardsInOrder.filter(({ b }) => b.is_interactive);
  const still = boardsInOrder.filter(({ b }) => !b.is_interactive);
  const row = ({ file, b }, i, hint) => ({ label: b.title || file.replace(/\.dc\.html$/, ""), icon: hint ? "play" : "frame", ...(hint && i === 0 ? { hint: K("⌘↵") } : {}), onSelect: () => go(file) });
  const items = [{ head: "Prototypes" }];
  if (proto.length) items.push(...proto.map((x, i) => row(x, i, true)));
  else items.push({ label: "No prototypes yet", disabled: true });
  if (!still.length) return items;
  const pages = pageName ? [...new Set(still.map((x) => x.page))] : [];
  if (pages.length > 1) {
    items.push("-", { head: "Static artboards" });
    for (const pg of pages) items.push({ head: pageName(pg) || "Page", sub: true }, ...still.filter((x) => x.page === pg).map((x, i) => row(x, i, false)));
  } else items.push("-", { head: "Static artboards" }, ...still.map((x, i) => row(x, i, false)));
  return items;
}

// D: the design (design.js's api): canvas, boardsFor, pageOf, boardUrl, go.
export function initPlay(D) {
  const P = { file: null, frame: null, fill: false, from: null };
  try { P.fill = localStorage.getItem(MODE_KEY) === "fill"; } catch {}

  const stageEl = document.createElement("div");
  stageEl.id = "play-stage";
  stageEl.hidden = true;
  stageEl.innerHTML = `<div class="play-holder"></div>`;
  document.body.append(stageEl);
  const holder = stageEl.firstChild;

  // The bar's own parts: ← and the screen's name on the left; full screen, Fill | Fit and reload on the right.
  const left = document.createElement("div");
  left.className = "play-left";
  left.hidden = true;
  left.innerHTML = `<button type="button" class="icon-btn" data-p="back" aria-label="Back to the design" data-tip="Back to the design" data-tip-pos="right">${icon("arrowLeft", 16)}</button>
    <button type="button" class="text-btn play-screen" data-p="screens" aria-haspopup="menu"><span class="nm"></span>${icon("down", 14)}</button>`;
  $(".subbar .left").append(left);
  const right = document.createElement("div");
  right.className = "play-right";
  right.hidden = true;
  right.innerHTML = `<button type="button" class="icon-btn" data-p="full" aria-label="Full screen" data-tip="Full screen" data-tip-pos="left">${icon("fullscreen", 16)}</button>
    <span class="seg" role="group" aria-label="Fill or fit"><button type="button" data-p="fill" aria-pressed="false">Fill</button><button type="button" data-p="fit" aria-pressed="false">Fit</button></span>
    <button type="button" class="icon-btn" data-p="reload" aria-label="Reload" data-tip="Reload the screen" data-tip-pos="left">${icon("refresh", 16)}</button>`;
  const rb = $(".subbar .right");
  rb.insertBefore(right, rb.firstChild);

  const onClick = (e) => {
    const b = e.target.closest("[data-p]");
    if (!b) return;
    const p = b.dataset.p;
    if (p === "back") back();
    else if (p === "screens") screensMenu(b);
    else if (p === "full") { const el = stageEl; (document.fullscreenElement ? document.exitFullscreen() : el.requestFullscreen?.())?.catch?.(() => {}); }
    else if (p === "fill") setFill(true);
    else if (p === "fit") setFill(false);
    else if (p === "reload") reload();
  };
  left.addEventListener("click", onClick);
  right.addEventListener("click", onClick);

  function boardsOnPageOf(file) {
    const b = D.canvas.boards[file];
    return b ? readingOrder(D.boardsFor(D.pageOf(b))) : [];
  }

  // → or Page Down (N): the next screen on the page; ← or Page Up (⇧N): the one before. Returns whether it moved.
  function step(d) {
    const list = boardsOnPageOf(P.file);
    const i = list.findIndex((x) => x.file === P.file);
    const next = list[i + d];
    if (!next) return false;
    open(next.file);
    return true;
  }

  // A key in play mode, pressed here or inside the played board (the board passes it on, dc-shim.js).
  function key(k, shift = false) {
    if (!P.file) return false;
    if (k === "Escape") { if (document.fullscreenElement) return false; back(); return true; }
    if (k === "ArrowRight" || k === "PageDown" || ((k === "n" || k === "N") && !shift && singleKeys())) { step(1); return true; }
    if (k === "ArrowLeft" || k === "PageUp" || ((k === "n" || k === "N") && shift && singleKeys())) { step(-1); return true; }
    return false;
  }

  function screensMenu(anchor) {
    const items = [{ head: "Screens" }, ...boardsOnPageOf(P.file).map(({ file, b }) => ({
      label: b.title || file.replace(/\.dc\.html$/, ""), checked: file === P.file, onSelect: () => open(file),
    }))];
    openMenu(anchor, items);
  }

  // Open a board in play mode: the hash moves (a new history entry, so back and forward walk the screens).
  function open(file, { fill, replace = false } = {}) {
    if (!D.canvas.boards[file]) return;
    if (fill != null) setFill(fill, { save: false });
    const h = playHash(file);
    if (location.hash !== h) {
      if (!P.file) P.from = location.hash || null;
      // Each screen played is a step in the browser's history, counted from the design (back() goes back that far).
      if (replace) history.replaceState(history.state, "", h);
      else history.pushState({ play: P.file ? (history.state?.play || 0) + 1 : 1 }, "", h);
    }
    show(file);
  }

  // Show what the hash says (called on load and on every hashchange).
  function show(file) {
    const b = D.canvas.boards[file];
    if (!b) { close(); return; }
    const was = P.file;
    P.file = file;
    P.page = D.pageOf(b);      // where back goes, also once the board is gone (an agent deleted it)
    if (!was) { P.came = document.activeElement; stageEl.tabIndex = -1; }
    document.body.classList.add("play-open");
    document.body.classList.toggle("play-fill", P.fill);
    stageEl.hidden = false;
    left.hidden = right.hidden = false;
    left.querySelector(".nm").textContent = b.title || file.replace(/\.dc\.html$/, "");
    for (const x of right.querySelectorAll('[data-p="fill"], [data-p="fit"]')) x.setAttribute("aria-pressed", String((x.dataset.p === "fill") === P.fill));
    if (was !== file || !P.frame) {
      // The bars rest for a moment while the screen changes.
      document.body.classList.add("play-changing");
      setTimeout(() => document.body.classList.remove("play-changing"), 260);
      const frame = document.createElement("iframe");
      frame.id = "play-frame";
      frame.setAttribute("sandbox", "allow-scripts allow-forms allow-popups");
      frame.title = b.title || file;
      frame.src = D.boardUrl(file);
      // Once the board is there the keyboard goes into it (its fields and scrolling are its own; Escape, the arrows and N
      // come back up, dc-shim.js), unless a menu or a field took it meanwhile.
      frame.addEventListener("load", () => {
        const at = document.activeElement;
        if (P.frame === frame && (!at || at === document.body || at === stageEl || at === P.came)) frame.focus?.({ preventScroll: true });
      });
      holder.replaceChildren(frame);
      P.frame = frame;
      onItsWay();
    }
    // The keyboard is in the screen shown, and back where it was once that closes.
    if (!was) stageEl.focus?.({ preventScroll: true });
    layout();
  }

  function layout() {
    const b = P.file && D.canvas.boards[P.file];
    if (!b || !P.frame) return;
    const r = stageEl.getBoundingClientRect();
    if (P.fill) {
      holder.style.cssText = "";
      holder.className = "play-holder fill";
      P.frame.style.cssText = "";
      return;
    }
    holder.className = "play-holder fit";
    // Its own size, scaled down to the window when it is bigger, centred; a long board scrolls inside.
    // A margin round it when it is scaled on a wide screen (a phone needs every pixel), so it reads as a screen on the stage, not a stripe.
    let f = playFit(b.w, b.h, r.width, r.height);
    if (f.s < 1 && r.width > 640) f = playFit(b.w, b.h, r.width - 48, r.height - 48);
    const { s, w, h } = f;
    holder.style.width = w * s + "px";
    holder.style.height = h * s + "px";
    holder.style.borderRadius = (b.radius ?? 0) * s + "px";
    Object.assign(P.frame.style, { width: w + "px", height: h + "px", transform: s < 1 ? `scale(${s})` : "", transformOrigin: "0 0" });
  }

  function setFill(on, { save = true } = {}) {
    P.fill = !!on;
    if (save) { try { localStorage.setItem(MODE_KEY, P.fill ? "fill" : "fit"); } catch {} }
    if (P.file) show(P.file);
  }

  function reload() {
    if (!P.frame) return;
    P.frame.src = D.boardUrl(P.file) + "?r=" + Date.now();
    onItsWay();
  }
  function onItsWay() {
    const { frame } = P;
    P.coming = true;         // until it says it's ready (design.js)
    askedFor(frame, () => P.frame === frame && P.coming, reload);
  }

  function close() {
    if (!P.file && stageEl.hidden) return;
    P.file = null;
    P.frame = null;
    holder.replaceChildren();
    stageEl.hidden = true;
    left.hidden = right.hidden = true;
    document.body.classList.remove("play-open", "play-fill", "play-changing");
    if (document.fullscreenElement === stageEl) document.exitFullscreen?.().catch?.(() => {});
    // Back to what opened it, or the canvas.
    const came = P.came?.isConnected && P.came !== document.body ? P.came : D.stage;
    came?.focus?.({ preventScroll: true });
    P.came = null;
  }

  // ← : back to the canvas, on the board's page.
  function back() {
    const b = P.file && D.canvas.boards[P.file];
    const page = b ? D.pageOf(b) : P.page ?? null;
    const file = b ? P.file : null;
    const steps = history.state?.play;
    close();
    // Played from this page: back in the browser's history to it, so Back afterwards doesn't play again.
    if (steps > 0 && page != null && P.from === `#page-${page}`) {
      const then = () => { removeEventListener("hashchange", then); if (file) D.showBoard(file); };
      addEventListener("hashchange", then);
      history.go(-steps);
      return;
    }
    D.go(page, true);
    if (file) D.showBoard(file);
  }

  // A name a link uses: a board on the same page first (a duplicated page's boards keep their titles), then anywhere.
  function boardNear(name, file) {
    const all = D.canvas.boards, b = all[file];
    if (b) {
      const page = D.pageOf(b);
      const here = Object.fromEntries(Object.entries(all).filter(([, x]) => D.pageOf(x) === page));
      const f = boardNamed(name, here);
      if (f) return f;
    }
    return boardNamed(name, all);
  }

  // A link inside the played board: the board it names, here.
  function navigate(source, href) {
    if (!P.frame || source !== P.frame.contentWindow) return false;
    const target = boardNear(decoded(href), P.file);
    if (target) open(target);
    return true;
  }

  // The stage changes size with the window, and also when the header hides or full screen starts.
  if (typeof ResizeObserver === "function") new ResizeObserver(() => layout()).observe(stageEl);
  else addEventListener("resize", layout);
  document.addEventListener("keydown", (e) => {
    if (!P.file || e.target.closest?.("input, textarea, select, [contenteditable], dialog, .menu")) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (key(e.key, e.shiftKey)) e.preventDefault();
  });

  return {
    open, show, close, back, navigate, reload, setFill, screensMenu, step, key,
    get file() { return P.file; }, get fill() { return P.fill; }, get frame() { return P.frame; },
  };
}
