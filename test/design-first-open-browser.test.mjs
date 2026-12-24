// The first time he opens a design in a tab: a page that would fit under 20% opens on its first row, its screens big
// enough to read their names; an agent's question that waits for him opens first, else the boards an agent added since
// he last opened it; a reload opens where he left it; a phone the same at its own size (viewer/design.js openView,
// firstRow, waitingSpot). Needs Chrome (skipped without it), OPENRENDER_TEST_BROWSER=0 skips it too.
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

test("a big design opens on its first row, on what waits for him, or where he left it", { skip, timeout: 240000 }, async () => {
  const s = await startServer({ watch: false, browser: null });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-first-open-"));
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", `--user-data-dir=${dir}`]));
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const post = async (p, body) => (await fetch(s.url + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const html = (t) => `<!doctype html><html><head><meta charset="utf-8"><script src="./support.js"></script></head><body style="margin:0"><h1>${t}</h1></body></html>`;
  try {
    const d = await post("/api/artifacts", { type: "design", title: "Seed swap" });
    const page1 = (await (await fetch(`${s.url}/api/artifacts/${d.id}/canvas`)).json()).canvas.pages[0].id;
    // three rows of ten phone screens and a title: fitted whole it would be about 15%
    const ops = [{ op: "note.add", id: "t1", note: { kind: "title1", x: 0, y: 0, size: 75, text: "1 Swap a seed" } }];
    for (let r = 0; r < 3; r++) for (let i = 0; i < 10; i++) ops.push({ op: "board.add", file: `r${r}-${i}.dc.html`, entry: { x: i * 720, y: 390 + r * 1300, w: 390, h: 844, title: `${r + 1}.${i + 1}` }, html: html(`Screen ${r}.${i}`) });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops });
    await post(`/api/artifacts/${d.id}/canvas/ops`, { ops: [{ op: "page.add", page: { id: "pg2", name: "2 Lend" } }, { op: "board.add", file: "l-1.dc.html", entry: { page: "pg2", x: 0, y: 0, w: 390, h: 844, title: "2.1" }, html: html("Lend") }] });

    // A tab of its own each time: a view is kept per tab, as before
    const open = async ({ phone = false } = {}) => {
      const { sessionId: S, targetId } = await b.page(phone ? 390 : 1280, phone ? 844 : 800);
      if (phone) {
        await b.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }, S);
        await b.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 }, S);
      }
      const run = async (e) => (await b.send("Runtime.evaluate", { expression: e, returnByValue: true, awaitPromise: true }, S)).result?.value;
      const page = { S, run, close: () => b.send("Target.closeTarget", { targetId }) };
      page.load = async () => {
        await b.load(S, `${s.url}${d.url}`, { settle: 1500 });
        for (let i = 0; i < 40 && !(await run("!!window.openRender?.view?.page")); i++) await wait(100);
        await wait(600);
      };
      // where a board is on the screen, and how wide
      page.board = (f) => run(`(() => { const r = document.querySelector('.board[data-file="${f}"]')?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, w: r.width, h: r.height } : null; })()`);
      page.view = () => run("window.openRender.view");
      await page.load();
      return page;
    };

    // 1. First open: the first row at a size the names read, not the whole page at 15%
    let p = await open();
    const fitZ = await p.run(`(() => { const v = window.openRender.view; window.openRender.fit(); const z = window.openRender.view.z; window.openRender.setView(v.z, v.tx, v.ty); return z; })()`);
    assert.ok(fitZ < 0.2, `fitted whole it would be ${fitZ}`);
    let v = await p.view();
    assert.equal(v.page, page1);
    assert.ok(v.z >= 0.34 && v.z <= 0.4, `opens at ${v.z}`);
    let first = await p.board("r0-0.dc.html");
    assert.ok(first.l >= 0 && first.t > 40 && first.t < 400 && first.w >= 135, JSON.stringify(first));
    // 2. Moved, then reloaded in the same tab: where he left it
    await p.run("window.openRender.centerOn(3000, 1500, 0.5)");
    await wait(300);
    const left = await p.view();
    await p.load();
    v = await p.view();
    assert.deepEqual([v.z, Math.round(v.tx), Math.round(v.ty)], [left.z, Math.round(left.tx), Math.round(left.ty)], "a reload opens where he left it");
    await p.close();

    // 3. An agent's question waits for him: a new tab opens on it
    await post(`/api/artifacts/${d.id}/comments`, { as: "agent", name: "Tester", text: "Should the swap need a yes from the owner?", anchor: { board: "r2-7.dc.html", x: 100, y: 100 } });
    p = await open();
    v = await p.view();
    const asked = await p.board("r2-7.dc.html");
    assert.ok(asked.l > 0 && asked.l + asked.w < 1280 && asked.t > 0 && asked.t + asked.h < 800 && asked.w > 200, `the board asked about is in view, whole: ${JSON.stringify(asked)}`);
    await p.close();

    // 4. He answered and opened it; then an agent added a board on the second page: a new tab opens there
    const thread = (await (await fetch(`${s.url}/api/artifacts/${d.id}/comments`)).json()).threads[0];
    await post(`/api/artifacts/${d.id}/comments/${thread.id}/messages`, { text: "yes" }).catch(() => null);
    await fetch(`${s.url}/api/artifacts/${d.id}/comments/${thread.id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ resolved: true }) });
    await post(`/api/artifacts/${d.id}/opened`, {});
    await wait(50);
    await post(`/api/artifacts/${d.id}/canvas/ops`, { as: "agent", name: "Tester", ops: [{ op: "board.add", file: "l-2.dc.html", entry: { page: "pg2", x: 3000, y: 2000, w: 390, h: 844, title: "2.2" }, html: html("Lend, asked") }] });
    p = await open();
    v = await p.view();
    assert.equal(v.page, "pg2", "the page with the new board");
    const added = await p.board("l-2.dc.html");
    assert.ok(added && added.l > 0 && added.l + added.w < 1280 && added.t > 0 && added.t + added.h < 800, `the new board is in view: ${JSON.stringify(added)}`);
    await p.close();

    // 5. The phone: nothing waits now, so its first board at its own size; a question opens on its board
    await post(`/api/artifacts/${d.id}/opened`, {});
    p = await open({ phone: true });
    first = await p.board("r0-0.dc.html");
    assert.ok(first && first.w > 250 && first.l >= 0 && first.l + first.w <= 390, `the phone opens on the first board: ${JSON.stringify(first)}`);
    await p.close();
    await post(`/api/artifacts/${d.id}/comments`, { as: "agent", name: "Tester", text: "Is this the right seed?", anchor: { board: "r1-4.dc.html", x: 50, y: 50 } });
    p = await open({ phone: true });
    const q = await p.board("r1-4.dc.html");
    assert.ok(q && q.w > 250 && q.l >= 0 && q.l + q.w <= 390, `the phone opens on the board asked about: ${JSON.stringify(q)}`);
    await p.close();
  } finally { b.close(); await s.stop(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
});
