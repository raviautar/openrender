// OpenRender events: Server-Sent Events to every open page, and a watcher that turns edits made
// straight on disk (an agent writing files, say) into the same events. No dependencies.
//
// Events, one JSON object per message:
//   {type: "created", id}            {type: "deleted", id}            {type: "renamed", id, title}
//   {type: "changed", id, path}      path is the file inside the artifact ("" when unknown); a canvas edit
//                                    also gives rev, seq, the board files it wrote (files) and the editor (client)

import fs from "./files.mjs";
import path from "node:path";

export function createHub() {
  const clients = new Set();
  let seq = 0;

  // Through a reverse proxy too: no buffering, no transform, and the headers go out at once.
  function connect(req, res) {
    req.socket.setTimeout(0);
    req.socket.setNoDelay(true);
    req.socket.setKeepAlive(true);
    res.writeHead(200, {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-store, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    });
    res.flushHeaders();
    res.write("retry: 1500\n\n");
    res.write(`event: hello\ndata: {"type":"hello"}\n\n`);
    clients.add(res);
    const ping = setInterval(() => res.write(": ping\n\n"), 25000);
    const bye = () => { clearInterval(ping); clients.delete(res); };
    req.on("close", bye);
    res.on("error", bye);
  }

  function emit(evt) {
    const msg = `id: ${++seq}\ndata: ${JSON.stringify(evt)}\n\n`;
    for (const res of clients) { try { res.write(msg); } catch {} }
  }

  function close() {
    for (const res of clients) { try { res.end(); res.socket?.destroy(); } catch {} }
    clients.clear();
  }

  return { connect, emit, close, get size() { return clients.size; } };
}

// Watch a folder of artifacts (<dir>/<id>/...) and report changes after `ms` of quiet per file.
// `skip(id, rel)` says a change was made by the store itself (already announced by the API).
export function watchArtifacts(dir, { emit, skip = () => false, onOwnChange = () => {}, ms = 100 }) {
  const pending = new Map();
  let watcher;
  try {
    watcher = fs.watch(dir, { recursive: true }, (_event, name) => {
      if (!name) return;
      const parts = String(name).split(path.sep);
      const id = parts[0];
      const rel = parts.slice(1).join("/");
      if (!id || parts.some((p) => p.startsWith("."))) return;   // temp files of atomic writes, editor swaps
      if (/(~|\.swp|\.tmp)$/.test(rel)) return;
      const key = id + "\0" + rel;
      clearTimeout(pending.get(key));
      pending.set(key, setTimeout(() => {
        pending.delete(key);
        const full = path.join(dir, id, rel);
        let isFile = false;
        try { isFile = fs.statSync(full).isFile(); } catch {}
        // A folder or a file that is gone: only worth telling when the store did not just do it.
        if (rel && isFile) {
          if (skip(id, rel)) return;
        } else if (skip(id, rel) || skip(id, "")) return;
        if (rel && isFile && rel !== "artifact.json") onOwnChange(id, rel);
        emit({ type: "changed", id, path: rel });
      }, ms));
    });
    watcher.on("error", () => {});
  } catch {
    return { close() {} };
  }
  return {
    close() {
      for (const t of pending.values()) clearTimeout(t);
      pending.clear();
      watcher.close();
    },
  };
}
