// The boards' file pass (site/lib/supabase/file-pass.mjs): made for one person, read back only as made, never forged.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { makePass, readPass, PASS_PATH, PASS_HOURS } = await import(path.join(HERE, "..", "..", "site", "lib", "supabase", "file-pass.mjs"));
const SECRET = "test-secret-not-a-real-key";
const ME = "795ea8d8-9602-4508-9e9e-67e24554f317";
const YOU = "11111111-2222-4333-8444-555555555555";

test("a pass reads back as its person until it runs out", async () => {
  const now = Date.UTC(2026, 11, 18, 12);
  const p = await makePass(SECRET, ME, now);
  const got = await readPass(SECRET, p, now + 1000);
  assert.equal(got.userId, ME);
  assert.equal(await readPass(SECRET, p, now + PASS_HOURS * 3600 * 1000 + 1000), null, "out of date");
});

test("a pass can't be forged, moved to someone else, or read with another secret", async () => {
  const p = await makePass(SECRET, ME);
  const [, exp, sig] = p.split(".");
  assert.equal(await readPass(SECRET, `${YOU}.${exp}.${sig}`), null, "another person");
  assert.equal(await readPass(SECRET, `${ME}.${Number(exp) + 3600}.${sig}`), null, "a longer life");
  assert.equal(await readPass("another-secret", p), null);
  assert.equal(await readPass(SECRET, p.slice(0, -1) + (p.endsWith("A") ? "B" : "A")), null, "a changed signature");
  for (const bad of [undefined, "", "x", `${ME}.1.2`, "a".repeat(300)]) assert.equal(await readPass(SECRET, bad), null);
  assert.equal(await makePass(undefined, ME), null, "no secret, no pass");
  assert.equal(await makePass(SECRET, "not-a-user"), null);
});

test("a pass opens a render's files only, never its page or the API", () => {
  for (const ok of ["/a/UxQ9HjsdhFtE/files/assets/x.jpg", "/a/UxQ9HjsdhFtE/files/project/support.js", "/a/X1/v/v12/files/assets/a.png", "/a/X1/_blob/0123456789abcdef0123456789abcdef"]) assert.ok(PASS_PATH.test(ok), ok);
  for (const no of ["/a/UxQ9HjsdhFtE", "/a/UxQ9HjsdhFtE/", "/api/artifacts/UxQ9HjsdhFtE/files/x", "/renders", "/a/../api/x/files/y"]) assert.ok(!PASS_PATH.test(no), no);
});
