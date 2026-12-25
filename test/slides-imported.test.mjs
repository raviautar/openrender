// A deck made from a PowerPoint file says what differs from the file in one quiet line, with the slide to go to, until
// its × (viewer/slides-imported.js); a section's name stands over its first slide in the strip.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { openDeck, until, sleep, memoryStorage } from "./deck-page.mjs";

let S = null;
after(async () => { await sleep(200); await S?.stop(); });
const every = fs.readFileSync(path.join(ROOT, "test", "fixtures", "every-kind.pptx"));

test("after a PowerPoint import, one line says what differs, goes to its slide, is reached by F6, and goes for good with its ×", async () => {
  S ||= await startServer({ watch: false, browser: null });
  const r = await (await fetch(`${S.url}/api/artifacts/import?file=Review.pptx`, { method: "POST", headers: { "content-type": "application/zip", connection: "close" }, body: every })).json();
  const storage = memoryStorage();
  const p = await openDeck(S.url, r.id, { storage });
  await until(() => p.slides.length === 7, "the slides");
  const line = () => p.$(".deck-imported");
  await until(() => line() && !line().hidden, "the line");
  assert.match(line().textContent, /From PowerPoint:.*surface chart isn(?:'|&#39;)t drawn/);
  assert.match(line().textContent, /1 more/);
  const goes = line().querySelector("[data-go]");
  assert.equal(goes.textContent, "Slide 6");
  p.click(goes);
  await until(() => p.cur?.id === "s6", "slide 6 shown");
  p.click(line().querySelector("[data-more]"));
  assert.match(line().querySelector(".rest").textContent, /Calibri.*Slide 1/);
  // F6 round the page's areas reaches the line, the last before the top bar, and goes on from it
  p.in(() => p.$("#stage").focus());
  for (let n = 0; n < 12 && !line().contains(p.document.activeElement); n++) p.press("F6");
  assert.ok(line().contains(p.document.activeElement), "F6 reaches the line");
  p.press("F6");
  assert.ok(!line().contains(p.document.activeElement), "and F6 goes on from it");
  p.press("F6", { shiftKey: true });
  assert.ok(line().contains(p.document.activeElement), "Shift+F6 comes back to it");
  p.click(line().querySelector(".deck-imported-x"));
  assert.equal(line().hidden, true);
  p.leave();
  const again = await openDeck(S.url, r.id, { storage });
  await until(() => again.slides.length === 7, "the slides again");
  await sleep(50);
  assert.equal(again.$(".deck-imported").hidden, true, "not again in this browser");
  again.leave();
});

test("a deck with nothing to say about its file has no line, and a section's name is over its first slide in the strip", async () => {
  S ||= await startServer({ watch: false, browser: null });
  const call = async (u, body) => (await fetch(S.url + u, { method: "POST", headers: { "content-type": "application/json", connection: "close" }, body: JSON.stringify(body) })).json();
  const { id } = await call("/api/artifacts", { type: "slides", title: "Allotment" });
  await call(`/api/artifacts/${id}/deck/ops`, { ops: [
    ...["Beds", "Water", "Tools", "Shed"].map((title, i) => ({ op: "slide.add", id: `s${i + 1}`, layout: "title", text: { title } })),
    { op: "section.add", id: "sec-a", name: "Growing", slides: ["s2", "s3"] }, { op: "section.add", id: "sec-b", name: "Keeping", slides: ["s4"] },
  ] });
  const p = await openDeck(S.url, id);
  await until(() => p.slides.length === 4 && p.all(".strip-item").length === 4, "the strip");
  await sleep(20);
  assert.equal(p.$(".deck-imported").hidden, true);
  const heads = p.all(".strip-item").map((li) => li.querySelector(".strip-sec")?.textContent || "");
  assert.deepEqual(heads, ["", "Growing", "", "Keeping"]);
  p.leave();
});
