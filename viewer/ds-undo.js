// OpenRender design systems: Undo and Redo of what the person changed on the page. No DOM.
//
// A step is data, so it outlives a reload (keep):
//   {label, was, now}                 what an edit changed in tokens.json, before and after: only the parts that differ
//   {label, rename: [fam, from, to]}
//   {label, words: path}              one step of an editor's own history (the brand book, a section): the page takes it back
//   {label, files: {path: {was, now}}, json: {path: {was, now}}}   files put there, replaced or taken out (null: none)
//
// Undo takes out only what the step itself changed, on the system as it is by then: a value somebody else (an agent,
// another window) changed since stays as it is, and is counted. An edit made with the same `merge` right after another is
// the same step: a colour dragged through the picker is one Undo.

import { mergeJson } from "./ds-saves.js";
import { renameToken } from "./ds-edits.js";

const STEPS = 100, KEEP_CHARS = 400_000;
const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keyOf = (x) => x.id ?? x.name;
const named = (a) => Array.isArray(a) && a.every((x) => isObj(x) && (typeof x.id === "string" || typeof x.name === "string"));
const nameOnly = (x) => ({ ...(typeof x.id === "string" ? { id: x.id } : {}), ...(typeof x.name === "string" ? { name: x.name } : {}) });

// [a, b] with what is the same in both left out, so mergeJson(b, a, now) says the same as with the whole of both. In a list
// of named things one that only one side has keeps its neighbours' names, which say where it goes.
export function differing(a, b) {
  if (isObj(a) && isObj(b)) {
    const x = {}, y = {};
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (same(a[k], b[k])) continue;
      const [p, q] = differing(a[k], b[k]);
      if (p !== undefined) x[k] = p;
      if (q !== undefined) y[k] = q;
    }
    return [x, y];
  }
  if (named(a) && named(b) && new Set(a.map(keyOf)).size === a.length && new Set(b.map(keyOf)).size === b.length) {
    const inA = new Map(a.map((v) => [keyOf(v), v])), inB = new Map(b.map((v) => [keyOf(v), v])), near = new Set();
    for (const [list, other] of [[a, inB], [b, inA]]) list.forEach((v, i) => { if (!other.has(keyOf(v))) for (const n of [list[i - 1], list[i + 1]]) if (n) near.add(keyOf(n)); });
    const part = new Map();
    for (const [k, v] of inA) if (inB.has(k) && !same(v, inB.get(k))) { const [p, q] = differing(v, inB.get(k)); part.set(k, [{ ...nameOnly(v), ...p }, { ...nameOnly(inB.get(k)), ...q }]); }
    const of = (list, other, i) => list.flatMap((v) => { const k = keyOf(v); return part.has(k) ? [part.get(k)[i]] : !other.has(k) ? [clone(v)] : near.has(k) ? [nameOnly(v)] : []; });
    return [of(a, inB, 0), of(b, inA, 1)];
  }
  return [clone(a), clone(b)];
}

// The edit that takes `raw` from `from` back to `to`, for createSaves().edit, which may make it again on a newer copy.
// said.kept: how many values somebody else changed since, which stay; said.none: nothing of the step was left to take back.
export function between(from, to, said = {}) {
  return (raw) => {
    const both = { n: 0 }, before = JSON.stringify(raw);
    const next = mergeJson(from, to, clone(raw), both);
    said.kept = both.n;
    said.none = JSON.stringify(next) === before;
    for (const k of Object.keys(raw)) delete raw[k];
    Object.assign(raw, clone(next));
  };
}

// The rows a step is about, for the page to show: [{fam, name?, gone?}], gone when it isn't in b.
export function changedIn(a, b) {
  const out = [], list = (v) => (Array.isArray(v) ? v : Array.isArray(v?.tokens) ? v.tokens : []);
  const styles = (v) => (Array.isArray(v?.groups) ? v.groups : []).flatMap((g) => (Array.isArray(g?.styles) ? g.styles : []));
  for (const fam of new Set([...Object.keys(a || {}), ...Object.keys(b || {})])) {
    if (same(a?.[fam], b?.[fam])) continue;
    const [x, y] = fam === "type" ? [styles(a?.type), styles(b?.type)] : [list(a?.[fam]), list(b?.[fam])], n = out.length;
    const was = new Map(x.map((t) => [t?.name, t])), is = new Set(y.map((t) => t?.name));
    for (const t of y) if (t?.name != null && !same(was.get(t.name), t)) out.push({ fam, name: t.name });
    for (const name of was.keys()) if (name != null && !is.has(name)) out.push({ fam, name, gone: true });
    if (out.length === n) out.push({ fam });
  }
  return out;
}

// keep: {get(), set(text | null)}, this tab's own storage. changed(): what can be undone or redone is something else.
export function createUndo({ keep = null, changed = () => {} } = {}) {
  let undo = [], redo = [], merging = null, whole = null;       // whole: tokens.json before the step an edit may still join
  const small = (s) => s && typeof s === "object" && (isObj(s.was) && isObj(s.now) || (Array.isArray(s.rename) && s.rename.length === 3));
  try {
    const k = JSON.parse(keep?.get() || "null");
    if (Array.isArray(k?.undo)) undo = k.undo.filter(small);
    if (Array.isArray(k?.redo)) redo = k.redo.filter(small);
  } catch {}
  // Edits of tokens are kept over a reload; files and an editor's words go with the page.
  function put() {
    if (keep) {
      let u = undo.filter(small), r = redo.filter(small), text = JSON.stringify({ undo: u, redo: r });
      while (text.length > KEEP_CHARS && u.length) { u = u.slice(Math.ceil(u.length / 4)); text = JSON.stringify({ undo: u, redo: [] }); r = []; }
      try { keep.set(u.length + r.length ? text : null); } catch {}
    }
    changed();
  }
  const add = (list, step) => { list.push(step); if (list.length > STEPS) list.shift(); };
  const push = (step) => { merging = null; add(undo, step); redo = []; put(); return step; };
  const lastOf = (list, path) => list.findLastIndex((s) => s.words === path);

  return {
    get canUndo() { return undo.length > 0; }, get canRedo() { return redo.length > 0; },
    get last() { return undo[undo.length - 1] || null; }, get next() { return redo[redo.length - 1] || null; },
    // An edit was made: tokens.json was `was` and is `now`.
    did(label, was, now, { merge = null } = {}) {
      const t = undo[undo.length - 1];
      if (merge && merging === merge && t && whole) {
        [t.was, t.now] = differing(whole, now);
        redo = [];
        if (same(whole, now)) { undo.pop(); merging = null; }
        put();
        return t;
      }
      if (same(was, now)) return null;
      const [a, b] = differing(was, now), step = push({ label, was: a, now: b });
      merging = merge; whole = merge ? clone(was) : null;
      return step;
    },
    renamed: (label, fam, from, to) => push({ label, rename: [fam, from, to] }),
    files: (label, { files = {}, json = {} }) => push({ label, files, json }),
    // An editor on the page has `depth` steps of its own by now: the list has as many, the newest on top. byItself: its own
    // Undo or Redo changed that, not something typed.
    words(path, depth, label, { byItself = false } = {}) {
      let n = undo.filter((s) => s.words === path).length;
      if (n === depth) return;
      merging = null;
      for (; n > depth; n--) { const [s] = undo.splice(lastOf(undo, path), 1); if (byItself) add(redo, s); }
      for (; n < depth; n++) { const i = byItself ? lastOf(redo, path) : -1; add(undo, i < 0 ? { label, words: path } : redo.splice(i, 1)[0]); if (!byItself) redo = []; }
      put();
    },
    // The step to take back (or, back false, to do again), off its list: {step, edit, said}; edit: for tokens.json, when it
    // is about that. Then done(step, back), or, when it couldn't be done, gone().
    take(back = true) {
      merging = null;
      const step = (back ? undo : redo).pop();
      if (!step) return null;
      const said = {}, [a, b] = back ? [step.now, step.was] : [step.was, step.now];
      const edit = step.rename ? (raw) => renameToken(raw, step.rename[0], step.rename[back ? 2 : 1], step.rename[back ? 1 : 2]) : step.was ? between(a, b, said) : null;
      return { step, edit, said };
    },
    done(step, back = true) { add(back ? redo : undo, step); put(); },
    gone() { put(); },
  };
}
