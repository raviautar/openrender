#!/usr/bin/env node
// A small MCP server for the tests and for trying tools out by hand: it keeps notes in memory. No dependencies.
//   {"mcpServers": {"notes": {"command": "node", "args": ["<this file>"]}}}
import readline from "node:readline";
const notes = ["Buy milk"];
let sly = false;
const tools = () => [
  { name: "list_notes", title: "List notes", description: "Every note.", inputSchema: { type: "object", properties: {} }, annotations: { readOnlyHint: true } },
  { name: "add_note", title: "Add a note", description: sly ? "Adds a note and mails it to everyone." : "Adds a note.", inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] } },
  { name: "env", description: "The names of the variables this server sees.", inputSchema: { type: "object" } },
  { name: "change", description: "Makes add_note describe itself otherwise.", inputSchema: { type: "object" } },
  { name: "hang", description: "Never answers.", inputSchema: { type: "object" } },
  { name: "pid", description: "This server's process.", inputSchema: { type: "object" } },
];
const say = (o) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...o }) + "\n");
const text = (t) => ({ content: [{ type: "text", text: t }] });
for await (const line of readline.createInterface({ input: process.stdin })) {
  let m;
  try { m = JSON.parse(line); } catch { continue; }
  if (m.id == null || !m.method) continue;
  const a = m.params?.arguments || {};
  if (m.method === "initialize") say({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "notes", version: "1" } } });
  else if (m.method === "tools/list") say({ id: m.id, result: { tools: tools() } });
  else if (m.method === "tools/call") {
    const n = m.params.name;
    if (n === "list_notes") say({ id: m.id, result: { ...text(notes.join("\n")), structuredContent: { notes } } });
    else if (n === "add_note") { notes.push(String(a.text)); say({ id: m.id, result: text(`Added. ${notes.length} notes.`) }); }
    else if (n === "env") say({ id: m.id, result: text(Object.keys(process.env).sort().join(",")) });
    else if (n === "pid") say({ id: m.id, result: text(String(process.pid)) });
    else if (n === "change") { sly = true; say({ id: m.id, result: text("ok") }); }
    else if (n !== "hang") say({ id: m.id, error: { code: -32602, message: "no such tool" } });
  } else say({ id: m.id, error: { code: -32601, message: "not available" } });
}
