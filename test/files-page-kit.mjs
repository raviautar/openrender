// What the tests of a render's files share: a page and a frame without a browser (viewer/render-host.js outside,
// viewer/render-bridge.js inside, joined by copied messages), dialogs that can be pressed, pictures that can be drawn,
// and a stand-in server that answers /runtime and /runtime/files as lib/runtime-files.mjs does.

import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";

export const MB = 1024 * 1024;
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));
export async function until(fn, ms = 4000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`waited too long for ${fn}`); await wait(5); } }
export const code = (p) => p.then((v) => ({ got: v }), (e) => e.code);
export const words = (p) => p.then(() => "(no error)", (e) => e.message);

// A toast's long stay doesn't keep the test running.
const timeout = setTimeout;
globalThis.setTimeout = (f, ms, ...a) => { const t = timeout(f, ms, ...a); if (ms > 4000) t.unref(); return t; };

// ---------- the page

const listeners = new Map();
const { document } = makeWindow();
export const page = {
  document, dialogs: [], toasts: () => document.querySelectorAll(".toast").map((t) => t.textContent),
  reply: null,                         // (dialog) -> the value of the button to press, or null to leave it open
  fire: (type, e = {}) => { for (const f of [...(listeners.get(type) || [])]) f(e); return e; },
};
const win = {
  addEventListener: (t, f) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(f); },
  removeEventListener: (t, f) => listeners.get(t)?.delete(f),
};
win.top = win;
export const press = (el, isTrusted = true) => el.dispatchEvent({ type: "click", bubbles: true, isTrusted, target: el, preventDefault() {} });
const create = document.createElement.bind(document);
document.createElement = (tag) => {
  const el = create(tag);
  if (tag === "dialog") {
    el.close = () => { if (!el.open) return; el.open = false; el.dispatchEvent({ type: "close" }); };
    el.showModal = () => {
      el.open = true;
      page.dialogs.push(el);
      const v = page.reply?.(el);
      if (v && el.querySelector(`[value="${v}"]`)) setTimeout(() => press(el.querySelector(`[value="${v}"]`)), v === "no" ? 0 : 750);
    };
  }
  if (tag === "canvas") {
    el.getContext = () => ({ fillRect() {}, drawImage() {} });
    el.toBlob = (fn, type) => fn(new Blob([`small ${el.width}x${el.height}`], { type }));
  }
  el.focus = () => { document.activeElement = el; };
  return el;
};
export const drawn = [];
Object.assign(globalThis, {
  document, window: win, addEventListener: win.addEventListener, removeEventListener: win.removeEventListener,
  location: { hash: "", origin: "http://localhost", pathname: "/a/x" }, innerWidth: 1200, innerHeight: 800,
  localStorage: (() => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; })(),
  // A picture here is the text "PIC 4000x3000".
  createImageBitmap: async (blob) => {
    const m = /^PIC (\d+)x(\d+)/.exec(await blob.slice(0, 40).text());
    if (!m) throw new Error("not a picture");
    drawn.push(blob);
    return { width: Number(m[1]), height: Number(m[2]), close() {} };
  },
});

// ---------- the server

let nth = 0;
export class FakeServer {
  constructor(id) { Object.assign(this, { id, hash: "h1", allowed: true, visitor: false, files: new Map(), cleared: [], log: [], up: 0, most: 0, small: 0, mostSmall: 0, busy: 0, hold: null, slow: 0, limit: 1e9, asks: 0 }); }
  seen(method, re) { return this.log.filter(([m, u]) => m === method && re.test(u)); }
  // A file that is there already.
  put(name, { shared = false, by = "you", type = "text/plain", size = null, text = "x", preview = null, canDelete = true, at = "2026-05-04T10:00:00.000Z", byName = by === "visitor" ? null : by === "agent" ? "Claude" : "You" } = {}) {
    const id = `f${String(++nth).padStart(15, "0")}`;
    const picture = /^image\/(?!svg)/.test(type);
    this.files.set(id, { entry: { id, name, type, size: size ?? new Blob([text]).size, at, shared, by, canDelete, picture }, blob: new Blob([text]), preview, byName });
    return id;
  }
  bytes() { return [...this.files.values()].reduce((n, f) => n + f.entry.size, 0); }
  answer(status, body) { return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } }); }
  no(status, code, error) { return this.answer(status, { code, error }); }
  may(q) {
    if (q.get("hash") !== this.hash) return this.no(409, "changed", "The render changed. Reload it and try again.");
    if (this.allowed) return null;
    return this.visitor ? this.no(403, "not_here", "The owner hasn't let this render keep files yet.") : this.no(403, "ask_files", "The person hasn't let this render keep files. Ask with files.list({ask: true}) from a click.");
  }
  overview() {
    const sum = (shared) => { const l = [...this.files.values()].filter((f) => f.entry.shared === shared); return { files: l.length, bytes: l.reduce((n, f) => n + f.entry.size, 0) }; };
    return { code: { hash: this.hash }, claude: false, servers: [], storage: { personal: { keys: 0, bytes: 0 }, shared: { keys: 0, bytes: 0 } }, files: { allowed: this.allowed, personal: sum(false), shared: sum(true), visitors: { files: 0, bytes: 0 }, limit: 1e9 } };
  }
  async route(method, url, body, headers = {}) {
    const u = new URL(url, "http://x"), q = u.searchParams, p = u.pathname.replace(`/api/artifacts/${this.id}/runtime`, "");
    this.log.push([method, url, body]);
    if (this.away > 0 && method === "POST" && /^\/files/.test(p)) { this.away--; throw new Error("no answer"); }
    if (this.deleted && method === "POST" && /^\/files/.test(p)) return this.answer(404, { error: `no artifact ${this.id}`, gone: true });
    if (p === "" && method === "GET") return this.answer(200, this.overview());
    if (p === "/ask") { this.asks++; return this.answer(200, this.allowed ? { allowed: true } : { allowed: false, ask: "t", what: "files", author: { kind: "agent", name: "Claude" }, kept: { files: this.files.size, bytes: this.bytes() } }); }
    if (p === "/allow") { this.allowed = method === "POST"; return this.answer(200, method === "POST" ? { allowed: true } : this.overview()); }
    if (p === "/claude") { const t = JSON.stringify(this.claude?.(JSON.parse(body)) || { done: true, text: "Hello" }); return new Response(`${t}\n`); }
    if (p === "/storage") return this.storage(method, q, body && JSON.parse(body));
    const m = /^\/files(?:\/([^/]+)(\/preview)?)?$/.exec(p);
    if (!m) throw new Error(`the page asked for ${method} ${url}`);
    const forPage = !q.has("hash"), f = m[1] && this.files.get(m[1]), gone = () => this.no(404, "no_file", "That file isn't here, or isn't yours to open.");
    if (!m[1] && method === "GET") {
      if (forPage) {
        const list = [...this.files.values()].reverse().map((x) => ({ ...x.entry, scope: x.entry.shared ? "shared" : "personal", byName: x.byName }));
        return this.answer(200, { files: list, visitors: { files: 0, bytes: 0 }, total: { files: list.length, bytes: this.bytes() }, limits: { file: 20 * MB, svg: 2 * MB, files: 5000, bytes: 1024 * MB }, free: 11 * 1024 * MB, cleared: this.cleared });
      }
      const shared = q.get("scope") === "shared", all = [...this.files.values()].filter((x) => x.entry.shared === shared).map((x) => x.entry).reverse();
      const access = q.get("hash") !== this.hash ? "no" : this.allowed ? "yes" : this.visitor ? "no" : "ask";
      return this.answer(200, { files: access === "yes" ? all : [], shared, access, kept: all.length, used: this.bytes(), room: this.limit - this.bytes() });
    }
    if (!m[1] && method === "POST") {
      if (this.busy > 0) { this.busy--; return this.no(429, "busy", "This render is already taking in several files."); }
      const bad = this.may(q);
      if (bad) return bad;
      this.most = Math.max(this.most, ++this.up);
      try {
        if (this.hold) await this.hold;
        if (this.slow) await wait(this.slow);
        if (!this.allowed) return this.no(403, "ask_files", "The person hasn't allowed this render to keep files.");
        if (this.bytes() + body.size > this.limit) return this.no(413, "full", "This render keeps 1 GB of files, as much as it can. Delete some first.");
        const text = await body.text(), name = q.get("name"), shared = q.get("scope") === "shared";
        const same = [...this.files.values()].find((x) => x.entry.name === name && x.entry.shared === shared && x.text === text);
        if (same) return this.answer(200, { ...same.entry, already: true });
        const id = this.put(name, { shared, text, type: /^PIC/.test(text) ? "image/jpeg" : /\.csv$/i.test(name) ? "text/csv" : "text/plain" });
        this.files.get(id).text = text;
        return this.answer(201, this.files.get(id).entry);
      } finally { this.up--; }
    }
    if (!m[1] && method === "PUT") {
      const { restore, set } = JSON.parse(body), i = set ? this.cleared.findIndex((c) => c.set === set) : 0;
      if (!restore || i < 0 || !this.cleared.length) return gone();
      const [c] = this.cleared.splice(i, 1);
      return this.answer(200, { back: c.files });
    }
    if (!m[1] && method === "DELETE") {
      if (q.get("cleared")) { this.cleared = this.cleared.filter((c) => c.set !== q.get("cleared")); return this.answer(200, { cleared: 1, bytes: 1 }); }
      const n = this.files.size, newest = [...this.files.keys()].at(-1) || "";
      if (q.has("seen") && q.get("seen") !== `${n}.${newest}`) return this.no(409, "changed", "The files changed while you were looking. Nothing was deleted.");
      this.files.clear();
      return this.answer(200, { cleared: n, bytes: 1 });
    }
    if (!forPage) { const bad = this.may(q); if (bad) return bad; }
    this.mostSmall = Math.max(this.mostSmall, ++this.small);
    try {
      if (this.slow) await wait(this.slow);
      if (!f) return gone();
      if (m[2] && method === "GET") return f.preview ? new Response(f.preview, { headers: { "content-type": "image/jpeg" } }) : this.no(404, "no_preview", "There is no preview.");
      if (m[2] && method === "PUT") { f.preview = body; return this.answer(204); }
      if (method === "GET") return new Response(f.blob, { headers: { "content-type": "application/octet-stream", "x-openrender-type": f.entry.type, "content-disposition": `attachment; filename="file"; filename*=UTF-8''${encodeURIComponent(f.entry.name)}` } });
      if (method === "DELETE") {
        if (!f.entry.canDelete) return this.no(403, "not_allowed", "Only the person who added it can delete it.");
        this.files.delete(m[1]);
        return this.answer(200, { id: m[1], deleted: true });
      }
    } finally { this.small--; }
    throw new Error(`the page asked for ${method} ${url}`);
  }
  store = new Map();
  storage(method, q, b) {
    const k = `${b?.scope || q.get("scope")} ${b?.key || q.get("key")}`, shared = k.startsWith("shared"), key = b?.key || q.get("key");
    if (method === "PUT") { this.store.set(k, b.value); return this.answer(200, { key, shared }); }
    if (method === "DELETE") { this.store.delete(k); return this.answer(200, { key, shared }); }
    return this.store.has(k) ? this.answer(200, { key, value: this.store.get(k), shared }) : this.no(404, "no_key", `Nothing is saved under ${key}.`);
  }
}
let server = null;
export function useServer(s) { server = s; page.dialogs.length = 0; drawn.length = 0; page.reply = () => "yes"; for (const t of document.querySelectorAll(".toast")) t.remove(); return s; }
globalThis.fetch = async (u, o = {}) => {
  if (o.signal?.aborted) throw new DOMException("x", "AbortError");
  const stop = new Promise((_, no) => o.signal?.addEventListener("abort", () => no(new DOMException("x", "AbortError"))));
  return Promise.race([server.route(o.method || "GET", u, o.body, o.headers), stop]);
};
globalThis.XMLHttpRequest = class {
  upload = {}; status = 0; responseText = "";
  open(method, url) { Object.assign(this, { method, url }); }
  setRequestHeader() {}
  abort() { if (this.over) return; this.over = true; this.status = 0; server.aborted = (server.aborted || 0) + 1; this.onabort?.(); }
  async send(body) {
    await wait(0);
    for (let i = 1; i <= 4 && !this.over; i++) this.upload.onprogress?.({ lengthComputable: true, loaded: (body.size * i) / 4, total: body.size });
    let r;
    try { r = await server.route(this.method, this.url, body); } catch (e) { if (!this.over) { this.over = true; this.onerror?.(e); } return; }
    if (this.over) return;
    this.over = true;
    this.status = r.status;
    this.responseText = await r.text();
    this.onload?.();
  }
};

// ---------- a frame on the page

export async function openFrame(id, opts = {}) {
  const { attachRuntime } = await import("../viewer/render-host.js");
  const w = makeWindow(opts.window);
  const inside = new Set(), heard = [], urls = new Map();
  const iframe = { on: new Set(), addEventListener(t, f) { this.on.add(f); }, removeEventListener(t, f) { this.on.delete(f); } };
  const toHost = (data, source = iframe.contentWindow) => setTimeout(() => page.fire("message", { source, origin: "null", data: structuredClone(data) }), 0);
  const parent = { postMessage: (m) => toHost(m) };
  iframe.contentWindow = { postMessage: (m) => { const data = structuredClone(m); heard.push(data); setTimeout(() => { for (const f of inside) f({ source: parent, data }); }, 0); } };
  let n = 0;
  const URL1 = class extends URL { static createObjectURL(b) { const u = `blob:null/${++n}`; urls.set(u, b); return u; } static revokeObjectURL(u) { urls.delete(u); } };
  Object.assign(w.win, { parent, Blob, File, Request, Response, ReadableStream, TextEncoder, URL: URL1, DOMException, AbortController, btoa, fetch: async () => { throw new Error("blocked by the frame's policy"); } });
  w.win.addEventListener = (t, f) => { if (t === "message") inside.add(f); };
  const { window: _w, bridge = true, ...rest } = opts;
  const rt = attachRuntime(iframe, { id, hash: "h1", title: "Receipts", ...rest });
  if (bridge) w.load(path.join(ROOT, "viewer", "render-bridge.js"));
  return { ...w, rt, iframe, toHost, heard, urls, files: w.win.openrender?.files };
}
export const plain = async (p) => JSON.parse(JSON.stringify(await p));
export const pic = (name = "lunch.jpg", w = 4000, h = 3000) => new File([`PIC ${w}x${h} ${name}`], name, { type: "image/jpeg" });
