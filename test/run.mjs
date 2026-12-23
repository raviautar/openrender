#!/usr/bin/env node
// The test suite, or the files named, run so the machine stays usable while it runs: `npm test`, or
// `node test/run.mjs test/look.test.mjs test/api.test.mjs`.
//
// Every test file runs in a node process of its own, as with `node --test`; what made a run heavy was the browsers. A
// file in ONE_AT_A_TIME starts browsers (Chrome for pictures, exports and its own page tests), and several of them at once
// brought a Mac to a load of 60 and more. So they run one after the other in one lane, and the other files run beside
// them, LIGHT_LANES at a time. Everything runs at a lower priority (nice 10), so whatever else the machine does comes
// first. A file whose tests start browsers belongs in ONE_AT_A_TIME.
//
// --light=<n>: how many of the other files run at once (default 3).
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// The files that start browsers, the longest first, so the lane ends about when the others do. (A file run on its own,
// with the browsers it started counted: test/run-lanes.test.mjs checks that one that starts its own is here.)
export const ONE_AT_A_TIME = [
  "look.test.mjs", "exports-out.test.mjs", "host-export.test.mjs", "keys-design.test.mjs", "agent-docs.test.mjs",
  "canvas-buttons-browser.test.mjs", "slides.test.mjs", "slide-buttons-browser.test.mjs", "page-head.test.mjs",
  "cdp.test.mjs", "sheet-buttons-browser.test.mjs", "doc-buttons-browser.test.mjs", "page-file.test.mjs",
  "dash-buttons-browser.test.mjs", "agent-sheets.test.mjs", "design-files.test.mjs", "host-agent.test.mjs",
  "search.test.mjs", "doc-keys-browser.test.mjs", "zoom-still.test.mjs", "pptx-read.test.mjs",
  "pptx-lists-charts.test.mjs", "home-room-browser.test.mjs", "agent-turn.test.mjs", "doc-out.test.mjs", "doc-frame.test.mjs", "menu-rows-browser.test.mjs", "broken-panel-browser.test.mjs", "board-away-browser.test.mjs", "thumbs-warm-browser.test.mjs", "versions-agent-browser.test.mjs", "keys-a11y-browser.test.mjs", "first-board-fit-browser.test.mjs", "agent-answer-browser.test.mjs",
];
const LIGHT_LANES = 3;

// [files in the browsers' lane, the other files], from the files named (all of test/*.test.mjs when none are).
export function lanes(files) {
  const one = new Set(ONE_AT_A_TIME);
  const order = new Map(ONE_AT_A_TIME.map((f, i) => [f, i]));
  const heavy = files.filter((f) => one.has(path.basename(f))).sort((a, b) => order.get(path.basename(a)) - order.get(path.basename(b)));
  return [heavy, files.filter((f) => !one.has(path.basename(f)))];
}

function lane(files, concurrency) {
  if (!files.length) return Promise.resolve({ code: 0, tail: "" });
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--test", `--test-concurrency=${concurrency}`, "--test-reporter=spec", ...files], { stdio: ["ignore", "pipe", "inherit"] });
    let tail = "";
    child.stdout.on("data", (d) => { process.stdout.write(d); tail = (tail + d).slice(-2000); });
    child.on("close", (code, signal) => done({ code: code ?? (signal ? 1 : 0), tail }));
  });
}

// What a lane's summary says: "ℹ pass 12" and the like.
const count = (tail, what) => Number(tail.match(new RegExp(`ℹ ${what} (\\d+)`))?.[1] || 0);

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const light = Number(args.find((a) => a.startsWith("--light="))?.slice(8)) || LIGHT_LANES;
  let files = args.filter((a) => !a.startsWith("--"));
  if (!files.length) files = fs.readdirSync(HERE).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join("test", f));
  try { os.setPriority(0, Math.max(os.getPriority(0), 10)); } catch {}
  const started = Date.now();
  const [heavy, rest] = lanes(files);
  const results = await Promise.all([lane(heavy, 1), lane(rest, light)]);
  const sum = (what) => results.reduce((n, r) => n + count(r.tail, what), 0);
  const failed = results.some((r) => r.code !== 0);
  console.log(`\n${files.length} files (${heavy.length} that start browsers, one at a time): ${sum("tests")} tests, ${sum("pass")} passed, ${sum("fail")} failed, ${sum("cancelled")} cancelled, in ${Math.round((Date.now() - started) / 1000)} s`);
  process.exitCode = failed ? 1 : 0;
}
