// A photo of more than the hosted site takes in one request (4.5 MB), dropped on a whiteboard, a doc and a deck: it is
// made to fit, lands, and the page says so. It said "Payload Too Large", or on a whiteboard nothing. A real Chrome; the
// server's /api/info says it is the hosted site, and what is too big is answered as Vercel does (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a photo over the hosted site's limit is made to fit and lands on a whiteboard, a doc and a deck", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const info = await J.call("/api/info"), json = (id, status, o) => J.b.send("Fetch.fulfillRequest", { requestId: id, responseCode: status, responseHeaders: [{ name: "content-type", value: "application/json" }], body: Buffer.from(JSON.stringify(o)).toString("base64") }, J.S);
    const off = J.b.on((m) => { if (m.method === "Fetch.requestPaused" && m.sessionId === J.S) json(m.params.requestId, 200, { ...info, hosted: true }).catch(() => {}); });
    await J.b.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const f = window.fetch; window.__sent = []; window.fetch = (u, o) => { const n = o?.body?.size ?? o?.body?.byteLength ?? 0; if (n > 1e5) window.__sent.push(n); return n > 4.5 * 1024 * 1024 ? Promise.resolve(new Response("Request Entity Too Large", { status: 413 })) : f(u, o); }; }` }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/api/info*" }] }, J.S);
    // grain in every pixel, as a camera has it: no PNG makes that small
    const drop = (sel) => J.run(`(async () => { const c = new OffscreenCanvas(1700, 1300), x = c.getContext("2d"), i = x.createImageData(1700, 1300), u = new Uint32Array(i.data.buffer); let s = 7; for (let k = 0; k < u.length; k++) { s = (s * 1103515245 + 12345) & 0x7fffffff; u[k] = 0xff000000 | ((s >> 7) & 0xffffff); } x.putImageData(i, 0, 0);
      const f = new File([await c.convertToBlob({ type: "image/png" })], "harbour.png", { type: "image/png" }), d = new DataTransfer(); d.items.add(f);
      const t = document.querySelector(${JSON.stringify(sel)}), r = t.getBoundingClientRect(); for (const n of ["dragenter", "dragover", "drop"]) t.dispatchEvent(new DragEvent(n, { bubbles: true, cancelable: true, dataTransfer: d, clientX: r.left + r.width / 2, clientY: r.top + Math.min(200, r.height / 2) })); return f.size; })()`);
    try {
      for (const [type, sel] of [["whiteboard", "#stage"], ["doc", ".doc-editor"], ["slides", "#stage"]]) {
        const a = await J.call("/api/artifacts", { type, title: `Harbour ${type}` });
        if (type === "slides") await J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: [{ op: "slide.add", id: "one", layout: "title", text: { title: "Harbour", subtitle: "Spring" } }] });
        J.mark(type);
        await J.open(a.url);
        await J.until(`!document.body.classList.contains("opening") && !!document.querySelector(${JSON.stringify(sel)})`, `${type} is open`, 15000);
        assert.ok(await drop(sel) > 4.5 * 1024 * 1024, "the photo is over the limit");
        await J.toast(/“harbour\.png” was \d+ MB and went in at [\d.]+ MB: the hosted site takes files of up to 4 MB/, `${type}: it says what was done to it`, 15000);
        await J.server(() => J.call(`/api/artifacts/${a.id}/files`), (l) => (l.files || l).some((f) => /assets\/.*\.jpg$/.test(f.path || f)), `${type}: the picture is kept, as a JPEG`);
        assert.ok(await J.run(`Math.max(...window.__sent) < 4.5 * 1024 * 1024`), `${type}: nothing over the limit was sent`);
        await J.wait(1500);      // (its place on the page is saved too: a page left before that asks first)
      }
    } finally { off(); await J.b.send("Fetch.disable", {}, J.S); }
  });
});
