// OpenRender: one file from the web, for an export that carries its fonts, scripts and pictures inside
// (lib/design-out.mjs). Only http and https, only public addresses (lib/net-guard.mjs, checked at every redirect, and
// the connection goes to the address that was checked), and never more than `max` bytes. No dependencies.

import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { resolvePublic, lookupOf } from "./net-guard.mjs";

// Fonts come as WOFF2 only to a browser that says it reads it.
const AGENT = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function get(u, { signal, addresses, max }) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === "https:" ? https : http).request(u, {
      headers: { accept: "*/*", "user-agent": AGENT, "accept-encoding": "gzip, deflate, br" }, signal, agent: false, lookup: lookupOf(addresses),
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.destroy(); return resolve({ to: res.headers.location }); }
      if (res.statusCode < 200 || res.statusCode >= 300) { res.destroy(); return reject(new Error(`it answered ${res.statusCode}`)); }
      const un = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[String(res.headers["content-encoding"] || "").trim().toLowerCase()];
      const body = un ? res.pipe(un()) : res;
      const chunks = [];
      let size = 0;
      const stop = (e) => { res.destroy(); reject(e); };
      res.on("error", stop);
      body.on("error", stop);
      body.on("data", (d) => { size += d.length; if (size > max) return stop(new Error("it is too big")); chunks.push(d); });
      body.on("end", () => resolve({ buf: Buffer.concat(chunks), type: String(res.headers["content-type"] || "") }));
    });
    req.on("error", reject);
    req.on("upgrade", (_r, socket) => { socket.destroy(); reject(new Error("it wants to switch protocols")); });
    req.end();
  });
}

// {buf, type, url}: url is where it was in the end, for the addresses written in it. Throws when it can't be had.
export async function fetchPublic(url, { max = 25 << 20, timeout = 20000, resolve = resolvePublic } = {}) {
  let u = new URL(url);
  const signal = AbortSignal.timeout(timeout);
  for (let hop = 0; hop < 5; hop++) {
    if (u.protocol !== "http:" && u.protocol !== "https:") throw new Error("only web addresses");
    const r = await get(u, { signal, addresses: await resolve(u.hostname), max });
    if (r.to == null) return { ...r, url: u.href };
    u = new URL(r.to, u);
  }
  throw new Error("it redirects too often");
}
