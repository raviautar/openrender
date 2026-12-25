// The first look of a hosted page (site/lib/supabase/first-look.mjs) in a real Chrome, over the page of a local server.
import test from "node:test";
import assert from "node:assert/strict";
import { firstLook } from "../site/lib/supabase/first-look.mjs";
import { journey, skip } from "./journey-kit.mjs";

test("the first look of a page: there at once, gone when it is open, and only the title when it opens somewhere else", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Opening plan" }), url = new URL(a.url, J.s.url).href;
    const html = firstLook(await (await fetch(url)).text(), { kind: "doc", title: "Opening plan", look: { lines: [{ k: "p", t: "Doors at five" }] } });
    let hold = [], gone = false;
    const off = J.b.on((m) => { if (m.method !== "Fetch.requestPaused" || m.sessionId !== J.S) return; const { requestId, request } = m.params;
      if (/\/a\/[^/]+$/.test(new URL(request.url).pathname)) return void J.b.send("Fetch.fulfillRequest", { requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "text/html; charset=utf-8" }], body: Buffer.from(html).toString("base64") }, J.S).catch(() => {});
      if (gone && request.url.endsWith("/viewer/artifact.js")) return void J.b.send("Fetch.fulfillRequest", { requestId, responseCode: 404, body: "" }, J.S).catch(() => {});
      hold.push(() => J.b.send("Fetch.continueRequest", { requestId }, J.S).catch(() => {})); });
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/a/*" }, { urlPattern: "*.css*" }, { urlPattern: "*/viewer/artifact.js" }] }, J.S);
    const go = (u) => { hold = []; J.b.send("Page.navigate", { url: "about:blank" }, J.S).then(() => J.b.send("Page.navigate", { url: u }, J.S)).catch(() => {}); };
    const shown = `(() => { const l = document.getElementById("first-look"); return l && { painted: performance.getEntriesByName("first-contentful-paint").length > 0, words: l.innerText.replace(/\\s+/g, " ").trim() }; })()`;
    try {
      // no stylesheet has come yet, and it is on the screen
      go(url);
      await J.until(`${shown}?.painted`, "its first lines are painted before any stylesheet is there", 15000);
      assert.equal((await J.run(shown)).words, "Opening plan Opening plan Doors at five");
      const wait = setInterval(() => hold.splice(0).forEach((f) => f()), 50);
      await J.until(`!document.body.classList.contains("opening") && !document.getElementById("first-look")`, "it goes when the page is open", 20000);
      go(url + "#tab=t2");
      await J.until(`!!(${shown})`, "the first look of a link to a place in it", 15000);
      assert.equal((await J.run(`[...document.querySelectorAll("#first-look .fl-in")].filter((x) => x.getClientRects().length).length`)), 0, "not the doc's start");
      await J.until(`!document.body.classList.contains("opening") && !document.getElementById("first-look")`, "open", 20000);
      // its scripts never come (three loads were tried): what the page says about it stands alone
      gone = true; await J.run(`sessionStorage.setItem("oa-again " + location.pathname, JSON.stringify({ n: 3, at: Date.now() }))`);
      go(url);
      await J.until(`/couldn't load all of its files/.test(document.body?.innerText || "") && !document.getElementById("first-look")`, "it says so, without the first look under it", 15000);
      clearInterval(wait);
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});
