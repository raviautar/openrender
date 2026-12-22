// OpenRender: the way out for a browser this server starts, where that browser must be held in: on a shared server
// (the hosted site), where one person's board must not reach another person's app on 127.0.0.1, the local network or
// cloud metadata; and where our own app wants a password the browser doesn't have (an access token). No dependencies.
//
// A small HTTP proxy on 127.0.0.1. The browser is started with args(), which send everything it loads through here,
// loopback included. A request for our own app goes there with the app's secret added (the page never sees it). Any
// other goes out only to a public address, the one that was checked (lib/net-guard.mjs). Everything else is refused.

import http from "node:http";
import net from "node:net";
import { resolvePublic, lookupOf } from "./net-guard.mjs";
import { SECRET_HEADER, splitHost } from "./gate.mjs";

const LOOPBACK = ["127.0.0.1", "localhost"];
const IDLE = 60000;
const HOP = ["connection", "keep-alive", "proxy-connection", "proxy-authorization", "proxy-authenticate", "te", "trailer", "transfer-encoding", "upgrade", SECRET_HEADER];
const without = (headers) => {
  const out = { ...headers };
  for (const n of String(headers.connection || "").split(",")) delete out[n.trim().toLowerCase()];
  for (const h of HOP) delete out[h];
  return out;
};

// Whether an app listening on this address (server.address().address) is reached at 127.0.0.1: listening on every
// address, or on 127.0.0.1 itself. One on another address only (a network's, or ::1) is reached through here.
export const onLoopback = (address) => !address || ["0.0.0.0", "::", "127.0.0.1", "::ffff:127.0.0.1"].includes(address);
// Where to reach such an app: the address it listens on (every address: 127.0.0.1).
export const reachAt = (address) => (!address || address === "0.0.0.0" || address === "::" ? "127.0.0.1" : address);

// appPort(): our own app's port. appHost(): the address it listens on (server.address().address). resolve: the
// check, for the tests.
export function createEgress({ appPort, appHost = () => null, secret, resolve = resolvePublic }) {
  const open = new Set();
  const server = http.createServer((req, res) => {
    forward(req, res).catch((e) => {
      if (res.headersSent) return res.destroy();
      res.writeHead(e.code === "EPRIVATE" ? 403 : 502, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
      res.end(e.code === "EPRIVATE" ? "an export can't load from this address" : "could not load this");
    });
  });

  async function forward(req, res) {
    let u;
    try { u = new URL(req.url); } catch { u = null; }
    if (!u || u.protocol !== "http:") throw new Error("not a proxy request");
    const ours = LOOPBACK.includes(u.hostname) && Number(u.port || 80) === appPort();
    const headers = { ...without(req.headers), host: u.host };
    // A GET has no body here: one the browser's headers didn't frame would reach the other side as a second request.
    const bodyless = req.method === "GET" || req.method === "HEAD";
    if (bodyless) delete headers["content-length"];
    else if (req.headers["transfer-encoding"]) { delete headers["content-length"]; headers["transfer-encoding"] = "chunked"; }
    const opts = { method: req.method, path: u.pathname + u.search, headers, agent: false };
    // The page still says 127.0.0.1 (the name the app answers to); the connection goes where the app listens.
    if (ours) Object.assign(opts, { host: reachAt(appHost()), port: appPort(), headers: { ...headers, [SECRET_HEADER]: secret } });
    else {
      const list = await resolve(u.hostname);
      Object.assign(opts, { host: u.hostname.replace(/^\[|\]$/g, ""), port: Number(u.port || 80), lookup: lookupOf(list) });
    }
    await new Promise((done, failed) => {
      // What comes back is a stranger's: nothing it says may throw outside this promise and take the server down.
      const out = http.request(opts, (r) => {
        try { res.writeHead(r.statusCode, without(r.headers)); } catch (e) { out.destroy(); return failed(e); }
        r.pipe(res);
        r.on("error", () => res.destroy());
        r.on("end", done);
      });
      out.on("upgrade", (_r, socket) => { socket.destroy(); failed(new Error("no upgrades here")); });
      out.setTimeout(IDLE, () => out.destroy(new Error("no answer")));
      out.on("error", failed);
      res.on("close", () => { out.destroy(); done(); });
      if (bodyless) { req.resume(); out.end(); } else req.pipe(out);
    });
  }

  // https (and websockets) come as CONNECT host:port, a tunnel: only to a public address, never to our own app.
  server.on("connect", (req, socket, head) => {
    socket.on("error", () => {});
    tunnel(req, socket, head).catch(() => socket.destroy());
  });
  async function tunnel(req, socket, head) {
    const no = (line) => { try { socket.end(`HTTP/1.1 ${line}\r\nconnection: close\r\n\r\n`); } catch {} };
    const h = splitHost(req.url);
    if (!h || !(Number(h.port) > 0 && Number(h.port) < 65536)) return no("400 Bad Request");
    let list;
    try { list = await resolve(h.name); } catch (e) { return no(e.code === "EPRIVATE" ? "403 Forbidden" : "502 Bad Gateway"); }
    const out = net.connect({ host: h.name.replace(/^\[|\]$/g, ""), port: Number(h.port), lookup: lookupOf(list) });
    open.add(out);
    out.setTimeout(IDLE, () => out.destroy());
    let up = false;
    out.on("connect", () => { up = true; socket.write("HTTP/1.1 200 Connection Established\r\n\r\n"); if (head?.length) out.write(head); out.pipe(socket); socket.pipe(out); });
    out.on("error", () => { if (up) socket.destroy(); else no("502 Bad Gateway"); });
    out.on("close", () => { open.delete(out); socket.destroy(); });
    socket.on("close", () => out.destroy());
  }
  server.on("clientError", (_e, socket) => { try { socket.destroy(); } catch {} });

  let listening = null;
  const ready = () => (listening ||= new Promise((done, failed) => {
    server.once("error", (e) => { listening = null; failed(e); });
    server.listen(0, "127.0.0.1", () => { server.unref(); done(server.address().port); });
  }));

  // The flags that send a browser through here: loopback too (<-loopback> takes away its usual exception), and no
  // WebRTC or QUIC round the side.
  async function args() {
    const port = await ready();
    return [`--proxy-server=http://127.0.0.1:${port}`, "--proxy-bypass-list=<-loopback>", "--disable-quic",
      "--force-webrtc-ip-handling-policy=disable_non_proxied_udp", "--webrtc-ip-handling-policy=disable_non_proxied_udp"];
  }

  function close() {
    for (const s of open) s.destroy();
    server.closeAllConnections?.();
    if (server.listening) server.close();
  }
  return { args, ready, close };
}
