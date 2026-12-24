// Every order of every pair in test/sheet-merge-orders.test.mjs (what FULL=1 runs there, about an hour in one process),
// split by the person's write into 22 parts that run three at a time at low priority (nice 10), so they can run beside
// anything else: no browser in them. Not part of npm test, nor of the run before a release (that one takes one order a
// pair); run it by itself:
//   node test/sheet-merge-orders-full.mjs [parts at once, 3] [regexp of the person's writes, all]
// One line a part as it ends, then every fault, and exit 1 when there is one.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.dirname(here);
const file = path.join(here, "sheet-merge-orders.test.mjs");
// the person's writes, as the test lists them
const PERSON = JSON.parse(/const PERSON = (\[[^\]]*\]);/.exec(fs.readFileSync(file, "utf8"))[1]);
const atOnce = Math.max(1, Number(process.argv[2]) || 3), pick = process.argv[3] ? new RegExp(process.argv[3]) : null;
const parts = PERSON.filter((w) => !pick || pick.test(w));

function part(w) {
  return new Promise((done) => {
    const t0 = Date.now(), out = [];
    const p = spawn("nice", ["-n", "10", process.execPath, "--test", "--test-reporter=spec", file], {
      cwd: root, env: { ...process.env, ONLY: `^${w} / `, ALL: "1", OPENRENDER_FSYNC: "0" }, stdio: ["ignore", "pipe", "pipe"],
    });
    p.stdout.on("data", (b) => out.push(b));
    p.stderr.on("data", (b) => out.push(b));
    p.on("close", (code) => {
      const text = Buffer.concat(out).toString();
      done({ w, code, s: Math.round((Date.now() - t0) / 1000), text });
    });
  });
}

const results = [], queue = [...parts];
const t0 = Date.now();
await Promise.all(Array.from({ length: Math.min(atOnce, queue.length) }, async () => {
  for (let w; (w = queue.shift()); ) {
    const r = await part(w);
    results.push(r);
    console.log(`${r.code === 0 ? "ok " : "BAD"} ${w.padEnd(9)} ${String(r.s).padStart(4)} s`);
  }
}));
const bad = results.filter((r) => r.code !== 0);
for (const r of bad) console.log(`\n---- ${r.w}\n${r.text.split("\n").filter((l) => /^\s*(✖|AssertionError|\+|-|\d+x |\w+ \/ )/.test(l)).slice(0, 60).join("\n")}`);
console.log(`\n${parts.length} parts, ${parts.length - bad.length} ok, ${bad.length} with faults, in ${Math.round((Date.now() - t0) / 1000)} s`);
process.exit(bad.length ? 1 : 0);
