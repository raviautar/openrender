#!/usr/bin/env node
// A stand-in for the `claude` command: says what it was started with in log.jsonl beside it, and answers by what the
// question holds. Never talks to anyone.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
const here = path.dirname(fileURLToPath(import.meta.url));
const log = (o) => fs.appendFileSync(path.join(here, "log.jsonl"), JSON.stringify({ pid: process.pid, ...o }) + "\n");
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
const argv = process.argv.slice(2);
const schema = argv.includes("--json-schema") ? argv[argv.indexOf("--json-schema") + 1] : null;
let stdin = "";
for await (const c of process.stdin) stdin += c;
log({ argv, env: process.env, cwd: process.cwd(), files: fs.readdirSync(process.cwd()), stdin });
const text = JSON.parse(stdin).message.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
const has = (w) => text.includes(w);
const init = { type: "system", subtype: "init", tools: schema ? ["StructuredOutput"] : [], mcp_servers: [], skills: [], slash_commands: [], plugins: [{ name: "x", source: "x@builtin" }] };
if (has("LOADS_TOOL")) init.tools = ["Bash"];
if (has("LOADS_SERVER")) init.mcp_servers = [{ name: "claude.ai Slack", status: "connected" }];
if (has("LOADS_SKILL")) init.skills = ["deploy"];
if (has("LOADS_PLUGIN")) init.plugins = [{ name: "x", source: "x@somewhere" }];
if (!has("NO_REPORT")) out(init);
const bad = (o) => { out({ type: "result", subtype: "success", is_error: true, ...o }); process.exit(1); };
if (has("SIGNED_OUT")) bad({ api_error: "no_credential", result: "Not logged in · Please run /login" });
if (has("USED_UP")) bad({ api_error_status: 429, result: "You've hit your session limit · resets 3pm" });
if (has("BUSY")) bad({ api_error_status: 529, result: "Overloaded" });
if (has("CRASH")) { process.stderr.write("Error at /Users/someone/secret/path\n"); process.exit(3); }
if (has("HANG")) { setInterval(() => {}, 1000); await new Promise(() => {}); }
const delta = (t) => out({ type: "stream_event", parent_tool_use_id: null, event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } } });
if (has("FLOOD")) { for (let i = 0; i < 3000; i++) delta("x".repeat(1000)); }
if (has("SLOW")) await new Promise((r) => setTimeout(r, 400));
if (schema) out({ type: "result", subtype: "success", is_error: false, result: '{"name":"Ada"}', structured_output: { name: "Ada" } });
else { delta("Hel"); delta("lo"); out({ type: "result", subtype: "success", is_error: false, result: "Hello" }); }
