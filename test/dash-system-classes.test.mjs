// A dashboard made on a design system has the system's type styles and components as classes, under the page's own styles;
// one that was only linked to a system before keeps its page as it is, since its own classes may have the same names.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { lookCss } from "../viewer/dash-looks.js";

const TOKENS = JSON.stringify({ color: { tokens: [{ name: "tide", value: "#0f7173", usage: "The primary colour" }] }, type: { groups: [{ name: "Text", styles: [{ name: "headline", fontSize: "32px", fontWeight: "700" }] }] } });
let S;
before(async () => { S = await startServer(); });
after(() => S.stop());
const api = async (url, { method = "GET", body, headers = {} } = {}) => { const r = await fetch(S.url + url, { method, headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }); return { status: r.status, json: await r.json() }; };

test("a dashboard made on a system can use its classes; one linked to it by its look keeps its page", async () => {
  const s = (await api("/api/artifacts", { method: "POST", body: { type: "design-system", title: "Ferries" } })).json.id;
  assert.equal((await api(`/api/artifacts/${s}/ds/files`, { method: "POST", body: { files: { "tokens.json": TOKENS, "components/bundle.css": ".card { border: 1px solid var(--tide); }" } } })).status, 200);
  const look = async (id) => (await api(`/api/artifacts/${id}/dash`)).json.look;
  const made = (await api("/api/artifacts", { method: "POST", body: { type: "dashboard", title: "Season", designSystem: s } })).json.id;
  const css = lookCss(await look(made));
  assert.match(css, /@layer components \{\n\.headline \{ font-size: 32px; font-weight: 700; \}\n\.card \{ border: 1px solid var\(--tide\); \}\n\}/);

  const plain = (await api("/api/artifacts", { method: "POST", body: { type: "dashboard", title: "Older" } })).json.id;
  assert.equal((await api(`/api/artifacts/${plain}/dash/write`, { method: "POST", body: { writes: [{ op: "set", path: "dash/look", data: { system: { designSystem: s } } }] } })).status, 200);
  assert.doesNotMatch(lookCss(await look(plain)), /@layer/);
  assert.match(lookCss(await look(plain)), /--tide:#0f7173/);
  // an agent that puts it on the system is told about the classes, so it gets them
  await api(`/api/artifacts/${plain}`, { method: "PATCH", body: { designSystem: null } });
  assert.equal((await api(`/api/artifacts/${plain}`, { method: "PATCH", body: { designSystem: s, as: "agent", name: "Claude" } })).status, 200);
  assert.match(lookCss(await look(plain)), /@layer components/);
  assert.doesNotMatch(lookCss({ ...(await look(plain)), classes: "</style><script>" }), /<script/);
});
