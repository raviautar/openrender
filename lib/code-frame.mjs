// The document a code render runs in, and the headers that hold it. No dependencies.
//
// The code is untrusted: an agent wrote it, or someone pasted it. It runs in an iframe with sandbox="allow-scripts
// allow-forms" and never allow-same-origin, so its origin is opaque: no cookies, no storage, no reading of this
// server's answers. The same sandbox is in the answer's Content-Security-Policy, which also says what may load:
//
//   html, react      inline scripts, this server's /viewer/vendor/code/ and the script hosts Claude's pages use
//   svg, mermaid     only our own scripts (a nonce): nothing the author wrote runs
//   part             our own scripts, and the author's code in a worker of its own (viewer/part-worker.js), which may load the
//                    geometry library from this server and nothing else
//   all of them      no fetch, XHR, WebSocket or EventSource to any server (connect-src), no forms sent, no frames,
//                    no pictures from the web: they go in as data: addresses
//
// The page around it says frame-src for this render's own address alone (pageCsp), so the code can't take its frame
// anywhere else, our API included.
//
// What the policy can't hold: a browser opens a connection for <link rel="preconnect"> and looks a name up for
// dns-prefetch whatever it says, and a page written into a frame of its own still has WebRTC. A few words can leave that way. So the
// answer also carries Connection-Allowlist, which holds every kind of connection to the same hosts: Chrome and Edge have
// it since 152, Safari and Firefox don't yet. There, a render that is given something private (by the person, or
// through the runtime) must be one they trust, and the question they are asked says so (viewer/render-host.js).

import crypto from "node:crypto";

// Where a page may load scripts, styles and fonts from: the hosts Claude documents for its custom artifacts.
export const SCRIPT_HOSTS = ["cdnjs.cloudflare.com", "cdn.jsdelivr.net", "cdn.tailwindcss.com", "code.jquery.com", "unpkg.com", "cdn.plot.ly"];
export const FONT_HOSTS = ["fonts.googleapis.com", "fonts.gstatic.com"];
export const SANDBOX = "allow-scripts allow-forms";
const VENDOR = "/viewer/vendor/code/", CAD = "/viewer/vendor/cad/";

const HOST_RE = /^[A-Za-z0-9.-]+(:\d{1,5})?$|^\[[0-9a-fA-F:]+\](:\d{1,5})?$/;
// This server as the browser reached it; http also matches https in a policy.
export const originOf = (host) => `http://${HOST_RE.test(String(host || "")) ? host : "127.0.0.1"}`;

// The page at /a/<id>: its frames are this render's document, and itself (a version shown in its history).
export function pageCsp(host, id) {
  const o = originOf(host), e = encodeURIComponent(id);
  return `frame-src ${o}/a/${e}/run/ ${o}/a/${e}; object-src 'none'; base-uri 'self'; frame-ancestors 'self'`;
}

// id: a web page's own, so the files beside it load (lib/code.mjs sibling), from its frame's folder and no other.
export function frameCsp(host, kind, nonce, id = null) {
  const o = originOf(host);
  const https = (list) => list.map((h) => `https://${h}`).join(" ");
  const ours = `${o}/viewer/code-frame.js ${o}/viewer/render-bridge.js ${o}${VENDOR}`;
  const runs = kind === "html" || kind === "react";
  if (kind === "part") return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${ours} ${o}/viewer/part-frame.js ${o}/viewer/part-worker.js ${o}${CAD}`,
    "style-src 'unsafe-inline'", "img-src data: blob:", "worker-src blob:", `connect-src ${o}${CAD}opencascade.wasm`,
    "font-src 'none'", "media-src 'none'", "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'", "webrtc 'block'",
    `sandbox ${SANDBOX}`,
  ].join("; ");
  const own = kind === "html" && id ? ` ${o}/a/${encodeURIComponent(id)}/run/` : "";
  return [
    "default-src 'none'",
    runs ? `script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob: ${ours}${own} ${https(SCRIPT_HOSTS)}` : `script-src 'nonce-${nonce}' ${ours}`,
    `style-src 'unsafe-inline'${own} ${runs ? https([...SCRIPT_HOSTS, "fonts.googleapis.com"]) : https(["fonts.googleapis.com"])}`,
    `font-src data:${own} ${https(runs ? ["fonts.gstatic.com", ...SCRIPT_HOSTS] : ["fonts.gstatic.com"])}`,
    "img-src data: blob:",
    "media-src data: blob:",
    runs ? "worker-src blob:" : "worker-src 'none'",
    runs ? "connect-src data: blob:" : "connect-src 'none'",
    "frame-src 'none'", "object-src 'none'", "base-uri 'none'", "form-action 'none'", "frame-ancestors 'self'",
    "webrtc 'block'",
    `sandbox ${SANDBOX}`,
  ].join("; ");
}

// The same hosts for every connection of any kind, WebRTC (off unless named) and preconnect among them. A redirect is
// let through, since unpkg and Tailwind answer with one; where it may lead is still up to the policy above.
// A web page's own files beside it (id) come from its frame's folder on this server.
export function connections(kind, host = null, id = null) {
  const hosts = kind === "html" || kind === "react" ? [...new Set([...SCRIPT_HOSTS, ...FONT_HOSTS])] : kind === "part" ? [] : FONT_HOSTS;
  const own = kind === "html" && id && host ? [`"${originOf(host)}/a/${encodeURIComponent(id)}/run/*"`] : [];
  return `(${["response-origin", ...own, ...hosts.map((h) => `"https://${h}/*"`)].join(" ")}); redirects=allow; webrtc=block`;
}

export function frameHeaders(host, kind, nonce, id = null) {
  return {
    "connection-allowlist": connections(kind, host, id),
    "content-security-policy": frameCsp(host, kind, nonce, id),
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
    "x-dns-prefetch-control": "off",
    "cross-origin-resource-policy": "same-origin",
    "permissions-policy": "camera=(), microphone=(), geolocation=(), display-capture=(), usb=(), serial=(), hid=(), bluetooth=(), midi=(), payment=(), publickey-credentials-get=(), clipboard-read=(), local-fonts=()",
    "cache-control": "no-store",
  };
}

// A value inside a <script>: no "<" (so no </script> or <!--), no line separators.
export const inScript = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

// info: {id, kind, hash, readOnly, version}; code: {text, js?, scripts?: [file], problem?}; bridge: the bridge file exists
// system: the design system's tokens.css it uses, put first so the page's own styles win; one line, so the page's
// line numbers stay.
export function frameDocument(info, code, { bridge = false, dark = false, system = null } = {}) {
  const nonce = crypto.randomBytes(16).toString("base64");
  const runs = info.kind === "html" || info.kind === "react";
  const tag = (src) => `<script nonce="${nonce}" src="${src}"></script>`;
  const inline = (js) => `<script nonce="${nonce}">${js}</script>`;
  const tokens = runs && system ? `<style data-oa-ds>${String(system).replace(/[\r\n]+/g, " ").replace(/<\/(style)/gi, "<\\/$1")}</style>` : "";
  const boot = inline(`window.__OPENRENDER_RENDER=${inScript({ ...info, dark })};`) + tag("/viewer/code-frame.js") + (runs && bridge ? tag("/viewer/render-bridge.js") : "") + tokens;

  if (info.kind === "html") {
    // Ours first and on the author's first line, so line numbers stay and nothing of theirs can run before it, however
    // the page starts. The parser makes <html> and <head> for it; the page's own doctype is then skipped and its own
    // <html>, <head> and <body> tags add to those.
    return { nonce, html: `<!doctype html><meta charset="utf-8">` + boot + code.text.replace(/^\uFEFF/, "") };
  }
  const page = (style, body) => `<!doctype html><html lang="en"${dark ? ' data-dark=""' : ""}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${boot}<style>${style}</style></head><body>${body}</body></html>`;
  if (info.kind === "react") {
    const libs = ["rt.js", ...(code.scripts || []), "tailwind.js"].map((f) => tag(VENDOR + f)).join("");
    return { nonce, html: page("html,body{margin:0;min-height:100%}#root{min-height:100vh}", `<div id="root"></div>${libs}${inline(`__OPENRENDER_FRAME.react(${inScript({ js: code.js, file: code.file })});`)}`) };
  }
  if (info.kind === "part") return { nonce, html: page("html,body{margin:0;height:100%}", `<div id="part"></div>${["rt.js", "three.js"].map((f) => tag(VENDOR + f)).join("")}${tag("/viewer/part-frame.js")}${inline(`__OPENRENDER_PART(${inScript({ js: code.js, file: code.file })});`)}`) };
  const style = `html,body{margin:0;height:100%;overflow:hidden;background:${dark && info.kind === "mermaid" ? "#10182a" : "#fff"};touch-action:none;user-select:none;-webkit-user-select:none}#view{position:fixed;inset:0;cursor:grab}#view.drag{cursor:grabbing}#pic{position:absolute;left:0;top:0;transform-origin:0 0}#pic>svg{display:block;max-width:none!important;overflow:visible}`;
  const lib = info.kind === "mermaid" ? tag(VENDOR + "mermaid.js") : "";
  return { nonce, html: page(style, `<div id="view"><div id="pic"></div></div>${lib}${inline(`__OPENRENDER_FRAME.picture(${inScript({ text: code.text })});`)}`) };
}
