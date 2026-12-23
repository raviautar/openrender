// OpenRender: what a render's own code gets, inside its sandboxed frame. A classic script, loaded before that code.
// Nothing here is trusted: it only sends messages to the page around the frame (viewer/render-host.js), and the page
// and the server check every one.
//
//   await claude.complete("Say hi")                         the answer as text
//   await claude.complete(prompt, {schema, files, system, model, signal, onText(piece, soFar)})
//                                                           with a schema: an object in that shape
//   await storage.set(key, text, shared?)                   {key, value, shared}
//   await storage.get(key, shared?)                         {key, value, shared}; throws when there is none
//   await storage.update(key, (now) => next, shared?)       {key, value, shared}: next made from what is saved now
//                                                           (null when nothing), tried again when it changed meanwhile
//   await storage.delete(key, shared?)                      {key, deleted, shared}
//   await storage.list(prefix?, shared?)                    {keys, prefix?, shared}
//   storage.onChange(fn)                                    fn({shared}) when another page or an agent changed it
//   await openrender.pickFiles({accept, multiple})          the files the person picks, as File objects
//   await openrender.files.add(file, {shared, name, onProgress(sent, total), signal})
//                                                           one File or Blob, kept with the render: its entry
//   await openrender.files.list(shared | {shared, ask})     {files, shared, access: "yes" | "ask" | "no", kept, used, room}
//   await openrender.files.get(id, {signal})                the File
//   await openrender.files.preview(id)                      an address for <img>, kept per file and let go with it, or null
//   await openrender.files.save(id)                         {saved}: the person is asked, then it's on their computer
//   await openrender.files.delete(id)                       {id, deleted}
//   openrender.files.onChange(fn)                           fn({shared}) when another page or an agent changed them
//   await openrender.mcp.servers()                          [{name, allowed}]
//   await openrender.mcp.tools(server)                      [{name, title, description, inputSchema, readOnly, allowed}]
//   await openrender.mcp.call(server, tool, args)           {content, structuredContent?, isError}
//   fetch("https://api.anthropic.com/v1/messages", ...)     answered by claude.complete, so artifacts made for it run
//
// Every one of them throws an Error with a plain message and a code: denied, missing, signed_out, usage, rate, busy,
// too_big, empty, timeout, cancelled, changed, read_only, not_here, not_allowed, no_key, no_file, full, disk, failed.

(function () {
  "use strict";
  if (window.openrender && window.openrender.mcp) return;
  const host = window.parent !== window ? window.parent : null;
  const key = (window.__OPENRENDER_RENDER && window.__OPENRENDER_RENDER.key) || (window.__DASH && window.__DASH.key) || undefined;
  const HOST_MS = 10000;
  const waiting = new Map();         // id -> {resolve, reject, onChunk}
  const changeFns = { storage: new Set(), files: new Set() };
  let n = 0, up = false;
  const held = [];

  function problem(code, message) {
    const e = new Error(message);
    e.name = code === "cancelled" ? "AbortError" : "OpenRenderError";
    e.code = code;
    return e;
  }
  const raw = (m) => { if (host) host.postMessage(Object.assign({ or: 1, ch: "rt", k: key }, m), "*"); };
  const post = (m) => { if (up) raw(m); else held.push(m); };

  window.addEventListener("message", (e) => {
    if (!host || e.source !== host) return;
    const m = e.data;
    if (!m || typeof m !== "object" || m.or !== 1 || m.ch !== "rt") return;
    if (m.type === "host") { if (!up) { up = true; for (const x of held.splice(0)) raw(x); } return; }
    if (m.type === "event" && Object.hasOwn(changeFns, m.name)) { for (const f of [...changeFns[m.name]]) { try { f({ shared: !!m.shared }); } catch (err) { setTimeout(() => { throw err; }); } } return; }
    const w = waiting.get(m.id);
    if (!w) return;
    if (m.type === "chunk") { if (w.onChunk) { try { w.onChunk(String(m.value)); } catch (err) { setTimeout(() => { throw err; }); } } return; }
    if (m.type !== "answer") return;
    waiting.delete(m.id);
    if (w.off) w.off();
    if (m.ok) w.resolve(m.value); else w.reject(problem(String((m.error && m.error.code) || "failed"), String((m.error && m.error.message) || "That didn't work. Try again.")));
  });
  raw({ type: "hello" });

  function ask(type, value, opts) {
    const o = opts || {};
    return new Promise((resolve, reject) => {
      if (!host) return reject(problem("not_here", "This works only when the render is open in OpenRender."));
      if (o.signal && o.signal.aborted) return reject(problem("cancelled", o.stopped || "The question was cancelled."));
      const id = `r${++n}`;
      const w = { resolve, reject, onChunk: o.onChunk };
      waiting.set(id, w);
      if (o.signal) {
        const stop = () => { if (waiting.delete(id)) { post({ type: "cancel", id }); reject(problem("cancelled", o.stopped || "The question was cancelled.")); } };
        o.signal.addEventListener("abort", stop);
        w.off = () => o.signal.removeEventListener("abort", stop);
      }
      post({ type, id, value });
      if (!up) setTimeout(() => {
        if (up || !waiting.delete(id)) return;
        const i = held.findIndex((x) => x.id === id);
        if (i >= 0) held.splice(i, 1);
        reject(problem("not_here", "This render can't ask Claude, save data, keep files or use tools in this view."));
      }, HOST_MS);
    });
  }

  // ---------- files to Claude

  const TEXT = /^(text\/|application\/(json|xml|javascript|x-ndjson|yaml|x-yaml|csv|sql))|\+(json|xml)$/i;
  const TEXT_NAME = /\.(txt|md|csv|tsv|json|jsonl|xml|html?|css|m?js|jsx|tsx?|py|rb|go|rs|java|c|h|cpp|cs|php|sh|sql|ya?ml|toml|ini|log|svg)$/i;
  const PICTURE = /^image\/(png|jpeg|gif|webp)$/;
  const SIDE = 2000, IMAGE_MAX = 5 * 1024 * 1024;

  async function base64(blob) {
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let s = "";
    for (let i = 0; i < bytes.length; i += 32768) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 32768));
    return btoa(s);
  }
  // A phone's photo is bigger than Claude reads: drawn again at most 2000 px on its longer side.
  async function smaller(file) {
    if (file.type === "image/gif") return file;
    try {
      const pic = await createImageBitmap(file);
      const k = Math.min(1, SIDE / Math.max(pic.width, pic.height));
      if (k === 1 && file.size <= IMAGE_MAX && PICTURE.test(file.type)) return file;
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(pic.width * k)); c.height = Math.max(1, Math.round(pic.height * k));
      const g = c.getContext("2d");
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(pic, 0, 0, c.width, c.height);
      return await new Promise((res) => c.toBlob((b) => res(b || file), "image/jpeg", 0.88));
    } catch { return file; }
  }
  async function part(file) {
    if (!(file instanceof Blob)) throw problem("bad_request", "files is a list of File objects, as pickFiles gives them.");
    const name = file.name ? String(file.name) : "file";
    const isSvg = file.type === "image/svg+xml";
    if (!isSvg && /^image\//.test(file.type)) {
      const pic = await smaller(file);
      if (!PICTURE.test(pic.type)) throw problem("bad_request", `${name} is a kind of picture Claude can't read. Use PNG, JPEG, GIF or WebP.`);
      return [{ type: "text", text: `Picture: ${name}` }, { type: "image", source: { type: "base64", media_type: pic.type, data: await base64(pic) } }];
    }
    if (file.type === "application/pdf" || /\.pdf$/i.test(name)) {
      if (file.size > 20 * 1024 * 1024) throw problem("too_big", "A PDF can be at most 20 MB.");
      return [{ type: "text", text: `PDF: ${name}` }, { type: "document", source: { type: "base64", media_type: "application/pdf", data: await base64(file) } }];
    }
    if (isSvg || TEXT.test(file.type) || TEXT_NAME.test(name)) return [{ type: "text", text: `File: ${name}\n\n${await file.text()}` }];
    throw problem("bad_request", `${name} isn't something Claude can read here. Use text, a picture or a PDF.`);
  }

  // ---------- Claude

  async function complete(prompt, options) {
    const o = Object.assign({}, options);
    const q = {};
    if (prompt && typeof prompt === "object" && !Array.isArray(prompt)) Object.assign(o, prompt); else if (Array.isArray(prompt)) o.messages = prompt; else o.prompt = prompt == null ? "" : String(prompt);
    if (Array.isArray(o.messages)) q.messages = o.messages;
    else q.messages = [{ role: "user", content: [{ type: "text", text: String(o.prompt == null ? "" : o.prompt) }] }];
    const files = o.files ? Array.from(o.files instanceof Blob ? [o.files] : o.files) : [];
    if (files.length) {
      const last = q.messages[q.messages.length - 1] || { role: "user", content: [] };
      const parts = [];
      for (const f of files) parts.push(...await part(f));
      q.messages = q.messages.slice(0, -1).concat({ role: last.role, content: parts.concat(typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content || []) });
    }
    if (o.system) q.system = String(o.system);
    if (o.schema) q.schema = o.schema;
    if (o.model) q.model = String(o.model);
    let soFar = "";
    const r = await ask("claude", q, { signal: o.signal, onChunk: typeof o.onText === "function" ? (t) => { soFar += t; o.onText(t, soFar); } : null });
    return o.schema ? r.data : r.text;
  }

  // ---------- storage

  const shared = (v) => v === true;
  const plain = (r) => ({ key: r.key, value: r.value, shared: r.shared });
  // update: what is saved changes only on top of what was read. fn gets the value (null when there is none) and gives
  // the new text, or undefined to leave it; when another page or an agent wrote in between, it reads again and fn runs
  // again on that. Updates of one key from this page go one after the other.
  const queued = new Map();          // scope + key -> the last update's promise
  async function update(key, fn, all) {
    if (typeof fn !== "function") throw problem("bad_request", "storage.update takes a key and a function that gets what is saved and gives back the new text.");
    for (let i = 0; ; i++) {
      let r = null;
      try { r = await ask("storage.get", { key: key, shared: all }); } catch (e) { if (e.code !== "no_key") throw e; }
      const next = await fn(r ? r.value : null);
      if (next === undefined) return r ? plain(r) : { key: key, value: null, shared: all };
      try { return await ask("storage.set", { key: key, value: next, shared: all, base: r ? r.hash || "" : "none" }); } catch (e) {
        if (e.code !== "changed" || i >= 40) throw e;
        await new Promise((ok) => setTimeout(ok, Math.random() * 20 * Math.min(i + 1, 8)));
      }
    }
  }
  const storage = {
    get: (key, all) => ask("storage.get", { key: String(key), shared: shared(all) }).then(plain),
    set: (key, value, all) => ask("storage.set", { key: String(key), value, shared: shared(all) }),
    update: (key, fn, all) => {
      const k = String(key), at = (shared(all) ? "s:" : "p:") + k;
      const p = (queued.get(at) || Promise.resolve()).catch(() => {}).then(() => update(k, fn, shared(all)));
      queued.set(at, p);
      p.finally(() => { if (queued.get(at) === p) queued.delete(at); }).catch(() => {});
      return p;
    },
    delete: (key, all) => ask("storage.delete", { key: String(key), shared: shared(all) }),
    list: (prefix, all) => (typeof prefix === "boolean" ? ask("storage.list", { prefix: "", shared: prefix }) : ask("storage.list", { prefix: prefix == null ? "" : String(prefix), shared: shared(all) })),
    onChange: (fn) => { changeFns.storage.add(fn); return () => changeFns.storage.delete(fn); },
  };

  // ---------- files the person picks: the browser's own picker, which needs a click or a tap

  function pickFiles(options) {
    const o = options || {};
    return new Promise((resolve) => {
      const input = document.createElement("input");
      input.type = "file";
      if (o.accept) input.accept = Array.isArray(o.accept) ? o.accept.join(",") : String(o.accept);
      input.multiple = !!o.multiple;
      input.style.display = "none";
      const done = () => { const list = Array.from(input.files || []); input.remove(); resolve(list); };
      input.addEventListener("change", done);
      input.addEventListener("cancel", done);
      (document.body || document.documentElement).append(input);
      input.click();
    });
  }

  // ---------- files kept with the render: the page sends them, so one goes on when this frame is swapped

  const pictures = new Map();        // id -> a promise of the address of its preview
  const listed = [new Set(), new Set()];   // the ids last listed: this person's, shared
  function letGo(id) {
    const p = pictures.get(id);
    if (pictures.delete(id)) p.then((u) => { if (u) URL.revokeObjectURL(u); }, () => {});
  }
  const files = {
    add: async (file, options) => {
      const o = options === true ? { shared: true } : options || {};
      if (Array.isArray(file) || (file && typeof file === "object" && !(file instanceof Blob) && typeof file.length === "number")) throw problem("bad_request", "files.add takes one file. Add them in a loop, so each can say how it went.");
      if (!(file instanceof Blob)) throw problem("bad_request", "files.add takes a File or a Blob, as pickFiles gives them.");
      const onChunk = typeof o.onProgress === "function" ? (t) => o.onProgress(Number(t), file.size) : null;
      return ask("files.add", { file, name: String(o.name || file.name || "file"), shared: shared(o.shared) }, { signal: o.signal, onChunk, stopped: "Adding the file was cancelled." });
    },
    list: async (options) => {
      const o = options === true ? { shared: true } : options || {};
      const r = await ask("files.list", { shared: shared(o.shared), ask: o.ask === true });
      // Deleted somewhere else: its picture goes too.
      if (r.access === "yes") {
        const now = new Set(r.files.map((f) => f.id)), was = listed[+r.shared];
        listed[+r.shared] = now;
        for (const id of was) if (!now.has(id)) letGo(id);
      }
      return r;
    },
    get: (id, o) => ask("files.get", { id }, { signal: o && o.signal, stopped: "It was cancelled." }),
    preview: (id) => {
      if (!pictures.has(id)) {
        const p = ask("files.preview", { id }).then((b) => (b instanceof Blob ? URL.createObjectURL(b) : null));
        pictures.set(id, p);
        const none = () => { if (pictures.get(id) === p) pictures.delete(id); };
        p.then((u) => { if (!u) none(); }, none);
      }
      return pictures.get(id);
    },
    save: (id) => ask("files.save", { id }),
    delete: async (id) => { const r = await ask("files.delete", { id }); letGo(id); return r; },
    onChange: (fn) => { changeFns.files.add(fn); return () => changeFns.files.delete(fn); },
  };

  const mcp = {
    servers: () => ask("mcp.servers", {}),
    tools: (server) => ask("mcp.tools", { server: String(server) }),
    call: (server, tool, args, o) => ask("mcp.call", { server: String(server), tool: String(tool), args: args == null ? {} : args }, o),
  };

  // ---------- the Anthropic API's address, for artifacts that call it

  const API = /^https:\/\/api\.anthropic\.com\/v1\/messages\/?(\?.*)?$/;
  const STATUS = { denied: 403, signed_out: 401, usage: 429, rate: 429, busy: 429, too_big: 413, bad_request: 400, overloaded: 529 };
  const KIND = { 400: "invalid_request_error", 401: "authentication_error", 403: "permission_error", 413: "request_too_large", 429: "rate_limit_error", 529: "overloaded_error" };
  const plainFetch = window.fetch ? window.fetch.bind(window) : null;
  const answer = (status, body) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const wrong = (e) => { const s = STATUS[e.code] || 500; return answer(s, { type: "error", error: { type: KIND[s] || "api_error", message: e.message } }); };

  async function messages(input, init) {
    let b;
    try {
      const body = init && init.body != null ? init.body : input instanceof Request ? await input.clone().text() : null;
      b = JSON.parse(typeof body === "string" ? body : await new Response(body).text());
    } catch { return wrong(problem("bad_request", "The request's body isn't JSON.")); }
    if ((Array.isArray(b.tools) && b.tools.length) || (Array.isArray(b.mcp_servers) && b.mcp_servers.length)) return wrong(problem("bad_request", "Tools and MCP servers in an API call don't work here. Use openrender.mcp instead."));
    const format = (b.output_config && b.output_config.format) || b.output_format;
    const schema = format && format.type === "json_schema" ? format.schema : null;
    const system = Array.isArray(b.system) ? b.system.map((x) => (x && x.text) || "").join("\n\n") : b.system;
    const signal = (init && init.signal) || (input instanceof Request ? input.signal : null);
    const id = `msg_or_${Date.now().toString(36)}${++n}`;
    const base = { id, type: "message", role: "assistant", model: String(b.model || "claude"), stop_sequence: null };
    const opts = { messages: b.messages, system, schema, model: b.model, signal };
    if (!b.stream) {
      try {
        const r = await complete(opts);
        return answer(200, { ...base, content: [{ type: "text", text: schema ? JSON.stringify(r) : r }], stop_reason: "end_turn", usage: { input_tokens: 0, output_tokens: 0 } });
      } catch (e) { if (e.name === "AbortError") throw new DOMException("The operation was aborted.", "AbortError"); return wrong(e); }
    }
    const enc = new TextEncoder();
    return new Response(new ReadableStream({
      start(c) {
        let open = true;
        const ev = (type, d) => { if (open) try { c.enqueue(enc.encode(`event: ${type}\ndata: ${JSON.stringify({ type, ...d })}\n\n`)); } catch { open = false; } };
        ev("message_start", { message: { ...base, content: [], stop_reason: null, usage: { input_tokens: 0, output_tokens: 0 } } });
        ev("content_block_start", { index: 0, content_block: { type: "text", text: "" } });
        complete({ ...opts, onText: (text) => ev("content_block_delta", { index: 0, delta: { type: "text_delta", text } }) }).then((r) => {
          if (schema) ev("content_block_delta", { index: 0, delta: { type: "text_delta", text: JSON.stringify(r) } });
          ev("content_block_stop", { index: 0 });
          ev("message_delta", { delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { output_tokens: 0 } });
          ev("message_stop", {});
        }, (e) => ev("error", { error: { type: KIND[STATUS[e.code]] || "api_error", message: e.message } })).then(() => { if (open) { open = false; try { c.close(); } catch {} } });
      },
    }), { status: 200, headers: { "content-type": "text/event-stream" } });
  }
  if (plainFetch) window.fetch = function (input, init) {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    return API.test(String(url || "")) ? messages(input, init) : plainFetch(input, init);
  };

  window.claude = Object.assign(window.claude || {}, { complete });
  window.storage = storage;
  window.openrender = Object.assign(window.openrender || {}, { pickFiles, files, mcp, storage, claude: { complete } });
})();
