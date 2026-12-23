// An agent's answer to a comment stays where the person sees it: the agent answers in the thread and leaves resolving to
// the person (a resolved thread leaves the page). The skill, the tools and AGENTS.md say so, and none says to resolve
// once the change is made.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { makeTools } from "../mcp/tools.mjs";
import { ROOT } from "./helpers.mjs";

const read = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");

test("the comments skill and AGENTS.md leave resolving to the person", () => {
  for (const p of ["skills/comments/SKILL.md", "AGENTS.md"]) {
    const s = read(p);
    assert.doesNotMatch(s, /resolve: true` when it's fully handled|resolve a thread once its change is made|Resolve a thread once its change is made/i, p);
  }
  assert.match(read("skills/comments/SKILL.md"), /Leave the thread open: the user reads your answer under their comment and resolves it\./);
  assert.match(read("skills/comments/SKILL.md"), /Resolve only when they ask you to/);
});

test("reply_to_comment and list_comments say to resolve only when the user asks", () => {
  const tools = makeTools({ client: { call: async () => ({}) }, link: (p) => p });
  const one = (n) => tools.list.find((t) => t.name === n);
  assert.match(one("reply_to_comment").inputSchema.properties.resolve.description, /only when the user asks you to/);
  assert.match(one("list_comments").description, /leave the thread for the user to resolve/);
});
