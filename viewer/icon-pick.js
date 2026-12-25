// The icon of a render, picked from its page's ··· menu, the mark beside its title, or its menu on the home page: a box
// with the emoji the ":" of a doc knows, found by a word, and the kind's own mark to go back to. What was typed or pasted
// is taken too when it is one emoji (the system's own picker, a phone's keyboard).
//
//   pickIcon(a)          -> an emoji; null: its kind's mark again; undefined: left as it is
//   changeIcon(a, then)  asks, saves, says so with an Undo; then(a as saved)

import { api, esc, icon, oneOf, toast } from "./ui.js";
import { EMOJI, findEmoji } from "./emoji.js";
import { oneEmoji, ownIcon } from "./render-icon.js";

// What a render's icon mostly is, shown before a word is typed; every other one is found by its word.
const FIRST = new Set([..."📊📈📉📋📝📄📚📖📅⏰💡🎯🚀✅⭐🔥🎉🏆📌📎🔗🔍🔒💬📣📦🛒💰💳🏠🏢🏭🚚✈️🌍🌱🍞☕🎨📷🎬🎵🧪🔧⚙️💻📱🤝👥🧠".matchAll(/\p{Extended_Pictographic}\ufe0f?/gu)].map((m) => m[0]));

export function pickIcon(a) {
  return new Promise((resolve) => {
    const own = ownIcon(a), d = document.createElement("dialog"), kind = oneOf(a).toLowerCase();
    d.className = "oa-dialog icon-pick";
    d.setAttribute("aria-labelledby", "icon-pick-title");
    d.innerHTML = `<div class="ho-head"><h2 id="icon-pick-title">Icon for “${esc(a.title)}”</h2><button type="button" class="icon-btn ho-close" data-no aria-label="Close">${icon("x", 16)}</button></div>
      <label class="oa-field"><input type="text" aria-label="Find an emoji by a word, or paste one" placeholder="A word (chart, map, rocket) or an emoji" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done"></label>
      <div class="ip-grid" role="group" aria-label="Emoji"></div><p class="ip-none" role="status" hidden></p>
      ${own ? `<div class="actions"><button type="button" class="btn" data-off>Use the ${esc(kind)} icon</button></div>` : ""}`;
    document.body.append(d);
    const input = d.querySelector("input"), grid = d.querySelector(".ip-grid"), none = d.querySelector(".ip-none");
    let answer;
    const done = (v) => { answer = v; d.close(); };
    const draw = () => {
      const q = input.value.trim(), typed = oneEmoji(q);
      const list = typed ? [{ ch: typed, name: "this one" }] : q ? findEmoji(q, 80) : EMOJI.filter((e) => FIRST.has(e.ch) || e.ch === own);
      grid.innerHTML = list.map((e, i) => `<button type="button" data-ch="${esc(e.ch)}" tabindex="${i ? -1 : 0}" aria-label="${esc(e.name.replace(/_/g, " "))}" title="${esc(e.name.replace(/_/g, " "))}"${e.ch === own ? ' aria-pressed="true"' : ""}>${esc(e.ch)}</button>`).join("");
      grid.scrollTop = 0;
      grid.hidden = !list.length;
      none.hidden = !!list.length;
      none.textContent = list.length ? "" : `No emoji for “${q}”. Try another word, or paste an emoji.`;
    };
    draw();
    input.addEventListener("input", draw);
    input.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); const b = input.value.trim() && grid.querySelector("button"); if (b) done(b.dataset.ch); }
      else if (e.key === "ArrowDown") { e.preventDefault(); grid.querySelector("button")?.focus(); }
    });
    // Arrow keys go over the emoji as they stand; up from the first row is the box again.
    grid.addEventListener("keydown", (e) => {
      const all = [...grid.children], i = all.indexOf(document.activeElement);
      if (i < 0 || !/^(Arrow|Home|End)/.test(e.key)) return;
      e.preventDefault(); e.stopPropagation();
      const top = all[0].offsetTop, cols = Math.max(1, all.filter((b) => b.offsetTop === top).length);
      const to = { ArrowRight: i + 1, ArrowLeft: i - 1, ArrowDown: i + cols, ArrowUp: i - cols, Home: 0, End: all.length - 1 }[e.key];
      if (to < 0 && e.key === "ArrowUp") { input.focus(); return; }
      const b = all[Math.max(0, Math.min(all.length - 1, to))];
      all[i].tabIndex = -1; b.tabIndex = 0; b.focus();
    });
    d.addEventListener("click", (e) => {
      const b = e.target.closest("button");
      if (e.target === d || b?.matches("[data-no]")) d.close();
      else if (b?.matches("[data-off]")) done(null);
      else if (b?.dataset.ch) done(b.dataset.ch);
    });
    d.addEventListener("close", () => { d.remove(); resolve(answer); });
    d.showModal();
    input.focus();
  });
}

export async function changeIcon(a, then = () => {}) {
  const was = ownIcon(a), now = await pickIcon(a);
  if (now === undefined || now === was) return;
  const set = async (v) => { try { then(await api.patch(a.id, { icon: v })); return true; } catch (e) { toast(e.message, { error: true }); return false; } };
  if (await set(now)) toast(now ? `“${a.title}” has the icon ${now}` : `“${a.title}” has the ${oneOf(a).toLowerCase()} icon again`, { action: { label: "Undo", onClick: () => set(was) } });
}
