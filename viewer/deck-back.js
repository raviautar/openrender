// A deck's PowerPoint come back from someone (lib/deck-back.mjs): over the slide in view, one quiet line says what they
// changed in its words, with Take it and Keep mine. Taking is an ordinary edit of the slide (its paragraphs' words, by the
// page's own commit, so Undo takes it back); keeping it as it is says no. Either way it goes from the list. A change whose
// words are on the slide already (taken another way) goes quietly; one whose words changed here since says so, to be done
// by hand.
//
// backLine({stage, id, readOnly, slide() -> {id, file} | null, slides() -> [{id, file}], commit(file, fn, label), go(i), shown(),
//   undo()}): undo takes the page's last step back (the toast's Undo: a phone has no ⌘Z)
//   -> {check(), onChange(path)}
// edited(text, changes) -> {edits: board edits, gone: [{was, now}] that can't be found here, done, apart: not sure where}
//   (exported for tests). A change whose place isn't certain is never taken: it stays on the line, apart, with what is
//   here now and what came, until it's done by hand or Done.

import { esc, toast, whenUsed } from "./ui.js";
import { later } from "./later.js";

const TAKE = later("./deck-take.js", { rare: true });

const enc = encodeURIComponent;
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const quote = (t) => `“${t.length > 60 ? t.slice(0, 59).trimEnd() + "…" : t}”`;

// setNotes(slideId, notes, label) -> Promise<ok>: the slide's speaker notes as one step of the deck (its Undo).
export function backLine({ stage, id, readOnly = false, slide, slides, commit, setNotes = null, go, shown = () => {}, undo = null }) {
  const line = document.createElement("div");
  line.className = "deck-from-doc deck-back";
  line.setAttribute("role", "status");
  line.hidden = true;
  stage.append(line);
  let waiting = [], busy = false, loaded = false;
  const api = (method, body) => fetch(`/api/artifacts/${enc(id)}/pptx-back`, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) })
    .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || "OpenRender couldn't do that just now. Try again."); return j; });
  // which line it is, when its words stand more than once: the line before it (or after it) on the slide
  const which = (e) => (e.n > 1 && Array.isArray(e.ctx) ? (e.ctx[0] ? ` (the one after ${quote(e.ctx[0])})` : e.ctx[1] ? ` (the one before ${quote(e.ctx[1])})` : "") : "");
  // speaker notes: where they start to differ, what they say there
  const sayNotes = (e) => { const was = String(e.was || ""), now = String(e.now || ""); let k = 0; while (k < now.length && now[k] === was[k]) k++; const from = now.lastIndexOf(" ", k) + 1, t = clean(now.slice(from)); return now ? `the speaker notes, now ${quote((from ? "…" : "") + t)}` : "the speaker notes taken out"; };
  const say = (e) => (e.notes ? sayNotes(e) : e.was && e.now ? `${quote(e.was)} → ${quote(e.now)}${which(e)}` : e.now ? `added ${quote(e.now)}` : `took out ${quote(e.was)}${which(e)}`);
  // one whose place isn't sure, with what is here now and what came
  const times = (k) => (k === 1 ? "once" : `${k} times`);
  const stands = (e) => (e.here && e.n ? ` (it stood ${times(e.n)} there, ${times(e.here)} here)` : e.here ? ` (it stands ${times(e.here)} here)` : " (it stands more than once)");
  const sayApart = (e) => (e.apart === "added" ? `added ${quote(e.now)}${e.after ? ` after ${quote(e.after)}` : e.before ? ` before ${quote(e.before)}` : ""}`
    : e.apart === "many" ? (e.now ? `one of the ${quote(e.was)}${which(e)} is ${quote(e.now)} there${stands(e)}` : `one ${quote(e.was)}${which(e)} taken out${stands(e)}`)
    : e.apart === "moved" ? `${say(e)} (the words moved round there)`
    : e.apart === "guess" ? `${say(e)} (next to words put in or taken out: maybe another paragraph)`
    : e.apart === "copy" ? `${say(e)} (in a copy of this slide there)`
    : e.notes ? `${sayNotes(e)} (the notes here changed since: put it in by hand)`
    : e.apart === "since" && e.his ? `${say(e)} (here it says ${quote(e.his)} now)`
    : e.apart === "since" ? `${say(e)} (here it doesn't say ${quote(e.was)} any more)`
    : e.apart === "row" ? (e.now ? `a row put in: ${quote(e.now)}` : `a row taken out: ${quote(e.was)}`)
    : e.apart === "look" ? `${say(e)} (taken here it would lose a link or a mark in the line: change it by hand)`
    : e.apart === "where" ? `${say(e)} (its words are on the slide, but not as a line of their own: change it by hand)`
    : e.apart === "around" ? `${say(e)} (the lines round it changed here since${e.ctx?.[0] ? `: it stood after ${quote(e.ctx[0])}` : ""})`
    : say(e));
  const sure = (w) => w.edits.filter((e) => !e.apart && (e.was || (e.notes && setNotes)));
  const lines = (t) => String(t ?? "").split(/\n+/).map((x) => clean(x)).filter(Boolean);

  function paint() {
    const was = line.hidden ? -1 : line.offsetHeight, s = slide();
    const here = s && waiting.find((w) => w.slide === s.id), others = waiting.filter((w) => w !== here && (slides() || []).some((x) => x.id === w.slide));
    if (readOnly || (!here && !others.length)) line.hidden = true;
    else {
      const who = (w) => esc(w.by || "Someone"), file = (w) => (w.file && mine.length > 1 ? ` (${esc(w.file)})` : "");
      const more = others.length ? `<button type="button" class="text-btn" data-go="${esc(others[0].slide)}">${here ? `${others.length} more slide${others.length === 1 ? "" : "s"}` : `${others.length} slide${others.length === 1 ? "" : "s"} changed in ${who(others[0])}'s copy: show`}</button>` : "";
      const ok = here ? sure(here) : [], odd = here ? here.edits.filter((e) => !ok.includes(e)) : [], mine = here ? waiting.filter((w) => w.slide === here.slide) : [];
      line.innerHTML = here
        ? `<span class="lead">${who(here)}'s copy${file(here)} changes this slide${mine.length > 1 ? ` (one of ${mine.length} copies that do)` : ""}:</span>`
          + (ok.length ? `<span class="it">${esc(ok.map(say).join("; "))}</span>` : "")
          + (odd.length ? `<span class="it apart">${ok.length ? "And, not sure where, to do by hand: " : "Not sure where, to do by hand: "}${esc(odd.map(sayApart).join("; "))}</span>` : "")
          + (ok.length ? `<button type="button" class="text-btn" data-take ${busy ? "disabled" : ""}>${busy ? "Taking it…" : "Take it"}</button>` : "")
          + `<button type="button" class="text-btn" data-leave ${busy ? "disabled" : ""}>${ok.length ? "Keep mine" : "Done"}</button>${more}`
        : `<span class="lead">A PowerPoint came back:</span>${more}`;
      line.hidden = false;
    }
    if ((line.hidden ? -1 : line.offsetHeight) !== was) shown();
  }
  async function check() {
    if (readOnly) return;
    try { waiting = (await api("GET")).waiting || []; loaded = true; } catch { return; }
    paint();
  }
  async function finish(w, left = null) { try { waiting = (await api("POST", { key: w.key, ...(left?.length ? { left } : {}) })).waiting || []; } catch (e) { toast(e.message, { error: true }); } paint(); }
  async function take() {
    const s = slide(), w = s && waiting.find((x) => x.slide === s.id);
    if (!w || busy || !sure(w).length) return;
    busy = true; paint();
    // what can't be put in for sure stays on the line, apart: not sure where, or changed here since
    let left = [], put = 0, tookNotes = false;
    try {
      const words = w.edits.filter((e) => !e.notes), notes = w.edits.find((e) => e.notes && !e.apart);
      if (words.length) {
        const { edited } = await whenUsed(TAKE());
        const ok = await commit(s.file, (text) => {
          const r = edited(text, words);
          left = [...r.apart, ...r.gone.map((e) => ({ ...e, apart: "since" }))];
          put = r.edits.length;
          return { edits: r.edits, select: null };
        }, `Take ${w.by ? `${w.by}'s` : "their"} words`);
        if (!ok && put) throw new Error("the slide couldn't be changed just now");
      }
      // their speaker notes, when the notes here are still what went out (with its empty lines, if the notes here had any)
      if (notes) {
        const here = (slides() || []).find((x) => x.id === s.id)?.notes || "";
        if (setNotes && clean(here) === clean(notes.was)) {
          const now = lines(notes.now).join(/\n\s*\n/.test(here) ? "\n\n" : "\n");
          if (await setNotes(s.id, now, `Take ${w.by ? `${w.by}'s` : "their"} speaker notes`)) { put++; tookNotes = true; }
          else left.push({ ...notes, apart: "since" });
        } else left.push({ ...notes, apart: "since" });
      }
      busy = false;
      await finish(w, left);
      const whose = w.by ? `${w.by}'s` : "their", stay = left.length;
      const rest = stay ? ` ${stay === 1 ? "One change stays" : `${stay} changes stay`} on the line, to do by hand: not sure where.` : "";
      const what = tookNotes ? (put > 1 ? "words and speaker notes" : "speaker notes") : "words";
      toast(put ? `Took ${whose} ${what}.${rest}` : `Nothing taken: not sure where ${whose} words go.${rest}`, { ms: stay ? 12000 : 6000, ...(undo && put ? { action: { label: "Undo", onClick: () => undo() } } : {}) });
    } catch (e) { busy = false; paint(); toast(`Couldn't take them: ${e.message}`, { error: true }); }
  }
  line.addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.hasAttribute("data-take")) take();
    else if (b.hasAttribute("data-leave")) { const s = slide(), w = s && waiting.find((x) => x.slide === s.id); if (w) finish(w); }
    else if (b.dataset.go) { const i = (slides() || []).findIndex((x) => x.id === b.dataset.go); if (i >= 0) go(i); }
  });
  return {
    check,
    paint: () => { if (loaded) paint(); },
    onChange(p) { if (/pptx\/back\.json$/.test(String(p || ""))) check(); },
  };
}
