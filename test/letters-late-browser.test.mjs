// The letters of a render's page come from Google's server (viewer/artifact.html). When that is slow or blocked the page
// opens without them after a moment, and takes them once they come. In a real Chrome, with that one file held back.
import test from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("Google's letters don't come: a render opens without them, and takes them once they do", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Bread week" }), held = [];
    const off = J.b.on((e) => { if (e.method === "Fetch.requestPaused" && e.sessionId === J.S) held.push(e.params.requestId); });
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*fonts.googleapis.com*" }] }, J.S);
    try {
      J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {});
      await J.until(`!!document.body && !document.body.classList.contains("opening") && !!document.querySelector(".doc-editor .blk")`, "it is open", 8000);
      await J.click(`document.querySelector(".doc-editor .blk")`, "its first line"); await J.type("Doors at five");
      const css = Buffer.from("body { --letters: here }").toString("base64");
      for (const requestId of held) J.b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/css" }], body: css }, J.S).catch(() => {});
      await J.until(`getComputedStyle(document.body).getPropertyValue("--letters").trim() === "here"`, "the letters are taken when they come");
      assert.ok(await J.run(`window.oaFonts.then(() => true)`), "and what measures words is told");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});
