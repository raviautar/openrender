// The dashboard's page (viewer/dash.js) on the fake DOM with its frames running the real runtime (viewer/dash-runtime.js),
// against a server a test started: useServer(S) first, then openPage({a: {id}}). net.fault makes a request go wrong.
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";
import { loadFrame, withFocus } from "./dash-ears.mjs";
import { menu as titleMenu } from "./title-menu.mjs";

let S;
export const useServer = (s) => { S = s; };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`never: ${what}`);
    await sleep(15);
  }
}

export const realFetch = globalThis.fetch;
const later = globalThis.setTimeout;
export const net = { fault: null, seen: [] };
export const api = async (method, p, body) => {
  const res = await realFetch(S.url + p, { method, headers: body != null ? { "content-type": "application/json" } : {}, body: body == null ? undefined : JSON.stringify(body) });
  const t = await res.text();
  let data; try { data = JSON.parse(t); } catch { data = t; }
  if (!res.ok) throw Object.assign(new Error(data?.error || t), { status: res.status });
  return data;
};

// ---------- a browser for one page

const open = [];
export const closePages = () => { net.fault = null; net.seen.length = 0; for (const p of open.splice(0)) p.close(); };
const put = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
function fill(P) {
  P.insertAdjacentHTML = function (where, markup) {
    const t = this.ownerDocument.createElement("div");
    t.innerHTML = markup;
    const at = where === "afterbegin" ? this.firstChild : where === "afterend" ? this.nextSibling : where === "beforebegin" ? this : null;
    const to = where === "afterbegin" || where === "beforeend" ? this : this.parentNode;
    for (const n of [...t.childNodes]) to.insertBefore(n, at);
  };
  P.click = function () { this.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} }); };
  P.prepend = function (c) { this.insertBefore(c, this.firstChild); };
  P.animate = () => ({ finished: Promise.resolve(), cancel() {} });
  P.showModal = function () { this.open = true; };
  P.close = function () { this.dispatchEvent({ type: "close" }); };
  for (const k of ["title", "type", "disabled", "href"]) if (!(k in P)) Object.defineProperty(P, k, { get() { return this.getAttribute(k); }, set(v) { this.setAttribute(k, v); } });
}
// live: the server's events reach the page. Without them it reads again when told to (page.poll()).
// kept: what the browser kept from before (localStorage).
export async function openPage(d, { live = true, kept = new Map(), hosted = false } = {}) {
  const doc = makeWindow().document;
  const P = Object.getPrototypeOf(doc.createElement("div"));
  fill(P);
  const heard = new Map(), clip = [];
  const A = await api("GET", `/api/artifacts/${d.a.id}`);
  for (const [k, v] of Object.entries({
    document: doc, window: globalThis, innerWidth: 1200, innerHeight: 800, location: new URL(`${S.url}/a/${A.id}`), history: { replaceState() {} },
    localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k), key: (i) => [...kept.keys()][i] ?? null, get length() { return kept.size; } },
    matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} disconnect() {} },
    navigator: { platform: "MacIntel", userAgent: "node", clipboard: { writeText: async (t) => { clip.push(t); } } },
    addEventListener: (t, f) => heard.set(t, [...(heard.get(t) || []), f]), removeEventListener: () => {}, dispatchEvent: () => {},
    // the page asks for its own files beside itself: here that is a file on disk, which fetch doesn't open
    fetch: async (u, o = {}) => {
      // the page's own library files, asked for beside the module: this copy's, over the server
      const own = /^file:.*\/viewer\/([\w-]+\.js)$/.exec(String(u)); if (own) u = `/viewer/${own[1]}`;
      const p = String(u), m = o.method || "GET", body = typeof o.body === "string" ? o.body : "";
      net.seen.push({ m, p, body });
      const f = await net.fault?.(m, p, body);
      if (f === "offline") throw new TypeError("Failed to fetch");
      // no answer ever: it ends when the page's own time limit is up, which a test doesn't wait for
      if (f === "hang") return new Promise((_, no) => { if (o.signal) later(() => no(new DOMException("timed out", "TimeoutError")), 50); });
      if (f === "lost") { await realFetch(p.startsWith("/") ? S.url + p : p, { ...o, signal: undefined }); throw new TypeError("Failed to fetch"); }
      if (f) return new Response(JSON.stringify(f.body), { status: f.status, headers: { "content-type": "application/json" } });
      return realFetch(p.startsWith("/") ? S.url + p : p, o);
    },
  })) put(k, v);
  doc.visibilityState = "visible";
  doc.activeElement = doc.body;
  doc.dispatchEvent = () => {};
  doc.body.innerHTML = '<div class="subbar"><div class="left"></div><div class="right"></div></div><button id="more-btn"></button><div id="toolbar"></div><div id="title-input"></div>';
  Object.defineProperty(P, "srcdoc", { configurable: true, set(markup) {
    const el = this, win = { postMessage: (m) => { const c = JSON.parse(JSON.stringify(m)); setTimeout(() => el.frame?.win.send(c), 1); } };
    el.contentWindow = win;
    el.markup = markup;
    const t = setTimeout(() => {
      if (!el.isConnected) return;
      const init = JSON.parse(/window\.__DASH=(.*);<\/script>/.exec(markup)[1]), scripts = [];
      const body = markup.split('<div id="dash-root">').at(-1).replace(/<\/div>\s*<\/body>\s*<\/html>\s*$/, "")
        .replace(/(<script[^>]*data-oa-n="\d+"[^>]*>)([\s\S]*?)<\/script>/g, (_, tag, code) => { scripts.push(code); return `${tag}${code.replace(/</g, "&lt;")}</script>`; });
      const w = makeWindow({ html: body, init });
      w.win.parent.postMessage = (m) => { const c = JSON.parse(JSON.stringify(m)); setTimeout(() => { if (el.isConnected) for (const f of heard.get("message") || []) f({ data: c, source: win }); }, 1); };
      el.frame = w;
      withFocus(w.document);
      loadFrame(w);
      for (const s of scripts) { try { w.run(s); } catch (e) { w.win.fire("error", { error: e, message: e.message, lineno: 0 }); } }
    }, 20);
    t.unref?.();
  } });
  const slow = setInterval, timers = [];
  put("setTimeout", (f, ms, ...a) => { const t = later(f, ms, ...a); if (ms > 5000) t.unref?.(); return t; });
  put("setInterval", (f, ms) => { const t = slow(f, ms); t.unref?.(); timers.push(t); return t; });
  const threads = { state: { user: { name: "You" } }, list: [], comments() { return this.list; }, thread() { return null; }, subscribe(f) { this.heard = f; }, load: async () => {} };
  const page = await (await import("../viewer/dash.js")).startDash(A, { threads, onPanel() {}, hosted: () => hosted, chat: () => null });
  put("setInterval", slow);
  const ctrl = new AbortController();
  if (live) {
    const res = await realFetch(`${S.url}/api/events`, { signal: ctrl.signal });
    (async () => {
      let buf = "";
      try {
        for await (const c of res.body) {
          buf += Buffer.from(c).toString();
          for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
            const line = buf.slice(0, i).split("\n").find((l) => l.startsWith("data: "));
            const e = line ? JSON.parse(line.slice(6)) : null;
            if (e?.id === A.id && e.type === "changed" && e.path !== "artifact.json") page.onChange(e.path, e);
          }
        }
      } catch {}
    })();
  }
  const st = page._state;
  const p = {
    page, st, doc, A, clip, st_fresh: () => page._fresh.look(), threads, fire: (t, e = {}) => { for (const f of heard.get(t) || []) f(e); },
    close: () => { ctrl.abort(); timers.forEach(clearInterval); doc.body.innerHTML = ""; },
    q: (s) => doc.querySelector(s), all: (s) => doc.querySelectorAll(s),
    text: (s, f = st.frame) => f?.el.frame?.document.querySelector(s)?.textContent,
    el: (s, f = st.frame) => f?.el.frame?.document.querySelector(s),
    run: (code, f = st.frame) => f.el.frame.run(code),
    toasts: () => doc.querySelectorAll(".toast").map((t) => t.textContent),
    settled: () => until(() => st.frame?.ready && !st.next && st.frame.el.frame, "the page is up"),
    pencil: async () => { if (st.tool !== "pencil") doc.querySelector('[data-tool="pencil"]').click(); await sleep(15); },
    // words typed into an element, as the browser tells the runtime; sent: without the half second it waits
    type: async (sel, words, { sent = true } = {}) => {
      const w = st.frame.el.frame, e = w.document.querySelector(sel);
      if (typeof words === "function") words(e); else e.textContent = words;
      for (const f of w.document._listeners.get("input")) f({ target: e });
      if (sent) { for (const f of w.document._listeners.get("focusout")) f({ target: e }); await sleep(10); }
    },
    saved: () => until(async () => { await sleep(30); return !net.busy && st.unsaved == null; }, "saved"),
    poll: async () => { Object.assign(A, await api("GET", `/api/artifacts/${A.id}`)); await page.refreshIfChanged(); },
    change: (el, value) => { el.value = value; el.dispatchEvent({ type: "change" }); },
    input: (el, value) => { el.value = value; el.dispatchEvent({ type: "input" }); },
    menu: async (label) => { page.moreMenu(doc.querySelector("#more-btn"), await titleMenu()); await sleep(5); doc.querySelectorAll("button").find((b) => b.textContent.includes(label)).click(); await sleep(30); },
    answer: async (label) => { const b = await until(() => doc.querySelectorAll("dialog.oa-dialog button").find((x) => x.textContent === label && !x.closest(".dx-edit")), `the question with ${label}`); b.value = b.getAttribute("value"); b.click(); },
  };
  open.push(p);
  await p.settled();
  return p;
}
