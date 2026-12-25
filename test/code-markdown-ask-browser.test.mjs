// Several edits asked for in one go on Markdown files: words picked with the mouse on the file's page (Preview) get
// Comment and Ask agent by them; each comment keeps its words as the file has them and its line, is marked on the page and
// in the code, and the count takes in the other files of the same job, so one line gives the agent all of them. A comment
// put on a spot of the page is on the line there. By a finger too. In a real Chrome.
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
const GUIDE = "# Garden club\n\nWe meet on **Tuesday evenings** in the shed.\nBring gloves.\n\n- Seeds are in the *blue* tin\n- Tools hang by the door\n\n| Bed | Crop |\n| --- | --- |\n| North | Beans |\n| South | Peas |\n\n```sh\nwater --north\nwater --south\n```\n\nLast words.\n";

test("words picked on a Markdown file's page: Comment and Ask agent, in several files, given to the agent as one", { skip, timeout: 120000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-md-ask-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const call = async (method, p, body, headers = {}) => { const r = await fetch(s.url + p, { method, headers: { ...headers, ...(body ? { "content-type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined }); assert.ok(r.ok, `${method} ${p} ${r.status}`); return r.json(); };
  const job = { "x-openrender-session": "md-ask-1", "x-openrender-agent": "Claude" };
  const make = async (title, text) => { const a = await call("POST", "/api/artifacts", { type: "code", kind: "code", language: "markdown", title }, job); await call("PUT", `/api/artifacts/${a.id}/code`, { text }, job); return a.id; };
  try {
    const guide = await make("GUIDE.md", GUIDE), rules = await make("RULES.md", "# Rules\n\nNo dogs in the **vegetable beds**.\n");
    const { sessionId: S } = await b.page(1280, 800);
    const run = async (expression) => { const r = await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, S); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result?.value; };
    const until = async (expr, what) => { for (let i = 0; i < 80; i++) { const v = await run(expr).catch(() => null); if (v) return v; await wait(100); } assert.fail(`never: ${what}`); };
    const mouse = (type, x, y, extra = {}) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...extra }, S);
    const spotOf = (words, root = ".cv-md") => run(`(() => { const w = document.createTreeWalker(document.querySelector(${JSON.stringify(root)}), 4); let a = null, z = null; const all = []; let s = ""; for (let n; (n = w.nextNode());) { all.push([n, s.length]); s += n.data; }
      const i = s.indexOf(${JSON.stringify(words)}), j = i + ${words.length}, at = (k, end) => { const [n, o] = all.findLast((x) => end ? x[1] < k : x[1] <= k); const r = document.createRange(); r.setStart(n, k - o); r.setEnd(n, k - o); return r.getBoundingClientRect(); }; a = at(i); z = at(j, true); return [a.left + 0.5, a.top + a.height / 2, z.left + 0.5, z.top + z.height / 2]; })()`);
    // Picked as a person picks: pressed at the first letter, let go after the last.
    const pick = async (words) => { const [x, y, x2, y2] = await spotOf(words); await mouse("mousePressed", x, y); await mouse("mouseMoved", (x + x2) / 2, (y + y2) / 2); await mouse("mouseMoved", x2, y2); await mouse("mouseReleased", x2, y2); await until(`!document.querySelector(".cv-pick").hidden && document.querySelector(".cv-pick").offsetWidth > 0`, `the two buttons by “${words}”`); };
    const press = async (sel) => { const [x, y] = await run(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`); await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); };
    const say = async (text) => { await until(`document.activeElement?.tagName === "TEXTAREA"`, "the comment's box"); await b.send("Input.insertText", { text }, S); await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" }, S); await b.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 }, S); };

    await b.load(S, `${s.url}/a/${guide}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-md h1")`, "the page");
    await pick("Tuesday evenings in the shed");
    assert.deepEqual(await run(`[...document.querySelectorAll(".cv-pick button")].map((x) => x.innerText.trim())`), ["Comment", "Ask agent"]);
    await press(".cv-pick [data-p=comment]");
    await say("Wednesday now");
    await until(`document.querySelector(".c-for-agent")?.innerText.includes("1 for your agent")`, "one for the agent");
    // a press on the marked words opens their comment, as its pin does
    const [mx, my] = await spotOf("evenings");
    await mouse("mousePressed", mx + 4, my); await mouse("mouseReleased", mx + 4, my);
    assert.equal(await until(`document.querySelector(".c-thread .c-where")?.textContent`, "the words open their comment"), "“Tuesday evenings in the shed”");
    await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }, S);
    await until(`!document.querySelector(".c-thread")`, "Escape closes it");
    await pick("South");
    const before = await run(`document.querySelectorAll(".cv-md .cv-marks > i").length`);
    await press(".cv-pick [data-p=comment]");
    // while it is written, the words it is on stay marked
    await until(`document.querySelectorAll(".cv-md .cv-marks > i").length > ${before}`, "the words are marked while you write");
    await say("call it the wall bed");
    await until(`document.querySelector(".c-for-agent")?.innerText.includes("2 for your agent")`, "two for the agent");
    const page = await run(`({ marks: [...document.querySelectorAll(".cv-md .cv-marks > i")].map((x) => Math.round(x.getBoundingClientRect().width)), view: document.querySelector("#code-stage").dataset.view, pins: [...document.querySelectorAll("#pins .pin:not(.draft)")].map((x) => { const r = x.getBoundingClientRect(); return [r.left, r.bottom]; }), words: (() => { const r = [...document.querySelectorAll(".cv-md td")].find((x) => x.textContent === "South").getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })() })`);
    assert.equal(page.view, "preview", "it stays on the page");
    assert.ok(page.marks.length >= 2 && page.marks.every((w) => w > 20), `the words are marked on the page: ${page.marks}`);
    // its pin beside the words' lines, in the margin: over the next words, a drag from them would be the pin's
    const right = await run(`document.querySelector(".cv-md > p").getBoundingClientRect().right`);
    assert.ok(page.pins.some(([, y]) => Math.abs(y - page.words[3]) < 30) && page.pins.every(([x]) => x >= right), `the pin stands by its words: ${right} ${JSON.stringify(page)}`);
    await pick("Bring gloves");
    // each called by the words picked, as the page shows them
    await run(`document.querySelectorAll("#pins .pin:not(.draft)")[0].click()`);
    assert.equal(await until(`document.querySelector(".c-where")?.textContent`, "what it is on"), "“Tuesday evenings in the shed”");
    await run(`document.querySelectorAll("#pins .pin:not(.draft)")[0].click()`);

    // the other file of the job: one count, one line naming both
    await b.load(S, `${s.url}/a/${rules}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-md h1")`, "the other page");
    await pick("vegetable beds");
    await press(".cv-pick [data-p=comment]");
    await say("and no cats");
    await until(`document.querySelector(".c-for-agent")?.innerText.includes("3 for your agent")`, "three over the two files");
    assert.match(await run(`document.querySelector(".c-for-agent").dataset.words`), /RULES\.md’ and ‘GUIDE\.md’/);
    const open = await call("GET", "/api/comments?status=open");
    assert.deepEqual(open.map((t) => [t.artifact.title, t.anchor.line, t.anchor.words, t.messages[0].text]).sort(), [
      ["GUIDE.md", 12, "South", "call it the wall bed"], ["GUIDE.md", 3, "Tuesday evenings** in the shed", "Wednesday now"], ["RULES.md", 3, "vegetable beds", "and no cats"]]);

    // Ask agent: the words, and their lines, in the chat's box; nothing sent
    await b.load(S, `${s.url}/a/${guide}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-md h1")`, "the page again");
    await pick("Seeds are in the blue tin");
    await press(".cv-pick [data-p=ask]");
    assert.equal(await until(`document.querySelector("#chat-panel textarea")?.value`, "the chat's box"), "About “Seeds are in the blue tin”, line 6: ");
    await run(`document.querySelector(".chat-close").click()`);
    // the same comments in the code: on their lines, their words marked
    await run(`document.querySelector('.cv-seg [data-view="code"]').click()`);
    await until(`document.querySelectorAll(".cv-code .cv-marks > i").length === 2`, "the marks in the code");
    assert.equal(await run(`document.querySelectorAll("#pins .pin:not(.draft)").length`), 2);
    await run(`document.querySelector('.cv-seg [data-view="preview"]').click()`);

    // Comment, then a click on a line of the page: it is on that line of the file
    await until(`!!document.querySelector(".cv-md h1") && !document.querySelector(".cv-preview").classList.contains("off")`, "back on the page");
    await run(`document.querySelector("#comments-btn").click()`);
    const [cx, cy] = await spotOf("water --south");
    await mouse("mouseMoved", cx + 40, cy, { button: "none", buttons: 0 });
    await mouse("mousePressed", cx + 40, cy); await mouse("mouseReleased", cx + 40, cy);
    await say("twice a week");
    let at = null;
    for (let i = 0; i < 40 && !at; i++) { at = (await call("GET", `/api/comments?status=open&id=${guide}`)).find((t) => t.messages[0].text === "twice a week"); await wait(100); }
    assert.deepEqual([at?.anchor.line, at?.anchor.text, at?.anchor.words], [16, "water --south", "water --south"]);
    // ... and on the sentence pressed, not on a spot of the screen; in a table on the cell
    const pressed = async (words, text) => {
      await until(`!document.querySelector(".c-composer")`, "the last one is put in");
      const [x, y] = await spotOf(words);
      await mouse("mouseMoved", x + 6, y, { button: "none", buttons: 0 });
      await mouse("mousePressed", x + 6, y); await mouse("mouseReleased", x + 6, y);
      await say(text);
      for (let i = 0; i < 40; i++) { const t = (await call("GET", `/api/comments?status=open&id=${guide}`)).find((x) => x.messages[0].text === text); if (t) return [t.anchor.line, t.anchor.words]; await wait(100); }
    };
    assert.deepEqual(await pressed("gloves", "and boots"), [4, "Bring gloves."]);
    assert.deepEqual(await pressed("evenings", "from March"), [3, "We meet on **Tuesday evenings** in the shed."]);
    assert.deepEqual(await pressed("Beans", "or leeks"), [11, "Beans"]);
    // one from before, kept with a spot of a wide screen and no words
    await call("POST", `/api/artifacts/${guide}/comments`, { anchor: { item: "L7 - Tools hang by the door", x: 700, y: 9 }, text: "which door" });
    // each pin stands in the margin beside its own line, on this screen and on a phone's
    const beside = async (width) => {
      await b.load(S, `${s.url}/a/${guide}`, { settle: 800 });
      await until(`document.querySelectorAll("#pins .pin:not(.draft)").length >= 7`, `every pin at ${width}`);
      return run(`(() => { const words = (t) => { const w = document.createTreeWalker(document.querySelector(".cv-md"), 4); for (let n; (n = w.nextNode());) { const i = n.data.indexOf(t); if (i >= 0) { const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + t.length); return r.getBoundingClientRect(); } } };
        const pins = [...document.querySelectorAll("#pins .pin:not(.draft)")].map((p) => p.getBoundingClientRect()), right = document.querySelector(".cv-md > p").getBoundingClientRect().right;
        return { all: pins.map((r) => [Math.round(r.left), Math.round(r.top), Math.round(r.right)]), right, off: ["gloves", "Beans", "Tools hang", "water --south"].filter((t) => { const at = words(t); return !pins.some((r) => r.left >= right - 1 && r.right <= innerWidth && r.top < at.bottom + 14 && r.bottom > at.top - 14); }) }; })()`);
    };
    const wide = await beside(1280);
    assert.deepEqual(wide.off, [], `a pin beside each on a computer: ${JSON.stringify(wide)}`);

    // By a finger: the phone's handles pick the words, and the two buttons come once they hold still
    await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
    await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
    await b.send("Emulation.setEmitTouchEventsForMouse", { enabled: true, configuration: "mobile" }, S).catch(() => {});
    await b.load(S, `${s.url}/a/${guide}`, { settle: 800 });
    await until(`!!document.querySelector(".cv-md h1")`, "the page on a phone");
    await run(`(() => { const li = document.querySelectorAll(".cv-md li")[1], r = document.createRange(); r.selectNodeContents(li); getSelection().removeAllRanges(); getSelection().addRange(r); })()`);
    const box = await until(`!document.querySelector(".cv-pick").hidden && (() => { const r = document.querySelector(".cv-pick").getBoundingClientRect(); return [r.left, r.right, r.height]; })()`, "the two buttons on a phone");
    assert.ok(box[0] >= 0 && box[1] <= 390 && box[2] >= 40, `they fit a phone: ${box}`);
    const there = await run(`({ pins: [...document.querySelectorAll("#pins .pin:not(.draft)")].map((p) => { const r = p.getBoundingClientRect(); return [r.left, r.right]; }), text: document.querySelector(".cv-md > p").getBoundingClientRect().right })`);
    const small = await beside(390);
    assert.deepEqual(small.off, [], `a pin beside each on a phone: ${JSON.stringify(small)}`);
    assert.ok(there.pins.length > 1 && there.pins.every(([l, r]) => r <= 390) && there.pins.filter(([l]) => l >= there.text).length >= 2, `beside the words on a phone too: ${JSON.stringify(there)}`);
  } finally { b.close(); await s.stop(); fs.rm(dir, { recursive: true, force: true }, () => {}); }
});
