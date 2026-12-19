// The boards' file pass (site/lib/supabase/file-pass.mjs): made for one person, read back only as made, never forged.
import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const { makePass, readPass, makeFontKey, readFontKey, withFontKeys, PASS_PATH, PASS_BLOB, PASS_HOURS } = await import(path.join(HERE, "..", "..", "site", "lib", "supabase", "file-pass.mjs"));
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
  for (const ok of ["/a/UxQ9HjsdhFtE/files/assets/x.jpg", "/a/UxQ9HjsdhFtE/files/project/support.js", "/a/X1/v/v12/files/assets/a.png", "/a/X1/_blob/0123456789abcdef0123456789abcdef", "/api/artifacts/UxQ9HjsdhFtE/ds/tokens.css"]) assert.ok(PASS_PATH.test(ok), ok);
  for (const no of ["/a/UxQ9HjsdhFtE", "/a/UxQ9HjsdhFtE/", "/api/artifacts/UxQ9HjsdhFtE/files/x", "/renders", "/a/../api/x/files/y", "/api/artifacts/UxQ9HjsdhFtE/ds", "/api/artifacts/UxQ9HjsdhFtE/ds/tokens.css/x"]) assert.ok(!PASS_PATH.test(no) && !PASS_BLOB.test(no), no);
  assert.ok(PASS_BLOB.test("/_blob/0123456789abcdef"));
});

test("a font's key opens that one file, and stands in for nothing else", async () => {
  const font = "/a/UxQ9HjsdhFtE/files/project/fonts/Brand.woff2";
  const k = await makeFontKey(SECRET, ME, font);
  assert.equal((await readFontKey(SECRET, k, font)).userId, ME);
  assert.equal(await readFontKey(SECRET, k, font.replace("Brand", "Other")), null, "another file");
  assert.equal(await readPass(SECRET, k), null, "not a pass");
  assert.equal(await readFontKey(SECRET, await makePass(SECRET, ME), font), null, "nor the other way round");
  assert.equal(await readFontKey(SECRET, k, font, Date.now() + PASS_HOURS * 3600 * 1000 + 1000), null, "out of date");
  for (const p of ["/a/UxQ9HjsdhFtE/files/project/canvas.json", "/api/artifacts/x.woff2", "/_blob/x.woff2"]) assert.equal(await makeFontKey(SECRET, ME, p), null, p);
});

test("a frame's HTML and CSS name fonts with their keys; other addresses stay as they are", async () => {
  const base = "https://site.example/a/UxQ9HjsdhFtE/files/project/Home.dc.html";
  const css = `@font-face{src:url("fonts/A b.woff2") format("woff2"),url(fonts/A.woff2) format("woff2"),url('/a/Sys1/files/project/fonts/B.ttf#x')}
.x{background:url(assets/pic.png)} @font-face{src:url(https://other.example/C.woff2)} @font-face{src:url(data:font/woff2;base64,AA.woff2)}`;
  const out = await withFontKeys(SECRET, ME, css, base);
  const urls = [...out.matchAll(/url\(["']?([^"')]+)/g)].map((m) => m[1]);
  assert.equal(urls.filter((u) => u.includes("k=")).length, 3, out);
  for (const u of urls.filter((u) => u.includes("k="))) {
    const at = new URL(u, base);
    assert.equal((await readFontKey(SECRET, at.searchParams.get("k"), at.pathname))?.userId, ME, u);
  }
  assert.ok(out.includes("url(assets/pic.png)") && out.includes("url(https://other.example/C.woff2)"));
  assert.equal((await withFontKeys(SECRET, ME, out, base)).match(/k=/g).length, 3, "a key already there is replaced, not added to");
});
