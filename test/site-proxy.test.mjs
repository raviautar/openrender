// Which requests the site's proxy runs for (site/proxy.ts): each is a second call on Vercel. The question an open page asks
// all day and an agent's calls go past it; every page and all the rest of the API go through it, to keep the session.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./helpers.mjs";

test("the hello of an open page and an agent's calls go past the proxy; pages, the API and a render's files don't", () => {
  const src = fs.readFileSync(path.join(ROOT, "site/proxy.ts"), "utf8"), matcher = JSON.parse(/matcher: \[(".*")\]/.exec(src)[1]);
  const runs = (p) => new RegExp(`^${matcher}$`).test(p);
  for (const p of ["/api/events", "/api/mcp", "/_next/static/a.js", "/viewer/ui.js", "/at/Ab3_x9-Zq01k/viewer/vendor/map.json", "/of/Ab3_x9-Zq01k/viewer/vendor/map.json", "/favicon.ico"]) assert.equal(runs(p), false, p);
  for (const p of ["/renders", "/a/x1", "/a/x1/project/home.dc.html", "/api/artifacts", "/api/artifacts/x1", "/api/artifacts/api/events", "/api/eventsx", "/api/mcp/x", "/api/info", "/connect"]) assert.equal(runs(p), true, p);
  // its route answers for the session itself, with a client that may set the cookies
  assert.match(fs.readFileSync(path.join(ROOT, "site/app/api/events/route.ts"), "utf8"), /serve/);
});
