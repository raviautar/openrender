// Turned on from the ··· menu, a computer's notice comes when an agent is done with a render while its page isn't in
// front, once, with what it changed; on a page in front none; another render of the same browser is told of too, and off
// is off. A real Chrome (test/journey-kit.mjs) with its notices recorded instead of shown.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a notice when the agent is done and nobody looks", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const asAgent = (p, body, method = "POST") => fetch(J.s.url + p, { method, headers: { "content-type": "application/json", "x-openrender-session": "snotices1", "x-openrender-agent": "Claude" }, body: JSON.stringify(body) }).then((r) => r.json());
    await J.b.send("Browser.setPermission", { permission: { name: "notifications" }, setting: "granted", origin: J.s.url });
    await J.b.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__n = []; { const N = window.Notification; window.Notification = class { constructor(t, o) { __n.push([t, o.body, o.tag]); window.__last = this; } close() {} static get permission() { return N.permission; } static requestPermission() { return N.requestPermission(); } }; } window.__away = false; { const f = Document.prototype.hasFocus; Document.prototype.hasFocus = function () { return !window.__away && f.call(this); }; }` }, J.S);
    const away = (v) => J.run(`window.__away = ${v}, dispatchEvent(new Event(${v} ? "blur" : "focus")), 1`);
    const id = (await J.call("/api/artifacts", { type: "doc", title: "Trip" })).id, other = (await J.call("/api/artifacts", { type: "doc", title: "Packing" })).id;
    await J.open(`/a/${id}`, 1200);
    const write = (to, text) => asAgent(`/api/artifacts/${to}/doc/tabs/t1`, { markdown: text, as: "agent", name: "Claude" }, "PUT");

    await write(id, "# Trip\n\nFirst.");
    await J.wait(600);
    assert.deepEqual(await J.run(`window.__n`), [], "nothing before it is turned on");
    await J.menu("Details", "Notify me when my agent is done");
    await J.toast(/On: when your agent is done/, "it says it is on");
    await J.wait(300);
    await away(true);
    await write(id, "# Trip\n\nFirst.\n\nThe ferry leaves at nine.");
    await J.until(`window.__n.length === 1`, "a notice, once it has been quiet", 60000);
    const [title, body, tag] = await J.run(`window.__n[0]`);
    assert.equal(title, "Claude is done with “Trip”");
    assert.ok(body.length > 3, body);
    assert.equal(tag, `openrender-${id}`);

    // a comment answered comes at once, for a render that isn't open too; the click goes to it
    const c = await J.call(`/api/artifacts/${other}/comments`, { kind: "chat", text: "Is there a list?" });
    await asAgent(`/api/artifacts/${other}/comments/${c.id}/messages`, { text: "Yes, eleven things.", as: "agent", name: "Claude" });
    await J.until(`window.__n.length === 2`, "a notice of the answer", 8000);
    assert.deepEqual((await J.run(`window.__n[1]`)).slice(0, 2), ["Claude answered on “Packing”", "Yes, eleven things."]);

    // off
    await away(false);
    await J.menu("Details", "Notify me when my agent is done");
    await J.wait(300);
    await away(true);
    await asAgent(`/api/artifacts/${id}/comments/${(await J.call(`/api/artifacts/${id}/comments`, { kind: "chat", text: "And now?" })).id}/messages`, { text: "Nothing.", as: "agent", name: "Claude" });
    await J.wait(3000);
    assert.equal(await J.run(`window.__n.length`), 2, "off is off");

    // asked for where the waiting is: under a message no agent has answered yet; and what to tell the agent, copied
    await away(false);
    await J.call(`/api/artifacts/${id}/comments`, { kind: "chat", text: "Add a map" });
    await J.click(`document.querySelector("#chat-btn")`, "Chat");
    await J.click(`document.querySelector(".chat-log [data-do=copy]")`, "Copy");
    await J.server(async () => (await J.readClipboard())["text/plain"], (w) => w === "Read the chat on ‘Trip’ in OpenRender.", "the line to give the agent, naming the render");
    await J.click(`document.querySelector(".chat-log [data-do=notify]")`, "Notify me when it's done");
    await J.toast(/On: when your agent is done/, "it says it is on");
    await J.until(`!document.querySelector(".chat-log [data-do=notify]") && !!document.querySelector(".chat-log [data-do=copy]")`, "and isn't offered any more");
  });
});
