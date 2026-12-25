// OpenRender: a tool server a render may use that is reached by its address (MCP over streamable HTTP), as another
// company's or one that already runs here. Nothing is started for it. No dependencies.
//
//   addressOf(text)      -> the address as kept, or throws why it can't be one: https, or http at home (this computer, the
//                           local network); no name and password in it
//   shownAddress(url)    -> how it is shown: up to its host. Many providers put the secret in the path or after the ?
//   connectAddress(s, opt) -> the same small thing runtime-mcp.mjs has for a server it started: request(method, params, ms,
//                           signal), ready, touch(), stop(), waiting, dead
//     s      {name, url, key}: key goes along as "Authorization: Bearer <key>", to this address only (a redirect isn't followed)
//     opt    {McpError, protocol, answerMax, idleMs, startMs, gone()}
import net from "node:net";

export class AddressError extends Error { constructor(message) { super(message); this.status = 400; } }

// This computer or the network it is on: there http is as good as it gets.
export function atHome(host) {
  const h = String(host || "").toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (net.isIPv4(h)) { const [a, b] = h.split(".").map(Number); return a === 127 || a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b < 32); }
  if (net.isIPv6(h)) return h === "::1" || /^f[cd]/.test(h) || /^fe[89ab]/.test(h);
  return h === "localhost" || /\.(localhost|local)$/.test(h) || (h !== "" && !h.includes("."));
}
export function addressOf(text) {
  let u;
  try { u = new URL(String(text ?? "").trim()); } catch { throw new AddressError("That isn't an address. It looks like https://example.com/mcp."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new AddressError("That isn't a web address. It looks like https://example.com/mcp.");
  if (u.protocol === "http:" && !atHome(u.hostname)) throw new AddressError("An address on the internet has to start with https://.");
  if (u.username || u.password) throw new AddressError("Put the key in its own field, not in the address.");
  u.hash = "";
  if (u.href.length > 2000) throw new AddressError("That address is too long.");
  return u.href;
}

export function shownAddress(url) { const u = new URL(url); return u.origin + (u.pathname === "/" && !u.search ? "" : "/…"); }

export function connectAddress(s, { McpError, protocol, answerMax, idleMs, startMs, gone = () => {} }) {
  const c = { waiting: new Map(), next: 1, dead: false, idle: null };
  let session = null, spoken = protocol;
  const failed = (why) => new McpError("server_failed", why);
  c.stop = (why = "The tool's server stopped.") => {
    if (c.dead) return;
    c.dead = true;
    clearTimeout(c.idle);
    gone();
    for (const w of c.waiting.values()) w(failed(why));
    c.waiting.clear();
    if (session) fetch(s.url, { method: "DELETE", redirect: "manual", headers: headers(), signal: AbortSignal.timeout(3000) }).then((r) => r.body?.cancel(), () => {});
  };
  const headers = () => ({
    "content-type": "application/json", accept: "application/json, text/event-stream", "user-agent": "openrender",
    ...(s.key ? { authorization: `Bearer ${s.key}` } : {}), ...(session ? { "mcp-session-id": session, "mcp-protocol-version": spoken } : c.met ? { "mcp-protocol-version": spoken } : {}),
  });
  const post = (m, signal) => fetch(s.url, { method: "POST", redirect: "manual", headers: headers(), body: JSON.stringify({ jsonrpc: "2.0", ...m }), signal });
  const tell = (m) => post(m, AbortSignal.timeout(10000)).then((r) => r.body?.cancel(), () => {});
  const plainId = (v) => typeof v === "number" || (typeof v === "string" && v.length <= 100);

  // The answer to rid in what came back: one JSON message (or a few), or a stream of them that may carry others first.
  async function answer(r, rid) {
    if (r.status >= 300 && r.status < 400) throw failed("That address sends on to another one. Use the one it ends at.");
    if (r.status === 401 || r.status === 403) throw failed(s.key ? "The tool's server doesn't take this key." : "The tool's server wants a key.");
    if (r.status === 404 && session) { const why = "The tool's server dropped the connection. Try again."; c.stop(why); throw failed(why); }
    if (r.status === 404 || r.status === 405) throw failed("There's no tool server at that address.");
    if (!r.ok) throw failed(`The tool's server answered with an error (${r.status}).`);
    const type = String(r.headers.get("content-type") || "").toLowerCase(), stream = type.includes("text/event-stream");
    if (!stream && !type.includes("json")) throw failed("There's no tool server at that address.");
    const given = r.headers.get("mcp-session-id");
    if (!session && given && /^[\x21-\x7e]{1,512}$/.test(given)) session = given;
    const mine = (text) => {
      let m;
      try { m = JSON.parse(text); } catch { return null; }
      for (const x of Array.isArray(m) ? m : [m]) {
        if (!x || typeof x !== "object") continue;
        // It may ask too (for a model, for files): nothing is given.
        if (typeof x.method === "string") { if (plainId(x.id)) tell(x.method === "ping" ? { id: x.id, result: {} } : { id: x.id, error: { code: -32601, message: "not available" } }); continue; }
        if (x.id === rid) return x;
      }
      return null;
    };
    const dec = new TextDecoder();
    let text = "", size = 0;
    if (!r.body) throw failed("The answer from the tool's server couldn't be read.");
    for await (const part of r.body) {
      if ((size += part.length) > answerMax) throw failed("The answer from the tool's server was too long.");
      text += dec.decode(part, { stream: true });
      if (!stream) continue;
      for (let i; (i = text.search(/\r?\n\r?\n/)) >= 0;) {
        const data = text.slice(0, i).split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
        text = text.slice(i).replace(/^\r?\n\r?\n/, "");
        const m = data && mine(data);
        if (m) return m;      // (leaving the loop lets go of the stream)
      }
    }
    const m = stream ? null : mine(text);
    if (!m) throw failed("The answer from the tool's server couldn't be read.");
    return m;
  }

  c.request = async (method, params, ms, signal) => {
    if (c.dead) throw failed("The tool's server stopped.");
    if (signal?.aborted) throw new McpError("cancelled", "The call was cancelled.", 499);
    const rid = c.next++, off = new AbortController();
    let why = null;
    const end = (e) => { why ||= e; off.abort(); };
    const timer = setTimeout(() => end(new McpError("timeout", "The tool's server took too long to answer.", 504)), ms);
    const onAbort = () => end(new McpError("cancelled", "The call was cancelled.", 499));
    signal?.addEventListener("abort", onAbort);
    c.waiting.set(rid, end);
    c.touch();
    try {
      const m = await answer(await post({ id: rid, method, params }, off.signal), rid);
      if (m.error) throw new McpError("tool_failed", typeof m.error?.message === "string" && m.error.message ? m.error.message.slice(0, 500) : "The tool's server answered with an error.");
      return m.result;
    } catch (e) {
      if (why && !c.dead) tell({ method: "notifications/cancelled", params: { requestId: rid } });
      throw why || (e instanceof McpError ? e : failed("The tool's server can't be reached."));
    } finally { clearTimeout(timer); signal?.removeEventListener("abort", onAbort); c.waiting.delete(rid); }
  };
  c.touch = () => { clearTimeout(c.idle); c.idle = setTimeout(() => (c.waiting.size ? c.touch() : c.stop()), idleMs); c.idle.unref?.(); };
  c.touch();
  c.ready = (async () => {
    const r = await c.request("initialize", { protocolVersion: protocol, capabilities: {}, clientInfo: { name: "openrender", title: "OpenRender", version: "1" } }, startMs);
    if (typeof r?.protocolVersion === "string" && /^[\w.-]{1,40}$/.test(r.protocolVersion)) spoken = r.protocolVersion;
    c.met = true;
    await tell({ method: "notifications/initialized" });
  })();
  c.ready.catch(() => c.stop());
  return c;
}
