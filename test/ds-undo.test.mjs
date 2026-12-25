// Undo and Redo on the design system page (viewer/ds-undo.js): one step back is one thing the person did, on the system
// as it is by then, and what somebody else changed since stays.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createUndo, differing, between, changedIn } from "../viewer/ds-undo.js";
import { setValue, addToken, removeToken, renameToken, setStyle, addTheme, removeTheme, setFamily } from "../viewer/ds-edits.js";
import { mergeJson } from "../viewer/ds-saves.js";

const clone = (v) => JSON.parse(JSON.stringify(v));
const START = {
  name: "Tidewater",
  color: { themes: [{ id: "light", name: "Light" }, { id: "dark", name: "Dark" }], tokens: [
    { name: "tide", value: { light: "#0F7173", dark: "#4FB3B0" }, usage: "Buttons" },
    { name: "buoy", value: "#E4572E" },
    { name: "link", value: "{tide}" },
    { name: "ink", value: { light: "#16262B", dark: "#EAF3F2" } },
  ] },
  type: { families: { sans: "\"Work Sans\", sans-serif" }, groups: [{ name: "Text", family: "sans", styles: [{ name: "body", fontSize: 17 }, { name: "small", fontSize: 13 }] }] },
  spacing: { tokens: [{ name: "space-1", value: 4 }] },
};
// A page: raw is what is saved by now; edit makes one and says it to the list.
function page(raw = clone(START), opts) {
  const U = createUndo(opts), P = {
    U, raw,
    edit(label, fn, o) { const was = P.raw, now = clone(was); fn(now); P.raw = now; U.did(label, was, now, o); },
    other(fn) { const now = clone(P.raw); fn(now); P.raw = now; },
    go(back) { const t = U.take(back); const now = clone(P.raw); t.edit(now); P.raw = now; U.done(t.step, back); return t.said; },
  };
  return P;
}
const colour = (raw, name) => raw.color.tokens.find((t) => t.name === name)?.value;

test("a colour changed, undone and done again: every step is itself, and all else is as it was", () => {
  const p = page();
  p.edit("tide", (r) => setValue(r, "color", "tide", "light", "#AA0000"));
  p.edit("body", (r) => setStyle(r, "body", "fontSize", 18));
  p.go(true);
  assert.equal(p.raw.type.groups[0].styles[0].fontSize, 17);
  assert.equal(colour(p.raw, "tide").light, "#AA0000");
  p.go(true);
  assert.deepEqual(p.raw, START);
  assert.equal(p.U.canUndo, false);
  p.go(false); p.go(false);
  assert.equal(colour(p.raw, "tide").light, "#AA0000");
  assert.equal(p.raw.type.groups[0].styles[0].fontSize, 18);
  assert.equal(p.U.canRedo, false);
});

test("a colour dragged through the picker is one Undo; the next drag is another", () => {
  const p = page();
  for (const v of ["#111111", "#222222", "#333333"]) p.edit("tide", (r) => setValue(r, "color", "tide", "light", v), { merge: "a" });
  for (const v of ["#444444", "#555555"]) p.edit("tide", (r) => setValue(r, "color", "tide", "light", v), { merge: "b" });
  p.go(true);
  assert.equal(colour(p.raw, "tide").light, "#333333");
  p.go(true);
  assert.deepEqual(p.raw, START);
});

test("a deleted colour comes back in its own place, with its usage", () => {
  const p = page();
  p.edit("delete", (r) => removeToken(r, "color", "buoy"));
  p.go(true);
  assert.deepEqual(p.raw, START);
  const q = page();
  q.edit("delete", (r) => removeToken(r, "color", "tide"));
  q.go(true);
  assert.deepEqual(q.raw, START, "the first one too");
});

test("a theme deleted comes back with every colour's value in it", () => {
  const p = page();
  p.edit("theme", (r) => removeTheme(r, "dark"));
  p.go(true);
  assert.deepEqual(p.raw, START);
  p.edit("theme", (r) => addTheme(r, "dusk", "Dusk"));
  p.go(true);
  assert.deepEqual(p.raw, START);
});

test("what somebody else changed since stays, and is counted", () => {
  const p = page();
  p.edit("tide", (r) => setValue(r, "color", "tide", "light", "#AA0000"));
  p.other((r) => { setValue(r, "color", "tide", "dark", "#BBBBBB"); setValue(r, "color", "ink", "light", "#000000"); addToken(r, "color", { name: "moss", value: "#335533" }, "color"); });
  assert.equal(p.go(true).kept, 0);
  assert.deepEqual(colour(p.raw, "tide"), { light: "#0F7173", dark: "#BBBBBB" }, "his own value goes back, theirs stays");
  assert.equal(colour(p.raw, "ink").light, "#000000");
  assert.equal(colour(p.raw, "moss"), "#335533");
  const q = page();
  q.edit("tide", (r) => setValue(r, "color", "tide", "light", "#AA0000"));
  q.other((r) => setValue(r, "color", "tide", "light", "#00AA00"));
  const said = q.go(true);
  assert.equal(colour(q.raw, "tide").light, "#00AA00", "changed over his since: theirs");
  assert.deepEqual([said.kept, said.none], [1, true]);
  const s = page();
  s.edit("delete", (r) => removeToken(r, "color", "ink"));
  s.go(true);
  s.other((r) => setValue(r, "color", "ink", "light", "#123123"));
  assert.equal(s.go(false).kept, 1);
  assert.equal(colour(s.raw, "ink").light, "#123123", "deleted again it would take their change with it");
});

// A value taken out and put back stands last among its colour's values, which is the same colour all the same.
test("a new colour whose light value was cleared and brought back: one more Undo takes the colour out, nothing is said to be somebody else's", () => {
  const p = page();
  p.edit("wave", (r) => addToken(r, "color", { name: "wave", value: { light: "#101010", dark: "#EFEFEF" }, usage: "" }, "ink"));
  p.edit("wave, light", (r) => setValue(r, "color", "wave", "light", undefined));
  assert.equal(p.go(true).kept, 0);
  assert.deepEqual(colour(p.raw, "wave"), { light: "#101010", dark: "#EFEFEF" });
  assert.equal(p.go(true).kept, 0);
  assert.deepEqual(p.raw, START);
});

test("a name changed and undone: the colours that name it follow both ways", () => {
  const p = page();
  const now = clone(p.raw);
  renameToken(now, "color", "tide", "sea");
  p.raw = now;
  p.U.renamed("tide", "color", "tide", "sea");
  assert.equal(colour(p.raw, "link"), "{sea}");
  p.other((r) => setValue(r, "color", "sea", "light", "#00AA00"));
  p.go(true);
  assert.equal(colour(p.raw, "link"), "{tide}");
  assert.equal(colour(p.raw, "tide").light, "#00AA00", "one colour, with its new value, not two");
  assert.equal(p.raw.color.tokens.length, 4);
  p.go(false);
  assert.equal(colour(p.raw, "link"), "{sea}");
});

test("the steps outlive a reload, small as they are; one that can't be read is left out", () => {
  let kept = null;
  const keep = { get: () => kept, set: (v) => { kept = v; } };
  const p = page(clone(START), { keep });
  p.edit("tide", (r) => setValue(r, "color", "tide", "light", "#AA0000"));
  p.edit("family", (r) => setFamily(r, "sans", "Inter, sans-serif"));
  p.U.files("Deleted logo.svg", { files: { "assets/Logos/logo.svg": { was: "<svg/>", now: null } } });
  assert.ok(kept.length < 700, `${kept.length} characters`);
  const q = page(p.raw, { keep });
  q.go(true); q.go(true);
  assert.deepEqual(q.raw, START);
  kept = "{";
  assert.equal(createUndo({ keep }).canUndo, false);
});

test("an editor's own steps are in the list, in the order they were made; its own Undo moves them", () => {
  const { U, ...p } = page();
  U.did("tide", START, { ...START, name: "A" });
  U.words("README.md", 1, "Words");
  U.words("README.md", 2, "Words");
  U.did("tide", { ...START, name: "A" }, { ...START, name: "B" });
  assert.equal(U.take(true).step.label, "tide");
  U.done({ label: "tide", was: { name: "A" }, now: { name: "B" } }, true);
  assert.equal(U.last.words, "README.md");
  U.words("README.md", 1, "Words", { byItself: true });          // ⌘Z in the editor
  assert.equal(U.next.words, "README.md");
  U.words("README.md", 2, "Words", { byItself: true });          // ⇧⌘Z
  assert.equal(U.canRedo, true, "the other step can still be done again");
  assert.equal(U.last.words, "README.md");
  U.words("README.md", 3, "Words");                              // typed on: nothing to do again
  assert.equal(U.canRedo, false);
  void p;
});

test("only what differs is kept, and says the same as the whole", () => {
  const cases = [
    (r) => setValue(r, "color", "tide", "dark", undefined),
    (r) => removeToken(r, "color", "link"),
    (r) => addToken(r, "color", { name: "moss", value: "#335533" }, "color"),
    (r) => { r.type.groups.push({ name: "Display", styles: [{ name: "hero", fontSize: 60 }] }); },
    (r) => { r.type.groups[0].styles.splice(0, 1); },
    (r) => { r.motion = { tokens: [{ name: "fast", value: "160ms" }] }; delete r.spacing; },
  ];
  for (const fn of cases) {
    const now = clone(START);
    fn(now);
    const [a, b] = differing(START, now);
    for (const t of [now, { ...clone(now), extra: 1 }]) assert.deepEqual(mergeJson(b, a, clone(t)), mergeJson(now, START, clone(t)), fn.toString());
    const back = clone(now);
    between(b, a)(back);
    assert.deepEqual(back, START, fn.toString());
  }
  assert.deepEqual(changedIn({ color: { tokens: [{ name: "a", value: 1 }, { name: "c" }] } }, { color: { tokens: [{ name: "a", value: 2 }, { name: "b" }] } }), [{ fam: "color", name: "a" }, { fam: "color", name: "b" }, { fam: "color", name: "c", gone: true }]);
});
