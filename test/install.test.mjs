// A render as an app of its own: the manifest (lib/app-manifest.mjs) asks for a window and nothing more, only our own pages
// may read it, no frame's headers change for it, and the page (viewer/install.js) says how to install and when the server is
// gone.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { kindOf } from "../lib/gate.mjs";
import { MARKS } from "../lib/page-head.mjs";
import { pageCsp, frameCsp } from "../lib/code-frame.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const make = async (type, title) => (await fetch(`${S.url}/api/artifacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type, title }) })).json();
// With exactly these headers, as a browser sends them for another site or a sandboxed frame.
const ask = (p, headers = {}) => new Promise((done, no) => { const u = new URL(S.url); http.get({ host: u.hostname, port: u.port, path: p, headers }, (r) => { let t = ""; r.on("data", (d) => (t += d)); r.on("end", () => done({ status: r.statusCode, headers: r.headers, text: t })); }).on("error", no); });

test("every kind has a manifest: its name, its icon, a window that opens on it, and nothing more", async () => {
  for (const type of ["doc", "slides", "sheet", "design", "data", "whiteboard", "design-system", "html"]) {
    const a = await make(type, `My "${type}" <b>plan</b> & more`), r = await fetch(`${S.url}/a/${a.id}/app.webmanifest`), m = await r.json();
    assert.match(r.headers.get("content-type"), /^application\/manifest\+json/);
    assert.equal(m.name, `My "${type}" <b>plan</b> & more`);
    assert.ok([...m.short_name].length <= 14 && m.name.startsWith(m.short_name), m.short_name);
    assert.deepEqual([m.id, m.start_url, m.scope, m.display], [`/a/${a.id}`, `/a/${a.id}`, `/a/${a.id}`, "standalone"]);
    // No files or links it would open, no sharing into it, no protocol, no widget, no wider scope, no shortcuts, no floating tabs.
    assert.deepEqual(Object.keys(m).sort(), ["background_color", "description", "display", "icons", "id", "name", "scope", "short_name", "start_url", "theme_color"]);
    for (const i of m.icons) {
      assert.ok(i.src.startsWith(`/viewer/icons/${a.type}-`), i.src);
      const png = Buffer.from(await (await fetch(S.url + i.src)).arrayBuffer()), side = Number(i.sizes.split("x")[0]);
      assert.deepEqual([png.subarray(1, 4).toString(), png.readUInt32BE(16), png.readUInt32BE(20)], ["PNG", side, side]);
    }
    const html = await (await fetch(`${S.url}/a/${a.id}`)).text();
    assert.ok(html.includes(`<link rel="manifest" crossorigin="use-credentials" href="/a/${a.id}/app.webmanifest">`));
    assert.ok(html.includes('<meta name="apple-mobile-web-app-title" content="My &quot;'), "a title is never markup");
  }
  assert.equal((await fetch(`${S.url}/a/nothing-here/app.webmanifest`)).status, 404);
  const a = await make("doc", "Before");
  await fetch(`${S.url}/api/artifacts/${a.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "After" }) });
  assert.equal((await (await fetch(`${S.url}/a/${a.id}/app.webmanifest`)).json()).name, "After");
});

test("the gate: our own pages read it; another site and a sandboxed frame don't, and with a token nobody does without it", async () => {
  const a = await make("doc", "Private plan"), p = `/a/${a.id}/app.webmanifest`;
  assert.equal(kindOf(p), "private");
  assert.equal((await ask(p, { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "manifest" })).status, 200);
  for (const headers of [{ origin: "https://evil.example" }, { origin: "null" }, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "cors", "sec-fetch-dest": "manifest" }, { "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }, { host: "evil.example" }]) {
    const r = await ask(p, headers);
    assert.equal(r.status, 403, JSON.stringify(headers));
    assert.ok(!r.text.includes("Private plan"));
  }
  const was = process.env.OPENRENDER_ACCESS_TOKEN;
  process.env.OPENRENDER_ACCESS_TOKEN = "a-long-enough-token-for-this";
  try {
    const no = await ask(p, { "sec-fetch-site": "same-origin", "sec-fetch-mode": "cors", "sec-fetch-dest": "manifest" });
    assert.equal(no.status, 401);
    assert.ok(!no.text.includes("Private plan"));
    assert.equal((await ask(p, { authorization: "Bearer a-long-enough-token-for-this" })).status, 200);
  } finally { if (was == null) delete process.env.OPENRENDER_ACCESS_TOKEN; else process.env.OPENRENDER_ACCESS_TOKEN = was; }
});

test("no header of a page or a frame changed for it, and there is no service worker anywhere", async () => {
  const code = await make("html", "Page"), host = new URL(S.url).host;
  assert.equal((await ask(`/a/${code.id}`)).headers["content-security-policy"], pageCsp(host, code.id));
  assert.ok(!/manifest-src|worker-src 'self'|allow-same-origin/.test(frameCsp(host, "html", "n") + pageCsp(host, code.id)));
  assert.equal((await ask(`/a/${(await make("design", "D")).id}`)).headers["content-security-policy"], "frame-ancestors 'self'");
  const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => (d.name === "vendor" ? [] : d.isDirectory() ? files(path.join(dir, d.name)) : [path.join(dir, d.name)]));
  // (the browser is asked about notices in one place, from the row that turns them on: test/notices.test.mjs)
  for (const f of files(path.join(ROOT, "viewer")).filter((x) => /\.(js|html)$/.test(x))) assert.doesNotMatch(fs.readFileSync(f, "utf8"), f.endsWith(`${path.sep}notices.js`) ? /serviceWorker\s*\.\s*register/ : /serviceWorker\s*\.\s*register|Notification\.requestPermission/, f);
  for (const type of MARKS) for (const s of ["192", "512", "mask"]) assert.ok(fs.existsSync(path.join(ROOT, "viewer", "icons", `${type}-${s}.png`)), `${type} ${s}`);
});

// ---------- the page

const heard = new Map(), timers = [], went = [];
const { document } = makeWindow();
document.head ||= document.createElement("head");
let standalone = false, up = true;
const realFetch = fetch, A = { id: "x", title: "Plan <b>B</b>" };
const proto = Object.getPrototypeOf(document.createElement("div"));
proto.showModal = function () { this.setAttribute("open", ""); };
proto.close = function () { this.dispatchEvent({ type: "close" }); };
const put = (k, value) => Object.defineProperty(globalThis, k, { configurable: true, writable: true, value });
put("document", document);
put("window", { addEventListener() {}, open: (u) => went.push(u) });
put("addEventListener", (t, fn) => heard.set(t, fn));
put("navigator", { platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/152.0 Safari/537.36", maxTouchPoints: 0 });
put("isSecureContext", true);
put("localStorage", { getItem: () => null, setItem() {} });
put("matchMedia", (q) => ({ matches: standalone && q === "(display-mode: standalone)", addEventListener() {} }));
put("location", { href: "http://127.0.0.1:4660/a/x", origin: "http://127.0.0.1:4660", hostname: "127.0.0.1", pathname: "/a/x", search: "" });
put("MutationObserver", class { observe() {} });
put("getComputedStyle", () => ({ backgroundColor: "rgb(255, 255, 255)" }));
const { installItems, installHow, serverState, initApp } = await import("../viewer/install.js");
const $ = (s) => document.querySelector(s), settle = () => new Promise((r) => setImmediate(() => setImmediate(r)));

test("the menu asks the browser where it can, once; else it says where the browser's own command is", async () => {
  const item = installItems(A)[0];
  assert.equal(item.label, "Install as an app");
  let asked = 0, kept = false;
  heard.get("beforeinstallprompt")({ preventDefault() { kept = true; }, prompt: async () => { asked++; }, userChoice: Promise.resolve({ outcome: "dismissed" }) });
  assert.ok(kept, "the browser's own banner stays away");
  await item.onSelect();
  assert.equal(asked, 1);
  assert.ok(!$("dialog"));
  await item.onSelect();
  assert.equal(asked, 1, "it can be asked once");
  assert.match($("dialog").textContent, /“Plan <b>B<\/b>” gets a window[\s\S]*Install page as app/);
  $("dialog").close();
  standalone = true;
  assert.deepEqual(installItems(A), [], "not from inside the app");
  standalone = false;
});

test("each browser's own way, and an honest no where there is none", () => {
  const how = (userAgent, more = {}) => installHow({ nav: { userAgent, maxTouchPoints: more.touch || 0 }, secure: more.secure ?? true });
  assert.match(how("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605 Version/19.0 Mobile Safari/604").text, /Add to Home Screen/);
  assert.match(how("Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/605 Version/19.0 Safari/605", { touch: 5 }).text, /Add to Home Screen/, "an iPad says it is a Mac");
  assert.match(how("Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/605 Version/19.0 Safari/605").text, /Add to Dock/);
  assert.equal(how("Mozilla/5.0 (Macintosh; rv:140.0) Gecko/20100101 Firefox/140.0").can, false);
  assert.equal(how("Mozilla/5.0 (X11; Linux) AppleWebKit/537.36 Chrome/152.0 Safari/537.36", { secure: false }).can, false);
  assert.match(how("Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/152.0 Safari/537.36 Edg/152.0").text, /Apps/);
});

test("the server stops: said plainly after a moment, once, and gone when it is back; a short break says nothing", async () => {
  const later = globalThis.setTimeout, stop = globalThis.clearTimeout;
  put("setTimeout", (fn) => { timers.push(fn); return timers.length; });
  put("clearTimeout", (n) => { if (n) timers[n - 1] = null; });
  put("fetch", async () => { if (!up) throw new TypeError("Failed to fetch"); return new Response("{}"); });
  const pass = async () => { for (const f of timers.splice(0)) await f?.(); await settle(); };
  try {
    up = false;
    serverState(false); serverState(true); await pass();
    assert.ok(!$(".server-gone"), "a restart");
    timers.length = 0;
    serverState(false); serverState(false); serverState(false);
    assert.equal(timers.length, 1, "the browser's tries don't put it off");
    await pass();
    assert.match($(".server-gone").textContent, /^OpenRender isn't running on this computer\. Start it again and this page goes on by itself\./);
    serverState(false); await pass();
    assert.equal(document.querySelectorAll(".server-gone").length, 1);
    serverState(true);
    assert.ok(!$(".server-gone"));
    timers.length = 0;
    up = true;
    serverState(false); await pass();
    assert.ok(!$(".server-gone"), "it answers, so it is there");
  } finally { put("setTimeout", later); put("clearTimeout", stop); put("fetch", realFetch); }
});

test("in the app's window other pages open in the browser, the render's own links don't", () => {
  document.body.innerHTML = '<header class="topbar"><a id="home" href="/">Home</a><a id="same" href="#page-2">Here</a></header>';
  standalone = true;
  initApp(A);
  assert.ok(document.body.classList.contains("oa-app"));
  const press = (id) => {
    const a = $(id), e = { type: "click", bubbles: true, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    a.href = new URL(a.getAttribute("href"), location.href).href;
    a.dispatchEvent(e);
    return e.defaultPrevented;
  };
  assert.equal(press("#home"), true);
  assert.deepEqual(went, ["http://127.0.0.1:4660/"]);
  assert.equal(press("#same"), false);
  standalone = false;
});
