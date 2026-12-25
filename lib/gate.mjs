// OpenRender: who may ask this server for what. One check in front of every route (lib/http.mjs calls check() first).
// No dependencies.
//
// The server listens on 127.0.0.1, but every web page open in the person's browser can send requests there too, and a
// proxy may stand in front. So, in this order:
//
//   1. Host. Only our own names: 127.0.0.1, localhost or [::1] on our port, the host of OPENRENDER_PUBLIC_URL, and
//      the hosts in OPENRENDER_ALLOWED_HOSTS ("box.local, box.local:8080"; without a port, any). A web page whose
//      name was pointed at 127.0.0.1 (DNS rebinding) still says its own name here, and is refused.
//   2. Where the request comes from, as the browser says it: Origin, else Sec-Fetch-Site (a page can't set either).
//      Our own pages may do everything. Another site may only follow a link to a page, which holds no data of its own.
//      Boards, slides, previews and dashboards run in sandboxed frames whose origin is "null" (and anyone can make a
//      frame like that), so "null" gets what a board loads, by GET: its files, uploads and the design system's
//      tokens.css; never the API, never a render's own state (its canvas, comments, doc text...).
//      A request with neither header is no web page of another site (MCP, the CLI, curl) and goes on.
//   3. The access token, when OPENRENDER_ACCESS_TOKEN is set: for a server a proxy makes reachable by others. Sent as
//      Authorization: Bearer, or as the cookie the page at /access sets.
//
// A shared server (the hosted site) gives each person's app a secret instead of a host list: only a request that
// carries it is answered at all, and only the site's own code and the exporter's proxy (lib/egress.mjs) have it.

import crypto from "node:crypto";

export const SECRET_HEADER = "x-openrender-secret";
export const MIN_TOKEN = 16;
const LOOPBACK = ["127.0.0.1", "localhost", "[::1]"];
const DEFAULT_PORT = { "http:": "80", "https:": "443" };

// ---------- names

// "Name:port" as {name, port}, or null: lower case, no userinfo, path or spaces. port is "" when none is given.
export function splitHost(v) {
  const m = /^(\[[0-9a-f:.]+\]|[a-z0-9_.-]+)(?::(\d{1,5}))?$/.exec(String(v ?? "").toLowerCase());
  return m ? { name: m[1], port: m[2] || "" } : null;
}

// The hosts a person lists in OPENRENDER_ALLOWED_HOSTS.
export function extraHosts(env = process.env) {
  return String(env.OPENRENDER_ALLOWED_HOSTS || "").split(/[\s,]+/).map((v) => splitHost(v.replace(/^https?:\/\//i, "").replace(/\/.*$/, ""))).filter(Boolean);
}

export function publicUrl(env = process.env) {
  const v = (env.OPENRENDER_PUBLIC_URL || "").trim();
  try { return v ? new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`) : null; } catch { return null; }
}

// Whether a person gave this server that name (splitHost's answer): OPENRENDER_PUBLIC_URL or OPENRENDER_ALLOWED_HOSTS.
export function listedHost(h, env = process.env) {
  if (!h) return false;
  const pub = publicUrl(env);
  if (pub && splitHost(pub.host)?.name === h.name) return true;
  return extraHosts(env).some((x) => x.name === h.name && (!x.port || x.port === h.port));
}

const portFor = (h, protocol) => h.port || DEFAULT_PORT[protocol] || "";

// ---------- what a request asks for

// State the app keeps for a render. A board is never given it: the board's own script could send it anywhere.
const STATE = /^((project\/)?(artifact|comments|whiteboard|doc|canvas|deck|sheet|tweaks|design-system|motion)|source|timer)\.json$|^(doc|project\/(sheets|dash|datasets|drafts|rows|report))\/.*\.(json|md)$/iu;
// Files whose text is the person's work rather than something a page loads; a frame may still show an .html one.
const TEXT = /\.(html?|xhtml|md|markdown)$/iu;

// page: the app's pages. app: their scripts and styles. file: what a render's frames load. text: a render's HTML or
// Markdown. private: the rest.
export function kindOf(p) {
  if (p === "/" || p === "/index.html" || p === "/trash" || /^\/a\/[^/]+\/?$/.test(p)) return "page";
  if (p === "/favicon.ico") return "app";
  if (p.startsWith("/viewer/")) return /\.html$/i.test(p) ? "page" : "app";
  if (/^\/_blob\//.test(p) || /^\/a\/[^/]+\/_blob\//.test(p)) return "file";
  if (/^\/a\/[^/]+\/run\/(?:[^/]+$|libs\/)/.test(p)) return "file";            // a web page's own style.css, app.js (lib/code.mjs sibling), the libraries it loads (lib/code-libs.mjs)
  if (/^\/api\/artifacts\/[^/]+\/ds\/tokens\.css$/.test(p)) return "file";
  const m = /^\/a\/[^/]+\/(?:v\/[^/]+\/)?files\/(.+)$/.exec(p) || /^\/c\/[^/]+\/(.+)$/.exec(p);
  // A Mac's disk reads "comment\u017f.json" as comments.json: names are judged with such letters written plainly.
  const rel = m && m[1].normalize("NFKC");
  if (!m || STATE.test(m[1]) || STATE.test(rel) || m[1].split("/").some((x) => !x || x.startsWith("."))) return "private";
  return TEXT.test(rel) ? "text" : "file";
}

// ---------- the token

const hmac = (key, text) => crypto.createHmac("sha256", key).update(text).digest("base64url");
// In the same time whatever differs: the two are hashed first, so their lengths don't show either.
export function same(a, b) {
  const h = (s) => crypto.createHash("sha256").update(String(s ?? "")).digest();
  return crypto.timingSafeEqual(h(a), h(b));
}
export function accessToken(env = process.env) {
  const t = (env.OPENRENDER_ACCESS_TOKEN || "").trim();
  if (t && t.length < MIN_TOKEN) throw new Error(`OPENRENDER_ACCESS_TOKEN is too short to keep anyone out: use at least ${MIN_TOKEN} characters (openssl rand -hex 24)`);
  return t || null;
}
function cookiesOf(req) {
  const out = {};
  for (const part of String(req.headers.cookie || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

// ---------- the gate

// secret: a shared server's app (above). port(): the port we listen on. env: read again on every request.
// Asked on this computer, under its own name, and not passed on by a proxy: whoever reads the answer can open its folders.
const AT_HOME = /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i;
const PASSED_ON = /^(x-forwarded-.*|forwarded|via|x-real-ip|x-client-ip|true-client-ip|cf-.*)$/;
export const askedHere = (req) => AT_HOME.test(String(req.headers.host || "")) && !Object.keys(req.headers).some((h) => PASSED_ON.test(h));

export function createGate({ secret = null, port = () => null, env = process.env } = {}) {
  accessToken(env);   // a token that is too short is said at the start, not on the first request
  const refuse = (status, message, extra = {}) => ({ status, message, ...extra });

  function hostAllowed(h) {
    return (LOOPBACK.includes(h.name) && portFor(h, "http:") === String(port())) || listedHost(h, env);
  }

  // Whether an Origin is one of our own pages', for a request that came to `h`.
  function ourOrigin(origin, h) {
    let o;
    try { o = new URL(origin); } catch { return false; }
    if (!DEFAULT_PORT[o.protocol]) return false;
    const oh = splitHost(o.host);
    if (!oh) return false;
    const pub = publicUrl(env);
    if (pub && pub.origin === o.origin) return true;
    if (o.protocol === "http:" && LOOPBACK.includes(oh.name) && portFor(oh, "http:") === String(port())) return true;
    if (LOOPBACK.includes(oh.name) && o.protocol === "https:" && oh.port === String(port())) return false;       // ours is plain http
    // The address of an https proxy is never our page over plain http.
    if (pub && splitHost(pub.host)?.name === oh.name && o.protocol !== pub.protocol) return false;
    return oh.name === h.name && portFor(oh, o.protocol) === portFor(h, o.protocol);
  }

  // ours, none (no browser, or typed by the person), null (a sandboxed frame) or other (another site).
  function fromWhere(req, h) {
    const origin = req.headers.origin, site = String(req.headers["sec-fetch-site"] || "").toLowerCase();
    // The site's own server asks on behalf of a browser, maybe under another name than the browser used: the
    // browser's own word comes first there.
    if (secret && site && origin !== "null") return site === "same-origin" ? "ours" : site === "none" ? "none" : "other";
    if (origin != null) {
      if (origin === "null") return "null";
      if (secret) {
        const names = [h, splitHost(req.headers["x-forwarded-host"])].filter(Boolean);
        return names.some((n) => ourOrigin(origin, n)) ? "ours" : "other";
      }
      return ourOrigin(origin, h) ? "ours" : "other";
    }
    if (!site || site === "none") return "none";
    return site === "same-origin" ? "ours" : "other";
  }

  // null when the request may go on, else {status, message, login?}. p: the path, decoded.
  function check(req, p) {
    if (secret) {
      const given = req.headers[SECRET_HEADER];
      delete req.headers[SECRET_HEADER];
      if (!given || !same(given, secret)) return refuse(403, "this server only answers the site it belongs to");
    }
    const h = splitHost(req.headers.host);
    if (!secret && (!h || !hostAllowed(h))) {
      return refuse(403, `OpenRender doesn't answer to the name ${JSON.stringify(String(req.headers.host ?? "").slice(0, 100))}. If that is your own address for it, set OPENRENDER_PUBLIC_URL or add it to OPENRENDER_ALLOWED_HOSTS and start it again.`);
    }
    const from = fromWhere(req, h || { name: "", port: "" });
    req.fromBrowser = req.headers.origin != null || req.headers["sec-fetch-site"] != null;
    const kind = kindOf(p), reads = req.method === "GET" || req.method === "HEAD";
    const dest = String(req.headers["sec-fetch-dest"] || "").toLowerCase(), mode = String(req.headers["sec-fetch-mode"] || "").toLowerCase();
    if (from === "null" || from === "other") {
      const no = refuse(403, "OpenRender only takes this from its own pages");
      if (!reads) return no;
      const asPage = mode === "navigate" && dest === "document";
      if (from === "other" && req.headers.origin != null) return no;                // another site's script, reading
      if (kind === "page") { if (from === "null" || !asPage) return no; }           // a link to it, never a frame of it
      else if (kind === "text") { if (from === "null" || mode !== "navigate") return no; }               // shown (its CSP sandboxes it), never read
      else if (kind !== "file" && kind !== "app") return no;
    }
    return tokenCheck(req, p, kind, reads, dest, mode);
  }

  // ---------- the token's part

  const names = () => ({ session: `or_access_${port()}`, files: `or_files_${port()}` });

  function tokenCheck(req, p, kind, reads, dest, mode) {
    const token = secret ? null : accessToken(env);
    if (!token || kind === "app" || p === "/access") return null;
    if (req.headers[SECRET_HEADER] && same(req.headers[SECRET_HEADER], inner)) return null;       // our own exporter
    const bearer = /^Bearer\s+(\S+)$/i.exec(String(req.headers.authorization || "").trim())?.[1];
    if (bearer && same(bearer, token)) return null;
    const c = cookiesOf(req), n = names();
    if (c[n.session] && same(c[n.session], hmac(token, "openrender session v1"))) return null;
    // What a sandboxed frame loads carries no session cookie (it is from no site); its own cookie opens files only.
    if (reads && (kind === "file" || kind === "text") && c[n.files] && same(c[n.files], hmac(token, "openrender files v1"))) return null;
    // A browser never sends a cookie with a sandboxed frame's fonts. They are let through: nobody's work is in them.
    // Only where the name is the file's own: after /_blob/<id>/ it would be whatever the caller writes.
    if (reads && kind === "file" && req.headers.origin === "null" && /^\/(a\/[^/]+\/(v\/[^/]+\/)?files|c\/[^/]+)\/.*\.(woff2?|ttf|otf)$/i.test(p)) return null;
    return refuse(401, "This OpenRender needs its access token (OPENRENDER_ACCESS_TOKEN): send it as Authorization: Bearer <token>, or open /access in a browser.", { login: reads && (mode === "navigate" || (!mode && kind === "page")) && dest !== "iframe" });
  }

  // The Set-Cookie headers for a browser that gave the token, or null when it is wrong.
  function signIn(req, given) {
    const token = accessToken(env);
    if (!token || !same(String(given ?? "").trim(), token)) return null;
    const n = names(), h = splitHost(req.headers.host), pub = publicUrl(env);
    const https = pub?.protocol === "https:" && splitHost(pub.host)?.name === h?.name || String(req.headers["x-forwarded-proto"] || "").toLowerCase() === "https";
    const all = "Path=/; HttpOnly; Max-Age=2592000";
    return [
      `${n.session}=${hmac(token, "openrender session v1")}; ${all}; SameSite=Lax${https ? "; Secure" : ""}`,
      // SameSite=None takes Secure, which browsers also keep for http://localhost.
      `${n.files}=${hmac(token, "openrender files v1")}; ${all}; SameSite=None; Secure`,
    ];
  }

  // What our own exporter shows instead of a token; the same word a shared server's app was given, when it was.
  const inner = secret || crypto.randomBytes(24).toString("base64url");

  return {
    check, signIn, secret: inner,
    shared: !!secret,
    get needsToken() { return !secret && !!accessToken(env); },
    // A browser the server starts must come through lib/egress.mjs to be let in.
    get guarded() { return !!secret || !!accessToken(env); },
  };
}

// The path to come back to after /access: ours, or the home page.
export function backTo(v) {
  const s = String(v || "");
  return /^\/(?![/\\])[^\s\\\x00-\x1f]*$/.test(s) ? s : "/";
}

export function accessPage(next, wrong = false) {
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>OpenRender</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#f7f7f5;color:#1d1e21;font:16px/1.5 system-ui,sans-serif}
form{display:grid;gap:12px;width:min(340px,calc(100vw - 48px))}h1{font-size:20px;margin:0}p{margin:0;color:#5c5e66;font-size:14px}.bad{color:#b3261e}
input,button{font:inherit;padding:10px 12px;border-radius:10px;border:1px solid #cfd0d4}button{background:#1d1e21;color:#fff;border-color:#1d1e21;cursor:pointer}
@media (prefers-color-scheme:dark){body{background:#1d1e21;color:#f2f2f0}p{color:#a9abb3}input{background:#2a2b2f;color:inherit;border-color:#44464d}button{background:#f2f2f0;color:#1d1e21}.bad{color:#ffb4ab}}</style></head>
<body><form method="post" action="/access"><h1>OpenRender</h1><p>This OpenRender is private. Enter its access token. Whoever runs it can give it to you.</p>
<input type="hidden" name="next" value="${esc(backTo(next))}"><input name="token" type="password" autocomplete="current-password" aria-label="Access token" autofocus required>
${wrong ? `<p class="bad" role="alert">That isn't the token. Check it and try again.</p>` : ""}<button>Open</button></form></body></html>`;
}
