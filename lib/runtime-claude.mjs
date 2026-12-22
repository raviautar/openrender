// OpenRender: one question to Claude for a render, through the `claude` command on this machine. No dependencies.
//
// The command runs with no tools, no MCP servers, no settings, skills, hooks or CLAUDE.md, no saved session, in a new
// empty temporary folder that is removed after. What the render wrote goes to stdin as one JSON line, never into an
// argument or a shell. The answer schema alone is an argument, parsed and written out again by us, and no shell runs.
// The command uses the person's own sign-in: OpenRender never reads it, and passes on no key or token it finds in its
// own environment.
//
// The flags are not taken on trust: the command's own start report lists the tools, servers, skills and plugins it
// loaded, and a run that reports any (beyond the one that returns a structured answer) is stopped before it answers.
//
// OPENRENDER_CLAUDE names another command to run (the tests use a stand-in).

import fs from "./files.mjs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";

export const TEXT_MAX = 200_000;           // characters in one question, every message together
export const FILES_MAX = 20;               // pictures and PDFs in one question
export const IMAGE_MAX = 5 << 20;          // one picture
export const FILE_MAX = 20 << 20;          // one PDF
export const FILES_TOTAL = 20 << 20;
export const SCHEMA_MAX = 16_000;
export const ANSWER_MAX = 1 << 20;
export const TIMEOUT_MS = 180_000;
const MESSAGES_MAX = 100, PARTS_MAX = 500, SCHEMA_DEPTH = 40;

export class ClaudeError extends Error {
  constructor(code, message, status = 400) { super(message); this.code = code; this.status = status; }
}
const bad = (m) => new ClaudeError("bad_request", m, 400);

const SYSTEM = "You answer questions that a small app on the person's own computer sends you. The app shows your answer as it is, so give only what was asked for, with no preamble. You have no tools and can't open files or links; what you need is in the message.";

const IMAGE = { "image/png": [0x89, 0x50, 0x4e, 0x47], "image/jpeg": [0xff, 0xd8, 0xff], "image/gif": [0x47, 0x49, 0x46, 0x38], "image/webp": [0x52, 0x49, 0x46, 0x46] };
const PDF = [0x25, 0x50, 0x44, 0x46];
const starts = (buf, sig) => sig.every((b, i) => buf[i] === b);
// Nothing a render sends is deeper than this: a deeper value is refused before anything walks it.
export function shallow(v, max = SCHEMA_DEPTH) {
  let level = [v];
  for (let d = 0; level.length; d++) {
    if (d > max) return false;
    const next = [];
    for (const x of level) if (x && typeof x === "object") for (const k of Object.keys(x)) if (x[k] && typeof x[k] === "object") next.push(x[k]);
    level = next;
  }
  return true;
}

// The render's question as one user message, built from scratch: only the fields named here get through.
export function buildQuestion(q = {}) {
  if (!q || typeof q !== "object") throw bad("Send a question: {prompt} or {messages}.");
  let messages = q.messages;
  if (messages == null) {
    if (typeof q.prompt !== "string" || !q.prompt.trim()) throw bad("The question is empty.");
    messages = [{ role: "user", content: q.prompt }];
  }
  if (!Array.isArray(messages) || !messages.length) throw bad("messages is a list with at least one message.");
  if (messages.length > MESSAGES_MAX) throw new ClaudeError("too_big", `A question can hold at most ${MESSAGES_MAX} messages.`, 413);
  if (messages[messages.length - 1]?.role !== "user") throw bad("The last message is the user's.");
  let chars = 0, files = 0, size = 0, count = 0;
  const text = (s) => {
    if (typeof s !== "string") throw bad("A text part holds text.");
    chars += s.length;
    if (chars > TEXT_MAX) throw new ClaudeError("too_big", "The question is too long: at most 200,000 characters.", 413);
    return { type: "text", text: s };
  };
  const file = (part) => {
    const src = part.source;
    if (src?.type === "text" && part.type === "document") return text(src.data);
    if (src?.type !== "base64" || typeof src.data !== "string") throw bad("A picture or PDF is sent as base64 data.");
    const isPdf = part.type === "document";
    const want = isPdf ? PDF : Object.hasOwn(IMAGE, src.media_type) ? IMAGE[src.media_type] : null;
    if (!want || (isPdf && src.media_type !== "application/pdf")) throw bad("Claude takes PNG, JPEG, GIF and WebP pictures, and PDFs.");
    if (++files > FILES_MAX) throw new ClaudeError("too_big", `A question can hold at most ${FILES_MAX} files.`, 413);
    const max = isPdf ? FILE_MAX : IMAGE_MAX;
    if (src.data.length > Math.ceil(max / 3) * 4 + 4) throw new ClaudeError("too_big", isPdf ? "A PDF can be at most 20 MB." : "A picture can be at most 5 MB.", 413);
    const buf = Buffer.from(src.data, "base64");
    if (!starts(buf, want) || (src.media_type === "image/webp" && buf.toString("latin1", 8, 12) !== "WEBP")) throw bad("A file isn't what its type says.");
    size += buf.length;
    if (size > FILES_TOTAL) throw new ClaudeError("too_big", "The files of one question can be at most 20 MB together.", 413);
    return { type: part.type, source: { type: "base64", media_type: src.media_type, data: buf.toString("base64") } };
  };
  const parts = (c) => {
    if (typeof c === "string") return [text(c)];
    if (!Array.isArray(c)) throw bad("A message's content is text or a list of parts.");
    if ((count += c.length) > PARTS_MAX) throw new ClaudeError("too_big", `A question can hold at most ${PARTS_MAX} parts.`, 413);
    return c.map((p) => {
      if (p?.type === "text") return text(p.text);
      if (p?.type === "image" || p?.type === "document") return file(p);
      throw bad("A message holds text, pictures and PDFs.");
    });
  };
  const content = [];
  if (q.system != null && q.system !== "") content.push(text(`Instructions for this answer:\n${typeof q.system === "string" ? q.system : ""}`));
  const many = messages.length > 1;
  if (many) content.push({ type: "text", text: "The conversation so far, oldest first. Answer its last message as the assistant." });
  for (const m of messages) {
    if (m?.role !== "user" && m?.role !== "assistant") throw bad("A message's role is user or assistant.");
    if (many) content.push({ type: "text", text: m.role === "user" ? "The user said:" : "The assistant said:" });
    content.push(...parts(m.content));
  }
  if (!content.some((c) => c.type !== "text" || c.text.trim())) throw bad("The question is empty.");
  // Claude Code takes a part that starts with a slash as a command of its own, also with commands switched off: every
  // part starts with a word of ours.
  for (const c of content) if (c.type === "text") c.text = `Text:\n${c.text}`;
  let schema = null;
  if (q.schema != null) {
    if (typeof q.schema !== "object" || Array.isArray(q.schema)) throw bad("schema is a JSON Schema object.");
    if (q.schema.type !== "object") throw bad('The schema\'s type is "object": put a list inside a property.');
    if (!shallow(q.schema)) throw bad("The schema is nested too deeply.");
    schema = JSON.stringify(q.schema);
    if (schema.length > SCHEMA_MAX) throw new ClaudeError("too_big", "The schema is too long: at most 16,000 characters.", 413);
  }
  return { content, schema, model: modelOf(q.model) };
}

// A render picks between two: any name with "haiku" in it is Haiku, all others Sonnet.
export const modelOf = (m) => (typeof m === "string" && /haiku/i.test(m) ? "haiku" : "sonnet");

const KEEP = ["HOME", "USER", "LOGNAME", "PATH", "LANG", "LC_ALL", "LC_CTYPE", "TMPDIR", "TEMP", "TMP", "CLAUDE_CONFIG_DIR",
  "XDG_CONFIG_HOME", "HTTP_PROXY", "HTTPS_PROXY", "NO_PROXY", "http_proxy", "https_proxy", "no_proxy", "NODE_EXTRA_CA_CERTS",
  "SystemRoot", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "PATHEXT", "COMSPEC"];
export function cleanEnv(from = process.env) {
  const env = {};
  for (const k of KEEP) if (from[k] != null) env[k] = from[k];
  return env;
}

export function findClaude(env = process.env) {
  const named = env.OPENRENDER_CLAUDE;
  const runs = (f) => { try { fs.accessSync(f, fs.constants.X_OK); return fs.statSync(f).isFile(); } catch { return false; } };
  if (named) return runs(named) ? path.resolve(named) : null;
  const dirs = [...String(env.PATH || "").split(path.delimiter), path.join(os.homedir(), ".local", "bin"), "/opt/homebrew/bin", "/usr/local/bin"];
  for (const d of dirs) if (path.isAbsolute(d)) for (const n of process.platform === "win32" ? ["claude.exe"] : ["claude"]) if (runs(path.join(d, n))) return path.join(d, n);
  return null;
}

export function claudeArgs({ model, schema }) {
  return ["-p", "--safe-mode", "--restricted", "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}',
    "--setting-sources", "", "--no-session-persistence", "--disable-slash-commands", "--no-chrome",
    "--permission-mode", "dontAsk", "--permission-prompts", "none", "--system-prompt", SYSTEM, "--model", model,
    "--input-format", "stream-json", "--output-format", "stream-json", "--include-partial-messages", "--verbose",
    ...(schema ? ["--json-schema", schema] : [])];
}

const PLAIN = {
  missing: "Claude Code isn't installed on this computer, so this render can't ask Claude.",
  signed_out: "Claude Code is signed out on this computer. Sign in there, then try again.",
  usage: "Claude's usage limit is reached for now. Try again later.",
  overloaded: "Claude is busy right now. Try again in a minute.",
  timeout: "Claude took too long to answer. Try again.",
  cancelled: "The question was cancelled.",
  too_long: "Claude's answer was too long. Ask for less at once.",
  failed: "Claude couldn't answer this time. Try again.",
  not_bare: "Claude Code started with tools or connectors switched on, so OpenRender stopped it.",
};
export const plain = (code, status = 502) => new ClaudeError(code, PLAIN[code] || PLAIN.failed, status);

// Whether the command's start report says it loaded nothing but what we asked for.
export function bare(init, schema) {
  const none = (v) => v == null || (Array.isArray(v) && v.length === 0);
  return Array.isArray(init?.tools) && init.tools.every((t) => schema && t === "StructuredOutput")
    && Array.isArray(init.mcp_servers) && init.mcp_servers.length === 0
    && none(init.skills) && none(init.slash_commands)
    && (init.plugins == null || (Array.isArray(init.plugins) && init.plugins.every((p) => /@builtin$/.test(p?.source || ""))));
}

// Which plain error a failed run is, from what the command said. Its own words are never passed on.
function reason(r, stderr) {
  const said = `${r?.api_error || ""} ${r?.error || ""} ${typeof r?.result === "string" ? r.result : ""} ${Array.isArray(r?.errors) ? r.errors.filter((x) => typeof x === "string").join(" ") : ""} ${stderr}`;
  const st = r?.api_error_status;
  if (st === 401 || /no_credential|authentication_(failed|error)|not logged in|run \/login|invalid api key|oauth token/i.test(said)) return "signed_out";
  if (st === 529 || /overloaded/i.test(said)) return "overloaded";
  if (st === 429 || /(usage|session|weekly|rate)[ _-]?limit|hit your .*limit|limit reached|credit balance|billing_error/i.test(said)) return "usage";
  return "failed";
}

// Children still running and their folders, ended with this process however it ends.
const running = new Map();   // kill() -> folder
process.on("exit", () => { for (const [kill, cwd] of running) { kill(); try { fs.rmSync(cwd, { recursive: true, force: true }); } catch {} } });

// Asks, and resolves with {text, data?, model}. onText(piece) hears the answer as it comes.
export function askClaude(question, { onText = () => {}, signal, timeoutMs = TIMEOUT_MS, env = process.env } = {}) {
  const bin = findClaude(env);
  if (!bin) return Promise.reject(plain("missing", 503));
  if (signal?.aborted) return Promise.reject(plain("cancelled", 499));
  return new Promise((resolve, reject) => {
    const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-ask-"));
    const group = process.platform !== "win32";
    let child, done = false, started = false, timer = null, text = "", last = null, tail = "", stderr = "";
    const kill = () => { try { group ? process.kill(-child.pid, "SIGKILL") : child.kill("SIGKILL"); } catch {} };
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (child?.pid) kill();
      running.delete(kill);
      try { fs.rmSync(cwd, { recursive: true, force: true }); } catch {}
      err ? reject(err) : resolve(value);
    };
    const onAbort = () => finish(plain("cancelled", 499));
    running.set(kill, cwd);
    try {
      // No attachments: an @path in a render's words stays words and never becomes a file's content.
      child = spawn(bin, claudeArgs(question), { cwd, env: { ...cleanEnv(env), CLAUDE_CODE_DISABLE_ATTACHMENTS: "1" }, shell: false, detached: group, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
    } catch { return finish(plain("missing", 503)); }
    signal?.addEventListener("abort", onAbort);
    timer = setTimeout(() => finish(plain("timeout", 504)), timeoutMs);
    child.on("error", (e) => finish(plain(e.code === "ENOENT" || e.code === "EACCES" ? "missing" : "failed", 503)));
    child.stdin.on("error", () => {});
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (s) => { if (stderr.length < 4000) stderr += s.slice(0, 4000); });
    const line = (l) => {
      let m;
      try { m = JSON.parse(l); } catch { return; }
      if (m?.type === "system" && m.subtype === "init") {
        if (!bare(m, !!question.schema)) return finish(plain("not_bare", 500));
        started = true;
        return;
      }
      if (m?.type === "result") { last = m; return; }
      if (!started) { if (m?.type === "stream_event" || m?.type === "assistant") finish(plain("not_bare", 500)); return; }
      const d = m?.type === "stream_event" && !m.parent_tool_use_id && m.event?.type === "content_block_delta" ? m.event.delta : null;
      if (d?.type === "text_delta" && typeof d.text === "string") {
        text += d.text;
        if (text.length > ANSWER_MAX) return finish(plain("too_long"));
        if (!question.schema) onText(d.text);
      }
    };
    child.stdout.on("data", (s) => {
      if (done) return;
      tail += s;
      let i;
      while (!done && (i = tail.indexOf("\n")) >= 0) { const l = tail.slice(0, i); tail = tail.slice(i + 1); if (l.trim()) line(l); }
      if (tail.length > ANSWER_MAX * 8) finish(plain("too_long"));
    });
    child.on("close", (code) => {
      if (done) return;
      if (tail.trim()) line(tail);
      if (done) return;
      if (!last || last.is_error || (last.subtype && last.subtype !== "success")) return finish(plain(code === 127 ? "missing" : reason(last, stderr)));
      if (!started) return finish(plain("not_bare", 500));
      const answer = typeof last.result === "string" ? last.result : text;
      if (answer.length > ANSWER_MAX) return finish(plain("too_long"));
      if (question.schema && last.structured_output === undefined) return finish(plain("failed"));
      finish(null, { text: answer, model: question.model, ...(question.schema ? { data: last.structured_output } : {}) });
    });
    child.stdin.end(JSON.stringify({ type: "user", message: { role: "user", content: question.content } }) + "\n");
  });
}
