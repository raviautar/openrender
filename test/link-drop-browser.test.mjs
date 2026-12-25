// A link dragged in from another page (a tab, the bookmarks bar) and let go on a render or on Your renders: Chrome never
// opens it over the work, in place of the page, in a new tab or in one of the page's frames. On a doc's words it is a
// link there; anywhere else one line says to paste it. Real Chrome drops (Input.dispatchDragEvent), as one from another
// window. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const LINK = "https://example.org/far-away";
const SAID = /^A link isn't brought in by dropping it here: copy it and paste it where you want it/;

test("a link dragged in from another page is never opened over the work: a link in a doc, one line elsewhere", { skip, timeout: 240000 }, async () => {
  await journey(async (J) => {
    const made = async (type, title, more = {}) => J.call("/api/artifacts", { type, title, ...more });
    const tabs = async () => (await J.b.send("Target.getTargets")).targetInfos.filter((t) => t.type === "page").length;
    // Frames that show something from elsewhere. (OpenRender's own come and go, a preview on Your renders for one, and so
    // do those of Chrome's empty tab.)
    const frames = async () => (await J.b.send("Target.getTargets")).targetInfos.filter((t) => t.type === "iframe" && !t.url.startsWith(J.s.url) && !/^chrome(-untrusted)?:/.test(t.url)).map((t) => t.url).sort();
    const drop = async ([x, y]) => {
      const data = { items: [{ mimeType: "text/uri-list", data: LINK }, { mimeType: "text/plain", data: LINK }], dragOperationsMask: 1 };
      for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y, data }, J.S);
      await J.wait(700);
    };
    // let go at a spot: the page stays, no tab opens, no frame goes elsewhere
    const stays = async (what, at) => {
      await J.run(`window.__stays = 1, document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      const n = await tabs(), f = await frames(), path = await J.run("location.pathname");
      await drop(at);
      assert.equal(await J.run("window.__stays === 1 && location.pathname"), path, `${what}: the page stays`);
      assert.equal(await tabs(), n, `${what}: no tab opened`);
      assert.deepEqual(await frames(), f, `${what}: no frame went to the link`);
      assert.ok(!(await frames()).some((u) => u.startsWith(LINK)), `${what}: no frame shows the link`);
    };
    const bar = () => J.run(`(() => { const r = document.querySelector("#more-btn, .topbar, header").getBoundingClientRect(); return [Math.min(innerWidth - 300, r.right + 300), r.top + r.height / 2]; })()`);
    const middle = () => J.run(`[innerWidth / 2, innerHeight / 2]`);

    // A doc: on its words a link there; on the bar above, one line
    const doc = await made("doc", "Field notes");
    const tab = (await J.call(`/api/artifacts/${doc.id}/doc`)).tabs[0].id;
    await J.call(`/api/artifacts/${doc.id}/doc/tabs/${tab}`, { markdown: "# Field notes\n\nThe river path floods in March.\n" }, "PUT");
    await J.open(`/a/${doc.id}`);
    await J.until(`[...document.querySelectorAll(".doc-editor .blk")].some((p) => /floods in March/.test(p.textContent))`, "the doc drawn", 10000);
    const words = await J.run(`(() => { const p = [...document.querySelectorAll(".doc-editor .blk")].find((p) => /floods in March/.test(p.textContent)), t = p.querySelector(".tx") || p, r0 = document.createRange(); r0.selectNodeContents(t); const rs = [...r0.getClientRects()]; if (rs.length) { const q = rs.at(-1); return [q.right - 2, q.top + q.height / 2]; } const r = p.getBoundingClientRect(); return [r.right - 2, r.top + r.height / 2]; })()`);
    await stays("a doc's words", words);
    await J.server(async () => (await J.call(`/api/artifacts/${doc.id}/doc/tabs/${tab}`)).markdown, (md) => md.includes(`March.[${LINK}](${LINK})`) || md.includes(`March.<${LINK}>`) || md.includes(`(${LINK})`), "the link in the doc where it was let go");
    await stays("a doc's bar", await bar());
    await J.toast(SAID, "a doc's bar: one line says to paste it");

    // A sheet, a whiteboard, a design with a board (its frame), a dashboard (its frame), a web page (its frame)
    const sheet = await made("sheet", "Counts");
    const wb = await made("whiteboard", "Walls");
    const design = await made("design", "Rooms");
    await fetch(`${J.s.url}/api/artifacts/${design.id}/files/project/room.dc.html`, { method: "PUT", body: `<!doctype html><html><body style="margin:0;background:#eef"><h1>Room one</h1><p>Two windows.</p></body></html>`, headers: { "content-type": "text/html" } });
    await J.call(`/api/artifacts/${design.id}/canvas/ops`, { ops: [{ op: "board.add", file: "room.dc.html", entry: { x: 0, y: 0, w: 390, h: 844, title: "Room" } }] });
    const dash = await made("dashboard", "Week");
    const page = await made("code", "Opening hours", { kind: "html" });
    const now = await J.call(`/api/artifacts/${page.id}/code`);
    await J.call(`/api/artifacts/${page.id}/code`, { text: `<!doctype html><html><body style="margin:0;height:100vh;background:#fef"><h1>Open from nine</h1></body></html>`, base: now.hash }, "PUT");

    for (const [a, what, frame] of [[sheet, "a sheet"], [wb, "a whiteboard"], [design, "a design", "room.dc.html"], [dash, "a dashboard", "/"], [page, "a web page", "/"]]) {
      await J.open(`/a/${a.id}`);
      await J.wait(2500);
      await stays(`${what}'s bar`, await bar());
      await J.toast(SAID, `${what}'s bar: one line`);
      await stays(`${what}, the middle`, await middle());
      await J.toast(SAID, `${what}, the middle: one line`);
      if (frame) {
        const spot = await J.frameSpot(`document.body`);
        assert.ok(spot, `${what}: its frame`);
        await stays(`${what}, in its frame`, spot);
        await J.toast(SAID, `${what}, in its frame: one line`);
      }
    }

    // Your renders
    await J.open(`/`);
    await J.wait(1500);
    await stays("Your renders", await middle());
    await J.toast(SAID, "Your renders: one line");
  });
});
