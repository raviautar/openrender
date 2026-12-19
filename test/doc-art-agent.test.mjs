// Charts and diagrams where an agent works: its change of one is found for the outline, taken back alone, asked about
// where both wrote, and put where a placeholder stood.

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { takeDoc, makeAsk } from "../lib/take-back.mjs";
import { parseDoc, serializeDoc } from "../viewer/doc-md.js";
import { readChart, setArt, isArt } from "../viewer/doc-art.js";

const fetch = globalThis.fetch;          // the real one: the page's stand-in has its own
const { openDoc } = await import("./doc-dom.mjs");

const chart = ({ jan = 1, feb = 2, title = "Signups", type = "bar", id = "c1", more = "" } = {}) => `\`\`\`chart\ntype: ${type}\ntitle: ${title}\n${id ? `id: ${id}\n` : ""}\nMonth,People\nJan,${jan}\nFeb,${feb}${more}\n\`\`\``;
const flow = (...l) => `\`\`\`mermaid\n%% id: d1\ngraph LR\n${l.map((x) => "  " + x).join("\n")}\n\`\`\``;
const md = (...b) => b.join("\n\n") + "\n";
const back = (was, now, cur, choice = null) => { const q = makeAsk(choice); const text = takeDoc(cur, was, now, q, {}); return { text, asks: q.open.length }; };

test("an agent's change of a chart goes back; a number, a title and a row of mine in the same chart stay", () => {
  const was = md("Words.", chart()), now = md("Words.", chart({ jan: 10, type: "line" }));
  assert.deepEqual(back(was, now, now), { text: was, asks: 0 });
  assert.deepEqual(back(was, now, md("Words.", chart({ jan: 10, type: "line", feb: 20, title: "Signups, mine" }))), { text: md("Words.", chart({ feb: 20, title: "Signups, mine" })), asks: 0 });
  assert.deepEqual(back(was, now, md("Mine on top.", "Words.", chart({ jan: 10, type: "line", more: "\nMar,3" }))), { text: md("Mine on top.", "Words.", chart({ more: "\nMar,3" })), asks: 0 });
});

test("the same number changed by both is asked about once, and never becomes half of each", () => {
  const was = md(chart({ jan: 1.5 })), now = md(chart({ jan: 2.5, feb: 9 })), cur = md(chart({ jan: 2.7, feb: 9 }));
  assert.equal(back(was, now, cur).asks, 1);
  assert.equal(back(was, now, cur, "keep").text, md(chart({ jan: 2.7 })));
  assert.equal(back(was, now, cur, "undo").text, was);
});

test("a chart the agent rewrote from top to bottom is still the one with its id; another chart is another", () => {
  const was = md(chart(), "End."), now = md(chart({ jan: 500, feb: 700, title: "Revenue in euros", type: "pie" }), "End.");
  assert.deepEqual(back(was, now, now.replace("End.", "The end.")), { text: was.replace("End.", "The end."), asks: 0 });
  const added = md(chart(), chart({ id: "c2", title: "Costs" }), "End.");
  assert.deepEqual(back(was, added, added.replace("Jan,1\nFeb,2\n```\n\n```", "Jan,1\nFeb,3\n```\n\n```")), { text: md(chart({ feb: 3 }), "End."), asks: 0 });
  // One the agent took out comes back.
  assert.deepEqual(back(was, "End.\n", "End, by me.\n"), { text: was.replace("End.", "End, by me."), asks: 0 });
});

test("a diagram: the agent's line goes, mine stays; a chart in the place of a placeholder goes back to it", () => {
  const was = md(flow("A --> B")), now = md(flow("A --> B", "B --> C"));
  assert.deepEqual(back(was, now, md(flow("X --> A", "A --> B", "B --> C"))), { text: md(flow("X --> A", "A --> B")), asks: 0 });
  const held = md("## Numbers", "[[pending: Chart: signups by month]]", "End."), filled = held.replace("[[pending: Chart: signups by month]]", chart());
  assert.deepEqual(back(held, filled, filled.replace("End.", "End, mine.")), { text: held.replace("End.", "End, mine."), asks: 0 });
});

test("random edits of two charts by an agent and then by a person: taking the agent's back loses nothing of the person's", () => {
  let seed = 11, n = 0;
  const rnd = (k) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % k; };
  const one = (text, who, mine) => {
    const bs = parseDoc(text), arts = bs.filter(isArt), b = arts[rnd(arts.length)], what = rnd(5), w = `${who}${++n}x`, num = `${who === "me" ? 7 : 9}${100000 + n}`;
    if (!b || !what) { bs.splice(rnd(bs.length + 1), 0, { type: "p", inl: [{ text: `${w} words here` }], indent: 0, attrs: {} }); mine.push(w); return serializeDoc(bs); }
    const rows = readChart(b.text).rows.map((r) => [...r]), r = 1 + rnd(rows.length - 1);
    if (what === 1) { b.text = setArt(b, { title: w }); mine.push(w); }
    else if (what === 2) { rows.splice(r, 0, [w, num]); b.text = setArt(b, { rows }); mine.push(w, num); }
    else if (what === 3 && who === "agent" && rows.length > 2) { rows.splice(r, 1); b.text = setArt(b, { rows }); }
    else { rows[r][1] = num; b.text = setArt(b, { rows }); mine.push(num); }
    Object.assign(b, { raw: null, dirty: true });
    return serializeDoc(bs);
  };
  for (let t = 0; t < 400; t++) {
    const was = md("Intro.", chart(), "Middle.", chart({ id: "c2", title: "Costs", jan: 3, feb: 4 }));
    let now = was, cur;
    for (let i = rnd(3); i >= 0; i--) now = one(now, "agent", []);
    cur = now;
    const mine = [];
    for (let i = rnd(3); i >= 0; i--) cur = one(cur, "me", mine);
    const out = back(was, now, cur, "keep").text;
    assert.deepEqual(mine.filter((w) => cur.includes(w) && !out.includes(w)), [], `${now}\n----\n${cur}\n----\n${out}`);
    assert.equal(serializeDoc(parseDoc(out)), out);
  }
});

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.app.close(); await S.stop().catch(() => {}); });
const ok = async (method, p, body) => { const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined }); const v = await r.json(); assert.ok(r.status < 300, `${method} ${p}: ${r.status} ${JSON.stringify(v).slice(0, 300)}`); return v; };
const AG = { as: "agent", name: "Claude" };

test("an agent fills a placeholder with a chart, then changes a number: said as a chart, outlined on the page, undone alone", async () => {
  const { id } = await ok("POST", "/api/artifacts", { type: "doc", title: "Plan" }), at = `/api/artifacts/${id}`, t = `${at}/doc/tabs/t1`;
  await ok("PUT", t, { markdown: md("Intro by me.", "## Numbers", "[[pending: Chart: signups by month]]", "[[pending: Diagram: how it goes]]") });
  await ok("POST", `${t}/edits`, { edits: [{ fill: "Chart", markdown: chart() }], ...AG });
  const text = async () => (await ok("GET", t)).markdown;
  assert.equal(await text(), md("Intro by me.", "## Numbers", chart(), "[[pending: Diagram: how it goes]]"));
  const c = (await ok("GET", `${at}/agent`)).changes[0], p = c.places.find((x) => x.noun === "chart" || x.label === "Signups");
  assert.ok(p, JSON.stringify(c.places));
  assert.equal(p.section, "Numbers");
  assert.equal(p.block, 2);
  // The page finds the block, also once a line came in above it.
  const { outliner } = await import("../viewer/agent-live.js");
  const d = openDoc(md("New first line.", "Intro by me.", "## Numbers", chart(), "[[pending: Diagram: how it goes]]"));
  const O = outliner("doc", { E: d.E, currentTab: () => p.tab });
  assert.ok(O.mark([p]));
  assert.ok(d.E.els.get(d.E.blocks[3].id).classList.contains("al-mark"), "the chart has the outline");
  await ok("PUT", t, { markdown: (await text()).replace("Intro by me.", "Intro by me, longer.") });
  await ok("POST", `${at}/agent/changes/${c.id}/undo`, {});
  assert.equal(await text(), md("Intro by me, longer.", "## Numbers", "[[pending: Chart: signups by month]]", "[[pending: Diagram: how it goes]]"));
  // What is still to come is in no export.
  const txt = await (await fetch(`${S.url}${at}/doc/export?format=txt`)).text();
  assert.ok(!/pending|still to come|how it goes/i.test(txt), txt);
});
