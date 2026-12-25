// OpenRender sheet page: what a formula can't do by itself goes to the person's agent from the cell it is in. A cell that
// shows an error has a small button beside it while it is picked: what the error means, Ask agent to fix it, Edit the
// formula. A formula typed in plain words ("=total of the north column") offers to ask the agent for it, instead of
// saving #NAME?. Both only write into the chat's box: nothing is sent until the person sends it.
//
//   plainWords("=total of north", known) -> "total of north" | null     known(name): a name or a table the sheet has
//   createFix(X) -> {place(): with every drawing, items(r, c): the rows of a cell's menu, wanted(text, r, c): asks for a formula}

import { addr } from "./sheet-formula.js";
import { icon, openMenu } from "./ui.js";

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
  btn.innerHTML = icon("sparkle", 13);
  btn.setAttribute("aria-haspopup", "menu");
  grid.over.append(btn);

  const chat = () => X.ctx.chat?.();
  const say = (r, c, words) => chat()?.open(`In the sheet “${X.sheetName()}”, cell ${addr(r, c)}${words}`);
  function fix(r, c) {
    const code = G.engine.value(G.sid, r, c)?.error, f = X.cell(r, c)?.f;
    if (code) say(r, c, ` shows ${code}${f && f.length < 200 ? ` (${f})` : ""}: find out why and fix it`);
  }
  const wanted = (words, r, c) => say(r, c, `: write the formula for “${words}”`);

  const items = (r, c) => {
    const code = G.engine.value(G.sid, r, c)?.error;
    return code && chat() ? [{ label: `Ask agent to fix ${code}`, icon: "sparkle", onSelect: () => fix(r, c) }] : [];
  };
  function place() {
    const { r, c } = G.sel, one = !G.editing && !G.viewing && !G.readOnly && chat(), code = one && G.engine.value(G.sid, r, c)?.error;
    btn.hidden = !code;
    if (!code) return;
    const b = grid.boxOf({ r1: r, c1: c, r2: r, c2: c }), side = btn.offsetWidth || 22, room = grid.scroller.clientWidth;
    // right of the cell, clear of the handle at its corner; at the window's edge, left of it
    const x = b.x + b.w + 6 + side <= room ? b.x + b.w + 6 : b.x - side - 6;
    btn.hidden = !b.w || !b.h || b.y < 20 || x < 0;
    const tip = `${code}: what it means, and Ask agent to fix it`;
    if (btn.dataset.tip !== tip) { btn.dataset.tip = tip; btn.setAttribute("aria-label", tip); }
    btn.style.transform = `translate(${x}px, ${b.y + (b.h - side) / 2}px)`;
  }
  btn.addEventListener("pointerdown", (e) => e.stopPropagation());
  btn.addEventListener("click", () => {
    const { r, c } = G.sel, e = X.errSays(r, c);
    if (!e) return;
    openMenu(btn, [{ head: `${e.code} ${e.say}` }, ...items(r, c), ...(X.cell(r, c)?.f ? [{ label: "Edit the formula", icon: "edit", onSelect: () => X.startEdit() }] : [])]);
  });
  return { place, items, wanted };
}
