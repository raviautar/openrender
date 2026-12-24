// A deck's PowerPoint come back from someone (lib/deck-back.mjs): over the slide in view, one quiet line says what they
// changed in its words, with Take it and Keep this. Taking is an ordinary edit of the slide (its paragraphs' words, by the
// page's own commit, so Undo takes it back); keeping it as it is says no. Either way it goes from the list. A change whose
// words are on the slide already (taken another way) goes quietly; one whose words changed here since says so, to be done
// by hand.
//
// backLine({stage, id, readOnly, slide() -> {id, file} | null, slides() -> [{id, file}], commit(file, fn, label), go(i), shown(),
//   undo()}): undo takes the page's last step back (the toast's Undo: a phone has no ⌘Z)
//   -> {check(), onChange(path)}
// edited(text, edits) -> {edits: board edits, gone: [{was, now}] that can't be found here}   (exported for tests)

import { esc, toast } from "./ui.js";
import * as B from "./board-source.js";

const enc = encodeURIComponent;
const clean = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
const quote = (t) => `“${t.length > 60 ? t.slice(0, 59).trimEnd() + "…" : t}”`;

// The slide's text with each paragraph's words as the other copy has them: the element that holds exactly those words
// (the deepest one) gets the new ones. Words added there have no place here: they are left to be put in by hand.
export function edited(text, changes) {
  const root = B.parse(text), body = B.nodeAt(root, []), all = [];
  const walk = (n, path) => B.kids(n).forEach((k, i) => { const p = path.concat(i); all.push({ n: k, path: p, words: clean(B.textOf(k, text)) }); walk(k, p); });
  if (body) walk(body, []);
  const deepest = (w) => all.filter((x) => x.words === w).filter((x, _, l) => !l.some((y) => y !== x && y.path.length > x.path.length && y.path.slice(0, x.path.length).join() === x.path.join())).at(-1);
  const edits = [], gone = [], done = [];
  for (const c of changes) {
    if (!c.was) { gone.push(c); continue; }
    const at = deepest(c.was);
    if (!at) { (c.now && all.some((x) => x.words === c.now) ? done : gone).push(c); continue; }
    if (!c.now) { edits.push({ op: "remove", path: at.path }); continue; }
    const n = at.n, open = text.slice(n.start, n.openEnd);
    edits.push({ op: "replace", path: at.path, html: keepingLook(text, n, c.was, c.now) ?? `${open}${esc(c.now)}</${n.tag}>` });
  }
  // a paragraph taken out moves the ones after it: those go last, the latest first
  edits.sort((a, b) => (a.op === "remove") - (b.op === "remove") || (a.op === "remove" ? b.path.join(".").localeCompare(a.path.join("."), undefined, { numeric: true }) : 0));
  return { edits, gone, done };
}

// A paragraph with words of its own look in it (a coloured word, a bold figure): when what they changed lies in one run of
// its words, only that run changes, so the look stays ("up 12%" in bold becomes "up 14%" in bold). Else null: the
// paragraph takes the new words as plain ones.
function keepingLook(text, n, was, now) {
  if (!n.children.some((k) => !k.text)) return null;
  const segs = [];
  let odd = false;
  const walk = (x) => { for (const k of x.children) { if (k.text) { if (!k.raw) segs.push({ start: k.start, end: k.end, t: B.decode(text.slice(k.start, k.end)) }); } else if (k.tag === "br" || B.SKIP.has(k.tag) || k.tag === "svg") odd = true; else walk(k); } };
  walk(n);
  if (odd || !segs.length) return null;
  // the words as one line, spaces collapsed, each letter knowing its run and place in it
  let flat = "";
  const at = [];
  segs.forEach((g, si) => { for (let i = 0; i < g.t.length; i++) { const ch = /[ \t\r\n\f]/.test(g.t[i]) ? " " : g.t[i]; if (ch === " " && (!flat.length || flat.endsWith(" "))) continue; flat += ch; at.push([si, i]); } });
  while (flat.endsWith(" ")) { flat = flat.slice(0, -1); at.pop(); }
  if (flat !== was) return null;
  let p = 0;
  while (p < was.length && p < now.length && was[p] === now[p]) p++;
  let q = 0;
  while (q < was.length - p && q < now.length - p && was[was.length - 1 - q] === now[now.length - 1 - q]) q++;
  const from = p, to = was.length - q, put = now.slice(p, now.length - q);
  let si, a, b;
  if (from < to) {
    [si, a] = at[from]; const [sj, bj] = at[to - 1];
    if (sj !== si) return null;
    b = bj + 1;
  } else if (from > 0) { [si, a] = at[from - 1]; a += 1; b = a; }
  else { [si, a] = at[0]; b = a; }
  const g = segs[si], t = g.t.slice(0, a) + put + g.t.slice(b);
  return text.slice(n.start, g.start) + esc(t) + text.slice(g.end, n.end);
}

export function backLine({ stage, id, readOnly = false, slide, slides, commit, go, shown = () => {}, undo = null }) {
  const line = document.createElement("div");
  line.className = "deck-from-doc deck-back";
  line.setAttribute("role", "status");
  line.hidden = true;
  stage.append(line);
  let waiting = [], busy = false, loaded = false;
  const api = (method, body) => fetch(`/api/artifacts/${enc(id)}/pptx-back`, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) })
    .then(async (r) => { const j = await r.json().catch(() => null); if (!r.ok) throw new Error(j?.error || "OpenRender couldn't do that just now. Try again."); return j; });
  const say = (e) => (e.was && e.now ? `${quote(e.was)} → ${quote(e.now)}` : e.now ? `added ${quote(e.now)}` : `took out ${quote(e.was)}`);

  function paint() {
    const was = line.hidden ? -1 : line.offsetHeight, s = slide();
    const here = s && waiting.find((w) => w.slide === s.id), others = waiting.filter((w) => w !== here && (slides() || []).some((x) => x.id === w.slide));
    if (readOnly || (!here && !others.length)) line.hidden = true;
    else {
      const who = (w) => esc(w.by || "Someone"), file = (w) => (w.file ? ` (${esc(w.file)})` : "");
      const more = others.length ? `<button type="button" class="text-btn" data-go="${esc(others[0].slide)}">${here ? `${others.length} more slide${others.length === 1 ? "" : "s"}` : `${others.length} slide${others.length === 1 ? "" : "s"} changed in ${who(others[0])}'s copy: show`}</button>` : "";
      line.innerHTML = here
        ? `<span class="lead">${who(here)}'s copy${file(here)} changes this slide:</span><span class="it">${esc(here.edits.map(say).join("; "))}</span>`
          + `<button type="button" class="text-btn" data-take ${busy ? "disabled" : ""}>${busy ? "Taking it…" : "Take it"}</button><button type="button" class="text-btn" data-leave ${busy ? "disabled" : ""}>Keep this</button>${more}`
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
  async function finish(w) { try { waiting = (await api("POST", { key: w.key })).waiting || []; } catch (e) { toast(e.message, { error: true }); } paint(); }
  async function take() {
    const s = slide(), w = s && waiting.find((x) => x.slide === s.id);
    if (!w || busy) return;
    busy = true; paint();
    let left = [];
    try {
      const ok = await commit(s.file, (text) => { const r = edited(text, w.edits); left = r.gone; return { edits: r.edits, select: null }; }, `Take ${w.by ? `${w.by}'s` : "their"} words`);
      if (!ok) throw new Error("the slide couldn't be changed just now");
      busy = false;
      await finish(w);
      const whose = w.by ? `${w.by}'s` : "their";
      toast(left.length ? `Took ${whose} words. ${left.length === 1 ? "One change" : `${left.length} changes`} couldn't be put in: ${left.map(say).join("; ")}. Do ${left.length === 1 ? "it" : "them"} by hand.` : `Took ${whose} words.`, { ms: left.length ? 12000 : 6000, ...(undo ? { action: { label: "Undo", onClick: () => undo() } } : {}) });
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
