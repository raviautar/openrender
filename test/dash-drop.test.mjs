// A file dropped on a dashboard, on its page (the frame) or on the bars around it: the browser never opens it in place of
// the dashboard. A CSV is added as a source; a picture or a Word file becomes a render of its own and the dashboard stays
// open; a PDF says why it can't come in. Always one line. (viewer/dash.js, viewer/dash-runtime.js, keepAside in
// viewer/design-files.js.) Made-up words.
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { useServer, openPage, closePages, sleep, until, api } from "./dash-page-dom.mjs";

let S;
before(async () => { S = await startServer({ watch: false, browser: null }); useServer(S); });
afterEach(closePages);
after(() => { S.stop(); setTimeout(() => process.exit(), 50); });

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const dropEvent = (files) => { const e = { dataTransfer: { types: ["Files"], files, dropEffect: "" }, defaultPrevented: false, preventDefault() { e.defaultPrevented = true; } }; return e; };

async function page() {
  const a = await api("POST", "/api/artifacts", { type: "data", title: "Weekend" });
  await api("POST", `/api/artifacts/${a.id}/dash/write`, { writes: [{ op: "set", path: "files/index.html", data: { text: '<h1 id="t">Weekend</h1>\n<p id="n">24 people</p>\n' } }], as: "agent", name: "Writer" });
  const p = await openPage({ a });
  await p.settled();
  return { a, p };
}

test("dropped on the dashboard's page: the frame stops the browser opening the file and hands it to the app page", async () => {
  const { p } = await page();
  const w = p.st.frame.el.frame, sent = [];
  w.win.parent.postMessage = (m) => sent.push(m);
  const file = new File([PNG], "photo.png", { type: "image/png" });
  const over = dropEvent([file]);
  w.win.fire("dragover", over);
  assert.ok(over.defaultPrevented, "a drop is allowed here, so the browser doesn't take it");
  const e = dropEvent([file]);
  w.win.fire("drop", e);
  assert.ok(e.defaultPrevented, "the browser doesn't open the file");
  const m = sent.find((x) => x.t === "drop");
  assert.ok(m, "the app page is told");
  assert.equal(m.files[0], file);
});

test("a picture, a PDF and a CSV dropped on a dashboard: nothing leaves it, one line each", async () => {
  const { a, p } = await page();
  const fw = p.st.frame.el.contentWindow, before = String(globalThis.location.href);
  const drop = async (file, said) => {
    p.all(".toast").forEach((t) => t.remove());
    const made = (await api("GET", "/api/artifacts")).length;
    p.fire("message", { source: fw, data: { oa: "dash", t: "drop", files: [file] } });
    // the frame's word alone adds nothing (the dashboard's own code could say it): one line asks first
    const ask = await until(() => p.all(".toast").find((t) => /^Dropped on the dashboard: “/.test(t.textContent)), "the line that asks");
    await sleep(50);
    assert.equal((await api("GET", "/api/artifacts")).length, made, "nothing made before he says so");
    ask.querySelector("button").click();
    await until(() => p.toasts().some((t) => said.test(t)), String(said));
  };
  await drop(new File([PNG], "photo.png", { type: "image/png" }), /^photo\.png is a design of its own now, in your files/);
  assert.ok(p.all(".toast")[0].querySelector("button"), "with a way there: Open");
  await drop(new File(["%PDF-1.4\n"], "invoice.pdf", { type: "application/pdf" }), /^invoice\.pdf isn't brought in: a PDF can't be read yet/);
  await drop(new File(["Name,Amount\nRent,100\nFood,30\n"], "costs.csv", { type: "text/csv" }), /^File added/);
  const d = await api("GET", `/api/artifacts/${a.id}/dash`);
  assert.equal(d.datasets.costs?.source?.kind, "file", "the CSV is a source of the dashboard");
  assert.equal(String(globalThis.location.href), before, "still on the dashboard");
  // on the bars around it: the same, and the browser doesn't take it either
  const e = dropEvent([new File([PNG], "photo2.png", { type: "image/png" })]);
  p.all(".toast").forEach((t) => t.remove());
  for (const f of p.doc._listeners.get("drop") || []) f(e);
  assert.ok(e.defaultPrevented);
  await until(() => p.toasts().some((t) => /^photo2\.png is a design of its own now/.test(t)), "photo2");
});
