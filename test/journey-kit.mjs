// The way through a whole kind as a person goes it, in a real Chrome with real input: the mouse at the spot a person
// would press, keys one at a time, the system clipboard for copy and paste, real downloads. Each journey-<kind> test
// uses this kit; it checks what the page shows and what the server keeps after every step. Made-up content only.
// Needs a Mac and Chrome (skipped without them); OPENRENDER_TEST_BROWSER=0 skips it too. npm test runs them only
// with JOURNEYS=1 (test/run.mjs); a file named runs anyway: node test/run.mjs test/journey-doc.test.mjs.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { startServer } from "./helpers.mjs";
import { findBrowser, launchArgs } from "../lib/thumbs.mjs";
import { openCdp } from "../lib/cdp.mjs";

export const chrome = findBrowser();
export const skip = process.platform !== "darwin" ? "the journeys type a Mac's keys (⌘), and this isn't a Mac" : process.env.OPENRENDER_TEST_BROWSER === "0" ? "OPENRENDER_TEST_BROWSER=0" : !chrome ? "no Chrome here" : false;

// One journey at a time, also when several files run at once: a folder in the run's temporary folder is the turn,
// with the pid that has it (one left by a stopped run is taken over).
async function turn() {
  const lock = path.join(os.tmpdir(), "openrender-journey-turn");
  for (;;) {
    try { fs.mkdirSync(lock); fs.writeFileSync(path.join(lock, "pid"), String(process.pid)); return () => fs.rmSync(lock, { recursive: true, force: true }); }
    catch (e) {
      if (e.code !== "EEXIST") throw e;
      let pid = 0; try { pid = Number(fs.readFileSync(path.join(lock, "pid"), "utf8")); } catch {}
      let alive = true; if (pid) { try { process.kill(pid, 0); } catch { alive = false; } }
      if (!alive) fs.rmSync(lock, { recursive: true, force: true });
      else await wait(500);
    }
  }
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const CODES = { Enter: ["Enter", 13], Escape: ["Escape", 27], Tab: ["Tab", 9], Backspace: ["Backspace", 8], Delete: ["Delete", 46], ArrowDown: ["ArrowDown", 40], ArrowUp: ["ArrowUp", 38], ArrowLeft: ["ArrowLeft", 37], ArrowRight: ["ArrowRight", 39], Home: ["Home", 36], End: ["End", 35], " ": ["Space", 32] };
// The editing commands Chrome runs for these keys on a Mac (a real key press does them; a synthetic one needs them named).
// Windows key codes for the punctuation people type (a letter's own char code would read as another key: "." is 46, Delete)
const PUNCT = { ".": ["Period", 190], ",": ["Comma", 188], "?": ["Slash", 191], "/": ["Slash", 191], "-": ["Minus", 189], "'": ["Quote", 222], ";": ["Semicolon", 186], ":": ["Semicolon", 186], "=": ["Equal", 187], "!": ["Digit1", 49], "&": ["Digit7", 55], "(": ["Digit9", 57], ")": ["Digit0", 48], "£": ["Digit3", 51], "$": ["Digit4", 52], "%": ["Digit5", 53] };
const keyOf = (ch) => ch === " " ? ["Space", 32] : /[a-z]/i.test(ch) ? [`Key${ch.toUpperCase()}`, ch.toUpperCase().charCodeAt(0)] : /\d/.test(ch) ? [`Digit${ch}`, ch.charCodeAt(0)] : PUNCT[ch] || ["", 0];
const COMMANDS = { "meta+a": "selectAll", "meta+c": "copy", "meta+x": "cut", "meta+v": "paste", "meta+shift+v": "paste", "meta+z": "undo", "meta+shift+z": "redo" };

// journey(async (J) => {...}, { width, height }): a server on a free port with a throwaway data folder, one Chrome page.
export async function journey(fn, opts) {
  const done = await turn();
  try { await walk(fn, opts); } finally { done(); }
}
// server: more for startServer; flags: more for Chrome.
async function walk(fn, { width = 1440, height = 900, server = {}, flags = [] } = {}) {
  const s = await startServer({ watch: false, browser: chrome, ...server });      // exports that need a browser (PDF, PNG) are on
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "or-journey-"));
  const downloads = path.join(dir, "downloads");
  fs.mkdirSync(downloads);
  const b = openCdp(chrome, launchArgs(["--headless", "--disable-gpu", "--enable-unsafe-swiftshader", "--no-first-run", "--no-default-browser-check", "--use-mock-keychain", ...flags, `--user-data-dir=${path.join(dir, "profile")}`]));
  const errors = [];
  try {
    const { sessionId: S } = await b.page(width, height);
    // A dialog the page opens (alert, confirm, leave this page?) would stop every call to it: dismissed, and a failure
    await b.send("Page.enable", {}, S);
    b.on?.((m) => { if (m.method === "Page.javascriptDialogOpening" && m.sessionId === S) { errors.push(`a dialog opened: ${m.params.type} "${m.params.message}"`); b.send("Page.handleJavaScriptDialog", { accept: m.params.type === "beforeunload" }, S).catch(() => {}); } });
    // errors on the page: kept in the page (read before each new page and at the end), so this runs on any lib/cdp.mjs
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__jErr = []; addEventListener("error", (e) => __jErr.push(String(e.message))); addEventListener("unhandledrejection", (e) => __jErr.push(String(e.reason && e.reason.message || e.reason)));` }, S);
    const takeErrors = async () => { try { const r = await b.send("Runtime.evaluate", { expression: "(window.__jErr || []).splice(0)", returnByValue: true }, S); errors.push(...(r.result?.value || [])); } catch {} };
    await b.send("Runtime.enable", {}, S);
    await b.send("Browser.setDownloadBehavior", { behavior: "allowAndName", downloadPath: downloads, eventsEnabled: true });
    const origin = new URL(s.url).origin;
    await b.send("Browser.grantPermissions", { origin, permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"] });
    await b.send("Page.setInterceptFileChooserDialog", { enabled: true }, S);

    const run = async (expression) => {
      const r = await b.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true }, S);
      if (r.exceptionDetails) throw new Error(`in the page: ${r.exceptionDetails.exception?.description?.split("\n")[0] || r.exceptionDetails.text}`);
      return r.result?.value;
    };
    const until = async (expr, what, ms = 6000) => { const end = Date.now() + ms; for (;;) { let v = null; try { v = await run(expr); } catch {} if (v) return v; if (Date.now() > end) assert.fail(what); await wait(60); } };
    const call = async (p, body, method = body ? "POST" : "GET") => { const r = await fetch(s.url + p, { method, headers: { "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }); const t = await r.text(); try { return JSON.parse(t); } catch { return t; } };
    // the server, asked again until `test` holds (it saves a moment after the page does)
    const server = async (get, test, what, ms = 8000) => { const end = Date.now() + ms; let v; for (;;) { v = await get(); if (test(v)) return v; if (Date.now() > end) assert.fail(`${what} (the server has: ${String(JSON.stringify(v)).slice(0, 300)})`); await wait(120); } };

    // Chrome never answers a mouse event whose frame is drawn anew at that moment (a dashboard after an Undo): after four
    // seconds the page is asked whether it's alive. It is: on we go, the next step says what came of it. It isn't: a fault.
    const mouse = async (type, x, y, extra = {}) => {
      const sent = b.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" && !extra.buttons ? "none" : "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1, ...extra }, S);
      sent.catch(() => {});
      const late = Symbol(), after = (ms) => new Promise((r) => { const t = setTimeout(r, ms, late); sent.finally(() => clearTimeout(t)).catch(() => {}); });
      const got = await Promise.race([sent, after(4000)]);
      if (got !== late) return got;
      if (await Promise.race([run("1"), wait(5000).then(() => late)]) === late) assert.fail(`the page hangs after ${type} at ${Math.round(x)}, ${Math.round(y)}`);
    };
    const clickAt = async ([x, y], { count = 1, modifiers = 0, button = "left" } = {}) => {
      await mouse("mouseMoved", x, y);
      for (let c = 1; c <= count; c++) {
        await b.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button, buttons: button === "right" ? 2 : 1, clickCount: c, modifiers }, S);
        await b.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button, buttons: 0, clickCount: c, modifiers }, S);
      }
      await wait(120);
    };
    // where an element is (js that returns it): its middle, or {dx, dy} from its top left; scrolled into sight first
    const spot = async (js, at = null) => run(`(() => { const el = ${js}; if (!el) return null; el.scrollIntoView?.({ block: "nearest", inline: "nearest" }); const r = el.getBoundingClientRect(); return ${at ? `[r.left + ${at.dx ?? 0} + (${at.dx} < 0 ? r.width : 0), r.top + ${at.dy ?? 0} + (${at.dy} < 0 ? r.height : 0)]` : "[r.left + r.width / 2, r.top + r.height / 2]"}; })()`);
    const click = async (js, what, opts = {}) => { await until(`(() => { const el = ${js}; return !!el && el.getClientRects().length > 0; })()`, `${what}: it is on the page`); const at = await spot(js, opts.at); await clickAt(at, opts); return at; };
    const drag = async ([x, y], [x2, y2], steps = 8) => { await mouse("mouseMoved", x, y); await mouse("mousePressed", x, y); for (let k = 1; k <= steps; k++) { await mouse("mouseMoved", x + ((x2 - x) * k) / steps, y + ((y2 - y) * k) / steps, { buttons: 1 }); await wait(16); } await mouse("mouseReleased", x2, y2); await wait(150); };

    // A key Chrome never answers (sent while the frame that had focus was being replaced) fails, rather than waits forever
    const sent = async (what, method, params, sid) => { let t; try { return await Promise.race([b.send(method, params, sid), new Promise((_, no) => { t = setTimeout(() => no(new Error(`the page didn't take ${what} in 10 s (sent while a frame was being replaced?)`)), 10000); })]); } finally { clearTimeout(t); } };
    // one key, with any of meta, shift, alt, ctrl: "meta+shift+z", "Enter", "a"
    const key = async (combo, { times = 1 } = {}) => {
      const parts = combo.split("+"), k = parts.pop();
      const mods = (parts.includes("alt") ? 1 : 0) | (parts.includes("ctrl") ? 2 : 0) | (parts.includes("meta") ? 4 : 0) | (parts.includes("shift") ? 8 : 0);
      const [code, vk] = CODES[k] || (k.length === 1 ? keyOf(k) : [k, 0]);
      const cmd = COMMANDS[[...parts, k.toLowerCase()].join("+")];
      const plain = !(mods & 7) && (k.length === 1 || k === "Enter");      // a key that types (Return types a line break)
      for (let i = 0; i < times; i++) {
        await sent(combo, "Input.dispatchKeyEvent", { type: plain ? "keyDown" : "rawKeyDown", key: (mods & 8) && k.length === 1 ? k.toUpperCase() : k, code, windowsVirtualKeyCode: vk, modifiers: mods, ...(plain ? { text: k === "Enter" ? "\r" : k } : {}), ...(cmd ? { commands: [cmd] } : {}) }, S);
        await sent(combo, "Input.dispatchKeyEvent", { type: "keyUp", key: k, code, windowsVirtualKeyCode: vk, modifiers: mods }, S);
      }
      await wait(60);
    };
    // words typed one key at a time, as a person types them
    const type = async (text, { delay = 0 } = {}) => {
      for (const ch of text) {
        if (delay) await wait(delay);
        if (ch === "\n") { await key("Enter"); continue; }
        const [code, vk] = keyOf(ch);
        await b.send("Input.dispatchKeyEvent", { type: "keyDown", key: ch, code, windowsVirtualKeyCode: vk, text: ch, unmodifiedText: ch }, S);
        await sent(JSON.stringify(ch), "Input.dispatchKeyEvent", { type: "keyUp", key: ch, code, windowsVirtualKeyCode: vk }, S);
      }
      await wait(80);
    };
    // the system clipboard holds these (as another app put them there): {html?, text?, png? (a Buffer)}
    const clipboard = async ({ html, text, png }) => run(`(async () => { const it = {}; ${html != null ? `it["text/html"] = new Blob([${JSON.stringify(html)}], { type: "text/html" });` : ""} ${text != null ? `it["text/plain"] = new Blob([${JSON.stringify(text)}], { type: "text/plain" });` : ""} ${png ? `it["image/png"] = await (await fetch("data:image/png;base64,${png.toString("base64")}")).blob();` : ""} await navigator.clipboard.write([new ClipboardItem(it)]); return true; })()`);
    const readClipboard = async () => run(`(async () => { const o = {}; for (const it of await navigator.clipboard.read()) for (const t of it.types) o[t] = t.startsWith("text") ? await (await it.getType(t)).text() : (await it.getType(t)).size; return o; })()`);
    const paste = async () => { await key("meta+v"); await wait(500); };

    const open = async (url, settle = 900) => { await takeErrors(); await b.load(S, url.startsWith("http") ? url : s.url + url, { settle }); };
    const toasts = async () => run(`[...document.querySelectorAll(".toast")].map((t) => t.textContent.trim())`);
    const toast = async (re, what, ms) => until(`[...document.querySelectorAll(".toast")].some((t) => ${re}.test(t.textContent))`, what, ms);
    const toastAction = async (re, what) => click(`[...document.querySelectorAll(".toast")].find((t) => ${re}.test(t.textContent))?.querySelector(".toast-action")`, what);

    // The title menu (#more-btn): a path of labels, the last one clicked ("Export", "Word (.docx)")
    const labelJs = (depth, label) => `[...document.querySelectorAll(${JSON.stringify(depth ? `.menu.sub[data-depth="${depth}"] [role^=menuitem]` : ".menu:not(.sub) [role^=menuitem]")})].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim().startsWith(${JSON.stringify(label)}))`;
    const closeMenus = async () => { for (let i = 0; i < 5 && (await run(`!!document.querySelector(".menu")`)); i++) await key("Escape"); };
    const menu = async (...labels) => {
      await closeMenus();
      // the header hidden for the session (Details > Hide header): its small tab at the top brings it back
      if (await run(`document.body.classList.contains("oa-noheader")`)) await click(`document.querySelector(".oa-showheader")`, "the tab that shows the header");
      await click(`document.querySelector("#more-btn")`, "the title menu's button");
      for (let d = 0; d < labels.length; d++) {
        try { await click(labelJs(d, labels[d]), `the menu has ${labels.slice(0, d + 1).join(" > ")}`); } catch (e) { await shot(`menu-missing-${labels.join("-").replace(/[^\w-]+/g, "_")}`); console.log(` (the menu shows: ${await run(`JSON.stringify([...document.querySelectorAll(".menu [role^=menuitem]")].map((b) => b.textContent.trim()))`)}; the page: ${await run(`location.pathname + " " + document.activeElement?.tagName + " " + [...document.querySelectorAll("dialog[open]")].map((d) => d.className) + " | at the button: " + (() => { const r = document.querySelector("#more-btn").getBoundingClientRect(); const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return el?.tagName + "#" + el?.id + "." + el?.className + " r=" + JSON.stringify(r); })()`)})`); throw e; }
      }
      await wait(150);
    };
    // every row of the title menu and its submenus: [[label, ...], disabled]
    const menuRows = async () => {
      await closeMenus();
      if (await run(`document.body.classList.contains("oa-noheader")`)) await click(`document.querySelector(".oa-showheader")`, "the tab that shows the header");
      await click(`document.querySelector("#more-btn")`, "the title menu's button");
      const read = (d) => run(`[...document.querySelectorAll(${JSON.stringify(d ? `.menu.sub[data-depth="${d}"] [role^=menuitem]` : ".menu:not(.sub) [role^=menuitem]")})].map((b) => [(b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim(), b.getAttribute("aria-haspopup") === "menu", b.getAttribute("aria-disabled") === "true"])`);
      const out = [];
      const walk = async (pathNow, d) => {
        for (const [label, sub, off] of await read(d)) {
          if (!sub) { out.push([[...pathNow, label], off]); continue; }
          await mouse("mouseMoved", ...(await spot(labelJs(d, label))));
          await wait(150);
          await walk([...pathNow, label], d + 1);
        }
      };
      await walk([], 0);
      await closeMenus();
      return out;
    };

    // a file the page downloads while `act` runs: {name, file, bytes}
    const download = async (act, what, ms = 30000) => {
      const before = new Set(fs.readdirSync(downloads));
      const begin = b.once("Browser.downloadWillBegin", undefined);
      await act();
      let timer; const start = await Promise.race([begin, new Promise((r) => { timer = setTimeout(() => r(null), ms); })]);
      clearTimeout(timer);       // a timer left running would keep the file's process up after its test
      if (!start) assert.fail(`${what}: no download began`);
      const file = path.join(downloads, start.guid), end = Date.now() + ms;
      // done when the file is there and stops growing
      for (let last = -1; ; ) { const n = fs.existsSync(file) ? fs.statSync(file).size : -1; if (n > 0 && n === last) break; if (Date.now() > end) assert.fail(`${what}: the download didn't finish`); last = n; await wait(250); }
      assert.ok(!before.has(start.guid), `${what}: a new file`);
      return { name: start.suggestedFilename, file, bytes: fs.readFileSync(file) };
    };
    // A file brought back in, as Import does: the new render, or the server's refusal
    const reimport = async (name, bytes, title = "Back in") => { const r = await fetch(`${s.url}/api/artifacts/import?title=${encodeURIComponent(title)}&file=${encodeURIComponent(name)}`, { method: "POST", body: bytes }); return { status: r.status, body: await r.json().catch(() => null) }; };

    // Rename from the title, as a person does (#title-btn); checks the server
    const rename = async (id, name) => {
      await click(`document.querySelector("#title-btn")`, "the title");
      await until(`document.activeElement?.id === "title-input"`, "the title turns into a field");
      await key("meta+a");
      await type(name);
      await key("Enter");
      await server(() => call(`/api/artifacts/${id}`), (a) => a.title === name, `renamed to ${name}`);
    };
    // Duplicate from the title menu: the new render's id (the page goes there)
    const duplicate = async (id) => {
      const before = new Set((await call("/api/artifacts")).map((a) => a.id));
      await menu("Duplicate");
      const all = await server(() => call("/api/artifacts"), (l) => l.some((a) => !before.has(a.id)), "Duplicate makes a new render");
      return all.find((a) => !before.has(a.id));
    };
    // Delete from the title menu, its question answered, then Restore on the Trash page; checks both on the server
    const trashAndBack = async (id, url) => {
      await menu("Delete");
      const ask = await run(`!![...document.querySelectorAll("dialog[open], [role=dialog], [role=alertdialog]")].find((d) => d.offsetParent || d.open)`);
      if (ask) await click(`[...document.querySelectorAll("dialog[open] button, [role=dialog] button, [role=alertdialog] button")].find((b) => /^(Delete|Move to (the )?Trash)/.test(b.textContent.trim()))`, "the question has a Delete button");
      await server(() => call("/api/artifacts"), (l) => !l.some((a) => a.id === id), "Delete takes it off the list");
      await open("/trash");
      await click(`document.querySelector('[data-id="${id}"] .restore') || [...document.querySelectorAll(".restore")].find((b) => b.closest("[data-id]")?.textContent.includes(${JSON.stringify("")}))`, "the Trash has it, with Restore");
      await server(() => call("/api/artifacts"), (l) => l.some((a) => a.id === id), "Restore puts it back on the list");
      await open(url);
    };


    // Comment, reply, resolve and the resolve's Undo, after `start` opened a comment box where the person wants it.
    // Returns the thread as the server keeps it.
    const commentFlow = async (id, start, { text = "Is this right?", reply = "Yes, it is." } = {}) => {
      await start();
      try { await until(`document.activeElement?.matches("textarea, [contenteditable=true]") && !document.activeElement.matches(".sx-sink, .sx-input") && !document.activeElement.closest(".doc-editor")`, "a comment box opens, ready to type"); }
      catch (e) { await shot("comment-box"); console.log("  focus:", await run(`document.activeElement?.tagName + "." + document.activeElement?.className + " composer:" + !!document.querySelector(".c-composer textarea")`)); throw e; }
      await type(text);
      await key("meta+Enter");
      const threads = async () => (await call(`/api/artifacts/${id}/comments`)).threads;
      const [t] = await server(threads, (l) => l.length === 1 && l[0].messages[0].text === text, "the comment is kept");
      await click(`[...document.querySelectorAll('textarea[placeholder="Reply"]')].find((x) => x.offsetParent)`, "the comment's card has a reply box");
      await type(reply);
      await key("Enter");          // Return sends a reply in every kind
      await server(threads, (l) => l[0].messages.length === 2 && l[0].messages[1].text === reply, "the reply is kept");
      await click(`[...document.querySelectorAll('button[aria-label="Resolve"]')].find((b) => b.offsetParent)`, "the card's Resolve");
      await server(threads, (l) => l[0].resolved === true, "Resolve is kept");
      await toastAction("/resolved/i", "the resolve says so with an Undo");
      await server(threads, (l) => l[0].resolved === false, "its Undo opens it again");
      return t;
    };
    // Every export, from the title menu's Export submenu or its dialog of formats: each file checked by `check(f)`
    const exportsAll = async (rows, check) => {
      const sub = rows.filter(([p, off]) => p[0] === "Export" && p.length > 1 && !off && !p.at(-1).endsWith("…") && !/^Print/.test(p.at(-1))).map(([p]) => p);       // Print opens the browser's print: the menu pass has it
      const got = [];
      if (sub.length) for (const p of sub) { const f = await download(() => menu(...p), p.join(" > ")); assert.ok(looksLike(f.name, f.bytes), `${p.at(-1)}: ${f.name} is a real file of its kind`); got.push(f.name); await check(f, p.at(-1)); }
      else {
        await menu("Export");
        const formats = await until(`(() => { const l = [...document.querySelectorAll("dialog[open] .dx-row:not([disabled])")].map((b) => b.dataset.f); return l.length && l; })()`, "Export shows its formats");
        await closeMenus(); await key("Escape");
        for (const fmt of formats) {
          const f = await download(async () => { await menu("Export"); await click(`document.querySelector('dialog[open] .dx-row[data-f="${fmt}"]')`, `Export's ${fmt} row`); }, `Export ${fmt}`);
          assert.ok(looksLike(f.name, f.bytes), `${fmt}: ${f.name} is a real file of its kind`); got.push(f.name); await check(f, fmt);
        }
      }
      return got;
    };
    // Every other row of the title menu once, each followed by Escape; a row that left the page or hid its bar is
    // followed by the render opened again. After them the viewer's own settings are cleared and the page opened again.
    const menuPass = async (rows, url) => {
      for (const [p, off] of rows) {
        if (off || (/^(Export|Download|Delete|Duplicate|Refresh|Rename)$/.test(p[0]) && !p.at(-1).endsWith("…") && !/^Print/.test(p.at(-1))) || /^(Undo|Redo)$/.test(p.at(-1))) continue;
        J.mark(`  menu: ${p.join(" > ")}`);
        // a row before may have gone to another page a moment late (Turn into opens what it made)
        if (!(await run(`location.pathname`)).endsWith(url.split("/").pop())) await open(url);
        try { await menu(...p); } catch (e) { if (!/it is on the page/.test(e.message)) throw e; await closeMenus(); continue; }
        await wait(250);
        // Turn into makes the new render first (a dashboard's is read off its page, about a second) and then goes there:
        // the next row waits for that, or its menu is opened on a page that is leaving
        if (p[0] === "Turn into" && p.length === 2 && !/^Ask/.test(p[1])) {
          for (const end = Date.now() + 15000; Date.now() < end; await wait(150)) {
            const at = await run(`location.pathname`).catch(() => null);
            if (at && !at.endsWith(url.split("/").pop())) break;
          }
        }
        await closeMenus(); await key("Escape");
        if (!(await run(`location.pathname`)).endsWith(url.split("/").pop()) || !(await run(`!!document.querySelector("#more-btn")?.getClientRects().length`))) await open(url);
      }
      await run(`localStorage.clear(), sessionStorage.clear(), 1`);
      await open(url);
    };
    // the words each frame of the page shows (a dashboard, a slide, an artboard draw in frames of their own): [{url, text}]
    // a frame being taken away while the page draws it again can leave a call to it unanswered: each waits 4 s at most
    const inTime = (p) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error("the frame didn't answer")), 4000))]);
    const frameTexts = async () => {
      const out = [];
      const { targetInfos } = await b.send("Target.getTargets");
      for (const t of targetInfos.filter((x) => x.type === "iframe")) {
        try {
          const { sessionId } = await inTime(b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true }));
          const r = await inTime(b.send("Runtime.evaluate", { expression: "document.body ? document.body.innerText : ''", returnByValue: true }, sessionId));
          out.push({ url: t.url, text: r.result?.value || "" });
          await b.send("Target.detachFromTarget", { sessionId }).catch(() => {});
        } catch (e) { out.push({ url: t.url, text: "", error: e.message }); }
      }
      return out;
    };
    // the middle of an element inside the page's frame (js run there), in the frame's own pixels; null when it isn't there
    const frameSpot = async (js) => {
      const { targetInfos } = await b.send("Target.getTargets");
      for (const t of targetInfos.filter((x) => x.type === "iframe")) {
        try {
          const { sessionId } = await inTime(b.send("Target.attachToTarget", { targetId: t.targetId, flatten: true }));
          const r = await inTime(b.send("Runtime.evaluate", { expression: `(() => { const el = ${js}; if (!el) return null; const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`, returnByValue: true }, sessionId));
          await b.send("Target.detachFromTarget", { sessionId }).catch(() => {});
          if (r.result?.value) return r.result.value;
        } catch {}
      }
      return null;
    };
    // a picture of the page now, only when JOURNEY_SHOTS names a folder (for looking at a failure)
    const shot = async (name) => { if (!process.env.JOURNEY_SHOTS) return; const r = await b.send("Page.captureScreenshot", { format: "png" }, S); fs.writeFileSync(path.join(process.env.JOURNEY_SHOTS, `${name}.png`), Buffer.from(r.data, "base64")); };
    const J = { frameSpot, frameTexts, commentFlow, exportsAll, menuPass, closeMenus, shot, s, b, S, run, until, call, server, clickAt, click, spot, drag, key, type, clipboard, readClipboard, paste, open, toasts, toast, toastAction, menu, menuRows, download, reimport, rename, duplicate, trashAndBack, errors, wait, mouse, downloads };
    const t0 = Date.now(); J.mark = (what) => { const line = `  ${((Date.now() - t0) / 1000).toFixed(1)}s ${what}`; if (process.env.JOURNEY_LOG) fs.appendFileSync(process.env.JOURNEY_LOG, line + "\n"); else if (process.env.JOURNEY_TIMES) console.log(line); };
    await fn(J);
    await takeErrors();
    assert.deepEqual(errors, [], "no errors on the page");
  } finally {
    b.close(); await s.stop(); await wait(500); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
}

// Whether a file is what its name says, read from its first bytes: a real PDF, a zip (docx, xlsx, pptx), a PNG, text.
export function looksLike(name, bytes) {
  const head = bytes.subarray(0, 8).toString("latin1");
  if (/\.pdf$/i.test(name)) return head.startsWith("%PDF-");
  if (/\.(docx|xlsx|pptx|zip)$/i.test(name)) return head.startsWith("PK");
  if (/\.png$/i.test(name)) return bytes[0] === 0x89 && head.slice(1, 4) === "PNG";
  if (/\.(mp4|mov)$/i.test(name)) return bytes.subarray(4, 8).toString("latin1") === "ftyp";
  if (/\.gif$/i.test(name)) return head.startsWith("GIF8");
  if (/\.(md|txt|csv|html?|json|svg)$/i.test(name)) return bytes.length > 0 && !bytes.includes(0);
  return bytes.length > 0;
}
