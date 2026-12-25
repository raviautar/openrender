// OpenRender: the player inside a deck taken out as one .html (lib/design-out.mjs). It shows the slides with no server and
// no network, as Present does: arrows, Space, Page Up and Down, Home and End, a click or tap on a side, a swipe, links
// between slides, their transitions, full screen, and #3 in the address for the third slide. Not a module: the export puts
// this file after present-parts.js in one script, so what that exports is at hand here (walker, pairUp, onSwipe, linkGoal,
// canFullScreen).
//
// The data (script#deck): {title, w, h, slides: [{id, file, title, transition?, bg, doc}], left, nonce, table}. A doc
// holds marks, or-<nonce>-<n>., for what is in table: a data: address, or {t: text} that may hold marks too. Skipped slides
// and the speaker's notes are not in the file.
//
// Each slide runs in a frame of its own, sandboxed as in OpenRender, from its text (srcdoc).

const DATA = JSON.parse(document.getElementById("deck").textContent);
const MARK = new RegExp(`or-${DATA.nonce}-(\\d+)\\.`, "g");
const full = (s) => s.replace(MARK, (m, i) => { const e = DATA.table[i]; return e == null ? "" : typeof e === "string" ? e : full(e.t); });
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const list = DATA.slides, W = DATA.w, H = DATA.h, MS = 520, calm = matchMedia("(prefers-reduced-motion: reduce)");

const stage = el("main", "stage"), box = el("div", "box"), pill = el("nav", "pill"), say = el("div", "say");
stage.append(box);
stage.tabIndex = -1;
pill.setAttribute("aria-label", "Slides");
say.setAttribute("role", "status");
const button = (label, svg, on) => { const b = el("button"); b.type = "button"; b.title = label; b.setAttribute("aria-label", label); b.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true">${svg}</svg>`; b.addEventListener("click", (e) => { e.stopPropagation(); on(); }); return b; };
const prev = button("Previous slide", '<path d="M14.5 6l-6 6 6 6"/>', () => walk.step(-1)), next = button("Next slide", '<path d="M9.5 6l6 6-6 6"/>', () => walk.step(1));
const count = el("span", "count");
const wide = button("Full screen", '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())?.catch?.(() => {}));
pill.append(prev, count, next);
if (canFullScreen()) pill.append(wide);
if (DATA.left.length) pill.append(button("What isn't inside this file", '<circle cx="12" cy="12" r="8"/><path d="M12 8v4.5M12 15.8v.2"/>', () => {
  const d = el("dialog"), ul = el("ul"), ok = el("button", "ok", "Close");
  for (const l of DATA.left) ul.append(el("li", null, `${l.what}: ${l.why}${l.boards.length ? ` (${l.boards.slice(0, 5).join(", ")}${l.boards.length > 5 ? ` and ${l.boards.length - 5} more` : ""})` : ""}.`));
  ok.addEventListener("click", () => d.close());
  d.append(el("h2", null, "Not inside this file"), ul, ok);
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  d.showModal();
}));
document.body.append(stage, pill, say);

function size() {
  const z = Math.min(innerWidth / W, innerHeight / H);
  box.style.width = `${W * z}px`;
  box.style.height = `${H * z}px`;
  box.style.setProperty("--z", String(z));
}
addEventListener("resize", size);
size();

// ---------- the slides' frames: the one on show and its neighbours

const frames = new Map();
function frameOf(i) {
  let f = frames.get(i);
  if (f) return f;
  f = el("iframe", "slide");
  f.setAttribute("sandbox", "allow-scripts allow-popups allow-popups-to-escape-sandbox");
  f.tabIndex = -1;
  f.width = W; f.height = H;
  f.title = list[i].title || `Slide ${i + 1}`;
  f.style.background = list[i].bg;
  f.ready = new Promise((done) => { f.addEventListener("load", () => setTimeout(done, 40), { once: true }); setTimeout(done, 5000); });
  f.srcdoc = full(list[i].doc);
  box.append(f);
  frames.set(i, f);
  return f;
}
let req = 0;
const ask = (f, type, data = {}) => new Promise((done) => {
  const mine = `d${++req}`, t = setTimeout(() => end(null), 1500);
  const on = (e) => { if (e.source === f.contentWindow && e.data?.source === "oa-board" && e.data.type === "reply" && e.data.req === mine) end(e.data.data); };
  const end = (v) => { clearTimeout(t); removeEventListener("message", on); done(v); };
  addEventListener("message", on);
  try { f.contentWindow.postMessage({ source: "oa-host", type, req: mine, ...data }, "*"); } catch { end(null); }
});

let shown = null, links = [];
async function show(i, dir) {
  const was = shown, f = frameOf(i);
  count.textContent = `${i + 1} / ${list.length}`;
  prev.disabled = i === 0;
  next.disabled = i === list.length - 1;
  await f.ready;
  if (was === f) return;
  // a transition belongs to the slide it leads to; back, the way it came
  const t = !was || calm.matches ? null : (dir > 0 ? list[i] : list[i + 1])?.transition;
  const still = dir > 0 ? i - 1 : i + 1;
  const wasAt = was && [...frames].find(([, x]) => x === was)?.[0];
  if (t === "magic" && wasAt === still) { const [from, to] = await Promise.all([ask(was, "magic"), ask(f, "magic")]); await ask(f, "flip", { items: pairUp(from, to), ms: MS + 180 }); }
  f.classList.add("on");
  f.style.zIndex = "2";
  if (was) was.style.zIndex = "1";
  if (t && wasAt === still) {
    const o = { duration: MS, easing: "cubic-bezier(.4,0,.2,1)" }, at = (x) => ({ transform: `translateX(${x * dir * box.clientWidth}px) scale(var(--z))` });
    if (t === "push") { was.animate([at(0), at(-1)], o); await f.animate([at(1), at(0)], o).finished.catch(() => {}); }
    else if (t === "magic") { f.animate([{ opacity: 0.6 }, { opacity: 1 }], { duration: 120 }); await new Promise((r) => setTimeout(r, MS + 200)); }
    else await f.animate([{ opacity: 0 }, { opacity: 1 }], { duration: MS, easing: "ease" }).finished.catch(() => {});
  }
  if (was) was.classList.remove("on");
  shown = f;
  try { history.replaceState(null, "", `#${i + 1}`); } catch {}
  say.textContent = `Slide ${i + 1} of ${list.length}${list[i].title ? `: ${list[i].title}` : ""}`;
  links = [];
  ask(f, "links").then((l) => { if (shown === f && Array.isArray(l)) links = l.slice(0, 300); });
  for (const [k, x] of frames) if (Math.abs(k - i) > 2) { x.remove(); frames.delete(k); }
  for (const k of [i + 1, i - 1]) if (list[k]) frameOf(k);
}
const fromHash = () => Math.max(1, Math.min(list.length, Number(/^#(\d+)$/.exec(location.hash)?.[1]) || 1)) - 1;
const walk = walker({ count: list.length, at: fromHash(), show });
walk.start();
addEventListener("hashchange", () => walk.to(fromHash()));

// ---------- a person's keys, clicks and fingers

function key(k) {
  if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(k)) walk.step(1);
  else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(k)) walk.step(-1);
  else if (k === "Home") walk.to(0);
  else if (k === "End") walk.to(list.length - 1);
  else if (k === "f" || k === "F") { if (canFullScreen()) wide.click(); }
  else return false;
  return true;
}
addEventListener("keydown", (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing || document.querySelector("dialog[open]")) return;
  if ((e.key === " " || e.key === "Enter") && e.target.closest?.("button")) return;       // the button's own press
  if (key(e.key)) e.preventDefault();
});
function goalAt(e) {
  const b = box.getBoundingClientRect(), z = b.width / W || 1, x = (e.clientX - b.left) / z, y = (e.clientY - b.top) / z;
  const l = links.findLast?.((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
  return l ? linkGoal(l.href, list) : null;
}
let swiped = 0;
onSwipe(stage, (d) => { swiped = Date.now(); walk.step(d); });
stage.addEventListener("click", (e) => {
  if (Date.now() - swiped < 400) return;
  const to = goalAt(e);
  if (to) { if (to.open) window.open(to.open, "_blank", "noopener,noreferrer"); else walk.to(to.slide); return; }
  walk.step(e.clientX < innerWidth / 3 ? -1 : 1);
});
stage.addEventListener("mousemove", (e) => { stage.style.cursor = goalAt(e) ? "pointer" : ""; });

// The pill goes when nobody moves, and is back at once.
let rest = null;
const wake = () => { document.body.classList.remove("rest"); clearTimeout(rest); rest = setTimeout(() => { if (!pill.matches(":hover, :focus-within")) document.body.classList.add("rest"); }, 2600); };
for (const t of ["mousemove", "keydown", "touchstart", "focusin"]) addEventListener(t, wake, { passive: true });
wake();
stage.focus({ preventScroll: true });
