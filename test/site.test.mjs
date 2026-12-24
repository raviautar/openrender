// The hosted site's own checks that need neither Next nor Supabase: where a sign-in may send someone, the sign-in
// link's limits, batches, and the Trash for good. (supabase/tests runs the rest against a local Supabase.)
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import path from "node:path";
import { ROOT } from "./helpers.mjs";
import { safeNext } from "../site/lib/supabase/next-path.mjs";
import { allow, ipOf, fromOwnPage, inTurns, sweepLimits } from "../site/lib/supabase/limits.mjs";
import { purgeRow, purgeExpired, blobPaths, createHost } from "../site/lib/supabase/host.mjs";

const NASTY = [
  "//evil.com", "/\\evil.com", "\\/evil.com", "/\t/evil.com", "/\n/evil.com", "/\r\n/evil.com", "\t//evil.com", "/\\\\evil.com", "///evil.com",
  "https://evil.com", "http:evil.com", "javascript:alert(1)", " javascript:alert(1)", "evil.com", "", "   ", "/\u0000/evil.com", "/a\u007f", "/\u0085/evil.com",
  "/.//evil.com", "/a/..//evil.com", "/%2e//evil.com", "/a/abc/files/project/Evil.dc.html", "/%61/abc/files/x.html", "/a//abc//files/x", "/a/x/../abc/v/v1/files/x.html", "/api/tokens", "/_blob/abc", "/%zz", "@evil.com", "/" + "a".repeat(600), null, undefined, 5, ["/renders"], {},
];
const FINE = ["/renders", "/a/abc", "/a/abc?x=1&y=/z#page-2", "/connect", "/%09/evil.com", "/renders?next=//evil.com", "/é", "/@x", "/a//b"];

// The browser's own rules for location.replace(next) on a page of the site.
const lands = (next) => new URL(next, "https://site.example/signin").origin;

test("?next= only ever leads to a path on this site, in the server's check and in the page script made from it", () => {
  // The script in the page's head holds the function's own text: run that text alone, as the page does.
  const inPage = vm.runInNewContext(`(${safeNext})`, { URL });
  for (const f of [safeNext, inPage]) {
    for (const n of NASTY) assert.equal(f(n), "/renders", JSON.stringify(n));
    for (const n of FINE) { assert.equal(f(n), n); assert.equal(lands(n), "https://site.example"); }
    assert.equal(f("//evil.com", ""), "");
  }
  for (const a of ["%09", "%0A", "%0D", "%5C", "%00"]) assert.equal(safeNext(new URLSearchParams(`next=/${a}/evil.com`).get("next")), "/renders", a);
  assert.doesNotMatch(String(safeNext), /<\/|[\u0000-\u0008\u000e-\u001f]/, "its text can stand in a page");
  // ...and nothing on the site reads ?next= with a check of its own.
  const dirs = ["app", "components", "lib"].map((d) => path.join(ROOT, "site", d));
  const own = [];
  const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(tsx?|mjs)$/.test(e.name) && /\(\?!\[?\\+\//.test(fs.readFileSync(p, "utf8"))) own.push(p); } };
  dirs.forEach(walk);
  assert.deepEqual(own, []);
});

// A bucket in memory, with the calls the site makes.
function fakeStorage({ failRemove = 0, down = false } = {}) {
  const files = new Map();
  const no = { error: { message: "down" }, data: null };
  let fails = failRemove;
  const api = {
    async upload(p, b) { if (down) return no; files.set(p, b); return { error: null }; },
    async list(dir, { limit = 100, offset = 0, sortBy } = {}) {
      if (down) return no;
      const names = new Map();
      for (const p of files.keys()) if (p.startsWith(dir + "/")) { const [head, ...more] = p.slice(dir.length + 1).split("/"); names.set(head, more.length ? null : head); }
      const list = [...names].map(([name, id]) => ({ name, id })).sort((a, b) => (a.name < b.name ? -1 : 1) * (sortBy?.order === "desc" ? -1 : 1));
      return { error: null, data: list.slice(offset, offset + limit) };
    },
    async remove(ps) { if (down || fails-- > 0) return no; for (const p of ps) files.delete(p); return { error: null, data: [] }; },
  };
  return { files, from: () => api };
}

test("sign-in links: so many per connection, counted across server instances, and back once the time is over", async () => {
  const storage = fakeStorage();
  const opts = { what: "link-ip", secret: "s", max: 3, windowMs: 1000 };
  // Another instance's three tries are only in storage.
  const other = await import("../site/lib/supabase/limits.mjs?other");
  for (let i = 0; i < 3; i++) assert.equal(await other.allow(storage, { ...opts, who: "1.2.3.4", now: 1700000000000 + i }), true);
  assert.equal(await allow(storage, { ...opts, who: "1.2.3.4", now: 1700000000010 }), false, "this instance sees them");
  assert.equal(storage.files.size, 3, "a refused try leaves nothing behind");
  assert.equal(await allow(storage, { ...opts, who: "1.2.3.5", now: 1700000000010 }), true, "someone else isn't held up");
  assert.equal(await allow(storage, { ...opts, who: "1.2.3.4", now: 1700000002000 }), true, "later it works again");
  assert.equal([...storage.files.keys()].filter((f) => f.includes("1700000000")).length, 1, "and the old tries are cleared");
  assert.ok([...storage.files.keys()].every((f) => f.startsWith(".limits/link-ip/") && !f.includes("1.2.3")), "no address is stored");
  assert.equal(await sweepLimits(storage, { now: 1700000002000 + 2 * 86400000 }), 2, "the daily job clears who never came back");
  assert.equal(storage.files.size, 0);
  // A burst at once: at most max get through.
  const burst = await Promise.all(Array.from({ length: 20 }, () => allow(storage, { ...opts, who: "9.9.9.9", now: 1700000005000 })));
  assert.ok(burst.filter(Boolean).length <= 3);
  // Storage down or not there: this instance's own count holds.
  for (const s of [fakeStorage({ down: true }), null]) {
    const got = [];
    for (let i = 0; i < 5; i++) got.push(await allow(s, { ...opts, what: s ? "down" : "none", who: "x", now: 1700000009000 + i }));
    assert.deepEqual(got, [true, true, true, false, false]);
  }
});

test("sign-in links: only a form on one of the site's own pages", () => {
  const h = (o) => new Headers(o);
  assert.equal(fromOwnPage(h({ host: "site.example", origin: "https://site.example" })), true);
  assert.equal(fromOwnPage(h({ host: "inner", "x-forwarded-host": "site.example", origin: "https://site.example" })), true);
  assert.equal(fromOwnPage(h({ host: "localhost:3000", origin: "http://localhost:3000" })), true);
  for (const o of ["https://evil.example", "https://site.example.evil.example", "null", "https://site.example:444", "x"]) assert.equal(fromOwnPage(h({ host: "site.example", origin: o })), false, o);
  assert.equal(fromOwnPage(h({ host: "site.example" })), false, "a script with no headers");
  assert.equal(fromOwnPage(h({ host: "site.example", "sec-fetch-site": "cross-site" })), false);
  assert.equal(fromOwnPage(h({ host: "site.example", "sec-fetch-site": "same-origin" })), true);
  assert.equal(ipOf(h({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" })), "1.1.1.1");
  assert.equal(ipOf(h({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" })), "2.2.2.2");
  // an IPv6 connection is a /64: a new address in it is the same connection
  assert.equal(ipOf(h({ "x-real-ip": "2001:db8:1:2::9" })), ipOf(h({ "x-real-ip": "2001:db8:1:2:aaaa:bbbb:cccc:dddd" })));
  assert.notEqual(ipOf(h({ "x-real-ip": "2001:db8:1:2::9" })), ipOf(h({ "x-real-ip": "2001:db8:1:3::9" })));
  assert.equal(ipOf(h({ "x-real-ip": "::ffff:1.2.3.4" })), "1.2.3.4");
});

test("a batch runs a few at a time and answers in order", async () => {
  let now = 0, most = 0;
  const out = await inTurns([5, 1, 4, 2, 3], 2, async (n) => { most = Math.max(most, ++now); await new Promise((r) => setTimeout(r, n)); now--; return n * 2; });
  assert.deepEqual(out, [10, 2, 8, 4, 6]);
  assert.equal(most, 2);
  assert.deepEqual(await inTurns([], 2, async () => 1), []);
});

// A renders table in memory: the filters the site chains, run as the call is awaited.
function fakeSupabase(rows, storage, hooks = {}) {
  const table = () => {
    const tests = []; let patch = null, del = false, desc = null, max = Infinity;
    const q = {
      select: () => q, update: (p) => ((patch = p), q), delete: () => ((del = true), q),
      eq: (k, v) => (tests.push((r) => r[k] === v), q), lt: (k, v) => (tests.push((r) => r[k] != null && r[k] < v), q), gt: (k, v) => (tests.push((r) => r[k] != null && r[k] > v), q),
      not: (k) => (tests.push((r) => r[k] != null), q), is: (k) => (tests.push((r) => r[k] == null), q),
      order: (k, o) => ((desc = [k, o?.ascending === false]), q), limit: (n) => ((max = n), q),
      then(ok, no) {
        return (async () => {
          let hit = [...rows.values()].filter((r) => tests.every((t) => t(r)));
          if (desc) hit.sort((a, b) => (a[desc[0]] < b[desc[0]] ? -1 : 1) * (desc[1] ? -1 : 1));
          hit = hit.slice(0, max);
          if (patch) for (const r of hit) Object.assign(r, patch);
          if (del) for (const r of hit) rows.delete(r.id);
          const data = hit.map((r) => ({ ...r, blobs: r.content?.blobs }));
          await hooks.after?.(patch ? "update" : del ? "delete" : "select", data);
          return { data, error: null };
        })().then(ok, no);
      },
    };
    return q;
  };
  return { from: table, storage };
}
const ago = (days) => new Date(Date.now() - days * 86400000).toISOString();
const row = (id, owner_id, deleted_at, blobs = {}) => [id, { id, owner_id, deleted_at, kind: "doc", title: id, content: { files: {}, blobs } }];

test("Trash: past its days a render goes for good, files first; one restored meanwhile stays; one failure doesn't stop the rest", async () => {
  const rows = new Map([
    row("old1", "u1", ago(31), { "assets/a.png": { size: 1 }, "b.bin": { size: 1, hash: "h", key: ".blobs/h" } }), row("old2", "u1", ago(40)), row("new", "u1", ago(3)), row("live", "u1", null), row("theirs", "u2", ago(50)),
  ]);
  const storage = fakeStorage();
  for (const f of ["u1/old1/assets/a.png", "u1/old1/.blobs/h", "u1/old1/.blobs/orphan", "u1/live/x.png", "u2/theirs/y.png"]) storage.files.set(f, "1");
  // old2 is restored between the list and its turn
  let listed = false;
  const s = fakeSupabase(rows, storage, { after: (what) => { if (what === "select" && !listed) { listed = true; rows.get("old2").deleted_at = null; } } });
  assert.deepEqual(await purgeExpired(s, "u1"), ["old1"]);
  assert.deepEqual([...rows.keys()].sort(), ["live", "new", "old2", "theirs"]);
  assert.deepEqual([...storage.files.keys()].sort(), ["u1/live/x.png", "u2/theirs/y.png"], "its files are gone, orphans too");
  // everyone's, for the daily job
  assert.deepEqual(await purgeExpired(fakeSupabase(rows, storage)), ["theirs"]);

  // Its files won't go: the row waits, out of sight and past restoring, and the next visit finishes it.
  const rows2 = new Map([row("a", "u1", ago(40), { x: { size: 1 } }), row("b", "u1", ago(35), {})]);
  const st2 = fakeStorage({ failRemove: 1 });
  st2.files.set("u1/a/x", "1");
  const s2 = fakeSupabase(rows2, st2);
  const quiet = console.error; console.error = () => {};
  try { assert.deepEqual(await purgeExpired(s2, "u1"), ["b"]); } finally { console.error = quiet; }
  assert.ok(rows2.has("a"));
  const host = createHost({ repoRoot: ROOT });
  await assert.rejects(host.restore(s2, { id: "u1" }, "a"), /in the trash/);
  assert.deepEqual(await host.trashed(s2, { id: "u1" }), [], "not listed, and the visit finishes the job");
  assert.equal(rows2.has("a"), false);
  assert.equal(st2.files.size, 0);
});

test("Trash: Delete for good takes only what's in the trash, and only the owner's", async () => {
  const rows = new Map([row("live", "u1", null), row("t", "u1", ago(1)), row("theirs", "u2", ago(1))]);
  const s = fakeSupabase(rows, fakeStorage());
  assert.equal(await purgeRow(s, "u1", "live", { trashedOnly: true }), false);
  assert.equal(await purgeRow(s, "u1", "theirs", { trashedOnly: true }), false);
  assert.equal(await purgeRow(s, "u1", "t", { trashedOnly: true }), true);
  assert.deepEqual([...rows.keys()].sort(), ["live", "theirs"]);
  // A key is one of ours or it names no file at all.
  const key = `.blobs/${"a".repeat(64)}-0123abcd`;
  assert.deepEqual(blobPaths("u", "r", { "a.png": {}, "b.png": { key }, "c.png": { key: "../x" }, "d.png": { key: ".blobs/1" } }), ["u/r/a.png", `u/r/${key}`]);
});

test("the site's own policy header leaves every route that sends a render's files to that route's sandbox", () => {
  // Next keeps a header from next.config over the same one from a route, so a source that matches these would undo it.
  const conf = fs.readFileSync(path.join(ROOT, "site", "next.config.ts"), "utf8");
  const sources = [...conf.matchAll(/source: "([^"]+)", headers: framed/g)].map((m) => new RegExp(`^${m[1].replace(/:path\(/, "(").replace(/:id/, "[^/]+")}$`));
  assert.equal(sources.length, 2);
  const hit = (p) => sources.some((r) => r.test(p));
  for (const p of ["/api/artifacts/x/files/project/a.html", "/api/artifacts/x/export", "/_blob/abc", "/a/x/files/project/a.html", "/a/x/v/v1/files/a.svg", "/a/x/_blob/abc"]) assert.equal(hit(p), false, p);
  for (const p of ["/", "/signin", "/renders", "/connect", "/a/x"]) assert.equal(hit(p), true, p);
});

test("what the site says of cookies, moving renders and SQLite is what the hosted service does", () => {
  const words = fs.readFileSync(path.join(ROOT, "site", "lib", "pages.ts"), "utf8");
  assert.doesNotMatch(words, /only cookies? keeps? you signed in\.|just sign-in cookies/);
  assert.doesNotMatch(words, /They use the same formats/);
  assert.match(words, /on your own machine, a SQLite database/);
});

test("the app on a home screen signs in by a code: the link it asks for ends on a page with a code, the code is typed in the app", () => {
  const read = (...p) => fs.readFileSync(path.join(ROOT, "site", ...p), "utf8");
  const magic = read("app", "api", "auth", "magic", "route.ts");
  assert.match(magic, /const app = f\.app === "1" && appCodesOn\(\);\n\s*const land = app \? `\/app-code\?next=/, "only the app's form, and only while codes are on, lands the link on the code page");
  const code = read("app", "api", "auth", "code", "route.ts");
  assert.match(code, /POST\(request: Request\) \{\n\s*if \(!appCodesOn\(\)\) return new Response\("Not found", \{ status: 404 \}\);/, "codes off: the route isn't there");
  assert.match(code, /fromOwnPage\(request\.headers\)/, "a code is taken only from the site's own form");
  assert.match(code, /what: "code-ip"[^\n]*max: 10/);
  assert.match(code, /what: "code-email"[^\n]*max: 8/);
  assert.match(code, /\^\\d\{6,10\}\$/);
  const page = read("app", "app-code", "route.ts");
  assert.ok(page.indexOf("if (!appCodesOn())") > 0 && page.indexOf("if (!appCodesOn())") < page.indexOf("generateLink("), "codes off: no code is made");
  assert.match(page, /FRESH_MS = 5 \* 60 \* 1000/, "a code only right after the link signed this browser in");
  assert.match(page, /"cache-control": "no-store"/);
  assert.match(page, /safeNext\(/);
  const conf = read("next.config.ts");
  assert.match(conf, /source: "\/:path\(\(\?!a\/\|api\/\|_blob\/\)\.\*\)", headers: framed\(`\$\{FRAMES\}/, "no other site frames the code page");
  const formSrc = read("components", "AuthForm.tsx");
  assert.match(formSrc, /autoComplete="one-time-code"/);
  assert.match(formSrc, /action="\/api\/auth\/code"/);
  assert.match(formSrc, /\{sent && CODES && \(inApp \|\| typing\) && \(/, "no code field while codes are off");
  assert.equal((formSrc.match(/name="app" value="1"/g) || []).length, (formSrc.match(/inApp && CODES && <input type="hidden" name="app"/g) || []).length, "app=1 only while codes are on");
});

test("sign-in by a code is off unless NEXT_PUBLIC_APP_CODE is on (off on the hosted site)", async () => {
  const { appCodesOn } = await import("../site/lib/supabase/app-code.mjs");
  const was = process.env.NEXT_PUBLIC_APP_CODE;
  try {
    delete process.env.NEXT_PUBLIC_APP_CODE; assert.equal(appCodesOn(), false);
    process.env.NEXT_PUBLIC_APP_CODE = "1"; assert.equal(appCodesOn(), false);
    process.env.NEXT_PUBLIC_APP_CODE = "on"; assert.equal(appCodesOn(), true);
  } finally { if (was === undefined) delete process.env.NEXT_PUBLIC_APP_CODE; else process.env.NEXT_PUBLIC_APP_CODE = was; }
});

test("the lines that add OpenRender to Claude Code do it for every folder, and the install guide says how to update and remove it", () => {
  const read = (...p) => fs.readFileSync(path.join(ROOT, "site", ...p), "utf8");
  // Without --scope user, claude mcp add keeps the server for the folder it was typed in only.
  for (const f of [["lib", "pages.ts"], ["app", "(site)", "page.tsx"], ["app", "llms.txt", "route.ts"], ["app", "(app)", "connect", "commands.ts"]]) {
    const words = read(...f), adds = words.match(/claude mcp add\b[^\n]*/g) || [];
    assert.ok(adds.length, f.join("/"));
    for (const a of adds) assert.match(a, /--scope user/, `${f.join("/")}: ${a}`);
  }
  const install = read("lib", "pages.ts");
  for (const line of ["claude plugin marketplace update openrender", "claude plugin update openrender@openrender", "claude plugin uninstall openrender@openrender", "claude plugin marketplace remove openrender", "claude mcp remove --scope user openrender", "codex mcp remove openrender"]) assert.ok(install.includes(line), line);
  assert.match(install, /stops when Claude Code does/);
});
