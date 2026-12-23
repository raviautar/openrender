// On an animation, the card that says what an agent changed stands above the tool bar and the timeline, so the
// timeline's names stay in sight: on a laptop of 1280 x 720 and on a phone. In a real Chrome.
// Needs Chrome (skipped without it); OPENRENDER_TEST_BROWSER=0 skips it too.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

const chrome = findBrowser();
const skip = process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

test("an agent's card on an animation leaves the timeline's names in sight", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-motion-card-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  try {
    const motion = { size: [1920, 1080], fps: 30, scenes: [{ id: "a", length: 4, elements: [
      { id: "wheel", type: "shape", shape: "ellipse", x: 1400, y: 540, w: 400, h: 400, fill: "#ff8a3d" },
      { id: "hub", type: "shape", shape: "ellipse", x: 1400, y: 540, w: 60, h: 60, fill: "#10231c" },
      { id: "title", type: "text", text: "Flat again?", x: 160, y: 540, anchor: "left", size: 120, from: 0.3, in: { type: "fade" } }] },
      { id: "b", length: 4, elements: [{ id: "end", type: "text", text: "Book a fix", size: 120 }] }] };
    for (const [w, h, touch] of [[1280, 720, false], [390, 844, true]]) {
      const a = await post("/api/artifacts", { type: "motion", title: `Ride at ${w}` });
      const r = await fetch(`${s.url}/api/artifacts/${a.id}/motion`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ motion }) });
      assert.equal(r.status, 200, await r.text());
      const { sessionId } = await b.page(w, h);
      if (touch) await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, sessionId);
      const run = async (expression) => (await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, sessionId)).result?.value;
      await b.load(sessionId, `${s.url}/a/${a.id}`, { settle: 1500 });
      const { hash } = await (await fetch(`${s.url}/api/artifacts/${a.id}/motion`)).json();
      await post(`/api/artifacts/${a.id}/motion/ops`, { as: "agent", name: "Walker", base: hash, ops: [{ op: "el.set", el: "end", set: { text: `Book a fix at ${w}` } }] });     // out of sight: the card shows
      await wait(6500);       // the card shows once the agent has stopped writing
      const got = await run(`(() => {
        const card = document.querySelector(".al-card"), bar = document.querySelector(".mo-bar");
        if (!card || !bar) return { card: !!card, bar: !!bar };
        const c = card.getBoundingClientRect(), names = [...document.querySelectorAll(".mo-time .mt-row")].map((e) => e.getBoundingClientRect()).filter((r) => r.height);
        return { card: c.height > 0, bottom: c.bottom, bar: bar.getBoundingClientRect().top, names: names.length, covered: names.filter((r) => r.top < c.bottom && r.bottom > c.top && r.left < c.right && r.right > c.left).length, html: card.hidden ? document.body.className : "" };
      })()`);
      assert.ok(got.card, `the agent's card is in sight at ${w}: ${JSON.stringify(got)}`);
      assert.ok(got.names > 0, `the timeline's rows at ${w}: ${JSON.stringify(got)}`);
      assert.ok(got.bottom <= got.bar + 1, `the card stands above the tool bar at ${w}: ${JSON.stringify(got)}`);
      assert.equal(got.covered, 0, `no row of the timeline under the card at ${w}`);
    }
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
