// For the dashboards' keyboard and screen reader tests: the frame with all that runs in it, the focus as a browser keeps
// it, and what a screen reader gets of an element.
import fs from "node:fs";
import path from "node:path";
import { makeWindow } from "./fake-dom.mjs";
import { ROOT } from "./helpers.mjs";
import { frameScript } from "../viewer/dash-page.js";

const file = (f) => fs.readFileSync(path.join(ROOT, "viewer", f), "utf8");
// The runtime as the app page puts it in the frame: what is said of a chart, the runtime, the keyboard and the words.
export const FRAME = frameScript(file("chart-say.js"), process.env.DASH_RUNTIME ? fs.readFileSync(process.env.DASH_RUNTIME, "utf8") : file("dash-runtime.js"), file("dash-read.js"), file("dash-trace.js"));
export function loadFrame(dom) { dom.load(path.join(ROOT, "viewer", "dash-d3.js")); dom.run(FRAME, "dash-frame.js"); return dom; }
// (keys.js is a page's module: it wants one while it loads)
let KEYS = null;
export async function keysOf() {
  if (KEYS) return KEYS;
  const mine = typeof document === "undefined";
  if (mine) Object.assign(globalThis, { document: makeWindow().document, localStorage: { getItem: () => null, setItem() {} } });
  const { keyList, readKey } = await import("../viewer/keys.js");
  if (mine) { delete globalThis.document; delete globalThis.localStorage; }
  return (KEYS = { mac: true, list: keyList("data").flatMap(([, rows]) => rows.map(([id, , ...keys]) => [id, ...keys.map(readKey)])) });
}

export const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));
export const ok = (rows, columns) => ({ status: "ok", rows, columns: columns || Object.keys(rows[0] || {}) });

// The focus on one element, and on nothing (the body) when that one goes.
export function withFocus(doc) {
  const P = Object.getPrototypeOf(doc.createElement("div"));
  let on = null;
  Object.defineProperty(doc, "activeElement", { configurable: true, get: () => (on && on.isConnected ? on : doc.body), set: (v) => { on = v; } });
  P.focus = function () { const d = this.ownerDocument; if (d.activeElement === this) return; d.activeElement = this; this.dispatchEvent({ type: "focusin", bubbles: true, target: this }); this.dispatchEvent({ type: "focus", target: this }); };
  P.blur = function () { if (this.ownerDocument.activeElement === this) this.ownerDocument.activeElement = null; };
  return doc;
}

// A dashboard in its frame: html with its scripts in it. send(results), settled(): until it says nothing more.
export async function openFrame(html, { datasets = ["sales"], params = {}, vals = {}, files = {}, ...more } = {}) {
  const body = html.replace(/<script[\s\S]*?<\/script>|<style>[\s\S]*?<\/style>|<meta[^>]*>/g, "");
  const titles = Array.isArray(datasets) ? Object.fromEntries(datasets.map((k) => [k, k[0].toUpperCase() + k.slice(1)])) : datasets;
  const dom = makeWindow({ html: body, init: { datasets: Object.fromEntries(Object.entries(titles).map(([k, title]) => [k, { title }])), defaults: params, params: vals, user: "you", theme: "light", mode: "select", scripts: [], keys: await keysOf(), ...more } });
  const doc = withFocus(dom.document);
  dom.win.scrollTo = (x, y) => { dom.win.scrollY = y; };
  loadFrame(dom);
  for (const [, src, text] of html.matchAll(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g)) dom.run(src ? files[src] : text);
  await tick();
  const f = {
    dom, doc, $: (s) => doc.querySelector(s), all: (s) => doc.querySelectorAll(s), posted: (t) => dom.posted.filter((m) => m.t === t),
    async settled(from = dom.posted.length, what = "report") { for (const end = Date.now() + 8000; Date.now() < end && !dom.posted.slice(from).some((m) => m.t === what);) await tick(); await tick(30); },
    async send(results) { const n = dom.posted.length; dom.win.send({ t: "data", results }); dom.win.send({ t: "report" }); await f.settled(n); },
    async post(m) { dom.win.send(m); await tick(5); },
    hints: () => f.posted("report").at(-1)?.check.hints || [], check: () => f.posted("report").at(-1)?.check,
    said: () => f.posted("settled").map((m) => m.text),
    run: (code) => dom.run(code),
  };
  return f;
}

export const theirs = (el) => el.getAttribute("data-oa-own") == null;
// what is heard on an element: its name, its description
export const hear = (el) => [el.getAttribute("aria-label"), el.getAttribute("aria-description")].filter(Boolean).join(" | ");
// Tab through the frame: its stops in the order of the page, each as it is heard (a field by its name or words)
export const stops = (f) => f.all('#dash-root a[href], #dash-root button, #dash-root input, #dash-root select, #dash-root textarea, #dash-root [tabindex="0"]').map((el) => (el.getAttribute("tabindex") === "0" ? hear(el) : `${el.localName} ${el.getAttribute("aria-label") || el.textContent}`));
