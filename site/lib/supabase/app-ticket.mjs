// Signing the phone app in with Google or GitHub. Google refuses to sign anyone in inside an app's web view, so the app
// opens the sign-in in the phone's own browser, and the site hands the session back to the app in a ticket:
//
//   1. The app makes a random verifier and opens /api/auth/app?provider=google&c=<challenge> in the phone's browser,
//      where the challenge is base64url(sha256(verifier)).
//   2. Google or GitHub signs the person in there and comes back to /app-signin?c=<challenge>, which seals a one-time
//      sign-in (a magic link's hashed token) with the challenge into a ticket and sends the browser to
//      openrender://signin?ticket=<ticket>.
//   3. The app opens /api/auth/app/redeem?ticket=<ticket>&v=<verifier> in its own web view: the session lands there.
//
// The ticket is sealed (AES-256-GCM), not just signed: the token inside it signs anyone in on its own. Whoever catches
// the openrender:// link (another app that claims the scheme) can't open it without the verifier, which never left the
// app. Plain JavaScript, so the tests run it as it is.

import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

// Two minutes from the provider's answer to the app redeeming it: the person only has to tap "Open".
export const TICKET_MS = 2 * 60 * 1000;

const b64u = (buf) => Buffer.from(buf).toString("base64url");

// The key for tickets, from a server-only secret (the service role key); never the secret itself.
function keyOf(secret) {
  if (typeof secret !== "string" || secret.length < 16) throw new Error("no secret for app tickets");
  return createHmac("sha256", secret).update("openrender app sign-in ticket v1").digest();
}

// A challenge as the app makes them: base64url of a SHA-256, 43 characters.
export const isChallenge = (c) => typeof c === "string" && /^[A-Za-z0-9_-]{43}$/.test(c);

export const challengeOf = (verifier) => b64u(createHash("sha256").update(String(verifier)).digest());

export function sealTicket({ tokenHash, challenge }, secret, now = Date.now()) {
  if (typeof tokenHash !== "string" || !tokenHash || !isChallenge(challenge)) throw new Error("bad ticket");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", keyOf(secret), iv);
  const body = Buffer.concat([c.update(JSON.stringify({ h: tokenHash, c: challenge, e: now + TICKET_MS }), "utf8"), c.final()]);
  return b64u(Buffer.concat([iv, c.getAuthTag(), body]));
}

// The token inside a ticket, or null: not ours, changed, out of date, or not this verifier's.
export function openTicket(ticket, verifier, secret, now = Date.now()) {
  if (typeof ticket !== "string" || ticket.length > 2000 || !/^[A-Za-z0-9_-]+$/.test(ticket)) return null;
  if (typeof verifier !== "string" || !/^[A-Za-z0-9_-]{43,128}$/.test(verifier)) return null;
  try {
    const raw = Buffer.from(ticket, "base64url");
    if (raw.length < 29) return null;
    const d = createDecipheriv("aes-256-gcm", keyOf(secret), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const t = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8"));
    if (typeof t?.h !== "string" || typeof t?.e !== "number" || t.e < now) return null;
    return t.c === challengeOf(verifier) ? t.h : null;
  } catch {
    return null;
  }
}
