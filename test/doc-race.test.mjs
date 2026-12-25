// A person writing in a doc while an agent writes in it: the real page (on the stand-in DOM of doc-dom.mjs), the real
// server with its event stream, and the agent's tools. Nobody's words go, double, or land in another tab.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer, ageLastVersion } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { plainOf } from "../viewer/doc-md.js";

const send = globalThis.fetch;
const { openDoc, fire, tick } = await import("./doc-dom.mjs");          // (puts its own in place)
const heard = new Map();
globalThis.addEventListener = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
globalThis.scrollTo ??= () => {};
const hear = (t) => { for (const fn of heard.get(t) || []) fn({ type: t, preventDefault() {} }); };

let S, stream, page = null, pageId = null;
// What the page's requests meet: net(call) may throw (offline), or set call.lost (it arrives, the answer doesn't) ,
// call.stuck (on its way for ever) or call.status (the server refuses it).
let net = null, deaf = false;
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).startsWith("/")) return send(url, o);
  // A page that was left for another doc is gone, and so are its retries: in a browser they would go with its window.
  const of = /^\/api\/artifacts\/([^/?]+)/.exec(url)?.[1];
  if (pageId && of && decodeURIComponent(of) !== pageId) return new Promise(() => {});
  const call = { method: o.method || "GET", url };
  net?.(call);
  if (call.stuck) return new Promise(() => {});
  if (call.status) return { ok: false, status: call.status, statusText: "", json: async () => ({ error: "no" }) };
  const res = await send(S.url + url, o);
  if (call.lost) { await res.text(); throw new TypeError("Failed to fetch"); }
  return res;
};
const offline = (c) => { if (c.method !== "GET") throw new TypeError("Failed to fetch"); };

before(async () => {
  S = await startServer({ watch: false, browser: null });
  stream = http.get(S.url + "/api/events", (m) => {
    let buf = "";
    m.setEncoding("utf8");
    m.on("data", (x) => {
      buf += x;
      for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
        const line = /^data: (.*)$/m.exec(buf.slice(0, i)), e = line && JSON.parse(line[1]);
        if (!deaf && e?.type === "changed" && e.id === pageId) page?.onChange(e.path, e);
      }
    });
    m.on("error", () => {});
  });
  stream.on("error", () => {});
});
after(async () => { page = null; stream.destroy(); await S.stop(); });

const api = async (method, p, body) => {
  const res = await send(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new ToolError(data.error);
  return data;
};
const agent = () => {
  const t = makeTools({ client: { call: (m, p, b) => api(m, p, b) }, link: (p) => p, agent: () => "Agent" });
  return (name, args) => t.call(name, args);
};
async function make(...tabs) {
  const { id } = await api("POST", "/api/artifacts", { type: "doc", title: "Race" }), base = `/api/artifacts/${id}/doc`;
  for (let i = 0; i < tabs.length; i++) { if (i) await api("POST", `${base}/tabs`, {}); await api("PUT", `${base}/tabs/t${i + 1}`, { markdown: tabs[i] }); }
  return {
    id, base,
    text: async (t = "t1") => (await api("GET", `${base}/tabs/${t}`)).markdown,
    all: async () => Object.fromEntries(await Promise.all((await api("GET", base)).tabs.map(async (t) => [t.title, (await api("GET", `${base}/tabs/${t.id}`)).markdown]))),
  };
}
// again: in the same browser, so what it kept is still there.
async function open(D, { tab = "t1", suggest = false, again = false, comments = false } = {}) {
  page = null; net = null; deaf = false;
  openDoc("x\n", { reload: again });
  document._listeners.clear(); heard.clear();
  document.body.innerHTML = `<div class="topbar"><div class="title-wrap"></div><div class="spacer"></div><button id="more-btn"></button></div>
    <div class="subbar"><div class="left"></div><div class="right"><span id="comments-split"><button id="comments-btn"></button><button id="comments-more"></button></span></div></div><div id="toolbar"></div>`;
  document.visibilityState = "visible";
  location.hash = "#tab=" + tab;
  if (suggest) localStorage.setItem(`oa-doc-mode-${D.id}`, "suggest");
  pageId = D.id;
  const { startDoc } = await import("../viewer/doc.js"), { createThreads } = await import("../viewer/threads.js");
  const threads = { state: { user: { name: "You" }, threads: [] }, comments: () => [], thread: () => null, load: async () => {}, subscribe() {}, moveAnchor: async () => {} };
  const A = { id: D.id, title: (await api("GET", `/api/artifacts/${D.id}`)).title, readOnly: false };
  page = await startDoc(A, { threads: comments ? createThreads(D.id) : threads, onPanel() {}, chat: () => null, info: {} });
  page.setOutlineShown(true);
  const E = page.E, root = E.root;
  const d = {
    E, page, lines: () => E.blocks.map(plainOf),
    press(text) {
      for (const ch of text) {
        if (fire(root, "beforeinput", { inputType: "insertText", data: ch }).defaultPrevented) continue;
        const s = getSelection();
        let n = s.anchorNode, o = s.anchorOffset;
        if (n.nodeType !== 3) { const t = document.createTextNode(""); n.insertBefore(t, n.childNodes[o] || null); n = t; o = 0; }
        n.data = n.data.slice(0, o) + ch + n.data.slice(o);
        s.setBaseAndExtent(n, o + 1, n, o + 1);
        fire(root, "input", { inputType: "insertText", data: ch });
      }
    },
    at(i, off) { root.focus(); E.setSel({ bid: E.blocks[i].id, off }); },
    write(i, text, off = plainOf(E.blocks[i]).length) { d.at(i, off); d.press(text); },
    undo: () => fire(root, "keydown", { key: "z", code: "", metaKey: true }),
    redo: () => fire(root, "keydown", { key: "z", code: "", metaKey: true, shiftKey: true }),
    go: async (tab) => { fire(document.querySelector(`.doc-outline-pinned [data-tab="${tab}"] .ol-name`), "click"); await until(() => page.currentTab() === tab); },
    saved: () => until(() => !page.unsaved() && document.querySelector(".doc-saved").textContent !== "Saving…" && document.querySelector(".doc-saved").textContent !== "Not saved"),
  };
  return d;
}
const until = async (fn, what = String(fn)) => { for (let i = 0; i < 500; i++) { if (await fn()) return; await tick(10); } assert.fail("never: " + what); };

test("unsaved typing, the agent's write_doc, Cmd+Z, the autosave: the agent's text is on the server whole, and redo puts mine beside it", async () => {
  const D = await make("# Plan\n\nOne.\n\nTwo.\n"), d = await open(D), run = agent();
  await run("get_doc", { id: D.id });
  d.write(1, " Mine.");
  await run("write_doc", { id: D.id, markdown: "# Plan\n\nIntro by the agent.\n\nOne.\n\nTwo, longer.\n" });
  await until(() => d.lines().length === 4);
  assert.deepEqual(d.lines(), ["Plan", "Intro by the agent.", "One. Mine.", "Two, longer."]);
  await until(async () => /Mine/.test(await D.text()));
  d.undo();
  await until(async () => !/Mine/.test(await D.text()));
  assert.equal(await D.text(), "# Plan\n\nIntro by the agent.\n\nOne.\n\nTwo, longer.\n");
  d.redo();
  await until(async () => /Mine/.test(await D.text()));
  assert.equal(await D.text(), "# Plan\n\nIntro by the agent.\n\nOne. Mine.\n\nTwo, longer.\n");
});

test("words saved since the agent read the tab: write_doc is refused, edit_doc goes in beside them while typing goes on", async () => {
  const D = await make("One two three.\n\nLast.\n"), d = await open(D), run = agent();
  await run("get_doc", { id: D.id });
  d.write(0, " Four.");
  await until(async () => /Four/.test(await D.text()));
  await assert.rejects(run("write_doc", { id: D.id, markdown: "Mine alone.\n" }), /Nothing was written/);
  const text = " Five six seven eight.";
  for (let i = 0; i < text.length; i++) {
    d.press(text[i]);
    if (i === 5) run("edit_doc", { id: D.id, edits: [{ find: "two", replace: "2" }] });
    if (i === 12) run("edit_doc", { id: D.id, edits: [{ find: "Last.", replace: "The last." }] });
    await tick(8);
  }
  await until(async () => /eight/.test(await D.text()) && /The last/.test(await D.text()) && / 2 /.test(await D.text()));
  assert.equal(await D.text(), "One 2 three. Four. Five six seven eight.\n\nThe last.\n");
});

test("two tabs with unsaved words are both deleted elsewhere: both go on in new tabs", async () => {
  const D = await make("One.\n", "Two.\n", "Three.\n"), d = await open(D, { tab: "t3" });
  net = offline; deaf = true;
  d.write(0, " In three.");
  await d.go("t2");
  d.write(0, " In two.");
  await d.go("t1");
  await api("DELETE", `${D.base}/tabs/t3`); await api("DELETE", `${D.base}/tabs/t2`);
  net = null; deaf = false;
  hear("online");
  await until(async () => Object.keys(await D.all()).length === 3);
  await until(async () => Object.values(await D.all()).every(Boolean));
  assert.deepEqual(Object.values(await D.all()).sort(), ["One.\n", "Three. In three.\n", "Two. In two.\n"]);
});

test("a tab left with unsaved words that clash with an agent's: both are kept, and the page says so when the tab is shown again", async () => {
  const D = await make("One two three four five.\n", "Second.\n"), d = await open(D);
  const said = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" ");
  net = offline; deaf = true;
  d.write(0, " six", "One two three four".length);
  await d.go("t2");
  await api("PUT", `${D.base}/tabs/t1`, { markdown: "One two.\n" });
  net = null; deaf = false;
  hear("online");
  await until(async () => /six/.test(await D.text()));
  assert.equal(await D.text(), "One two three four six five.\n\nOne two.\n");
  assert.doesNotMatch(said(), /Both are kept/, "not over another tab's words");
  await d.go("t1");
  await until(() => /Both are kept, one under the other/.test(said()));
  await d.go("t2"); await d.go("t1");
  assert.equal(said().match(/Both are kept/g).length, 1, "said once");
});

test("deleting the tab on screen: words an agent wrote in it that the page hadn't yet keep it there, and it goes at the next try; one's own words are no reason to stay", async () => {
  const D = await make("One.\n", "Two.\n", "Three.\n"), d = await open(D);
  const said = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" "), tabs = async () => (await api("GET", D.base)).tabs.map((t) => t.id).join(" ");
  const del = (tab) => fire(document.querySelector(`.doc-outline-pinned [data-tab="${tab}"] .ol-name`), "keydown", { key: "Delete" });
  deaf = true;
  await api("PUT", `${D.base}/tabs/t1`, { markdown: "One.\n\nThe agent's findings.\n" });
  del("t1");
  await until(() => /still here/.test(said()));
  assert.equal(await tabs(), "t1 t2 t3");
  await until(() => d.lines().includes("The agent's findings."));
  del("t1");
  await until(async () => (await tabs()) === "t2 t3");
  // Its own save arrived, the answer didn't: nobody else wrote.
  deaf = false;
  await until(() => page.currentTab() === "t2");
  net = (c) => { if (c.method === "PUT") c.lost = true; };
  d.write(0, " Mine.");
  await until(async () => /Mine/.test(await D.text("t2")));
  await tick(50);
  net = null;
  del("t2");
  await until(async () => (await tabs()) === "t3");
  assert.equal(said().match(/still here/g).length, 1, said());
});

test("another tab picked, and the one still on screen deleted before that opens: words an agent wrote in it that the page hadn't yet keep it there too", async () => {
  const D = await make("One.\n", "Two.\n"), d = await open(D), row = (tab) => document.querySelector(`.doc-outline-pinned [data-tab="${tab}"] .ol-name`);
  const said = () => [...document.querySelectorAll(".toast")].map((t) => t.textContent).join(" "), tabs = async () => (await api("GET", D.base)).tabs.map((t) => t.id).join(" ");
  deaf = true;
  await api("PUT", `${D.base}/tabs/t1`, { markdown: "One.\n\nThe agent's findings.\n" });
  fire(row("t2"), "click");
  assert.equal(page.currentTab(), "t1");
  fire(row("t1"), "keydown", { key: "Delete" });
  await until(() => /still here|deleted/.test(said()));
  assert.match(said(), /Someone wrote in “.+” a moment ago, so it's still here/);
  assert.equal(await tabs(), "t1 t2");
  assert.equal(page.currentTab(), "t2");
  fire(row("t1"), "keydown", { key: "Delete" });
  await until(async () => (await tabs()) === "t2");
  assert.deepEqual(d.lines(), ["Two."]);
  deaf = false;
});

test("the tab on screen deleted as the connection drops, so no other can be opened: words written in it from then on are kept, after Undo and without it", async () => {
  for (const undo of [true, false]) {
    const D = await make("One.\n", "Two.\n"), d = await open(D);
    net = (c) => { if (c.method === "GET" && /tabs\/t2/.test(c.url)) throw new TypeError("Failed to fetch"); };
    fire(document.querySelector('.doc-outline-pinned [data-tab="t1"] .ol-name'), "keydown", { key: "Delete" });
    const line = () => [...document.querySelectorAll(".toast")].find((t) => /deleted/.test(t.textContent));
    await until(line);
    assert.equal(page.currentTab(), "t1");
    if (undo) { fire(line().querySelector("button"), "click"); await until(async () => (await D.text("t1").catch(() => null)) != null); }
    d.write(0, " And more.");
    net = null;
    hear("online");
    await until(async () => Object.values(await D.all()).includes("One. And more.\n"));
    assert.equal(Object.values(await D.all()).length, 2);
  }
});

test("a deleted tab's id isn't given out again, so its words and its Undo never reach a new tab", async () => {
  const D = await make("One.\n", "Two.\n", "Private list.\n"), d = await open(D, { tab: "t3" });
  net = offline; deaf = true;
  d.write(0, " My words.");
  await api("DELETE", `${D.base}/tabs/t3`);
  const r = await api("POST", `${D.base}/tabs`, { title: "Release notes" });
  assert.equal(r.tab, "t4");
  await api("PUT", `${D.base}/tabs/${r.tab}`, { markdown: "Public.\n" });
  net = null; deaf = false;
  hear("online");
  await until(async () => Object.values(await D.all()).some((t) => /My words/.test(t)));
  assert.equal(await D.text(r.tab), "Public.\n");
  // Nor one whose title is the id of a tab that was there.
  await api("DELETE", `${D.base}/tabs/t2`);
  await api("PATCH", `${D.base}/tabs/${r.tab}`, { title: "t2" });
  const res = await send(`${S.url}${D.base}/tabs/t2`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "Old.\n", exact: true }) });
  assert.equal(res.status, 404);
  assert.equal(await D.text(r.tab), "Public.\n");
});

test("a save that failed is never taken for one that arrived, and one that arrived isn't merged with itself", async () => {
  // It never arrived, and the agent wrote the same line somewhere else: both stay.
  let D = await make("# Alpha\n\nText a.\n\n# Beta\n\nText b.\n"), d = await open(D), run = agent();
  net = offline;
  d.at(1, 7); fire(d.E.root, "beforeinput", { inputType: "insertParagraph" }); d.press("Done.");
  await until(() => document.querySelector(".doc-saved").textContent === "Not saved");
  await run("edit_doc", { id: D.id, edits: [{ find: "Text b.", replace: "Text b.\n\nDone." }] });
  net = null;
  hear("online");
  await until(async () => (await D.text()).split("Done.").length === 3);
  assert.equal(await D.text(), "# Alpha\n\nText a.\n\nDone.\n\n# Beta\n\nText b.\n\nDone.\n");
  // It arrived, the answer didn't, and the agent corrected a word in it.
  D = await make("One.\n"); d = await open(D); run = agent();
  let once = 0;
  deaf = true;
  net = (c) => { if (c.method === "PUT" && !once++) c.lost = true; };
  d.write(0, " teh cat sat");
  await until(async () => /sat/.test(await D.text()));
  deaf = false;
  await run("edit_doc", { id: D.id, edits: [{ find: "teh", replace: "the" }] });
  await until(() => /the cat/.test(d.lines()[0]));
  await d.saved();
  assert.deepEqual([await D.text(), d.lines()], ["One. the cat sat\n", ["One. the cat sat"]]);
  assert.ok((await api("GET", `${D.base}/versions`)).every((v) => !("saved" in v)), "what was saved when is the server's own");
});

test("Suggesting: the agent writes in the line of a suggestion being typed, and the next letters go on after it", async () => {
  const D = await make("One two three.\n"), d = await open(D, { suggest: true }), run = agent();
  d.at(0, 7); d.press(" blue");
  await tick(30);
  await run("edit_doc", { id: D.id, edits: [{ find: "three.", replace: "three, agent." }] });
  await until(() => /agent/.test(d.lines()[0]));
  d.press("ish");
  const list = async () => { const r = await api("GET", `${D.base}/suggestions`); return (r.items || r).map((s) => s.text); };
  await until(async () => (await list())[0]?.length >= 8);
  assert.deepEqual(await list(), [" blueish"]);
});

test("one chart, three hands: a cell here not saved yet, another window's and an agent's; all stay, and Cmd+Z takes back only mine", async () => {
  const chart = (jan, feb, mar, title = "Signups") => `Words.\n\n\`\`\`chart\ntype: bar\ntitle: ${title}\nid: c1\n\nMonth,People\nJan,${jan}\nFeb,${feb}\nMar,${mar}\n\`\`\`\n`;
  const D = await make(chart(1, 2, 3)), d = await open(D), run = agent();
  const { readChart, setArt } = await import("../viewer/doc-art.js");
  await run("get_doc", { id: D.id });
  d.at(0, 0);
  const b = d.E.blocks[1], rows = readChart(b.text).rows.map((r) => [...r]);
  rows[1][1] = "10";
  d.E.updateBlock(b.id, (x) => { x.text = setArt(x, { rows }); });
  // Another window of the same doc, with a page of its own.
  const { hash } = await api("GET", `${D.base}/tabs/t1`);
  await api("PUT", `${D.base}/tabs/t1`, { markdown: chart(1, 2, 30), base: hash, client: "window-2" });
  await run("edit_doc", { id: D.id, edits: [{ find: "title: Signups", replace: "title: Signups, by the agent" }] });
  await until(async () => (await D.text()) === chart(10, 2, 30, "Signups, by the agent"));
  await until(() => d.E.markdown() === chart(10, 2, 30, "Signups, by the agent"));
  assert.equal(d.E.blocks.length, 2, "one chart, not two");
  d.undo();
  await until(async () => (await D.text()) === chart(1, 2, 30, "Signups, by the agent"));
});

// ---------- words not saved yet, when the page goes

const notSaved = () => until(() => document.querySelector(".doc-saved").textContent === "Not saved");
const drafts = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.startsWith("oa-doc-draft-") && /"md":/.test(localStorage.getItem(k)));          // (not the word left for a window whose draft another one saved)
const times = (text, w) => text.split(w).length - 1;

test("a new line typed while the server was away, and a second window that takes it in, types on in it and saves first: the line is there once", async () => {
  const D = await make("One.\n"), a = await open(D);
  net = offline;
  a.at(0, 4);
  fire(a.E.root, "beforeinput", { inputType: "insertParagraph" });
  a.press("Eggs");
  await notSaved();
  const b = await open(D, { again: true });
  assert.deepEqual(b.lines(), ["One.", "Eggs"]);
  b.write(1, " and ham");
  await until(async () => (await D.text()) === "One.\n\nEggs and ham\n");
  await until(() => a.lines().join("|") === "One.|Eggs and ham" && !a.page.unsaved());          // (its next try)
  assert.equal(await D.text(), "One.\n\nEggs and ham\n");
  assert.equal(drafts().length, 0);
});

test("two windows on one tab, neither able to save: each keeps its own words, and the next one to open has them all, once", async () => {
  const D = await make("One.\n\nTwo.\n"), a = await open(D);
  net = offline;
  a.write(0, " From A.");
  await notSaved();
  assert.equal(a.page.unsaved(), true);          // (undoing an agent's change waits for it, agent-live.js)
  const b = await open(D, { again: true });
  net = offline;
  b.write(1, " From B.");
  await notSaved();
  a.write(0, " More A.");
  await until(() => drafts().some((k) => /More A/.test(localStorage.getItem(k))));
  assert.ok(drafts().some((k) => /From B/.test(localStorage.getItem(k))), "A's next try doesn't write over what B kept");
  const c = await open(D, { again: true });
  await until(async () => /More A/.test(await D.text()) && /From B/.test(await D.text()));
  await c.saved();
  for (const w of ["From A.", "More A.", "From B.", "One.", "Two."]) assert.equal(times(await D.text(), w), 1, `${w} in ${await D.text()}`);
  await until(() => !drafts().length);
});

test("the page goes while a save is on its way: what was typed since is there when it opens again, and what did arrive isn't doubled", async () => {
  const D = await make("One.\n\nTwo.\n"), d = await open(D);
  let puts = 0;
  net = (c) => { if (c.method === "PUT" && ++puts) c.stuck = true; };
  d.write(0, " Sent.");
  await until(() => puts === 1);
  d.write(1, " Typed after.");
  hear("pagehide");
  // The one on its way gets there after all.
  await api("PUT", `${D.base}/tabs/t1`, { markdown: "One. Sent.\n\nTwo.\n" });
  const e = await open(D, { again: true });
  assert.deepEqual(e.lines(), ["One. Sent.", "Two. Typed after."]);
  await until(async () => (await D.text()) === "One. Sent.\n\nTwo. Typed after.\n");
  await until(() => !drafts().length);
  // Gone in the background, as a phone does it: no more than "hidden".
  net = (c) => { if (c.method === "PUT") c.stuck = true; };
  e.write(0, " Phone.");
  document.visibilityState = "hidden";
  for (const fn of document._listeners.get("visibilitychange") || []) fn({ type: "visibilitychange" });
  const f = await open(D, { again: true });
  assert.deepEqual(f.lines(), ["One. Sent. Phone.", "Two. Typed after."]);
});

test("a draft of a tab that was deleted before the page opened again goes on in a new tab of that name", async () => {
  const D = await make("One.\n", "Two.\n"), d = await open(D, { tab: "t2" });
  net = offline;
  d.write(0, " Mine.");
  await notSaved();
  hear("pagehide");
  await api("DELETE", `${D.base}/tabs/t2`);
  const e = await open(D, { again: true });
  await until(async () => Object.keys(await D.all()).length === 2);
  assert.deepEqual(await D.all(), { "Tab 1": "One.\n", "Tab 2": "Two. Mine.\n" });
  assert.match(document.querySelectorAll(".toast").map((t) => t.textContent).join(" "), /“Tab 2” was deleted before words you wrote in it were saved/);
  assert.equal(e.page.currentTab(), "t1");
  // Once: not again at the next visit.
  await open(D, { again: true });
  await tick(50);
  assert.equal(Object.keys(await D.all()).length, 2);
});

test("words saved in a tab, the answer lost, and the tab deleted after: they don't come back as a new tab, at the next visit or on the open page", async () => {
  const D = await make("One.\n", "Two.\n"), d = await open(D, { tab: "t2" });
  net = (c) => { if (c.method === "PUT") c.lost = true; };
  d.write(0, " Mine.");
  await until(async () => (await D.text("t2")) === "Two. Mine.\n");
  await notSaved();
  hear("pagehide");
  deaf = true; net = offline;
  await api("DELETE", `${D.base}/tabs/t2`);
  await open(D, { again: true });
  await tick(80);
  assert.deepEqual(await D.all(), { "Tab 1": "One.\n" });
  assert.ok(!/was deleted/.test(document.querySelectorAll(".toast").map((t) => t.textContent).join(" ")));
  // The open page: the same, heard while it shows the tab.
  const B = await make("One.\n", "Two.\n"), b = await open(B, { tab: "t2" });
  net = (c) => { if (c.method === "PUT") c.lost = true; };
  b.write(0, " Mine.");
  await until(async () => (await B.text("t2")) === "Two. Mine.\n");
  await notSaved();
  await api("DELETE", `${B.base}/tabs/t2`);
  await until(() => b.page.currentTab() === "t1");
  assert.deepEqual(await B.all(), { "Tab 1": "One.\n" });
});

test("a draft kept by the version before this one (one for all windows) is read too", async () => {
  const D = await make("One.\n\nTwo.\n"), { hashText } = await import("../viewer/doc-md.js");
  await open(D);
  localStorage.setItem(`oa-doc-draft-${D.id}-t1`, JSON.stringify({ md: "One. Mine.\n\nTwo.\n", baseMd: "One.\n\nTwo.\n", baseHash: hashText("One.\n\nTwo.\n"), sent: [] }));
  await api("PUT", `${D.base}/tabs/t1`, { markdown: "One.\n\nTwo, theirs.\n" });
  const d = await open(D, { again: true });
  assert.deepEqual(d.lines(), ["One. Mine.", "Two, theirs."]);
  await until(async () => (await D.text()) === "One. Mine.\n\nTwo, theirs.\n");
  await until(() => !drafts().length);
});

// ---------- suggestions, the title, comments: what the server doesn't have yet

const sgs = async (D) => (await api("GET", `${D.base}/suggestions`)).items;
const posts = (c) => c.method === "POST" && /\/suggestions$/.test(c.url);
const toastText = () => document.querySelectorAll(".toast").map((t) => t.textContent).join(" | ");
const keptSgs = () => Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i)).filter((k) => k.startsWith("oa-doc-suggested-"));

test("a suggestion that arrived, but its answer didn't: sent again it's still one, with what was typed since; accepted in between, its words aren't suggested again", async () => {
  const D = await make("One two three.\n"), d = await open(D, { suggest: true });
  let lost = 0;
  net = (c) => { if (posts(c) && !lost++) c.lost = true; };
  d.write(0, " four");
  await until(() => lost === 1);
  d.press(" five");
  await until(async () => (await sgs(D))[0]?.text === " four five");
  await until(() => !page.side.unsent);
  assert.equal((await sgs(D)).length, 1);
  assert.equal(d.lines()[0], "One two three.");
  assert.equal(page.side.state.items.length, 1);

  const D2 = await make("One two three.\n"), e = await open(D2, { suggest: true });
  lost = 0;
  net = (c) => { if (posts(c) && !lost++) c.lost = true; };
  e.write(0, " four");
  await until(async () => lost === 1 && (await sgs(D2)).length === 1);
  await api("POST", `${D2.base}/suggestions/${(await sgs(D2))[0].id}/accept`, {});
  await until(() => lost === 2 && !page.side.unsent);
  assert.equal((await sgs(D2)).length, 0);
  assert.equal(await D2.text(), "One two three. four\n");
  assert.equal(page.side.state.items.length, 0);
});

test("a pause in a suggestion (it's saved) keeps the caret in its words: Backspace takes its last letter, the next ones go on in it", async () => {
  const D = await make("One two three.\n\nMore.\n"), d = await open(D, { suggest: true });
  d.write(1, " Old");
  await until(async () => (await sgs(D)).length === 1 && !page.side.unsent);
  fire(page.E.root, "beforeinput", { inputType: "deleteContentBackward" });
  d.press("ders");
  await until(async () => (await sgs(D))[0]?.text === " Olders" || (await sgs(D)).length > 1);
  assert.deepEqual((await sgs(D)).map((s) => [s.quote, s.text]), [["", " Olders"]]);
});

test("suggestions that can't be sent are there when the page is opened again, each once, and so is the taking back of one", async () => {
  const D = await make("One two three.\n\nMore.\n"), d = await open(D, { suggest: true });
  d.write(1, " Old");
  await until(async () => (await sgs(D)).length === 1 && !page.side.unsent);
  net = (c) => { if (c.method !== "GET") c.stuck = true; };
  for (let i = 0; i < 4; i++) fire(page.E.root, "beforeinput", { inputType: "deleteContentBackward" });
  d.write(0, " four");
  hear("pagehide");
  assert.equal(keptSgs().length, 1);
  const e = await open(D, { again: true });
  await until(async () => { const l = await sgs(D); return l.length === 1 && l[0].text === " four"; });
  await until(() => !page.side.unsent);
  assert.deepEqual(e.page.side.state.items.map((s) => s.text), [" four"]);
  assert.equal(keptSgs().length, 0);
});

test("a server that says nothing to a suggestion doesn't hold up the change of tab", async () => {
  const D = await make("One.\n", "Two.\n"), d = await open(D, { suggest: true });
  let n = 0;
  net = (c) => { if (posts(c) && ++n) c.stuck = true; };
  d.write(0, " four");
  await until(() => n === 1);
  await d.go("t2");
  assert.deepEqual(d.lines(), ["Two."]);
});

test("a suggestion the server refuses says so on its card, is kept, and can be sent again or discarded", async () => {
  const D = await make("One two three.\n"), d = await open(D, { suggest: true });
  net = (c) => { if (posts(c)) c.status = 400; };
  d.write(0, " four");
  await until(() => page.side.state.items[0]?.refused);
  assert.match(toastText(), /Suggestion not saved/);
  const card = () => document.querySelector(".doc-margin .mcard.sg");
  assert.match(card().textContent, /Not saved/);
  const e = await open(D, { again: true });
  await until(() => card());
  assert.match(card().textContent, /Not saved/);
  fire(card().querySelector(".mc-again"), "click");
  await until(async () => (await sgs(D)).length === 1);
  await until(() => !e.page.side.unsent);
  assert.doesNotMatch(card().textContent, /Not saved/);

  // Accepted while its writer typed on: the last words are still here, and a new suggestion if they want it.
  await api("POST", `${D.base}/suggestions/${(await sgs(D))[0].id}/accept`, {}).then(() => { deaf = true; });
  page.side.state.items = [{ id: "s-gone00", tab: "t1", kind: "text", before: "three.", quote: "", after: "", text: " six", author: { name: "Me", kind: "person" }, at: "", replies: [] }];
  page.side.state.sync.set("s-gone00", page.side.state.items[0]);
  await page.side.flushSuggestions();
  assert.match(page.side.state.items[0].refused, /accepted or rejected/);
  fire(card().querySelector(".mc-reject"), "click");
  assert.equal(page.side.state.items.length, 0);
});

test("a title that can't be saved stays, is saved once it can be, and is there after the page went", async () => {
  const D = await make("One.\n"), el = () => document.querySelector(".doc-title"), title = async () => (await api("GET", `/api/artifacts/${D.id}`)).title;
  const type = (t) => { el().focus(); el().textContent = t; fire(el(), "input"); };
  await open(D);
  net = offline;
  type("A title I thought about");
  el().blur();
  await until(() => /Title not saved/.test(toastText()));
  page.renamed("Race");
  assert.equal(el().textContent, "A title I thought about");
  net = null;
  hear("online");
  await until(async () => (await title()) === "A title I thought about");
  // The page goes right after the last key.
  net = (c) => { if (c.method === "PATCH") c.stuck = true; };
  type("Another");
  hear("pagehide");
  await open(D, { again: true });
  assert.equal(el().textContent, "Another");
  await until(async () => (await title()) === "Another");
  // Renamed elsewhere since: that one stays.
  net = (c) => { if (c.method === "PATCH") c.stuck = true; };
  type("Mine");
  hear("pagehide");
  await api("PATCH", `/api/artifacts/${D.id}`, { title: "Theirs" });
  await open(D, { again: true });
  assert.equal(el().textContent, "Theirs");
});

test("a comment or a reply on its way when the page goes is a draft again, unless it did arrive", async () => {
  const D = await make("One two three.\n");
  const t0 = await api("POST", `/api/artifacts/${D.id}/comments`, { text: "First", anchor: { tab: "t1", before: "", quote: "One", after: " two" } });
  for (const arrives of [false, true]) {
    const say = arrives ? "arrived" : "never", d = await open(D, { comments: true, again: true });
    await until(() => page.side.state && document.querySelector(".doc-margin .mcard.thread, .doc-margin .mcard"));
    const sent = [];
    net = (c) => { if (c.method === "POST" && /comments/.test(c.url)) { sent.push(c.url); c.stuck = true; } };
    page.side.activate("thread", t0.id);
    const box = document.querySelector(".doc-margin .mc-reply textarea");
    box.value = `Reply ${say}`;
    fire(box, "input");
    fire(box, "keydown", { key: "Enter" });
    d.page.E.selectText(0, 4, 7, 0);
    page.side.startComment();
    const ta = document.querySelector(".doc-margin .mcard.draft textarea");
    ta.value = `New ${say}`;
    fire(ta, "input");
    fire(ta, "keydown", { key: "Enter" });
    await until(() => sent.length === 2);
    hear("pagehide");
    if (arrives) {
      await api("POST", `/api/artifacts/${D.id}/comments/${t0.id}/messages`, { text: "Reply arrived" });
      await api("POST", `/api/artifacts/${D.id}/comments`, { text: "New arrived", anchor: { tab: "t1", before: "One ", quote: "two", after: " three." } });
    }
    await open(D, { comments: true, again: true });
    await until(() => document.querySelector(".doc-margin .mcard"));
    await tick(50);
    assert.equal(page.side.state.draft?.text ?? null, arrives ? null : "New never");
    page.side.activate("thread", t0.id);
    assert.equal(document.querySelector(".doc-margin .mc-reply textarea").value, arrives ? "" : "Reply never");
    page.side.state.draft = null;
    page.side.state.replies.delete(t0.id);
  }
});

test("the version list says what each version changed", async () => {
  const D = await make("One.\n\nTwo.\n", "Notes.\n");
  ageLastVersion(S.dataDir, D.id, "doc/.history");
  await api("PUT", `${D.base}/tabs/t2`, { markdown: "Notes, more.\n\nNew.\n" });
  ageLastVersion(S.dataDir, D.id, "doc/.history");
  await api("POST", `${D.base}/tabs`, { title: "Later" });
  const d = await open(D);
  await d.page.openHistory();
  assert.deepEqual(document.querySelectorAll(".dp-item.ver .ver-what").map((x) => x.textContent), ["tab “Later” added", "1 line changed · 1 line added, in Tab 2", "1 line added, in Tab 2", "First version"]);
});
