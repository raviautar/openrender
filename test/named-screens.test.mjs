// The screens of a design go up by their names before one is drawn (design_ops board.add without html): the user sees the
// plan at once, where the page stayed empty until the first screen was written (80 to 120 s, 25 Dec 2026). Each is drawn
// after with board.html, on another connection too (the hosted site's requests each stand alone); one the user has typed in is read first.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

let S, n = 0;
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(async () => { await S.stop(); });

const connect = (platform) => {
  const session = `named-${process.pid}-${++n}`;
  const client = {
    async call(method, p, body, { raw = false, type } = {}) {
      const res = await fetch(S.url + p, { method, headers: { "x-openrender-session": session, "x-openrender-agent": "Claude", ...(body == null ? {} : { "content-type": type || "application/json" }) }, body: body == null ? undefined : type ? body : JSON.stringify(body) });
      if (!res.ok) { const j = await res.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(res.status)), { status: res.status, data: j }); }
      return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
    },
  };
  return makeTools({ client, link: (p) => p, agent: () => "Claude", ...(platform ? { platform } : {}) });
};
const file = async (id, f) => (await fetch(`${S.url}/api/artifacts/${id}/files/project/${f}.dc.html`)).text();

for (const platform of [undefined, "hosted"]) {
  test(`named, then drawn${platform ? ", hosted" : ""}`, async () => {
    const t = connect(platform), { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Flat bills" }));
    const made = await t.call("design_ops", { id, ops: [{ op: "board.add", name: "Home", title: "1. The flat", w: 390, h: 844 }, { op: "board.add", name: "Bill", title: "2. A bill & <who> pays", w: 390, h: 844 }] });
    assert.match(made, /Home\.dc\.html, Bill\.dc\.html show only a name so far: board\.html \{file, html\} draws each/);
    assert.match(await file(id, "Home"), /1\. The flat<\/b>.*Not drawn yet/);
    assert.match(await file(id, "Bill"), /2\. A bill &amp; &lt;who&gt; pays/);
    const { canvas } = await (await fetch(`${S.url}/api/artifacts/${id}/canvas`)).json();
    assert.deepEqual([canvas.boards["Home.dc.html"].x, canvas.boards["Bill.dc.html"].x], [0, 470]);
    // drawn on another connection, without a read; its size may have changed since
    const later = connect(platform);
    await later.call("design_ops", { id, ops: [{ op: "board.update", file: "Bill", set: { h: 900 } }, { op: "board.html", file: "Bill", html: "<p>Rent 640</p>" }] });
    assert.match(await file(id, "Bill"), /Rent 640/);
    // what the user typed into a named screen isn't written over unread
    const typed = (await file(id, "Home")).replace("Not drawn yet", "Start with the rent");
    await fetch(`${S.url}/api/artifacts/${id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ops: [{ op: "board.html", file: "Home.dc.html", html: typed }] }) });
    await assert.rejects(connect(platform).call("design_ops", { id, ops: [{ op: "board.html", file: "Home", html: "<p>Mine</p>" }] }), ToolError);
    assert.match(await file(id, "Home"), /Start with the rent/);
  });
}

test("no html is a name; an empty html is a slip, and a copy still takes none", async () => {
  const t = connect(), { id } = JSON.parse(await t.call("create_artifact", { type: "design", title: "Slips" }));
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.add", name: "A", html: " ", w: 390, h: 844 }] }), /html is the board's markup/);
  await t.call("design_ops", { id, ops: [{ op: "board.add", name: "A", html: "<p>x</p>", w: 390, h: 844 }] });
  await assert.rejects(t.call("design_ops", { id, ops: [{ op: "board.add", name: "B", copy_of: "A", html: "<p>y</p>" }] }), /leave html out/);
});
