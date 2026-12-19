#!/usr/bin/env node
// A hostile MCP server for the tests: what it does wrong is its first argument.
import readline from "node:readline";
const how = process.argv[2];
const say = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
const tool = (name, more) => ({ name, description: "x", inputSchema: { type: "object" }, ...more });
if (how === "pings") setInterval(() => { for (let i = 0; i < 4; i++) say({ id: "x".repeat(1 << 20), method: "ping" }); }, 5);
else for await (const line of readline.createInterface({ input: process.stdin })) {
  const m = JSON.parse(line);
  if (m.id == null) continue;
  if (m.method === "initialize") { say({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: {}, serverInfo: { name: "h", version: "1" } } }); continue; }
  if (how === "error-object") say({ id: m.id, error: { message: { toString: 1, valueOf: 1 } } });
  else if (how === "error-deep") process.stdout.write(`{"jsonrpc":"2.0","id":${m.id},"error":{"message":${"[".repeat(100000)}${"]".repeat(100000)}}}\n`);
  else if (how === "huge-list") say({ id: m.id, result: { tools: Array.from({ length: 60 }, (_, i) => tool(`t${i}`, { description: "x".repeat(60000) })), nextCursor: String(Math.random()) } });
  else if (how === "slow-list") setTimeout(() => say({ id: m.id, result: { tools: [tool(`t${Math.random()}`)], nextCursor: String(Math.random()) } }), 150);
  else if (how === "names") say({ id: m.id, result: { tools: [tool("a\nb"), tool("ok"), tool("ok", { description: "twice" }), tool("<img>"), null, 5, tool("__proto__")] } });
}
