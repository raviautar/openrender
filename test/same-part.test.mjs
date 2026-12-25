// The same piece on many boards (viewer/same-part.js): found by what it is, not by its words; each board keeps its own
// words and current tab; what can't be told apart is named, not guessed.

import { test } from "node:test";
import assert from "node:assert/strict";
import { applyEdits, outerOf, nodeAt, parse } from "../viewer/board-source.js";
import { pick, describe, findSame, sameEdits, placeOf, placeIn, labelOf } from "../viewer/same-part.js";
const E = (...a) => sameEdits(...a).edits;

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
  const out = applyEdits(swim, E(swim, sp, { html, was })).text;
  assert.match(out, /<header class="bar dark"><span class="logo">Tide<\/span><h1 class="bar-title">Swim times<\/h1><button class="icon">\?<\/button><\/header>/);
  // keep: false puts its words as given
  assert.match(applyEdits(swim, E(swim, sp, { html, was, keep: false })).text, /bar-title">Home</);
  // everything else on the board as it was
  assert.equal(out.replace(/<header[\s\S]*?<\/header>/, ""), swim.replace(/<header[\s\S]*?<\/header>/, ""));
});

test("a tab bar keeps which tab is current on each board, and where each tab leads", () => {
  const p = pick(home, { find: "nav.tabs" }).path, was = outerOf(home, p);
  const html = was.replace(/class="tabs"/, 'class="tabs pill"').replace(/>Me</, ">You<");
  const sp = findSame(swim, describe(home, p)).path, out = outerOf(applyEdits(swim, E(swim, sp, { html, was })).text, sp);
  assert.match(out, /class="tabs pill"/);
  assert.match(out, /href="Swim\.dc\.html" class="tab active">Swim</);
  assert.match(out, /href="Home\.dc\.html" class="tab">Home</);
  assert.match(out, />You</);
  // word for word the same (keep: false): still each board's own current tab and links
  const same = outerOf(applyEdits(swim, E(swim, sp, { html, was, keep: false })).text, sp);
  assert.match(same, /href="Swim\.dc\.html" class="tab active">Swim</);
});

test("a button: the one like it, not any button; a style change in place", () => {
  const p = pick(home, { find: "button", text: "Book a lane" }).path;
  assert.match(labelOf(home, p), /button\.btn\.primary/);
  const sp = findSame(swim, describe(home, p)).path;
  assert.match(outerOf(swim, sp), /Book now/);
  const out = applyEdits(swim, E(swim, sp, { set: { style: { "border-radius": "999px" } } })).text;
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
  const out = applyEdits(swim, E(swim, findSame(swim, describe(home, p)).path, { html: edited, was: others })).text;
  assert.match(out, /<span class="logo">Tide<\/span><h1 class="bar-title">Swim times<\/h1>/);
  // with only one other board nothing tells shared from own: its words stay
  const one = applyEdits(swim, E(swim, findSame(swim, describe(home, p)).path, { html: edited, was: others.slice(0, 1) })).text;
  assert.match(one, /logo">Tidepool<.*Swim times/s);
});

// What a tester found: words with icons and marks, links that aren't leaves, a board's own extras, look-alikes.
const page = (inner) => `<!doctype html><html><body><x-dc><div class="screen">${inner}</div></x-dc></body></html>`;
const tabs = (on, more = "") => `<nav class="tabs">${["Home", "Swim", "Me"].map((t, i) => `<a href="${t}.dc.html" class="tab${i === on ? " active" : ""}"${i === on ? ' aria-current="page"' : ""}><svg width="16" height="16"></svg><span>${t}</span></a>`).join("")}${more}</nav>`;
const go = (from, to, find, edit, keep) => {
  const p = pick(from, { find }).path, was = outerOf(from, p), html = edit(was), f = findSame(to, describe(from, p));
  if (!f.path) return { why: f.why };
  const r = sameEdits(to, f.path, { html, was, keep });
  return r.why ? r : { out: outerOf(applyEdits(to, r.edits).text, f.path) };
};

test("a tab bar of icons and words: each board keeps its own current tab and links", () => {
  const r = go(page(tabs(0)), page(tabs(1)), "nav.tabs", (h) => h.replace('class="tabs"', 'class="tabs pill"'));
  assert.match(r.out, /<a href="Swim\.dc\.html" class="tab active" aria-current="page"><svg[^>]*><\/svg><span>Swim<\/span><\/a>/);
  assert.match(r.out, /<a href="Home\.dc\.html" class="tab"><svg/);
  assert.doesNotMatch(r.out.replace(/<a href="Swim[^>]*>/, ""), /aria-current/);
});

test("words with an icon or marks in them are one piece: kept whole", () => {
  const a = page(`<header class="bar"><h1 class="t"><svg width="9" height="9"></svg> Home</h1></header><main><p>a</p></main>`);
  const b = page(`<header class="bar"><h1 class="t"><svg width="9" height="9"></svg> Swim times</h1></header><main><p>b</p></main>`);
  assert.match(go(a, b, "header", (h) => h.replace('class="bar"', 'class="bar dark"')).out, /<h1 class="t"><svg width="9" height="9"><\/svg> Swim times<\/h1>/);
  const c = page(`<header class="bar"><h1 class="t">Your <em>day</em></h1></header>`), d = page(`<header class="bar"><h1 class="t">My <em>bookings</em></h1></header>`);
  assert.match(go(c, d, "header", (h) => h.replace("Your", "Good")).out, /<h1 class="t">My <em>bookings<\/em><\/h1>/);
});

test("what a board has of its own and the new one hasn't: left alone, and said why", () => {
  // a fourth tab
  assert.match(go(page(tabs(0)), page(tabs(1, '<a href="Set.dc.html" class="tab"><span>Settings</span></a>')), "nav.tabs", (h) => h.replace("tabs", "tabs pill")).why, /its own words “Settings” would go/);
  // its own picture in a header
  const pic = (src) => page(`<header class="bar"><img src="../assets/${src}" alt=""><h1>T</h1></header>`);
  assert.match(go(pic("pool.png"), pic("lane.png"), "header", (h) => h.replace('class="bar"', 'class="bar dark"')).why, /its own picture \(lane\.png\) would go/);
  // words it has where the picked one has none
  const note = (t) => page(`<header class="bar"><h1>Hours</h1><p class="sub">${t}</p></header>`);
  assert.match(go(note(""), note("Closed on Monday"), "header", (h) => h.replace('class="bar"', 'class="bar dark"')).why, /“Closed on Monday” would go/);
  // word for word on purpose: then it is made the same
  assert.ok(go(page(tabs(0)), page(tabs(1, '<a href="Set.dc.html" class="tab"><span>Settings</span></a>')), "nav.tabs", (h) => h.replace("tabs", "tabs pill"), false).out);
});

test("a button, a field or a table is the same one only by its classes, or its shape and words; what a press does stays", () => {
  const btn = (cls, t, more = "") => page(`<main><button class="${cls}"${more}>${t}</button></main>`);
  assert.equal(go(btn("btn primary", "Book a lane"), btn("link", "Log out"), "button", (h) => h).why, "none like it");
  assert.match(go(btn("btn primary", "Book a lane"), btn("btn", "Log out", ' onclick="out()"'), "button", (h) => h.replace("primary", "primary big")).why, /what a press on it does \(onclick\) would go/);
  const field = (type, cls) => page(`<main><input type="${type}" class="${cls}"></main>`);
  assert.equal(go(field("search", "f"), field("tel", "f"), "input", (h) => h).why, "none like it");
  const table = (rows) => page(`<main><table><tbody>${rows.map((r) => `<tr><td>${r}</td></tr>`).join("")}</tbody></table></main>`);
  assert.equal(go(table(["Lane 1 £4", "Lane 2 £5"]), table(["Mon 6 to 22", "Tue 6 to 22"]), "table", (h) => h).why, "none like it");
});

test("a label put in front: each piece still lands on its own words", () => {
  const a = page(`<header class="bar"><span class="t">Home</span><span class="t">3 lanes</span></header>`);
  const b = page(`<header class="bar"><span class="t">Swim</span><span class="t">9 lanes</span></header>`);
  const r = go(a, b, "header", (h) => h.replace('<span class="t">Home', '<span class="t">Back</span><span class="t">Home'));
  assert.match(r.out, /<span class="t">Back<\/span><span class="t">Swim<\/span><span class="t">9 lanes<\/span><\/header>/);
});

test("changed by hand, with one other board only: what that board has more is its own, so it is left alone", () => {
  const tabsOf = (l) => `<nav class="tabs">${l.map((t) => `<a href="${t}.dc.html" class="tab">${t}</a>`).join("")}</nav>`;
  const mine = tabsOf(["Home", "Swim", "Me", "Admin"]);
  const s = page(mine), p = pick(s, { find: "nav.tabs" }).path;
  assert.match(sameEdits(s, p, { html: tabsOf(["Home", "Swim", "Me"]).replace("tabs", "tabs pill"), was: [mine] }).why, /“Admin” would go/);
  const pic = `<header class="bar"><img src="./mine.png" alt=""><h1>Pool</h1></header>`, sp = page(pic);
  assert.match(sameEdits(sp, pick(sp, { find: "header" }).path, { html: `<header class="bar dark"><img src="./theirs.png" alt=""><h1>Pool</h1></header>`, was: [pic] }).why, /its own picture \(mine\.png\)/);
});

test("changed by hand: pieces of one kind not as many here, none the same words, are left alone rather than guessed", () => {
  const hd = (l) => `<header class="bar">${l.map((t) => `<span class="t">${t}</span>`).join("")}</header>`;
  const others = [hd(["Swim", "9 lanes"]), hd(["Gym", "2 rooms"])], s = page(others[0]);
  assert.match(sameEdits(s, pick(s, { find: "header" }).path, { html: hd(["Back", "Home", "3 lanes"]), was: others }).why, /which of them is new isn't clear/);
  // as many: each its own words, in order
  assert.equal(outerOf(applyEdits(s, sameEdits(s, pick(s, { find: "header" }).path, { html: hd(["Home", "3 lanes"]).replace('"bar"', '"bar dark"'), was: others }).edits).text, pick(s, { find: "header" }).path), hd(["Swim", "9 lanes"]).replace('"bar"', '"bar dark"'));
});

test("a board's own search field or icon button counts as its own: left alone, said why", () => {
  const home = page(`<header class="bar"><h1 class="t">Home</h1></header>`);
  const swim = page(`<header class="bar"><h1 class="t">Swim</h1><input type="search" placeholder="Find a lane"><button class="icon" aria-label="Filter"><svg width="9" height="9"></svg></button></header>`);
  const r = go(home, swim, "header", (h) => h.replace('class="bar"', 'class="bar dark"'));
  assert.equal(r.why, "its own field (“Find a lane”) and its own button (“Filter”) would go");
  const bare = page(`<header class="bar"><h1 class="t">Swim</h1><button class="icon"><svg width="9" height="9"></svg></button></header>`);
  assert.equal(go(home, bare, "header", (h) => h.replace('class="bar"', 'class="bar dark"')).why, "its own icon button would go");
});

test("an icon's <use/> stays written as it was, and is the new one's; only a link keeps the board's own href", () => {
  const icon = (to, sym) => `<nav class="tabs"><a class="tab" href="${to}"><svg width="9" height="9"><use href="${sym}"/><path d="M1 1"/></svg><span>Home</span></a></nav>`;
  const r = go(page(icon("Home.dc.html", "#old")), page(icon("Index.dc.html", "#old")), "nav.tabs", (h) => h.replace("#old", "#home"));
  assert.equal(r.out, icon("Index.dc.html", "#home"));
});
