// look_at with steps: an agent uses its own web page before the picture (click, type, a list's option, a key, a wait),
// on a copy of what the page saves, and hears what went wrong: a step that found nothing, a dialog the page can't open,
// its console errors, and what it saved meanwhile. What the person really keeps stays as it was.
// Needs Chrome (skipped without it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const skip = !findBrowser() ? "no Chrome here" : false;
const PAGE = `<!doctype html><html><body style="margin:0;font:16px sans-serif">
<div style="height:1600px;background:#eef">tall top</div>
<label>Your name <input id="name"></label>
<select id="size"><option>Small</option><option>Large</option></select>
<button id="add">Add me</button> <button id="clear">Clear all</button>
<label>Day <input type="date" id="day"></label>
<a href="https://example.com/menu">Menu</a> <a href="OURS/a/other">Other render</a>
<ul id="list"></ul><p id="keys"></p>
<script>
const S = window.storage, list = document.getElementById("list");
const show = (v) => { list.innerHTML = (v ? JSON.parse(v) : []).map((x) => "<li>" + x + "</li>").join(""); };
S.get("people", true).then((r) => show(r.value), () => show(null));
document.getElementById("add").onclick = async () => {
  const who = document.getElementById("name").value + " (" + document.getElementById("size").value + ")";
  const r = await S.update("people", (now) => JSON.stringify([...(now ? JSON.parse(now) : []), who]), true);
  show(r.value);
};
document.getElementById("clear").onclick = () => { if (confirm("Clear everybody?")) S.delete("people", true); };
document.getElementById("day").onchange = (e) => { document.getElementById("keys").textContent += "day " + e.target.value + " "; };
addEventListener("keydown", (e) => { document.getElementById("keys").textContent += e.key + " "; if (e.key === "x") undefinedThing(); });
</script></body></html>`;

const BOARD = `<h1>Orders</h1><ul data-draw="list"></ul>
<label>Bread <input id="bread"></label> <button id="go">Order it</button> <p id="said"></p>
<script>
dash.draw("list", (el) => { const r = dash.data("orders"); el.innerHTML = (r.data || []).map((x) => "<li>" + x.bread + "</li>").join(""); });
document.getElementById("go").onclick = async () => {
  const db = await claude.use("db"), r = await db.collection("orders").add({ bread: document.getElementById("bread").value });
  document.getElementById("said").textContent = "Ordered " + r.id;
};
</script>`;

test("steps use a page on a copy of what it saves, and say what went wrong", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false });
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  try {
    const { id } = JSON.parse(await T.call("create_code", { kind: "html", title: "Sign-up", code: PAGE.replace("OURS", s.url) }));
    await T.call("render_storage", { id, scope: "shared", set: { people: JSON.stringify(["Bo (Small)"]) } });
    const r = await T.run("look_at", { id, width: 390, steps: [
      { type: "Ann", into: "Your name" }, { type: "Large", into: "#size" }, { click: "Add me" }, { wait: "Ann (Large)" },
      { click: "Clear all" }, { click: "Nobody has this" }, { press: "ArrowLeft" }, { press: "x" }, { wait: 100 },
    ] });
    const text = r[1].text;
    assert.equal(r[0].type, "image");
    assert.match(text, /^The render after 9 steps \(from y \d+ of its \d+ px, where the steps left it\), 390 × \d+/);
    assert.match(text, /What it saved meanwhile, kept in this look only[^\n]*shared people = \["Bo \(Small\)","Ann \(Large\)"\]/, text);
    assert.match(text, /Step 5: the page called confirm\("Clear everybody\?"\), which does nothing/);
    assert.match(text, /Step 6: nothing shown says or matches "Nobody has this"/);
    assert.match(text, /In its console: [^\n]*ReferenceError: undefinedThing is not defined/);
    assert.doesNotMatch(text, /Step 4|Content-Security-Policy/, "the wait saw its words; our own policy's words aren't the page's fault");
    // The keys went to the page.
    const keys = await T.run("look_at", { id, steps: [{ press: "ArrowLeft" }, { press: "a" }, { wait: "ArrowLeft a" },
      { type: "2027-01-02", into: "Day" }, { wait: "day 2027-01-02" }, { type: "Sat 2 Jan", into: "Day" }, { type: "Huge", into: "#size" }, { click: "Menu" }, { click: "Other render" }] });
    assert.doesNotMatch(keys[1].text, /Step [1-5]:/, keys[1].text);
    // A date field takes its value set (typing reaches none); words it can't take, and a list's missing option, are said.
    assert.match(keys[1].text, /Step 6: nothing was set: a date field takes words like "2027-01-02"/);
    assert.match(keys[1].text, /Step 7: the list has no "Huge"; it has "Small", "Large"/);
    // A link: where it goes, and that one to another of his renders opens only on his own click.
    assert.match(keys[1].text, /Step 8: It opens https:\/\/example\.com\/menu in a new tab, once the person says yes/);
    assert.match(keys[1].text, /Step 9: It would open another of the person.s renders, on their own click/);
    // What the person keeps: as it was.
    assert.deepEqual(JSON.parse(await T.call("render_storage", { id, scope: "shared", key: "people" })), ["Bo (Small)"]);
    // Steps that can't be: refused before anything runs.
    await assert.rejects(T.call("look_at", { id, steps: [{ click: "a", press: "b" }] }), /step 1: one of click, type \(with into\), press or wait/);
    await assert.rejects(T.call("look_at", { id, steps: [{ press: "NoSuchKey" }] }), /step 1: press is one key/);
    const d = JSON.parse(await T.call("create_artifact", { type: "doc" })).id;
    await assert.rejects(T.call("look_at", { id: d, steps: [{ click: "x" }] }), /steps go with a web page, a React component or a dashboard; .* is a doc/);
    // A dashboard too: a row it saves meanwhile is kept in the look, and the saved rows stay as they were.
    const b = JSON.parse(await T.call("create_artifact", { type: "dashboard", title: "Orders" })).id;
    await T.call("edit_dashboard", { id: b, writes: [
      { op: "set", path: "datasets/orders", data: { title: "Orders", source: { kind: "store", path: "orders" } } },
      { op: "set", path: "data/orders/a", data: { bread: "Spelt" } },
      { op: "set", path: "files/index.html", data: { text: BOARD } },
    ] });
    const o = await T.run("look_at", { id: b, steps: [{ type: "Rye", into: "Bread" }, { click: "Order it" }, { wait: "Ordered" }] });
    assert.equal(o[0].type, "image");
    assert.match(o[1].text, /^The dashboard after 3 steps/, o[1].text);
    assert.match(o[1].text, /kept in this look only[^\n]*add orders\/look-1 = \{"bread":"Rye"\}/, o[1].text);
    assert.doesNotMatch(o[1].text, /Step \d/, o[1].text);
    assert.doesNotMatch(JSON.stringify(await T.call("query_source", { id: b, dataset: "orders" })), /Rye/);
  } finally { await s.stop(); }
});
