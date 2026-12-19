// Compiles a React component on a thread of its own (lib/code.mjs starts it), so a text made to be slow holds up nothing
// but itself: the server stops the thread when it takes too long. It only translates text and never runs it.
//
// In: {id, text, language}. Out: {id, js} or {id, problem: {message, line?, col?}}.

import { parentPort } from "node:worker_threads";
import { transform, jsxTags } from "./vendor/sucrase.mjs";

function compile(text, language) {
  const run = (ts) => transform(text, {
    transforms: ts ? ["jsx", "typescript", "imports"] : ["jsx", "imports"], production: true, jsxRuntime: "automatic", filePath: `component.${language}`,
  }).code;
  let ts = language === "tsx";
  // A tag left open or closed by another: Sucrase lets some through and gives the end of the file for the rest.
  const tags = () => { const t = jsxTags(text, ts); if (t) throw Object.assign(new Error(t.message), { loc: { line: t.line } }); };
  try {
    let js;
    try { js = run(ts); } catch (e) {
      // Types in a .jsx file: people paste them. Read as TypeScript, the first complaint kept when that fails too.
      const first = () => { if (!e.loc || /JSX/.test(e.message)) tags(); throw e; };
      if (ts) first();
      try { js = run(true); ts = true; } catch { first(); }
    }
    tags();
    return { js };
  } catch (e) {
    const at = e?.loc || {};
    const said = String(e?.message || e).replace(/^Error transforming [^:]*:\s*/, "").replace(/\s*\(\d+:\d+\)\s*$/, "").trim();
    return { problem: { message: said || "This isn't valid JavaScript", ...(Number.isInteger(at.line) ? { line: at.line, ...(Number.isInteger(at.column) ? { col: at.column + 1 } : {}) } : {}) } };
  }
}

parentPort.on("message", ({ id, text, language }) => parentPort.postMessage({ id, ...compile(text, language) }));
