// OpenRender sheet page: what a formula can't do by itself goes to the person's agent from the cell it is in. A cell that
// shows an error has a small button beside it while it is picked, for its card (viewer/sheet-notes.js): what is wrong, the
// likely fix, Ask agent, Edit the formula. A formula typed in plain words ("=total of the north column") offers to ask the agent for it, instead of
// saving #NAME?. Both only write into the chat's box: nothing is sent until the person sends it.
//
//   plainWords("=total of north", known) -> "total of north" | null     known(name): a name or a table the sheet has
//   createFix(X) -> {place(): with every drawing, wanted(text, r, c): asks for a formula}

import { addr } from "./sheet-formula.js";

const CELL = /^\$?[A-Z]{1,3}\$?\d+$/i, COLUMN = /^\$?[A-Z]{1,3}$/;
// Two words side by side with only a space between them, one of them nothing the sheet knows: no formula reads like that
// (a space between two ranges is where they cross).
export function plainWords(text, known = () => false) {
  const t = String(text ?? "").trim(), said = t.slice(1).trim();
  if (!t.startsWith("=") || said.length > 300) return null;
  const bare = said.replace(/"(?:[^"]|"")*"?/g, "0").replace(/'(?:[^']|'')*'!/g, "").replace(/\[[^\]]*\]?/g, "");
  const words = [...bare.matchAll(/[\p{L}\p{N}_$.:!]+/gu)].map((m) => ({ w: m[0], at: m.index, end: m.index + m[0].length }));
  const strange = (x) => /^\p{L}/u.test(x.w) && bare[x.end] !== "(" && !/^(true|false)$/i.test(x.w) && !x.w.split(/[:!]/).every((p) => CELL.test(p) || COLUMN.test(p) || known(p));
  return words.some((b, i) => i && /^\s+$/.test(bare.slice(words[i - 1].end, b.at)) && (strange(words[i - 1]) || strange(b))) ? said : null;
}

export function createFix(X) {
  const { G, grid } = X, btn = document.createElement("button");
  btn.type = "button";
  btn.className = "sx-fix";
  btn.hidden = true;
  btn.textContent = "?";
  btn.setAttribute("aria-haspopup", "dialog");
  grid.over.append(btn);

  const chat = () => X.ctx.chat?.();
  const say = (r, c, words) => chat()?.open(`In the sheet “${X.sheetName()}”, cell ${addr(r, c)}${words}`);
  const wanted = (words, r, c) => say(r, c, `: write the formula for “${words}”`);

  function place() {
    const { r, c } = G.sel, one = !G.editing && !G.viewing && !G.readOnly, code = one && G.engine.value(G.sid, r, c)?.error, two = one && !code && X.notes?.two(r, c);
    btn.hidden = !code && !two;
    if (btn.hidden) return;
    if (code) X.notes?.ready();
    const b = grid.boxOf({ r1: r, c1: c, r2: r, c2: c }), side = btn.offsetWidth || 22, room = grid.scroller.clientWidth;
    // right of the cell, clear of the handle at its corner; at the window's edge, left of it
    const x = b.x + b.w + 6 + side <= room ? b.x + b.w + 6 : b.x - side - 6;
    btn.hidden = !b.w || !b.h || b.y < 20 || x < 0;
    const tip = two ? `${two.two} counts as two numbers here` : `${code}: what is wrong, and how to fix it`;
    if (btn.dataset.tip !== tip) { btn.dataset.tip = tip; btn.setAttribute("aria-label", tip); }
    btn.style.transform = `translate(${x}px, ${b.y + (b.h - side) / 2}px)`;
  }
  btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  btn.addEventListener("click", () => { const { r, c } = G.sel; X.notes.why(r, c, { focus: true }); });
  return { place, wanted };
}
