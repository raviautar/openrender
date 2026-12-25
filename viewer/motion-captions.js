// OpenRender motion: all captions of an animation in one card, as a text with a line for each: written, pasted, changed
// or brought in from a file at once, and timed to the voice (motion-say.js). Saving it is one step to undo.
//
//   openCaptions({root, low, now, voices, spans, from, save, file, closed}) -> {close}
//     now() -> {captions: [{id, from, to, text}] on the clock of the whole, in order, total}, as they are: asked again at
//     Save, and what an agent or another window changed meanwhile stays (motion-say.js overChanges); voices: voicesOf(...)
//     spans(voice) -> a promise of [[from, to]], where it speaks; from: where the time stands
//     save({list, keep}): keep: the times are as they were; file() picks an SRT or VTT file

import { icon, esc } from "./ui.js";
import { captionLines, fitTo, byReading, keepTimes, overChanges, pace } from "./motion-say.js";

const secs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${Math.floor((s % 1) * 10)}`;
const flat = (t) => String(t).replace(/\s+/g, " ").trim();
const FAST = 21;                 // letters a second: more can't be read, or isn't what is said

let open = null;
export function openCaptions({ root, low = false, now, voices, spans, from, save, file, closed = () => {} }) {
  if (open?.busy()) return open;          // words typed in the card that is open stay
  open?.close();
  const box = document.createElement("section"), kept = new Set();
  let captions = [], total = 0, was = "", list = [], gone = false, turn = 0, timer = 0;
  const same = (a, b) => JSON.stringify(a.map((c) => [c.id, c.from, c.to, c.text])) === JSON.stringify(b.map((c) => [c.id, c.from, c.to, c.text]));
  const look = () => { ({ captions, total } = now()); was = captions.map((c) => flat(c.text)).join("\n"); for (const c of captions) kept.add(flat(c.text)); };
  look();
  box.className = `mo-card mo-says${low ? " low" : ""}`;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Captions");
  const short = (v) => esc(v.name.length > 24 ? `${v.name.slice(0, 23)}…` : v.name);
  box.innerHTML = `<header>${icon("caption", 16)}<b>Captions</b><span class="mc-at"></span><button type="button" class="icon-btn" data-c="close" aria-label="Close" data-tip="Close  Esc">${icon("x", 14)}</button></header>
    <textarea rows="7" spellcheck="true" aria-label="Captions, a line for each" placeholder="Write or paste what is said, a line for each caption. A long line is cut in two."></textarea>
    <label class="ms-times">Times<select>${captions.length ? '<option value="keep">As they are</option>' : ""}${voices.map((v, i) => `<option value="${i}">By the voice in “${short(v)}”</option>`).join("")}<option value="read">By how long they take to read${from > 0.05 ? `, from ${secs(from)}` : ""}</option></select></label>
    <p class="mc-say" role="status"></p>
    <div class="mc-row"><button type="button" class="btn" data-c="file">From a file…</button><span></span><button type="button" class="btn primary" data-c="save" disabled>${captions.length ? "Save" : "Add"}</button></div>`;
  const $ = (s) => box.querySelector(s), text = $("textarea"), times = $("select"), say = $(".mc-say"), go = $('[data-c="save"]');
  text.value = was;
  if (!captions.length) times.value = voices[0]?.score > 0 ? "0" : "read";
  root.append(box);
  for (const t of ["pointerdown", "dblclick", "contextmenu", "wheel"]) box.addEventListener(t, (e) => e.stopPropagation());
  const tell = (t, bad = false) => { say.textContent = t; say.classList.toggle("bad", bad); };

  // What it comes to, said while it is written.
  async function work() {
    const me = ++turn, how = times.value, lines = captionLines(text.value, { keep: kept });
    go.disabled = true;
    if (!lines.length) { list = []; tell(captions.length ? "Nothing in it: Save removes them all" : ""); go.disabled = !captions.length; return; }
    let heard = null;
    if (how !== "keep" && how !== "read") {
      const v = voices[how];
      if (!v.spans) tell(`Listening for the pauses in “${v.name}”…`);
      try { heard = v.spans ||= await spans(v); } catch { heard = []; }
      if (gone || me !== turn) return;
    }
    list = how === "keep" ? keepTimes(lines, captions, { total }) : heard?.length ? fitTo(lines, heard, { total }) : byReading(lines, { from: how === "read" ? from : 0, total });
    const n = `${list.length} caption${list.length === 1 ? "" : "s"}`, fast = pace(list), v = voices[how];
    if (v && !heard.length) tell(`${n}, timed by how long they take to read: nobody is heard in “${v.name}”`, true);
    else if (fast > FAST && how !== "keep") tell(`${n}. ${v ? `That is a lot of words for this voice. Are they all said in “${v.name}”?` : "They go by fast. Take fewer words, or a longer animation"}`, true);
    else tell(`${n}, ${secs(list[0].from)} to ${secs(list.at(-1).to)}`);
    go.disabled = how === "keep" && lines.join("\n") === was;
  }
  text.addEventListener("input", () => {
    clearTimeout(timer); timer = setTimeout(work, 120);
  });
  times.addEventListener("change", work);
  // What the captions became since the card opened, under what was written here. A line both changed isn't written over: the
  // card says so and stays, and a second Save puts it in.
  function catchUp() {
    if (same(captions, now().captions)) return null;
    const old = captions;
    look();
    const { lines, clash } = overChanges(captionLines(text.value, { keep: kept }), old, captions);
    text.value = lines.join("\n");
    return clash;
  }
  const q = (t) => `“${t.length > 60 ? `${t.slice(0, 59).trimEnd()}…` : t}”`;
  const both = ([{ mine, theirs }, ...more]) => (mine == null ? `The caption you took out became ${q(theirs)} meanwhile, so it's still here` : theirs == null ? `${q(mine)} was taken out meanwhile. Save once more to put it back` : `This caption became ${q(theirs)} meanwhile. Save once more to put ${q(mine)} in its place`)
    + (more.length ? `. ${more.length === 1 ? "One more was" : `${more.length} more were`} changed on both sides` : "");
  async function done() {
    clearTimeout(timer);
    const clash = [], none = !captions.length;
    let behind = catchUp(), late = false;
    do { if (behind) { late = true; clash.push(...behind); } await work(); if (gone) return; } while ((behind = catchUp()));
    if (clash.length) { tell(both(clash), true); return; }
    // (there were none, so all are about to get new times: the ones that came in would too)
    if (none && captions.length) {
      if (!times.querySelector('[value="keep"]')) times.prepend(new Option("As they are", "keep"));
      tell(`${captions.length === 1 ? "A caption" : `${captions.length} captions`} came in meanwhile, now under yours. Save once more to put all of them in, at new times`, true);
      return;
    }
    if (go.disabled) { if (late) close(); return; }      // (what was written is there already)
    if (save({ list, keep: times.value === "keep", voice: voices[times.value]?.name })) close(); else tell("They can't be saved just now", true);
  }
  // Leaving an untouched card is one press; one with new words in it asks for a second: Escape, the ×, and a file in their place.
  let sure = "";
  const typed = () => text.value.trim() !== was;
  function leaves(how, ask) {
    if (!typed() || sure === how) return true;
    sure = how;
    clearTimeout(timer);
    tell(ask);
    work().then(() => { if (!gone && sure === how) tell(ask); });
    return false;
  }
  box.addEventListener("click", (e) => {
    const what = e.target.closest("[data-c]")?.dataset.c;
    if (what === "close" && leaves("close", "Press × again to leave without saving")) close();
    if (what === "file" && leaves("file", "Press From a file… again: its captions come in the place of what you wrote")) { close(); file(); }
    if (what === "save") { sure = ""; done(); }
  });
  const keys = (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open], .menu")) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (leaves("Escape", "Press Escape again to leave without saving")) close();
    } else {
      if (!["Enter", " ", "Tab", "Shift"].includes(e.key) || e.target === text) sure = "";
      if (box.contains(e.target)) { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); sure = ""; done(); } e.stopPropagation(); }
    }
  };
  addEventListener("keydown", keys, true);
  function close() {
    if (gone) return;
    gone = true; open = null;
    clearTimeout(timer);
    removeEventListener("keydown", keys, true);
    box.remove();
    closed();
  }
  text.focus({ preventScroll: true });
  text.setSelectionRange(text.value.length, text.value.length);
  work();
  return (open = { close, busy() { if (typed()) text.focus({ preventScroll: true }); return typed(); } });
}
