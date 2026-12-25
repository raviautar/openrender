// The app's files answered 404 to a page of another version of it (a release or a way back in that second): a page that
// isn't open yet loads itself again, and says so when that doesn't help (one without a line too, and opens once it is
// back); one that opened all the same stays; an open page whose part doesn't come offers the reload at once. A real Chrome, those files answered in the server's place (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a page whose files don't come: loads itself again, says so in the end, and offers a reload when it was open", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const info = await J.call("/api/info"), a = await J.call("/api/artifacts", { type: "doc", title: "Opening plan" }), b = await J.call("/api/artifacts", { type: "doc", title: "Closing plan" });
    let gone = () => false, viewer = info.viewer, loads = 0, slow = 0, drop = false;
    const asked = (id, url) => {
      const p = new URL(url).pathname;
      if (/\/a\/[^/]+$/.test(p)) loads++;
      if (drop && gone(p)) return J.b.send("Fetch.failRequest", { requestId: id, errorReason: "InternetDisconnected" }, J.S);
      if (slow && p.endsWith("/viewer/artifact.js")) return J.wait(slow).then(() => J.b.send("Fetch.continueRequest", { requestId: id }, J.S));
      if (p === "/api/info") return J.b.send("Fetch.fulfillRequest", { requestId: id, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify({ ...info, viewer })).toString("base64") }, J.S);
      return J.b.send(gone(p) ? "Fetch.fulfillRequest" : "Fetch.continueRequest", gone(p) ? { requestId: id, responseCode: 404, body: "" } : { requestId: id }, J.S);
    };
    const off = J.b.on((m) => { if (m.method === "Fetch.requestPaused" && m.sessionId === J.S) asked(m.params.requestId, m.params.request.url).catch(() => {}); });
    // its waits of seconds are a twentieth here
    const quick = (await J.b.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const s = setTimeout; window.setTimeout = (f, ms, ...x) => s(f, ms < 1000 || ms > 6000 ? ms : location.hash === "#early" || window.missed ? 2 * ms : ms / 20, ...x); }` }, J.S)).identifier;
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/*" }, { urlPattern: "*/a/*" }, { urlPattern: "*/api/info*" }] }, J.S);
    const OPEN = `!document.body.classList.contains("opening") && !!document.querySelector(".ProseMirror, [contenteditable=true]")`;
    try {
      // the scripts aren't there for its first two loads
      gone = (p) => loads < 3 && p.endsWith("/viewer/artifact.js");
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(OPEN, "it is open after loading itself again", 20000);
      assert.equal(loads, 3);
      // they never come: it stops, and says so
      gone = (p) => p.endsWith("/viewer/artifact.js"); loads = 0;
      await J.run(`sessionStorage.clear()`);
      J.b.send("Page.navigate", { url: new URL(b.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`/couldn't load all of its files/.test(document.body.innerText)`, "it says that its files don't come", 20000);
      assert.equal(loads, 4, "the first load and three more");
      await J.wait(600);
      assert.equal(loads, 4, "and then no more by itself");
      gone = () => false;
      await J.run(`[...document.querySelectorAll("p[role=status] a")].find((x) => x.textContent === "Reload").click()`);
      await J.until(OPEN, "Reload opens it", 20000);
      // a later part's file didn't come while it was opening, and it opened all the same: it stays as it is
      gone = (p) => p.endsWith("/viewer/none-such.js"); loads = 0;
      await J.run(`sessionStorage.clear()`);
      await J.b.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.hash === "#early") addEventListener("DOMContentLoaded", () => { const l = document.createElement("link"); l.rel = "modulepreload"; l.href = "/viewer/none-such.js"; l.onerror = () => { window.missed = document.body.classList.contains("opening"); }; document.head.append(l); });` }, J.S);
      slow = 400;
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href + "#early" }, J.S).catch(() => {});
      await J.until(`window.missed !== undefined && ${OPEN}`, "it opens", 20000);
      slow = 0;
      assert.equal(await J.run("window.missed"), true, "the file was missed while it was opening");
      await J.run("window.stays = 1");
      await J.wait(2300);
      assert.deepEqual([loads, await J.run("window.stays")], [1, 1], "and it doesn't load itself again under what is typed");
      // the line goes while it is opening: it says so in its place, and opens once the line is back
      let line = false;
      gone = (p) => !line && (p.endsWith("/viewer/artifact.js") || p === "/api/info"); drop = true; loads = 0;
      await J.run(`sessionStorage.clear()`);
      J.b.send("Page.navigate", { url: new URL(b.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`/couldn't load all of its files/.test(document.body.innerText)`, "it says that its files don't come", 20000);
      assert.equal(loads, 1, "it stays where it is");
      line = true; drop = false;
      await J.until(OPEN, "it opens by itself once the line is back", 20000);
      // open, and a part it asks for now is gone, as the app's files are others
      gone = (p) => p.endsWith("/viewer/render-host.js"); viewer = undefined; loads = 0;   // (as an older version says it: not at all)
      await J.run(`setTimeout(() => import("/viewer/render-host.js"), 0)`);
      await J.toast(/OpenRender was updated while this page was open\. Reload to use the new version/, "the reload is offered at once", 10000);
      assert.equal(loads, 0, "an open page never reloads by itself");
      // (the kit wants a page without errors: this one was made here)
      assert.deepEqual(await J.run(`(window.__jErr || []).splice(0).filter((x) => !/render-host/.test(x))`), []);
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); await J.b.send("Page.removeScriptToEvaluateOnNewDocument", { identifier: quick }, J.S); }
  });
});
