// The first second of a render's page, on a slow line that drops: what isn't needed to read and to type comes after the
// first look (viewer/later.js), so here those files are held back. Words typed at once are taken and kept; the ··· menu
// pressed at once says that it is loading; the line drops, and the page says so and offers to try again; the line is back,
// and Try again opens the menu. The same for every kind of the hosted site. In a real Chrome, with real mouse and keys.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { journey, skip } from "./journey-kit.mjs";

const V = path.join(path.dirname(fileURLToPath(import.meta.url)), "../viewer");
// every part some file asks for with later("./x.js")
const LATE = new Set(fs.readdirSync(V).filter((f) => f.endsWith(".js") && f !== "later.js").flatMap((f) => [...fs.readFileSync(path.join(V, f), "utf8").matchAll(/\blater\("\.\/([\w-]+\.js)"/g)].map((m) => m[1])));
// what a kind's page starts with (its imports, and theirs) comes with it, also when another file asks for it later
const START = { sheet: "sheet.js", slides: "slides.js", design: "design.js", whiteboard: "whiteboard.js", doc: "doc.js", data: "dash.js", "design-system": "ds.js" };
const withIt = (f, got = new Set()) => { if (!got.has(f)) { got.add(f); for (const m of fs.readFileSync(path.join(V, f), "utf8").matchAll(/^(?:import|export) [^"]*?from "\.\/([\w-]+\.js)"/gm)) withIt(m[1], got); } return got; };
const lateFor = (type) => { const first = withIt(START[type]); return new Set([...LATE].filter((f) => !first.has(f))); };

const file = (J, a, f) => fetch(`${J.s.url}/a/${a.id}/files/project/${f}`).then((r) => r.text()).then((t) => t.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
const inFrame = (J, sel, fx, fy) => J.run(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width * ${fx}, r.top + r.height * ${fy}]; })()`);
// make: what is in it; there: its page can be read; type: words typed at once; kept: where they are on the server
const KINDS = {
  sheet: {
    make: (J, a) => J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A2", values: [["Rye", 12]] }] }),
    there: `document.querySelector(".sx-dock [data-a=b]")?.offsetWidth > 0`,
    type: (J) => J.type("Spelt\n"),
    kept: async (J, a) => JSON.stringify(await J.call(`/api/artifacts/${a.id}/sheet`)), word: "Spelt",
  },
  slides: {
    make: (J, a) => J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Garden plan", subtitle: "Spring" } }] }),
    there: `!!document.querySelector(".slide-box iframe.on.ready")`,
    type: async (J) => { await J.clickAt(await inFrame(J, ".slide-box iframe.on", 0.4, 0.465), { count: 2 }); await J.wait(150); await J.key("End"); await J.type(" for May"); await J.key("Escape"); },
    kept: (J, a) => file(J, a, "slide-one.html"), word: "Garden plan for May",
  },
  design: {
    make: (J, a) => J.call(`/api/artifacts/${a.id}/canvas/ops`, { ops: [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 600, h: 400, title: "Home" }, html: `<!doctype html><html><body style="margin:0"><h1 style="position:absolute;left:40px;top:40px;margin:0;font:40px/48px sans-serif">Fresh bread</h1></body></html>` }] }),
    there: `!!document.querySelector('.board[data-file="home.dc.html"] iframe')`,
    type: async (J) => { await J.clickAt(await inFrame(J, '.board[data-file="home.dc.html"]', 0.3, 0.16), { count: 2 }); await J.wait(150); await J.key("End"); await J.type(" today"); await J.key("Escape"); },
    kept: (J, a) => file(J, a, "home.dc.html"), word: "Fresh bread today",
  },
  whiteboard: {
    make: (J, a) => J.call(`/api/artifacts/${a.id}/board/ops`, { ops: [{ op: "item.add", id: "s1", item: { kind: "sticky", x: 0, y: 0, w: 180, h: 180, text: "Rye", fill: "yellow" } }] }),
    there: `!!document.querySelector(".wb-sticky")`,
    type: async (J) => { await J.clickAt(await inFrame(J, ".wb-sticky", 0.5, 0.5), { count: 2 }); await J.key("meta+ArrowDown"); await J.type(" today"); await J.key("Escape"); },
    kept: async (J, a) => (await J.call(`/api/artifacts/${a.id}/board`)).board.items.s1.text, word: "Rye today",
  },
  doc: {
    there: `!!document.querySelector(".doc-editor .blk")`,
    type: async (J) => { await J.click(`document.querySelector(".doc-editor .blk")`, "its first line"); await J.type("Doors at five"); },
    kept: async (J, a) => (await J.call(`/api/artifacts/${a.id}/doc/tabs/${(await J.call(`/api/artifacts/${a.id}/doc`)).tabs[0].id}`)).markdown, word: "Doors at five",
  },
  data: {
    make: async (J, a) => {
      const from = await J.call("/api/artifacts", { type: "sheet", title: "Bread" });
      await J.call(`/api/artifacts/${from.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Bread", "Sold"], ["Rye", 12], ["Spelt", 9]] }] });
      await J.call(`/api/artifacts/${a.id}/dash/start`, { artifact: from.id });
    },
    there: `!!document.querySelector("iframe")?.offsetWidth`,
  },
  "design-system": { there: `(document.querySelector("#ds-stage")?.innerText || "").trim().length > 40` },
};

for (const [type, K] of Object.entries(KINDS)) test(`${type}: used in its first second, the rest of its page held back, then cut off once`, { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type, title: "Bread week" }), LATE = lateFor(type);
    await K.make?.(J, a);
    // "slow": its first files take 80 ms each, the late ones don't come; "cut": the late ones fail; "on": all come
    let line = "slow", held = [];
    const asked = [], pass = (m) => J.b.send("Fetch.continueRequest", { requestId: m.requestId }, J.S).catch(() => {}), fail = (m) => J.b.send("Fetch.failRequest", { requestId: m.requestId, errorReason: "InternetDisconnected" }, J.S).catch(() => {});
    const off = J.b.on((e) => {
      if (e.method !== "Fetch.requestPaused" || e.sessionId !== J.S) return;
      const m = e.params, name = new URL(m.request.url).pathname.split("/").pop();
      if (!LATE.has(name)) return void setTimeout(() => pass(m), line === "slow" ? 80 : 0);
      asked.push(name);
      if (line === "slow") held.push(m); else if (line === "cut") fail(m); else pass(m);
    });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/*.js*" }] }, J.S);
    try {
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!!document.body && !document.body.classList.contains("opening") && (${K.there})`, "it can be read while the rest is held back", 20000);
      if (K.type) {
        await K.type(J);
        await J.server(() => K.kept(J, a), (t) => String(t).includes(K.word), "words typed at once are kept");
      }
      assert.ok(held.length || !asked.length, "nothing late has come yet");
      await J.click(`document.querySelector("#more-btn")`, "the ··· button");
      await J.toast(/One moment, this is still loading/, "the menu pressed at once says that it is loading", 4000);
      line = "cut"; held.splice(0).forEach(fail);
      await J.toast(/couldn't be loaded/, "the line dropped: it says so", 10000);
      assert.equal(await J.run(`document.querySelector(".menu [role^=menuitem]")?.outerHTML.slice(0, 300) || ""`), "", "no menu yet");
      line = "on";
      await J.toastAction(/couldn't be loaded/, "Try again");
      await J.until(`[...document.querySelectorAll(".menu [role^=menuitem]")].some((x) => /Duplicate/.test(x.textContent))`, "Try again opens the menu", 8000);
      if (K.kept) assert.ok(String(await K.kept(J, a)).includes(K.word), "the words are still there");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

// A button that comes late, or one whose words change, moves the others away from under a press.
for (const [type, K] of Object.entries(KINDS)) test(`${type}: its buttons stay where they are when the rest of the page comes in, and the arrow by Comment has its menu at once`, { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type, title: "Bread week" }), LATE = lateFor(type);
    await K.make?.(J, a);
    let on = false; const held = [], pass = (m) => J.b.send("Fetch.continueRequest", { requestId: m.requestId }, J.S).catch(() => {});
    const off = J.b.on((e) => {
      if (e.method !== "Fetch.requestPaused" || e.sessionId !== J.S) return;
      if (!on && LATE.has(new URL(e.params.request.url).pathname.split("/").pop())) held.push(e.params); else pass(e.params);
    });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/*.js*" }] }, J.S);
    const bars = () => J.run(`Object.fromEntries([...document.querySelectorAll(".topbar button[id], .subbar button[id], .topbar a[id]")].filter((x) => x.offsetWidth).map((x) => [x.id, Math.round(x.getBoundingClientRect().left)]))`);
    try {
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!!document.body && !document.body.classList.contains("opening") && (${K.there})`, "it can be read while the rest is held back", 20000);
      await J.wait(400);
      const was = await bars(), arrow = await J.run(`["#comments-more", "#dx-comments-more", "#ds-comments-more"].find((x) => document.querySelector(x)?.offsetWidth) || ""`);
      assert.ok(held.length, "something is held back");
      const row = `[...document.querySelectorAll(".menu [role^=menuitem]")].find((x) => /all comments/.test(x.textContent))`, press = async () => { await J.click(`document.querySelector(${JSON.stringify(arrow)})`, "the arrow by Comment"); await J.until(`!!(${row})`, "its menu", 1500); };
      const later = ["design", "slides", "whiteboard"].includes(type);      // their list of comments is one of the later files
      if (arrow) { await press(); if (later) await J.click(row, "Show all comments"); else await J.key("Escape"); }
      on = true; held.splice(0).forEach(pass);
      if (later) { await J.until(`!!document.querySelector("#comments-panel")`, "the list opens once it can", 8000); await press(); await J.click(row, "and it closes"); }
      await J.until(`performance.getEntriesByType("resource").some((x) => x.name.includes("/agent-live.js") && x.responseEnd)`, "the last part is in", 9000);
      await J.wait(600);
      assert.deepEqual(await bars(), was);
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

test("a sheet's menus come before its charts, comments and the rest: they open while those are on their way, and what needs them follows", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "sheet", title: "Bread week" }), held = [];
    await J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Bread", "Sold"], ["Rye", 12], ["Spelt", 9]] }] });
    const off = J.b.on((e) => { if (e.method === "Fetch.requestPaused" && e.sessionId === J.S) held.push(e.params.requestId); });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/sheet-side.js*" }] }, J.S);
    try {
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!!document.body && !document.body.classList.contains("opening") && ${KINDS.sheet.there}`, "it can be read", 20000);
      const items = `[...document.querySelectorAll(".menu [role^=menuitem]")].map((x) => x.textContent.trim())`;
      await J.click(`document.querySelector("#more-btn")`, "the ··· button");
      await J.until(`${items}.some((x) => /^Export/.test(x)) && ${items}.some((x) => /^Print \\(Sheet ?1\\)/.test(x))`, "the ··· menu is all there");
      await J.key("Escape");
      await J.click(`document.querySelector(".sx-dock [data-a=chart]")`, "Chart");
      await J.until(`[...document.querySelectorAll(".sx-pop, .menu")].some((x) => /Column chart/.test(x.textContent))`, "the chart menu is there");
      await J.click(`[...document.querySelectorAll("button, [role^=menuitem]")].find((x) => x.offsetWidth && /^Column chart/.test(x.textContent.trim()))`, "Column chart");
      await J.toast(/One moment, this is still loading/, "a chart waits for its part, and it says so", 4000);
      assert.ok(held.length, "that part is still held back");
      await J.b.send("Fetch.disable", {}, J.S);
      await J.until(`!!document.querySelector(".sx-chart")`, "the chart comes with it", 8000);
      const at = await J.run(`(() => { const r = document.querySelector(".sx-grid canvas, .sx canvas, canvas").getBoundingClientRect(); return [r.left + 90, r.top + 60]; })()`);
      await J.clickAt(at, { button: "right" });
      await J.until(`${items}.some((x) => /^Comment/.test(x)) && ${items}.some((x) => /^Pivot table/.test(x))`, "and a cell's own menu has all its lines");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

test("⌥= pressed before its part is in: the sum comes with it, with what was typed meanwhile", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "sheet", title: "Bread week" }), held = [];
    await J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Bread", "Sold"], ["Rye", 12], ["Spelt", 9]] }] });
    const off = J.b.on((e) => { if (e.method === "Fetch.requestPaused" && e.sessionId === J.S) held.push(e.params.requestId); });
    const cells = async () => (await J.call(`/api/artifacts/${a.id}/sheet`)).sheets.s1.cells, go = (cell) => J.click(`document.querySelector(".sx-name")`, "the box with the cell's name").then(async () => { await J.key("meta+a"); await J.type(`${cell}\n`); await J.wait(80); });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/sheet-autosum.js*" }] }, J.S);
    try {
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!!document.body && !document.body.classList.contains("opening") && ${KINDS.sheet.there}`, "it can be read", 20000);
      const editor = `(() => { const t = document.querySelector(".sx-editor:not([hidden]) textarea"); return t && t.offsetWidth ? t.value : null; })()`;
      await go("B4");
      await J.key("alt+=");
      await J.toast(/One moment, this is still loading/, "it says so", 4000);
      assert.equal(await J.run(editor), null, "nothing in the cell yet");
      await J.type("+1\n");
      assert.ok(held.length, "its part is still held back");
      await J.b.send("Fetch.disable", {}, J.S);
      await J.server(async () => (await cells()).B4?.f, (f) => f === "=SUM(B2:B3)+1", "the sum, with what was typed after it");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

test("the app's files are others since the page was asked for, and what comes later is gone: a press offers the reload, not to try again", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Bread week" }), info = await J.call("/api/info");
    let viewer = info.viewer, asked = 0;
    const off = J.b.on((e) => {
      if (e.method !== "Fetch.requestPaused" || e.sessionId !== J.S) return;
      const { requestId, request } = e.params, p = new URL(request.url).pathname, name = p.split("/").pop();
      const send = p === "/api/info" ? ["Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify({ ...info, viewer })).toString("base64") }]
        : LATE.has(name) ? ["Fetch.fulfillRequest", { requestId, responseCode: 404, body: "" }] : ["Fetch.continueRequest", { requestId }];
      if (LATE.has(name)) asked++;
      J.b.send(...send, J.S).catch(() => {});
    });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/*.js*" }, { urlPattern: "*/api/info*" }] }, J.S);
    try {
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!!document.body && !document.body.classList.contains("opening") && !!document.querySelector(".doc-editor .blk")`, "it can be read", 20000);
      await J.click(`document.querySelector("#more-btn")`, "the ··· button");
      await J.toast(/couldn't be loaded/, "the same version: it offers to try again", 10000);
      viewer = "another";
      await J.click(`document.querySelector("#more-btn")`, "the ··· button again");
      await J.toast(/OpenRender was updated while this page was open/, "another version: it says so", 10000);
      assert.ok(await J.run(`[...document.querySelectorAll(".toast button")].some((b) => b.textContent === "Reload")`), "and offers the reload");
      assert.ok(asked > 1);
      await J.run(`(window.__jErr || []).splice(0)`);      // (the kit wants a page without errors: these were made here)
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

test("a sheet's small picture waits for its chart: the page says it is ready once that is drawn, however late the part comes", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "sheet", title: "Bread week" });
    const r = await J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Bread", "Sold"], ["Rye", 12], ["Spelt", 9]] }, { op: "chart.add", type: "bar", range: "A1:B3", at: "D2" }] });
    assert.ok(!r.error, r.error);
    let failed = 0;
    const off = J.b.on((e) => {
      if (e.method !== "Fetch.requestPaused" || e.sessionId !== J.S) return;
      const { requestId } = e.params;
      // it fails twice, then takes its time
      if (failed < 2) { failed++; J.b.send("Fetch.failRequest", { requestId, errorReason: "ConnectionReset" }, J.S).catch(() => {}); } else setTimeout(() => J.b.send("Fetch.continueRequest", { requestId }, J.S).catch(() => {}), 1200);
    });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/sheet-parts.js*" }] }, J.S);
    const seen = await J.b.send("Page.addScriptToEvaluateOnNewDocument", { source: `new MutationObserver((_, o) => { if (document.body?.dataset.ready === "1") { window.__charts = document.querySelectorAll(".sx-chart-svg svg").length; o.disconnect(); } }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-ready"] });` }, J.S);
    try {
      J.b.send("Page.navigate", { url: new URL(`${a.url}?embed=1&plain=1`, J.s.url).href }, J.S).catch(() => {});
      await J.until(`document.body?.dataset.ready === "1"`, "it says it is ready", 15000);
      assert.equal(await J.run("window.__charts"), 1, "with its chart drawn");
      assert.equal(failed, 2);
      await J.run(`(window.__jErr || []).splice(0)`);      // (the kit wants a page without errors: these were made here)
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); await J.b.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: seen.identifier }, J.S); }
  });
});
