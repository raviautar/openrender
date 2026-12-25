// "@" and ":" in a doc: when they open and when they stay out of the way, what they offer, and what a pick writes.

import { test } from "node:test";
import assert from "node:assert/strict";
import { openDoc, fire, document } from "./doc-dom.mjs";
import { askedIn, daysFor, rowsForAt } from "../viewer/doc-at.js";
import { findEmoji, emojiNamed, EMOJI } from "../viewer/emoji.js";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { outwardLinks, plainText } from "../viewer/doc-text.js";

test("they open after a space, a bracket or at the start, and never in an address, a time or a smiley", () => {
  for (const [s, kind, q] of [["@", "at", ""], ["see @sa", "at", "sa"], ["(@to", "at", "to"], ["with @Sam Lee", "at", "Sam Lee"], [":ro", "emoji", "ro"], ["ship it :rock", "emoji", "rock"], [":tada:", "named", "tada"], ["ok :+1", "emoji", "+1"]]) {
    assert.deepEqual([askedIn(s)?.kind, askedIn(s)?.q], [kind, q], s);
  }
  for (const s of ["sam@", "sam@exam", "mail sam.lee@example.com", "10:30", "at 10:3", "https:", "http://x", ":", ":)", ":D", ":-)", ":/", "a:b", "note:abc", "C:\\us", "::", "8:ok", ":no_such_name_at_all:"]) {
    const a = askedIn(s);
    assert.ok(!a || (a.kind === "emoji" && !findEmoji(a.q).length), `${s}: ${JSON.stringify(a)}`);
  }
});

test("days: words, weekdays, dates with and without a year", () => {
  const now = new Date(2026, 11, 19);          // a Saturday
  const v = (q) => daysFor(q, now).map((d) => d.value);
  assert.deepEqual(v(""), ["2026-12-19", "2026-12-20"]);
  assert.deepEqual(v("tom"), ["2026-12-20"]);
  assert.deepEqual(v("fri"), ["2026-12-25"]);
  assert.deepEqual(v("sat"), ["2026-12-26"]);
  assert.deepEqual(v("dec 24"), ["2026-12-24"]);
  assert.deepEqual(v("3 Jan"), ["2027-01-03"]);
  assert.deepEqual(v("Feb 29, 2028"), ["2028-02-29"]);
  assert.deepEqual(v("feb 30"), []);
  assert.deepEqual(v("2026-2-3"), ["2026-02-03"]);
  assert.deepEqual(v("in 2 weeks"), ["2027-01-02"]);
  assert.deepEqual(v("sam"), []);
});

test("rows: best match first, people once, links Markdown can hold", () => {
  const src = { now: new Date(2026, 11, 19), people: [{ name: "Sam Lee", kind: "person" }, { name: "sam lee", kind: "person" }, { name: "Agent", kind: "agent" }], tabs: [{ id: "t2", title: "Sample data" }], renders: [{ id: "abc", type: "sheet", title: "The sample [v2] (final)" }, { id: "d", type: "doc", title: "Other" }] };
  const rows = rowsForAt("sam", src);
  assert.deepEqual(rows.map((r) => r.head || r.label), ["People", "Sam Lee", "Tabs", "Sample data", "Renders", "The sample [v2] (final)"]);
  const md = serializeDoc([{ type: "p", inl: rows.filter((r) => r.runs).flatMap((r) => [...r.runs, { text: " " }]), indent: 0, attrs: {} }]);
  const links = parseDoc(md)[0].inl.filter((r) => r.link).map((r) => [r.text, r.link]);
  assert.deepEqual(links, [["@Sam Lee", "#person=Sam%20Lee"], ["Sample data", "#tab=t2"], ["The sample [v2] (final)", "/a/abc"]]);
  // Outside OpenRender: a render by its address, a person and a tab as words.
  const out = outwardLinks(parseDoc(md), "https://x.test/");
  assert.deepEqual(out[0].inl.filter((r) => r.link).map((r) => r.link), ["https://x.test/a/abc"]);
  assert.equal(plainText("", out), "@Sam Lee Sample data The sample [v2] (final) (https://x.test/a/abc)\n");
});

test("emoji: a small list with one name each, found by name and by meaning", () => {
  assert.equal(new Set(EMOJI.map((e) => e.ch)).size, EMOJI.length);
  for (const [q, ch] of [["tada", "🎉"], ["rocket", "🚀"], ["+1", "👍"], ["chart", "📊"], ["done", "✅"], ["nl", "🇳🇱"]]) assert.ok(findEmoji(q).some((e) => e.ch === ch), q);
  assert.equal(findEmoji("rocket")[0].ch, "🚀");
  assert.equal(emojiNamed("thumbsup").ch, "👍");
  assert.equal(findEmoji("zzzz").length, 0);
  // by what something is about too, also in the plural (a render's icon is picked by such a word)
  for (const w of ["garden", "meeting", "meetings", "trip", "recipe", "market", "club", "report", "budget", "contract"]) assert.ok(findEmoji(w).length, w);
  assert.equal(new Set(EMOJI.map((e) => e.ch)).size, EMOJI.length, "each once");
});

// What the browser does when a key types: the letter is in the words, then the page hears of it.
function type(d, i, text) {
  for (const ch of text) {
    const s = d.E.getSel(), e = d.input("insertText", ch);
    if (e.defaultPrevented) continue;
    const tx = d.E.els.get(d.E.blocks[i].id).querySelector(":scope > .tx"), runs = d.E.readRuns(tx), was = runs.map((r) => (r.atom ? "\uFFFC" : r.text)).join("");
    const at = s.a.off;
    tx.innerHTML = "";
    // Plain text is enough here: the lines typed in have no styles.
    tx.append(document.createTextNode(was.slice(0, at) + ch + was.slice(at)));
    d.caret(i, at + 1);
    fire(d.root, "input", { inputType: "insertText", data: ch });
  }
}
const list = () => document.querySelector(".doc-at");

test("page: @ and a name, Enter puts the person in with a space after; one Undo takes it out", () => {
  const d = openDoc("Ask \n\nMore.\n", { comments: [{ id: "c1", resolved: false, anchor: {}, messages: [{ id: "m", author: { name: "Priya N", kind: "person" }, text: "x" }] }] });
  d.caret(0, 3); type(d, 0, " @pri");
  assert.ok(list());
  assert.match(list().textContent, /People.*Priya N/);
  d.key("Enter");
  assert.equal(list(), null);
  assert.match(d.md(), /^Ask \[@Priya N\]\(#person=Priya%20N\) ?\n\nMore\.\n$/);
  assert.ok(d.E.blocks[0].inl.some((r) => r.link === "#person=Priya%20N" && r.text === "@Priya N"));
  d.E.undo();
  assert.ok(!d.md().includes("#person"));
});

test("page: an address, a time and a smiley type as they are, and Enter after them is a new line", () => {
  const d = openDoc("x\n");
  d.caret(0, 1); type(d, 0, " sam@example.com at 10:30 :) ok");
  assert.equal(list(), null);
  assert.equal(d.words(0), "x sam@example.com at 10:30 :) ok");
});

test("page: Escape closes it for that word; arrows pick; a date and an emoji; nothing opens in code or while suggesting", () => {
  const d = openDoc("a\n");
  d.caret(0, 1); type(d, 0, " @to");
  assert.ok(list()); d.key("Escape"); assert.equal(list(), null);
  type(d, 0, "m"); assert.equal(list(), null, "still closed for this word");
  const e = openDoc("a\n");
  e.caret(0, 1); type(e, 0, " @"); e.key("ArrowDown"); e.key("Enter");
  const day = e.E.blocks[0].inl.find((r) => r.atom === "date");
  assert.match(day.value, /^\d{4}-\d\d-\d\d$/);
  const f = openDoc("go\n");
  f.caret(0, 2); type(f, 0, " :rocke"); assert.ok(list()); f.key("Tab");
  assert.equal(f.words(0), "go 🚀 ");
  type(f, 0, ":tada:"); assert.equal(f.words(0), "go 🚀 🎉", "a name written out whole needs no pick");
  const c = openDoc("```\nx\n```\n");
  c.caret(0, 1); type(c, 0, " @t :ro"); assert.equal(list(), null);
  const s = openDoc("a\n", { suggest: true });
  s.caret(0, 1); s.type(" @t"); assert.equal(list(), null);
});

test("page: from the + menu, by touch: the sign goes in and a tap picks", () => {
  const d = openDoc("a\n");
  d.caret(0, 1); d.at.start("emoji");
  assert.ok(list());
  fire(list().querySelector('[data-n="1"]'), "click");
  assert.equal(d.words(0), "a ❤️ ");
  d.at.start("at"); assert.ok(list());
  const tab = list().querySelectorAll("button").find((b) => /Two/.test(b.textContent));
  fire(tab, "click");
  assert.ok(d.E.blocks[0].inl.some((r) => r.link === "#tab=t2" && r.text === "Two"));
});

test("rows: a name that starts with the words typed comes before a day that only starts with them, a day written out first", () => {
  const src = { now: new Date(2026, 11, 22), people: [{ name: "Sam", kind: "person" }, { name: "Tom Ek", kind: "person" }], tabs: [], renders: [{ id: "s", type: "doc", title: "Saturday plans" }] };
  const heads = (q) => rowsForAt(q, src).filter((r) => r.head).map((r) => r.head);
  const first = (q) => rowsForAt(q, src).find((r) => !r.head).label;
  assert.deepEqual([heads("Sa"), first("Sa")], [["People", "Renders", "Dates"], "Sam"]);
  assert.equal(first("to"), "Tom Ek");
  assert.equal(first("saturday"), "Saturday");
  assert.equal(first("tomorrow"), "Tomorrow");
  assert.equal(first("dec 24"), "Dec 24, 2026");
  assert.deepEqual(heads(""), ["Dates", "People", "Renders"], "nothing typed: as before");
});
