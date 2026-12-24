// A page open while OpenRender was gone (a night asleep) and back with other app files (an update): he is offered a
// reload; back with the same files, nothing is said but that it is back. A real Chrome, its network cut, and the
// server's /api/info answered as a newer one would (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("back after the server was gone: a newer app is offered as a reload, the same one isn't", { skip, timeout: 150000 }, async () => {
  await journey(async (J) => {
    const info = await J.call("/api/info");
    assert.match(info.viewer || "", /^[\w-]{12}$/, "the server says which app files it has");
    const net = (offline) => J.b.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, J.S);
    await J.b.send("Network.enable", {}, J.S);
    const a = await J.call("/api/artifacts", { type: "doc", title: "Opening plan" });
    await J.open(a.url);
    await J.until(`!!document.querySelector(".ProseMirror, [contenteditable=true]")`, "the doc is open");
    // the computer asleep and awake: the connection is made anew (the browser's online again, as after a night)
    const away = async () => { await net(true); await J.wait(500); await net(false); await J.wait(21000); };

    // the same app: back, and nothing about an update
    await away();
    assert.ok(!(await J.toasts()).some((t) => /updated/.test(t)), "no word of an update when there was none");

    // a newer app: the server's info says other files
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*" }] }, J.S);
    const off = J.b.on((m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== J.S) return;
      const body = Buffer.from(JSON.stringify({ ...info, viewer: "newerViewer1" })).toString("base64");
      J.b.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body }, J.S).catch(() => {});
    });
    try {
      await away();
      await J.toast(/OpenRender was updated while this page was open\. Reload to use the new version/, "he is offered a reload", 10000);
      assert.ok(await J.run(`[...document.querySelectorAll(".toast")].some((t) => t.querySelector(".toast-action")?.textContent === "Reload")`), "with a Reload button");
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});

test("on the hosted site (nothing goes away, a hello every few seconds) a new version put up since is offered as a reload, looked for once in ten minutes", { skip, timeout: 150000 }, async () => {
  await journey(async (J) => {
    const info = await J.call("/api/info");
    let viewer = info.viewer;
    const net = (offline) => J.b.send("Network.emulateNetworkConditions", { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 }, J.S);
    await J.b.send("Network.enable", {}, J.S);
    // the server answers as the hosted site does
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*" }] }, J.S);
    const off = J.b.on((m) => {
      if (m.method !== "Fetch.requestPaused" || m.sessionId !== J.S) return;
      const body = Buffer.from(JSON.stringify({ ...info, viewer, hosted: true, local: false, home: "/" })).toString("base64");
      J.b.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: "application/json" }], body }, J.S).catch(() => {});
    });
    try {
      const a = await J.call("/api/artifacts", { type: "doc", title: "Opening plan" });
      await J.open(a.url);
      await J.until(`!!document.querySelector(".ProseMirror, [contenteditable=true]")`, "the doc is open");
      const hello = async () => { await net(true); await J.wait(500); await net(false); await J.wait(8000); };
      viewer = "newerViewer2";
      await hello();
      assert.ok(!(await J.toasts()).some((t) => /updated/.test(t)), "not looked for again within ten minutes");
      assert.equal(await J.run(`!!document.querySelector(".server-gone")`), false, "and no word of a server gone");
      await J.run(`(() => { const n = Date.now.bind(Date); Date.now = () => n() + 11 * 60e3; return 1; })()`);
      await hello();
      await J.toast(/OpenRender was updated while this page was open\. Reload to use the new version/, "eleven minutes on, he is offered a reload", 10000);
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});
