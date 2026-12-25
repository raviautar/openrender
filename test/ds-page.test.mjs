// The design system page (viewer/ds.js) against a real server: what the person changes is saved on top of what others
// wrote, a save that fails is kept and tried again, words in an editor stay while they are typed or unsaved, and what
// the page can't read is never written over. The page runs on the small fake DOM; its requests can be made slow, be
// refused or get no answer.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeWindow } from "./fake-dom.mjs";
import { startServer } from "./helpers.mjs";
import { menu } from "./title-menu.mjs";
import { hashText } from "../viewer/doc-md.js";

const realFetch = globalThis.fetch, realTimeout = globalThis.setTimeout;
const sleep = (ms) => new Promise((r) => realTimeout(r, ms));
async function until(ok, what, ms = 6000) {
  for (const end = Date.now() + ms; ;) {
    const v = await ok();
    if (v) return v;
    if (Date.now() > end) assert.fail(`still waiting for: ${what}`);
    await sleep(20);
  }
}
const server = await startServer({ watch: false, browser: null });
after(() => server.stop());
const call = async (method, p, body) => (await realFetch(server.url + p, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) })).json();

// ---------- a browser for one page

const g = globalThis;
const set = (k, value) => Object.defineProperty(g, k, { value, configurable: true, writable: true });
function browser() {
  const { document } = makeWindow();
  const proto = Object.getPrototypeOf(document.createElement("div"));
  const all = proto.querySelectorAll.__all || proto.querySelectorAll;
  const box = { left: 0, top: 0, right: 100, bottom: 20, width: 100, height: 20, x: 0, y: 0 };
  let active = null;
  const ev = (type, o = {}) => ({ type, bubbles: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.bubbles = false; }, ...o });
  const fire = (el, type, o) => { const e = ev(type, o); el.dispatchEvent(e); return e; };
  const own = {
    // ":scope > .x" is asked of the element itself
    querySelectorAll(sel) { const m = /^:scope > ([^,]+)$/.exec(sel); return m ? this.children.filter((c) => c.matches(m[1])) : all.call(this, sel); },
    insertAdjacentHTML(where, html) {
      const t = document.createElement("div");
      t.innerHTML = html;
      const at = where === "afterbegin" ? this.firstChild : where === "afterend" ? this.nextSibling : null;
      for (const n of [...t.childNodes]) (where === "afterend" ? this.parentNode : this).insertBefore(n, at);
    },
    prepend(n) { this.insertBefore(n, this.firstChild); }, before(n) { this.parentNode.insertBefore(n, this); }, after(n) { this.parentNode.insertBefore(n, this.nextSibling); },
    focus() { if (active === this) return; const was = active; active = this; if (was?.isConnected) fire(was, "focusout"); },
    blur() { if (active !== this) return; active = null; if (this._typed) { this._typed = false; fire(this, "change"); } fire(this, "focusout"); },
    select() {}, scrollTo() {}, setPointerCapture() {},
    showModal() { this.setAttribute("open", ""); }, close() { this.removeAttribute("open"); fire(this, "close", { bubbles: false }); },
    click() { fire(this, "click"); },
    getBoundingClientRect: () => box,
  };
  own.querySelectorAll.__all = all;
  for (const [k, value] of Object.entries(own)) Object.defineProperty(proto, k, { value, configurable: true, writable: true });
  const get = (k, get, set = () => {}) => Object.defineProperty(proto, k, { get, set, configurable: true });
  get("nodeName", function () { return this.tagName; });
  get("defaultValue", function () { return this.getAttribute("value") ?? ""; });
  get("contentEditable", function () { return this.getAttribute("contenteditable"); }, function (v) { this.setAttribute("contenteditable", v); });
  get("outerHTML", function () { return this.textContent; }, function (html) { const t = document.createElement("div"); t.innerHTML = html; for (const n of [...t.childNodes]) this.parentNode.insertBefore(n, this); this.remove(); });
  for (const k of ["offsetTop", "scrollHeight", "scrollTop"]) get(k, () => 0);
  Object.defineProperty(document, "activeElement", { get: () => (active?.isConnected ? active : document.body), configurable: true });
  document.visibilityState = "visible";
  document.removeEventListener = (t, fn) => { const l = document._listeners.get(t); if (l) document._listeners.set(t, l.filter((x) => x !== fn)); };
  // the caret stands at the end of the words typed last
  const caret = { node: null };
  document.createRange = () => { let n = null; return { setStart() {}, setEnd(x) { n = x; }, cloneContents: () => n.cloneNode(true), toString: () => n.textContent }; };
  const at = () => ({ commonAncestorContainer: caret.node, startContainer: caret.node, endContainer: caret.node, startOffset: caret.node.data.length, endOffset: caret.node.data.length, collapsed: true, getBoundingClientRect: () => box });
  const listeners = new Map();
  const kept = new Map(), store = { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) };
  for (const [k, v] of Object.entries({
    document, window: g, localStorage: store, sessionStorage: store, innerWidth: 1200, innerHeight: 800,
    location: { href: "/a/x", origin: server.url, pathname: "/a/x", search: "", hash: "" }, history: { replaceState() {} },
    navigator: { platform: "MacIntel", userAgent: "node" }, matchMedia: () => ({ matches: false, addEventListener() {} }),
    CSS: { escape: (s) => String(s).replace(/["\\]/g, "\\$&") }, Node: { DOCUMENT_POSITION_FOLLOWING: 4 },
    getSelection: () => ({ get rangeCount() { return caret.node?.isConnected ? 1 : 0; }, anchorNode: caret.node, getRangeAt: at, setBaseAndExtent() {}, removeAllRanges() {}, addRange() {} }),
    ResizeObserver: class { observe() {} }, MutationObserver: class { observe() {} }, requestAnimationFrame: (fn) => setTimeout(fn, 0),
    addEventListener: (t, fn) => listeners.set(t, [...(listeners.get(t) || []), fn]), removeEventListener() {},
    // the page's own timers (a save tried again later) don't keep the tests running
    setTimeout: (fn, ms, ...a) => { const t = realTimeout(fn, ms, ...a); t.unref?.(); return t; },
  })) set(k, v);
  document.body.innerHTML = '<div class="subbar"><div class="left"></div><div class="right"></div></div><button id="more-btn"></button><div id="toolbar"></div>';
  const $ = (s) => document.querySelector(s), $$ = (s) => document.querySelectorAll(s);
  return {
    document, $, $$, ev, fire,
    window: (type, o) => { const e = ev(type, o); for (const fn of listeners.get(type) || []) fn(e); return e; },
    click: (el) => fire(el, "click"),
    toasts: () => $$(".toast").map((t) => t.textContent),
    // a value typed into a field, then Return
    enter(el, v) { assert.ok(el, "the field is there"); el.focus(); el.value = v; el._typed = true; el.blur(); },
    // words typed at the end of an editor
    type(root, text) {
      root.focus();
      let last = null;
      (function walk(n) { for (const c of n.childNodes) { if (c.nodeType === 3 && c.data.trim()) last = c; walk(c); } })(root);
      last.data += text;
      caret.node = last;
      fire(last.parentNode, "input", { inputType: "insertText", data: text });
    },
    dialog: async (value, text) => { const d = await until(() => $("dialog.oa-dialog[open]"), "a dialog"); if (text != null) d.querySelector("input").value = text; d.querySelector(`button[value="${value}"]`).click(); return d.textContent; },
  };
}

const TOK = { name: "Harbor", color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "ink", value: "#111111" }, { name: "sea", value: "#222222" }] }, spacing: { tokens: [{ name: "s1", value: 4 }] } };
const tokens = (fn) => { const t = structuredClone(TOK); fn?.(t); return JSON.stringify(t); };
const threads = { state: { user: { name: "You" } }, comments: () => [], thread: () => null, subscribe() {}, load: async () => {} };
// checks: the server refuses a write built on an older copy (409), as ds/files does when it is given bases.
async function open(files = {}, { checks = false, raw = null } = {}) {
  const a = await call("POST", "/api/artifacts", { type: "design-system", title: "Harbor" }), api = `/api/artifacts/${a.id}/ds`;
  await call("POST", `${api}/files`, { files: { "tokens.json": tokens(), ...files } });
  const dir = path.join(server.dataDir, "artifacts", a.id, "project");
  for (const [p, t] of Object.entries(raw || {})) fs.writeFileSync(path.join(dir, p), t);
  const b = browser();
  const net = { fault: null, delay: 0, posts: [], log: [] };
  set("fetch", async (u, o = {}) => {
    const m = o.method || "GET", p = String(u), posted = m === "POST" && p.endsWith("/files") ? JSON.parse(o.body) : null;
    if (posted) net.posts.push(posted);
    net.log.push(m);
    const f = net.fault?.(m, p);
    if (net.delay) await sleep(net.delay);
    if (f === "offline") throw new TypeError("Failed to fetch");
    // no answer ever: it ends when the page's own time limit is up, which a test doesn't wait for
    if (f === "hang") return new Promise((_, no) => { if (o.signal) realTimeout(() => no(new DOMException("timed out", "TimeoutError")), 50); });
    if (f && f !== "lost") return new Response(f.body ?? JSON.stringify({ error: f.error }), { status: f.status });
    if (posted && checks) {
      const stale = Object.entries(posted.bases).filter(([x, h]) => h !== (fs.existsSync(path.join(dir, x)) ? hashText(read(x)) : "none")).map(([x]) => x);
      net.refused = (net.refused || 0) + (stale.length ? 1 : 0);
      if (stale.length) return new Response(JSON.stringify({ error: `${stale} changed since it was read`, files: stale }), { status: 409 });
    }
    const r = await realFetch(server.url + p, o);
    if (f === "lost") throw new TypeError("Failed to fetch");
    return posted && checks ? new Response(JSON.stringify({ ...await r.json(), hashes: {} })) : r;
  });
  const read = (p) => fs.readFileSync(path.join(dir, p), "utf8");
  const { startDs } = await import("../viewer/ds.js");
  const page = await startDs(a, { threads });
  const list = (fam = "color") => { const v = JSON.parse(read("tokens.json"))[fam]; return (Array.isArray(v) ? v : v.tokens).map((t) => `${t.name} ${typeof t.value === "object" ? Object.values(t.value).join("/") : t.value}${t.usage ? ` (${t.usage})` : ""}`).join(", "); };
  return {
    ...b, net, page, read, list, dir,
    S: page._state,
    agent: (f) => call("POST", `${api}/files`, { files: f, as: "agent", name: "Claude", client: "mcp" }),
    heard: () => page.onChange("project/design-system.json", { path: "project/design-system.json", seq: 1e6 }),
    hex: (n) => b.$(`input[data-act="color"][data-name="${n}"]`),
    name: (n) => b.$(`input[data-act="rename"][data-name="${n}"]`),
    act: (act, more = "") => { const el = b.$(`[data-act="${act}"]${more}`); assert.ok(el, `${act}${more} is there`); b.click(el); },
    book: () => b.$('[data-md="README.md"]'),
    readme: () => read("README.md").split("\n---")[0].trim(),
    saved: (want, fam) => until(() => list(fam) === want, `tokens.json to hold ${want}`).catch((e) => { throw new Error(`${e.message}\n  it holds ${list(fam)}`); }),
  };
}
const FAIL = { status: 500, error: "something went wrong" }, OUT = { status: 401, error: "You're signed out. Sign in again to save your changes." };
const posting = (f) => (m) => (m === "POST" ? f : null);

// ---------- tokens

test("a colour changed while the last one is being saved is saved too, and stays on the page", async () => {
  const p = await open();
  p.net.delay = 200;
  p.enter(p.hex("ink"), "#BB0000");
  await until(() => p.net.posts.length, "the first save to go out");
  p.enter(p.hex("sea"), "#00BB00");
  await p.saved("ink #BB0000, sea #00BB00");
  assert.equal(p.hex("sea").value, "#00BB00");
  assert.deepEqual(p.toasts(), []);
});

test("a name typed with a space or an accent becomes one a token can have; one with nothing in it is said", async () => {
  const p = await open();
  p.enter(p.name("ink"), "Moss green");
  await until(() => p.list().startsWith("Moss-green "), "the name with a hyphen");
  assert.deepEqual(p.toasts(), []);
  p.enter(p.name("sea"), "Café crème");
  await until(() => p.list().includes("Cafe-creme "), "without its accents");
  p.enter(p.name("Cafe-creme"), "!!");
  await until(() => p.toasts().some((t) => /needs a letter/.test(t)), "word of a name that is none");
  assert.ok(p.list().includes("Cafe-creme "));
  p.enter(p.name("Cafe-creme"), "Moss green");
  await until(() => p.toasts().some((t) => /Moss-green is used already/.test(t)), "word that it is taken");
});

test("after a save that failed the next ones go out, with what it held; it is said once", async () => {
  const p = await open();
  p.net.fault = posting(OUT);
  p.enter(p.hex("ink"), "#CC0000");
  await until(() => p.toasts().length, "word that it isn't saved");
  assert.match(p.toasts()[0], /^Not saved yet: You're signed out\. Sign in again to save your changes\. Your changes are kept here/);
  assert.equal(p.hex("ink").value, "#CC0000");
  p.net.fault = null;
  p.enter(p.hex("sea"), "#0000DD");
  await p.saved("ink #CC0000, sea #0000DD");
  assert.equal(p.toasts().length, 1);
});

test("a save that failed is tried again by itself, and at once when back online", async () => {
  const p = await open();
  p.net.fault = () => "offline";
  p.enter(p.hex("ink"), "#CC0000");
  await until(() => p.toasts().length, "word that it isn't saved");
  p.net.fault = null;
  p.window("online");
  await p.saved("ink #CC0000, sea #222222");
  p.net.fault = posting(FAIL);
  p.enter(p.hex("sea"), "#0000DD");
  await until(() => p.toasts().length > 1, "word that it isn't saved");
  p.net.fault = null;
  await p.saved("ink #CC0000, sea #0000DD");
});

test("a save whose answer got lost isn't made twice", async () => {
  const p = await open();
  p.net.fault = posting("lost");
  p.act("add-color");
  await until(() => p.toasts().length, "word that it isn't saved");
  await p.agent({ "README.md": "Meanwhile.\n" });
  p.net.fault = null;
  p.window("online");
  p.enter(p.hex("sea"), "#0000DD");
  await p.saved("ink #111111, sea #0000DD, color-1 #7f8a99");
});

for (const checks of [false, true]) {
  const how = checks ? ", on a server that refuses an older copy" : "";
  test(`an edit goes on top of what the agent wrote, heard of or not${how}`, async () => {
    const p = await open({}, { checks });
    if (checks) { p.enter(p.name("s1"), "s2"); await p.saved("s2 4", "spacing"); await sleep(150); }
    await p.agent({ "tokens.json": tokens((t) => { t.color.tokens[1].value = "#0077CC"; t.color.tokens.push({ name: "foam", value: "#EEFFFF" }); }) });
    p.enter(p.hex("ink"), "#333333");
    await p.saved("ink #333333, sea #0077CC, foam #EEFFFF");
    await until(() => p.hex("foam"), "the agent's colour on the page");
    if (checks) assert.ok(p.net.refused, "it was refused once, read again and made on top");
    assert.deepEqual(p.toasts(), []);
  });
}

test("a usage note, an Undo and the page after an old version keep what the agent wrote meanwhile", async () => {
  const p = await open();
  p.act("note", '[data-key="color:ink"]');
  const ta = p.$(".ds-pop textarea");
  await p.agent({ "tokens.json": tokens((t) => t.color.tokens.push({ name: "foam", value: "#EEFFFF" })) });
  p.enter(ta, "Body copy on sea");
  await p.saved("ink #111111 (Body copy on sea), sea #222222, foam #EEFFFF");

  p.act("delete", '[data-name="sea"]');
  await p.saved("ink #111111 (Body copy on sea), foam #EEFFFF");
  const now = JSON.parse(p.read("tokens.json"));
  now.color.tokens.push({ name: "sand", value: "#DDCCAA" });
  await p.agent({ "tokens.json": JSON.stringify(now) });
  p.click(p.$(".toast-action"));
  await p.saved("ink #111111 (Body copy on sea), sea #222222, foam #EEFFFF, sand #DDCCAA");

  p.page.moreMenu(p.$("#more-btn"), await menu());
  p.click(p.$$(".menu button").find((x) => /Version history/.test(x.textContent)));
  p.click((await until(() => p.$$(".dp-item.ver").length && p.$$(".dp-item.ver"), "the versions")).at(-1));
  p.S.viewing ||= { id: "old" };
  now.color.tokens.push({ name: "moss", value: "#446644" });
  await p.agent({ "tokens.json": JSON.stringify(now) });
  p.S.viewing = null;
  p.enter(p.hex("ink"), "#333333");
  await p.saved("ink #333333 (Body copy on sea), foam #EEFFFF, sand #DDCCAA, moss #446644");
});

test("an edit to a token the agent deleted is said, and the others are saved", async () => {
  const p = await open();
  await p.agent({ "tokens.json": tokens((t) => t.color.tokens.pop()) });
  p.enter(p.hex("sea"), "#0000DD");
  p.enter(p.hex("ink"), "#333333");
  await p.saved("ink #333333");
  assert.deepEqual(p.toasts(), ["Sea isn't there any more, so your change to it wasn't saved"]);
});

// ---------- what others write while the person is in the list, and Undo

const names = (p) => p.$$('input[data-act="rename"][data-fam="color"]').map((x) => x.dataset.name);

test("a colour an agent adds shows while the focus is in the list, and what is being typed there stays", async () => {
  const p = await open();
  const ink = p.hex("ink");
  ink.focus();
  await p.agent({ "tokens.json": tokens((t) => { t.color.tokens.push({ name: "foam", value: "#EEFFFF" }); }) });
  p.heard();
  await until(() => p.hex("foam"), "the agent's colour in the list");
  assert.equal(p.document.activeElement, ink, "the same field has the focus");
  assert.deepEqual(names(p), ["ink", "sea", "foam"]);
  // half a value typed: the next colour comes, before it in the list, and what is typed stays
  ink.value = "#33";
  ink._typed = true;
  await p.agent({ "tokens.json": tokens((t) => { t.color.tokens.unshift({ name: "sand", value: "#DDCCAA" }); }) });
  p.heard();
  await until(() => p.hex("sand"), "the next colour");
  assert.deepEqual(names(p), ["sand", "ink", "sea"]);
  assert.equal(p.document.activeElement, ink);
  assert.equal(ink.value, "#33");
  p.enter(ink, "#333333");
  await p.saved("sand #DDCCAA, ink #333333, sea #222222");
});

test("a value an agent changes shows in the field that has the focus, when nothing is typed in it", async () => {
  const p = await open(), sea = p.hex("sea");
  sea.focus();
  await p.agent({ "tokens.json": tokens((t) => { t.color.tokens[1].value = "#00BBBB"; }) });
  p.heard();
  await until(() => p.document.activeElement.value === "#00BBBB", "the agent's value in the field");
  assert.equal(p.document.activeElement.dataset.name, "sea");
});

test("Undo and Redo: a colour added by hand, its name, its value, by the buttons and by keys, saved each time", async () => {
  const p = await open(), undo = p.$("#ds-undo"), redo = p.$("#ds-redo");
  assert.ok(undo.hidden && redo.hidden, "nothing to undo yet: they aren't there");
  p.act("add-color");
  await p.saved("ink #111111, sea #222222, color-1 #7f8a99");
  assert.ok(!undo.disabled && !undo.hidden);
  p.click(undo);
  await p.saved("ink #111111, sea #222222");
  assert.ok(undo.disabled && !redo.disabled);
  p.click(redo);
  await p.saved("ink #111111, sea #222222, color-1 #7f8a99");
  p.enter(p.name("color-1"), "foam");
  await p.saved("ink #111111, sea #222222, foam #7f8a99");
  p.enter(p.hex("foam"), "#EEFFFF");
  await p.saved("ink #111111, sea #222222, foam #EEFFFF");
  const z = (more = {}) => p.window("keydown", { key: "z", code: "KeyZ", metaKey: true, ctrlKey: false, altKey: false, shiftKey: false, target: p.document.body, ...more });
  assert.ok(z().defaultPrevented);
  await p.saved("ink #111111, sea #222222, foam #7f8a99");
  z();
  await p.saved("ink #111111, sea #222222, color-1 #7f8a99");
  z({ shiftKey: true });
  await p.saved("ink #111111, sea #222222, foam #7f8a99");
  assert.deepEqual(p.toasts(), []);
});

test("Undo leaves a value an agent changed since as it is, and says so", async () => {
  const p = await open();
  p.enter(p.hex("ink"), "#333333");
  await p.saved("ink #333333, sea #222222");
  await p.agent({ "tokens.json": tokens((t) => { t.color.tokens[0].value = "#444444"; }) });
  p.heard();
  await until(() => p.hex("ink").value === "#444444", "the agent's value on the page");
  p.click(p.$("#ds-undo"));
  await until(() => p.toasts().some((t) => /“ink” was changed since somewhere else, so it stays as it is/.test(t)), "word that it stays");
  assert.equal(p.list(), "ink #444444, sea #222222");
});

test("a deleted component comes back with its files by Undo, and goes again by Redo", async () => {
  const p = await open({ "components/Button/preview.html": '<!-- @dsCard group="Actions" height=60 -->\n<button>Save</button>\n', "components/Button/README.md": "Starts one action.\n" });
  const files = () => ["preview.html", "README.md"].filter((f) => fs.existsSync(path.join(p.dir, "components/Button", f))).length;
  p.act("delete", '[data-name="Button"]');
  await p.dialog("yes");
  await until(() => !files(), "the component gone");
  await until(() => !p.$("#ds-undo").disabled, "Undo");
  p.click(p.$("#ds-undo"));
  await until(() => files() === 2, "the component back");
  assert.equal(p.read("components/Button/README.md"), "Starts one action.\n");
  p.click(p.$("#ds-redo"));
  await until(() => !files(), "gone again");
});

test("⌘Z before a file action's save has answered takes that action back, not the change before it", async () => {
  const p = await open({ "components/Button/README.md": "Starts one action.\n" }), there = () => fs.existsSync(path.join(p.dir, "components/Button/README.md"));
  p.enter(p.hex("ink"), "#BB0000");
  await until(() => /BB0000/i.test(p.read("tokens.json")), "the colour saved");
  p.net.delay = 250;
  p.act("delete", '[data-name="Button"]');
  await p.dialog("yes");
  p.click(p.$("#ds-undo"));
  await until(() => !there(), "the component gone");
  await until(there, "and back");
  await sleep(300);
  assert.equal(p.hex("ink").value, "#BB0000", "the colour before it stays");
});

// ---------- what the page can't read

test("a family written as a plain list is edited as it is; one written as a map is left alone, and that is said", async () => {
  const p = await open({ "tokens.json": JSON.stringify({ color: TOK.color.tokens, spacing: { small: "4px", big: "8px" }, type: { groups: { Text: { styles: [] } } } }) });
  p.enter(p.hex("ink"), "#333333");
  await p.saved("ink #333333, sea #222222");
  p.act("add-len", '[data-fam="spacing"]');
  p.act("add-style");
  assert.match(p.toasts()[0], /^The page can't change spacing in tokens\.json as it is written\. Ask your agent/);
  assert.match(p.toasts()[1], /can't change type\.groups/);
  p.act("add-color");
  await p.saved("ink #333333, sea #222222, color-1 #7f8a99");
  const now = JSON.parse(p.read("tokens.json"));
  assert.deepEqual(now.spacing, { small: "4px", big: "8px" });
  assert.deepEqual(now.type, { groups: { Text: { styles: [] } } });
});

test("a tokens.json that isn't JSON is never written over", async () => {
  const typo = tokens().replace("}", "},,");
  const p = await open({}, { raw: { "tokens.json": typo } });
  p.act("add-color");
  assert.match(p.toasts()[0], /^tokens\.json can't be read as it is now/);
  assert.match(p.$(".ds-drops").textContent, /tokens\.json is not JSON/);
  await sleep(100);
  assert.equal(p.read("tokens.json"), typo);
});

test("renaming a colour takes every way of naming it along, and of two with one name only the one shown goes", async () => {
  const p = await open({ "tokens.json": tokens((t) => {
    t.color.tokens.push({ name: "a", value: "{ ink }" }, { name: "b", value: "{--ink}" }, { name: "c", value: { light: "{ink}" } }, { name: "sea", value: "#999999" });
    t.type = { families: { Sans: "Inter", serif: "Georgia" }, groups: [{ name: "T", styles: [{ name: "body", fontSize: 15 }, { name: "lead", fontSize: 20 }] }] };
  }) });
  p.enter(p.name("ink"), "ink-900");
  await p.saved("ink-900 #111111, sea #222222, a {ink-900}, b {ink-900}, c {ink-900}, sea #999999");
  p.act("delete", '[data-name="sea"]');
  await p.saved("ink-900 #111111, a {ink-900}, b {ink-900}, c {ink-900}, sea #999999");
  p.act("del-family", '[data-key="sans"]');
  await until(() => !JSON.parse(p.read("tokens.json")).type.families.Sans, "the family Sans to go");
  p.act("style", '[data-name="lead"]');
  const name = p.$('.ds-pop input[data-k="name"]');
  name.value = "body";
  p.fire(name, "change");
  assert.match(p.toasts().at(-1), /^Body is used already/);
});

// ---------- words

test("words typed in the brand book stay through the page reading again, an agent's write and a failed save", async () => {
  const p = await open({ "README.md": "Be calm.\n" });
  p.type(p.book(), " One.");
  const book = p.book();
  await p.page.refresh();
  assert.ok(p.book() === book, "the editor under the caret is the same one");
  p.type(p.book(), " Two.");
  await p.agent({ "components/Button/preview.html": "<b>hi</b>" });
  p.heard();
  await until(() => p.$('[data-sec="components"] iframe'), "the agent's component on the page");
  assert.ok(p.book() === book, "still the same one");
  assert.ok(p.document.activeElement === book, "and has the focus");
  await until(() => p.readme() === "Be calm. One. Two.", "the words to be saved");

  p.net.fault = posting(FAIL);
  p.type(p.book(), " Three.");
  book.blur();
  await until(() => p.toasts().length, "word that it isn't saved");
  assert.equal(p.book().textContent, "Be calm. One. Two. Three.");
  p.net.fault = null;
  p.window("online");
  await until(() => p.readme() === "Be calm. One. Two. Three.", "the words to be saved");
});

test("what the agent adds to the brand book while the person types in it is kept, and shows once they are done", async () => {
  const p = await open({ "README.md": "Be kind.\n\nBe calm.\n" });
  p.type(p.book(), " Plain words.");
  await p.agent({ "README.md": "Be kind. Always.\n\nBe calm.\n" });
  p.heard();
  await until(() => p.readme() === "Be kind. Always.\n\nBe calm. Plain words.", "both to be saved");
  await sleep(100);
  assert.equal(p.book().textContent, "Be kind.Be calm. Plain words.", "nothing moves under the caret");
  p.type(p.book(), " Short ones.");
  await until(() => p.readme() === "Be kind. Always.\n\nBe calm. Plain words. Short ones.", "the next words on top");
  await sleep(100);
  p.book().blur();
  await until(() => p.book().textContent === "Be kind. Always.Be calm. Plain words. Short ones.", "the agent's words on the page");
});

test("a note's box stays open with its words until they are saved, and going elsewhere saves them", async () => {
  const p = await open({ "components/Button/README.md": "# Button\n\nOld notes.\n", "components/Button/preview.html": "<b>hi</b>" });
  const notes = () => p.read("components/Button/README.md");
  p.act("note", '[data-key="comp:Button"]');
  p.click(p.$(".ds-pop [data-edit]"));
  p.$(".ds-pop textarea").value = "# Button\n\nNew notes.";
  p.net.fault = posting(OUT);
  p.click(p.$(".ds-pop [data-save]"));
  await until(() => p.toasts().length, "word that it isn't saved");
  assert.equal(p.$(".ds-pop textarea")?.value, "# Button\n\nNew notes.");
  p.net.fault = null;
  p.click(p.$(".ds-pop [data-save]"));
  await until(() => !p.$(".ds-pop"), "the box to close");
  assert.equal(notes(), "# Button\n\nNew notes.\n");

  p.act("note", '[data-key="comp:Button"]');
  p.click(p.$(".ds-pop [data-edit]"));
  p.$(".ds-pop textarea").value = "# Button\n\nNewer notes.";
  await sleep(10);
  for (const fn of p.document._listeners.get("pointerdown")) fn(p.ev("pointerdown", { target: p.document.body }));
  assert.ok(!p.$(".ds-pop"), "the box closes");
  await until(() => notes() === "# Button\n\nNewer notes.\n", "the words to be saved");
});

test("a comment's words and a reply's are there again after Escape, not after Cancel or once posted", async () => {
  const p = await open();
  const row = (n) => p.click(p.$(`[data-act="comment"][data-name="${n}"]`));
  const box = () => p.$(".ds-tcard textarea"), type = (v) => { box().value = v; p.fire(box(), "input"); }, esc = () => p.fire(box(), "keydown", { key: "Escape" });
  const press = async (k) => { p.click(p.$(`.ds-tcard [data-k="${k}"]`)); await sleep(10); };
  row("ink"); type("Half a thought"); esc();
  assert.equal(p.$(".ds-tcard").hidden, true);
  row("sea"); assert.equal(box().value || "", "", "another color has none");
  row("ink"); assert.equal(box().value, "Half a thought");
  await press("cancel");
  row("ink"); assert.equal(box().value || "", "", "cancelled");
  const t = { id: "t1", anchor: { ds: "colors", name: "ink" }, messages: [{ text: "Why?", author: { name: "You" } }] };
  const own = { ...threads };
  Object.assign(threads, { thread: () => t, create: async () => t, reply: async () => {} });
  try {
    type("Why?"); await press("post");
    type("Because"); esc();
    row("ink"); assert.equal(box().value || "", "", "posted");
    type("Why too?"); await press("post");
    assert.equal(box().value, "Because", "the reply");
    await press("reply");
    assert.equal(box().value || "", "", "sent");
  } finally { for (const k of ["thread", "create", "reply"]) delete threads[k]; Object.assign(threads, own); }
});

test("a save the server never answers is sent again, with what was changed after it", async () => {
  const p = await open();
  let n = 0;
  p.net.fault = (m) => (m === "POST" && !n++ ? "hang" : null);
  p.enter(p.hex("ink"), "#333333");
  await until(() => n === 1, "the first try");
  p.enter(p.hex("sea"), "#444444");
  await p.saved("ink #333333, sea #444444");
});

test("words saved without an answer, then typed on or changed, are there once", async () => {
  for (const [first, then, want] of [["Be calm and kind.", "Be calm and gentle.", "Be calm and gentle."], ["Hello", "Hello there", "Hello there"]]) {
    const p = await open({ "components/Button/README.md": "Old.\n", "components/Button/preview.html": "<b>hi</b>" });
    let n = 0;
    p.net.fault = (m) => (m === "POST" && !n++ ? "lost" : null);
    const write = async (text) => { if (!p.$(".ds-pop textarea")) { p.act("note", '[data-key="comp:Button"]'); p.click(p.$(".ds-pop [data-edit]")); } p.$(".ds-pop textarea").value = text; p.click(p.$(".ds-pop [data-save]")); };
    await write(first);
    await until(() => n === 1 && p.toasts().length, "the first one sent");
    await write(then);
    await until(() => !p.$(".ds-pop"), "saved");
    assert.equal(p.read("components/Button/README.md").trim(), want);
    assert.ok(!p.toasts().some((t) => /Both versions/.test(t)));
  }
});

test("words typed on while a save is under way are there once, whether its answer comes or not", async () => {
  for (const fault of ["lost", null]) {
    const p = await open({ "components/Button/README.md": "Intro words.\n", "components/Button/preview.html": "<b>hi</b>" }, { checks: true });
    p.act("note", '[data-key="comp:Button"]');
    p.click(p.$(".ds-pop [data-edit]"));
    let n = 0;
    p.net.fault = (m) => (m === "POST" && !n++ ? fault : null);
    p.net.delay = 60;
    p.$(".ds-pop textarea").value = "Intro words, first version by Ann.";
    p.click(p.$(".ds-pop [data-save]"));
    await until(() => n === 1, "the first on its way");
    p.$(".ds-pop textarea").value = "Intro words, second version by Ann, longer.";
    for (const fn of p.document._listeners.get("pointerdown")) fn(p.ev("pointerdown", { target: p.document.body }));
    await until(() => /second/.test(p.read("components/Button/README.md")), "the second");
    await sleep(200);
    assert.equal(p.read("components/Button/README.md"), "Intro words, second version by Ann, longer.\n", String(fault));
  }
});

test("leaving the page with something unsaved sends it and asks; with nothing unsaved it doesn't", async () => {
  const p = await open({ "README.md": "Be calm.\n" });
  assert.equal(p.window("beforeunload").defaultPrevented, false);
  p.type(p.book(), " One.");
  assert.equal(p.window("beforeunload").defaultPrevented, true);
  await until(() => p.readme() === "Be calm. One.", "the words to be saved", 500);
  assert.equal(p.net.log[1], "POST", "sent without reading first");
});

// ---------- files

test("an asset whose file can't be read keeps its name and its file", async () => {
  const p = await open({ "assets/Logos/mark.svg": "<svg/>" });
  const rename = async () => { p.act("asset"); p.click(p.$("dialog [data-ren]")); await p.dialog("yes", "logo.svg"); };
  p.net.fault = (m, u) => (/mark\.svg/.test(u) ? { status: 500, body: "<h1>Something broke</h1>" } : null);
  await rename();
  await until(() => p.toasts().length, "word that it couldn't be read");
  assert.match(p.toasts()[0], /Couldn't read “mark\.svg”/);
  // the wrong page with a good status: a sign-in page, say
  p.net.fault = (m, u) => (/mark\.svg/.test(u) ? { status: 200, body: "<h1>Sign in</h1>" } : null);
  p.$("dialog[open]")?.remove();
  await rename();
  await until(() => p.toasts().length > 1, "word that it couldn't be read");
  assert.deepEqual(fs.readdirSync(path.join(p.dir, "assets/Logos")), ["mark.svg"]);
  p.net.fault = null;
  await rename();
  await until(() => fs.existsSync(path.join(p.dir, "assets/Logos/logo.svg")), "the new name");
  assert.equal(p.read("assets/Logos/logo.svg"), "<svg/>");
});

test("a dropped file takes the place of one that is there only when the person says so; a folder keeps every file", async () => {
  const p = await open({ "assets/Logos/mark.svg": "<svg>old</svg>" });
  const file = (name, text) => Object.assign(new Blob([text]), { name });
  const entry = (name, kids, text) => (kids ? { name, isDirectory: true, createReader: () => { let left = kids; return { readEntries: (ok) => { const now = left; left = []; ok(now); } }; } } : { name, file: (ok) => ok(file(name, text)) });
  const drop = (en) => p.fire(p.$("#ds-stage"), "drop", { dataTransfer: { types: ["Files"], items: [{ webkitGetAsEntry: () => en }], files: [] } });
  drop(entry("Logos", [entry("Mark.svg", null, "<svg>new</svg>"), entry("light", [entry("logo.svg", null, "<svg>light</svg>")]), entry("dark", [entry("logo.svg", null, "<svg>dark</svg>")])]));
  assert.match(await p.dialog("no"), /Replace “mark\.svg”\?/);
  await until(() => p.toasts().some((t) => t.startsWith("Added 2 files to Assets")), "the others to be added");
  assert.deepEqual(fs.readdirSync(path.join(p.dir, "assets/Logos")).sort(), ["dark-logo.svg", "light-logo.svg", "mark.svg"]);
  assert.equal(p.read("assets/Logos/dark-logo.svg"), "<svg>dark</svg>");
  assert.equal(p.read("assets/Logos/mark.svg"), "<svg>old</svg>");
  drop(entry("Logos", [entry("mark.svg", null, "<svg>new</svg>")]));
  await p.dialog("yes");
  await until(() => p.read("assets/Logos/mark.svg") === "<svg>new</svg>", "the new file");
});

// ---------- the hosted site reads again every few seconds

test("reading again changes nothing when nothing changed, under unsaved words or over an old version", async () => {
  const p = await open({ "README.md": "Be calm.\n" });
  const section = () => p.$('[data-sec="colors"]');
  let was = section();
  // the same files from another server: other times
  fs.utimesSync(path.join(p.dir, "tokens.json"), 1, 1);
  await p.page.refreshIfChanged();
  assert.ok(section() === was, "not drawn again");
  await p.agent({ "tokens.json": tokens((t) => t.color.tokens.push({ name: "foam", value: "#EEFFFF" })) });
  await p.page.refreshIfChanged();
  assert.ok(section() !== was, "drawn again");
  assert.ok(p.hex("foam"));
  was = section();
  // (The write first: on a busy computer it takes longer than the words wait to be saved.)
  await p.agent({ "tokens.json": tokens() });
  p.type(p.book(), " One.");
  await p.page.refreshIfChanged();
  assert.ok(section() === was, "not drawn again");
  await until(() => p.readme() === "Be calm. One.", "the words to be saved");
  p.S.viewing = { id: "old" };
  p.S.current = p.S.data;
  was = section();
  await p.agent({ "tokens.json": tokens((t) => t.color.tokens.pop()) });
  const reads = p.net.log.length;
  await p.page.refreshIfChanged();
  await p.page.refresh();
  assert.ok(section() === was, "not drawn again");
  assert.equal(p.net.log.length, reads + 1);
});
