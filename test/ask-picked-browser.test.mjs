// Ask agent sits by what is picked, in every kind that has a bar or a menu there: on a slide's heading, an artboard's, a
// sticky, two stickies of a whiteboard, a thing of an animation. The chat's box starts with what it is and where, nothing is
// sent; and the agent's own read says what is picked (get_deck, get_doc, get_code ...), so "this" typed to it in a terminal
// lands there too. A real mouse in a real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const chat = `document.querySelector("#chat-panel textarea")?.value || ""`;
const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const html = (body) => `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0;width:800px;height:500px">${body}</body></html>`;

test("Ask agent by what is picked starts the chat with it, and the agent's read names it", { skip, timeout: 170000 }, async () => {
  await journey(async (J) => {
    const client = { async call(method, p, body, { raw = false, type } = {}) { const r = await fetch(J.s.url + p, { method, headers: body == null ? {} : { "content-type": type || "application/json" }, body: body == null ? undefined : type ? body : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status, data: j }); } return raw ? r : (r.headers.get("content-type") || "").includes("json") ? r.json() : r.text(); } };
    const agent = makeTools({ client, link: (p) => p, agent: () => "Builder" });
    const make = async (body) => (await J.call("/api/artifacts", body)).id;
    const asked = async (want, what) => { await J.until(`${chat} !== ""`, `${what}: the chat's box is filled`); assert.equal(await J.run(chat), want, what); await J.run(`(() => { const t = document.querySelector("#chat-panel textarea"); t.value = ""; t.dispatchEvent(new Event("input")); document.querySelector(".chat-close").click(); })()`); };
    const told = async (id, re, what) => J.server(async () => (await J.call(`/api/artifacts/${id}/selected`)).items.join("; "), (t) => re.test(t), what);
    // where something inside a frame is drawn: the frame's place and its scale, and the element's place in it
    const inFrame = (sel) => J.run(`(() => { const f = [...document.querySelectorAll("iframe")].find((x) => x.offsetParent && x.getBoundingClientRect().width > 200); const r = f.getBoundingClientRect(); return [r.left, r.top, r.width]; })()`).then(([x, y, w]) => [x + sel[0] * (w / sel[2]), y + sel[1] * (w / sel[2])]);

    // a slide: a click on its heading, the button in the bar over it; the dock's own Ask agent too
    const deck = await make({ type: "slides", title: "Harvest" });
    await agent.call("add_slide", { id: deck, layout: "title", text: { title: "Beans did well", subtitle: "A made-up year" } });
    const slide = (await J.call(`/api/artifacts/${deck}/deck`)).deck.slides.at(-1), n = (await J.call(`/api/artifacts/${deck}/deck`)).deck.slides.length;
    await J.open(`/a/${deck}#slide=${slide.id}`, 1500);
    await J.until(`!!document.querySelector("iframe")`, "the slide is drawn");
    const at = await J.until(`(() => { const D = window.openRender; const f = [...document.querySelectorAll("#stage iframe, iframe")].find((x) => x.getBoundingClientRect().width > 500); if (!f) return null; const r = f.getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`, "the slide's frame");
    await J.clickAt([at[0] + at[2] * 0.15, at[1] + at[3] * 0.58]);
    await J.until(`!!document.querySelector("#el-bar")`, "a click on the heading picks it");
    const name = await J.run(`document.querySelector("#el-bar [data-b=ask]")?.getAttribute("aria-label")`);
    assert.equal(name, "Ask agent about this");
    const said = await told(deck, /on slide \d+ \(/, "the server knows what is picked on the slide");
    const what = said.replace(/ on slide.*$/, "");
    assert.match(what, /^(Heading|Text) "(Beans did well|A made-up year)"$/);
    assert.ok((await agent.call("get_deck", { id: deck })).includes(`${what.replace(/"/g, '\\"')} on slide ${n} (${slide.id}): picked in the open page`), "get_deck says it");
    await J.click(`document.querySelector("#el-bar [data-b=ask]")`, "Ask agent in the bar");
    await asked(`About ${what} on slide ${n}: `, "a slide's heading");
    await J.click(`document.querySelector('#toolbar [data-act="ask"]')`, "the dock's Ask agent");
    await asked(`About ${what} on slide ${n}: `, "the dock, with the heading picked");

    // a design: right-click a heading of an artboard; then a sticky's bar
    const design = await make({ type: "design", title: "Poster" });
    await J.call(`/api/artifacts/${design}/canvas/ops`, { ops: [{ op: "board.add", file: "Home.dc.html", entry: { x: 0, y: 0, w: 800, h: 500, title: "Home" }, html: html('<h1 style="margin:60px;font-size:80px">Grow food</h1>') }, { op: "note.add", id: "n1", note: { x: 860, y: 40, w: 200, text: "Darker green" } }] });
    await J.open(`/a/${design}`, 1500);
    await J.clickAt(await inFrame([200, 100, 800]), { count: 2 });         // into the artboard, as everywhere: twice
    await told(design, /Grow food/, "a double click picks the heading in the artboard");
    await J.clickAt(await inFrame([200, 100, 800]), { button: "right" });
    await J.click(row("Ask agent"), "the element's menu has Ask agent");
    await asked('About Heading "Grow food" in Home: ', "a heading in an artboard");
    await J.click(`[...document.querySelectorAll(".note, [data-note]")].find((x) => x.textContent.includes("Darker green"))`, "the sticky");
    await J.click(`document.querySelector("#float-bar [data-b=ask]")`, "Ask agent by the sticky");
    await asked("About the sticky “Darker green”: ", "a sticky");

    // a whiteboard: two stickies at once
    const board = await make({ type: "whiteboard", title: "Plan" });
    await J.call(`/api/artifacts/${board}/board/ops`, { ops: [{ op: "item.add", item: { id: "a1", kind: "sticky", x: 0, y: 0, w: 160, h: 160, text: "Order seeds" } }, { op: "item.add", item: { id: "a2", kind: "sticky", x: 220, y: 0, w: 160, h: 160, text: "Dig beds" } }] });
    await J.open(`/a/${board}`, 1500);
    const sticky = (words) => `[...document.querySelectorAll("#stage [data-id], #stage .wb-item")].find((x) => x.textContent.includes(${JSON.stringify(words)}))`;
    await J.click(sticky("Order seeds"), "the first sticky");
    await J.click(`document.querySelector("#float-bar [data-b=ask]")`, "Ask agent by one sticky");
    await asked("About the sticky “Order seeds”: ", "one sticky");
    await J.key("meta+a");
    await J.click(`document.querySelector("#float-bar [data-b=ask]")`, "Ask agent by two");
    const both = await J.until(chat, "the chat's box");
    assert.deepEqual(both.replace(/^About |: $/g, "").split(", ").sort(), ["the sticky “Dig beds”", "the sticky “Order seeds”"]);

    // a doc: the words picked reach the agent's get_doc
    const doc = await make({ type: "doc", title: "Club plan" });
    await agent.call("write_doc", { id: doc, markdown: "We meet on Tuesday evenings in the shed.\n\nBring gloves." });
    await J.open(`/a/${doc}`, 1200);
    await J.click(`[...document.querySelectorAll(".doc-editor p, .doc-editor [data-id]")].find((x) => x.textContent.includes("Tuesday"))`, "the first line", { count: 3 });
    await told(doc, /^the words “We meet on Tuesday evenings in the shed\.”/, "the words picked in a doc");
    assert.match(await agent.call("get_doc", { id: doc }), /^Selected: the words “We meet on Tuesday evenings in the shed\.”: picked in the open page/m);

    // an animation: right-click a thing
    const film = await make({ type: "motion", title: "Sprout" });
    await agent.call("write_motion", { id: film, title: "Sprout", motion: { size: [1280, 720], scenes: [{ id: "one", name: "Opening", length: 3, elements: [{ id: "hi", type: "text", text: "Hello beans", size: 160 }] }] } }).catch(async () => agent.call("write_motion", { id: film, size: [1280, 720], scenes: [{ id: "one", name: "Opening", length: 3, elements: [{ id: "hi", type: "text", text: "Hello beans", size: 160 }] }] }));
    await J.open(`/a/${film}`, 1500);
    await J.click(`document.querySelector('.mt-el[data-el="hi"]')`, "its name on the timeline", { button: "right" });
    await J.click(row("Ask agent"), "its menu has Ask agent");
    await asked("About the text “Hello beans” in the scene “Opening”: ", "a text of an animation");
    await told(film, /^the text “Hello beans” \(hi\) in the scene “Opening”$/, "what is picked in an animation");
  });
});
