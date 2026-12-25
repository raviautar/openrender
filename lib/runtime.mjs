// OpenRender: what a render can do beyond its own frame: ask Claude, keep data between visits, use MCP servers.
// No dependencies. The render's code is untrusted: it runs in a sandboxed frame and only sends messages to the page
// around it (viewer/render-bridge.js in the frame, viewer/render-host.js in the page). The page calls these routes.
//
//   GET    /api/artifacts/<id>/runtime                    {claude, servers, code, storage, limits}  what is allowed and saved
//   POST   /api/artifacts/<id>/runtime/ask                {what: claude | server | tool | files, server?, tool?, args?, hash}
//                                                         {allowed: true} or {ask, what, author, ...}: what to show the person;
//                                                         what: files answers kept {files, bytes} too, what is there already
//   POST   /api/artifacts/<id>/runtime/allow              {ask, once?}  the person said yes to that question: {allowed, pass?}
//   DELETE /api/artifacts/<id>/runtime/allow              {what?, server?, tool?}  takes it back (everything, with no what)
//   POST   /api/artifacts/<id>/runtime/claude             {hash, prompt | messages, system?, schema?, model?}
//                                                         one JSON object a line: {text} as it comes, then {done, text, data?} or {error: {code, message}}
//   GET    /api/artifacts/<id>/runtime/servers?hash=      {servers: [{name, allowed}]}
//   GET    /api/artifacts/<id>/runtime/tool-servers       {servers: [{name, address, program, key: has one, page}]}: all a render may ask
//                                                         for; the person at this computer only, on the page
//   POST   /api/artifacts/<id>/runtime/tool-servers       {name, address, key?}  adds one by its address once it answers: {servers, tools}
//   DELETE /api/artifacts/<id>/runtime/tool-servers       {name}  takes out one added so
//   POST   /api/artifacts/<id>/runtime/tools              {hash, server}  {tools: [...]}
//   POST   /api/artifacts/<id>/runtime/call               {hash, server, tool, args, pass?}  {content, structuredContent?, isError}
//   GET    /api/artifacts/<id>/runtime/storage?scope=personal|shared&key=   {key, value, shared}; 404 when it isn't there
//   GET    /api/artifacts/<id>/runtime/storage?scope=&prefix=               {keys, entries}
//   PUT    /api/artifacts/<id>/runtime/storage            {scope, key, value}
//   DELETE /api/artifacts/<id>/runtime/storage?scope=&key=                  one key; without a key, the whole scope (or scope=all);
//          keep=1 (an agent's): it can come back for 30 days; set=<token> puts what one call takes out together
//   PUT    /api/artifacts/<id>/runtime/cleared            {restore: true, set?}  what an agent cleared or took out, data and files: the
//                                                         set named, or the last: {data?: {back, kept}, files?: {back, kept}, left}
// Files it keeps (lib/runtime-files.mjs). With hash=<the running code> it is the render asking, which needs the person's
// yes; without one it is the person (Details) or an agent, on this computer only. An agent says as=agent&agent=<its name> (name is the file's), and what
// it deletes can be put back for 30 days (keep=1); set=<token> puts what one call of it deletes together.
//   GET    /api/artifacts/<id>/runtime/files?scope=personal|shared&hash=    {files: [{id, name, type, size, at, shared, by, canDelete, picture}],
//                                                         shared, access: yes | ask | no, kept, used, room}
//   GET    /api/artifacts/<id>/runtime/files?scope=all    everybody's (each with scope and byName): {files, visitors, total, limits, free,
//                                                         cleared: [{set, files, bytes, at, until, by}]}
//   POST   /api/artifacts/<id>/runtime/files?scope=&name=&hash=&client=     the file as the body: 201 and its entry; 200 with already: true
//                                                         when the same one is there
//   GET    /api/artifacts/<id>/runtime/files/<f>?hash=    its bytes, always as a download; X-OpenRender-Type says what it is
//   DELETE /api/artifacts/<id>/runtime/files/<f>?hash=&client=              {id, deleted}
//   GET, PUT /api/artifacts/<id>/runtime/files/<f>/preview?hash=            a picture's small JPEG; 404 no_preview when nobody made one yet
//   DELETE /api/artifacts/<id>/runtime/files?scope=personal|shared|visitors|all   {cleared, bytes}
//   PUT    /api/artifacts/<id>/runtime/files              {restore: true, set?}  {back, kept?}: what an agent cleared, the last when no set
//   DELETE /api/artifacts/<id>/runtime/files?cleared=<set>                  deletes a cleared set for good (the person only)
//
// Who may call them. A browser must be on this server's own page: a request with another Origin ("null" is a
// sandboxed frame) or from another site is refused. Asking, allowing, Claude and MCP also need that page's Origin, so
// no agent tool and no command line grants anything by accident. They work only at this computer's own address: at the
// public address nobody can spend the person's Claude usage or reach their servers, unless OPENRENDER_RUNTIME_PUBLIC=1.
// A proxy in front has to pass Host on or add one of the usual headers (X-Forwarded-For, X-Real-IP, Via...): one that
// does neither makes its visitors look like the person. Our own headless browser, which takes pictures and prints, has
// no person in front of it, so it may not ask for anything either.
//
// Permissions are kept in <data>/runtime/allowed/<id>.json, outside the render's folder, so a duplicate, an import or a file
// write never carries one. They belong to the code the person said yes to, and to who wrote it:
//   - the same author changing the code keeps them; so does the person changing it themselves
//   - anyone else changing it ends them all: another agent, a file edited on disk, an older version brought back
//   - deleting the render ends them; a running question, call or upload stops with its permission
// Every check compares the code the page is running (hash) with the code saved now, so a frame that still runs older
// code can't use what was allowed for the newer one.

import fs from "./files.mjs";
import { writeAtomic, diskError } from "./atomic.mjs";
import path from "node:path";
import crypto from "node:crypto";
import { StoreError } from "./store.mjs";
import { openRuntimeStorage, VALUE_MAX, TOTAL_MAX, KEY_MAX } from "./runtime-storage.mjs";
import { openRuntimeFiles, PREVIEW_MAX } from "./runtime-files.mjs";
import { askClaude, buildQuestion, findClaude, shallow, plain, ClaudeError, TEXT_MAX } from "./runtime-claude.mjs";
import { splitHost, listedHost, askedHere } from "./gate.mjs";
import { openMcp, hashOf, McpError, ARGS_MAX } from "./runtime-mcp.mjs";
import { shownAddress } from "./runtime-mcp-address.mjs";

export const LIMITS = {
  perMinute: 10, perDay: 200, atOnce: 2, waiting: 8, everyone: 4,     // questions to Claude
  callsPerMinute: 60, callsAtOnce: 4,                                  // MCP calls
  writesPerMinute: 600,                                                // storage writes; and files added or deleted
  uploadsAtOnce: 4, visitorUploads: 12,                                // of one reader; of all visitors together
};
const ASK_MS = 5 * 60_000, PASS_MS = 60_000;
const CLAUDE_BODY = 30 << 20;

function refuse(status, code, message) {
  const e = new StoreError(status, message);
  e.data = { code };
  return e;
}
// Nobody we know (a change on disk) is never the same nobody twice.
const samePerson = (a, b) => a?.name === b?.name && a?.kind === b?.kind && a?.kind !== "file";
const local = (host) => /^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/i.test(host || "");

// shared: the server belongs to a site many people use (createApp's secret). Its claude, its sign-in and its tool servers
// are its owner's, whatever name a request comes under, so a render there has none of this.
// codeOf(id, since?) -> {hash, author: {name, kind}, authors?: [...], restored?, version?}, or null for a render with no runtime.
// author: who changed the code last. authors: everyone who changed it since the version `since`, where versions are kept.
// user(): the person's name. files: what openRuntimeFiles takes.
export function openRuntime({ store, dataDir, shared = false, emit = () => {}, codeOf, env = process.env, limits = {}, now = Date.now, claudeMs, mcp: mcpOptions = {}, user = () => "You", files: filesOptions = {} }) {
  const L = { ...LIMITS, ...limits };
  const storage = openRuntimeStorage({ store });
  const files = openRuntimeFiles({ store, env, now, ...filesOptions });
  const mcp = openMcp({ dataDir, env, ...mcpOptions });
  const DIR = path.join(dataDir, "runtime", "allowed");
  const fileOf = (id) => path.join(DIR, `${id}.json`);

  // ---------- who is asking

  function guard(req, { page = false } = {}) {
    const host = String(req.headers.host || "").toLowerCase();
    const origin = req.headers.origin;
    const site = req.headers["sec-fetch-site"];
    if (site && site !== "same-origin" && site !== "none") throw refuse(403, "not_allowed", "Only this render's own page can do that.");
    if (origin != null) {
      let from = null;
      try { from = new URL(origin).host.toLowerCase(); } catch {}
      if (!from || from !== host) throw refuse(403, "not_allowed", "Only this render's own page can do that.");
    }
    // Another name that points at this computer is somebody else's page.
    if (!local(host) && !listedHost(splitHost(host), env)) throw refuse(403, "not_allowed", "Only this render's own page can do that.");
    const here = askedHere(req);
    if (page) {
      // A page's own GET (its connectors' list) carries no Origin: the browser's sec-fetch-site says the same thing.
      if ((origin == null && site !== "same-origin") || /headless/i.test(req.headers["user-agent"] || "")) throw refuse(403, "not_allowed", "Only the person can allow that, on the render's page.");
      if (!here && env.OPENRENDER_RUNTIME_PUBLIC !== "1") throw refuse(403, "not_here", "Claude and connected tools work only on the computer OpenRender runs on.");
    }
    return here;
  }
  // Whether what a render saved for the person may be shown to who asks: on this computer only.
  const mine = (req) => { try { return !shared && guard(req); } catch { return false; } };
  // Whose personal data: the person's on this computer, a visitor's own at the public address.
  function reader(req, here) {
    if (here) return "me";
    const v = String(req.headers["x-openrender-visitor"] || "");
    if (!/^[A-Za-z0-9]{8,32}$/.test(v)) throw refuse(403, "not_allowed", "Open the render's page to use its saved data.");
    return `v-${v}`;
  }

  // ---------- permissions

  const running = new Map();       // id -> Set(AbortController)
  const asks = new Map(), passes = new Map();   // token -> what it is for
  const token = () => crypto.randomBytes(18).toString("base64url");
  const sweep = (m) => { const t = now(); for (const [k, v] of m) if (v.until < t) m.delete(k); };

  function readGrants(id) {
    try {
      const g = JSON.parse(fs.readFileSync(fileOf(id), "utf8"));
      if (g && typeof g.hash === "string" && Array.isArray(g.by)) return { claude: null, files: null, servers: {}, tools: {}, ...g };
    } catch {}
    return null;
  }
  function writeGrants(id, g) {
    fs.mkdirSync(DIR, { recursive: true, mode: 0o700 });
    writeAtomic(fileOf(id), JSON.stringify(g, null, 1) + "\n", { mode: 0o600 });
  }
  // what: files for uploads only, else whatever runs but those; left out, all of it. What an agent or the person adds
  // themselves ("own") hangs on no permission: it stops only with the render (gone).
  function stopRunning(id, what = null, gone = false) {
    for (const c of running.get(id) || []) if (c.what === "own" ? gone : !what || (what === "files") === (c.what === "files")) c.abort();
    if (what !== "files") mcp.stop(id);
  }
  function endAll(id, { gone = false } = {}) {
    const had = fs.existsSync(fileOf(id));
    fs.rmSync(fileOf(id), { force: true });
    for (const m of [asks, passes]) for (const [k, v] of m) if (v.id === id) m.delete(k);
    stopRunning(id, null, gone);
    if (had) emit({ type: "runtime", id, change: "permissions" });
  }
  const codeNow = (id, since = null) => {
    const c = codeOf(id, since);
    if (!c || typeof c.hash !== "string" || !c.hash) throw refuse(400, "not_here", "Only a web page, a React component or a dashboard keeps data of its own; this kind of render can't.");
    return { hash: c.hash, author: c.author || { name: "Unknown", kind: "file" }, authors: c.authors?.length ? c.authors : [c.author || { name: "Unknown", kind: "file" }], restored: !!c.restored, version: c.version || null };
  };
  // The permissions that hold for the code as it is now; ends them when someone else changed it.
  function grants(id) {
    const g = readGrants(id);
    if (!g) return null;
    const code = codeNow(id, g.version || null);
    const a = store.get(id);
    if (g.createdAt !== (a.createdAt || null)) { endAll(id); return null; }
    if (g.hash === code.hash) return g;
    const keeps = !code.restored && code.authors.every((x) => x.kind === "person" || g.by.some((b) => samePerson(b, x)));
    if (!keeps) { endAll(id); return null; }
    g.hash = code.hash;
    g.version = code.version;
    writeGrants(id, g);
    return g;
  }
  // The page's code is the saved code. An older version, or a page not yet reloaded, is refused.
  function sameCode(id, hash) {
    if (store.get(id).readOnly) throw refuse(403, "read_only", "This render is read-only, so it can't do that.");
    const code = codeNow(id);
    if (typeof hash !== "string" || hash !== code.hash) throw refuse(409, "changed", "The render changed. Reload it and try again.");
    return code;
  }
  const toolKey = (server, tool) => `${server}\n${tool}`;
  const serverAllowed = (g, s) => !!g && Object.hasOwn(g.servers, s.name) && g.servers[s.name].print === s.print;
  const toolAllowed = (g, s, t) => serverAllowed(g, s) && Object.hasOwn(g.tools, toolKey(s.name, t.name)) && g.tools[toolKey(s.name, t.name)].print === t.print;

  function needs(code, message) { return refuse(403, code, message); }

  // What a request names is text, or it names nothing.
  const word = (v) => (typeof v === "string" ? v : "");

  async function ask(id, b, signal, here) {
    if (b.what === "files") filesWork(id, here);
    const code = sameCode(id, b.hash);
    rate("ask", id, L.callsPerMinute, 0, "This render is asking too often. Wait a minute.");
    const g = grants(id);
    const q = { id, hash: code.hash, what: b.what, until: now() + ASK_MS };
    const show = { what: b.what, author: code.author };
    if (b.what === "claude") {
      if (g?.claude) return { allowed: true };
      show.ready = !!findClaude(env);
    } else if (b.what === "files") {
      if (g?.files) return { allowed: true };
      show.kept = files.kept(id);
    } else if (b.what === "server") {
      const s = mcp.one(b.server);
      if (serverAllowed(g, s)) return { allowed: true };
      Object.assign(q, { server: s.name, print: s.print });
      Object.assign(show, { server: s.name, ...(s.url ? { address: shownAddress(s.url) } : { command: [s.command, ...s.args].join(" ").slice(0, 4000) }) });
    } else if (b.what === "tool") {
      const s = mcp.one(b.server);
      if (!serverAllowed(g, s)) throw needs("ask_server", `The person hasn't allowed ${s.name} for this render.`);
      const t = await findTool(id, s.name, word(b.tool), signal);
      if (toolAllowed(grants(id), s, t)) return { allowed: true };
      const args = argsOf(b.args);
      Object.assign(q, { server: s.name, print: s.print, tool: t.name, toolPrint: t.print, args: hashOf(args) });
      Object.assign(show, { server: s.name, tool: t.name, title: t.title, description: t.description, readOnly: t.readOnly, destructive: t.destructive });
    } else throw refuse(400, "bad_request", "what is claude, server, tool or files.");
    sweep(asks);
    const mine = [...asks].filter(([, v]) => v.id === id);
    for (const [old] of mine.slice(0, Math.max(0, mine.length - 20))) asks.delete(old);
    const k = token();
    asks.set(k, q);
    return { allowed: false, ask: k, ...show };
  }

  function allow(id, b, here) {
    sweep(asks); sweep(passes);
    const q = asks.get(word(b.ask));
    asks.delete(word(b.ask));
    if (!q || q.id !== id) throw refuse(410, "gone", "That question is no longer open. Try again.");
    if (q.what === "files") filesWork(id, here);
    const code = sameCode(id, q.hash);
    const g = grants(id) || { createdAt: store.get(id).createdAt || null, hash: code.hash, version: code.version, by: [code.author], claude: null, files: null, servers: {}, tools: {} };
    const at = new Date(now()).toISOString();
    if (q.server != null && mcp.one(q.server).print !== q.print) throw refuse(409, "changed", "That server changed. Try again.");
    if (q.what === "tool" && b.once) {
      if (!serverAllowed(g, mcp.one(q.server))) throw needs("ask_server", `The person hasn't allowed ${q.server} for this render.`);
      const k = token();
      passes.set(k, { ...q, until: now() + PASS_MS });
      return { allowed: true, pass: k };
    }
    if (q.what === "claude" || q.what === "files") g[q.what] = at;
    else if (q.what === "server") g.servers[q.server] = { at, print: q.print };
    else {
      if (!serverAllowed(g, mcp.one(q.server))) throw needs("ask_server", `The person hasn't allowed ${q.server} for this render.`);
      g.tools[toolKey(q.server, q.tool)] = { at, print: q.toolPrint };
    }
    writeGrants(id, g);
    emit({ type: "runtime", id, change: "permissions" });
    return { allowed: true };
  }

  function takeBack(id, b = {}, here = true) {
    if (b.what === "files") filesWork(id, here);
    if ((b.server != null && typeof b.server !== "string") || (b.tool != null && typeof b.tool !== "string")) throw refuse(400, "bad_request", "server and tool are names.");
    const g = readGrants(id);
    if (!g || !b.what) { endAll(id); return; }
    if (b.what === "claude" || b.what === "files") g[b.what] = null;
    else if (b.what === "server") { delete g.servers[b.server]; for (const k of Object.keys(g.tools)) if (k.startsWith(`${b.server}\n`)) delete g.tools[k]; }
    else if (b.what === "tool") delete g.tools[toolKey(b.server, b.tool)];
    else throw refuse(400, "bad_request", "what is claude, server, tool or files.");
    for (const [k, p] of passes) if (p.id === id) passes.delete(k);
    if (!g.claude && !g.files && !Object.keys(g.servers).length) { endAll(id); return; }
    writeGrants(id, g);
    stopRunning(id, b.what);
    emit({ type: "runtime", id, change: "permissions" });
  }

  // ---------- how much, how often

  const used = new Map();          // "<kind> <id>" -> times
  function rate(kind, id, perMinute, perDay, message) {
    const key = `${kind} ${id}`, t = now();
    const times = (used.get(key) || []).filter((x) => t - x < (perDay ? 86_400_000 : 60_000));
    const lately = times.filter((x) => t - x < 60_000).length;
    if (lately >= perMinute) throw refuse(429, "rate", message);
    if (perDay && times.length >= perDay) throw refuse(429, "rate", "This render has asked Claude as often as it can today. Try again tomorrow.");
    times.push(t);
    used.set(key, times);
  }
  const busy = new Map();          // "<kind> <id>" -> running; "all" for every render's questions
  const line = [];                 // questions waiting for a place
  const count = (k) => busy.get(k) || 0;
  const bump = (k, n) => { const v = count(k) + n; if (v > 0) busy.set(k, v); else busy.delete(k); };
  const roomFor = (id) => count(`claude ${id}`) < L.atOnce && count("all") < L.everyone;
  function enter(id, signal) {
    const take = () => { bump(`claude ${id}`, 1); bump("all", 1); };
    if (roomFor(id)) { take(); return Promise.resolve(); }
    if (line.filter((w) => w.id === id).length >= L.waiting) return Promise.reject(refuse(429, "busy", "This render is already asking Claude several things. Wait for an answer first."));
    return new Promise((resolve, reject) => {
      const w = { id, go: () => { signal.removeEventListener("abort", off); take(); resolve(); } };
      const off = () => { const i = line.indexOf(w); if (i >= 0) line.splice(i, 1); reject(plain("cancelled", 499)); };
      signal.addEventListener("abort", off);
      line.push(w);
    });
  }
  function leave(id) {
    bump(`claude ${id}`, -1); bump("all", -1);
    for (let i = 0; i < line.length;) if (roomFor(line[i].id)) line.splice(i, 1)[0].go(); else i++;
  }
  // A call that stops when the page goes away or the permission ends.
  function tracked(id, res, what = null) {
    const c = new AbortController();
    c.what = what;
    if (!running.has(id)) running.set(id, new Set());
    running.get(id).add(c);
    const bye = () => c.abort();
    res.on("close", bye);
    return { signal: c.signal, end() { res.off("close", bye); const s = running.get(id); s?.delete(c); if (s && !s.size) running.delete(id); } };
  }

  // ---------- Claude

  async function claude(id, b, res) {
    const code = sameCode(id, b.hash);
    if (!grants(id)?.claude) throw needs("ask_claude", "The person hasn't allowed this render to ask Claude.");
    const question = buildQuestion(b);
    rate("claude", id, L.perMinute, L.perDay, "This render is asking Claude too often. Wait a minute.");
    const t = tracked(id, res);
    let inside = false;
    const say = (o) => { if (!res.writableEnded && !res.destroyed) res.write(JSON.stringify(o) + "\n"); };
    try {
      res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no", "x-content-type-options": "nosniff" });
      res.flushHeaders();
      await enter(id, t.signal);
      inside = true;
      // It may have waited a while: what was allowed still has to hold.
      if (!grants(id, sameCode(id, b.hash))?.claude) throw needs("ask_claude", "The person hasn't allowed this render to ask Claude.");
      const r = await askClaude(question, { onText: (text) => say({ text }), signal: t.signal, env, ...(claudeMs ? { timeoutMs: claudeMs } : {}) });
      say({ done: true, text: r.text, model: r.model, ...(r.data !== undefined ? { data: r.data } : {}) });
    } catch (e) {
      if (!(e instanceof ClaudeError) && !(e instanceof StoreError)) console.error(e);
      const known = e instanceof ClaudeError || e instanceof StoreError;
      say({ error: { code: e.code || e.data?.code || "failed", message: known ? e.message : "Claude couldn't answer this time. Try again." } });
    } finally {
      if (inside) leave(id);
      t.end();
      res.end();
    }
  }

  // ---------- MCP

  function argsOf(args) {
    if (args == null) return {};
    if (typeof args !== "object" || Array.isArray(args)) throw refuse(400, "bad_request", "A tool's arguments are an object.");
    if (!shallow(args)) throw refuse(400, "bad_request", "A tool's arguments are nested too deeply.");
    if (JSON.stringify(args).length > ARGS_MAX) throw refuse(413, "too_big", "A tool's arguments can be at most 1 MB.");
    return args;
  }
  async function findTool(id, server, name, signal) {
    const t = (await mcp.tools(id, server, signal)).find((x) => x.name === name);
    if (!t) throw refuse(404, "no_tool", `${server} has no tool called ${String(name).slice(0, 80)}.`);
    return t;
  }
  function servers(id, hash) {
    const g = grants(id, sameCode(id, hash));
    return { servers: [...mcp.servers().values()].map((s) => ({ name: s.name, allowed: serverAllowed(g, s) })) };
  }
  async function tools(id, b, signal) {
    const s = mcp.one(b.server);
    if (!serverAllowed(grants(id, sameCode(id, b.hash)), s)) throw needs("ask_server", `The person hasn't allowed ${s.name} for this render.`);
    rate("mcp", id, L.callsPerMinute, 0, "This render is using its tools too often. Wait a minute.");
    const list = await mcp.tools(id, s.name, signal);
    const g = grants(id);
    return { tools: list.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, readOnly: t.readOnly, allowed: toolAllowed(g, s, t) })) };
  }
  async function call(id, b, res) {
    const s = mcp.one(b.server);
    const args = argsOf(b.args);
    if (!serverAllowed(grants(id, sameCode(id, b.hash)), s)) throw needs("ask_server", `The person hasn't allowed ${s.name} for this render.`);
    rate("mcp", id, L.callsPerMinute, 0, "This render is using its tools too often. Wait a minute.");
    if (count(`mcp ${id}`) >= L.callsAtOnce) throw refuse(429, "busy", "This render is already running several tools. Wait for one to finish.");
    bump(`mcp ${id}`, 1);
    const t = tracked(id, res);
    try {
      const tool = await findTool(id, s.name, word(b.tool), t.signal);
      // Asked again after the server answered: the code, the permission or the server may have changed while it did.
      const g = grants(id, sameCode(id, b.hash));
      let ok = toolAllowed(g, mcp.one(s.name), tool);
      if (!ok && b.pass) {
        sweep(passes);
        const p = passes.get(word(b.pass));
        passes.delete(word(b.pass));
        ok = !!p && p.id === id && p.hash === b.hash && p.server === s.name && p.print === mcp.one(s.name).print && serverAllowed(g, mcp.one(s.name)) && p.tool === tool.name && p.toolPrint === tool.print && p.args === hashOf(args);
      }
      if (!ok) throw needs("ask_tool", `The person hasn't allowed ${tool.name} for this render.`);
      return await mcp.call(id, s.name, tool.name, args, t.signal);
    } finally { bump(`mcp ${id}`, -1); t.end(); }
  }

  // ---------- files

  // Where files can be kept: a render that runs code, and for a visitor only what the owner decided.
  function filesWork(id, here = true) {
    if (store.get(id).type === "data") throw refuse(403, "not_here", "A dashboard can't keep files. Its rows are saved with claude.use(\"db\").");
    codeNow(id);
    if (!here) throw refuse(403, "not_here", "The owner hasn't let this render keep files yet.");
  }
  // The running code may keep files now: the same two checks as for a question to Claude.
  function mayFiles(id, hash, here) {
    filesWork(id);
    sameCode(id, hash);
    if (grants(id)?.files) return;
    filesWork(id, here);
    throw needs("ask_files", "The person hasn't let this render keep files. Ask with files.list({ask: true}) from a click.");
  }
  const agentOf = (q) => (q.get("as") === "agent" ? { kind: "agent", name: String(q.get("agent") || "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 60) || "Agent" } : null);

  // Data and files alike: one call's deletes are one set, and the one that went last comes back first.
  const aside = (q) => (q.get("keep") === "1" ? { set: q.get("set") } : null);
  function bringBack(id, named) {
    const both = { data: () => storage.sets(id), files: () => files.sets(id) };
    const set = named ?? [...both.data(), ...both.files()].sort((a, b) => b.ms - a.ms)[0]?.set, out = {};
    for (const [what, sets] of Object.entries(both)) {
      if (!sets().some((s) => s.set === set)) continue;
      const { scopes = ["all"], ...r } = what === "data" ? storage.unclear(id, set) : files.putBack(id, set);
      out[what] = { kept: 0, ...r };
      for (const scope of scopes) emit({ type: "runtime", id, change: what === "data" ? "storage" : "files", scope });
    }
    if (!out.data && !out.files) throw refuse(404, "no_key", "Nothing that was cleared is left to bring back.");
    return { ...out, left: new Set([...both.data(), ...both.files()].map((s) => s.set)).size };
  }
  async function filesApi(req, res, id, rest, q, { json, body, readBody, dropBody, sendFile, attachment }) {
    const m = req.method, here = guard(req), [fid, what, more] = rest.split("/").slice(1);
    const hash = q.get("hash"), render = hash != null, agent = render ? null : agentOf(q);
    if (!render && !here) throw refuse(403, "not_allowed", "Only the person can do that, on this computer.");
    const w = reader(req, here);
    files.sweep(id);
    const tell = (scope) => emit({ type: "runtime", id, change: "files", scope, ...(q.get("client") ? { client: q.get("client").slice(0, 64) } : {}) });
    const often = () => rate("files", `${id} ${w}`, L.writesPerMinute, 0, "This render is adding or deleting files too often. Wait a minute.");
    // The person's own look finds everybody's files; the render's, the reader's and the shared ones.
    const whose = render ? w : null;
    const keep = () => (!render && (agent || q.get("keep") === "1") ? { by: agent || { name: null }, set: q.get("set") } : null);
    const HEADERS = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "cross-origin-resource-policy": "same-origin", "cache-control": "private, no-store" };

    if (more || what && what !== "preview") return json(res, 404, { error: "no such route" });
    if (!fid) {
      if (m === "POST") return upload();
      const scope = q.get("scope");
      if (m === "GET" && scope !== "all") {
        if (!render) return json(res, 200, files.list(id, scope || "personal", w));
        if (store.get(id).type === "data") filesWork(id);
        // Never a refusal to look: access says why there is nothing.
        let access = "yes";
        try { mayFiles(id, hash, here); } catch (e) { if (!(e instanceof StoreError)) throw e; access = e.data?.code === "ask_files" ? "ask" : "no"; }
        return json(res, 200, files.list(id, scope || "personal", w, { access }));
      }
      if (render) throw refuse(403, "not_allowed", "Only the person can do that, in Details.");
      if (m === "GET") { files.sweep(id, { again: true }); return json(res, 200, files.listAll(id)); }
      if (m === "DELETE") {
        if (q.has("cleared")) {
          if (agent) throw refuse(403, "not_allowed", "Only the person can delete those for good, in Details.");
          return json(res, 200, files.forgetSet(id, q.get("cleared")));
        }
        const { scopes, ...r } = files.clear(id, scope, keep(), { shown: q.get("seen") });
        scopes.forEach(tell);
        return json(res, 200, r);
      }
      if (m === "PUT") {
        const b = await body();
        if (b.restore !== true) throw refuse(400, "bad_request", "restore is true.");
        const { scopes, ...r } = files.putBack(id, typeof b.set === "string" ? b.set : null);
        scopes.forEach(tell);
        return json(res, 200, r);
      }
      return json(res, 405, { error: "That route doesn't take this method." });
    }
    if (render) mayFiles(id, hash, here);
    if (what) {
      if (m === "GET") return sendFile(res, files.open(id, fid, whose, { preview: true }).file, { ...HEADERS, "content-type": "image/jpeg" });
      if (m !== "PUT") return json(res, 405, { error: "That route doesn't take this method." });
      files.checkPreview(id, fid, whose);
      const data = await readBody(req, PREVIEW_MAX, "A small picture can be at most 100 KB.");
      if (render) mayFiles(id, hash, here);
      files.setPreview(id, fid, whose, data);
      res.writeHead(204, { "cache-control": "no-store" });
      return res.end();
    }
    if (m === "GET") {
      const { e, file } = files.open(id, fid, whose);
      return sendFile(res, file, { ...HEADERS, "content-type": "application/octet-stream", "x-openrender-type": e.type, ...attachment(e.name) });
    }
    if (m === "DELETE") {
      often();
      const { scope, ...r } = files.remove(id, fid, whose, keep());
      if (r.deleted) tell(scope);
      return json(res, 200, r);
    }
    return json(res, 405, { error: "That route doesn't take this method." });

    async function upload() {
      const lanes = [[`up ${id} ${w}`, L.uploadsAtOnce], ...(here ? [] : [[`up ${id}`, L.visitorUploads]])];
      const allowed = () => (render ? mayFiles(id, hash, here) : filesWork(id));
      let t = null, r;
      try {
        allowed();
        if (lanes.some(([k, n]) => count(k) >= n)) throw refuse(429, "busy", "Other files are still going up. Try again in a moment.");
        often();
        for (const [k] of lanes) bump(k, 1);
        t = tracked(id, res, render ? "files" : "own");
        try {
          r = await files.add(id, req, {
            name: q.get("name"), scope: q.get("scope") || "personal", who: w, signal: t.signal,
            by: agent || (here ? { kind: "person", name: user() } : { kind: "visitor", id: w }),
            // The code may have been changed meanwhile by somebody who keeps the permission: only that still has to hold.
            still: () => { if (render && !grants(id)?.files) mayFiles(id, codeNow(id).hash, here); },
          });
        } catch (e) {
          // Stopped by us, not by its sender: the permission ended, or the render went.
          if (e.data?.code === "cancelled" && !res.destroyed && !req.socket?.destroyed) { store.get(id); throw needs("ask_files", "The person hasn't let this render keep files. Ask with files.list({ask: true}) from a click."); }
          throw e;
        }
      } catch (e) { dropBody(req); throw e; } finally { if (t) { t.end(); for (const [k] of lanes) bump(k, -1); } }
      json(res, r.already ? 200 : 201, { ...files.view(r, w), ...(r.already ? { already: true } : {}) });
      if (!r.already) tell(r.scope);
    }
  }

  // ---------- what the page and an agent see

  // A visitor at the public address learns what is saved, not which servers this computer has or who wrote the code.
  function overview(id, here = true) {
    const a = store.get(id);
    let code = null, g = null;
    try { code = codeNow(id); g = grants(id); } catch (e) { if (!(e instanceof StoreError)) throw e; }
    return {
      code: code ? { hash: code.hash, ...(here ? { author: code.author } : {}) } : null,
      claude: !!g?.claude,
      servers: !here ? [] : Object.keys(g?.servers || {}).map((name) => ({ name, tools: Object.keys(g.tools).filter((k) => k.startsWith(`${name}\n`)).map((k) => k.slice(name.length + 1)) })),
      storage: storage.summary(id), files: filesOf(id, !!g?.files, here), readOnly: !!a.readOnly,
      limits: { key: KEY_MAX, value: VALUE_MAX, total: TOTAL_MAX, question: TEXT_MAX, perMinute: L.perMinute, perDay: L.perDay },
    };
  }

  function filesOf(id, allowed, here) {
    const { shared: all, limit, ...own } = files.summary(id);
    return { allowed, ...(here ? own : {}), shared: all, limit };
  }

  async function handle(req, res, id, rest, ctx) {
    const { json, readJsonBody } = ctx;
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const no = () => json(res, 405, { error: "That route doesn't take this method." });
    const body = (limit) => readJsonBody(req, limit);
    store.get(id);
    const isFiles = /^files(\/|$)/.test(rest || "");
    if (shared) return json(res, 403, { error: isFiles ? "Files are kept only in OpenRender on your own computer." : "This works only in OpenRender on your own computer.", code: "not_here" });
    // On a disk that ignores case, one render answers to several spellings: limits and permissions go by its own.
    if (path.basename(fs.realpathSync.native(store.rootOf(id))) !== id) throw new StoreError(404, `no artifact ${id}`);
    // Runs a tool listing that stops when the page goes away or the permission ends.
    const until = async (fn) => { const t = tracked(id, res); try { return await fn(t.signal); } finally { t.end(); } };
    try {
      if (!rest) { const here = guard(req); return m === "GET" ? json(res, 200, overview(id, here)) : no(); }
      if (rest === "storage") {
        const here = guard(req);
        if (m === "GET") {
          const scope = q.get("scope") || "personal";
          const w = scope === "personal" ? reader(req, here) : "me";
          if (!q.has("key")) return json(res, 200, storage.list(id, scope, w, q.get("prefix") || ""));
          const r = storage.get(id, scope, w, q.get("key"));
          if (!r) throw refuse(404, "no_key", `Nothing is saved under ${q.get("key")}.`);
          return json(res, 200, r);
        }
        if (m === "PUT") {
          const b = await body(VALUE_MAX * 6 + 4096);
          const scope = b.scope || "personal";
          const w = here ? "me" : reader(req, here);
          rate("write", `${id} ${w}`, L.writesPerMinute, 0, "This render is saving too often. Wait a minute.");
          const r = storage.set(id, scope, w, b.key, b.value, { visitor: !here, base: typeof b.base === "string" ? b.base : null });
          emit({ type: "runtime", id, change: "storage", scope, ...(typeof b.client === "string" ? { client: b.client.slice(0, 64) } : {}) });
          return json(res, 200, { key: r.key, hash: r.hash, shared: r.shared });
        }
        if (m === "DELETE") {
          const scope = q.get("scope") || "personal";
          let r;
          if (q.has("key")) {
            const w = here ? "me" : reader(req, here);
            rate("write", `${id} ${w}`, L.writesPerMinute, 0, "This render is saving too often. Wait a minute.");
            r = storage.remove(id, scope, w, q.get("key"), { base: q.get("base"), keep: here ? aside(q) : null });
          } else {
            if (!here) throw refuse(403, "not_allowed", "Only the person can clear a render's data.");
            r = storage.clear(id, scope, { keep: aside(q) });
          }
          emit({ type: "runtime", id, change: "storage", scope, ...(q.get("client") ? { client: q.get("client").slice(0, 64) } : {}) });
          return json(res, 200, r);
        }
        return no();
      }
      if (rest === "cleared") {
        const here = guard(req);
        if (m !== "PUT") return no();
        if (!here) throw refuse(403, "not_allowed", "Only the person can bring back what was cleared.");
        const b = await body(), set = typeof b.set === "string" ? b.set : null;
        if (b.restore !== true) throw refuse(400, "bad_request", "restore is true.");
        return json(res, 200, bringBack(id, set));
      }
      if (isFiles) return await filesApi(req, res, id, rest, q, { ...ctx, body });
      const here = guard(req, { page: true });
      if (rest === "ask") return m === "POST" ? await (async () => { const b = await body(ARGS_MAX + 4096); return json(res, 200, await until((s) => ask(id, b, s, here))); })() : no();
      if (rest === "allow") {
        if (m === "POST") return json(res, 200, allow(id, await body(), here));
        if (m === "DELETE") { takeBack(id, await body(), here); return json(res, 200, overview(id)); }
        return no();
      }
      // The tool servers any render may ask for: seen, added (by address only) and taken out by the person at this computer,
      // on the page; never by an agent, a visitor or a render.
      if (rest === "tool-servers") {
        if (!here) throw refuse(403, "not_here", "Tool servers are added on the computer OpenRender runs on.");
        if (m === "GET") return json(res, 200, { servers: mcp.list() });
        const b = await body();
        if (m === "POST") { const tools = await until((s) => mcp.add(b, s)); return json(res, 201, { servers: mcp.list(), tools }); }
        if (m === "DELETE") { mcp.remove(b.name); return json(res, 200, { servers: mcp.list() }); }
        return no();
      }
      if (rest === "claude") return m === "POST" ? await claude(id, await body(CLAUDE_BODY), res) : no();
      if (rest === "servers") return m === "GET" ? json(res, 200, servers(id, q.get("hash"))) : no();
      if (rest === "tools") return m === "POST" ? await (async () => { const b = await body(); return json(res, 200, await until((s) => tools(id, b, s))); })() : no();
      if (rest === "call") return m === "POST" ? json(res, 200, await call(id, await body(ARGS_MAX + 4096), res)) : no();
      return json(res, 404, { error: "no such route" });
    } catch (e) {
      if (e instanceof StoreError) throw e;
      if (res.headersSent) return res.end();
      if (e instanceof ClaudeError || e instanceof McpError) return json(res, e.status, { error: e.message, code: e.code });
      const disk = diskError(e);
      if (disk) return json(res, disk.status, { error: disk.message, code: "failed" });
      // Nothing of ours to say: the error's own words may hold a path.
      console.error(e);
      return json(res, 500, { error: "That didn't work. Try again.", code: "failed" });
    }
  }

  // Every change on this server passes here as it is made, so a change by someone else ends the permissions even when
  // the first author writes again before anyone checks.
  function onEvent(evt) {
    if (!evt?.id) return;
    if (evt.type === "deleted") { endAll(evt.id, { gone: true }); return; }
    if (evt.type !== "changed" || !fs.existsSync(fileOf(evt.id))) return;
    try { grants(evt.id); } catch (e) { if (!(e instanceof StoreError)) console.error(e); else if (e.status === 404) endAll(evt.id, { gone: true }); }
  }

  function close() {
    for (const set of running.values()) for (const c of set) c.abort();
    mcp.close();
  }
  return { handle, mine, onEvent, close, storage, files, mcp, grants: readGrants, endAll };
}
