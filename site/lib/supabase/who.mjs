// Who is signed in, as the browser may keep it to tell one person from the next (copies.mjs): not their id itself.
import crypto from "node:crypto";

export const whoOf = (id) => (id ? crypto.createHash("sha256").update(`openrender who\0${id}`).digest("base64url").slice(0, 16) : "");
