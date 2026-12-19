// What a writer last read, said one way everywhere. No dependencies.
//
// A write that replaces something whole (a doc's tab, a file, a slide, a board, a theme, a slide's notes) may carry
// `base`: the hash of what its writer read. When the thing changed since, the write is refused with 409 and nothing is
// written, so the writer reads it again and makes the change on top. A write with no base is taken as it is: that is
// what clients from before this do, and what it replaces is kept (a version, or the file's earlier copies).
//
// contentHash is what the server and the tools hand out. A page works out its own hashes (viewer/board-source.js's
// textHash, viewer/doc-md.js's hashText) and those are understood too: sameBase takes any of the three.
// base "none" says: there was nothing there.

import crypto from "node:crypto";
import { textHash } from "../viewer/board-source.js";
import { hashText } from "../viewer/doc-md.js";

export const NONE = "none";
const bytes = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(String(v ?? ""), "utf8"));

export const contentHash = (v) => (v == null ? NONE : crypto.createHash("sha1").update(bytes(v)).digest("hex").slice(0, 12));

// Whether base names v (a string or a Buffer; null when there is nothing there).
export function sameBase(base, v) {
  const b = String(base).trim().replace(/^"(.*)"$/, "$1");
  if (b === NONE) return v == null;
  const buf = bytes(v);
  if (b === contentHash(buf)) return true;
  const text = buf.toString("utf8");
  return b === textHash(text) || b === hashText(text);
}
