// read_skill: the skills' texts for an agent that has only this server. In OpenRender on a computer they come with the
// plugin; on the hosted site nothing but the tools does, and what they say about a type names the skill with the rest.
import fs from "node:fs";

export const SKILL_OF = { design: "design", whiteboard: "whiteboard", doc: "docs", slides: "slides", sheet: "sheets", data: "data", "design-system": "design-system" };
const NAMES = ["openrender", ...Object.values(SKILL_OF), "comments", "render-runtime"];

export const SKILL_TOOL = {
  name: "read_skill",
  description: "What makes a render good and every way to build one, a guide each: openrender (all types: the loop, a first draft that is this person's), then the type's own. Read both once, before you build.",
  inputSchema: { type: "object", properties: { name: { type: "string", enum: NAMES } }, required: ["name"] },
};

// What the guides, written for OpenRender on a computer, have that isn't so on the site.
const HERE = "On the hosted site: a file of the user's doesn't go in by its path (import_file gives an address to send it to, write_file takes that as upload); look_at takes an id; each call stands alone, so give the base you read; no folders, archive, code renders, animations or command line; all of the user's renders are in Your renders (/renders on the site), on any phone or computer where they sign in to the same account.\n\n";

export function readSkill({ name } = {}, ToolError) {
  if (!NAMES.includes(name)) throw new ToolError(`name is one of ${NAMES.join(", ")}`);
  return HERE + fs.readFileSync(new URL(`../skills/${name}/SKILL.md`, import.meta.url), "utf8").replace(/^---\n[\s\S]*?\n---\n+/, "");
}

// "The docs skill" in what a tool says, as the call that reads it.
export const asCall = (text) => text.replace(/\bthe ([a-z-]+) skill\b/gi, (all, name) => (NAMES.includes(name) ? `read_skill ${name}` : all));
