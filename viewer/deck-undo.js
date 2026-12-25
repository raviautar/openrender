// OpenRender decks: undo takes back what one op changed, and only that. Whatever an agent or another person did
// meanwhile stays: their words on the slide, their order, their sections.
//
// An op sent with undo: true (deck-ops.js) gets the ops that take it back in its result: {..., undo: [op]}. They are
// made where the op is applied, from the deck as it was right then, and are sent like any other op. Each is refused,
// or leaves a part out, where the deck no longer has what the op left there:
//
//   undo.slide    {slide, was, now}        was and now: {notes?, notesFrom?, skip?, transition?, section?, layout?}. A field goes
//                                          back to was where it still is now
//   undo.added    {slide, hash, notes}     an added slide goes; refused when its file (textHash) or notes changed
//   undo.removed  {slide: {id, file, ...}, html, near, size}   a removed slide comes back as it was
//   undo.moved    {slide, near, left}      a moved slide goes back; refused when someone moved it on
//   undo.sections {was, now}               {sections: {<id>: {name, at} | null}, assign: {<slide id>: section id | null}}
//   undo.deck     {was, now}               {size?, background?}
//
// near and left name a place by its neighbours: {after: slide id | null, before: slide id | null, index}.
// Undoing one gives the ops that do it again, so redo is as careful.

import { textHash } from "./board-source.js";
import { rescaleSlide } from "./slide-layouts.js";
import { dict } from "./own.js";

const SINCE = "it was changed since";
const FIELDS = ["notes", "notesFrom", "skip", "transition", "section", "layout", "pptxLayout"];
export const fieldsOf = (s) => ({ notes: s.notes || "", notesFrom: s.notesFrom ?? null, skip: !!s.skip, transition: s.transition ?? null, section: s.section ?? null, layout: s.layout ?? null, pptxLayout: s.pptxLayout ?? null });

export function placeNear(d, s) {
  const i = d.slides.indexOf(s);
  return { after: d.slides[i - 1]?.id ?? null, before: d.slides[i + 1]?.id ?? null, index: i };
}
// Where that place is in a list now: after the slide it came after, else before the one it came before.
function findPlace(list, near) {
  if (near.after == null) return 0;
  const i = list.findIndex((s) => s.id === near.after);
  if (i >= 0) return i + 1;
  const j = list.findIndex((s) => s.id === near.before);
  return j >= 0 ? j : Math.max(0, Math.min(list.length, near.index || 0));
}

// {sections, assign}, looked up by the ids of sections and slides alone.
const byId = (x) => ({ sections: dict({ ...x?.sections }), assign: dict({ ...x?.assign }) });
export const sectionsNow = (d) => byId({
  sections: Object.fromEntries(d.sections.map((s, at) => [s.id, { name: s.name, at }])),
  assign: Object.fromEntries(d.slides.map((s) => [s.id, s.section ?? null])),
});
// The ops that take the deck's sections from how they are now back to what before (sectionsNow) had.
export function undoSections(before, d) {
  const after = sectionsNow(d), was = { sections: {}, assign: {} }, now = { sections: {}, assign: {} };
  for (const id of new Set([...Object.keys(before.sections), ...Object.keys(after.sections)])) {
    const a = before.sections[id] || null, b = after.sections[id] || null;
    if (a?.name !== b?.name || !a !== !b) { was.sections[id] = a; now.sections[id] = b; }
  }
  for (const [id, sec] of Object.entries(after.assign)) {
    if (id in before.assign && before.assign[id] !== sec) { was.assign[id] = before.assign[id]; now.assign[id] = sec; }
  }
  return Object.keys(was.sections).length || Object.keys(was.assign).length ? [{ op: "undo.sections", was, now }] : [];
}
// The fields of slide s that are not what they were in before (fieldsOf).
export function undoFields(s, before) {
  const after = fieldsOf(s), was = {}, now = {};
  for (const k of FIELDS) if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) { was[k] = before[k]; now[k] = after[k]; }
  return Object.keys(was).length ? [{ op: "undo.slide", slide: s.id, was, now }] : [];
}
export const undoAdded = (s, html) => [{ op: "undo.added", slide: s.id, hash: textHash(html), notes: s.notes }];
export function undoRemoved(d, s, html) {
  const { id, file, notes, ...more } = s;
  return html == null ? [] : [{ op: "undo.removed", slide: { id, file, notes, ...more }, html, near: placeNear(d, s), size: d.size }];
}

// One of the ops above on deck d -> its result. ctx: what deck-ops.js applies ops with; setFields and setDeck: its
// own ways to change a slide's fields and the deck.
export function applyUndoOp(d, op, { write, gone, text, used, makeId, slideOf, checkId, checkFile, setFields, setDeck }) {
  switch (op.op) {
    case "undo.slide": {
      const s = slideOf(d, op.slide), cur = fieldsOf(s), set = {};
      for (const k of FIELDS) {
        if (!(k in (op.was || {})) || JSON.stringify(cur[k]) !== JSON.stringify(op.now?.[k] ?? null)) continue;
        if (k === "section" && op.was[k] != null && !d.sections.some((x) => x.id === op.was[k])) continue;
        if (k === "pptxLayout" && op.was[k] != null && !(d.pptxLayouts || []).some((l) => l?.part === op.was[k])) continue;
        set[k] = op.was[k];
      }
      if (!Object.keys(set).length) throw new Error(SINCE);
      setFields(d, s, set);
      return { id: s.id, undo: undoFields(s, cur) };
    }
    case "undo.added": {
      const s = slideOf(d, op.slide), html = text(s.file);
      if ((html != null && op.hash != null && textHash(html) !== op.hash) || s.notes !== (op.notes ?? "")) throw new Error(SINCE);
      const undo = undoRemoved(d, s, html);
      d.slides.splice(d.slides.indexOf(s), 1);
      write.delete(s.file);
      gone.add(s.file);
      return { id: s.id, file: s.file, undo };
    }
    case "undo.removed": {
      if (typeof op.html !== "string") throw new Error("its words weren't kept");
      const { id, ...fields } = op.slide || {};
      checkId(id);
      checkFile(fields.file);
      if (d.slides.some((s) => s.id === id)) throw new Error("the slide is back already");
      const file = used(fields.file) ? `slide-${id}-${makeId().slice(0, 4)}.html` : fields.file;
      const s = { id, file, notes: "" };
      if (fields.section != null && !d.sections.some((x) => x.id === fields.section)) delete fields.section;
      if (fields.pptxLayout != null && !(d.pptxLayouts || []).some((l) => l?.part === fields.pptxLayout)) delete fields.pptxLayout;
      setFields(d, s, Object.fromEntries(FIELDS.filter((k) => k in fields).map((k) => [k, fields[k]])));
      const index = findPlace(d.slides, op.near || {});
      const html = op.size && op.size !== d.size ? rescaleSlide(op.html, op.size, d.size) : op.html;
      d.slides.splice(index, 0, s);
      write.set(file, html);
      gone.delete(file);
      return { id, file, index, undo: undoAdded(s, html) };
    }
    case "undo.moved": {
      const s = slideOf(d, op.slide), left = placeNear(d, s);
      if (left.after !== op.left?.after && left.before !== op.left?.before) throw new Error("it was moved since");
      d.slides.splice(left.index, 1);
      const index = findPlace(d.slides, op.near || {});
      d.slides.splice(index, 0, s);
      return { id: s.id, index, undo: [{ op: "undo.moved", slide: s.id, near: left, left: placeNear(d, s) }] };
    }
    case "undo.sections": {
      const before = sectionsNow(d), was = byId(op.was), now = byId(op.now);
      const kept = new Set();       // sections that were added and are someone else's too by now
      const has = (id) => d.sections.some((x) => x.id === id);
      for (const [id, w] of Object.entries(was.sections).sort((a, b) => (a[1]?.at ?? 0) - (b[1]?.at ?? 0))) {
        const n = now.sections[id] || null, i = d.sections.findIndex((x) => x.id === id);
        if (!w) {
          if (i < 0) continue;
          if (d.sections[i].name !== n?.name || d.slides.some((s) => s.section === id && now.assign[s.id] !== id)) kept.add(id);
          else d.sections.splice(i, 1);
        } else if (!n) { if (i < 0) d.sections.splice(Math.min(w.at ?? d.sections.length, d.sections.length), 0, { id, name: w.name }); }
        else if (i >= 0 && d.sections[i].name === n.name) d.sections[i].name = w.name;
      }
      for (const s of d.slides) {
        if (!(s.id in was.assign) || (s.section ?? null) !== (now.assign[s.id] ?? null) || kept.has(s.section)) continue;
        const to = was.assign[s.id];
        if (to != null && has(to)) s.section = to; else if (to == null) delete s.section;
      }
      for (const s of d.slides) if (s.section && !has(s.section)) delete s.section;
      const undo = undoSections(before, d);
      if (!undo.length) throw new Error(SINCE);
      return { undo };
    }
    case "undo.deck": {
      const set = {}, back = {};
      for (const k of ["size", "background"]) if (k in (op.was || {}) && d[k] === op.now?.[k]) { set[k] = op.was[k]; back[k] = d[k]; }
      if (!Object.keys(set).length) throw new Error(SINCE);
      setDeck(d, set);
      return { undo: [{ op: "undo.deck", was: back, now: set }] };
    }
    default: return undefined;
  }
}
