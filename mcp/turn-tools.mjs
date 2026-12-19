// turn_into: a render made into another type (lib/turn-into.mjs), with no model. What can be made into what is in
// viewer/turn-into.js.

import { say } from "./say.mjs";
import { TARGETS, cantTurn, orList, kindWord } from "../viewer/turn-into.js";

const enc = encodeURIComponent;
const PAIRS = Object.keys(TARGETS).map((t) => `${kindWord(t).replace(/^a /, "")} to ${orList(TARGETS[t])}`).join("; ");
export const TURN_INTO = [...new Set(Object.values(TARGETS).flat())];

export const TURN_TOOLS = [{
  name: "turn_into",
  description: `Make a new artifact of another type from this one, in a second, the original unchanged: ${PAIRS}. It keeps what is there and rewrites nothing; what has no place comes back as left. For the same content in another form, or a first draft you then improve (look at it). To tell it another way (a pitch from a long doc), read this one and write the new one yourself.`,
  inputSchema: {
    type: "object", additionalProperties: false, required: ["id", "to"],
    properties: {
      id: { type: "string" },
      to: { type: "string", enum: [...TURN_INTO, "dashboard"], description: "data is a dashboard." },
      params: { type: "object", description: "A dashboard's filters, e.g. {\"region\": \"EMEA\"}." },
    },
  },
}];

export function makeTurnTools({ client, artifactLink, agent, ToolError }) {
  return { handlers: {
    async turn_into({ id, to, params }) {
      if (id == null || id === "") throw new ToolError("id is needed");
      to = { dashboard: "data", deck: "slides", presentation: "slides", document: "doc", docs: "doc" }[String(to).toLowerCase()] || to;
      const a = await client.call("GET", `/api/artifacts/${enc(id)}`);
      const no = cantTurn(a.type, to);
      if (no) throw new ToolError(no);
      const r = await client.call("POST", `/api/artifacts/${enc(id)}/turn-into`, { to, ...(params ? { params } : {}), as: "agent", name: agent() || "Agent" });
      return say({
        id: r.id, type: r.type, title: r.title, url: artifactLink(r.id), ...(r.left?.length ? { left: r.left } : {}),
        tell: `Give the user this link${r.left?.length ? `, and say what was left out (left: ${r.type === "slides" ? "also on a skipped slide at the end" : "the new one doesn't say it"})` : ""}. The original is unchanged. Look at the new one before you call it done.`,
      });
    },
  } };
}
