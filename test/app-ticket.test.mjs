// The phone app's sign-in ticket (site/lib/supabase/app-ticket.mjs): only the app that asked can open it, and only soon.
import { test } from "node:test";
import assert from "node:assert/strict";
import { challengeOf, isChallenge, openTicket, sealTicket, TICKET_MS } from "../site/lib/supabase/app-ticket.mjs";

const SECRET = "a-service-role-key-for-tests-only";
const V = "verifier-made-by-the-app-0123456789abcdefghijk";
const C = challengeOf(V);

test("the challenge is base64url of a SHA-256", () => {
  assert.equal(C.length, 43);
  assert.ok(isChallenge(C));
  assert.ok(!isChallenge("short"));
  assert.ok(!isChallenge(C.slice(0, 42) + "/"));
});

test("the app that holds the verifier gets the token back", () => {
  const t = sealTicket({ tokenHash: "hash123", challenge: C }, SECRET);
  assert.equal(openTicket(t, V, SECRET), "hash123");
});

test("the token can't be read from the ticket", () => {
  const t = sealTicket({ tokenHash: "hash123", challenge: C }, SECRET);
  assert.ok(!Buffer.from(t, "base64url").toString("latin1").includes("hash123"));
});

test("another verifier, another secret, a changed ticket or a late one: nothing", () => {
  const now = 1_000_000;
  const t = sealTicket({ tokenHash: "hash123", challenge: C }, SECRET, now);
  assert.equal(openTicket(t, V.replace("0", "1"), SECRET, now), null);
  assert.equal(openTicket(t, V, SECRET + "x", now), null);
  const raw = Buffer.from(t, "base64url");
  raw[raw.length - 1] ^= 1;
  assert.equal(openTicket(raw.toString("base64url"), V, SECRET, now), null);
  assert.equal(openTicket(t, V, SECRET, now + TICKET_MS + 1), null);
  assert.equal(openTicket(t, V, SECRET, now + TICKET_MS - 1), "hash123");
});

test("junk is refused without throwing", () => {
  for (const bad of [undefined, null, "", "!!", "a".repeat(3000), 5]) assert.equal(openTicket(bad, V, SECRET), null);
  assert.equal(openTicket(sealTicket({ tokenHash: "h", challenge: C }, SECRET), "short", SECRET), null);
  assert.throws(() => sealTicket({ tokenHash: "h", challenge: "nope" }, SECRET));
  assert.throws(() => sealTicket({ tokenHash: "h", challenge: C }, ""));
});
