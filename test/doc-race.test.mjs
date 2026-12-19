// A person writing in a doc while an agent writes in it: the real page (on the stand-in DOM of doc-dom.mjs), the real
// server with its event stream, and the agent's tools. Nobody's words go, double, or land in another tab.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";
import { plainOf } from "../viewer/doc-md.js";

const send = globalThis.fetch;
const { openDoc, fire, tick } = await import("./doc-dom.mjs");          // (puts its own in place)
const heard = new Map();
globalThis.addEventListener = (t, fn) => { if (!heard.has(t)) heard.set(t, []); heard.get(t).push(fn); };
globalThis.scrollTo ??= () => {};
const hear = (t) => { for (const fn of heard.get(t) || []) fn({ type: t, preventDefault() {} }); };

let S, stream, page = null, pageId = null;
// What the page's requests meet: net(call) may throw (offline), or set call.lost (it arrives, the answer doesn't).
let net = null, deaf = false;
globalThis.fetch = async (url, o = {}) => {
  if (!String(url).startsWith("/")) return send(url, o);
  const call = { method: o.method || "GET", url };
  net?.(call);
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
async function open(D, { tab = "t1", suggest = false } = {}) {
  page = null; net = null; deaf = false;
  openDoc("x\n");
  document._listeners.clear(); heard.clear();
  document.body.innerHTML = `<div class="topbar"><div class="title-wrap"></div><div class="spacer"></div><button id="more-btn"></button></div>
    <div class="subbar"><div class="left"></div><div class="right"><span id="comments-split"><button id="comments-btn"></button><button id="comments-more"></button></span></div></div><div id="toolbar"></div>`;
  document.visibilityState = "visible";
  location.hash = "#tab=" + tab;
  if (suggest) localStorage.setItem(`oa-doc-mode-${D.id}`, "suggest");
  pageId = D.id;
  const { startDoc } = await import("../viewer/doc.js");
  const threads = { state: { user: { name: "Me" }, threads: [] }, comments: () => [], thread: () => null, load: async () => {}, subscribe() {}, moveAnchor: async () => {} };
  page = await startDoc({ id: D.id, title: "Race", readOnly: false }, { threads, onPanel() {}, chat: () => null, info: {} });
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
    saved: () => until(() => document.querySelector(".doc-saved").textContent !== "Saving…" && document.querySelector(".doc-saved").textContent !== "Not saved"),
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
