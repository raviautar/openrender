// Which style.css a web page gets when several are about: the one made with it (the same agent session), one linked to
// it by hand, or one in a folder a person made for it; never another job's only because it has the same title, and an
// old page never takes one made since by another job. lib/code.mjs beside.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S;
const call = async (method, p, body, job) => {
  const r = await fetch(S.url + p, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(job ? { "x-openrender-made-in": job } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  assert.ok(r.ok, `${method} ${p}: ${JSON.stringify(j)}`);
  return j;
};
const make = async (kind, title, text, job) => {
  const a = await call("POST", "/api/artifacts", { type: "code", kind, title, ...(kind === "code" ? { language: title.endsWith(".css") ? "css" : "javascript" } : {}) }, job);
  await call("PUT", `/api/artifacts/${a.id}/code`, { text }, job);
  return a.id;
};
const css = async (page) => {
  const r = await fetch(`${S.url}/a/${page}/run/style.css`, { headers: { "sec-fetch-dest": "style", "sec-fetch-mode": "no-cors", "sec-fetch-site": "cross-site" } });
  return r.status === 200 ? r.text() : r.status;
};
const PAGE = (n) => `<!doctype html><html><head><link rel="stylesheet" href="style.css"></head><body><h1>${n}</h1></body></html>`;

before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S?.stop());

test("two jobs, each a page and its style.css, side by side at the top: each page gets its own", async () => {
  const a = await make("html", "Bakery page", PAGE("Bakery"), "job-a");
  await make("code", "style.css", "/* bakery */", "job-a");
  const b = await make("html", "Bike shop page", PAGE("Bikes"), "job-b");
  await make("code", "style.css", "/* bikes */", "job-b");
  assert.equal(await css(a), "/* bakery */", "not the newer one of another job");
  assert.equal(await css(b), "/* bikes */");
  const read = await call("GET", `/api/artifacts/${a}/code`);
  assert.equal(read.files.length, 1);
  assert.notEqual(read.files[0].id, null);
});

test("two jobs in one folder: each page still gets its own", async () => {
  const f = await call("POST", "/api/folders", { name: "Clients" });
  const a = await make("html", "Florist page", PAGE("Florist"), "job-c");
  const ac = await make("code", "style.css", "/* florist */", "job-c");
  const b = await make("html", "Dentist page", PAGE("Dentist"), "job-d");
  const bc = await make("code", "style.css", "/* dentist */", "job-d");
  for (const id of [a, ac, b, bc]) await call("PATCH", `/api/artifacts/${id}`, { folder: f.id });
  assert.equal(await css(a), "/* florist */");
  assert.equal(await css(b), "/* dentist */");
});

test("an old page that never had a style.css doesn't take one another job makes since, in its folder or not", async () => {
  const f = await call("POST", "/api/folders", { name: "Old ones" });
  const old = await make("html", "Old landing page", PAGE("Old"), "job-e");
  await call("PATCH", `/api/artifacts/${old}`, { folder: f.id });
  const top = await make("code", "style.css", "/* someone else's */", "job-f");
  assert.equal(await css(old), 404);
  await call("PATCH", `/api/artifacts/${top}`, { folder: f.id });
  assert.equal(await css(old), 404, "a folder shared with another job's file isn't a link");
});

test("linked by hand: a file another job made for the page, and the link wins over the job's own", async () => {
  const page = await make("html", "Café menu page", PAGE("Café"), "job-g");
  assert.equal(await css(page), 404);
  const later = await make("code", "style.css", "/* made later for the café */", "job-h");
  await call("PATCH", `/api/artifacts/${page}`, { loads: { "style.css": later } }, "job-h");
  assert.equal(await css(page), "/* made later for the café */");
  await make("code", "style.css", "/* the café job's own, newer */", "job-g");
  assert.equal(await css(page), "/* made later for the café */", "the link holds");
  await call("PATCH", `/api/artifacts/${page}`, { loads: { "style.css": null } });
  assert.equal(await css(page), "/* the café job's own, newer */", "the link taken off: the job's own");
  for (const bad of [{ "style.css": "nope!" }, { "../x.css": later }, ["style.css"]]) {
    const r = await fetch(`${S.url}/api/artifacts/${page}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ loads: bad }) });
    assert.equal(r.status, 400, JSON.stringify(bad));
  }
});

test("made by a person, in a folder of their own: taken; at the top level beside another's: not", async () => {
  const page = await make("html", "Hand-made page", PAGE("Hand"));
  const mine = await make("code", "style.css", "/* by hand */");
  assert.equal(await css(page), 404, "two loose files made by hand are not linked");
  const f = await call("POST", "/api/folders", { name: "Hand-made" });
  for (const id of [page, mine]) await call("PATCH", `/api/artifacts/${id}`, { folder: f.id });
  assert.equal(await css(page), "/* by hand */");
});

test("an agent links a file it makes to a page another session made: create_code {page}, and the page's read says it", async () => {
  const page = await make("html", "Garden centre page", PAGE("Garden"), "job-i");
  const client = { async call(method, p, body) { const r = await fetch(S.url + p, { method, headers: { ...(body == null ? {} : { "content-type": "application/json" }), "x-openrender-made-in": "job-j" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Builder" });
  const told = await T.run("get_code", { id: page });
  assert.match(told.map((c) => c.text).join("\n"), new RegExp(`style\\.css \\(none yet\\); one made elsewhere joins it by create_code \\{kind: "code", title, page: "${page}"\\}`));
  const made = JSON.parse((await T.run("create_code", { kind: "code", language: "css", title: "style.css", code: "/* garden */", page })).map((c) => c.text).join(""));
  assert.equal(made.page, `${page} loads it as style.css.`);
  assert.equal(await css(page), "/* garden */");
  await assert.rejects(T.run("create_code", { kind: "code", code: "x", page }), /page goes with a title/);
});

test("the hosted site keeps no code renders, so no page there takes anybody's file", async (t) => {
  const { hosted } = await import("./fake-supabase.mjs");
  const ann = hosted(t).person("ann");
  for (const kind of ["html", "code"]) {
    const r = await ann.call("POST", "/api/artifacts", { type: "code", kind, title: kind === "code" ? "style.css" : "Page" });
    assert.equal(r.status, 400);
    assert.match(JSON.stringify(r.body), /Code renders work in OpenRender on your own computer/);
  }
});
