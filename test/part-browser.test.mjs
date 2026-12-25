// A 3D part as a person uses it, in a real Chrome: it shows with its sizes, a size typed or dragged beside it changes the
// part and its code, one ⌘Z each takes it back, a press on a face says what it measures, a size that can't be made leaves
// the last one that could, and STL comes out of the menu. Then an agent: its check says the size, its picture is there.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const PLATE = `import { drawRoundedRectangle, drawCircle } from "replicad";
export const params = { width: { value: 60, min: 30, max: 120 }, thick: { value: 10, min: 2, max: 20 }, round: 1 };
export default function plate({ width, thick, round }) {
  return drawRoundedRectangle(width, 40, 5).cut(drawCircle(4)).sketchOnPlane("XY").extrude(thick).fillet(round, (e) => e.inPlane("XY", thick));
}
`;

test("a 3D part is turned, measured, changed beside it and taken out", { skip, timeout: 240000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "code", kind: "part", title: "Plate" }), url = `/api/artifacts/${a.id}/code`;
    await J.call(url, { text: PLATE, base: (await J.call(url)).hash }, "PUT");
    const text = async () => (await J.call(url)).text;
    // the part's own frame, a process of its own
    let F = null;
    const inside = async (expression) => {
      const t = (await J.b.send("Target.getTargets")).targetInfos.filter((x) => x.type === "iframe" && x.url.includes(`/a/${a.id}/run/`)).pop();
      if (!t) return null;
      if (F?.id !== t.targetId) F = { id: t.targetId, s: (await J.b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true })).sessionId };
      return (await J.b.send("Runtime.evaluate", { expression, returnByValue: true }, F.s)).result?.value;
    };
    const says = async (js, re, what, ms = 20000) => { const end = Date.now() + ms; let v; for (;;) { v = await inside(js); if (re.test(v || "")) return v; if (Date.now() > end) assert.fail(`${what}: ${v}`); await J.wait(80); } };
    const at = async (js) => { const [x, y] = await J.run(`(() => { const r = document.querySelector("iframe").getBoundingClientRect(); return [r.left, r.top]; })()`), r = await inside(`(() => { const r = (${js}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`); return [r[0] + x + r[2] / 2, r[1] + y + r[3] / 2, r[2], r[3]]; };
    const FOOT = `document.querySelector(".p-foot").textContent`, BOX = `document.querySelector(".p-num input")`, SAY = `document.querySelector(".p-say").hidden ? "" : document.querySelector(".p-say").textContent`;

    await J.open(`/a/${a.id}`, 100);
    await says(FOOT, /^60 × 40 × 10 mm/, "it is made and says its size", 60000);
    await says(`[...document.querySelectorAll(".p-dim")].filter((d) => !d.hidden).map((d) => d.textContent).join()`, /^60 mm,40,10$/, "its sizes stand beside it");

    // typed, and taken back
    await J.clickAt(await at(BOX), { count: 3 }); await J.type("80"); await J.key("Enter");
    await says(FOOT, /^80 × 40 × 10 mm/, "a width typed beside it changes the part");
    await J.server(text, (t) => t === PLATE.replace("value: 60", "value: 80"), "and its code, nothing else of it");
    await J.key("meta+z");
    await says(FOOT, /^60 × 40 × 10 mm/, "⌘Z takes it back"); await J.server(text, (t) => t === PLATE, "in the code too");
    await J.click(`document.querySelector("#cv-redo")`, "Redo"); await J.server(text, (t) => t.includes("value: 80"), "Redo brings it again");
    await J.click(`document.querySelector("#cv-undo")`, "Undo"); await J.server(text, (t) => t === PLATE, "Undo");
    // ⌘Z before the save has answered takes that change back, not nothing and not the change before it
    await J.run(`(() => { const f = window.fetch; window.fetch = (u, o) => (o?.method === "PUT" ? new Promise((r) => setTimeout(r, 900)).then(() => f(u, o)) : f(u, o)); window.quick = () => { window.fetch = f; }; })()`);
    await J.clickAt(await at(BOX), { count: 3 }); await J.type("70"); await J.key("Enter"); await J.server(text, (t) => t.includes("value: 70"), "70 in the code"); await J.wait(300);
    await J.type("90"); await J.key("Enter"); await says(FOOT, /^90 × /, "90 is shown"); await J.key("meta+z");
    await says(FOOT, /^70 × 40 × 10 mm/, "⌘Z at once: the last change is back"); await J.server(text, (t) => t.includes("value: 70"), "in the code too"); await J.wait(1200);
    assert.match(await text(), /value: 70/, "and stays"); await J.key("meta+z"); await says(FOOT, /^60 × /, "the one before it"); await J.server(text, (t) => t === PLATE, "as it began"); await J.run("quick()");
    // dragged: many sizes on the way, one step back
    const s = await at(`document.querySelectorAll(".p-panel input[type=range]")[1]`), from = s[0] - s[2] / 2 + 8 + (s[2] - 16) * (8 / 18);
    await J.drag([from, s[1]], [from + 30, s[1]], 10);
    const t = await J.server(text, (x) => x !== PLATE, "a thickness dragged goes into the code"), thick = Number(/thick: \{ value: ([\d.]+)/.exec(t)[1]);
    assert.ok(thick > 11, `thicker: ${thick}`); await says(FOOT, new RegExp(`× ${String(thick).replace(".", "\\.")} mm`), "and the part is that thick");
    await J.key("meta+z"); await J.server(text, (x) => x === PLATE, "one ⌘Z for the whole drag");

    // a press on the top says what it is, and the part turns under the mouse
    await J.clickAt(await at(`[...document.querySelectorAll(".p-views button")].find((b) => b.textContent === "Top")`)); await J.wait(400);
    const c = await at("document.querySelector('canvas')"), panel = 280, mid = [c[0] - panel / 2, c[1]];
    await J.clickAt([mid[0] + 60, mid[1]]); await says(SAY, /^Flat face, /, "a face says its area");
    await J.key("Escape");
    const cam = () => inside(`[...document.querySelectorAll(".p-dim")].map((d) => d.style.transform + d.hidden).join()`), was = await cam();
    await J.drag([mid[0], mid[1] + 200], [mid[0] + 150, mid[1] + 120]); await J.wait(300); assert.notEqual(await cam(), was, "it turns");

    // more than it has room for: the last one stays, and it is said
    await J.clickAt(await at(`document.querySelectorAll(".p-num input")[2]`), { count: 3 }); await J.type("30"); await J.key("Enter");
    await says(SAY, /^Not with these sizes\. This fillet can't be made/, "a size that can't be made is said"); assert.match(await inside(FOOT), /^60 × 40 × 10 mm/);
    await J.key("meta+z"); await says(SAY, /^$/, "and is gone after ⌘Z"); await J.server(text, (x) => x === PLATE, "with the code as it was");

    const f = await J.download(async () => { await J.click(`document.querySelector("#cv-download")`, "Download"); await J.click(`[...document.querySelectorAll("[role=menuitem]")].find((b) => /^STL/.test(b.textContent))`, "STL"); }, "STL");
    assert.equal(f.name, "Plate.stl"); assert.equal(f.bytes.length, 84 + 50 * f.bytes.readUInt32LE(80));

    // an agent: the check with its size, a picture from four sides, a file
    const client = { async call(method, p, body, { raw = false } = {}) { const r = await fetch(J.s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) throw new ToolError((await r.json().catch(() => ({}))).error || r.status); return raw ? { body: Buffer.from(await r.arrayBuffer()), headers: r.headers, type: r.headers.get("content-type") } : r.json(); } };
    const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
    const r = JSON.parse(await T.call("get_code", { id: a.id, run: true, wait: 3 }));
    assert.equal(r.ok, true); assert.match(r.made, /^60 × 40 × 10 mm/);
    for (const [as, starts] of [["step", "ISO-10303-21;"], ["png", "\x89PNG"]]) {
      const x = await fetch(`${J.s.url}/api/artifacts/${a.id}/export?format=${as}`), body = Buffer.from(await x.arrayBuffer());
      assert.equal(x.status, 200, body.toString().slice(0, 200)); assert.ok(body.toString("latin1").startsWith(starts), as);
    }
  });
});
