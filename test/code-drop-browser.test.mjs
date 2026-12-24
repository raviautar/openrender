// A file dropped on a code render: around the render, a render of its own and the page stays (one line says where it
// went); on the render itself, when its own code doesn't take it, he is asked whether to keep it; a render that takes
// drops itself gets them, and nothing is said. A real Chrome, real mouse and file drops (test/journey-kit.mjs).
import { test } from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { journey, skip } from "./journey-kit.mjs";

const PAGE = `<!doctype html><html><body><h1>Opening hours</h1><p>We open at <b>7</b> every morning.</p></body></html>\n`;
const TAKES = `<!doctype html><html><body><h1>Drop a list here</h1>
<script>addEventListener("dragover", (e) => e.preventDefault()); addEventListener("drop", (e) => { e.preventDefault(); document.body.dataset.got = e.dataTransfer.files[0].name; });</script></body></html>\n`;

test("a file dropped on a code render is kept as a render of its own, the render stays open", { skip, timeout: 120000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-code-drop-")));      // (Chrome reads the dropped file by this path)
  try {
    const word = path.join(dir, "rota.md"); fs.writeFileSync(word, "# Oven rota\n\nThe early shift lights the oven.\n");
    await journey(async (J) => {
      const make = async (title, text) => {
        const a = await J.call("/api/artifacts", { type: "code", kind: "html", title });
        const now = await J.call(`/api/artifacts/${a.id}/code`);
        await J.call(`/api/artifacts/${a.id}/code`, { text, base: now.hash }, "PUT");
        return a;
      };
      const titles = async () => { const r = await J.call("/api/artifacts"); return (Array.isArray(r) ? r : r.artifacts).map((x) => x.title); };
      const drop = async (p, [x, y]) => { const data = { items: [], files: [p], dragOperationsMask: 1 }; for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y, data }, J.S); };
      // a file dropped inside the render's own frame (its own page, in its own process)
      const dropInFrame = async (id, name, body) => {
        const { targetInfos } = await J.b.send("Target.getTargets");
        let out = null;
        for (const t of targetInfos.filter((x) => x.type === "iframe" && x.url.includes(`/a/${id}/run`))) {
          const { sessionId } = await J.b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true });
          const r = await J.b.send("Runtime.evaluate", { returnByValue: true, expression: `(() => {
            const dt = new DataTransfer(); dt.items.add(new File([${JSON.stringify(body)}], ${JSON.stringify(name)}, { type: "text/csv" }));
            const t = document.elementFromPoint(innerWidth / 2, 40) || document.body;
            for (const type of ["dragenter", "dragover", "drop"]) t.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
            return document.body.dataset.got || "";
          })()` }, sessionId);
          await J.b.send("Target.detachFromTarget", { sessionId }).catch(() => {});
          out = r.result?.value ?? out;
        }
        if (out == null) throw new Error("the render's frame is there");
        return out;
      };
      const ready = `!!document.querySelector(".cv-frame iframe, iframe") && !document.querySelector(".toast")`;

      const a = await make("Opening hours", PAGE);
      await J.open(a.url);
      await J.until(ready, "the render is shown");
      const url = await J.run("location.pathname");

      // on the bar above the render: a doc of its own, and the render stays open
      const bar = await J.run(`(() => { const r = document.querySelector("#more-btn").getBoundingClientRect(); return [r.right + 200, r.top + r.height / 2]; })()`);
      await drop(word, bar);
      await J.toast(/rota\.md is a doc of its own now, in your files/, "a line says the file is a doc of its own now");
      await J.server(titles, (l) => l.some((t) => /rota/i.test(t)), "the doc is made");
      if ((await J.run("location.pathname")) !== url) throw new Error("the render stays open");

      // on the render, which doesn't take files: asked, and kept on his word
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      await dropInFrame(a.id, "crust-counts.csv", "Day,Loaves\nMon,12\nTue,15\n");
      await J.toast(/The render doesn't take “crust-counts\.csv”/, "the page says the render didn't take it");
      if ((await titles()).some((t) => /crust-counts/.test(t))) throw new Error("nothing is made before he says so");
      await J.toastAction(/doesn't take/, "Keep it as a render");
      await J.server(titles, (l) => l.some((t) => /crust-counts/.test(t)), "kept as a render of its own");
      if ((await J.run("location.pathname")) !== url) throw new Error("the render stays open after keeping it");

      // a render that takes drops itself: it gets the file, and nothing is said
      const b = await make("Drop zone", TAKES);
      await J.open(b.url);
      await J.until(ready, "the second render is shown");
      await J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      const got = await dropInFrame(b.id, "flour-list.csv", "Item,Kg\nRye,5\n");
      if (got !== "flour-list.csv") throw new Error(`the render's own drop got the file: ${got}`);
      await J.wait(800);
      const said = await J.toasts();
      if (said.some((t) => /doesn't take/.test(t))) throw new Error(`nothing is said when the render took it: ${said}`);
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
