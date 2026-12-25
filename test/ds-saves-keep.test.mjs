// A design system's changes not saved yet are kept in this browser (viewer/ds-saves.js keep): the tab closed while
// OpenRender can't be reached loses nothing, and the next visit saves them on what is there by then: words block by
// block, tokens.json value by value and its named lists (colours, steps) one by one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSaves, mergeJson } from "../viewer/ds-saves.js";
import { addToken, renameToken } from "../viewer/ds-edits.js";
import { hashText } from "../viewer/doc-md.js";
import { leftHere } from "../viewer/left-here.js";

const json = (v) => JSON.stringify(v, null, 2) + "\n";
const START = { name: "Bakery", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "crust", value: { light: "#8a4b16" } }] } };

// A server in memory, that can be gone; and a browser's storage.
function world() {
  const files = new Map([["tokens.json", json(START)], ["README.md", "Warm and plain.\n\nCrust first.\n"]]);
  const net = { up: true };
  const read = async () => { if (!net.up) throw new Error("OpenRender can't be reached"); return { files: [...files].map(([path, text]) => ({ path, text, size: text.length })) }; };
  const write = async (fs) => { if (!net.up) throw new Error("OpenRender can't be reached"); for (const [p, t] of Object.entries(fs)) if (t === null) files.delete(p); else files.set(p, t); return {}; };
  const kept = new Map();
  globalThis.localStorage = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, v), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } };
  const page = () => createSaves({ read, write, here: leftHere("oa-ds-unsaved:x"), retries: [60000], delay: { edits: 0, words: 0 } });
  return { files, net, page, kept };
}
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

test("words and a colour changed with the server gone, the tab closed: the next visit saves them, with what changed meanwhile", async () => {
  const w = world();
  const one = w.page();
  one.take(await (async () => ({ files: [...w.files].map(([path, text]) => ({ path, text })) }))());
  let words = "Warm and plain.\n\nCrust first.";
  one.open("README.md", () => words);
  w.net.up = false;
  words = "Warm and plain.\n\nCrust first.\n\nFlour colours only.";
  one.typed();
  one.edit((t) => { t.color.tokens.push({ name: "flour", value: { light: "#f4ead8" } }); });
  assert.equal(await one.save(), false, "not saved: the server is gone");
  assert.equal(w.kept.size, 1, "a copy is kept in the browser");
  one.leave();
  await tick();
  // the tab is gone; meanwhile an agent wrote another colour, changed the first words and the crust's colour
  w.net.up = true;
  const t = JSON.parse(w.files.get("tokens.json"));
  t.color.tokens[0].value.light = "#6b3a10";
  t.color.tokens.push({ name: "oven", value: { light: "#c2410c" } });
  w.files.set("tokens.json", json(t));
  w.files.set("README.md", "Warm, plain and honest.\n\nCrust first.\n");

  const two = w.page();
  two.take({ files: [...w.files].map(([path, text]) => ({ path, text })) });
  const back = await two.recover();
  assert.ok(back, "there was something to put back");
  assert.equal(await two.save(), true);
  assert.equal(w.files.get("README.md").trim(), "Warm, plain and honest.\n\nCrust first.\n\nFlour colours only.", "his words, on the agent's");
  const now = JSON.parse(w.files.get("tokens.json"));
  assert.deepEqual(now.color.tokens.map((x) => x.name), ["crust", "oven", "flour"], "his colour, with the agent's");
  assert.equal(now.color.tokens[0].value.light, "#6b3a10", "the agent's change to another colour stays");
  assert.equal(w.kept.size, 0, "the copy is gone once saved");

  const three = w.page();
  three.take({ files: [...w.files].map(([path, text]) => ({ path, text })) });
  assert.equal(await three.recover(), null, "nothing to put back the time after");
});

test("two windows of it, both without a line, both closed: the next visit has what was changed in each, once", async () => {
  const w = world(), files = () => ({ files: [...w.files].map(([path, text]) => ({ path, text })) });
  const a = w.page(), b = w.page();
  for (const p of [a, b]) p.take(files());
  w.net.up = false;
  const words = { a: "Warm and plain.\n\nCrust first.", b: "Warm and plain.\n\nCrust first." };
  a.open("README.md", () => words.a);
  b.open("README.md", () => words.b);
  const colour = async (p, name) => { p.edit((t) => addToken(t, "color", { name: "color-1", value: { light: "#7f8a99" } }, "color")); p.edit((t) => renameToken(t, "color", "color-1", name)); assert.equal(await p.save(), false); };
  words.a = "Warm, plain and honest.\n\nCrust first.";
  a.typed();
  await colour(a, "flour");
  words.b = "Warm and plain.\n\nCrust first.\n\nNo blue.";
  b.typed();
  await colour(b, "oven");
  await colour(a, "rye");
  a.leave();
  b.leave();
  await tick();
  const c = w.page();
  w.net.up = true;
  c.take(files());
  assert.ok(await c.recover());
  assert.equal(await c.save(), true);
  assert.deepEqual(JSON.parse(w.files.get("tokens.json")).color.tokens.map((x) => x.name).sort(), ["crust", "flour", "oven", "rye"]);
  assert.equal(w.files.get("README.md").trim(), "Warm, plain and honest.\n\nCrust first.\n\nNo blue.");
  assert.equal(w.kept.size, 0);
});

test("a copy that says what is there already puts nothing back, and goes", async () => {
  const w = world();
  w.kept.set("oa-ds-unsaved:x", JSON.stringify({ at: Date.now(), words: [{ path: "README.md", base: "Warm and plain.", mine: "Warm and plain.\n\nCrust first." }], tokens: { base: json(START), text: json(START) } }));
  const p = w.page();
  p.take({ files: [...w.files].map(([path, text]) => ({ path, text })) });
  assert.equal(await p.recover(), null);
  assert.equal(w.kept.size, 0);
});

test("tokens put together three ways: mine where both changed, a list of named things one by one", () => {
  const base = { a: 1, b: { c: 2, d: 3 }, list: [{ name: "x", v: 1 }, { name: "y", v: 1 }] };
  const mine = { a: 5, b: { c: 2, d: 4 }, list: [{ name: "x", v: 2 }, { name: "z", v: 1 }] };
  const theirs = { a: 1, b: { c: 9, d: 3 }, e: true, list: [{ name: "x", v: 1 }, { name: "y", v: 7 }, { name: "w", v: 1 }] };
  assert.deepEqual(mergeJson(base, mine, theirs), { a: 5, b: { c: 9, d: 4 }, e: true, list: [{ name: "x", v: 2 }, { name: "y", v: 7 }, { name: "w", v: 1 }, { name: "z", v: 1 }] });
});

test("a value changed here and, since, somewhere else too: what is there now stays, and how many is said", async () => {
  const w = world();
  const one = w.page();
  one.take({ files: [...w.files].map(([path, text]) => ({ path, text })) });
  w.net.up = false;
  one.edit((t) => { t.color.tokens[0].value.light = "#111111"; t.name = "Bakery Co"; });
  assert.equal(await one.save(), false);
  one.leave();
  await tick();
  // a day later an agent set the same colour to another one; the name nobody else touched
  w.net.up = true;
  const t = JSON.parse(w.files.get("tokens.json"));
  t.color.tokens[0].value.light = "#222222";
  w.files.set("tokens.json", json(t));
  const two = w.page();
  two.take({ files: [...w.files].map(([path, text]) => ({ path, text })) });
  const back = await two.recover();
  assert.equal(await two.save(), true);
  const now = JSON.parse(w.files.get("tokens.json"));
  assert.equal(now.color.tokens[0].value.light, "#222222", "the newer colour from somewhere else stays");
  assert.equal(now.name, "Bakery Co", "what only he changed is put back");
  assert.match(back(), /^What you changed here at .* wasn't saved then\. It is now, except a value changed since somewhere else, which stays as it is\.$/);
});

// A bad line: a save arrives and its answer doesn't, more than once.
test("two saves whose answers were lost, the first of them in: the colour is there once, under its new name, and nobody is told it isn't saved", async () => {
  for (const [what, meanwhile] of [["nobody else wrote", () => {}], ["an agent wrote in between", (t) => { t.color.tokens.push({ name: "oven", value: { light: "#c2410c" } }); }]]) {
    const w = world(), hash = (t) => hashText(t), said = [];
    let line = "ok";
    const read = async () => { if (line !== "ok") throw new Error("OpenRender can't be reached"); return { files: [...w.files].map(([path, text]) => ({ path, text, size: text.length })) }; };
    const write = async (fs, { bases = {} }) => {
      const p = Object.keys(fs)[0];
      if (bases[p] && bases[p] !== hash(w.files.get(p))) { if (line !== "ok") throw new Error("OpenRender can't be reached"); throw Object.assign(new Error("changed"), { status: 409 }); }
      w.files.set(p, fs[p]);
      if (line !== "ok") throw new Error("OpenRender can't be reached");
      return { hashes: {} };
    };
    const p = createSaves({ read, write, retries: [60000], delay: { edits: 0, words: 0 }, failed: () => said.push("not saved"), dropped: (e) => said.push(e.message), over: () => said.push("all in") });
    p.take(await read());
    p.edit((t) => { t.name = "Bakery Co"; });
    assert.equal(await p.save(), true);
    line = "lost";
    p.edit((t) => addToken(t, "color", { name: "color-1", value: { light: "#7f8a99" } }, "color"));
    p.edit((t) => renameToken(t, "color", "color-1", "flour"));
    assert.equal(await p.save(), false, "no answer");
    p.edit((t) => { t.color.tokens.find((x) => x.name === "flour").value = { light: "#f4ead8" }; });
    assert.equal(await p.save(), false, "nor the second time");
    const t = JSON.parse(w.files.get("tokens.json"));
    meanwhile(t);
    w.files.set("tokens.json", json(t));
    line = "ok";
    assert.equal(await p.save(), true);
    const now = JSON.parse(w.files.get("tokens.json")).color.tokens;
    assert.deepEqual(now.filter((x) => x.name !== "oven").map((x) => [x.name, x.value.light]), [["crust", "#8a4b16"], ["flour", "#f4ead8"]], what);
    assert.deepEqual(said, ["not saved", "all in"], what);
  }
});
