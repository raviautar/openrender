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
// Each run has a temporary folder of its own: every test process gets it as TMPDIR, and the Chromes they start as theirs
// too (MAC_CHROMIUM_TMPDIR, what Chrome on a Mac reads), so the folders tests and their browsers make go with it when the
// run ends, also when a test fails or the run is stopped. (They used to stay, thousands a day.)
//
// --light=<n>: how many of the other files run at once (default 3).
//
// The journeys (journey-*.test.mjs) run only with JOURNEYS=1 or when named, in the browsers' lane like any file that
// starts a browser, and test/journey-kit.mjs keeps them one at a time even when run beside each other.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// The files that start browsers, the longest first, so the lane ends about when the others do. (A file run on its own,
// with the browsers it started counted: test/run-lanes.test.mjs checks that one that starts its own is here.)
export const ONE_AT_A_TIME = [
  "link-drop-browser.test.mjs", "files-dropped-browser.test.mjs", "undo-inside-browser.test.mjs", "same-part-browser.test.mjs",
  "code-empty-browser.test.mjs", "part-browser.test.mjs", "motion-record-browser.test.mjs", "motion-films.test.mjs", "motion-music-browser.test.mjs", "motion-captions-browser.test.mjs", "design-habits-browser.test.mjs", "canvas-gone-browser.test.mjs", "comment-adopt-browser.test.mjs", "agent-away-browser.test.mjs", "made-from-board-browser.test.mjs", "hosted-board-written-browser.test.mjs",
  "versions-compare-browser.test.mjs", "versions-bar-browser.test.mjs", "doc-by-hand-browser.test.mjs", "doc-lists-totals-browser.test.mjs", "doc-together-browser.test.mjs", "doc-tab-undo-browser.test.mjs", "doc-put-back-browser.test.mjs", "doc-split-twice-browser.test.mjs",
  "comment-reply-at-once-browser.test.mjs",
  "design-heading-dblclick-browser.test.mjs",
  "render-links-browser.test.mjs",
  "journey-sheet.test.mjs", "journey-dashboard.test.mjs", "journey-doc.test.mjs", "journey-slides.test.mjs", "journey-page.test.mjs", "journey-design.test.mjs", "journey-whiteboard.test.mjs", "journey-animation.test.mjs",
  "deck-numbers-browser.test.mjs",
  "doc-beside-browser.test.mjs",
  "import-many-browser.test.mjs", "tabs-browser.test.mjs", "note-kind-browser.test.mjs", "parts-late-browser.test.mjs", "comment-gone-browser.test.mjs", "comment-near-pin-browser.test.mjs", "board-press-browser.test.mjs", "board-caption-move-browser.test.mjs", "layers-move-browser.test.mjs", "rename-undo-browser.test.mjs", "phone-canvas-browser.test.mjs", "agent-card-comment-browser.test.mjs", "design-start-browser.test.mjs", "comment-offline-browser.test.mjs", "comment-thumb-browser.test.mjs", "agent-card-seen-browser.test.mjs",
  "look-doc-pages-browser.test.mjs", "look-phone-browser.test.mjs", "look.test.mjs", "exports-out.test.mjs", "host-export.test.mjs", "keys-design.test.mjs", "agent-docs.test.mjs",
  "canvas-buttons-browser.test.mjs", "slides.test.mjs", "slide-buttons-browser.test.mjs", "slides-habits-browser.test.mjs", "slides-drop-browser.test.mjs", "deck-back-browser.test.mjs", "phone-deck-browser.test.mjs", "page-head.test.mjs",
  "cdp.test.mjs", "sheet-buttons-browser.test.mjs", "doc-buttons-browser.test.mjs", "doc-viewing-browser.test.mjs", "doc-end-browser.test.mjs", "page-file.test.mjs",
  "dash-buttons-browser.test.mjs", "agent-sheets.test.mjs", "design-files.test.mjs", "host-agent.test.mjs",
  "search.test.mjs", "doc-keys-browser.test.mjs", "zoom-still.test.mjs", "pptx-read.test.mjs",
<<<<<<< HEAD
  "pptx-lists-charts.test.mjs", "home-room-browser.test.mjs", "agent-turn.test.mjs", "doc-out.test.mjs", "doc-frame.test.mjs", "menu-rows-browser.test.mjs", "broken-panel-browser.test.mjs", "board-away-browser.test.mjs", "thumbs-warm-browser.test.mjs", "versions-agent-browser.test.mjs", "keys-a11y-browser.test.mjs", "agent-answer-browser.test.mjs", "first-board-fit-browser.test.mjs", "comment-drag-browser.test.mjs", "wb-fit-browser.test.mjs", "home-many-browser.test.mjs", "home-keys-browser.test.mjs", "deck-follow-browser.test.mjs", "ask-agent-browser.test.mjs", "ask-picked-browser.test.mjs", "board-export-browser.test.mjs", "dash-picture-browser.test.mjs", "markdown-out-browser.test.mjs", "dash-picked-cell-browser.test.mjs", "render-icon-browser.test.mjs", "sheet-fix-browser.test.mjs", "sheet-trace-browser.test.mjs", "sheet-try-browser.test.mjs", "motion-frames-browser.test.mjs", "version-names-browser.test.mjs", "notices-browser.test.mjs", "deck-html-browser.test.mjs", "code-typed-browser.test.mjs", "motion-clock-browser.test.mjs", "code-version-browser.test.mjs", "storage-update-browser.test.mjs", "code-bar-browser.test.mjs", "code-batch-comments-browser.test.mjs", "storage-size-browser.test.mjs", "deck-title-font-browser.test.mjs", "motion-card-browser.test.mjs", "code-system-browser.test.mjs", "wb-system-browser.test.mjs", "doc-system-browser.test.mjs", "look-steps-browser.test.mjs", "look-url-browser.test.mjs", "design-first-open-browser.test.mjs", "code-anchor-browser.test.mjs", "dash-wide-browser.test.mjs", "doc-picture-browser.test.mjs", "doc-paste-html-browser.test.mjs", "phone-row-bars-browser.test.mjs", "doc-paste-space-browser.test.mjs", "dash-redo-enter-browser.test.mjs", "dash-undo-twice-browser.test.mjs", "ds-keys-browser.test.mjs", "code-drop-browser.test.mjs", "code-unsaved-browser.test.mjs", "server-newer-browser.test.mjs", "save-key-browser.test.mjs", "dash-kind-browser.test.mjs", "dash-arrange-browser.test.mjs", "sheet-back-browser.test.mjs", "sheet-selected-browser.test.mjs", "home-folder-undo-browser.test.mjs", "home-search-url-browser.test.mjs", "wb-paste-words-browser.test.mjs", "motion-copy-browser.test.mjs", "phone-search-browser.test.mjs", "sheet-chartchip-browser.test.mjs", "code-markdown-browser.test.mjs", "code-markdown-ask-browser.test.mjs", "gone-elsewhere-browser.test.mjs", "trash-empty-undo-browser.test.mjs",
=======
  "pptx-lists-charts.test.mjs", "home-room-browser.test.mjs", "agent-turn.test.mjs", "doc-out.test.mjs", "doc-frame.test.mjs", "menu-rows-browser.test.mjs", "broken-panel-browser.test.mjs", "board-away-browser.test.mjs", "thumbs-warm-browser.test.mjs", "versions-agent-browser.test.mjs", "keys-a11y-browser.test.mjs", "agent-answer-browser.test.mjs", "first-board-fit-browser.test.mjs", "comment-drag-browser.test.mjs", "wb-fit-browser.test.mjs", "home-many-browser.test.mjs", "home-keys-browser.test.mjs", "deck-follow-browser.test.mjs", "ask-agent-browser.test.mjs", "ask-picked-browser.test.mjs", "board-export-browser.test.mjs", "home-file-card-browser.test.mjs", "dash-picture-browser.test.mjs", "markdown-out-browser.test.mjs", "dash-picked-cell-browser.test.mjs", "render-icon-browser.test.mjs", "sheet-fix-browser.test.mjs", "sheet-trace-browser.test.mjs", "sheet-try-browser.test.mjs", "motion-frames-browser.test.mjs", "version-names-browser.test.mjs", "notices-browser.test.mjs", "deck-html-browser.test.mjs", "code-typed-browser.test.mjs", "motion-clock-browser.test.mjs", "code-version-browser.test.mjs", "storage-update-browser.test.mjs", "code-bar-browser.test.mjs", "code-batch-comments-browser.test.mjs", "storage-size-browser.test.mjs", "deck-title-font-browser.test.mjs", "motion-card-browser.test.mjs", "code-system-browser.test.mjs", "wb-system-browser.test.mjs", "doc-system-browser.test.mjs", "look-steps-browser.test.mjs", "look-url-browser.test.mjs", "design-first-open-browser.test.mjs", "code-anchor-browser.test.mjs", "dash-wide-browser.test.mjs", "doc-picture-browser.test.mjs", "doc-paste-html-browser.test.mjs", "phone-row-bars-browser.test.mjs", "doc-paste-space-browser.test.mjs", "dash-redo-enter-browser.test.mjs", "dash-undo-twice-browser.test.mjs", "ds-keys-browser.test.mjs", "code-drop-browser.test.mjs", "code-unsaved-browser.test.mjs", "server-newer-browser.test.mjs", "save-key-browser.test.mjs", "dash-kind-browser.test.mjs", "dash-arrange-browser.test.mjs", "sheet-back-browser.test.mjs", "sheet-selected-browser.test.mjs", "home-folder-undo-browser.test.mjs", "home-search-url-browser.test.mjs", "wb-paste-words-browser.test.mjs", "motion-copy-browser.test.mjs", "phone-search-browser.test.mjs", "sheet-chartchip-browser.test.mjs", "code-markdown-browser.test.mjs", "code-markdown-ask-browser.test.mjs", "gone-elsewhere-browser.test.mjs", "trash-empty-undo-browser.test.mjs",
>>>>>>> loop
];
const LIGHT_LANES = 3;

// A journey: test/journey-<kind>.test.mjs, a person's way through a whole kind in a real Chrome (test/journey-kit.mjs).
export const isJourney = (f) => /^journey-.*\.test\.mjs$/.test(path.basename(f));
// The whole suite's files: the journeys only with JOURNEYS=1
export const withJourneys = (files, env) => env.JOURNEYS === "1" ? files : files.filter((f) => !isJourney(f));

// [files in the browsers' lane, the other files], from the files named (all of test/*.test.mjs when none are).
export function lanes(files) {
  const one = new Set(ONE_AT_A_TIME);
  const order = new Map(ONE_AT_A_TIME.map((f, i) => [f, i]));
  const heavy = files.filter((f) => one.has(path.basename(f))).sort((a, b) => order.get(path.basename(a)) - order.get(path.basename(b)));
  return [heavy, files.filter((f) => !one.has(path.basename(f)))];
}

// The run's own temporary folder, and the environment that sends the tests' and their browsers' temporary files there.
// It names the run's process (run.pid), so a run that was killed outright (kill -9, a machine that slept through it)
// has its folder taken away by the next run.
export function runFolder(base = os.tmpdir()) {
  sweepRuns(base);
  const dir = fs.mkdtempSync(path.join(base, "openrender-run-"));
  fs.writeFileSync(path.join(dir, "run.pid"), String(process.pid));
  return { dir, env: { ...process.env, TMPDIR: dir, MAC_CHROMIUM_TMPDIR: dir }, remove: () => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
}
// The folders of runs whose process is gone; one from before run.pid once it is a day old.
export function sweepRuns(base = os.tmpdir(), alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === "EPERM"; } }) {
  let names = [];
  try { names = fs.readdirSync(base).filter((n) => n.startsWith("openrender-run-")); } catch {}
  for (const n of names) {
    const dir = path.join(base, n);
    let pid = 0, old = false;
    try { pid = Number(fs.readFileSync(path.join(dir, "run.pid"), "utf8")) || 0; } catch { try { old = Date.now() - fs.statSync(dir).mtimeMs > 86400000; } catch {} }
    if (pid ? !alive(pid) : old) fs.rmSync(dir, { recursive: true, force: true });
  }
}

const children = new Set();
function lane(files, concurrency, env) {
  if (!files.length) return Promise.resolve({ code: 0, tail: "" });
  return new Promise((done) => {
    const child = spawn(process.execPath, ["--test", `--test-concurrency=${concurrency}`, "--test-reporter=spec", ...files], { stdio: ["ignore", "pipe", "inherit"], env });
    children.add(child);
    child.on("exit", () => children.delete(child));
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
  if (!files.length) {
    files = fs.readdirSync(HERE).filter((f) => f.endsWith(".test.mjs")).sort().map((f) => path.join("test", f));
    // The journeys (a person's way through each kind, minutes in all) run with JOURNEYS=1 or when named, else not
    const all = files.length;
    files = withJourneys(files, process.env);
    if (files.length < all) console.log(`${all - files.length} journeys left out: JOURNEYS=1 npm test runs them too`);
  }
  try { os.setPriority(0, Math.max(os.getPriority(0), 10)); } catch {}
  const started = Date.now();
  const [heavy, rest] = lanes(files);
  const tmp = runFolder();
  // Stopped (Ctrl+C, a kill, a time limit's SIGALRM): the tests are stopped too, and the folder goes once they have.
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", "SIGALRM", "SIGQUIT"]) process.on(sig, () => {
    for (const c of children) c.kill("SIGTERM");
    const end = Date.now() + 5000;
    const leave = () => { if (children.size && Date.now() < end) return setTimeout(leave, 100); for (const c of children) c.kill("SIGKILL"); setTimeout(() => { tmp.remove(); process.exit(130); }, 300); };
    leave();
  });
  let results;
  try { results = await Promise.all([lane(heavy, 1, tmp.env), lane(rest, light, tmp.env)]); } finally { tmp.remove(); }
  const sum = (what) => results.reduce((n, r) => n + count(r.tail, what), 0);
  const failed = results.some((r) => r.code !== 0);
  console.log(`\n${files.length} files (${heavy.length} that start browsers, one at a time): ${sum("tests")} tests, ${sum("pass")} passed, ${sum("fail")} failed, ${sum("cancelled")} cancelled, in ${Math.round((Date.now() - started) / 1000)} s`);
  process.exitCode = failed ? 1 : 0;
}
