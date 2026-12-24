// What an agent reads before its first call, in every chat: the tool list, the server's instructions and each skill's
// name and description (its frontmatter). It grows by nothing: words go out before words come in.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeTools } from "../mcp/tools.mjs";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const MOST = 33693;      // 24 December 2026 (loop 24b89246)

export function firstReading() {
  const T = makeTools({ client: { call: async () => ({}) }, link: (p) => p, agent: () => "x" });
  const server = fs.readFileSync(path.join(ROOT, "mcp/server.mjs"), "utf8");
  const said = /const INSTRUCTIONS = ([\s\S]*?);\n/.exec(server)[1];
  // (the instructions are string literals joined with +: their text, without running the file)
  const instructions = [...said.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => JSON.parse(`"${m[1]}"`)).join("");
  let skills = 0;
  for (const d of fs.readdirSync(path.join(ROOT, "skills"))) {
    const f = path.join(ROOT, "skills", d, "SKILL.md");
    if (fs.existsSync(f)) skills += /^---\n([\s\S]*?)\n---/.exec(fs.readFileSync(f, "utf8"))[1].length;
  }
  return { tools: JSON.stringify(T.list).length, instructions: instructions.length, skills };
}

test(`what an agent reads first is ${MOST.toLocaleString("en-US")} characters or less`, () => {
  const r = firstReading(), all = r.tools + r.instructions + r.skills;
  assert.ok(all <= MOST, `${all.toLocaleString("en-US")} characters (tools ${r.tools}, instructions ${r.instructions}, skills ${r.skills}): take words out before putting words in`);
  assert.ok(r.instructions > 500 && r.skills > 1000, "all three are read");
});
