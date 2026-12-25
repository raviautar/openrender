// OpenRender motion: music and effects for an animation that has no files of its own (motion-synth.js makes them): the
// card they are picked from, each heard with one press. A piece of music is as long as the animation, with an end.
//
//   openMusic({root, from, total, low, add, closed}) -> {close}      add(made) -> a promise: puts it on the timeline
//   makeIt(recipe) -> a promise of {wav, seconds, name, recipe}      in a thread of its own
//   soundFile(made) -> a File, to be stored as any other sound

import { icon, esc } from "./ui.js";
import { EFFECTS, MOODS } from "./motion-synth.js";

let thread = null, n = 0;
const waits = new Map();
export function makeIt(recipe) {
  if (!thread) {
    thread = new Worker(new URL("./motion-synth.js", import.meta.url), { type: "module" });
    thread.onmessage = ({ data: d }) => { const w = waits.get(d.n); waits.delete(d.n); if (w) d.error ? w.no(new Error(d.error)) : w.ok(d.made); };
    thread.onerror = (e) => { e.preventDefault?.(); for (const w of waits.values()) w.no(new Error("it couldn't be made here")); waits.clear(); thread = null; };
  }
  return new Promise((ok, no) => { waits.set(++n, { ok, no }); thread.postMessage({ n, recipe }); });
}
export const soundFile = (made) => new File([made.wav], `${made.name}.wav`, { type: "audio/wav" });

const secs = (s) => (s < 10 ? `${Math.round(s * 10) / 10} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`);

let open = null;
export function openMusic({ root, from, total, low = false, add, closed = () => {} }) {
  open?.close();
  const box = document.createElement("section"), heard = new Audio(), seeds = {}, kept = new Map();
  let on = null, turn = 0, url = null, gone = false;
  box.className = `mo-card mo-music${low ? " low" : ""}`;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Music and effects");
  const chips = (kind, all) => Object.entries(all).map(([k, l]) => `<button type="button" class="mu-chip" data-${kind}="${k}" aria-pressed="false">${icon("play", 12)}<span>${esc(l)}</span></button>`).join("");
  box.innerHTML = `<header>${icon("music", 16)}<b>Music and effects</b><span class="mc-at"></span><button type="button" class="icon-btn" data-m="close" aria-label="Close" data-tip="Close  Esc">${icon("x", 14)}</button></header>
    <div class="mu-row" role="group" aria-label="Music">${chips("mood", MOODS)}</div><div class="mu-row mu-fx" role="group" aria-label="Effects">${chips("effect", EFFECTS)}</div>
    <p class="mc-say" role="status">Press one to hear it. All of it is made here, by code, and free to use.</p>
    <div class="mc-row"><button type="button" class="btn" data-m="other" hidden>Another tune</button><span></span><button type="button" class="btn primary" data-m="add" disabled>Add</button></div>`;
  const $ = (s) => box.querySelector(s), say = $(".mc-say"), addBtn = $('[data-m="add"]'), other = $('[data-m="other"]');
  root.append(box);
  for (const t of ["pointerdown", "dblclick", "contextmenu", "wheel"]) box.addEventListener(t, (e) => e.stopPropagation());

  const recipe = () => (on.mood ? { mood: on.mood, length: Math.max(1, Math.round((total - from) * 1000) / 1000), ...(seeds[on.mood] ? { seed: seeds[on.mood] } : {}) } : { effect: on.effect });
  const shown = () => { for (const b of box.querySelectorAll(".mu-chip")) { const me = on && (b.dataset.mood === on.mood && b.dataset.effect === on.effect); b.setAttribute("aria-pressed", String(!!me)); b.firstElementChild.outerHTML = icon(me && !heard.paused ? "stop" : "play", 12); } };
  heard.addEventListener("play", shown); heard.addEventListener("pause", shown); heard.addEventListener("ended", shown);
  async function hear() {
    const me = ++turn, r = recipe(), key = JSON.stringify(r);
    heard.pause();
    other.hidden = !on.mood;
    addBtn.disabled = true;
    shown();
    if (!kept.has(key)) say.textContent = "Making it…";
    try {
      const made = kept.get(key) || (await makeIt(r));
      kept.set(key, made);
      if (gone || me !== turn) return null;
      if (url) URL.revokeObjectURL(url);
      url = URL.createObjectURL(new Blob([made.wav], { type: "audio/wav" }));
      heard.src = url;
      say.textContent = on.mood ? `${secs(made.seconds)}, ${from > 0.05 ? "until the end of the animation" : "as long as the animation"}` : `${secs(made.seconds)}, goes in at ${secs(from)}`;
      addBtn.disabled = false;
      heard.play().catch(() => {});
      return made;
    } catch (e) { if (!gone && me === turn) say.textContent = `That didn't work: ${String(e.message).slice(0, 160)}`; return null; }
  }
  box.addEventListener("click", async (e) => {
    const chip = e.target.closest(".mu-chip"), what = e.target.closest("[data-m]")?.dataset.m;
    if (chip) {
      const same = on && chip.dataset.mood === on.mood && chip.dataset.effect === on.effect;
      if (same && !heard.paused) return heard.pause();
      if (same && !addBtn.disabled) { heard.currentTime = 0; return void heard.play().catch(() => {}); }
      on = { mood: chip.dataset.mood, effect: chip.dataset.effect };
      return void hear();
    }
    if (what === "close") return close();
    if (what === "other") { seeds[on.mood] = (seeds[on.mood] || 1) + 1; return void hear(); }
    if (what === "add") {
      heard.pause();
      addBtn.disabled = true; say.textContent = "Adding it…";
      try { await add(kept.get(JSON.stringify(recipe()))); close(); } catch (err) { say.textContent = `It couldn't be saved: ${String(err?.message || err).slice(0, 160)}`; addBtn.disabled = false; }
    }
  });
  const keys = (e) => { if (e.key === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); close(); } else if (e.key === " " && box.contains(e.target)) e.stopPropagation(); };
  addEventListener("keydown", keys, true);
  function close() {
    if (gone) return;
    gone = true; open = null;
    heard.pause(); heard.removeAttribute("src"); if (url) URL.revokeObjectURL(url);
    removeEventListener("keydown", keys, true);
    box.remove();
    closed();
  }
  $(".mu-chip").focus({ preventScroll: true });
  return (open = { close });
}
