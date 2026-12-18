// A browser driven over the DevTools protocol on a pipe (--remote-debugging-pipe): fd 3 carries commands to it,
// fd 4 its answers and events, each a JSON message ended by a NUL byte. The serverless Chromium paints this way;
// its --screenshot command line mode hangs there.
import { spawn } from "node:child_process";

export function openCdp(browser, args, { onStderr = () => {} } = {}) {
  const p = spawn(browser, [...args, "--remote-debugging-pipe"], { stdio: ["ignore", "ignore", "pipe", "pipe", "pipe"] });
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

  // A new page of width x height (CSS pixels) at `scale`, attached: {sessionId, targetId}.
  async function page(width, height, scale = 1) {
    const { targetId } = await send("Target.createTarget", { url: "about:blank" });
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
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
    setTimeout(() => { try { p.kill("SIGKILL"); } catch {} }, 1000).unref?.();
  }

  return { process: p, send, once, page, load, close, get ended() { return ended; } };
}
