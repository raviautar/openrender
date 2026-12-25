// Side by side, then another tab of this doc shown: the other doc's tab of that name is beside it now, and Take this
// puts the paragraph into the tab shown, where it stands; a take compared with words no longer here puts nothing in.
// Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { openPage, until } from "./doc-page.mjs";
import { document, fire, tick } from "./doc-dom.mjs";
const getSelection = () => document.getSelection ? document.getSelection() : globalThis.getSelection();

const takeButtons = () => [...document.querySelectorAll(".db-take")];
const md = { t1: "Tab one first.\n\nTab one last.\n", t2: "Second tab top.\n\nSecond tab end.\n" };
const others = () => ({ o1: { title: "Notes, edited", md: { t1: "Tab one first.\n\nA line only there.\n\nTab one last.\n", t2: "Second tab top.\n\nOnly in their second tab.\n\nSecond tab end.\n" }, names: { t1: "Tab 1", t2: "Theirs, second" } } });

test("another tab shown: compared with that one, and Take this puts the paragraph there", async () => {
  // (their second tab has another name: the tab in the same place is the one beside it)
  const page = await openPage({ md, names: { t2: "Second" }, others: others(), hash: "#beside=o1" });
  await until(() => takeButtons().length, "the other doc beside");
  assert.match(document.querySelector(".db-blocks").textContent, /A line only there/);
  // the second tab, from the outline
  if (!document.querySelector('[data-tab="t2"] .ol-name')) { document.querySelector("#doc-outline-btn").click(); await tick(20); }
  fire(document.querySelector('[data-tab="t2"] .ol-name'), "click");
  await until(() => page.currentTab() === "t2" && /Only in their second tab/.test(document.querySelector(".db-blocks")?.textContent || ""), "their second tab beside");
  await tick(50);
  takeButtons()[0].click();
  await tick(50);
  const words = page.E.blocks.map((b) => (b.inl || []).map((r) => r.text || "").join(""));
  assert.deepEqual(words, ["Second tab top.", "Only in their second tab.", "Second tab end."]);
  await page.flush?.();
  assert.equal(page.S.md.t1, md.t1, "tab one as it was");
});

test("the other doc changed since they were compared: Take this compares again and puts nothing in", async () => {
  const o = others();
  const page = await openPage({ md, names: { t2: "Second" }, others: o, hash: "#beside=o1" });
  await until(() => takeButtons().length, "the other doc beside");
  o.o1.md.t1 = "Tab one first.\n\nA newer line there.\n\nTab one last.\n";          // an agent wrote in it
  takeButtons()[0].click();
  await until(() => /A newer line there/.test(document.querySelector(".db-blocks")?.textContent || ""), "compared again");
  assert.deepEqual(page.E.blocks.map((b) => (b.inl || []).map((r) => r.text || "").join("")), ["Tab one first.", "Tab one last."]);
  takeButtons()[0].click();
  await until(() => page.E.blocks.length === 3, "taken");
  assert.equal((page.E.blocks[1].inl || []).map((r) => r.text).join(""), "A newer line there.");
});

function typeIn(root, text) {
  for (const ch of text) {
    const e = fire(root, "beforeinput", { inputType: "insertText", data: ch });
    if (e.defaultPrevented) continue;
    const sel = getSelection(), r = sel.getRangeAt(0);
    let t = r.startContainer, o = r.startOffset;
    if (t.nodeType !== 3) { const x = document.createTextNode(""); t.insertBefore(x, t.childNodes[o] || null); t = x; o = 0; }
    t.data = t.data.slice(0, o) + ch + t.data.slice(o);
    sel.setBaseAndExtent(t, o + 1, t, o + 1);
    fire(root, "input", { inputType: "insertText", data: ch });
  }
}

test("words typed just before a take: Undo takes back the take, not the words", async () => {
  const page = await openPage({ md, names: { t2: "Second" }, others: others(), hash: "#beside=o1" });
  await until(() => takeButtons().length, "the other doc beside");
  const first = page.E.blocks[0];
  page.E.root.focus();
  page.E.caret(first.id, "Tab one first.".length);
  typeIn(page.E.root, " mytyp");
  await tick(10);
  takeButtons()[0].click();
  await until(() => page.E.blocks.length === 3, "taken");
  page.E.undo();
  const words = page.E.blocks.map((b) => (b.inl || []).map((r) => r.text || "").join(""));
  assert.deepEqual(words, ["Tab one first. mytyp", "Tab one last."]);
});

// A paragraph with a picture: the picture's file is copied into this doc first, and that can take a while.
async function slowPicture() {
  const o = others();
  o.o1.md.t1 = "Tab one first.\n\n![Their bed](assets/bed.png)\n\nTab one last.\n";
  const page = await openPage({ md, names: { t2: "Second" }, others: o, hash: "#beside=o1" });
  await until(() => takeButtons().length, "the other doc beside");
  const serve = globalThis.fetch;
  let go, asked = 0;
  const wait = new Promise((r) => { go = r; });
  globalThis.fetch = async (url, x) => {
    if (String(url) === "/a/o1/files/assets/bed.png") { asked++; await wait; return { ok: true, blob: async () => "a picture" }; }
    return /\/files\/assets\//.test(String(url)) ? { ok: true } : serve(url, x);
  };
  return { page, go, asked: () => asked };
}
const kinds = (page) => page.E.blocks.map((b) => b.type);

test("another tab shown while a picture taken is copied over: it isn't put into that tab", async () => {
  const { page, go, asked } = await slowPicture();
  takeButtons()[0].click();
  await until(asked, "its picture asked for");
  if (!document.querySelector('[data-tab="t2"] .ol-name')) { document.querySelector("#doc-outline-btn").click(); await tick(20); }
  fire(document.querySelector('[data-tab="t2"] .ol-name'), "click");
  await until(() => page.currentTab() === "t2", "the second tab");
  go();
  await tick(80);
  assert.deepEqual(kinds(page), ["p", "p"]);
});

test("Take this clicked twice while its picture is copied over: put in once", async () => {
  const { page, go, asked } = await slowPicture();
  takeButtons()[0].click();
  await until(asked, "its picture asked for");
  takeButtons()[0].click();
  await tick(30);
  go();
  await tick(80);
  assert.equal(page.E.blocks.length, 3, kinds(page).join());
});
