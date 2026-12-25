// The shortcut lists (viewer/keys.js): they read as the keys they mean, say one thing per row, keep off what belongs to the
// browser and to ⌘K, and the keys every type shares come from them too. Each list against its own page: keys-*.test.mjs.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { makeWindow } from "./fake-dom.mjs";
const { document } = makeWindow();
const kept = new Map();
Object.assign(globalThis, { document, addEventListener() {}, localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) } });
Object.defineProperty(globalThis, "navigator", { configurable: true, value: { platform: "MacIntel", userAgent: "node" } });
const { keyList, readKey, pressed, setSingleKeys, openShortcuts } = await import("../viewer/keys.js");
const { isPaletteKey } = await import("../viewer/palette-key.js");
const { everyPress, press, pressesOf, nameOf, rowsOf, isListed } = await import("./key-presses.mjs");
const KINDS = ["design", "whiteboard", "slides", "sheet", "data", "design-system", "doc", "code", "motion"];
const read = (f) => fs.readFileSync(new URL(`../viewer/${f}`, import.meta.url), "utf8");

test("every key in every list can be pressed, and one id has one row", () => {
  for (const kind of KINDS) {
    const rows = rowsOf(kind);
    for (const { id, name, keys } of rows) {
      assert.ok(id && name && keys.length, `${kind} ${id}`);
      for (const t of keys) assert.ok(/ Tab$/.test(t) || pressesOf(t).length, `${kind}: ${t}`);
    }
    const ids = rows.map((r) => r.id);
    assert.equal(new Set(ids).size, ids.length, `${kind}: ${ids.filter((x, i) => ids.indexOf(x) !== i)}`);
  }
});

test("nothing takes a key Chrome or Safari keeps for itself", () => {
  const browser = ["n", "t", "w", "q"].flatMap((k) => [press(k, { meta: true }), press(k, { meta: true, shift: true })])
    .concat(press("l", { meta: true }), press("r", { meta: true, shift: true }), press("h", { meta: true }), press("m", { meta: true }), press(",", { meta: true }), press("Tab", { ctrl: true }), press("Tab", { ctrl: true, shift: true }),
      press("ArrowLeft", { meta: true, alt: true }), press("ArrowRight", { meta: true, alt: true }), press("[", { meta: true, shift: true }), press("]", { meta: true, shift: true }), press("i", { meta: true, alt: true }));
  for (const kind of KINDS) for (const p of browser) assert.equal(isListed(kind, p), false, `${kind}: ${nameOf(p)} is ${[...pressed(kind, p)]}`);
});

test("⌘K is the search's everywhere, and only Link's while writing a doc, on a sheet's cells or with a slide's text selected", () => {
  for (const kind of KINDS) for (const p of everyPress()) {
    const is = pressed(kind, p);
    if (kind === "doc" && p.code === "KeyK" && !p.shiftKey) continue;
    // (a sheet: Link on the cell, as in Excel and Google Sheets, and nothing else; the search is ⇧⌘K there)
    if (kind === "sheet" && p.code === "KeyK" && isPaletteKey({ ...p, defaultPrevented: false }, true) && !p.shiftKey) { assert.deepEqual([...is], ["link"], nameOf(p)); continue; }
    // (a deck: Link with a text selected, as in Keynote and Google Slides, else the search: viewer/slides.js)
    if (kind === "slides" && is.has("link") && is.has("search")) { assert.equal(is.size, 2, nameOf(p)); assert.ok(!p.shiftKey && p.code === "KeyK", nameOf(p)); continue; }
    assert.equal(is.has("search"), isPaletteKey({ ...p, defaultPrevented: false }, true), `${kind}: ${nameOf(p)}`);
    if (is.has("search")) assert.equal(is.size, 1, `${kind}: ${nameOf(p)} is also ${[...is]}`);
  }
});

test("the keys round every page ask the list: find, the list itself, the bottom toolbar, comments", () => {
  const artifact = read("artifact.js"), details = read("details.js"), comments = read("comments.js");
  assert.match(artifact, /keys\.has\("find"\)/);
  assert.match(artifact, /asksShortcuts\(e, A\.type\)/);
  assert.match(read("keys.js"), /pressed\(kind, e\)\.has\("help"\)/);
  assert.match(read("keys.js"), /textarea:not\(\.sx-sink\)/, "also with a sheet's grid in focus");
  assert.match(details, /pressed\(type, e\)\.has\("toolbar"\)/);
  assert.match(comments, /pressed\(host\.kind \|\| "design", e\)\.has\("comment"\)/);
  for (const kind of KINDS) for (const id of ["find", "help", "search"]) assert.ok(rowsOf(kind).some((r) => r.id === id), `${kind} lists ${id}`);
  for (const kind of ["design", "whiteboard", "slides", "code"]) assert.ok(rowsOf(kind).some((r) => r.id === "comment"), kind);
  // Every id a page asks for is in its list, and the ones a dashboard, a design system and code list are asked for.
  const asks = (f) => [...read(f).matchAll(/\bis\.has\("(\w+)"\)|, e\)\.has\("(\w+)"\)/g)].map((m) => m[1] || m[2]);
  const OF = { design: ["design.js", "edit.js"], whiteboard: ["whiteboard.js", "wb-edit.js"], slides: ["slides.js"], data: ["dash.js", "dash-keys.js", "dash-read.js", "dash-formats.js"] };
  for (const [kind, files] of Object.entries(OF)) {
    const ids = new Set(rowsOf(kind).map((r) => r.id));
    for (const f of files) for (const id of asks(f)) assert.ok(ids.has(id), `${f} asks for ${id}, which the ${kind} list doesn't have`);
  }
  // (the frame's own keys, pressed one by one in test/keys-dash.test.mjs)
  const dash = new Set(OF.data.flatMap(asks)), inFrame = ["next", "prev", "in", "cells", "rowEnds", "done", "newline", "bold", "italic", "post", "playShort", "chapter"];
  for (const { id } of rowsOf("data")) assert.ok(dash.has(id) || ["find", "help", "search", "toolbar", "full", ...inFrame].includes(id), `nothing on a dashboard asks for ${id}`);
});

test("with single keys turned off no letter, digit or sign by itself does anything; the others still do", () => {
  setSingleKeys(false);
  for (const kind of KINDS) for (const p of everyPress()) {
    if (p.metaKey || p.ctrlKey || p.altKey || p.key.length !== 1 || p.key === " ") continue;
    assert.equal(isListed(kind, p), false, `${kind}: ${nameOf(p)}`);
  }
  for (const p of [press("Tab"), press("F6"), press("z", { meta: true }), press("ArrowLeft"), press("a", { alt: true })]) assert.ok(isListed("design", p), nameOf(p));
  setSingleKeys(true);
  assert.ok(isListed("design", press("v")));
});

test("read-only lists only what looks, moves or copies out", () => {
  for (const kind of KINDS) {
    const ids = new Set(keyList(kind, { readOnly: true }).flatMap(([, rows]) => rows.map(([id]) => id)));
    for (const id of ["delete", "cut", "paste", "undo", "redo", "duplicate", "nudge", "order", "group", "lock", "sticky", "text"]) if (kind !== "code") assert.ok(!ids.has(id), `${kind}: ${id}`);
    assert.ok(ids.size, kind);
  }
});

test("the dialog shows the type's own list, and the switch only where there are single keys", () => {
  const make = document.createElement.bind(document);
  document.createElement = (t) => { const e = make(t); if (t === "dialog") { e.showModal = () => e.setAttribute("open", ""); e.close = () => e.remove(); } return e; };
  for (const kind of KINDS) {
    const d = openShortcuts(kind), rows = rowsOf(kind);
    assert.equal(d.querySelectorAll(".krow").length, rows.length, kind);
    assert.equal(!!d.querySelector(".kswitch"), rows.some((r) => r.keys.some((t) => readKey(t).single)), kind);
    assert.equal(d.getAttribute("aria-labelledby"), "keys-title");
    d.close();
  }
});

test("every dialog the page makes has a name for a screen reader", () => {
  const dir = new URL("../viewer/", import.meta.url), nameless = [];
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith(".js"))) {
    const s = fs.readFileSync(new URL(f, dir), "utf8");
    for (const m of s.matchAll(/createElement\("dialog"\)/g)) {
      const rest = s.slice(m.index, m.index + 6000), made = rest.slice(0, (rest.indexOf("showModal()") + 1 || 3000));
      if (!/setAttribute\("aria-label(ledby)?"/.test(made)) nameless.push(`${f}:${s.slice(0, m.index).split("\n").length}`);
    }
  }
  assert.deepEqual(nameless, []);
});

test("a German, Nordic or Spanish keyboard has its minus where an American one has the slash: ⌘− only zooms out", () => {
  const minus = { key: "-", code: "Slash", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false };
  for (const kind of KINDS) assert.ok(!pressed(kind, minus).has("help"), kind);
  assert.deepEqual([...pressed("design", minus)], ["zoomOut"]);
  assert.ok(pressed("design", { ...minus, key: "/" }).has("help"));
});
