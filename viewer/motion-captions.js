// OpenRender motion: all captions of an animation in one card, as a text with a line for each: written, pasted, changed
// or brought in from a file at once, and timed to the voice (motion-say.js). Saving it is one step to undo.
//
//   openCaptions({root, low, captions, voices, spans, from, total, save, file, closed}) -> {close}
//     captions: [{id, from, to, text}] on the clock of the whole, in order; voices: voicesOf(...)
//     spans(voice) -> a promise of [[from, to]], where it speaks; from: where the time stands
//     save({list, keep}): keep: the times are as they were; file() picks an SRT or VTT file

import { icon, esc } from "./ui.js";
import { captionLines, fitTo, byReading, keepTimes, pace } from "./motion-say.js";

const secs = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}.${Math.floor((s % 1) * 10)}`;
const flat = (t) => String(t).replace(/\s+/g, " ").trim();
const FAST = 21;                 // letters a second: more can't be read, or isn't what is said

let open = null;
export function openCaptions({ root, low = false, captions, voices, spans, from, total, save, file, closed = () => {} }) {
  open?.close();
  const box = document.createElement("section"), was = captions.map((c) => flat(c.text)).join("\n"), kept = new Set(captions.map((c) => flat(c.text)));
  let list = [], gone = false, turn = 0, timer = 0;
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
  async function done() {
    clearTimeout(timer);
    await work();
    if (gone || go.disabled) return;
    if (save({ list, keep: times.value === "keep", voice: voices[times.value]?.name })) close(); else tell("They can't be saved just now", true);
  }
  box.addEventListener("click", (e) => {
    const what = e.target.closest("[data-c]")?.dataset.c;
    if (what === "close") close();
    if (what === "file") { close(); file(); }
    if (what === "save") done();
  });
  // Escape closes an untouched card; one with new words in it asks for a second press.
  let sure = false;
  const keys = (e) => {
    if (e.key === "Escape" && !document.querySelector("dialog[open], .menu")) {
      e.preventDefault(); e.stopImmediatePropagation();
      if (text.value.trim() !== was && !sure) { sure = true; clearTimeout(timer); turn++; tell("Press Escape again to leave without saving"); return; }
      close();
    } else {
      sure = false;
      if (box.contains(e.target)) { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); done(); } e.stopPropagation(); }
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
  return (open = { close });
}
