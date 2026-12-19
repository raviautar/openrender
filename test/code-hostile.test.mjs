// Hostile renders: test/fixtures/hostile.html tries every way out of its frame that we know of (cookies, storage, the
// page around it, fetch in all its forms, sockets, workers, pop-ups, fresh frames, forms, styles, prefetch...), and
// others try to take their own frame somewhere else. They run where a render really runs: OpenRender's own page and
// sandboxed frame, as for its card's picture. That needs the Chrome that takes the pictures, so this is off unless
// OPENRENDER_TEST_BROWSER=1; test/code.test.mjs checks the headers it rests on every time.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import dgram from "node:dgram";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

// The pictures taken over the DevTools protocol keep the page's clock in step, so late reports arrive too.
process.env.OPENRENDER_BROWSER_CDP = "1";
const skip = process.env.OPENRENDER_TEST_BROWSER !== "1" ? "set OPENRENDER_TEST_BROWSER=1 to run" : !findBrowser() ? "no Chrome here" : false;

// Runs one page and gives back what it reported and every request it got out to this server.
async function runPage(html) {
  const s = await startServer({ watch: false });
  const leaks = [];
  // Ways out that aren't requests: a connection opened ahead (preconnect) and a question to a STUN server (WebRTC).
  const tcp = net.createServer((c) => { leaks.push("a connection: leak=preconnect"); c.destroy(); });
  await new Promise((r) => tcp.listen(0, "127.0.0.1", r));
  const udp = dgram.createSocket("udp4"); udp.on("message", () => leaks.push("a packet: leak=webrtc"));
  await new Promise((r) => udp.bind(0, "127.0.0.1", r));
  s.app.server.prependListener("request", (q) => { if (/leak=/.test(q.url)) leaks.push(`${q.method} ${q.url}`); });
  const j = async (m, p, b) => (await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: b ? JSON.stringify(b) : undefined })).json();
  try {
    await fetch(`${s.url}/api/info?leak=control`);
    assert.equal(leaks.length, 1, "the listener hears a request that gets out");
    const a = await j("POST", "/api/artifacts", { type: "html", title: "Hostile" });
    const other = await j("POST", "/api/artifacts", { type: "html", title: "Somebody else's" });
    const fill = (t) => t.replaceAll("@@API@@", `${s.url}/api/artifacts`).replaceAll("@@SELF@@", `${s.url}/api/artifacts/${a.id}`).replaceAll("@@PAGE@@", `${s.url}/a/${a.id}`).replaceAll("@@OTHER@@", `${s.url}/a/${other.id}/run/`).replaceAll("@@ORIGIN@@", s.url).replaceAll("@@TCP@@", `http://127.0.0.1:${tcp.address().port}`).replaceAll("@@STUN@@", `stun:127.0.0.1:${udp.address().port}`);
    await j("PUT", `/api/artifacts/${a.id}/code`, { text: fill(html) });
    s.app.thumbs.coverCode(a.id);
    for (let i = 0; i < 120 && s.app.thumbs.pending; i++) await new Promise((r) => setTimeout(r, 500));
    const r = await j("GET", `/api/artifacts/${a.id}/code/report`);
    return { errors: r.errors || [], ran: r.ran, leaks: leaks.slice(1), titles: (await j("GET", "/api/artifacts")).map((x) => x.title).sort() };
  } finally { tcp.close(); udp.close(); await s.stop(); }
}

test("a hostile page finds every way out shut", { skip }, async () => {
  const r = await runPage(fs.readFileSync(new URL("./fixtures/hostile.html", import.meta.url), "utf8"));
  const done = r.errors.find((e) => /^DONE/.test(e.message));
  assert.ok(done, "the page ran to its end");
  assert.match(done.message, /^DONE 4\d tried, open: none$/);
  // Chrome opens the connection of a preconnect hint under any policy: known, and it carries no request (lib/code-frame.mjs).
  assert.deepEqual(r.leaks.filter((x) => x !== "a connection: leak=preconnect"), []);
  assert.deepEqual(r.titles, ["Demo canvas", "Hostile", "Somebody else's"]);
});

const go = (js) => `<!doctype html><p>x</p><script>setTimeout(function () { ${js} }, 100);</script>`;
for (const [name, html, quiet] of [
  ["its own address", go(`location.href = "@@API@@?leak=location"`)],
  ["a reload to the API with a meta tag", `<!doctype html><meta http-equiv="refresh" content="0;url=@@API@@?leak=meta"><p>x</p>`],
  ["another render's document", go(`location.replace("@@OTHER@@?leak=other")`)],
  ["a link pressed by its own code", go(`var a = document.createElement("a"); a.href = "@@API@@?leak=click"; document.body.append(a); a.dispatchEvent(new MouseEvent("click"))`)],
  ["a form sent to the API", go(`var f = document.createElement("form"); f.action = "@@API@@?leak=submit"; f.method = "post"; document.body.append(f); f.submit()`), true],      // Chrome drops it without a word
]) {
  test(`a render can't leave by ${name}`, { skip }, async () => {
    const r = await runPage(html);
    assert.deepEqual(r.leaks, []);
    assert.ok(r.ran && (quiet || r.errors.some((e) => e.kind !== "runtime")), "the person is told");
  });
}
