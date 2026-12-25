// The home page and the palette, their own code run against a real server in the small fake page (no browser): what
// shows, search with its places, filters and their order, folders, the archive, and the keys.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { readShow, passes, sorted, folderTree, under, describe, since, PLAIN } from "../viewer/home-view.js";
import { markText } from "../viewer/hits.js";

const { document } = makeWindow();
const kept = new Map();
const gone = [];
let S, W, home, pal;
const realFetch = fetch;

function ev(type, more = {}) { return { type, bubbles: true, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.bubbles = false; }, ...more }; }
const $ = (s) => document.querySelector(s), $$ = (s) => document.querySelectorAll(s);
const click = (el) => { assert.ok(el, "there is something to click"); const e = ev("click"); el.dispatchEvent(e); return e; };
const until = async (fn, what) => { for (let i = 0; i < 100; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`waited for ${what}`); };
const call = async (method, p, body) => (await realFetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
const titles = () => $$("#results .card-title, #results .row-title").map((x) => x.textContent);
const type = (el, v) => { el.value = v; el.dispatchEvent(ev("input")); };
const tick = () => W.fire({ type: "changed" });
const button = (root, words) => root.querySelectorAll("button").find((b) => b.textContent.trim().startsWith(words));

before(async () => {
  S = await startServer({ watch: false });
  const made = {};
  for (const [k, t, title] of [["plan", "doc", "Plan"], ["app", "design", "App <b>screens</b>"], ["budget", "sheet", "Budget"]]) made[k] = await call("POST", "/api/artifacts", { type: t, title });
  await call("PUT", `/api/artifacts/${made.plan.id}/doc/tabs/t1`, { markdown: "The lighthouse <img src=x onerror=alert(1)> opens at nine" });
  W = { made, es: [], fire: (e) => W.es.forEach((x) => x.onmessage?.({ data: JSON.stringify(e) })) };

  const html = fs.readFileSync(path.join(ROOT, "viewer", "home.html"), "utf8");
  document.body.innerHTML = /<body>([\s\S]*?)<script src/.exec(html)[1];
  const proto = Object.getPrototypeOf(document.body);
  proto.showModal = function () { this.setAttribute("open", ""); };
  proto.select = function () {};
  proto.close = function () { if (!this.hasAttribute("open")) return; this.removeAttribute("open"); this.dispatchEvent({ type: "close" }); };
  Object.defineProperty(document, "activeElement", { get: () => document.body, configurable: true });
  const url = new URL(`${S.url}/`);
  const go = (_s, _t, to) => { url.href = new URL(to, url).href; };
  Object.defineProperty(url, "replace", { value: (u) => gone.push(u) });
  const location = new Proxy(url, { get: (t, k) => { const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; }, set: (t, k, v) => { if (k === "href") gone.push(v); else t[k] = v; return true; } });
  Object.assign(globalThis, {
    document, window: globalThis, location, history: { pushState: go, replaceState: go }, innerWidth: 1200, innerHeight: 800,
    localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) },
    sessionStorage: { getItem: () => null, removeItem() {}, setItem() {} },
    matchMedia: (q) => ({ matches: /hover: hover/.test(q), addEventListener() {} }), CSS: { escape: (s) => s },
    addEventListener() {}, removeEventListener() {}, scrollTo() {}, getComputedStyle: () => ({ overflowY: "visible" }),
    requestAnimationFrame: (f) => setTimeout(f, 0), EventSource: class { constructor() { W.es.push(this); } addEventListener() {} close() {} },
    fetch: (u, o) => realFetch(new URL(u, S.url), o),
  });
  const real = setTimeout;
  globalThis.setTimeout = (f, ms, ...a) => { const t = real(f, ms, ...a); if (ms > 1000) t.unref(); return t; };
  globalThis.setInterval = () => 0;
  home = await import("../viewer/home.js");
  await until(() => titles().length === 4, "the list");
});
after(async () => { await S.stop(); });

test("home lists what isn't archived; a title is never markup", () => {
  assert.equal($("#heading").textContent, "Renders");
  assert.ok(titles().includes("App <b>screens</b>"));
  assert.equal($$("#results b").length, 0);
});

test("search: names at once, then the words inside with their place, as text", async () => {
  click($("#btn-search"));
  type($("#search"), "lighthouse");
  assert.deepEqual(titles(), []);
  assert.ok($("#empty").hidden, "nothing is called missing while it's still looking");
  await until(() => $$("#results .hits a").length, "the hits");
  assert.deepEqual(titles(), ["Plan"]);
  const a = $("#results .hits a");
  assert.equal(a.querySelector("mark").textContent, "lighthouse");
  assert.match(a.getAttribute("href"), new RegExp(`^/a/${W.made.plan.id}\\?find=lighthouse#tab=t1$`));
  assert.equal($$("#results img").length, 0);
  type($("#search"), "zzz");
  await until(() => !$("#empty").hidden, "the empty note");
  assert.match($("#empty").textContent, /Nothing matches “zzz”/);
  $("#search").dispatchEvent(ev("keydown", { key: "Escape" }));
  assert.equal(titles().length, 4);
});

test("filters: several types at once, pinned, changed within, sort; kept for next time", async () => {
  click($("#btn-filter"));
  const p = $("dialog.show-panel");
  click(button(p, "Docs")); click(button(p, "Sheets"));
  assert.deepEqual([...titles()].sort(), ["Budget", "Plan"]);
  assert.equal(button(p, "Docs").getAttribute("aria-pressed"), "true");
  assert.equal($("#filter-note span").textContent, "Docs and sheets");
  click(button(p, "Name"));
  assert.deepEqual(titles(), ["Budget", "Plan"]);
  assert.deepEqual(readShow(kept.get("oa-home-show")), { ...PLAIN, types: ["doc", "sheet"], sort: "name" });
  click(button(p, "Pinned"));
  assert.match($("#empty").textContent, /Nothing here matches the filter/);
  click(button(p, "List"));
  assert.equal(kept.get("oa-view"), "list");
  click(button(p, "Grid"));
  click(p.querySelector("[data-clear]"));
  assert.equal(titles().length, 4);
  assert.equal(readShow(kept.get("oa-home-show")).sort, "name", "Show all keeps the order");
  click(p.querySelector("[data-close]"));
  assert.equal($("dialog.show-panel"), null);
});

const menuOf = (id) => { click($(`#results [data-id="${id}"]`).querySelector(".more")); return $(".menu"); };

test("a filter goes with the search, and says what it left out", async () => {
  click($("#btn-filter"));
  let p = $("dialog.show-panel");
  click(button(p, "Sheets"));
  type($("#search"), "lighthouse");
  await until(() => !$("#empty").hidden, "the empty note");
  assert.match($("#empty").textContent, /1 render does, but the filter leaves it out/);
  click(button(p, "Docs"));
  await until(() => $$("#results .hits a").length, "the hit, with docs picked too");
  click(p.querySelector("[data-clear]"));
  click(p.querySelector("[data-close]"));
  type($("#search"), "");
});

test("a render goes in a folder from its menu or by dragging, and the folder has a page", async () => {
  const id = W.made.plan.id;
  click($("#new-folder"));
  let d = $("dialog.oa-dialog");
  d.querySelector("input").value = "Work";
  click(button(d, "Make folder"));
  await until(() => $("#folder-list a"), "the folder");
  const fid = $("#folder-list a").dataset.folder;
  click(button(menuOf(id), "Move to folder"));
  click($(`dialog.pick-folder [data-pick="${fid}"]`));
  await until(() => $$(".toast").some((t) => t.textContent.startsWith("Moved “Plan” to “Work”")), "the toast");
  assert.equal((await call("GET", `/api/artifacts/${id}`)).folder, fid);
  // Dragged: the sheet onto the folder.
  const bag = new Map(), dataTransfer = { setData: (k, v) => bag.set(k, v), getData: (k) => bag.get(k), get types() { return [...bag.keys()]; } };
  $(`#results [data-id="${W.made.budget.id}"]`).dispatchEvent(ev("dragstart", { dataTransfer }));
  const over = ev("dragover", { dataTransfer });
  $("#folder-list a").dispatchEvent(over);
  assert.ok(over.defaultPrevented && $("#folder-list a").classList.contains("drop-on"));
  $("#folder-list a").dispatchEvent(ev("drop", { dataTransfer }));
  await until(() => $$(".toast").some((t) => t.textContent.startsWith("Moved “Budget”")), "the drop");
  click($("#folder-list a"));
  await until(() => titles().length === 2, "the folder's renders");
  assert.equal($("#heading").textContent, "Work");
  assert.ok($(".make").hidden && !$("#folder-more").hidden);
  // Search goes over everything, from inside a folder too.
  type($("#search"), "app");
  await until(() => titles().length === 1, "a hit outside the folder");
  type($("#search"), "");
  // Deleting the folder keeps the renders.
  click($("#folder-more"));
  click(button($(".menu"), "Delete folder"));
  d = $("dialog.oa-dialog");
  assert.match(d.textContent, /No render is deleted: the 2 in it go back to Renders/);
  click(button(d, "Delete folder"));
  await until(() => !$("#folder-list a") && titles().length === 4, "home again");
  assert.equal($("#heading").textContent, "Renders");
  click($$(".toast-action").pop());
  await until(() => $("#folder-list a"), "the folder back");
  assert.equal((await call("GET", `/api/artifacts/${id}`)).folder, fid);
});

test("a render and a folder renamed while the server is away: the new names show, stay, and go in when it is back", async () => {
  const there = globalThis.fetch, id = W.made.budget.id, fid = $("#folder-list a").dataset.folder;
  globalThis.fetch = async () => { throw new TypeError("Failed to fetch"); };
  click(button(menuOf(id), "Rename"));
  const input = $(".rename-input");
  input.value = "Budget 2027";
  input.dispatchEvent(ev("keydown", { key: "Enter" }));
  await until(() => titles().includes("Budget 2027"), "the new title");
  click($("#folder-list [data-folder-more]"));
  click(button($(".menu"), "Rename"));
  const d = $("dialog.oa-dialog");
  d.querySelector("input").value = "Trips";
  click(button(d, "Rename"));
  await until(() => $("#folder-list a").textContent.includes("Trips"), "the new folder name");
  const notice = () => $$(".toast").find((t) => t.textContent.includes("Your changes are kept here"));
  assert.ok(notice());
  assert.ok(!$$(".toast").some((t) => t.textContent.includes("Failed to fetch")));
  globalThis.fetch = there;
  click(notice().querySelector("button"));
  let now = [];
  for (let i = 0; i < 100 && now.join() !== "Budget 2027,Trips"; i++) now = [(await call("GET", `/api/artifacts/${id}`)).title, (await call("GET", "/api/folders")).find((f) => f.id === fid).name];
  assert.deepEqual(now, ["Budget 2027", "Trips"]);
  assert.ok(!notice());
  await call("PATCH", `/api/artifacts/${id}`, { title: "Budget" });
  await call("PATCH", `/api/folders/${fid}`, { name: "Work" });
  tick();
  await until(() => titles().includes("Budget"), "as before");
});

test("archive: off the page, on its own, still found", async () => {
  const id = W.made.budget.id;
  click(button(menuOf(id), "Archive"));
  await until(() => titles().length === 3, "it to leave");
  assert.ok(!$("#recent-list").textContent.includes("Budget"));
  click($("#side-archive"));
  assert.deepEqual(titles(), ["Budget"]);
  assert.equal($("#heading").textContent, "Archive");
  click($("#side-home"));
  type($("#search"), "budget");
  await until(() => titles().length === 1, "the archived one");
  assert.match($("#results .row-meta").textContent, /Archived/);
  type($("#search"), "");
  await call("PATCH", `/api/artifacts/${id}`, { archived: false });
  tick();
  await until(() => titles().length === 4, "it to come back by itself");
});

const key = (k, more = {}) => ev("keydown", { key: k, metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, target: document.body, ...more });

test("the palette's key: ⌘K or Ctrl+K, never over an editor that took it", async () => {
  const { isPaletteKey } = await import("../viewer/palette-key.js");
  assert.ok(isPaletteKey({ key: "k", metaKey: true }, true));
  assert.ok(isPaletteKey({ key: "K", metaKey: true, shiftKey: true }, true));
  assert.ok(!isPaletteKey({ key: "k", ctrlKey: true }, true), "Ctrl+K on a Mac deletes to the line's end");
  assert.ok(isPaletteKey({ key: "k", ctrlKey: true }, false));
  assert.ok(!isPaletteKey({ key: "k" }, true), "K alone is Scale on a design");
  assert.ok(!isPaletteKey({ key: "k", metaKey: true, defaultPrevented: true }, true), "a doc's Link keeps it");
  assert.match(fs.readFileSync(path.join(ROOT, "viewer", "doc.js"), "utf8"), /mod && !e\.shiftKey && e\.key\.toLowerCase\(\) === "k"/);
});

test("the palette: recent ones and what to make, then names and the words inside; Return opens", async () => {
  const { open, rowsFor } = await import("../viewer/palette.js");
  open({});
  const d = $("dialog.palette"), input = d.querySelector("input");
  await until(() => d.querySelectorAll(".pal-row.render").length === 4, "the recent ones");
  assert.ok(button(d, "New doc"));
  type(input, "lighth");
  await until(() => d.querySelectorAll(".pal-row.hit").length === 1, "the hit");
  assert.equal(d.querySelector(".pal-row.hit mark").textContent, "lighth");
  assert.equal(d.querySelectorAll("img").length, 0);
  d.dispatchEvent(key("ArrowDown", { target: input }));
  assert.equal(d.querySelector('[aria-selected="true"]').classList.contains("hit"), true);
  gone.length = 0;
  d.dispatchEvent(key("Enter", { target: input }));
  assert.match(gone[0], /\/a\/\w+\?find=lighth#tab=t1$/);
  assert.equal($("dialog.palette"), null);
  // Return before the answer is in waits for it: the render, not a new design.
  await call("PATCH", `/api/artifacts/${W.made.app.id}`, { title: "Sign-up flow" });
  open({});
  const d2 = $("dialog.palette"), box = d2.querySelector("input");
  assert.equal(d2.querySelector('[aria-selected="true"]'), null, "nothing is picked before the list is in");
  gone.length = 0;
  type(box, "sign");
  d2.dispatchEvent(key("Enter", { target: box }));
  assert.equal(gone.length, 0);
  await until(() => gone.length, "the answer");
  assert.equal(gone[0], `${S.url}/a/${W.made.app.id}`);
  // Arrows pressed before the answer is in aren't lost: they move once it is.
  open({});
  const d3 = $("dialog.palette"), box3 = d3.querySelector("input");
  type(box3, "lighthouse");
  assert.equal(d3.querySelectorAll(".pal-row").length, 0, "the list is empty until the answer");
  d3.dispatchEvent(key("ArrowDown", { target: box3 }));
  await until(() => d3.querySelector('[aria-selected="true"]'), "the answer");
  const opts = d3.querySelectorAll(".pal-row");
  assert.ok(opts.length > 1, "more than one row to move over");
  assert.equal(d3.querySelector('[aria-selected="true"]'), opts[1]);
  d3.dispatchEvent(key("Escape", { target: box3 }));
  d3.close();
  // Making one, and a folder by its name.
  const rows = rowsFor("new she", { news: [{ kind: "new", label: "Sheet" }, { kind: "new", label: "Doc" }], found: { results: [] } });
  assert.deepEqual(rows.map((r) => r.head || r.label), ["New", "Sheet"]);
  // A command typed from its start comes above the renders whose words match, so Return makes it; other words keep
  // the renders first.
  const news = [{ kind: "new", label: "Import a design…" }, { kind: "new", label: "Design" }], found = { results: [{ id: "x", title: "Design ideas", url: "/a/x", hits: [{ url: "/a/x#n1" }] }] };
  assert.deepEqual(rowsFor("import a design", { news, found }).map((r) => r.head || r.label || r.kind), ["New", "Import a design…", "Renders", "render", "hit"]);
  assert.deepEqual(rowsFor("Import a des", { news, found }).slice(0, 2).map((r) => r.head || r.label), ["New", "Import a design…"]);
  assert.deepEqual(rowsFor("design", { news, found }).map((r) => r.head || r.label || r.kind), ["Renders", "render", "hit", "New", "Import a design…", "Design"]);
  assert.equal(rowsFor("wor", { folders: [{ id: "f1", name: "Work" }], found: { results: [] } })[1].url, "/?folder=f1");
  assert.deepEqual(rowsFor("", { items: [{ id: "a", title: "A", url: "/a/a", archivedAt: "x" }, { id: "b", title: "B", url: "/a/b" }], here: "b" }).map((r) => r.head), ["New"], "not this one, not archived ones");
});

test("a PowerPoint file dropped on the page is a deck, opened straight away; other files are refused; it is in the palette too", async () => {
  const file = new File([fs.readFileSync(path.join(ROOT, "test", "fixtures", "every-kind.pptx"))], "Review.pptx");
  const drop = (f) => document.body.dispatchEvent(ev("drop", { dataTransfer: { types: ["Files"], files: [f] } }));
  const over = ev("dragover", { dataTransfer: { types: ["Files"] } });
  document.body.dispatchEvent(over);
  assert.ok(over.defaultPrevented && !$(".import-drop").hidden, "a sign over the page, and the browser doesn't open the file");
  gone.length = 0;
  drop(file);
  assert.ok($(".import-drop").hidden);
  // the deck opens straight away: what differs is said on its own page (test/slides-imported.test.mjs)
  await until(() => gone.length, "its page opens");
  assert.equal($("dialog.oa-dialog"), null, "no report before it");
  const at = /\/a\/(\w+)/.exec(gone[0]);
  assert.ok(at, "its page opens");
  const made = await call("GET", `/api/artifacts/${at[1]}`);
  assert.deepEqual([made.type, made.title], ["slides", "Review"]);
  for (const [name, says] of [["old.ppt", /Not imported: save it as a PowerPoint file/], ["old.xls", /Not imported: save it as an Excel workbook/], ["data.xyz", /Not imported: OpenRender doesn't bring in \.xyz files/]]) {
    drop(new File(["x"], name));
    await until(() => $$(".toast").some((t) => says.test(t.textContent)), name);
  }
  const { open } = await import("../viewer/palette.js");
  open({});
  type($("dialog.palette input"), "import");
  await until(() => $$("dialog.palette .pal-row").filter((r) => /^Import (a|Excel or CSV)/.test(r.textContent.trim())).length === 6, "every way in, a Figma tokens file and a folder too");
  $("dialog.palette").close();
  gone.length = 0;
  drop(new File(["# Dropped\n\nHello.\n"], "dropped.md"));
  await until(() => gone.length, "a Markdown file is a doc, and its page opens");
  const doc = await call("GET", `/api/artifacts/${/\/a\/(\w+)/.exec(gone[0])[1]}`);
  assert.deepEqual([doc.type, doc.title], ["doc", "Dropped"]);
  gone.length = 0;
  drop(new File(["Shop,Amount\nLeiden,12\n"], "Shop list.csv"));
  await until(() => gone.length, "a CSV is a sheet, and its page opens");
  const sheet = await call("GET", `/api/artifacts/${/\/a\/(\w+)/.exec(gone[0])[1]}`);
  assert.deepEqual([sheet.type, sheet.title], ["sheet", "Shop list"]);
});

test("New, With a design system: pick one and what to make; it can be the default from then on, and is marked so next time", async () => {
  const sys = await call("POST", "/api/artifacts", { type: "design-system", title: "Harbor" });
  const openIt = () => { click($("#tiles .tile.more")); click(button($(".menu"), "With a design system")); };
  openIt();
  await until(() => $("dialog.ds-choose"), "the dialog");
  let d = $("dialog.ds-choose");
  assert.match(d.querySelector(".dsc-list").textContent, /Harbor/);
  assert.equal(d.querySelectorAll(".dsc-list .dsc-row").length, 1, "no None without a default");
  const pick = (sel) => { const el = d.querySelector(sel); for (const o of d.querySelectorAll(`[name="${el.getAttribute("name")}"]`)) o.checked = o === el; el.dispatchEvent(ev("change", { target: el })); };
  for (const el of d.querySelectorAll("input")) el.checked = el.hasAttribute("checked");      // the fake page leaves that to the browser
  pick('[value="slides"]');
  d.querySelector('[name="dsc-def"]').checked = true;
  gone.length = 0;
  click(button(d, "Make it"));
  await until(() => gone.length, "its page");
  const made = await call("GET", `/api/artifacts/${/\/a\/(\w+)/.exec(gone[0])[1]}`);
  assert.deepEqual([made.type, made.designSystem], ["slides", sys.id]);
  assert.equal((await call("GET", "/api/defaults")).designSystem.id, sys.id);
  d.close();
  openIt();
  await until(() => $("dialog.ds-choose"), "the dialog again");
  d = $("dialog.ds-choose");
  assert.match(d.querySelector(".dsc-list").textContent, /Harbor\s*Default\s*None/);
  d.close();
  await call("PUT", "/api/defaults", { designSystem: null });
});

test("by ear and by keyboard: one named list, a number for what a search left, a name on every button, and the drawer over the page keeps the focus", async () => {
  const list = $("#results"), said = () => $(".say")?.textContent || "";
  assert.equal(list.getAttribute("aria-live"), null, "the whole list isn't read out at every change");
  assert.deepEqual([list.getAttribute("role"), list.getAttribute("aria-label")], ["list", "Renders"]);
  const cards = [...list.children];
  assert.ok(cards.length && cards.every((c) => c.getAttribute("role") === "listitem"));
  for (const t of $$("#results .thumb")) assert.equal(t.getAttribute("aria-hidden"), "true", "a picture's small print isn't the render's name");
  for (const b of $$("button, a[href]")) assert.ok(b.getAttribute("aria-label") || b.textContent.trim(), b.outerHTML.slice(0, 120));
  assert.equal($("a").id, "skip", "first for Tab");
  type($("#search"), "plan");
  await until(() => /^\d+ renders?$/.test(said()), "the number");
  type($("#search"), "nothing like this");
  await until(() => /^Nothing matches/.test(said()), "that there are none");
  $("#search").dispatchEvent(ev("keydown", { key: "Escape" }));
  click($("#nav-open"));
  assert.equal($(".main").inert, true);
  click($("#scrim"));
  assert.equal($(".main").inert, false);
});

test("made together: a mark on the card, a menu row to a page with just those, and the way back", async () => {
  const by = async (title, session) => (await realFetch(S.url + "/api/artifacts", { method: "POST", headers: { "content-type": "application/json", "x-openrender-session": session }, body: JSON.stringify({ type: "doc", title }) })).json();
  await by("Session one", "home-session-1"); await by("Session two", "home-session-1"); await by("Session alone", "home-session-2");
  tick();
  await until(() => titles().includes("Session alone"), "the new ones");
  const cardOf = (t) => $$("#results [data-id]").find((c) => c.textContent.includes(t));
  assert.ok(cardOf("Session one").querySelector('[title="Made together with 1 other: in the menu"]'));
  assert.ok(!cardOf("Session alone").querySelector('[title="Made together with 1 other: in the menu"]'));
  click(cardOf("Session alone").querySelector(".more"));
  assert.ok(!button($(".menu"), "Made together"));
  click(cardOf("Session one").querySelector(".more"));
  click(button($(".menu"), "Made together"));
  assert.equal($("#heading").textContent, "Made together");
  assert.deepEqual(titles().sort(), ["Session one", "Session two"]);
  assert.equal($("#folder-row a").getAttribute("href"), "/");
});

test("what shows, as plain rules", () => {
  const now = new Date(2026, 11, 19, 9, 0);
  const a = (o) => ({ id: "x", title: "T", type: "doc", updatedAt: now.toISOString(), ...o });
  assert.equal(since(1, now), new Date(2026, 11, 19).getTime());
  assert.ok(!passes(a({ updatedAt: new Date(2026, 11, 18, 23, 59).toISOString() }), { ...PLAIN, within: 1 }, now));
  assert.ok(passes(a({ updatedAt: new Date(2026, 11, 13).toISOString() }), { ...PLAIN, within: 7 }, now));
  // A type from another version of the app filters as well as any.
  assert.ok(passes(a({ type: "code" }), { ...PLAIN, types: ["code"] }, now));
  const list = [a({ title: "b10", createdAt: "2026-01-02" }), a({ title: "B2", createdAt: "2026-01-01", openedAt: "2026-02-01" }), a({ title: "z", pinned: true })];
  assert.deepEqual(sorted(list, "name").map((x) => x.title), ["z", "B2", "b10"]);
  assert.deepEqual(sorted(list, "opened").map((x) => x.title), ["z", "B2", "b10"]);
  for (const bad of ["", "{", "[]", "3", '{"types":"doc","sort":"toString","within":99}']) assert.deepEqual(readShow(bad), { ...PLAIN, types: [] });
  const f = [{ id: "a", name: "A", parent: null }, { id: "b", name: "B", parent: "a" }, { id: "c", name: "C", parent: null }];
  assert.deepEqual(folderTree(f).map((x) => [x.id, x.depth]), [["a", 0], ["b", 1], ["c", 0]]);
  assert.deepEqual(under(f, "a"), ["a", "b"]);
  assert.equal(describe({ ...PLAIN, types: ["doc"], pinned: true, within: 7 }, () => "Docs"), "Docs, pinned, changed in the last 7 days");
  assert.equal(markText("<i>a</i> & b", [[3, 4]]), "&lt;i&gt;<mark>a</mark>&lt;/i&gt; &amp; b");
  assert.equal(markText("abc", [[2, 9], [1, 1]]), "abc", "marks that don't fit are left out");
});
