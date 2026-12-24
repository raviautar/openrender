#!/usr/bin/env node
// Claude Code's hooks (hooks/hooks.json): the moment the person sends the agent a message (asked) and the moment it stops
// (done), told to OpenRender, so the pages the agent was working on show it at work at once, not from its first call.
// Reads the hook's JSON on stdin (session_id). Says nothing and never fails: Claude goes on either way, within 2 s.
// The server: OPENRENDER_URL, else http://127.0.0.1:PORT (4321), as the MCP server finds it (mcp/server.mjs).
import { askerOf } from "../lib/asker.mjs";

const state = process.argv[2] === "done" ? "done" : "asked";
const quit = setTimeout(() => process.exit(0), 2000);
let input = "";
process.stdin.on("data", (d) => { input += d; if (input.length > 1e6) process.exit(0); });
process.stdin.on("end", async () => {
  try {
    const asker = askerOf(JSON.parse(input || "{}").session_id);
    if (!asker) return;
    const base = (process.env.OPENRENDER_URL || `http://127.0.0.1:${Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 4321}`).replace(/\/+$/, "");
    const token = (process.env.OPENRENDER_ACCESS_TOKEN || "").trim();
    await fetch(`${base}/api/agent/at-work`, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify({ asker, state }), signal: AbortSignal.timeout(1500) });
  } catch {} finally { clearTimeout(quit); process.exit(0); }
});
