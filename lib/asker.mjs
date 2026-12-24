// Claude Code's session id as the server sees it: a hash, the same in the MCP server (x-openrender-asker) and in its hooks
// (bin/at-work.mjs). No dependencies.
import crypto from "node:crypto";

export const askerOf = (id) => (typeof id === "string" && id.trim() ? crypto.createHash("sha256").update(`openrender ${id.trim()}`).digest("hex").slice(0, 32) : null);
