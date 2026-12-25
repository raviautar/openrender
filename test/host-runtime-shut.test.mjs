// What a render may ask of the computer it runs on (Claude, tool servers, saved data and files: lib/runtime.mjs) is for the
// app on somebody's own computer. On the hosted site the server is everybody's: it asks nobody's Claude, starts no program
// and calls no address a person typed in. The database is the in-memory stand-in.
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { hosted } from "./fake-supabase.mjs";

test("hosted: a render's Claude, tool servers, storage and files are refused, and no address is called", async (t) => {
  let called = 0; const srv = http.createServer((q, r) => { called++; r.end("{}"); });
  await new Promise((go) => srv.listen(0, "127.0.0.1", go)); t.after(() => srv.close());
  const w = hosted(t), ann = w.person("ann"), address = `http://127.0.0.1:${srv.address().port}/mcp`;
  for (const type of ["data", "design"]) {
    const id = await ann.make(type, "Plan");
    for (const [method, path, body] of [
      ["GET", ""], ["GET", "/tool-servers"], ["POST", "/tool-servers", { name: "notes", address }], ["POST", "/tool-servers", { name: "notes", address: "http://169.254.169.254/latest" }],
      ["DELETE", "/tool-servers", { name: "notes" }], ["GET", "/servers"], ["POST", "/ask", { what: "server", server: "notes" }], ["POST", "/allow", { ask: "x" }],
      ["POST", "/tools", { server: "notes" }], ["POST", "/call", { server: "notes", tool: "read", args: {} }], ["POST", "/claude", { prompt: "Hello" }],
      ["GET", "/storage?scope=personal&key=a"], ["PUT", "/storage", { scope: "shared", key: "a", value: "1" }], ["GET", "/files?scope=all"],
    ]) {
      const r = await ann.call(method, `/api/artifacts/${id}/runtime${path}`, body);
      assert.ok([403, 404].includes(r.status), `${type}: ${method} /runtime${path} answered ${r.status}`);
    }
  }
  assert.equal(called, 0, "nobody's address was called");
});
