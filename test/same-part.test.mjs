// The same piece on many boards (viewer/same-part.js): found by what it is, not by its words; each board keeps its own
// words and current tab; what can't be told apart is named, not guessed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEdits, outerOf, nodeAt, parse } from "../viewer/board-source.js";
import { pick, describe, findSame, sameEdits, placeOf, placeIn, labelOf } from "../viewer/same-part.js";

const board = (title, tab, extra = "") => `<!doctype html><html><head><script src="./support.js"></script></head><body><x-dc>
<helmet><style>.bar{display:flex}</style></helmet>
<div class="screen">
  <header class="bar"><span class="logo">Tidepool</span><h1 class="bar-title">${title}</h1></header>
  <main><p>${title} body</p>${extra}</main>
  <nav class="tabs"><a href="Home.dc.html" class="tab${tab === 0 ? " active" : ""}">Home</a><a href="Swim.dc.html" class="tab${tab === 1 ? " active" : ""}">Swim</a><a href="Me.dc.html" class="tab${tab === 2 ? " active" : ""}">Me</a></nav>
</div>
</x-dc></body></html>
`;
const home = board("Home", 0, `<button class="btn primary">Book a lane</button><button class="btn ghost">Later</button>`);
const swim = board("Swim times", 1, `<button class="btn primary">Book now</button>`);
// another hand: a header with other classes and words, but a header
const me = `<!doctype html><html><body><x-dc><div class="screen"><header class="top"><b>Tidepool</b><h2>My account</h2></header><main><p>Me</p></main></div></x-dc></body></html>`;
// no header at all, and two cards that look alike
const cards = `<!doctype html><html><body><x-dc><div class="screen"><main><div class="card"><h3>A</h3><p>x</p></div><div class="card"><h3>B</h3><p>y</p></div></main></div></x-dc></body></html>`;

test("a header is found on every board that has one, by what it is", () => {
  const p = pick(home, { find: "header" }).path, sig = describe(home, p);
  assert.deepEqual(findSame(swim, sig).path, p);
  assert.match(findSame(me, sig).name, /^header\.top/);
  assert.equal(findSame(cards, sig).why, "none like it");
});

test("a new header goes on with each board's own title, and what was the same on all takes the new words", () => {
  const p = pick(home, { find: "header" }).path, was = outerOf(home, p);
  const html = `<header class="bar dark"><span class="logo">Tide</span><h1 class="bar-title">Home</h1><button class="icon">?</button></header>`;
  const sp = findSame(swim, describe(home, p)).path;
  const out = applyEdits(swim, sameEdits(swim, sp, { html, was })).text;
  assert.match(out, /<header class="bar dark"><span class="logo">Tide<\/span><h1 class="bar-title">Swim times<\/h1><button class="icon">\?<\/button><\/header>/);
  // keep: false puts its words as given
  assert.match(applyEdits(swim, sameEdits(swim, sp, { html, was, keep: false })).text, /bar-title">Home</);
  // everything else on the board as it was
  assert.equal(out.replace(/<header[\s\S]*?<\/header>/, ""), swim.replace(/<header[\s\S]*?<\/header>/, ""));
});

test("a tab bar keeps which tab is current on each board, and where each tab leads", () => {
  const p = pick(home, { find: "nav.tabs" }).path, was = outerOf(home, p);
  const html = was.replace(/class="tabs"/, 'class="tabs pill"').replace(/>Me</, ">You<");
  const sp = findSame(swim, describe(home, p)).path, out = outerOf(applyEdits(swim, sameEdits(swim, sp, { html, was })).text, sp);
  assert.match(out, /class="tabs pill"/);
  assert.match(out, /href="Swim\.dc\.html" class="tab active">Swim</);
  assert.match(out, /href="Home\.dc\.html" class="tab">Home</);
  assert.match(out, />You</);
  // word for word the same (keep: false): still each board's own current tab and links
  const same = outerOf(applyEdits(swim, sameEdits(swim, sp, { html, was, keep: false })).text, sp);
  assert.match(same, /href="Swim\.dc\.html" class="tab active">Swim</);
});

test("a button: the one like it, not any button; a style change in place", () => {
  const p = pick(home, { find: "button", text: "Book a lane" }).path;
  assert.match(labelOf(home, p), /button\.btn\.primary/);
  const sp = findSame(swim, describe(home, p)).path;
  assert.match(outerOf(swim, sp), /Book now/);
  const out = applyEdits(swim, sameEdits(swim, sp, { set: { style: { "border-radius": "999px" } } })).text;
  assert.match(outerOf(out, sp), /style="border-radius: 999px"/);
  assert.match(pick(home, { find: "button" }).why, /2 match button/);
});

test("two alike are named, not guessed; put in where it stands on a board without one", () => {
  const c = pick(cards, { find: ".card", text: "A" }).path, sig = describe(cards, c);
  const other = cards.replace(/<h3>A<\/h3>/, "<h3>C</h3>");
  const f = findSame(other, sig);
  assert.match(f.why, /2 like it/);
  assert.equal(f.names.length, 2);
  const hp = pick(home, { find: "header" }).path, at = placeIn(cards, placeOf(home, hp));
  const put = applyEdits(cards, [{ op: "insert", parent: at.parent, index: at.index, html: "<header class=\"bar\">X</header>" }]).text;
  assert.equal(nodeAt(parse(put), at.parent.concat(at.index)).tag, "header");
  assert.match(put, /<div class="screen">\s*<header class="bar">X<\/header><main>/);
});

test("changed by hand already: words most boards share take the new ones, a board's own stay", () => {
  const p = pick(home, { find: "header" }).path;
  const edited = `<header class="bar"><span class="logo">Tide</span><h1 class="bar-title">Home</h1></header>`;
  const others = [swim, board("Lanes", 2)].map((t) => outerOf(t, findSame(t, describe(home, p)).path));
  const out = applyEdits(swim, sameEdits(swim, findSame(swim, describe(home, p)).path, { html: edited, was: others })).text;
  assert.match(out, /<span class="logo">Tide<\/span><h1 class="bar-title">Swim times<\/h1>/);
  // with only one other board nothing tells shared from own: its words stay
  const one = applyEdits(swim, sameEdits(swim, findSame(swim, describe(home, p)).path, { html: edited, was: others.slice(0, 1) })).text;
  assert.match(one, /logo">Tidepool<.*Swim times/s);
});
