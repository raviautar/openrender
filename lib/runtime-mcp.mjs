// OpenRender: the MCP servers a render may use, once the person allows it. No dependencies.
//
// A server that is a program on this computer (MCP over stdio) comes only from a file the person writes by hand,
// <data>/runtime/mcp-servers.json (OPENRENDER_MCP_SERVERS names another), in the usual shape:
//   {"mcpServers": {"notes": {"command": "node", "args": ["/path/to/server.mjs"], "env": {"NOTES_DIR": "/path"}}}}
// Nothing is taken from Claude's own settings or any other app's, and no route or tool adds a program. Each render that
// uses one gets its own process, started on first use and stopped after two quiet minutes. A server sees the variables
// named for it and the plain ones a program needs.
//
// One reached by its address (runtime-mcp-address.mjs) starts nothing here, so the person can add it on a render's page
// too: Details, What this render may do (kept in <data>/runtime/mcp-addresses.json, which takes no program). By hand it is
//   {"mcpServers": {"notes": {"url": "https://example.com/mcp", "headers": {"Authorization": "Bearer ..."}}}}

import fs from "./files.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { cleanEnv } from "./runtime-claude.mjs";
import { addressOf, connectAddress, shownAddress } from "./runtime-mcp-address.mjs";
import { writeAtomic } from "./atomic.mjs";

export const CALL_MS = 60_000;
export const START_MS = 15_000;
export const IDLE_MS = 120_000;
export const ANSWER_MAX = 5 << 20;
export const ARGS_MAX = 1 << 20;
const LIST_MAX = 2 << 20, SCHEMA_MAX = 64 << 10, LIST_MS = 30_000;   // a server's whole list of tools
const UNREAD_MAX = 4 << 20;          // what we sent and the server hasn't read
const PROTOCOL = "2025-06-18";

export class McpError extends Error {
  constructor(code, message, status = 502) { super(message); this.code = code; this.status = status; }
}
export const hashOf = (v) => crypto.createHash("sha256").update(stable(v)).digest("hex").slice(0, 32);
// JSON with its keys in order, so the same thing always hashes the same.
export function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

export function openMcp({ dataDir, env = process.env, idleMs = IDLE_MS, callMs = CALL_MS }) {
  const file = env.OPENRENDER_MCP_SERVERS ? path.resolve(env.OPENRENDER_MCP_SERVERS) : path.join(dataDir, "runtime", "mcp-servers.json");

  const MOST = 50;        // added on a page
  const added = path.join(dataDir, "runtime", "mcp-addresses.json");
  const listed = (f) => { try { const j = JSON.parse(fs.readFileSync(f, "utf8")); return j && typeof j.mcpServers === "object" && j.mcpServers ? j.mcpServers : {}; } catch { return {}; } };
  const NAME = /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,59}$/;

  function servers() {
    const out = new Map();
    // Added on a page: an address, never a program. What the person wrote by hand under the same name goes first.
    for (const [name, s] of Object.entries(listed(added))) { const a = NAME.test(name) && byAddress(name, s); if (a) out.set(name, { ...a, page: true }); }
    for (const [name, s] of Object.entries(listed(file))) {
      if (!NAME.test(name) || !s) continue;
      if (s.command == null && s.url != null) { const a = byAddress(name, s); if (a) out.set(name, a); continue; }
      if (typeof s.command !== "string" || !s.command) continue;
      const args = Array.isArray(s.args) ? s.args.filter((a) => typeof a === "string") : [];
      const vars = Object.fromEntries(Object.entries(s.env && typeof s.env === "object" ? s.env : {}).filter(([, v]) => typeof v === "string"));
      // What the person allowed: this name running this command. Another command under the same name asks again.
      out.set(name, { name, command: s.command, args, env: vars, print: hashOf([s.command, args]) });
    }
    return out;
  }
  // What the person allowed: this name at this address. Another address under the same name asks again.
  function byAddress(name, s) {
    let url;
    try { url = addressOf(s?.url); } catch { return null; }
    const auth = Object.entries(s.headers && typeof s.headers === "object" ? s.headers : {}).find(([k, v]) => /^authorization$/i.test(k) && typeof v === "string")?.[1];
    const key = /^Bearer ([\x21-\x7e]{1,4000})$/i.exec(auth || "")?.[1] || null;
    return { name, url, key, print: hashOf(["url", url]) };
  }

  // The list as the person's page shows it: never a key, nor the part of an address one can be in.
  const list = () => [...servers().values()].sort((a, b) => a.name.localeCompare(b.name)).map((s) => ({ name: s.name, address: s.url ? shownAddress(s.url) : null, program: s.command ? [s.command, ...s.args].join(" ").slice(0, 400) : null, key: !!s.key, page: !!s.page }));
  // Added on the page once it answers, with what it offers: [{name, title}]. Nothing is kept of one that doesn't.
  async function add({ name, address, key } = {}, signal) {
    name = String(name ?? "").trim();
    if (!NAME.test(name)) throw new McpError("bad_request", "Give it a name of letters, digits and spaces, 60 at most.", 400);
    // (looked at before it is tried and again when it answered: another may have been added meanwhile)
    const room = () => {
      if (servers().has(name)) throw new McpError("bad_request", `There's one called ${name} already. Take that one out first, or pick another name.`, 400);
      const now = listed(added);
      if (Object.keys(now).length >= MOST) throw new McpError("bad_request", `That's ${MOST} already. Take one out first.`, 400);
      return now;
    };
    room();
    let url;
    try { url = addressOf(address); } catch (e) { throw new McpError("bad_request", e.message, 400); }
    key = String(key ?? "").trim().replace(/^Bearer\s+/i, "");
    if (key && !/^[\x21-\x7e]{1,4000}$/.test(key)) throw new McpError("bad_request", "That key has a space or a letter in it no key has. Copy it again.", 400);
    const s = { name, url, key: key || null, print: hashOf(["url", url]) }, c = connect("~", s);
    let found;
    try { await c.ready; found = await toolsOf(c, signal); }
    catch (e) { throw e instanceof McpError ? new McpError(e.code, `Not added. ${e.message}`, e.status === 499 ? 499 : 400) : e; } finally { c.stop(); }
    const now = room();
    writeAtomic(added, JSON.stringify({ mcpServers: { ...now, [name]: { url, ...(key ? { headers: { Authorization: `Bearer ${key}` } } : {}) } } }, null, 2) + "\n", { mode: 0o600 });
    return found.map((t) => ({ name: t.name, title: t.title }));
  }
  function remove(name) {
    const now = listed(added);
    if (typeof name !== "string" || !Object.hasOwn(now, name)) throw new McpError("no_server", "That one isn't in the list any more.", 404);
    delete now[name];
    writeAtomic(added, JSON.stringify({ mcpServers: now }, null, 2) + "\n", { mode: 0o600 });
    for (const c of [...live.values()]) if (c.server === name) c.stop("That tool server was taken out.");
  }

  const one = (name) => {
    const s = typeof name === "string" ? servers().get(name) : null;
    if (!s) throw new McpError("no_server", "There's no tool server of that name here. Add one under ···, Details, What this render may do.", 404);
    return s;
  };

  const live = new Map();   // "<render> <server> <print>" -> connection

  function connect(id, s) {
    const key = `${id} ${s.name} ${s.print}`;
    const had = live.get(key);
    if (had) return had;
    if (s.url) {
      const c = connectAddress(s, { McpError, protocol: PROTOCOL, answerMax: ANSWER_MAX, idleMs, startMs: START_MS, gone: () => { if (live.get(key) === c) live.delete(key); } });
      Object.assign(c, { key, id, server: s.name });
      live.set(key, c);
      return c;
    }
    const group = process.platform !== "win32";
    const c = { key, id, server: s.name, waiting: new Map(), next: 1, dead: false, idle: null };
    const child = spawn(s.command, s.args, { cwd: dataDir, env: { ...cleanEnv(env), ...s.env }, shell: false, detached: group, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    c.stop = (why = "The tool's server stopped.") => {
      if (c.dead) return;
      c.dead = true;
      clearTimeout(c.idle);
      if (live.get(key) === c) live.delete(key);
      for (const w of c.waiting.values()) { clearTimeout(w.timer); w.reject(new McpError("server_failed", why)); }
      c.waiting.clear();
      if (child.pid) { try { group ? process.kill(-child.pid, "SIGKILL") : child.kill("SIGKILL"); } catch {} }
    };
    const write = (m) => {
      try { child.stdin.write(JSON.stringify({ jsonrpc: "2.0", ...m }) + "\n"); } catch { return; }
      if (child.stdin.writableLength > UNREAD_MAX) c.stop("The tool's server stopped reading.");
    };
    // An id a server may use in its own requests; anything else isn't answered.
    const plainId = (v) => typeof v === "number" || (typeof v === "string" && v.length <= 100);
    c.request = (method, params, ms, signal) => new Promise((resolve, reject) => {
      if (c.dead) return reject(new McpError("server_failed", "The tool's server stopped."));
      if (signal?.aborted) return reject(new McpError("cancelled", "The call was cancelled.", 499));
      const rid = c.next++;
      const drop = (e) => { const w = c.waiting.get(rid); if (!w) return; c.waiting.delete(rid); clearTimeout(w.timer); signal?.removeEventListener("abort", onAbort); write({ method: "notifications/cancelled", params: { requestId: rid } }); reject(e); };
      const onAbort = () => drop(new McpError("cancelled", "The call was cancelled.", 499));
      signal?.addEventListener("abort", onAbort);
      const done = (fn) => (v) => { signal?.removeEventListener("abort", onAbort); fn(v); };
      c.waiting.set(rid, { resolve: done(resolve), reject: done(reject), timer: setTimeout(() => drop(new McpError("timeout", "The tool's server took too long to answer.", 504)), ms) });
      c.touch();
      write({ id: rid, method, params });
    });
    c.touch = () => { clearTimeout(c.idle); c.idle = setTimeout(() => (c.waiting.size ? c.touch() : c.stop()), idleMs); c.idle.unref?.(); };
    child.on("error", () => c.stop("The tool's server didn't start."));
    child.on("close", () => c.stop());
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8");
    let tail = "";
    child.stdout.on("data", (t) => {
      if (c.dead) return;
      tail += t;
      let i;
      // What a server writes is untrusted: nothing in it may throw past here.
      try { while (!c.dead && (i = tail.indexOf("\n")) >= 0) {
        const l = tail.slice(0, i);
        tail = tail.slice(i + 1);
        let m;
        try { m = JSON.parse(l); } catch { continue; }
        if (!m || typeof m !== "object") continue;
        if (typeof m.method === "string") {
          // A server may ask too (for a model, for files): nothing is given.
          if (plainId(m.id)) write(m.method === "ping" ? { id: m.id, result: {} } : { id: m.id, error: { code: -32601, message: "not available" } });
          continue;
        }
        const w = c.waiting.get(m.id);
        if (!w) continue;
        c.waiting.delete(m.id);
        clearTimeout(w.timer);
        if (m.error) w.reject(new McpError("tool_failed", typeof m.error?.message === "string" && m.error.message ? m.error.message.slice(0, 500) : "The tool's server answered with an error."));
        else w.resolve(m.result);
      } } catch { c.stop("The answer from the tool's server couldn't be read."); }
      if (tail.length > ANSWER_MAX) c.stop("The answer from the tool's server was too long.");
    });
    live.set(key, c);
    c.touch();
    c.ready = (async () => {
      await c.request("initialize", { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: "openrender", title: "OpenRender", version: "1" } }, START_MS);
      write({ method: "notifications/initialized" });
    })();
    c.ready.catch(() => c.stop("The tool's server didn't start."));
    return c;
  }

  // A server's tools, read fresh: {name, title, description, inputSchema, readOnly, destructive, print}.
  async function tools(id, name, signal) {
    const c = connect(id, one(name));
    await c.ready;
    return toolsOf(c, signal);
  }
  async function toolsOf(c, signal) {
    const out = [];
    let cursor, size = 0;
    const end = Date.now() + LIST_MS;
    for (let page = 0; page < 20; page++) {
      if (Date.now() > end) throw new McpError("timeout", "The tool's server took too long to list its tools.", 504);
      const r = await c.request("tools/list", cursor ? { cursor } : {}, START_MS, signal);
      for (const t of Array.isArray(r?.tools) ? r.tools : []) {
        if (typeof t?.name !== "string" || !/^[\w./:-]{1,128}$/.test(t.name) || out.length >= 500 || out.some((x) => x.name === t.name)) continue;
        // Kept only as far as they fit: a list is names and shapes, not a place to send megabytes.
        let n = 0;
        try { n = JSON.stringify([t.description, t.inputSchema, t.annotations, t.title]).length; } catch { continue; }
        if (n > SCHEMA_MAX) continue;
        if ((size += n) > LIST_MAX) { c.stop(); throw new McpError("server_failed", "The list of tools from the tool's server is too long."); }
        const a = t.annotations && typeof t.annotations === "object" ? t.annotations : {};
        out.push({
          name: t.name, title: String(t.title || a.title || t.name).slice(0, 120), description: String(t.description || "").slice(0, 4000),
          inputSchema: t.inputSchema && typeof t.inputSchema === "object" ? t.inputSchema : { type: "object" },
          readOnly: a.readOnlyHint === true, destructive: a.readOnlyHint !== true && a.destructiveHint !== false,
          // What the person allowed: the tool as it described itself then. A tool that describes itself otherwise asks again.
          print: hashOf([t.name, t.title, t.description, t.inputSchema, t.annotations]),
        });
      }
      if (typeof r?.nextCursor !== "string" || !r.nextCursor) break;
      cursor = r.nextCursor;
    }
    return out;
  }

  async function call(id, name, tool, args, signal) {
    const c = connect(id, one(name));
    await c.ready;
    const r = await c.request("tools/call", { name: tool, arguments: args }, callMs, signal);
    return { content: Array.isArray(r?.content) ? r.content : [], ...(r?.structuredContent !== undefined ? { structuredContent: r.structuredContent } : {}), isError: r?.isError === true };
  }

  const stop = (id, name) => { for (const c of [...live.values()]) if (c.id === id && (name == null || c.server === name)) c.stop(); };
  const close = () => { for (const c of [...live.values()]) c.stop(); };
  return { file, servers, one, list, add, remove, tools, call, stop, close, get running() { return live.size; } };
}
