// A reply typed at once after posting a comment, on every kind with comments: the box typed in is never swapped out or
// emptied by the answer of the post before it. At machine speed (with Resolve pressed at once after the reply), with the
// server answering after 2 seconds (and, on a sheet and a canvas, typing straight on in the box the comment was typed
// in), and with an agent's reply arriving while the person types. Real mouse and keys in Chrome (test/journey-kit.mjs);
// made-up words. Needs a Mac and Chrome (skipped without them).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

// the page's posts to the comments wait 2 s before they go
const SLOW = `(() => { const f = window.fetch; window.fetch = (u, o) => (/\\/comments/.test(String(u)) && o && o.method && o.method !== "GET" ? new Promise((r) => setTimeout(r, 2000)).then(() => f(u, o)) : f(u, o)); return 1; })()`;
const FIRST = "First words here", REPLY = "Second words typed at once";

const make = {
  design: async (J) => { const a = await J.call("/api/artifacts", { type: "design", title: "Reply" }); await J.call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: "<!doctype html><html><head><script src=\"./support.js\"></script></head><body><h1>Crumb</h1></body></html>" }] }); return a; },
  whiteboard: async (J) => { const a = await J.call("/api/artifacts", { type: "whiteboard", title: "Reply" }); await J.call(`/api/artifacts/${a.id}/board/ops`, { ops: [{ op: "item.add", id: "n1", item: { kind: "sticky", x: 0, y: 0, w: 200, h: 200, text: "Rye", fill: "yellow" } }] }); return a; },
  slides: async (J) => { const a = await J.call("/api/artifacts", { type: "slides", title: "Reply" }); await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Garden", subtitle: "Spring" } }] }); return a; },
  doc: async (J) => { const a = await J.call("/api/artifacts", { type: "doc", title: "Reply" }); await fetch(`${J.s.url}/api/artifacts/${a.id}/doc/tabs/t1`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ markdown: "# Bread\n\nAlpha Beta Gamma." }) }); return a; },
  sheet: async (J) => { const a = await J.call("/api/artifacts", { type: "sheet", title: "Reply" }); await J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Loaf", 7]] }] }); return a; },
};
const start = {
  design: async (J) => { await J.run(`window.openRender.centerOn(300, 200, 1), 1`); await J.wait(400); await J.click(`document.querySelector("#comments-btn")`, "comment"); await J.wait(300); await J.clickAt(await J.run(`(() => { const r = document.querySelector('.board').getBoundingClientRect(); return [r.left + 200, r.top + 200]; })()`)); },
  whiteboard: async (J) => { await J.run(`window.openRender.centerOn(100, 100, 1), 1`); await J.wait(400); await J.click(`document.querySelector("#comments-btn")`, "comment"); await J.wait(300); await J.clickAt(await J.run(`(() => { const v = window.openRender.view, r = document.querySelector("#stage").getBoundingClientRect(); return [r.left + v.tx + 100 * v.z, r.top + v.ty + 100 * v.z]; })()`)); },
  slides: async (J) => { await J.click(`document.querySelector("#comments-btn")`, "comment"); await J.wait(300); await J.clickAt(await J.run(`(() => { const r = document.querySelector(".slide-box iframe.on").getBoundingClientRect(); return [r.left + r.width * 0.7, r.top + r.height * 0.7]; })()`)); },
  doc: async (J) => { await J.click(`[...document.querySelectorAll(".doc-editor .blk")].find((p) => /Beta/.test(p.textContent))`, "the paragraph", { at: { dx: 60, dy: 12 }, count: 2 }); await J.key("meta+alt+m"); },
  sheet: async (J) => { await J.click(`document.querySelector(".sx-name")`, "name box"); await J.key("meta+a"); await J.type("B1"); await J.key("Enter"); await J.wait(200); await J.key("Escape"); await J.key("meta+alt+m"); },
};

async function pass(J, kind, mode) {
  const a = await make[kind](J);
  await J.open(a.url, 1500);
  if (mode === "slow") await J.run(SLOW);
  await start[kind](J);
  await J.until(`document.activeElement?.matches("textarea") && !document.activeElement.matches(".sx-sink, .sx-input") && document.activeElement.getAttribute("aria-label") !== "Edit cell"`, `${kind} ${mode}: a comment box`, 6000);
  const threads = async () => (await J.call(`/api/artifacts/${a.id}/comments`)).threads;
  await J.type(FIRST);
  await J.key("meta+Enter");
  // the doc puts the caret back in its words after posting (what is typed then goes there); the others keep the box
  if (mode === "slow" && kind !== "doc") {
    await J.type(REPLY);                // straight on, in the box the comment was typed in, while it is on its way
    await J.wait(2500);
    await J.key(kind === "sheet" ? "Enter" : "meta+Enter");
    await J.server(threads, (l) => l.length === 1 && l[0].messages.length === 2, `${kind} ${mode}: the comment and the words typed on`, 10000);
    assert.deepEqual((await threads())[0].messages.map((m) => m.text), [FIRST, REPLY], `${kind} ${mode}: the words typed on after posting are kept whole`);
    return;
  }
  // the reply box as soon as it is there (on a canvas a pin opens it once the comment is kept), typed at once
  if (!(await J.until(`[...document.querySelectorAll('textarea[placeholder="Reply"]')].some((x) => x.offsetParent)`, "", 2500).catch(() => false))) {
    await J.server(threads, (l) => l.length === 1, `${kind} ${mode}: the comment is kept`);
    await J.click(`document.querySelector(".pin:not(.draft)")`, "the pin");
  }
  await J.click(`[...document.querySelectorAll('textarea[placeholder="Reply"]')].find((x) => x.offsetParent)`, "the reply box");
  if (mode === "agent") {
    const [t] = await J.server(threads, (l) => l.length === 1, `${kind} ${mode}: the comment is kept`);
    await J.type(REPLY.slice(0, 10), { delay: 30 });
    await fetch(`${J.s.url}/api/artifacts/${a.id}/comments/${t.id}/messages`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Agent says hi.", as: "agent", name: "Agent" }) });
    await J.type(REPLY.slice(10), { delay: 30 });
  } else await J.type(REPLY);
  await J.key("meta+Enter");
  if (mode === "fast") await J.click(`[...document.querySelectorAll('button[aria-label="Resolve"]')].find((b) => b.offsetParent)`, "Resolve, at once");
  const [t] = await J.server(threads, (l) => l.length === 1 && l[0].messages.filter((m) => m.author?.kind !== "agent").length >= 2 && (mode !== "fast" || l[0].resolved), `${kind} ${mode}: the reply${mode === "fast" ? " and Resolve" : ""} are kept`, 8000);
  await J.wait(mode === "slow" ? 3000 : 800);
  const now = (await threads()).find((x) => x.id === t.id);
  assert.deepEqual(now.messages.filter((m) => m.author?.kind !== "agent").map((m) => m.text), [FIRST, REPLY], `${kind} ${mode}: the reply is whole`);
  if (mode === "fast") assert.equal(now.resolved, true, `${kind} ${mode}: still resolved after the reply arrived`);
}

for (const kind of Object.keys(make)) {
  test(`${kind}: a reply typed at once is whole, at machine speed, with a slow server and with an agent's reply arriving`, { skip, timeout: 180000 }, async () => {
    await journey(async (J) => { for (const mode of ["fast", "slow", "agent"]) await pass(J, kind, mode); });
  });
}
