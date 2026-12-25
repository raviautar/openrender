// The thread of a 3D part (viewer/part-worker.js) run in Node with the libraries it has in the page: const P = await
// partThread(code) → {params, make(values), look(a, b), out(as)}, each answering with what the thread says.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { transform } from "../lib/vendor/sucrase.mjs";
import { ROOT } from "./helpers.mjs";

if (!isMainThread && workerData?.part) {
  const file = (f) => path.join(ROOT, "viewer", f), run = (f) => vm.runInThisContext(fs.readFileSync(file(f), "utf8"), { filename: f });
  // the library looks whether it runs in a browser's worker or in Node: here it is to do as in the page
  Object.assign(globalThis, { self: globalThis, process: undefined, importScripts() {}, location: { href: "http://127.0.0.1/part-worker.js" }, WorkerGlobalScope: Object });
  globalThis.fetch = async () => new Response(zlib.brotliDecompressSync(fs.readFileSync(file("vendor/cad/opencascade.wasm.br"))), { headers: { "content-type": "application/wasm" } });
  globalThis.postMessage = async (m) => parentPort.postMessage(m.blob ? { ...m, blob: Buffer.from(await m.blob.arrayBuffer()), kind: m.blob.type } : m);
  for (const f of ["vendor/cad/replicad.js", "vendor/cad/opencascade.js", "vendor/cad/lettering.js", "part-worker.js"]) run(f);
  parentPort.on("message", (data) => globalThis.onmessage({ data }));
}

export async function partThread(code, { ms = 60000 } = {}) {
  const w = new Worker(new URL(import.meta.url), { workerData: { part: true } }), wait = [];
  w.on("message", (m) => wait.shift()?.(m.blob ? { ...m, blob: Buffer.from(m.blob) } : m));
  const say = (m) => new Promise((ok, no) => { const t = setTimeout(() => no(new Error(`no answer to ${m.type}`)), ms); wait.push((r) => { clearTimeout(t); ok(r); }); w.postMessage(m); });
  const first = await say({ type: "start", wasm: "", js: transform(code, { transforms: ["jsx", "imports"], production: true, jsxRuntime: "automatic", filePath: "part.js" }).code, file: "part.js" });
  let n = 0;
  return { first, params: first.params, make: (values = {}) => say({ type: "make", n: ++n, values }), look: (a, b) => say({ type: "look", n, a, b }), out: (as) => say({ type: "out", n, as }), close: () => w.terminate() };
}

// What of a mesh isn't closed: the edges that don't have a triangle on either side, going the other way.
export function openEdges(tri) {
  const at = new Map();
  for (let i = 0; i < tri.length; i += 3) for (const [p, q] of [[0, 1], [1, 2], [2, 0]]) { const a = tri[i + p], b = tri[i + q], k = a < b ? `${a},${b}` : `${b},${a}`; at.set(k, (at.get(k) || 0) + (a < b ? 1 : -1)); }
  return [...at].filter(([, n]) => n !== 0).map(([k]) => k.split(",").map(Number));
}
