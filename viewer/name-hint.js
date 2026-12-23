// OpenRender: why a drag inside an artboard or a section moved nothing. A press-drag there never moves it (it picks
// layers or draws a box), so somebody who expected it to move sees nothing happen. The first time that happens in a
// browser one quiet line by the pointer says that the name moves it; it goes after a few seconds, or as soon as one
// moves. Once seen (or once one was moved by its name) it isn't shown again in this browser.
//
//   nameHint(x, y, text) -> shows the line at the pointer (client px), once per browser
//   nameMoved()          -> an artboard or a section moved: the line goes, and it won't be needed again

const KEY = "oa-name-moves", MS = 5000;
let el = null, timer = 0;

const known = () => { try { return localStorage.getItem(KEY) === "1"; } catch { return true; } };
const know = () => { try { localStorage.setItem(KEY, "1"); } catch {} };

export function nameHint(x, y, text) {
  if (known()) return;
  know();
  gone();
  el = document.createElement("div");
  el.className = "name-hint";
  el.setAttribute("role", "status");
  el.textContent = text;
  document.body.append(el);
  // Just under and right of the pointer, kept inside the window.
  const r = el.getBoundingClientRect(), vw = innerWidth, vh = innerHeight;
  el.style.left = Math.max(8, Math.min(x + 14, vw - r.width - 8)) + "px";
  el.style.top = Math.max(8, Math.min(y + 18, vh - r.height - 8)) + "px";
  timer = setTimeout(gone, MS);
}

export function nameMoved() { know(); gone(); }

function gone() {
  clearTimeout(timer);
  el?.remove();
  el = null;
}
