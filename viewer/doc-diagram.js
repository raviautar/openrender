// The diagrams of a doc as pictures. Loaded (with Mermaid behind it, 3.5 MB) only when a doc has a diagram.
//
// Mermaid runs in one hidden frame: sandboxed without the page's origin, and by its policy with no network. What comes
// back is SVG text, shown as an image, so nothing in it runs or loads either. (doc-diagram-frame.js draws.) The server
// sends the frame with headers that hold it (lib/doc-frame.mjs); a site that has only files gets one with its policy
// written in it.

import { diagramError } from "./doc-art.js";

const WAIT = 15000, IDLE = 120000, MAX = 4 << 20, KEEP = 200;
const cache = new Map();        // "dark|code" -> {svg, w, h} or {error: {message, line}}
const asked = new Map();        // the same key -> its promise
let frame = null;               // {el, ready, waiting: Map(n -> done), idle}
let n = 0;

// The frame's page. scripts: what goes in it, in order ({src} or {code, nonce}); policy: which of them may run.
export function frameHtml(scripts, policy) {
  const tag = (s) => (s.src ? `<script src="${s.src}"></script>` : `<script nonce="${s.nonce}">${s.code.replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--")}</script>`);
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="content-security-policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src ${policy}; base-uri 'none'; form-action 'none'">
<style>html,body{margin:0;background:transparent;font-family:system-ui,sans-serif}</style><body>${scripts.map(tag).join("")}`;
}

const ROUTE = "/viewer/doc-diagram.html";
let sent = null;                // whether the server sends the frame itself; asked once, again when it didn't answer
const isSent = () => (sent ||= fetch(ROUTE, { method: "HEAD" }).then((r) => !!r.ok && !!r.headers.get("connection-allowlist"), () => { sent = null; return false; }));

function start(route) {
  const el = document.createElement("iframe");
  el.setAttribute("sandbox", "allow-scripts");
  el.setAttribute("aria-hidden", "true");
  el.tabIndex = -1;
  // Laid out (Mermaid measures words), out of sight.
  el.style.cssText = "position:fixed;left:-4000px;top:0;width:1400px;height:1000px;border:0;visibility:hidden;pointer-events:none";
  const own = ["/viewer/vendor/code/mermaid.js", "/viewer/doc-diagram-frame.js"].map((p) => location.origin + p);
  const f = { el, waiting: new Map(), idle: null };
  f.ready = new Promise((ok, no) => { f.up = ok; f.down = no; });
  f.ready.catch(() => {});
  f.timer = setTimeout(() => stop(f, "Mermaid didn't load. Check the connection to OpenRender."), WAIT);
  f.hear = (ev) => {
    const o = ev.data;
    if (ev.source !== el.contentWindow || !o || o.or !== 1 || o.ch !== "dg") return;
    if (o.ready) { clearTimeout(f.timer); f.up(); return; }
    if (o.broken) { stop(f, "Mermaid didn't load. Check the connection to OpenRender."); return; }
    const done = f.waiting.get(o.n);
    if (!done) return;
    f.waiting.delete(o.n);
    const w = Number(o.w), h = Number(o.h);
    if (typeof o.svg === "string" && o.svg.length <= MAX && w > 0 && h > 0) done({ svg: o.svg, w, h });
    else done({ said: typeof o.error === "string" ? o.error : "it is too big to show" });
  };
  addEventListener("message", f.hear);
  if (route) el.src = ROUTE; else el.srcdoc = frameHtml(own.map((src) => ({ src })), own.join(" "));
  document.body.append(el);
  return f;
}
function stop(f, why) {
  clearTimeout(f.timer); clearTimeout(f.idle);
  removeEventListener("message", f.hear);
  f.el.remove();
  if (frame === f) frame = null;
  f.down(new Error(why));
  for (const done of f.waiting.values()) done({ stopped: why });
  f.waiting.clear();
}

async function ask(code, dark) {
  const route = await isSent(), f = (frame ||= start(route));
  clearTimeout(f.idle);
  try { await f.ready; } catch (e) { return { error: { message: e.message, line: null }, again: true }; }
  const r = await new Promise((done) => {
    const k = ++n, t = setTimeout(() => stop(f, "This diagram took too long to draw. Try a smaller one."), WAIT);
    f.waiting.set(k, (v) => { clearTimeout(t); done(v); });
    f.el.contentWindow.postMessage({ or: 1, ch: "dg", n: k, code, dark }, "*");
  });
  clearTimeout(f.idle);
  if (!f.waiting.size) f.idle = setTimeout(() => { if (!f.waiting.size) stop(f, "idle"); }, IDLE);
  if (r.svg) return r;
  return r.stopped ? { error: { message: r.stopped, line: null } } : { error: diagramError(r.said, code) };
}

const keyOf = (code, dark) => `${dark ? 1 : 0}|${code}`;
// What is known now, or null.
export const drawn = (code, dark) => cache.get(keyOf(code, dark)) || null;
export function drawDiagram(code, dark) {
  const key = keyOf(code, dark);
  if (cache.has(key)) return Promise.resolve(cache.get(key));
  if (!asked.has(key)) {
    asked.set(key, ask(code, dark).then((r) => {
      asked.delete(key);
      if (!r.again) { cache.set(key, r); if (cache.size > KEEP) cache.delete(cache.keys().next().value); }
      return r;
    }));
  }
  return asked.get(key);
}
