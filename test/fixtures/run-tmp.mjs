// For run-lanes.test.mjs: a test file that leaves things in its temporary folder, as tests and their browsers do, and
// says where that folder was. RUN_TMP_FAIL=1 makes it fail; RUN_TMP_HANG=1 makes it wait until it is stopped.
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

test("leaves a folder behind", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "or-left-"));
  fs.writeFileSync(path.join(d, "profile"), "x");
  fs.writeFileSync(process.env.RUN_TMP_REPORT, JSON.stringify({ tmp: os.tmpdir(), chrome: process.env.MAC_CHROMIUM_TMPDIR, left: d }));
  if (process.env.RUN_TMP_FAIL === "1") throw new Error("failing on purpose");
  if (process.env.RUN_TMP_HANG === "1") return new Promise(() => { setInterval(() => {}, 1000); });
});
