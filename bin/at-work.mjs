#!/usr/bin/env node
// Claude Code's hooks (hooks/hooks.json; asked runs in the background, done is waited for the few milliseconds this takes,
// as claude -p ends with its answer and takes a background hook with it): the moment the person sends
// the agent a message (asked) and the moment it stops (done), told to OpenRender, so the pages the agent was working on
// show it at work at once, not from its first call. What is sent: that this session is at work or done, as a hash of
// its id. Nothing of what the person typed.
// It does nothing at all unless this very session has used an OpenRender on this computer in the last day (the MCP server
// leaves a mark for it, lib/asker.mjs), and it sends only to that one, never elsewhere, whatever OPENRENDER_URL says.
// OPENRENDER_AT_WORK=off turns it off.
// The hook's input holds the prompt: this reads only as far as the session's id, keeps nothing else, writes nothing, says
// nothing, and goes; the message itself goes from a process of its own.
// where (waited for, at most 0.8 s): what the server says of where the person is on the decks this session worked on
// lately (the slide in view, their last step there), printed for the agent to read with the message, so "this one" is
// known before it reads anything. Asked of the same server only, by the same hash; nothing when there is nothing.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { askerOf, atWorkOff, marked, localServer } from "../lib/asker.mjs";

const [mode, ...rest] = process.argv.slice(2);

if (mode === "--send") {
  const [state, asker, url] = rest;
  const base = localServer(url);
  const token = (process.env.OPENRENDER_ACCESS_TOKEN || "").trim();
  if (base && /^[0-9a-f]{32}$/.test(asker || "") && (state === "asked" || state === "done")) {
    fetch(`${base}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ asker, state }), signal: AbortSignal.timeout(1500) })
      .catch(() => {}).finally(() => process.exit(0));
  } else process.exit(0);
} else {
  const state = mode === "done" ? "done" : mode === "where" ? "where" : "asked";
  if (atWorkOff()) process.exit(0);
  setTimeout(() => process.exit(0), 2000).unref();
  const where = async (asker, base) => {
    const token = (process.env.OPENRENDER_ACCESS_TOKEN || "").trim();
    try {
      const r = await fetch(`${base}/api/agent/where`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ asker }), signal: AbortSignal.timeout(800) });
      const say = r.ok ? (await r.json())?.say : null;
      if (Array.isArray(say) && say.length) process.stdout.write(`OpenRender: ${say.filter((x) => typeof x === "string").map((x) => x.slice(0, 600)).slice(0, 3).join("\n")}\n`);
    } catch {}
    process.exit(0);
  };
  // The key "session_id" outside any string: inside one, its quotes would be escaped. Only a short tail is kept between
  // chunks, so a long prompt read on the way is never held whole.
  const ID = /(?<!\\)"session_id"\s*:\s*"([^"\\]{1,200})"/;
  let tail = "", seen = 0;
  const found = (id) => {
    process.stdin.destroy();
    const asker = askerOf(id);
    const base = asker && marked(asker);
    if (base && state === "where") return where(asker, localServer(base));
    if (base) {
      try { spawn(process.execPath, [fileURLToPath(import.meta.url), "--send", state, asker, base], { detached: true, stdio: "ignore", windowsHide: true }).unref(); } catch {}
    }
    process.exit(0);
  };
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (d) => {
    const text = tail + d;
    const m = ID.exec(text);
    if (m && (m.index > 0 || seen === 0)) return found(m[1]);
    seen += d.length;
    if (seen > 4e6) process.exit(0);
    tail = text.slice(-256);
  });
  process.stdin.on("end", () => process.exit(0));
  process.stdin.on("error", () => process.exit(0));
}
