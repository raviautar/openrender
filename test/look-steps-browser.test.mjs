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
addEventListener("keydown", (e) => { document.getElementById("keys").textContent += e.key + " "; if (e.key === "x") undefinedThing(); });
</script></body></html>`;

test("steps use a page on a copy of what it saves, and say what went wrong", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false });
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  try {
    const { id } = JSON.parse(await T.call("create_code", { kind: "html", title: "Sign-up", code: PAGE }));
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
    const keys = await T.run("look_at", { id, steps: [{ press: "ArrowLeft" }, { press: "a" }, { wait: "ArrowLeft a" }] });
    assert.doesNotMatch(keys[1].text, /Step 3/, keys[1].text);
    // What the person keeps: as it was.
    assert.deepEqual(JSON.parse(await T.call("render_storage", { id, scope: "shared", key: "people" })), ["Bo (Small)"]);
    // Steps that can't be: refused before anything runs.
    await assert.rejects(T.call("look_at", { id, steps: [{ click: "a", press: "b" }] }), /step 1: one of click, type \(with into\), press or wait/);
    await assert.rejects(T.call("look_at", { id, steps: [{ press: "NoSuchKey" }] }), /step 1: press is one key/);
    const d = JSON.parse(await T.call("create_artifact", { type: "doc" })).id;
    await assert.rejects(T.call("look_at", { id: d, steps: [{ click: "x" }] }), /steps go with a web page or a React component; .* is a doc/);
  } finally { await s.stop(); }
});
