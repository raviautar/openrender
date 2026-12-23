// A failed assert on an element of the fake DOM prints it, links and all. On 22 Dec one such print took over 100 GB in
// under a minute: every node led back to the whole document. The print runs in a child that is stopped at 1 GB or 20 s,
// so a fault here can't take the machine down with it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const CHILD = `
import assert from "node:assert/strict";
import { makeWindow } from ${JSON.stringify(new URL("./fake-dom.mjs", import.meta.url).href)};
const rows = Array.from({ length: 40 }, (_, i) => "<tr><td class=\\"note\\">Row " + i + "</td><td><b>" + i * 10 + "</b></td></tr>").join("");
const dom = makeWindow({ html: "<main><h1>Sales</h1><section class=\\"tiles\\"><p class=\\"note\\">Highest: West</p></section><table><tbody>" + rows + "</tbody></table></main>" });
const t0 = Date.now();
try { assert.equal(dom.document.querySelector(".note"), null); console.log("{}"); } catch (e) { console.log(JSON.stringify({ ms: Date.now() - t0, length: e.message.length })); }
`;

test("a failed assert on a fake DOM element prints it short, in little time and memory", { timeout: 30000 }, async () => {
  const child = spawn(process.execPath, ["--max-old-space-size=512", "--input-type=module", "-e", CHILD], { cwd: fileURLToPath(new URL(".", import.meta.url)) });
  let out = "", peak = 0, stopped = null;
  child.stdout.on("data", (d) => (out += d));
  const t0 = Date.now();
  const watch = setInterval(() => {
    let kb = 0;
    try { kb = Number(execFileSync("ps", ["-o", "rss=", "-p", String(child.pid)]).toString().trim()) || 0; } catch {}
    peak = Math.max(peak, kb);
    if (kb > 1024 * 1024 || Date.now() - t0 > 20000) { stopped = kb > 1024 * 1024 ? `${kb >> 10} MB` : "20 s"; child.kill("SIGKILL"); }
  }, 100);
  await new Promise((r) => child.on("exit", r));
  clearInterval(watch);
  assert.equal(stopped, null, `the print was stopped at ${stopped}`);
  const r = JSON.parse(out.trim());
  assert.ok(r.ms != null, "the assert should have failed: no element found");
  assert.ok(r.ms < 2000 && r.length < 200000, JSON.stringify({ ...r, peakMB: peak >> 10 }));
});
