// OpenRender: the page's side of a render's bridge. It hears the render's frame, asks the person when something needs
// their yes, and calls the server (lib/runtime.mjs), which holds the permissions and checks everything again.
//
// The frame is untrusted. A message counts only when it comes from this frame's window (its origin is always "null",
// so that proves nothing), the render's id is the page's own and never the message's, and the questions to the person
// are drawn here, outside the frame, in words of ours: what a render or a server says is shown as text, marked as theirs.
//
//   const rt = attachRuntime(iframe, {id, hash, readOnly, version, only, title, oneLoad});
//        hash: the running code's, or a function that gives it; only: the features to give, all by default;
//        key: what the frame's document was given to sign its messages with; shown: whether the person sees this frame now (a frame with the class "next" isn't shown yet);
//        web: its frame may reach other sites (a dashboard's), which the question to the person says;
//        trial: OpenRender's own browser runs it with nobody there: "saved" reads what is saved, "empty" starts with nothing;
//        what it saves stays in this page, and the rest is refused at once
//        save: (File) -> whether the person said yes and has it: what files.save runs; without one it answers no
//        oneLoad: the frame is written once, so a second load means it went somewhere else and gets nothing more
//   rt.detach();                                                              the frame was reloaded or the page closes
//   openRuntimePermissions({id, title})                                       what this render may do, with a way back

import { esc, icon, toast as uiToast } from "./ui.js";
import { attachFiles } from "./render-files.js";
import { CLIENT, HIDDEN, Refusal, call, callJson, clean, keptCount, many, runtimeInfo, sizeWords } from "./render-call.js";

const enc = encodeURIComponent;
const MAX_OPEN = 64;                 // requests one frame may have open
const MAX_QUESTIONS = 3;             // questions to the person waiting in line
const WAIT_MS = 700;                 // before Allow can be pressed, so a click meant for the render can't land on it
const MAX_FILE_CALLS = 8000;         // calls about kept files one frame may have open: they wait in lanes of their own (render-files.js)

const no = new Set();                // what the person said no to, until the page is loaded again
let line = Promise.resolve(), inLine = 0;

// Words that aren't ours (render-call.js, clean) are drawn set apart (.oa-theirs), so they can't finish our sentence for us.
const theirs = (v, n) => `<bdi class="oa-theirs">${esc(clean(v, n) || "no name")}</bdi>`;
// What is sent or described, as it is: hidden characters written out, long runs of space counted, nothing cut silently.
function plainly(v, max = Infinity) {
  let t = String(v ?? "").slice(0, max).replace(new RegExp(HIDDEN, "gu"), (c) => (c === "\n" ? "\n" : c === "\t" ? "\t" : `\\u{${c.codePointAt(0).toString(16)}}`))
    .replace(/[^\S\n]{9,}/g, (m) => ` [${m.length} spaces] `).replace(/(\s*\n){4,}/g, (m) => `\n[${m.split("\n").length - 1} line breaks]\n`);
  return t;
}
const FIELD = 400, FIELDS = 40, EVERYTHING = 200_000;
// A tool's arguments: every field by name with the start of its value, then all of it behind a button.
function argsHtml(args) {
  const keys = Object.keys(args || {});
  if (!keys.length) return '<p class="oa-ask-by">The render sends it nothing more.</p>';
  const all = JSON.stringify(args, null, 1);
  const row = (k) => {
    const t = typeof args[k] === "string" ? args[k] : JSON.stringify(args[k]);
    const more = t.length - FIELD;
    return `<dt>${esc(plainly(k, 80))}${k.length > 80 ? "…" : ""}</dt><dd>${esc(plainly(t, FIELD))}${more > 0 ? ` <b>and ${more.toLocaleString("en-US")} more characters</b>` : ""}</dd>`;
  };
  const cut = keys.length > FIELDS || keys.some((k) => k.length > 80 || (typeof args[k] === "string" ? args[k] : JSON.stringify(args[k])).length > FIELD);
  return `<p class="oa-ask-by">The render sends it ${keys.length} field${keys.length === 1 ? "" : "s"}${keys.length > FIELDS ? `, the first ${FIELDS} of them` : ""}:</p><dl class="oa-ask-code" tabindex="0">${keys.slice(0, FIELDS).map(row).join("")}</dl>
    ${cut ? `<details class="oa-ask-all"><summary>Everything it sends (${all.length.toLocaleString("en-US")} characters${all.length > EVERYTHING ? `, the first ${EVERYTHING.toLocaleString("en-US")} shown` : ""})</summary><pre class="oa-ask-code" tabindex="0">${esc(plainly(all, EVERYTHING))}</pre></details>` : ""}`;
}
// Whether a value from the frame is small enough to look at: counted with an early stop, before anything walks it whole.
export function fits(v, { nodes = 100_000, chars = 30_000_000, depth = 60 } = {}) {
  const stack = [[v, 0]];
  while (stack.length) {
    const [x, d] = stack.pop();
    if (--nodes < 0 || d > depth) return false;
    if (typeof x === "string") { if ((chars -= x.length) < 0) return false; } else if (x && typeof x === "object") {
      if (Array.isArray(x)) { if (x.length > nodes) return false; for (const y of x) stack.push([y, d + 1]); } else {
        if (Object.prototype.toString.call(x) !== "[object Object]") return false;
        for (const k in x) { if ((chars -= k.length) < 0 || stack.length > nodes) return false; stack.push([x[k], d + 1]); }
      }
    }
  }
  return true;
}

// ---------- the question to the person

// What a yes hands over can leave with the code: said in every question, as it is for this kind of render.
const leaves = (web) => `<p class="oa-ask-by">${web ? "This render's code can reach the web, so what it gets back could be sent on." : "It can't connect to other sites or services, but a few words of what it gets back could still slip out to the web, above all in browsers other than Chrome and Edge."} Say yes only if you trust where it came from.</p>`;

function questionHtml(title, q, args, web) {
  const name = theirs(title || "This render", 80), server = theirs(q.server, 60);
  const by = q.author ? (q.author.kind === "person" ? "You changed its code last." : q.author.kind === "agent" ? `The agent that changed its code last calls itself ${theirs(q.author.name, 60)}.` : "Its code was last changed outside OpenRender, so we can't tell who did it.") : "";
  if (q.what === "claude") return {
    title: `Let ${name} ask Claude?`,
    body: `<p>It can send Claude what's on it and any file you give it. Its questions go through Claude Code on this computer and count towards your usage of Claude.</p><p class="oa-ask-by">${by} If somebody else changes it, you're asked again.${q.ready === false ? " Claude Code isn't installed here yet, so it won't get answers." : ""}</p>${leaves(web)}`,
  };
  if (q.what === "server") return {
    title: `Let ${name} use the tools of ${server}?`,
    body: `<p>The render will see which tools there are, and you're asked before each one is used the first time.</p><p class="oa-ask-by">It starts this program on your computer:</p><pre class="oa-ask-code" tabindex="0">${esc(plainly(q.command))}</pre><p class="oa-ask-by">${by}</p>${leaves(web)}`,
  };
  if (q.what === "files") return {
    title: `Let ${name} keep files?`,
    body: `<p>It can keep the files you give it, read them again and delete them: up to 20 MB each and 1 GB in all, in its folder on this computer. Files it shares can be seen by everyone who opens it.${q.kept?.files ? ` It already keeps ${many(q.kept.files, "file")} (${sizeWords(q.kept.bytes)}).` : ""}</p><p class="oa-ask-by">${by} If somebody else changes it, you're asked again.</p>${leaves(web)}`,
  };
  const says = q.description ? `<p class="oa-ask-by">In its own words:</p><blockquote class="oa-ask-says" tabindex="0">${esc(plainly(q.description))}</blockquote>` : "";
  return {
    title: `Let ${name} use the tool ${theirs(q.title, 80)}?`,
    body: `<p>It's <code>${esc(plainly(q.tool))}</code>, from ${server}. ${q.readOnly ? "It says it only reads." : "It may change or delete things."}</p>${says}${argsHtml(args)}<p class="oa-ask-by">${by}</p>${leaves(web)}`,
    once: true,
  };
}

// Resolves with "yes", "once" or "no". One question at a time.
function question(title, q, signal, { refused, args, web }) {
  if (inLine >= MAX_QUESTIONS) return Promise.reject(new Refusal("busy", "This render is already asking you something."));
  inLine++;
  const run = line.then(() => new Promise((resolve) => {
    if (signal.aborted) return resolve("gone");
    // A no to the same thing while this one waited is a no to this one.
    if (refused()) return resolve("no");
    const h = questionHtml(title, q, args, web);
    const d = document.createElement("dialog");
    d.className = "oa-dialog oa-ask";
    d.setAttribute("aria-labelledby", "oa-ask-title");
    d.innerHTML = `<h2 id="oa-ask-title">${h.title}</h2>${h.body}
      <div class="actions"><button type="button" class="btn" value="no">Don't allow</button>
      ${h.once ? '<button type="button" class="btn" value="once" aria-disabled="true">Allow once</button>' : ""}<button type="button" class="btn primary" value="yes" aria-disabled="true">${h.once ? "Always allow" : "Allow"}</button></div>`;
    document.body.append(d);
    let said = "no", ready = false;
    const off = () => { said = "gone"; d.close(); };
    signal.addEventListener("abort", off);
    // Allow waits for a quiet moment: while the page is hidden, just back in front, or being clicked or typed at (a game
    // whose target sits under the button), the wait starts over.
    let timer = null;
    const set = (on) => { ready = on; for (const b of d.querySelectorAll('[value="yes"], [value="once"]')) b.setAttribute("aria-disabled", on ? "false" : "true"); };
    const arm = () => { clearTimeout(timer); set(false); timer = setTimeout(() => set(true), WAIT_MS); };
    const busy = () => { if (!ready) arm(); };
    document.addEventListener("visibilitychange", arm);
    window.addEventListener("focus", arm);
    document.addEventListener("pointerdown", busy, true);
    document.addEventListener("keydown", busy, true);
    d.addEventListener("keydown", (e) => { if (e.repeat && (e.key === "Enter" || e.key === " ")) e.preventDefault(); e.stopPropagation(); });
    d.addEventListener("click", (e) => {
      const b = e.target.closest?.("button");
      if (!b || !e.isTrusted || (b.value !== "no" && !ready)) return;
      said = b.value;
      d.close();
    });
    d.addEventListener("close", () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", arm);
      window.removeEventListener("focus", arm);
      document.removeEventListener("pointerdown", busy, true);
      document.removeEventListener("keydown", busy, true);
      signal.removeEventListener("abort", off);
      d.remove();
      resolve(said);
    });
    d.showModal();
    arm();
    d.querySelector('[value="no"]').focus();
  })).finally(() => { inLine--; });
  line = run.catch(() => {});
  return run;
}

let asked = 0;
const held = [];
function turn(signal) {
  if (signal.aborted) return Promise.reject(new Refusal("cancelled", "The question was cancelled."));
  if (asked < 2) { asked++; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const w = () => { signal.removeEventListener("abort", off); asked++; resolve(); };
    const off = () => { const i = held.indexOf(w); if (i >= 0) held.splice(i, 1); reject(new Refusal("cancelled", "The question was cancelled.")); };
    signal.addEventListener("abort", off);
    held.push(w);
  });
}
function turnDone() { asked--; held.shift()?.(); }

// Storage for a run with nobody there. saved: the handlers that read what is saved, or null to start empty. What the
// render saves or deletes is kept here, over that, and never sent.
function trialStorage(saved) {
  const kept = { personal: new Map(), shared: new Map() };       // key -> text, null when deleted
  window.openRenderKept = kept;        // what lib/look.mjs says it saved, after steps
  const of = (v) => kept[v.shared === true ? "shared" : "personal"];
  const get = async (v, s) => {
    const key = String(v.key), m = of(v);
    if (saved && !m.has(key)) return saved["storage.get"](v, s);
    if (m.get(key) == null) throw new Refusal("no_key", `Nothing is saved under ${key}.`);
    return { key, value: m.get(key), shared: v.shared === true };
  };
  // A key the server would refuse is refused here too.
  const good = (v, s) => get(v, s).catch((e) => { if (e.code !== "no_key") throw e; });
  return {
    "storage.get": get,
    "storage.set": async (v, s) => {
      if (typeof v.value !== "string") throw new Refusal("bad_value", "A storage value is text: use JSON.stringify for anything else.");
      if (new Blob([v.value]).size > 5 << 20) throw new Refusal("too_big", "A storage value can be at most 5 MB.");
      await good(v, s);
      of(v).set(String(v.key), v.value);
      return { key: String(v.key), value: v.value, shared: v.shared === true };
    },
    "storage.delete": async (v, s) => { await good(v, s); of(v).set(String(v.key), null); return { key: String(v.key), deleted: true, shared: v.shared === true }; },
    "storage.list": async (v, s) => {
      const prefix = String(v.prefix || ""), m = of(v);
      const keys = new Set(saved ? (await saved["storage.list"](v, s)).keys : []);
      for (const [k, t] of m) if (t == null) keys.delete(k); else if (k.startsWith(prefix)) keys.add(k);
      return { keys: [...keys].sort(), ...(prefix ? { prefix } : {}), shared: v.shared === true };
    },
  };
}

// ---------- one frame

export function attachRuntime(iframe, { id, hash, readOnly = false, version = null, only = null, title = null, web = false, oneLoad = false, trial = null, save = null, key: secret = null, shown = () => !iframe.classList?.contains("next") } = {}) {
  const gone = new AbortController();
  let fileCalls = 0;
  const open = new Map();            // request id -> AbortController
  const asking = new Map();          // what -> the question already on its way
  const live = !readOnly && !version;
  const running = () => (typeof hash === "function" ? hash() : hash);
  const framed = window.top !== window;
  const has = (f) => !only || only.includes(f);
  const send = (m) => { if (!gone.signal.aborted) try { iframe.contentWindow?.postMessage({ or: 1, ch: "rt", ...m }, "*"); } catch {} };
  const name = () => (typeof title === "function" ? title() : title) || document.querySelector("#title")?.textContent || document.title;

  // Asks the person for one thing, once, however many requests wait for it. Resolves with a pass for "Allow once".
  function permit(what, extra = {}) {
    const key = JSON.stringify([id, what, extra.server || "", extra.tool || ""]);
    if (no.has(key)) return Promise.reject(new Refusal("denied", "The person didn't allow this."));
    if (framed || document.body?.classList.contains("dx-embed")) return Promise.reject(new Refusal("not_allowed", "Open the render's own page to allow this."));
    const same = what === "tool" ? key + JSON.stringify(extra.args ?? {}) : key;
    if (asking.has(same)) return asking.get(same);
    const p = (async () => {
      // A frame still loading behind the one on the screen waits for its turn; one that stays hidden doesn't get to ask.
      for (let i = 0; !shown(); i++) {
        if (i >= 50 || gone.signal.aborted) throw new Refusal("not_allowed", "Only the render on the screen can ask for that.");
        await new Promise((r) => setTimeout(r, 200));
      }
      const q = await callJson(id, "POST", "/ask", { what, hash: running(), ...extra }, gone.signal);
      if (q.allowed) return null;
      const said = await question(name(), q, gone.signal, { refused: () => no.has(key), args: extra.args, web });
      if (said === "gone") throw new Refusal("cancelled", "The render was closed.");
      if (said !== "yes" && said !== "once") { no.add(key); throw new Refusal("denied", "The person didn't allow this."); }
      return (await callJson(id, "POST", "/allow", { ask: q.ask, once: said === "once" }, gone.signal)).pass || null;
    })().finally(() => asking.delete(same));
    asking.set(same, p);
    return p;
  }
  const files = attachFiles({
    id, running, live, trial, save,
    permit: () => permit("files"),
    refused: () => no.has(JSON.stringify([id, "files", "", ""])) || framed,
    tell: (shared) => send({ type: "event", name: "files", shared }),
  });
  const NEEDS = { ask_claude: "claude", ask_server: "server", ask_tool: "tool" };
  // Runs fn, and once more after each yes it turns out to need.
  async function withPermission(fn, extra = {}) {
    let pass = null;
    for (let i = 0; ; i++) {
      try { return await fn(pass); } catch (e) {
        const what = NEEDS[e.code];
        if (!what || i >= 3) throw e;
        pass = await permit(what, what === "claude" ? {} : what === "server" ? { server: extra.server } : extra);
      }
    }
  }

  // Two questions to Claude are on their way at a time for the whole page: a browser opens only a few connections to one
  // server, and the page's own saves and "Take back" need one too. The rest wait here.
  async function claude(v, signal, onText) {
    await turn(signal);
    try { return await claudeNow(v, signal, onText); } finally { turnDone(); }
  }
  async function claudeNow(v, signal, onText) {
    const res = await withPermission(() => call(id, "POST", "/claude", { hash: running(), messages: v.messages, system: v.system, schema: v.schema, model: v.model }, signal));
    const reader = res.body.getReader();
    const dec = new TextDecoder();
    let buf = "";
    for (;;) {
      let r;
      try { r = await reader.read(); } catch { throw new Refusal(signal.aborted ? "cancelled" : "failed", signal.aborted ? "The question was cancelled." : "Claude's answer broke off. Try again."); }
      buf += r.done ? dec.decode() : dec.decode(r.value, { stream: true });
      let i;
      while ((i = buf.indexOf("\n")) >= 0) {
        const l = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (!l) continue;
        const m = JSON.parse(l);
        if (m.error) throw new Refusal(m.error.code, m.error.message);
        if (m.done) return { text: m.text, data: m.data };
        if (m.text) onText(m.text);
      }
      if (r.done) throw new Refusal("failed", "Claude's answer broke off. Try again.");
    }
  }

  const scopeOf = (v) => (v.shared === true ? "shared" : "personal");
  const handlers = {
    claude: (v, signal, onText) => claude(v, signal, onText),
    // hash: what the value was when read, for storage.update (render-bridge.js), which writes only on top of that.
    "storage.get": async (v, s) => { const r = await callJson(id, "GET", `/storage?scope=${scopeOf(v)}&key=${enc(String(v.key))}`, undefined, s); return { key: r.key, value: r.value, shared: r.shared, hash: r.hash }; },
    "storage.set": async (v, s) => {
      if (typeof v.value !== "string") throw new Refusal("bad_value", "A storage value is text: use JSON.stringify for anything else.");
      const base = typeof v.base === "string" && v.base.length <= 64 ? v.base : undefined;
      const r = await callJson(id, "PUT", "/storage", { scope: scopeOf(v), key: String(v.key), value: v.value, client: CLIENT, ...(base ? { base } : {}) }, s);
      return { key: r.key, value: v.value, shared: r.shared };
    },
    "storage.delete": async (v, s) => { const r = await callJson(id, "DELETE", `/storage?scope=${scopeOf(v)}&key=${enc(String(v.key))}&client=${CLIENT}`, undefined, s); return { key: r.key, deleted: true, shared: r.shared }; },
    "storage.list": async (v, s) => { const r = await callJson(id, "GET", `/storage?scope=${scopeOf(v)}&prefix=${enc(String(v.prefix || ""))}`, undefined, s); return { keys: r.keys, ...(r.prefix ? { prefix: r.prefix } : {}), shared: r.shared }; },
    "mcp.servers": async (v, s) => (await callJson(id, "GET", `/servers?hash=${enc(running())}`, undefined, s)).servers,
    "mcp.tools": async (v, s) => { const server = String(v.server); return (await withPermission(() => callJson(id, "POST", "/tools", { hash: running(), server }, s), { server })).tools; },
    "mcp.call": (v, s) => {
      const x = { server: String(v.server), tool: String(v.tool), args: v.args && typeof v.args === "object" ? v.args : {} };
      return withPermission((pass) => callJson(id, "POST", "/call", { hash: running(), ...x, ...(pass ? { pass } : {}) }, s), x);
    },
  };
  if (trial) Object.assign(handlers, trialStorage(trial === "saved" ? { ...handlers } : null));
  Object.assign(handlers, files.handlers);
  const WRITES = new Set(["claude", "files.add", "files.get", "files.preview", "files.save", "files.delete", "storage.set", "storage.delete", "mcp.servers", "mcp.tools", "mcp.call"]);

  async function onMessage(e) {
    if (e.source !== iframe.contentWindow || gone.signal.aborted) return;
    const m = e.data;
    if (!m || typeof m !== "object" || m.or !== 1 || m.ch !== "rt") return;
    if (secret && m.k !== secret) return;
    if (m.type === "hello") { send({ type: "host" }); return; }
    const rid = m.id;
    if (typeof rid !== "string" || !rid || rid.length > 64) return;
    if (m.type === "cancel") { open.get(rid)?.abort(); return; }
    if (typeof m.type !== "string" || !Object.hasOwn(handlers, m.type) || open.has(rid)) return;
    const fail = (code, message) => send({ type: "answer", id: rid, ok: false, error: { code, message } });
    const ofFiles = m.type.startsWith("files.");
    if (!has(m.type.split(".")[0])) return fail("not_here", ofFiles && web ? 'A dashboard can\'t keep files. Its rows are saved with claude.use("db").' : "This kind of render can't do that.");
    if (trial && !ofFiles && !m.type.startsWith("storage.")) return fail("not_here", "OpenRender is running this by itself to look at it, with nobody there to allow Claude or a tool.");
    if (!live && WRITES.has(m.type)) return fail("read_only", "This is an older or read-only view, so it can't do that.");
    if (ofFiles ? fileCalls >= MAX_FILE_CALLS : open.size - fileCalls >= MAX_OPEN) return fail("busy", "This render is doing too much at once. Wait a moment, then try again.");
    // A file to keep comes beside its name and scope, and what it is, is checked where it is used (render-files.js).
    let value = m.value, file;
    if (m.type === "files.add" && value && typeof value === "object") { file = value.file; value = { name: value.name, shared: value.shared }; }
    if (!fits(value)) return fail("too_big", "That's too much to send at once.");
    const c = new AbortController();
    const stop = () => c.abort();
    // An upload is the page's: it goes on when the frame is gone.
    if (m.type !== "files.add") gone.signal.addEventListener("abort", stop);
    open.set(rid, c);
    if (ofFiles) fileCalls++;
    try {
      const v = value && typeof value === "object" ? value : {};
      if (file !== undefined) v.file = file;
      const got = await handlers[m.type](v, c.signal, (text) => { if (!c.signal.aborted) send({ type: "chunk", id: rid, value: text }); });
      send({ type: "answer", id: rid, ok: true, value: got });
    } catch (err) {
      fail(err instanceof Refusal ? err.code : "failed", err instanceof Refusal ? err.message : "That didn't work. Try again.");
    } finally {
      open.delete(rid);
      if (ofFiles) fileCalls--;
      gone.signal.removeEventListener("abort", stop);
    }
  }
  let loads = 0;
  const onLoad = () => { if (oneLoad && ++loads > 1) detach(); };
  function detach() {
    if (gone.signal.aborted) return;
    removeEventListener("message", onMessage);
    iframe.removeEventListener("load", onLoad);
    files.detach();
    gone.abort();
  }
  addEventListener("message", onMessage);
  iframe.addEventListener("load", onLoad);
  send({ type: "host" });

  return {
    detach,
    // The page passes on the server's events, so a change made elsewhere reaches storage.onChange and files.onChange.
    onEvent(evt) {
      if (evt?.type !== "runtime" || evt.id !== id) return;
      if (has("files")) files.onEvent(evt);
      if (evt.change === "storage" && evt.client !== CLIENT) for (const s of evt.scope === "all" ? [false, true] : [evt.scope === "shared"]) send({ type: "event", name: "storage", shared: s });
    },
  };
}

// ---------- Details: what this render may do

export async function openRuntimePermissions({ id, title = "" }) {
  const d = document.createElement("dialog");
  d.className = "oa-dialog oa-ask";
  d.setAttribute("aria-labelledby", "oa-perm-title");
  const draw = (r) => {
    const rows = [];
    const nothing = !r?.error ? `Nothing yet. ${clean(title, 80) ? `“${esc(clean(title, 80))}”` : "It"} asks you the first time it wants Claude, a tool or to keep files.` : esc(r.error);
    if (r?.claude) rows.push(["Ask Claude", "", { what: "claude" }]);
    if (r?.files?.allowed) {
      const n = keptCount(r.files);
      rows.push(["Keep files", n ? `${many(n, "file")}, which ${n === 1 ? "stays" : "stay"} when you take this back` : "none yet", { what: "files" }]);
    }
    for (const s of r?.servers || []) {
      rows.push([`Use ${clean(s.name, 60)}`, s.tools.length ? "" : "no tool allowed yet", { what: "server", server: s.name }]);
      for (const t of s.tools) rows.push([clean(t, 80), `tool of ${clean(s.name, 60)}`, { what: "tool", server: s.name, tool: t }]);
    }
    d.innerHTML = `<div class="ho-head"><h2 id="oa-perm-title">What this render may do</h2><button type="button" class="icon-btn ho-close" aria-label="Close">${icon("x", 16)}</button></div>
      ${rows.length ? `<ul class="oa-perms">${rows.map(([a, b], i) => `<li><span>${esc(a)}${b ? ` <small>${esc(b)}</small>` : ""}</span><button type="button" class="btn" data-n="${i}" aria-label="Take back: ${esc(a)}">Take back</button></li>`).join("")}</ul>` : `<p>${nothing}</p>`}`;
    d.querySelector(".ho-close").addEventListener("click", () => d.close());
    for (const b of d.querySelectorAll("[data-n]")) b.addEventListener("click", async () => {
      b.disabled = true;
      try { draw(await callJson(id, "DELETE", "/allow", rows[Number(b.dataset.n)][2])); } catch (e) { uiToast(e.message, { error: true }); b.disabled = false; }
    });
  };
  draw(await runtimeInfo(id));
  document.body.append(d);
  d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  d.addEventListener("close", () => d.remove());
  d.showModal();
}

export async function clearRuntimeStorage(id, scope) {
  const r = await callJson(id, "DELETE", `/storage?scope=${scope}`);
  return r.cleared;
}
