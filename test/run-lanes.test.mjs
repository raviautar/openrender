// The suite's runner (test/run.mjs): the files that start browsers run one at a time, the others beside them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ONE_AT_A_TIME, lanes, withJourneys } from "./run.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const files = fs.readdirSync(HERE).filter((f) => f.endsWith(".test.mjs"));

test("every file in the browsers' lane is there, once", () => {
  for (const f of ONE_AT_A_TIME) assert.ok(files.includes(f), `${f} is not in test/`);
  assert.equal(new Set(ONE_AT_A_TIME).size, ONE_AT_A_TIME.length);
});

test("a test file that starts a browser of its own runs in the browsers' lane", () => {
  const own = files.filter((f) => /\bopenCdp\(|from "\.\/journey-kit\.mjs"/.test(fs.readFileSync(path.join(HERE, f), "utf8")));       // the journeys start theirs in test/journey-kit.mjs
  assert.ok(own.length > 3);
  assert.deepEqual(own.filter((f) => !ONE_AT_A_TIME.includes(f)), []);
});

test("the whole suite leaves the journeys out unless JOURNEYS=1, and they run one at a time when they do", () => {
  const all = ["test/api.test.mjs", "test/journey-doc.test.mjs", "test/journey-sheet.test.mjs"];
  assert.deepEqual(withJourneys(all, {}), ["test/api.test.mjs"]);
  assert.deepEqual(withJourneys(all, { JOURNEYS: "1" }), all);
  const journeys = files.filter((f) => f.startsWith("journey-"));
  assert.ok(journeys.length >= 8);
  assert.deepEqual(journeys.filter((f) => !ONE_AT_A_TIME.includes(f)), []);
});

test("the files named are split into the two lanes, none lost, the browsers' lane longest first", () => {
  const named = ["test/api.test.mjs", "test/slides.test.mjs", "test/look.test.mjs", "test/tweaks.test.mjs"];
  const [heavy, rest] = lanes(named);
  assert.deepEqual(heavy, ["test/look.test.mjs", "test/slides.test.mjs"]);
  assert.deepEqual(rest, ["test/api.test.mjs", "test/tweaks.test.mjs"]);
});

test("a run has a temporary folder of its own, for the tests and their browsers, and it goes at the end, also after a failure", async () => {
  const { spawnSync } = await import("node:child_process");
  const os = await import("node:os");
  const report = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "or-run-report-")), "where.json");
  try {
    for (const fail of ["0", "1"]) {
      const r = spawnSync(process.execPath, [path.join(HERE, "run.mjs"), path.join(HERE, "fixtures", "run-tmp.mjs")], { env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== "NODE_TEST_CONTEXT")), RUN_TMP_REPORT: report, RUN_TMP_FAIL: fail }, encoding: "utf8" });
      assert.equal(r.status, Number(fail), r.stdout + r.stderr);
      const was = JSON.parse(fs.readFileSync(report, "utf8"));
      assert.match(path.basename(was.tmp), /^openrender-run-/);
      assert.equal(was.chrome, was.tmp, "the browsers' temporary folders go there too");
      assert.ok(was.left.startsWith(was.tmp + path.sep));
      assert.equal(fs.existsSync(was.tmp), false, `gone after a run that ${fail === "1" ? "failed" : "passed"}`);
    }
  } finally { fs.rmSync(path.dirname(report), { recursive: true, force: true }); }
});
