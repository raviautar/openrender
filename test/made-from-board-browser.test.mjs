// A design an agent makes from the whiteboard he is on (lib/http.mjs POST /api/artifacts from, viewer/tabs.js, viewer/
// together.js): the whiteboard's page says so with a link that stays until he opens it, and its Related list has it.
// An agent names it as made_from; else the MCP passes the whiteboard the connection worked on last (mcp/tools.mjs
// create_artifact fromGuess), and the server says so only once the new render holds what that whiteboard is about. Needs Chrome; OPENRENDER_TEST_BROWSER=0 skips the page.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";
import { makeTools } from "../mcp/tools.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

test("create_artifact passes the whiteboard worked on last as a guess, or made_from; nothing after another render", async () => {
  const sent = [];
  const client = { call: async (m, p, body) => { if (m === "POST" && p.split("?")[0] === "/api/artifacts") { sent.push(body); return { id: "new1", type: body.type, title: "x" }; } return { type: "whiteboard", id: "wb1", pages: [], items: [] }; } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Claude" });
  await T.call("get_whiteboard", { id: "wb1" }).catch((e) => assert.fail(`get_whiteboard: ${e.message}`));
  await T.call("create_artifact", { type: "design", title: "Sign-up" });
  await T.call("get_artifact", { id: "other" }).catch(() => {});
  await T.call("create_artifact", { type: "design", title: "Other" });
  await T.call("create_artifact", { type: "doc", title: "Notes", made_from: "wb2" });
  assert.deepEqual(sent.map((b) => [b.from ?? null, b.fromGuess ?? null]), [[null, "wb1"], [null, null], ["wb2", null]]);
});

test("a guessed whiteboard: made from it once the design holds what it is about, never when it has nothing to do with it", async () => {
  const s = await startServer({ watch: false, browser: null });
  try {
    const call = async (m, p, body) => { const r = await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); return r.json(); };
    const wb = await call("POST", "/api/artifacts", { type: "whiteboard", title: "Garden planner" });
    await call("POST", `/api/artifacts/${wb.id}/board/ops`, { ops: ["Pick seeds by season", "Watering reminders", "Harvest calendar", "Neighbour swaps"].map((text, i) => ({ op: "item.add", id: `n${i}`, item: { kind: "sticky", page: "p1", x: i * 220, y: 0, w: 180, h: 180, text } })) });
    const page = (words) => `<!doctype html><html><body><h1>${words}</h1></body></html>`;
    const related = async () => (await call("GET", `/api/artifacts/${wb.id}/related`)).made.map((a) => a.title);
    // made right after, about something else: never said made from it
    const other = await call("POST", "/api/artifacts", { type: "design", title: "Invoice tool", fromGuess: wb.id });
    await call("POST", `/api/artifacts/${other.id}/canvas/ops`, { ops: [{ op: "board.add", file: "a.dc.html", entry: { x: 0, y: 0, w: 390, h: 400, title: "Invoices" }, html: page("Send invoices and track payments") }] });
    // about what the whiteboard holds: said made from it once its boards say so
    const it = await call("POST", "/api/artifacts", { type: "design", title: "Planner app", fromGuess: wb.id });
    await wait(600);
    assert.equal((await call("GET", `/api/artifacts/${it.id}`)).origin ?? null, null, "nothing said while it is empty");
    await call("POST", `/api/artifacts/${it.id}/canvas/ops`, { ops: [{ op: "board.add", file: "h.dc.html", entry: { x: 0, y: 0, w: 390, h: 400, title: "Home" }, html: page("Seeds for this season, watering reminders and your harvest calendar") }] });
    let made = [];
    for (let i = 0; i < 30 && !made.includes("Planner app"); i++) { await wait(100); made = await related(); }
    assert.deepEqual(made, ["Planner app"]);
    assert.equal((await call("GET", `/api/artifacts/${it.id}`)).origin?.duplicatedFrom, wb.id);
    assert.equal((await call("GET", `/api/artifacts/${other.id}`)).origin ?? null, null);
  } finally { await s.stop(); }
});

test("a design made from the whiteboard he is on: said there with its link, and under Related", { skip, timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-madefrom-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const agent = { "x-openrender-session": "sboardmade01", "x-openrender-agent": "Claude" };
  const make = async (body, headers = agent) => (await fetch(`${s.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) })).json();
  try {
    const wb = await make({ type: "whiteboard", title: "Sign-up flow" }, {});
    const { sessionId } = await b.page(1440, 900);
    const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
    const until = async (expression, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(100)) { const v = await run(expression); if (v) return v; } return run(expression); };
    await b.load(sessionId, `${s.url}/a/${wb.id}`, { settle: 300 });
    await until(`document.readyState === "complete"`);
    await wait(800);       // its first look at what agents made
    assert.equal(await run(`!!document.querySelector("#together-btn")`), false);
    // something else an agent makes is said as being made; what it makes from this whiteboard as made from it
    const other = await make({ type: "doc", title: "Packing list" }, { ...agent, "x-openrender-session": "sotherjob001" });
    await until(`document.querySelector(".made-line")`);
    const d = await make({ type: "design", title: "Sign-up screens", from: wb.id });
    assert.equal(d.origin?.duplicatedFrom, wb.id);
    const line = await until(`[...document.querySelectorAll(".made-line")].map((e) => e.textContent.replace(/\\s+/g, " ").trim()).find((t) => /from this/.test(t))`);
    assert.equal(line, "Claude made “Sign-up screens” from this whiteboard Open");
    assert.ok(await run(`[...document.querySelectorAll(".made-line")].some((e) => /is making “Packing list”/.test(e.textContent))`), "another job is said as before");
    // Related has it, without a reload
    assert.equal(await until(`document.querySelector("#together-btn")?.getAttribute("aria-label")`), "Related: 1 render");
    const rel = await (await fetch(`${s.url}/api/artifacts/${wb.id}/related`)).json();
    assert.deepEqual(rel.made.map((a) => a.id), [d.id]);
    assert.ok(!rel.made.some((a) => a.id === other.id));
    // the other job's line goes after 30 s; this one stays until he opens it (its own time pushed past, as if long gone)
    await run(`(() => { const t = Date.now; Date.now = () => t() + 120000; })()`);
    await wait(1200);
    assert.deepEqual(await run(`[...document.querySelectorAll(".made-line")].map((e) => /from this/.test(e.textContent))`), [true]);
    // its Open goes there
    await run(`[...document.querySelectorAll(".made-line")].find((e) => /from this/.test(e.textContent)).querySelector(".made-open").click()`);
    assert.equal(await until(`location.pathname === "/a/${d.id}" && location.pathname`), `/a/${d.id}`);
    // made from nothing that is here: made all the same, from nothing
    const lone = await make({ type: "design", title: "Loose", from: "nosuchthing1" });
    assert.ok(lone.id && !lone.origin);
  } finally {
    b.close();
    await wait(800);
    fs.rmSync(dir, { recursive: true, force: true });
    await s.stop();
  }
});
