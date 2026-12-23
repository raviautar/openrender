// The home page's own code run against a real server in the small fake page (no browser), at / or /trash.
// One page per test file: home.js reads where it is once, as it loads.

import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";

export function ev(type, more = {}) { return { type, bubbles: true, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.bubbles = false; }, ...more }; }
export const until = async (fn, what) => { for (let i = 0; i < 150; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 20)); } assert.fail(`waited for ${what}`); };
export const button = (root, words) => root.querySelectorAll("button").find((b) => b.textContent.trim().startsWith(words));

// seed(call) makes what the page starts with, before it loads.
export async function openHome(where = "/", seed = async () => {}) {
  const { document } = makeWindow();
  const realFetch = fetch, kept = new Map(), W = { es: [], gone: [] };
  const S = await startServer({ watch: false });
  const call = async (method, p, body) => (await realFetch(S.url + p, { method, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined })).json();
  W.made = await seed(call);
  const html = fs.readFileSync(path.join(ROOT, "viewer", "home.html"), "utf8");
  document.body.innerHTML = /<body>([\s\S]*?)<script src/.exec(html)[1];
  const proto = Object.getPrototypeOf(document.body);
  proto.showModal = function () { this.setAttribute("open", ""); };
  proto.select = function () {};
  proto.close = function () { if (!this.hasAttribute("open")) return; this.removeAttribute("open"); this.dispatchEvent({ type: "close" }); };
  Object.defineProperty(document, "activeElement", { get: () => document.body, configurable: true });
  const url = new URL(where, S.url);
  const go = (_s, _t, to) => { url.href = new URL(to, url).href; };
  Object.defineProperty(url, "replace", { value: (u) => W.gone.push(u) });
  const location = new Proxy(url, { get: (t, k) => { const v = Reflect.get(t, k, t); return typeof v === "function" ? v.bind(t) : v; }, set: (t, k, v) => { if (k === "href") W.gone.push(v); else t[k] = v; return true; } });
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
  await import("../viewer/home.js");
  const $ = (s) => document.querySelector(s), $$ = (s) => document.querySelectorAll(s);
  const click = (el, more = {}) => { assert.ok(el, "there is something to click"); const e = ev("click", more); el.dispatchEvent(e); return e; };
  const titles = () => $$("#results .card-title, #results .row-title").map((x) => x.textContent);
  return { S, W, document, $, $$, click, call, titles, location, stop: () => S.stop() };
}
