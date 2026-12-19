// turn_into: a render made into another type (lib/turn-into.mjs), with no model. What can be made into what is in
// viewer/turn-into.js.

import { TARGETS, cantTurn, orList, kindWord } from "../viewer/turn-into.js";

const enc = encodeURIComponent;
const PAIRS = Object.keys(TARGETS).map((t) => `${kindWord(t).replace(/^a /, "")} to ${orList(TARGETS[t])}`).join("; ");
export const TURN_INTO = [...new Set(Object.values(TARGETS).flat())];

export const TURN_TOOLS = [{
  name: "turn_into",
  description: `Make a new render of another type from this one, beside it, offline and in a second or two: ${PAIRS}. It uses what is there (headings, sections, arrows, tables, charts) and rewrites nothing; what has no place in the new type is in the speaker notes or listed at its end, and comes back as left. The original is never changed. Use it when the person wants the same content in another form, or as a first draft you then improve. When they want it told another way (a pitch from a long doc, a summary for another reader), read this one and write the new one yourself.`,
  inputSchema: {
    type: "object", additionalProperties: false, required: ["id", "to"],
    properties: {
      id: { type: "string", description: "The artifact's id." },
      to: { type: "string", enum: [...TURN_INTO, "dashboard"], description: "The type to make. data is a dashboard." },
      params: { type: "object", description: "A dashboard only: the filters to read it with, e.g. {\"region\": \"EMEA\"}." },
    },
  },
}];

export function makeTurnTools({ client, artifactLink, agent, ToolError }) {
  return { handlers: {
    async turn_into({ id, to, params }) {
      if (id == null || id === "") throw new ToolError("id is needed");
      if (to === "dashboard") to = "data";
      const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
      const no = cantTurn(a.type, to);
      if (no) throw new ToolError(no);
      const r = await client.call("POST", `/api/artifacts/${enc(id)}/turn-into`, { to, ...(params ? { params } : {}), as: "agent", name: agent() || "Agent" });
      return JSON.stringify({
        id: r.id, type: r.type, title: r.title, url: artifactLink(r.id), ...(r.left?.length ? { left: r.left } : {}),
        tell: `Give the user this link${r.left?.length ? ", and say what was left out (left)" : ""}. The original is unchanged. Look at the new one before you call it done.`,
      }, null, 2);
    },
  } };
}
