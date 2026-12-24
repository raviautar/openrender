// Words typed in a code render while OpenRender can't be reached, and the tab closed before it is back: they are kept
// in this browser, and the next visit saves them and says so; when the same lines changed since, he is asked. The
// code view says "Not saved" meanwhile, not "Saving…". A real Chrome, real keys, its network cut (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const PAGE = `<!doctype html><html><body><h1>Opening hours</h1><p>We open at <b>7</b> every morning.</p></body></html>\n<!-- note -->\n`;

test("words typed in a code render with the server gone, then the tab closed, are saved on the next visit", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const net = (offline) => J.b.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, J.S);
    await J.b.send("Network.enable", {}, J.S);
    const a = await J.call("/api/artifacts", { type: "code", kind: "html", title: "Opening hours" });
    const now = await J.call(`/api/artifacts/${a.id}/code`);
    await J.call(`/api/artifacts/${a.id}/code`, { text: PAGE, base: now.hash }, "PUT");
    const text = () => J.call(`/api/artifacts/${a.id}/code`).then((c) => c.text);
    // the end of the note's line, in Code
    const toNote = async () => {
      await J.click(`document.querySelector('.cv-seg [data-view="code"]')`, "the Code button");
      await J.until(`!!document.querySelector(".cv-code .cm-content")`, "the editor is there");
      await J.click(`[...document.querySelectorAll(".cv-code .cm-line")].find((l) => l.textContent.includes("note"))`, "the note's line");
      await J.key("End");
    };
    // the tab closed: leaving asks first; then a new tab, where the next visit happens
    const leave = async () => {
      assert.ok(await J.run(`(() => { const e = new Event("beforeunload", { cancelable: true }); dispatchEvent(e); return e.defaultPrevented; })()`), "leaving with words not saved asks first");
      const { targetInfos } = await J.b.send("Target.getTargets");
      await J.b.send("Target.closeTarget", { targetId: targetInfos.find((t) => t.type === "page" && t.url.includes(`/a/${a.id}`)).targetId });
      const { sessionId } = await J.b.page(1440, 900);
      const run = async (expression) => (await J.b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, sessionId)).result?.value;
      const until = async (expr, what, ms = 8000) => { const end = Date.now() + ms; for (;;) { if (await run(expr).catch(() => null)) return; if (Date.now() > end) assert.fail(what); await J.wait(80); } };
      const click = async (js, what) => {
        await until(`!!(${js})`, `${what}: it is on the page`);
        const [x, y] = await run(`(() => { const r = (${js}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
        for (const type of ["mousePressed", "mouseReleased"]) await J.b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 }, sessionId);
      };
      return { sessionId, run, until, click, open: (url) => J.b.load(sessionId, J.s.url + url, { settle: 600 }) };
    };

    await J.open(a.url);
    await toNote();
    await J.type(" one");
    await J.server(text, (t) => t.includes("note --> one"), "saved while the server is there");

    await net(true);
    await J.type(" two");
    await J.until(`document.querySelector(".cv-state").textContent === "Not saved"`, "it says Not saved, not Saving…", 8000);
    await J.toast(/can't be reached/, "a line says the server can't be reached");
    await J.type(" three");
    const next = await leave();          // (the new tab is online)
    assert.equal(await text(), PAGE.replace("note -->", "note --> one"), "the server never had them");

    await next.open(a.url);
    await next.until(`[...document.querySelectorAll(".toast")].some((t) => /What you typed here at .* wasn't saved then\. It is now\./.test(t.textContent))`, "the next visit saves them and says so");
    await J.server(text, (t) => t.includes("note --> one two three"), "all of it is saved");
    assert.equal(await next.run(`localStorage.getItem("oa-code-unsaved:${a.id}")`), null, "the copy in this browser is gone once saved");

    // the same line changed meanwhile (an agent): asked, and Keep mine keeps his
    const c = await J.call(`/api/artifacts/${a.id}/code`);
    await next.run(`localStorage.setItem("oa-code-unsaved:${a.id}", JSON.stringify({ base: ${JSON.stringify(c.hash)}, was: ${JSON.stringify(c.text)}, text: ${JSON.stringify(c.text.replace("three", "three four"))}, at: Date.now() })), 1`);
    await J.call(`/api/artifacts/${a.id}/code`, { text: c.text.replace(/<!--.*-->.*$/m, "<!-- the agent's note -->"), base: c.hash }, "PUT");
    await next.open(a.url);
    await next.until(`/wasn't saved, and the same lines changed since/.test(document.querySelector(".cv-note")?.textContent || "")`, "he is asked, as the same line changed");
    assert.match(await next.run(`document.querySelector(".cv-code .cm-content").textContent`), /one two three four/, "his words are in the editor");
    await next.click(`document.querySelector('.cv-note [data-k="mine"]')`, "Keep mine");
    await J.server(text, (t) => t.includes("note --> one two three four"), "his words are saved");
  });
});
