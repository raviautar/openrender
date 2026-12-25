// A deck whose charts were drawn before it had its design system's colours: the agent is told, and with charts: true
// they are drawn in them, as one change that can be taken back. On the hosted code too. Made-up numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { people } from "./over-cases.mjs";
import { chartTags } from "../viewer/chart-from.js";
import { hosted } from "./fake-supabase.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const tokens = (one, two) => JSON.stringify({ color: { themes: [{ id: "light", name: "Light" }], tokens: [{ name: "ink", value: { light: "#10222b" }, usage: "Text" }, { name: "chart-1", value: { light: one }, usage: "Charts" }, { name: "chart-2", value: { light: two }, usage: "Charts" }] } });
const CHART = (more) => `<svg data-oa-chart='${JSON.stringify({ type: "column", title: "Crossings", labels: ["Jan", "Feb"], series: [{ name: "2025", values: [3, 4] }, { name: "2026", values: [5, 6] }], ...more })}' width="1200" height="600"></svg>`;

test("charts from before the system: said, drawn in its colours when asked, taken back in one", async () => {
  const S = await startServer({ watch: false, browser: null });
  try {
    const P = people(S), A = P.agent(), { me } = P;
    const sys = await me.make("design-system"), deck = await me.make("slides");
    await A.run("write_design_system", { id: sys, files: { "tokens.json": tokens("#0f7173", "#d1495b"), "README.md": "Ferries." } });
    await A.run("add_slide", { id: deck, html: `<h2>Ferries</h2>${CHART()}` });
    await A.run("add_slide", { id: deck, html: "<h2>No chart here</h2>" });
    await A.run("add_slide", { id: deck, html: `<h2>Again</h2>${CHART({ colours: ["#3366cc", "#cc6633"] })}` });
    const slides = async () => (await me.call("GET", `${me.at(deck)}/deck`)).deck.slides;
    const html = async () => Promise.all((await slides()).map((s) => me.call("GET", `${me.at(deck)}/files/project/${s.file}`, null, { raw: true }).then(String)));
    const was = await html();
    assert.doesNotMatch(was.join(""), /var\(--chart/);
    const said = await A.run("use_design_system", { id: deck, system: sys });
    assert.match(said, /2 charts on slides 1, 3 were drawn before and keep their colours; charts: true draws them/);
    assert.deepEqual(await html(), was, "nothing changes without the asking");
    assert.match(await A.run("use_design_system", { id: deck, system: sys, charts: true }), /2 charts on slides 1, 3 are drawn in its colours now; undo_change takes that back/);
    const now = await html();
    for (const k of [0, 2]) assert.deepEqual(chartTags(now[k])[0].spec.colours, ["var(--chart-1, #0f7173)", "var(--chart-2, #d1495b)"]);
    assert.equal(now[1], was[1]);
    assert.doesNotMatch(await A.run("use_design_system", { id: deck, system: sys }), /charts? on slide/);
    // the system changes: by name they follow, so there is nothing to draw again
    await A.run("write_design_system", { id: sys, files: { "tokens.json": tokens("#224488", "#d1495b") } });
    assert.doesNotMatch(await A.run("use_design_system", { id: deck, system: sys }), /charts? on slide/);
    await A.run("undo_change", { id: deck });
    assert.deepEqual(await html(), was);
    // a chart in a colour the system had goes to the one it is now
    const had = (await me.call("GET", `${me.at(deck)}/system`)).kit.had;
    assert.equal(had["#0f7173"], "chart-1");
    assert.equal(had["#224488"], "chart-1");
  } finally { await S.stop(); }
});

test("on the site too, each call on another of its servers", async (t) => {
  const w = hosted(t), ann = w.person("ann");
  const call = async (method, p, body, { raw = false } = {}) => { const r = await ann.call(method, p, body, w.newHost()); if (r.status >= 300) throw Object.assign(new ToolError(r.body?.error || String(r.status)), { status: r.status, data: r.body }); return raw ? Buffer.from(r.body) : r.body; };
  const T = makeTools({ client: { call }, link: (p) => p, agent: () => "Tester", platform: "hosted" }), run = async (tool, args) => (await T.run(tool, args)).map((x) => x.text).join("\n");
  const sys = await ann.make("design-system", "Quay"), deck = await ann.make("slides", "Ferries");
  await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": tokens("#0f7173", "#d1495b") } });
  await call("POST", `/api/artifacts/${sys}/ds/files`, { files: { "tokens.json": tokens("#224488", "#d1495b") } });
  await run("add_slide", { id: deck, html: `<h2>Ferries</h2>${CHART({ colours: ["#d1495b", "#0f7173"] })}` });
  assert.match(await run("use_design_system", { id: deck, system: sys }), /1 chart on slide 1 was drawn before and keeps its colours; charts: true draws it/);
  assert.match(await run("use_design_system", { id: deck, system: sys, charts: true }), /1 chart on slide 1 is drawn in its colours now/);
  const { deck: d } = await call("GET", `/api/artifacts/${deck}/deck`), html = String(await call("GET", `/api/artifacts/${deck}/files/project/${d.slides[0].file}`, null, { raw: true }));
  assert.deepEqual(chartTags(html)[0].spec.colours, ["var(--chart-2, #d1495b)", "var(--chart-1, #224488)"], "the colour the system had is the one it is now");
});
