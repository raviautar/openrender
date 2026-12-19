// Test helpers: a throwaway data folder and a small pulled canvas, and a server on a free port.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createApp } from "../lib/http.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function tempDirs() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "openrender-test-"));
  const dataDir = path.join(base, "data");
  const canvasesDir = path.join(base, "canvases");
  const pulled = path.join(canvasesDir, "demo");
  fs.mkdirSync(path.join(pulled, "project"), { recursive: true });
  fs.mkdirSync(path.join(pulled, "assets"), { recursive: true });
  fs.writeFileSync(path.join(pulled, "project", "canvas.json"), JSON.stringify({
    title: "Demo canvas",
    pages: [{ id: "a", name: "First" }, { id: "b", name: "Second" }],
    boards: {
      "one.dc.html": { page: "a", x: 0, y: 0, w: 390, h: 844, title: "One", is_interactive: true },
      "two.dc.html": { page: "b", x: 0, y: 0, w: 390, h: 844, title: "Two" },
    },
    order: ["one.dc.html", "two.dc.html"],
    notes: {
      n1: { page: "a", x: 0, y: 900, w: 240, text: "A note", fill: "blue" },
      t1: { kind: "title1", page: "a", x: 0, y: -120, text: "Title" },
      a1: { kind: "arrow", page: "a", x: 400, y: 400, x2: 500, y2: 400 },
    },
  }));
  fs.writeFileSync(path.join(pulled, "project", "one.dc.html"), "<!doctype html><script src=\"./support.js\"></script><x-dc>One</x-dc>");
  fs.writeFileSync(path.join(pulled, "project", "two.dc.html"), "<!doctype html><x-dc>Two</x-dc>");
  fs.writeFileSync(path.join(pulled, "assets", "abc123.png"), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(path.join(pulled, "source.json"), JSON.stringify({ url: "https://example.invalid/demo", version: "7", pulledAt: "2026-12-02T14:40:23+01:00" }));
  return { base, dataDir, canvasesDir, cleanup: () => fs.rmSync(base, { recursive: true, force: true }) };
}

export async function startServer(opts = {}) {
  const dirs = tempDirs();
  const app = createApp({ root: ROOT, dataDir: dirs.dataDir, canvasesDir: dirs.canvasesDir, ...opts });
  await new Promise((resolve) => app.server.listen(0, "127.0.0.1", resolve));
  const url = `http://127.0.0.1:${app.server.address().port}`;
  return {
    ...dirs, app, url,
    async stop() { await app.close(); dirs.cleanup(); },
  };
}

// Read Server-Sent Events until `until(events)` is true or the time runs out.
export async function collectEvents(url, until, ms = 3000) {
  const ctrl = new AbortController();
  const res = await fetch(url + "/api/events", { signal: ctrl.signal });
  const reader = res.body.getReader();
  const events = [];
  let buf = "";
  const timer = setTimeout(() => ctrl.abort(), ms);
  const ready = (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += Buffer.from(value).toString("utf8");
        let i;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const data = block.split("\n").filter((l) => l.startsWith("data: ")).map((l) => l.slice(6)).join("\n");
          if (data) events.push(JSON.parse(data));
          if (until(events)) { ctrl.abort(); return events; }
        }
      }
    } catch { /* aborted */ }
    return events;
  })();
  return { events: ready.finally(() => clearTimeout(timer)) };
}

// Make the last version of a doc or a sheet look older than a minute, so the next edit starts a new version.
// history is "doc/.history" for a doc, ".sheet-history" for a sheet.
export function ageLastVersion(dataDir, id, history, ms = 2 * 60 * 1000) {
  const file = path.join(dataDir, "artifacts", id, history, "index.json");
  const index = JSON.parse(fs.readFileSync(file, "utf8"));
  index[index.length - 1].startedAt = index[index.length - 1].at = new Date(Date.now() - ms).toISOString();
  fs.writeFileSync(file, JSON.stringify(index));
}
