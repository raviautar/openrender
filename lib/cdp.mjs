// A browser driven over the DevTools protocol on a pipe (--remote-debugging-pipe): fd 3 carries commands to it,
// fd 4 its answers and events, each a JSON message ended by a NUL byte. The serverless Chromium paints this way;
// its --screenshot command line mode hangs there.
import { spawn } from "node:child_process";
import fs from "./files.mjs";
import path from "node:path";

// The browser runs people's own pages: it starts without whatever this process holds that opens something.
// args: the browser's command line. With a --user-data-dir, the browser's own temporary files (downloads it unpacks, its
// scoped folders) go into a folder in that profile, so they go when the profile does; else they pile up in the
// computer's temporary folder (MAC_CHROMIUM_TMPDIR is what Chrome reads on a Mac, TMPDIR elsewhere).
export function launchEnv(env = process.env, args = []) {
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => !/SUPABASE|SECRET|TOKEN|PASSW|CREDENTIAL|KEY|DATABASE|POSTGRES/i.test(k)));
  const profile = args.find((a) => typeof a === "string" && a.startsWith("--user-data-dir="))?.slice(16);
  if (profile) {
    const tmp = path.join(profile, ".tmp");
    try { fs.mkdirSync(tmp, { recursive: true }); out.TMPDIR = tmp; out.MAC_CHROMIUM_TMPDIR = tmp; } catch {}
  }
  return out;
}

export function openCdp(browser, args, { onStderr = () => {} } = {}) {
  const p = spawn(browser, [...args, "--remote-debugging-pipe"], { env: launchEnv(process.env, args), stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
  const toBrowser = p.stdio[3], fromBrowser = p.stdio[4];
  let next = 0, buf = "";
  const waiting = new Map();
  const listeners = new Set();
  let ended = null;
  const fail = (e) => {
    if (ended) return;
    ended = e;
    for (const { reject } of waiting.values()) reject(e);
    waiting.clear();
  };
  p.stderr.on("data", (d) => onStderr(String(d)));
  p.on("error", fail);
  p.on("exit", (code, signal) => fail(new Error(`the browser ended (${signal || `exit ${code}`})`)));
  toBrowser.on("error", () => {});
  fromBrowser.setEncoding("utf8"); // a character may be cut over two pieces
  fromBrowser.on("data", (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf("\0")) >= 0) {
      const raw = buf.slice(0, i);
      buf = buf.slice(i + 1);
      let m;
      try { m = JSON.parse(raw); } catch { continue; }
      if (m.id != null && waiting.has(m.id)) {
        const { resolve, reject } = waiting.get(m.id);
        waiting.delete(m.id);
        if (m.error) reject(new Error(`${m.error.message}${m.error.data ? `: ${m.error.data}` : ""}`));
        else resolve(m.result || {});
      } else if (m.method) {
        for (const f of listeners) f(m);
      }
    }
  });

  // send("Page.navigate", {url}, sessionId)
  function send(method, params = {}, sessionId) {
    if (ended) return Promise.reject(ended);
    const id = ++next;
    return new Promise((resolve, reject) => {
      waiting.set(id, { resolve, reject });
      toBrowser.write(JSON.stringify(sessionId ? { id, method, params, sessionId } : { id, method, params }) + "\0");
    });
  }

  // The next event named `method` (for `sessionId`, when given) that `test` accepts.
  function once(method, sessionId, test = () => true) {
    return new Promise((resolve, reject) => {
      const f = (m) => {
        if (m.method === method && (!sessionId || m.sessionId === sessionId) && test(m.params)) {
          listeners.delete(f);
          resolve(m.params);
        }
      };
      listeners.add(f);
      if (ended) { listeners.delete(f); reject(ended); }
    });
  }

  // A new page of width x height (CSS pixels) at `scale`, attached: {sessionId, targetId}. context: a browser context
  // of its own (Target.createBrowserContext), whose storage, cache and cookies no other page shares.
  async function page(width, height, scale = 1, context = null) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank", ...(context ? { browserContextId: context } : {}) });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    // alert(), confirm() and prompt() hold a page until somebody answers: nobody is there, so they are dismissed.
    listeners.add((m) => { if (m.method === "Page.javascriptDialogOpening" && m.sessionId === sessionId) send("Page.handleJavaScriptDialog", { accept: false }, sessionId).catch(() => {}); });
    await send("Page.enable", {}, sessionId);
    await send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: scale, mobile: false }, sessionId);
    return { sessionId, targetId };
  }

  // Goes to `url` and waits for its load event, then `settle` ms more for late paints (fonts, images, scripts).
  async function load(sessionId, url, { timeout = 30000, settle = 500 } = {}) {
    const loaded = once("Page.loadEventFired", sessionId);
    const r = await send("Page.navigate", { url }, sessionId);
    if (r.errorText) throw new Error(`could not open the page: ${r.errorText}`);
    let timer;
    await Promise.race([loaded, new Promise((resolve) => { timer = setTimeout(resolve, timeout); })]);
    clearTimeout(timer);
    if (settle) await new Promise((resolve) => setTimeout(resolve, settle));
  }

  function close() {
    try { toBrowser.write(JSON.stringify({ id: ++next, method: "Browser.close" }) + "\0"); } catch {}
    // Its helpers can hold the pipes open a minute after it ended, and with them whoever started it: let go of them
    setTimeout(() => { try { p.kill("SIGKILL"); } catch {} for (const s of p.stdio) try { s?.destroy(); } catch {} }, 1000).unref?.();
  }

  // Every event from here on, until the returned function is called.
  const on = (f) => { listeners.add(f); return () => listeners.delete(f); };

  return { process: p, send, once, on, page, load, close, get ended() { return ended; } };
}

// The hosted browser (site/lib/supabase/hosted.ts) sets this: there captures go over the protocol. Elsewhere the
// command line modes (--screenshot, --print-to-pdf, --dump-dom) stay as they are.
// The browsers that exports start, three at a time whatever asks for them: the others wait for their turn.
const AT_ONCE = 3, line = [];
let busy = 0;
export async function inTurn(fn) {
  if (busy >= AT_ONCE) await new Promise((go) => line.push(go)); else busy++;
  try { return await fn(); } finally { if (line.length) line.shift()(); else busy--; }
}

export const cdpWanted = () => process.env.OPENRENDER_BROWSER_CDP === "1";

// What is left of a command line capture's flags: not those the protocol does itself, and not the address. With any of
// those but the last two Chrome does a job of its own with the address, and quits when it is done, in the middle of ours.
const OWN_FLAGS = /^--(screenshot|print-to-pdf|print-to-pdf-no-header|no-pdf-header-footer|dump-dom|virtual-time-budget|default-background-color|timeout|window-size|force-device-scale-factor)(=|$)/;
export const protocolArgs = (args) => args.filter((a) => a.startsWith("--") && !OWN_FLAGS.test(a));

// One capture, as the command line modes take it: `url` at width x height and `scale`, after `budget` ms of virtual
// time (the page's timers run ahead; network fetches hold it), as kind "png", "jpeg", "pdf" or "dom" (the page's
// HTML). clear: a png whose page has nothing behind it. until: an expression that turns true once the page has drawn (a
// frame in a process of its own keeps its own clock, so the budget says nothing about it), waited for at most 15 s.
// settle: ms of real time to wait before the picture, for a page with so much on it that it is still being painted, or
// for what moves to come to rest. args: the browser's flags (the user data dir among them); flags the protocol does
// itself are dropped.
// Resolves with a Buffer; rejects with an Error whose `said` holds the browser's last words.
export async function capture(browser, args, opts) {
  let said = "";
  const b = openCdp(browser, protocolArgs(args), { onStderr: (d) => { said = (said + d).slice(-4000); } });
  try { return await captureIn(b, opts); } catch (e) { e.said = said; throw e; } finally { b.close(); }
}

// The frames of a page that run in a process of their own (a board or a slide in its sandboxed frame): Chrome spends the
// page's virtual time on the page alone, so a picture could be taken before such a frame had drawn a thing. Each gets the
// same budget for itself, from its own page on. done(ms): when none is still loading and each has spent its time, or
// after ms. off(): nothing is listened to any more.
async function framesTime(b, { sessionId, targetId }, budget) {
  const within = new Map([[sessionId, targetId]]), loading = new Set(), running = new Set(), heard = new Set();
  let tell = () => {};
  const watch = (s) => b.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "iframe" }] }, s);
  const time = (s, policy, more) => b.send("Emulation.setVirtualTimePolicy", { policy, ...more }, s);
  const start = (s) => Promise.all([b.send("Page.enable", {}, s), watch(s), time(s, "pause"), b.send("Runtime.runIfWaitingForDebugger", {}, s)]).catch(() => ended(s));
  const ended = (s) => { running.delete(s); tell(); };
  const off = b.on(({ method, params, sessionId: s }) => {
    if (!within.has(s)) return;
    if (method === "Target.attachedToTarget") { within.set(params.sessionId, params.targetInfo.targetId); running.add(params.sessionId); start(params.sessionId); }
    else if (method === "Target.detachedFromTarget") ended(params.sessionId);
    else if (method === "Page.frameStartedLoading") { if (params.frameId !== targetId) loading.add(params.frameId); }
    else if (method === "Page.frameStoppedLoading" || (method === "Page.frameDetached" && params.reason !== "swap")) { loading.delete(params.frameId); tell(); }
    else if (s !== sessionId && method === "Page.frameNavigated" && params.frame.id === within.get(s) && !heard.has(s)) { heard.add(s); time(s, "pauseIfNetworkFetchesPending", { budget }).catch(() => ended(s)); }
    else if (s !== sessionId && method === "Emulation.virtualTimeBudgetExpired") time(s, "advance").catch(() => {}).then(() => ended(s));
  });
  await watch(sessionId);
  const done = (ms) => new Promise((resolve) => {
    const over = setTimeout(resolve, ms);
    tell = () => { if (!loading.size && !running.size) { clearTimeout(over); resolve(); } };
    tell();
  });
  return { done, off };
}

// The same capture in a browser already running (openCdp), in browser context `context` (null: its default one). The
// browser stays; whoever started it closes it. close: the page made for it goes when it is done (many captures in one
// browser). clips: [{x, y, w, h}] in the page's pixels: a png of each of those parts instead of the whole page, an
// array of Buffers (none of the page is decoded to cut them out).
// frames: the frames in it get their time too (framesTime): for a page that only holds a frame, with no `until` to ask.
// paper: {w, h} in CSS pixels: a PDF of one page that size, no margins, as the screen shows it (a design's board).
export async function captureIn(b, { url, width, height, scale = 1, budget = 5000, kind = "png", clear = false, until = null, settle = 0, timeout = 90000, context = null, close = false, clips = null, paper = null, frames = false }) {
  const since = Date.now();
  let timer, made = null, inner = null;
  try {
    const work = (async () => {
      const { sessionId, targetId } = made = await b.page(width, height, scale, context);
      if (clear) await b.send("Emulation.setDefaultBackgroundColorOverride", { color: { r: 0, g: 0, b: 0, a: 0 } }, sessionId);
      if (kind === "pdf") await b.send("Emulation.setEmulatedMedia", { media: paper ? "screen" : "print" }, sessionId).catch(() => {});
      if (frames) inner = await framesTime(b, made, budget);
      // Time held still through the navigation, then the budget from the new page on (an about:blank spends it at once).
      await b.send("Emulation.setVirtualTimePolicy", { policy: "pause" }, sessionId);
      const r = await b.send("Page.navigate", { url }, sessionId);
      if (r.errorText) throw new Error(`could not open the page: ${r.errorText}`);
      const expired = b.once("Emulation.virtualTimeBudgetExpired", sessionId);
      await b.send("Emulation.setVirtualTimePolicy", { policy: "pauseIfNetworkFetchesPending", budget }, sessionId);
      // A fetch that never ends holds virtual time: then take what shows after the budget in real time, and more.
      await Promise.race([expired, new Promise((resolve) => setTimeout(resolve, Math.max(budget * 2, 10000)))]);
      await inner?.done(Math.max(budget * 2, 10000));
      // Time stays paused once the budget is spent; printing and painting need it running again.
      await b.send("Emulation.setVirtualTimePolicy", { policy: "advance" }, sessionId);
      for (const end = Date.now() + 15000; until && Date.now() < end;) {
        const { result } = await b.send("Runtime.evaluate", { expression: `!!(${until})`, returnByValue: true }, sessionId);
        if (result?.value) break;
        await new Promise((resolve) => setTimeout(resolve, 60));
      }
      if (settle) await new Promise((resolve) => setTimeout(resolve, settle));
      if (kind === "dom") {
        const { result } = await b.send("Runtime.evaluate", { expression: "document.documentElement.outerHTML", returnByValue: true }, sessionId);
        return Buffer.from(String(result?.value || ""));
      }
      if (kind === "pdf") {
        const { data } = await b.send("Page.printToPDF", paper
          ? { printBackground: true, preferCSSPageSize: false, paperWidth: paper.w / 96, paperHeight: paper.h / 96, marginTop: 0, marginBottom: 0, marginLeft: 0, marginRight: 0, pageRanges: "1" }
          : { printBackground: true, preferCSSPageSize: true }, sessionId);
        return Buffer.from(data, "base64");
      }
      if (clips) {
        const out = [];
        for (const c of clips) out.push(Buffer.from((await b.send("Page.captureScreenshot", { format: "png", clip: { x: c.x, y: c.y, width: c.w, height: c.h, scale: 1 } }, sessionId)).data, "base64"));
        return out;
      }
      const { data } = await b.send("Page.captureScreenshot", { format: kind === "jpeg" ? "jpeg" : "png", ...(kind === "jpeg" ? { quality: 90 } : {}) }, sessionId);
      return Buffer.from(data, "base64");
    })();
    const out = await Promise.race([work, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no ${kind} after ${Math.round(timeout / 1000)} s`)), timeout); })]);
    if (!clips && !out.length) throw new Error(`an empty ${kind}`);
    return out;
  } catch (e) {
    throw new Error(`${e.message} (after ${((Date.now() - since) / 1000).toFixed(1)} s)`);
  } finally {
    clearTimeout(timer);
    inner?.off();
    if (close && made?.targetId) await b.send("Target.closeTarget", { targetId: made.targetId }).catch(() => {});
  }
}
