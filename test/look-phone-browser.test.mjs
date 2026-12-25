// A dashboard or web page looked at as on a laptop is also measured on a phone, 390 wide: what runs off its side is said
// with the picture. A small model looked once, at a laptop's width, and handed in a chart that left its card and the screen.
// Needs Chrome; OPENRENDER_TEST_BROWSER=0 skips it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const chrome = process.env.OPENRENDER_TEST_BROWSER === "0" ? null : findBrowser();
test("look_at says what runs off the side on a phone, and nothing when all fits", { skip: chrome ? false : "no Chrome here", timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: chrome });
  const call = async (method, p, body, { raw, type } = {}) => {
    const res = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
    if (!res.ok) { const data = await res.json().catch(() => ({})); throw Object.assign(new ToolError(data.error || String(res.status)), { status: res.status, data }); }
    return raw ? Object.assign(Buffer.from(await res.arrayBuffer()), { headers: res.headers }) : res.json();
  };
  const T = makeTools({ client: { call }, link: (p) => p, agent: () => "Agent" });
  const look = async (id, more = {}) => (await T.run("look_at", { id, ...more })).filter((c) => c.type === "text").map((c) => c.text).join("\n");
  try {
    const { id } = JSON.parse(await T.call("create_artifact", { type: "dashboard", title: "Bikes" }));
    const page = (w) => `<style>.card{border:1px solid #ccc;margin:16px;padding:16px}</style><div class="card"><h2>Out by station</h2><svg ${w} height="80" viewBox="0 0 520 80" preserveAspectRatio="none"><rect width="520" height="80" fill="#c23"/></svg></div>
<div class="card"><h2>Every bike</h2><div style="overflow-x:auto"><table style="width:900px"><tr><td>B-002</td><td>Westpark</td></tr></table></div></div>`;
    await T.call("write_file", { id, path: "project/files/index.html", content: page('width="520"') });
    const said = await look(id);
    assert.match(said, /On a phone \(390 px wide\) this runs off the side: the drawing in “Out by station”, by \d+ px\. width: 390 shows it/);
    assert.doesNotMatch(said, /Every bike/, "a table that scrolls in its own box is fine");
    await T.call("edit_file", { id, path: "project/files/index.html", edits: [{ find: '<svg width="520"', replace: '<svg width="100%"' }] });
    assert.doesNotMatch(await look(id), /On a phone/);
    // a drawing made 760 wide and shrunk to fit: nothing runs off, and its words are 6 px high; names a day under a narrow axis
    const chart = (w) => `<div class="card"><h2>Hours so far</h2><svg width="100%" viewBox="0 0 ${w} 90">${["Jan 2026", "Feb 2026", "Mar 2026", "Apr 2026", "May 2026", "Jun 2026"].map((m, i) => `<text x="${10 + i * (w - 80) / 5}" y="80" font-size="12">${m}</text>`).join("")}</svg></div>`;
    await T.call("write_file", { id, path: "project/files/index.html", content: chart(760) });
    assert.match(await look(id), /On a phone \(390 px wide\) these can't be read: the drawing in “Hours so far”: its words are 6 px high, since it is drawn wider than its place and shrunk \(draw it as wide as its element, el\.clientWidth, with fewer names\)\. width: 390 shows it/);
    await T.call("write_file", { id, path: "project/files/index.html", content: chart(200) });
    assert.match(await look(id), /these can't be read: the drawing in “Hours so far”: “Jan 2026”, “Feb 2026”, “Mar 2026”, “Apr 2026” stand over each other \(leave some out\)/);
    await T.call("write_file", { id, path: "project/files/index.html", content: chart(420) });
    assert.doesNotMatch(await look(id), /On a phone/);
    // names side by side without a space between them read as one: "AugSep"
    const months = (step) => `<div class="card"><h2>Profit a month</h2><svg width="280" height="60" viewBox="0 0 280 60">${["Jul", "Aug", "Sep", "Oct"].map((m, i) => `<text x="${10 + i * step}" y="50" font-size="11" textLength="24">${m}</text>`).join("")}</svg></div>`;
    await T.call("write_file", { id, path: "project/files/index.html", content: months(24.5) });
    assert.match(await look(id), /these can't be read: the drawing in “Profit a month”: “Jul”, “Aug”, “Sep”, “Oct” run into each other \(leave some out\)/);
    await T.call("write_file", { id, path: "project/files/index.html", content: months(30) });
    assert.doesNotMatch(await look(id), /On a phone/);
    const web = JSON.parse(await T.call("create_code", { kind: "html", title: "Menu", code: '<!doctype html><html><head><meta name="viewport" content="width=device-width"></head><body style="margin:0"><h1 style="white-space:nowrap;font-size:60px">Our whole long menu for today</h1></body></html>' }));
    assert.match(await look(web.id), /On a phone \(390 px wide\) this runs off the side: “Our whole long menu for today”, by \d+ px/);
  } finally { await s.stop(); }
});
