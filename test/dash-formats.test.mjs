// The formats in the page (viewer/dash-formats.js) on the fake DOM: the markup checks the report carries (a Visual
// short's chapters, captions and chapter buttons, a Scrollyteller's steps and figure, one data-read), the Visual
// short at rest and moved by chapter and by key, and reading aloud: the Listen button only with a voice, a part a
// paragraph, tables and controls skipped, a drawing said by its label, and the reading marked as it goes.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { makeWindow } from "./fake-dom.mjs";
import { ROOT } from "./helpers.mjs";

const FORMATS = path.join(ROOT, "viewer", "dash-formats.js");
const RUNTIME = path.join(ROOT, "viewer", "dash-runtime.js");
const D3 = path.join(ROOT, "viewer", "dash-d3.js");
const click = () => ({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} });
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function page(html, { runtime = false, head = "" } = {}) {
  const dom = makeWindow({ html, init: { datasets: {}, defaults: {}, params: {}, user: "you", theme: "light", mode: "select", scripts: [] } });
  if (head) dom.document.head.innerHTML = head;
  dom.run("window.performance = { now: () => Date.now() }; window.requestAnimationFrame = (fn) => setTimeout(() => fn(Date.now()), 16); window.cancelAnimationFrame = (t) => clearTimeout(t);");
  if (runtime) { dom.load(D3); dom.load(RUNTIME); }
  dom.load(FORMATS);
  return dom;
}
const SHORT = `<div class="vs" id="story">
  <div class="vs-stage">
    <section class="vs-ch" data-label="Title"><h1>Running took over</h1></section>
    <section class="vs-ch" data-label="Spring"><svg role="img" aria-label="Runs per week, rising"></svg></section>
    <section class="vs-ch" data-label="Now"><p>Twice as many</p></section>
  </div>
  <div class="vs-caps" lang="en">
    <p class="vs-cap">Running took over this year.</p>
    <p class="vs-cap"><span class="vs-s">In spring it doubled.</span> <span class="vs-s">Then it held.</span></p>
    <p class="vs-cap">Now it is twice what it was.</p>
  </div>
</div>`;

test("well-formed markup passes the checks", async () => {
  const dom = page(SHORT + '<div class="scrolly"><div class="scrolly-figure"></div><section class="scrolly-step">a</section><section class="scrolly-step">b</section></div><article data-read><p>x</p></article>', { head: '<meta name="dash-form" content="freeform">' });
  await tick();
  assert.deepEqual(dom.run("JSON.stringify(window.__oaFormatChecks())"), "[]");
});

test("a letter: well formed passes; without a name, with too many figures or as one block it is said", async () => {
  const fig = '<figure class="letter-fig"><div data-draw="m"></div><figcaption>Kilos a month.</figcaption></figure>';
  const good = page(`<article class="letter" lang="en" data-read><div class="letter-head"><span>From the club</span><span>1 July</span></div><p>Dear members,</p><p>June gave us 412 kilos.</p>${fig}<p>In August we need two more people.</p><p class="letter-sign">Ann</p></article>`, { head: '<meta name="dash-form" content="freeform">' });
  await tick();
  assert.equal(good.run("JSON.stringify(window.__oaFormatChecks())"), "[]");
  const bad = page(`<article class="letter" id="note"><p>${"All of it in one go. ".repeat(60)}</p>${fig.repeat(4)}</article>`, { head: '<meta name="dash-form" content="dashboard">' });
  await tick();
  const out = JSON.parse(bad.run("JSON.stringify(window.__oaFormatChecks())"));
  assert.ok(out.every((x) => x.where === "#note" || /head/.test(x.where)), JSON.stringify(out));
  const said = out.map((x) => x.what).join("\n");
  for (const re of [/a letter ends with who it is from/, /told in paragraphs/, /three small figures at most; this one has 4/, /a few sentences; this one has \d+ characters/, /a letter is <meta name="dash-form" content="freeform">/]) assert.match(said, re);
});

test("a page's own .letter, one letter of an alphabet, isn't a letter of this format: no look put on it, nothing said of it", async () => {
  const dom = page('<div class="cards"><span class="letter">A</span><span class="letter">B</span></div>');
  await tick();
  assert.equal(dom.run("JSON.stringify(window.__oaFormatChecks())"), "[]");
  assert.equal(dom.document.getElementById("dash-root").getAttribute("data-dash-read"), "unavailable", "none of the formats is on this page");
  const real = page('<article class="letter"><p>Dear all,</p><p class="letter-sign">Ann</p></article>');
  await tick();
  const css = [...real.document.querySelectorAll("style")].map((x) => x.textContent).join("\n");
  assert.match(css, /\.letter:is\(\[data-read\],:has\(/); assert.doesNotMatch(css, /\.letter(?![-\w:])/, "its rules ask for more than the class");
});

test("the checks name what's wrong, and the report carries them", async () => {
  const dom = page(`<div class="vs"><div class="vs-ch"><a href="#">x</a></div><div class="vs-ch"></div><div class="vs-caps"><p class="vs-cap">one</p><p class="vs-cap" hidden>two</p><p class="vs-cap">three</p></div><div class="vs-controls"><button class="vs-mk">A</button></div></div>
    <div class="scrolly"><section class="scrolly-step">only one</section></div><p data-read>a</p><p data-read>b</p>`, { runtime: true, head: '<meta name="dash-form" content="dashboard">' });
  await tick(60);
  const out = JSON.parse(dom.run("JSON.stringify(window.__oaFormatChecks())")).map((e) => e.what).join("\n");
  assert.match(out, /2 chapters, 3 captions/);
  assert.match(out, /2 chapters, 1 chapter buttons/);
  assert.match(out, /chapter 1 holds a a/);
  assert.match(out, /caption 2 is hidden/);
  assert.match(out, /\.vs-caps names its language/);
  assert.match(out, /dash-form" content="freeform"/);
  assert.match(out, /two or more \.scrolly-step/);
  assert.match(out, /one \.scrolly-figure/);
  assert.match(out, /one element is marked data-read; there are 2/);
  dom.win.send({ t: "report" });
  await tick(500);
  const rep = dom.posted.filter((m) => m.t === "report").at(-1);
  assert.ok(rep, "a report");
  assert.ok(rep.check.page.some((p) => /2 chapters, 3 captions/.test(p.what)), JSON.stringify(rep.check));
});

test("a Visual short rests on its title, gets chapter buttons and a speed, and moves by chapter and by key", async () => {
  const dom = page(SHORT, { head: '<meta name="dash-form" content="freeform">' });
  await tick();
  const d = dom.document;
  const S = dom.run("window.__oaFormats.shorts[0]");
  const chs = d.querySelectorAll(".vs-ch");
  const waiting = () => chs.map((c) => c.hasAttribute("data-vs-wait"));
  assert.deepEqual(waiting(), [false, true, true]);
  assert.deepEqual(d.querySelectorAll(".vs-mk").map((b) => b.textContent), ["Title", "Spring", "Now"]);
  assert.ok(d.querySelector(".vs-play"));
  assert.ok(d.querySelector("select.vs-speed"));
  d.querySelectorAll(".vs-mk")[2].dispatchEvent(click());
  await tick();
  assert.equal(S.i, 2);
  assert.deepEqual(waiting(), [true, true, false]);
  S.pause();
  const key = (k) => { for (const fn of d._listeners.get("keydown") || []) fn({ key: k, target: d.body, preventDefault() {} }); };
  key("ArrowLeft");
  await tick();
  assert.equal(S.i, 1);
  // a chapter picked plays from its start; space pauses and plays on
  assert.equal(S.playing, true);
  key(" ");
  assert.equal(S.playing, false);
  key(" ");
  assert.equal(S.playing, true);
  // at rest or paused, a caption's sentences that haven't come yet wait
  S.pause();
  const ss = d.querySelectorAll(".vs-cap")[1].querySelectorAll(".vs-s");
  assert.equal(ss.length, 2);
  // pencil mode shows every chapter whole
  dom.win.send({ t: "mode", mode: "pencil" });
  await tick();
  assert.deepEqual(waiting(), [false, false, false]);
  assert.ok(d.querySelector(".vs").classList.contains("vs-editing"));
});

test("reading aloud: Listen only with a voice; paragraphs one at a time, tables and controls skipped, drawings by label", async () => {
  const dom = page(`<article data-read lang="en">
    <h2>Week 41</h2>
    <p>Running led the week.</p>
    <table><tr><td>skip me</td></tr></table>
    <button>Not read</button>
    <p hidden>Hidden words</p>
    <figure><svg role="img" aria-label="Kilometres by day"></svg></figure>
    <div data-read-step><p>A step</p><p>read as one.</p></div>
  </article>`);
  await tick();
  const d = dom.document;
  assert.deepEqual(dom.posted.filter((m) => m.t === "readable"), [{ oa: "dash", t: "readable", lang: "en" }]);
  assert.equal(d.getElementById("dash-root").getAttribute("data-dash-read"), "unavailable");
  const ui = d.querySelector(".oa-listen");
  assert.ok(!ui || ui.hasAttribute("hidden"), "no button without a voice");
  dom.win.send({ t: "voice", ok: true });
  await tick();
  assert.equal(d.getElementById("dash-root").getAttribute("data-dash-read"), "ready");
  const listen = d.querySelector('.oa-listen [data-a="listen"]');
  assert.ok(listen);
  listen.dispatchEvent(click());
  const speak = dom.posted.filter((m) => m.t === "speak").at(-1);
  assert.deepEqual(speak.parts.map((p) => p.text), ["Week 41", "Running led the week.", "Kilometres by day", "A step read as one."]);
  dom.win.send({ t: "spoken", i: 1, phase: "playing" });
  await tick();
  assert.ok(d.querySelectorAll("p")[0].classList.contains("oa-read-now"));
  assert.equal(d.getElementById("dash-root").getAttribute("data-dash-read-phase"), "playing");
  assert.ok(d.querySelector('.oa-listen [data-a="pause"]'));
  d.querySelector('.oa-listen [data-a="stop"]').dispatchEvent(click());
  assert.equal(dom.posted.at(-1).t, "speak-stop");
  dom.win.send({ t: "spoken", i: -1, phase: "stopped" });
  await tick();
  assert.ok(!d.querySelector(".oa-read-now"));
  assert.equal(d.getElementById("dash-root").getAttribute("data-dash-read"), "ready");
});

test("a page without a format gets nothing added", async () => {
  const dom = page("<h1>Plain</h1><p>Nothing to play.</p>");
  await tick();
  assert.ok(!dom.document.getElementById("oa-formats-css"));
  assert.ok(!dom.document.querySelector(".vs-controls, .oa-listen"));
  assert.ok(!dom.posted.some((m) => m.t === "readable"));
});
