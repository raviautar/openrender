// The suite's runner (test/run.mjs): the files that start browsers run one at a time, the others beside them.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ONE_AT_A_TIME, lanes } from "./run.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const files = fs.readdirSync(HERE).filter((f) => f.endsWith(".test.mjs"));

test("every file in the browsers' lane is there, once", () => {
  for (const f of ONE_AT_A_TIME) assert.ok(files.includes(f), `${f} is not in test/`);
  assert.equal(new Set(ONE_AT_A_TIME).size, ONE_AT_A_TIME.length);
});

test("a test file that starts a browser of its own runs in the browsers' lane", () => {
  const own = files.filter((f) => /\bopenCdp\(/.test(fs.readFileSync(path.join(HERE, f), "utf8")));
  assert.ok(own.length > 3);
  assert.deepEqual(own.filter((f) => !ONE_AT_A_TIME.includes(f)), []);
});

test("the files named are split into the two lanes, none lost, the browsers' lane longest first", () => {
  const named = ["test/api.test.mjs", "test/slides.test.mjs", "test/look.test.mjs", "test/tweaks.test.mjs"];
  const [heavy, rest] = lanes(named);
  assert.deepEqual(heavy, ["test/look.test.mjs", "test/slides.test.mjs"]);
  assert.deepEqual(rest, ["test/api.test.mjs", "test/tweaks.test.mjs"]);
});
