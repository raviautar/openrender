// The dashboard's page itself (viewer/dash.js) with its frames running the real runtime (viewer/dash-runtime.js), both on
// the fake DOM, against the real server: filters and the order answers come in, an agent writing while the person does,
// the pencil and its Undo, files added and edited, looks, and a page that reads again every few seconds for want of live
// events (the hosted site). And the parts of the page that need none of it (viewer/dash-page.js).
import { test, before, after, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { startServer, ROOT } from "./helpers.mjs";
import { makeWindow } from "./fake-dom.mjs";
import { decodeText, freeId, withFonts, pageErrors, sourceNote } from "../viewer/dash-page.js";
import { lookCss } from "../viewer/dash-looks.js";

const VIEWER = path.join(ROOT, "viewer");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function until(fn, what, ms = 4000) {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) assert.fail(`never: ${what}`);
    await sleep(15);
  }
}

// ---------- the server, and what it does wrong on request

let S;
const realFetch = globalThis.fetch, later = globalThis.setTimeout;
const net = { fault: null, seen: [] };
before(async () => { S = await startServer({ watch: false, browser: null }); });
after(() => S.stop());
const api = async (method, p, body) => {
  const res = await realFetch(S.url + p, { method, headers: body != null ? { "content-type": "application/json" } : {}, body: body == null ? undefined : JSON.stringify(body) });
  const t = await res.text();
  let data; try { data = JSON.parse(t); } catch { data = t; }
  if (!res.ok) throw Object.assign(new Error(data?.error || t), { status: res.status });
  return data;
};
const AGENT = { as: "agent", name: "Writer" };
const html = (text) => ({ op: "set", path: "files/index.html", data: { text } });
async function board(writes = [], title = "Page") {
  const a = await api("POST", "/api/artifacts", { type: "data", title });
  const b = `/api/artifacts/${a.id}/dash`;
  const write = (w, who = AGENT) => api("POST", `${b}/write`, { writes: w, ...who });
  if (writes.length) await write(writes);
  return { a, b, write, get: () => api("GET", b), stored: async () => (await api("GET", b)).files["index.html"] };
}
const csv = async (b, name, body) => (await realFetch(`${S.url}${b}/upload?name=${encodeURIComponent(name)}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body })).json();

// ---------- a browser for one page

const open = [];
afterEach(() => { net.fault = null; net.seen.length = 0; for (const p of open.splice(0)) p.close(); });
const put = (k, v) => Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true });
function fill(P) {
  P.insertAdjacentHTML = function (where, markup) {
    const t = this.ownerDocument.createElement("div");
    t.innerHTML = markup;
    const at = where === "afterbegin" ? this.firstChild : where === "afterend" ? this.nextSibling : where === "beforebegin" ? this : null;
    const to = where === "afterbegin" || where === "beforeend" ? this : this.parentNode;
    for (const n of [...t.childNodes]) to.insertBefore(n, at);
  };
  P.click = function () { this.dispatchEvent({ type: "click", bubbles: true, preventDefault() {}, stopPropagation() {} }); };
  P.prepend = function (c) { this.insertBefore(c, this.firstChild); };
  P.animate = () => ({ finished: Promise.resolve(), cancel() {} });
  P.showModal = function () { this.open = true; };
  P.close = function () { this.dispatchEvent({ type: "close" }); };
  for (const k of ["title", "type", "disabled", "href"]) if (!(k in P)) Object.defineProperty(P, k, { get() { return this.getAttribute(k); }, set(v) { this.setAttribute(k, v); } });
}
// live: the server's events reach the page. Without them it reads again when told to (page.poll()).
// kept: what the browser kept from before (localStorage).
async function openPage(d, { live = true, kept = new Map(), hosted = false } = {}) {
  const doc = makeWindow().document;
  const P = Object.getPrototypeOf(doc.createElement("div"));
  fill(P);
  const heard = new Map(), clip = [];
  const A = await api("GET", `/api/artifacts/${d.a.id}`);
  for (const [k, v] of Object.entries({
    document: doc, window: globalThis, innerWidth: 1200, innerHeight: 800, location: new URL(`${S.url}/a/${A.id}`), history: { replaceState() {} },
    localStorage: { getItem: (k) => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: (k) => kept.delete(k) },
    matchMedia: () => ({ matches: false, addEventListener() {} }), MutationObserver: class { observe() {} disconnect() {} },
    navigator: { platform: "MacIntel", userAgent: "node", clipboard: { writeText: async (t) => { clip.push(t); } } },
    addEventListener: (t, f) => heard.set(t, [...(heard.get(t) || []), f]), removeEventListener: () => {}, dispatchEvent: () => {},
    fetch: async (u, o = {}) => {
      const p = String(u), m = o.method || "GET", body = typeof o.body === "string" ? o.body : "";
      net.seen.push({ m, p, body });
      const f = await net.fault?.(m, p, body);
      if (f === "offline") throw new TypeError("Failed to fetch");
      // no answer ever: it ends when the page's own time limit is up, which a test doesn't wait for
      if (f === "hang") return new Promise((_, no) => { if (o.signal) later(() => no(new DOMException("timed out", "TimeoutError")), 50); });
      if (f === "lost") { await realFetch(p.startsWith("/") ? S.url + p : p, { ...o, signal: undefined }); throw new TypeError("Failed to fetch"); }
      if (f) return new Response(JSON.stringify(f.body), { status: f.status, headers: { "content-type": "application/json" } });
      return realFetch(p.startsWith("/") ? S.url + p : p, o);
    },
  })) put(k, v);
  doc.visibilityState = "visible";
  doc.activeElement = doc.body;
  doc.dispatchEvent = () => {};
  doc.body.innerHTML = '<div class="subbar"><div class="left"></div><div class="right"></div></div><button id="more-btn"></button><div id="toolbar"></div><div id="title-input"></div>';
  Object.defineProperty(P, "srcdoc", { configurable: true, set(markup) {
    const el = this, win = { postMessage: (m) => { const c = JSON.parse(JSON.stringify(m)); setTimeout(() => el.frame?.win.send(c), 1); } };
    el.contentWindow = win;
    el.markup = markup;
    const t = setTimeout(() => {
      if (!el.isConnected) return;
      const init = JSON.parse(/window\.__DASH=(.*);<\/script>/.exec(markup)[1]), scripts = [];
      const body = markup.split('<div id="dash-root">').at(-1).replace(/<\/div>\s*<\/body>\s*<\/html>\s*$/, "")
        .replace(/(<script[^>]*data-oa-n="\d+"[^>]*>)([\s\S]*?)<\/script>/g, (_, tag, code) => { scripts.push(code); return `${tag}${code.replace(/</g, "&lt;")}</script>`; });
      const w = makeWindow({ html: body, init });
      w.win.parent.postMessage = (m) => { const c = JSON.parse(JSON.stringify(m)); setTimeout(() => { if (el.isConnected) for (const f of heard.get("message") || []) f({ data: c, source: win }); }, 1); };
      el.frame = w;
      w.load(path.join(VIEWER, "dash-d3.js"));
      w.load(process.env.DASH_RUNTIME || path.join(VIEWER, "dash-runtime.js"));
      for (const s of scripts) { try { w.run(s); } catch (e) { w.win.fire("error", { error: e, message: e.message, lineno: 0 }); } }
    }, 20);
    t.unref?.();
  } });
  const slow = setInterval, timers = [];
  put("setTimeout", (f, ms, ...a) => { const t = later(f, ms, ...a); if (ms > 5000) t.unref?.(); return t; });
  put("setInterval", (f, ms) => { const t = slow(f, ms); t.unref?.(); timers.push(t); return t; });
  const threads = { state: { user: { name: "You" } }, list: [], comments() { return this.list; }, thread() { return null; }, subscribe(f) { this.heard = f; }, load: async () => {} };
  const page = await (await import("../viewer/dash.js")).startDash(A, { threads, onPanel() {}, hosted: () => hosted, chat: () => null });
  put("setInterval", slow);
  const ctrl = new AbortController();
  if (live) {
    const res = await realFetch(`${S.url}/api/events`, { signal: ctrl.signal });
    (async () => {
      let buf = "";
      try {
        for await (const c of res.body) {
          buf += Buffer.from(c).toString();
          for (let i; (i = buf.indexOf("\n\n")) >= 0; buf = buf.slice(i + 2)) {
            const line = buf.slice(0, i).split("\n").find((l) => l.startsWith("data: "));
            const e = line ? JSON.parse(line.slice(6)) : null;
            if (e?.id === A.id && e.type === "changed" && e.path !== "artifact.json") page.onChange(e.path, e);
          }
        }
      } catch {}
    })();
  }
  const st = page._state;
  const p = {
    page, st, doc, A, clip, st_fresh: () => page._fresh.look(), threads, fire: (t, e = {}) => { for (const f of heard.get(t) || []) f(e); },
    close: () => { ctrl.abort(); timers.forEach(clearInterval); doc.body.innerHTML = ""; },
    q: (s) => doc.querySelector(s), all: (s) => doc.querySelectorAll(s),
    text: (s, f = st.frame) => f?.el.frame?.document.querySelector(s)?.textContent,
    el: (s, f = st.frame) => f?.el.frame?.document.querySelector(s),
    run: (code, f = st.frame) => f.el.frame.run(code),
    toasts: () => doc.querySelectorAll(".toast").map((t) => t.textContent),
    settled: () => until(() => st.frame?.ready && !st.next && st.frame.el.frame, "the page is up"),
    pencil: async () => { if (st.tool !== "pencil") doc.querySelector('[data-tool="pencil"]').click(); await sleep(15); },
    // words typed into an element, as the browser tells the runtime; sent: without the half second it waits
    type: async (sel, words, { sent = true } = {}) => {
      const w = st.frame.el.frame, e = w.document.querySelector(sel);
      if (typeof words === "function") words(e); else e.textContent = words;
      for (const f of w.document._listeners.get("input")) f({ target: e });
      if (sent) { for (const f of w.document._listeners.get("focusout")) f({ target: e }); await sleep(10); }
    },
    saved: () => until(async () => { await sleep(30); return !net.busy && st.unsaved == null; }, "saved"),
    poll: async () => { Object.assign(A, await api("GET", `/api/artifacts/${A.id}`)); await page.refreshIfChanged(); },
    change: (el, value) => { el.value = value; el.dispatchEvent({ type: "change" }); },
    input: (el, value) => { el.value = value; el.dispatchEvent({ type: "input" }); },
    menu: async (label) => { page.moreMenu(doc.querySelector("#more-btn"), {}); await sleep(5); doc.querySelectorAll("button").find((b) => b.textContent.includes(label)).click(); await sleep(30); },
    answer: async (label) => { const b = await until(() => doc.querySelectorAll("dialog.oa-dialog button").find((x) => x.textContent === label && !x.closest(".dx-edit")), `the question with ${label}`); b.value = b.getAttribute("value"); b.click(); },
  };
  open.push(p);
  await p.settled();
  return p;
}
const count = (re, m = "POST") => net.seen.filter((x) => x.m === m && re.test(x.p)).length;

// ---------- filters

const REGION = `<p id="h" data-draw="h"></p><b id="k" data-draw="k"></b>
<script>dash.draw("h", (el) => { el.textContent = dash.params().region; });
dash.draw("k", (el) => { const r = dash.data("sales"); el.textContent = r.status !== "ok" ? r.status : (r.refreshing ? "old " : "") + (r.data[0] ? r.data[0].amount : "none"); });</script>`;
// the region is a column of a sheet: 100 under A, 7 under C
const REGIONS = { title: "Sales", source: { kind: "sheet", artifact: "none", range: "{{region}}1:{{region}}2" } };
async function sales() {
  const sh = await api("POST", "/api/artifacts", { type: "sheet", title: "Sales" });
  await api("POST", `/api/artifacts/${sh.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["amount"], [100]] }, { op: "cells.set", at: "C1", values: [["amount"], [7]] }] });
  return [{ op: "set", path: "dash/params", data: { region: "A" } }, { op: "set", path: "datasets/sales", data: { ...REGIONS, source: { ...REGIONS.source, artifact: sh.id } } }];
}
// saved rows
const ROWS = [{ op: "set", path: "dash/params", data: { region: "A" } }, { op: "set", path: "datasets/sales", data: { title: "Sales", source: { kind: "store", path: "sales" } } }, { op: "set", path: "data/sales/a", data: { amount: 100 } }];

test("a new filter value: until its answer is in, the old number is marked as loading and the check waits", async () => {
  const d = await board([...(await sales()), html(REGION)]);
  const p = await openPage(d);
  await until(() => p.text("#k") === "100", "the first number");
  let go; net.fault = (m, u, body) => (/source\/sales/.test(u) && /"region":"C"/.test(body) ? new Promise((r) => { go = r; }) : null);
  net.seen.length = 0;
  p.run('dash.setParams({ region: "C" })');
  await until(() => p.text("#h") === "C", "the new name");
  await until(() => p.text("#k") === "old 100", "the number under it marked");
  assert.equal(p.st.results.get("sales").status, "loading", "Sources too");
  await sleep(500);
  assert.ok(!net.seen.some((x) => /report/.test(x.p) && /"state":"passed"/.test(x.body)), "no check passes on it");
  go();
  await until(() => p.text("#k") === "7", "the new number");
});

test("on an interval the sources load again by themselves, but not over what is being edited", async () => {
  const d = await board([...(await sales()), html(REGION + '<form><input id="f" type="text"></form>')]);
  const p = await openPage(d);
  await until(() => p.text("#k") === "100", "the first number");
  assert.match(p.q(".dx-updated").textContent, /^Updated/);
  p.q("#dx-refresh-more").click();
  assert.ok(p.all(".menu .head, .menu [class*=head]").some((x) => /Last refreshed today at \d/.test(x.textContent)), "when it loaded last");
  p.all(".menu button").find((b) => /Every 5 minutes/.test(b.textContent)).click();
  await until(async () => (await d.get()).settings?.refresh?.minutes === 5, "kept with the dashboard");
  await until(() => /^Refreshed \d/.test(p.q(".dx-updated").textContent), "the time of it");
  await until(() => !p.st.next && p.st.frame.ready, "the page is quiet");
  const asks = () => net.seen.filter((x) => /source\/sales/.test(x.p)).length, due = () => { p.st.refreshedAt -= 6 * 60000; };
  let n = asks();
  assert.equal(await p.st_fresh(), false, "not due");
  due();
  await until(() => p.st_fresh(), "a load");
  assert.equal(asks(), n + 1);
  assert.ok(Date.now() - p.st.refreshedAt < 5000);
  n = asks();
  // The pencil, a form begun inside the dashboard, and a hidden page
  await p.pencil(); due();
  assert.equal(await p.st_fresh(), false);
  p.q('[data-tool="select"]').click();
  p.el("#f").value = "half a wo";
  assert.equal(await p.st_fresh(), false, "a form begun");
  p.el("#f").value = "";
  p.doc.visibilityState = "hidden";
  assert.equal(await p.st_fresh(), false);
  p.doc.visibilityState = "visible";
  assert.equal(asks(), n);
  await until(() => p.st_fresh(), "then it loads");
  assert.equal(asks(), n + 1);
  // Somebody else (or an agent) turns it off
  await d.write([{ op: "update", path: "dash/settings", data: { refresh: { minutes: 0 } } }]);
  await until(() => /^Updated/.test(p.q(".dx-updated").textContent), "off again");
  due();
  assert.equal(await p.st_fresh(), false);
});

test("an older answer never replaces a newer one for the same filters", async () => {
  const d = await board([...ROWS, html(REGION)]);
  const p = await openPage(d);
  await until(() => p.text("#k") === "100", "the first number");
  const waits = [];
  net.fault = async (m, u) => {
    if (!/source\/sales/.test(u)) return null;
    const body = await api("POST", `${d.b}/source/sales`, { params: {} });
    await new Promise((r) => waits.push(r));
    return { status: 200, body };
  };
  await d.write([{ op: "set", path: "data/sales/a", data: { amount: 200 } }]);
  await until(() => waits.length === 1, "the first question");
  await d.write([{ op: "set", path: "data/sales/a", data: { amount: 300 } }]);
  await until(() => waits.length === 2, "the second");
  waits[1]();
  await until(() => p.text("#k") === "300", "the newer number");
  waits[0]();
  await sleep(60);
  assert.equal(p.text("#k"), "300");
  assert.equal(p.st.results.get("sales").rows[0].amount, 300);
});

test("a filter picked in an earlier version stays there, and defaults changed meanwhile show on the way back", async () => {
  const d = await board([...(await sales()), html(REGION)]);
  const p = await openPage(d);
  await until(() => p.text("#k") === "100", "the first number");
  const v = (await api("GET", `${d.b}/versions`))[0];
  await p.menu("Version history");
  const real = net.fault;
  // the only version there is, shown as an earlier one
  net.fault = (m, u) => (/\/versions$/.test(u) ? { status: 200, body: [{ ...v, current: false }] } : null);
  p.page.closePanels(); await p.menu("Version history");
  (await until(() => p.q(".ver"), "the version in the list")).click();
  await until(() => p.text("#k", p.st.versionFrame) === "100", "the version");
  net.fault = real;
  p.run('dash.setParams({ region: "C" })', p.st.versionFrame);
  await until(() => p.text("#k", p.st.versionFrame) === "7", "the version's own filter");
  assert.deepEqual([p.text("#h"), p.text("#k")], ["A", "100"], "the page behind is as it was");
  assert.deepEqual(p.st.setVals, {});
  await d.write([{ op: "set", path: "dash/params", data: { region: "C" } }]);
  await until(() => p.st.docs.params.region === "C", "word of it");
  p.q(".dx-back-cur").click();
  await until(() => p.text("#h") === "C" && p.text("#k") === "7", "the new default on the page");
});

test("a filter picked while a new page is on its way is the new page's too", async () => {
  const d = await board([...(await sales()), html(REGION)]);
  const p = await openPage(d);
  await until(() => p.text("#k") === "100", "the first number");
  const first = p.st.frame;
  await d.write([html(REGION + "<i>more</i>")]);
  await until(() => p.st.next, "the new page on its way");
  p.run('dash.setParams({ region: "C" })', first);
  await until(() => p.st.frame !== first && p.text("#h") === "C" && p.text("#k") === "7", "the filter on the new page");
  assert.deepEqual(p.st.setVals, { region: "C" });
});

test("a page written again asks its sources again: an old error and old rows don't come back from before", async () => {
  const d = await board([...(await sales()), html(REGION)]);
  let says = { status: 200, body: { status: "error", columns: [], rows: [], message: "no answer" } };
  net.fault = (m, u) => (/source\/sales/.test(u) ? says : null);
  const p = await openPage(d);
  await until(() => p.text("#k") === "error", "the error");
  const rows = (n) => ({ status: 200, body: { status: "ok", columns: ["amount"], rows: [{ amount: n }] } });
  says = rows(1);
  await d.write([html(REGION + "<i>2</i>")]);
  await until(() => p.text("#k") === "1", "an answer in place of the old error");
  says = rows(2);
  await d.write([html(REGION + "<i>3</i>")]);
  await until(() => p.text("i") === "3" && p.text("#k") === "2", "the new answer");
});

// ---------- the pencil

const WORDS = '<h1 id="t">Runs</h1>\n<p id="p">First words.</p>\n<p id="q">Second words.</p>\n';

test("two hand edits with no live events, then Undo twice: each is taken back", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d, { live: false });
  await p.pencil();
  await p.type("#p", "Edit one."); await p.saved();
  await p.type("#q", "Edit two."); await p.saved();
  assert.equal(await d.stored(), WORDS.replace("First words.", "Edit one.").replace("Second words.", "Edit two."));
  await p.page.history.undo();
  assert.equal(await d.stored(), WORDS.replace("First words.", "Edit one."));
  await p.settled();
  await p.page.history.undo();
  assert.equal(await d.stored(), WORDS);
  assert.equal(p.page.history.canUndo, false);
});

test("Undo never puts back a page from before an agent's write", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d, { live: false });
  await p.pencil();
  await d.write([html(WORDS.replace("Second words.", "By the agent."))]);     // not heard of
  await p.type("#p", "Mine."); await p.saved();
  await until(() => p.text("#q") === "By the agent.", "the agent's words on the page, unasked");
  assert.equal(p.text("#p"), "Mine.");
  await p.page.history.undo();
  assert.match(await d.stored(), /By the agent\./);
});

test("a save refused and the read after it failing: later edits still save", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d, { live: false });
  await p.pencil();
  let cut = true;
  net.fault = (m, u) => (cut && m === "POST" && /pencil/.test(u) ? { status: 409, body: { error: "a drawing's words come from its script" } } : cut && m === "GET" && /\/dash$/.test(u) ? { status: 500, body: { error: "broke" } } : null);
  await p.type("#p", "Refused."); await until(() => p.toasts().some((t) => /drawing's words/.test(t)), "said");
  cut = false;
  await p.type("#q", "LATER."); await p.saved();
  await until(async () => /LATER\./.test(await d.stored()), "the later edit");
});

test("words that can't be saved wait on the page, leaving asks first, and they go when the server answers again", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d, { live: false });
  await p.pencil();
  const leave = () => { let asked = false; p.fire("beforeunload", { preventDefault() { asked = true; } }); return asked; };
  assert.equal(leave(), false);
  net.fault = (m, u) => (/pencil/.test(u) ? "offline" : null);
  await p.type("#p", "Typed offline."); await sleep(60);
  assert.equal(leave(), true);
  await p.poll();
  assert.equal(p.text("#p"), "Typed offline.", "a read meanwhile leaves them");
  net.fault = null;
  await until(async () => /Typed offline\./.test(await d.stored()), "saved by itself", 6000);
  await until(() => !leave(), "nothing left to ask about");
  // and words the frame holds, not sent yet
  p.fire("message", { source: p.st.frame.el.contentWindow, data: { oa: "dash", t: "typing" } });
  assert.equal(leave(), true);
  await p.type("#p", "Sent."); await p.saved();
  await until(() => !leave(), "sent");
});

test("an agent writes while the person types: both are on the page, and the same words can be typed on", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d);
  await p.pencil();
  await p.type("#p", "Words being typed", { sent: false });
  await d.write([html(WORDS.replace("Second words.", "By the agent."))]);
  await until(() => p.text("#q") === "By the agent.", "the agent's words");
  await p.settled();
  assert.equal(p.text("#p"), "Words being typed");
  await p.pencil();
  await p.type("#p", "Words being typed, and more"); await p.saved();
  await until(async () => /and more/.test(await d.stored()), "typed on");
  assert.deepEqual(p.toasts().filter((t) => !/Copied/.test(t)), []);
});

test("on a phone a picked figure shows its small bar, and its source only when asked for", async () => {
  const d = await board([...(await sales()), html(WORDS)]);
  const p = await openPage(d);
  const frame = p.st.frame, from = (data) => p.fire("message", { source: frame.el.contentWindow, data: { oa: "dash", ...data } });
  const info = { elId: "p", kind: "figure", source: "sales" };
  innerWidth = 402;
  try {
    from({ t: "pick", info }); await sleep(50);
    assert.equal(p.q(".doc-panel"), null);
    from({ t: "bar", action: "source", info }); await sleep(50);
    assert.ok(p.q(".doc-panel"));
    p.q(".dp-close").click();
  } finally { innerWidth = 1200; }
  from({ t: "pick", info }); await sleep(50);
  assert.ok(p.q(".doc-panel"), "a wide window shows it beside the page");
});

test("a comment and a source's request being written stay when the agent writes", async () => {
  const d = await board([...(await sales()), html(`${WORDS}`)]);
  const p = await openPage(d);
  const frame = p.st.frame;
  p.fire("message", { source: frame.el.contentWindow, data: { oa: "dash", t: "bar", action: "comment", info: { elId: "p", kind: "element" } } });
  p.q(".sx-card textarea").value = "A long comment";
  p.q("#dx-sources").click(); await sleep(80);
  p.q('.dx-src[data-id="sales"]').click(); await sleep(80);
  p.q('[data-a="editsrc"]').click();
  p.q(".dx-req-text").value = '{"kind":"sheet","artifact":"ten minutes of typing"}';
  await d.write([html(WORDS + "<i>x</i>"), { op: "set", path: "dash/params", data: { region: "C" } }]);
  await until(() => p.text("i") === "x", "the new page");
  await sleep(100);
  assert.equal(p.q(".dx-req-text")?.value, '{"kind":"sheet","artifact":"ten minutes of typing"}');
  assert.equal(p.q(".sx-card textarea")?.value, "A long comment");
  assert.equal(p.q(".sx-card").hidden, false);
});

test("a comment's words and a reply's are there again after Escape, not after Cancel or once posted", async () => {
  const d = await board([html(WORDS)]), kept = new Map();
  let p = await openPage(d, { kept });
  const on = (elId) => p.fire("message", { source: p.st.frame.el.contentWindow, data: { oa: "dash", t: "bar", action: "comment", info: { elId, kind: "element" } } });
  const box = () => p.q(".sx-card textarea"), esc = () => box().dispatchEvent({ type: "keydown", key: "Escape", bubbles: true, stopPropagation() {}, preventDefault() {} });
  on("p"); p.input(box(), "Half a thought"); esc();
  assert.equal(p.q(".sx-card").hidden, true);
  on("q"); assert.equal(box().value || "", "", "another part has none");
  on("p"); assert.equal(box().value, "Half a thought");
  p.close();
  p = await openPage(d, { kept });      // loaded again
  on("p"); assert.equal(box().value, "Half a thought");
  p.q('.sx-card [data-k="cancel"]').click();
  on("p"); assert.equal(box().value || "", "", "cancelled");

  const t = { id: "t1", anchor: { el: "p" }, messages: [{ text: "Why?", author: { name: "You" } }] };
  p.threads.thread = (id) => (id === "t1" ? t : null);
  p.threads.create = async ({ text }) => { if (text === "fails") throw new Error("no"); return t; };
  p.threads.reply = async () => {};
  p.input(box(), "fails"); p.q('.sx-card [data-k="post"]').click(); await sleep(10);
  esc(); on("p"); assert.equal(box().value, "fails", "not posted: still there");
  p.input(box(), "Why?"); p.q('.sx-card [data-k="post"]').click(); await sleep(10);
  p.input(box(), "Because"); esc();
  p.fire("message", { source: p.st.frame.el.contentWindow, data: { oa: "dash", t: "openthread", id: "t1" } });
  assert.equal(box().value, "Because", "the reply");
  let sent; p.threads.reply = () => new Promise((r) => { sent = r; });
  p.q('.sx-card [data-k="reply"]').click(); await sleep(10);
  p.input(box(), "Because, and one more thing"); sent(); await sleep(10);
  assert.equal(box().value, "Because, and one more thing", "typed while the first was on its way");
  p.threads.reply = async () => {};
  p.q('.sx-card [data-k="reply"]').click(); await sleep(10);
  assert.equal(box().value || "", "", "sent");
  assert.equal([...kept.keys()].filter((k) => /drafts/.test(k)).length, 0, "nothing kept once posted");
});

test("a pencil edit the server never answers is sent again, and the ones after it are saved too", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d);
  let n = 0;
  net.fault = (m, u) => (/dash\/pencil/.test(u) && !n++ ? "hang" : null);
  await p.pencil();
  await p.type("#p", "Mine, one");
  await p.type("#q", "Mine, two");
  await until(async () => /Mine, one[\s\S]*Mine, two/.test(await d.stored()), "both saved", 8000);
  net.fault = null;
});

const ADD = `<p id="p">x</p><script>window.go = async () => { const db = await claude.use("db"); try { const r = await db.collection("notes").add({ text: "one" }); window.did = r.id; } catch (e) { window.did = "failed: " + e.message; } };</script>`;
test("a row the page adds is there once when its answer was lost, also when its button is pressed again", async () => {
  const d = await board([html(ADD), { op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } }]);
  const p = await openPage(d, { live: false });
  const rows = async () => (await api("POST", `${d.b}/source/notes`, { params: {} })).rows;
  const add = async () => { p.run("window.did = null; go()"); return until(() => p.st.frame.el.frame.win.did, "the page to hear", 9000); };
  let n = 0;
  net.fault = (m, u) => (/dash\/rows/.test(u) && !n++ ? "lost" : null);
  const id = await add();
  assert.deepEqual(await rows(), [{ id, text: "one" }]);
  // saved, and no answer comes at all: the page hears it failed; pressed again, it is that row
  net.fault = (m, u) => (/dash\/rows/.test(u) ? "lost" : null);
  assert.match(await add(), /^failed/);
  net.fault = null;
  const again = await add();
  assert.deepEqual((await rows()).map((r) => r.id), [id, again]);
  // pressed once more it is a row of its own
  await add();
  assert.equal((await rows()).length, 3);
});

test("a row the page heard of by itself is saved, whatever came of its answer, and the same one added later is another", async () => {
  const d = await board([html(ADD), { op: "set", path: "datasets/notes", data: { title: "Notes", source: { kind: "store", path: "notes" } } }]);
  const p = await openPage(d);
  const rows = async () => (await api("POST", `${d.b}/source/notes`, { params: {} })).rows;
  const add = async () => { p.run("window.did = null; go()"); return until(() => p.st.frame.el.frame.win.did, "the page to hear", 9000); };
  net.fault = (m, u) => (/dash\/rows/.test(u) ? "lost" : null);
  const id = await add();
  assert.deepEqual(await rows(), [{ id, text: "one" }], "no failure is told: word of the row came");
  net.fault = null;
  const next = await add();
  assert.deepEqual((await rows()).map((r) => r.id), [id, next]);
});

test("an agent isn't told its page was checked by a page that saved something since and still shows the one before", async () => {
  const d = await board([html(ADD)]);
  const p = await openPage(d, { live: false });
  const report = () => api("GET", `${d.b}/report`);
  await until(async () => (await report()).check?.state === "passed", "the first check");
  const { seq } = await d.write([html(ADD.replace(">x<", ">New page<"))]);
  p.run("go()");
  await until(() => p.st.frame.el.frame.win.did, "the row to be saved");
  // the old page's check comes in again, after that
  net.seen.length = 0;
  p.st.frame.el.frame.win.send({ oa: "dash", t: "report" });
  await until(() => net.seen.some((x) => /report/.test(x.p) && /passed/.test(x.body)), "its check");
  await sleep(50);
  const r = await report();
  assert.equal(r.fresh, false);
  assert.ok(r.waitedFor >= seq);
  await p.poll();
  await until(() => p.text("#p") === "New page", "the new page");
  await until(async () => (await report()).fresh, "its check");
});

const CARDS = '<h1 id="t">Q</h1>\n' + ["A", "B", "C"].map((c) => `<div class="card" id="${c}"><p>No change</p></div>`).join("\n");

test("words that are on the page more than once: the edit goes where it was made, after an earlier edit too", async () => {
  const d = await board([html(CARDS)]);
  const p = await openPage(d, { live: false });
  await p.pencil();
  await p.type("#t", "A much longer title for this quarter, spelled out in full and then some more"); await p.saved();
  await p.type("#B p", "Card B"); await p.saved();
  await until(async () => /Card B/.test(await d.stored()), "saved");
  assert.match(await d.stored(), /id="B"><p>Card B</);
  assert.match(await d.stored(), /id="A"><p>No change</);
  // and with an intro of the agent's above them that the page hasn't heard of
  await d.write([html((await d.stored()).replace("</h1>", `</h1><p>${"A long intro. ".repeat(20)}</p>`))]);
  await p.type("#C p", "Card C"); await p.saved();
  await until(async () => /Card C/.test(await d.stored()), "saved too");
  assert.match(await d.stored(), /id="C"><p>Card C</);
  assert.match(await d.stored(), /id="A"><p>No change</);
});

// ---------- the hosted site: no live events, a read every few seconds

test("read again with nothing changed: the page stays, no report and no source asked again; a change shows, a version and typing are left alone", async () => {
  const d = await board([...ROWS, html(REGION + WORDS)]);
  const p = await openPage(d, { live: false });
  await until(() => p.text("#k") === "100", "the number");
  await sleep(500);                       // its own check is in
  const first = p.st.frame;
  net.seen.length = 0;
  for (let i = 0; i < 4; i++) await p.poll();
  assert.ok(p.st.frame === first, "the same frame");
  assert.ok(!p.st.next);
  assert.equal(net.seen.filter((x) => x.m === "POST").length, 0, JSON.stringify(net.seen));
  // the person's own edit is no news either
  await p.pencil();
  await p.type("#p", "Mine."); await p.saved();
  net.seen.length = 0;
  await p.poll(); await p.poll();
  assert.ok(p.st.frame === first, "the same frame");
  assert.equal(count(/report/), 0);
  // a row saved by somebody else
  await d.write([{ op: "set", path: "data/sales/a", data: { amount: 120 } }]);
  await sleep(5); await p.poll();
  await until(() => p.text("#k") === "120", "the row");
  assert.ok(p.st.frame === first, "the same frame");
  // the agent's new page, with the words being typed in it
  await p.type("#q", "Typing", { sent: false });
  await d.write([html((await d.stored()).replace("Runs", "All runs"))]);
  await p.poll();
  await until(() => p.text("#t") === "All runs", "the agent's page");
  await p.settled();
  assert.deepEqual([p.text("#p"), p.text("#q")], ["Mine.", "Typing"]);
  // nothing under a version
  p.st.versionFrame = { el: { hidden: false } };
  await d.write([html(WORDS)]);
  await p.poll();
  assert.equal(p.text("#t"), "All runs");
  p.st.versionFrame = null;
  await p.poll();
  await until(() => p.text("#t") === "Runs", "after it");
});

test("a row the page saves shows without live events", async () => {
  const d = await board([...ROWS, html(`${REGION}<script>window.add = () => Promise.resolve(claude.use("db")).then((db) => db.doc("sales/a").set({ amount: 5 }));</script>`)]);
  const p = await openPage(d, { live: false });
  await until(() => p.text("#k") === "100", "the number");
  p.run("add()");
  await until(() => p.text("#k") === "5", "the saved row");
});

// ---------- files

test("files added together each get a source of their own", async () => {
  const d = await board([html(WORDS)]);
  const p = await openPage(d, { live: false });
  p.q("#dx-sources").click(); await sleep(80);
  const pick = async (...files) => { const i = p.doc.getElementById("dx-file"); i.files = files; i.dispatchEvent({ type: "change" }); };
  await pick(new File(["a\n1"], "Runs.csv"), new File(['[{"b":2}]'], "runs.json"), new File(["c\n3"], "Продажи.csv"), new File(["d\n4"], "Расходы.csv"));
  await until(() => p.toasts().some((t) => /^Files added/.test(t)), "added");
  const names = Object.entries((await d.get()).datasets).map(([k, v]) => [k, v.source.name]).sort();
  assert.deepEqual(names, [["data", "Продажи.csv"], ["data-2", "Расходы.csv"], ["runs", "Runs.csv"], ["runs-2", "runs.json"]]);
});

test("Edit file: not opened empty when the file can't be read, a Windows file reads right, and one replaced meanwhile is asked about", async () => {
  const d = await board([html(WORDS)]);
  const up = await csv(d.b, "towns.csv", Buffer.from("town;n\nM\xfcnchen;1\n", "latin1"));
  const source = (u) => ({ kind: "file", url: u.url, name: u.name, format: "csv" });
  await d.write([{ op: "set", path: "datasets/towns", data: { title: "Towns", source: source(up) } }]);
  const p = await openPage(d, { live: false });
  p.q("#dx-sources").click(); await sleep(50);
  net.fault = (m, u) => (/_blob/.test(u) ? { status: 502, body: { error: "later" } } : null);
  p.q('.dx-src[data-id="towns"]').click(); await sleep(50);
  p.q('[data-a="edit"]').click(); await sleep(50);
  assert.ok(!p.q("dialog.dx-edit"), "no empty editor");
  assert.ok(p.toasts().some((t) => /can't be read right now/.test(t)));
  net.fault = null;
  p.q('[data-a="edit"]').click();
  const box = await until(() => p.q(".dx-edit-text"), "the editor");
  assert.equal(box.value, "town;n\nMünchen;1\n");
  p.input(box, "town;n\nMünchen;2\n");
  const other = await csv(d.b, "new.csv", "town;n\nKiel;9\n");
  await d.write([{ op: "update", path: "datasets/towns", data: { source: source(other) } }]);
  const save = () => p.q("dialog.dx-edit").querySelector('[data-a="save"]').click();
  save();
  await p.answer("Cancel");
  await sleep(50);
  assert.equal((await d.get()).datasets.towns.source.name, "new.csv");
  assert.equal(p.q(".dx-edit-text").value, "town;n\nMünchen;2\n", "theirs is still in the box");
  save();
  await p.answer("Save mine");
  await until(() => !p.q("dialog.dx-edit"), "saved");
  const rows = (await api("POST", `${d.b}/source/towns`, { params: {} })).rows;
  assert.deepEqual(rows.map((r) => r.town), ["München"]);
  assert.equal((await d.get()).datasets.towns.title, "Towns");
});

test("a file's bytes as text, and an id nobody has", () => {
  assert.equal(decodeText(Buffer.from("\uFEFFKöln;€")), "Köln;€");
  assert.equal(decodeText(Buffer.from("\uFEFFKöln\t€", "utf16le")), "Köln\t€");
  assert.equal(decodeText(new Uint8Array([0x4d, 0xfc, 0x6e, 0x3b, 0x80, 0x20, 0x93, 0x61, 0x94])), "Mün;€ “a”");
  assert.equal(decodeText(new Uint8Array([0x4d, 0x9f, 0x6e, 0x0d, 0x61]).buffer), "Mün\ra");
  assert.equal(freeId("Runs 2025.csv", { "runs-2025": {} }), "runs-2025-2");
  assert.equal(freeId("sales.csv", { Sales: {} }), "sales-2", "one file on a Mac");
  assert.equal(freeId("Продажи.csv"), "data");
});

// ---------- looks

const LOOK = (name, corners) => ({ system: { name }, light: { accent: "#ff5500", ground: "#ffffff", text: "#111111" }, dark: { accent: "#ff5500", ground: "#000000", text: "#eeeeee" }, ...(corners != null ? { corners } : {}) });

test("a style change: 8 can be picked over a system's 12, and an agent's new look the page hasn't heard of stays", async () => {
  const d = await board([html(WORDS), { op: "set", path: "dash/look", data: LOOK("Round", 12) }]);
  const p = await openPage(d, { live: false });
  p.q("#dx-props").click(); await sleep(20);
  assert.equal(p.q(".dx-num").value, "12");
  p.change(p.q(".dx-num"), "8");
  await until(async () => (await d.get()).look.tweaks?.corners === 8, "8 saved");
  assert.equal(p.q(".dx-num").value, "8");
  p.change(p.q(".dx-num"), "12");
  await until(async () => !(await d.get()).look.tweaks, "12 is the system's own");
  await d.write([{ op: "set", path: "dash/look", data: LOOK("Harbor") }]);
  p.change(p.q(".dx-num"), "4");
  await until(async () => (await d.get()).look.tweaks?.corners === 4, "4 saved");
  assert.equal((await d.get()).look.system.name, "Harbor");
  await until(() => p.st.docs.look.system.name === "Harbor", "on the page too");
});

test("style changes that aren't saved leave the page with the look the server has", async () => {
  const d = await board([html(WORDS), { op: "set", path: "dash/look", data: LOOK("Round") }]);
  const p = await openPage(d, { live: false });
  p.q("#dx-props").click(); await sleep(20);
  net.fault = (m, u) => (m === "POST" && /write/.test(u) ? sleep(40).then(() => ({ status: 500, body: { error: "broke" } })) : null);
  p.change(p.q(".dx-num"), "20");
  p.change(p.q('[data-tw="textSize"]'), "16");
  await until(() => p.toasts().filter((t) => t === "broke").length === 2, "both refused");
  await sleep(30);
  assert.deepEqual(p.st.docs.look, (await d.get()).look);
  assert.equal(p.q(".dx-num").value, "8");
});

test("a light or dark switch keeps the linked system's look, as it is now, in a draft's frame", async () => {
  const sys = await api("POST", "/api/artifacts", { type: "design-system", title: "Tangerine" });
  const tokens = (md) => api("POST", `/api/artifacts/${sys.id}/ds/files`, { files: { "tokens.json": JSON.stringify({ color: { themes: [{ id: "light" }], tokens: [{ name: "ink", value: "#112233" }, { name: "paper", value: "#fefefe" }] }, radius: { tokens: [{ name: "radius-md", value: md }] } }) } });
  await tokens(17);
  const d = await board([html(WORDS), { op: "set", path: "dash/look", data: { ...LOOK("Tangerine"), system: { name: "Tangerine", designSystem: sys.id } } }]);
  await tokens(5);
  const dr = await api("POST", `${d.b}/drafts`, { kind: "dashboard" });
  await d.write([{ op: "set", path: `drafts/${dr.id}/files/index.html`, data: { text: "<h1>Draft</h1>" } }]);
  // the draft is picked up where it was left
  const p = await openPage(d, { live: false, kept: new Map([[`oa-dash-draft-${d.a.id}`, JSON.stringify({ id: dr.id, kind: "dashboard" })]]) });
  await until(() => p.st.draftFrame?.ready, "the draft");
  const got = [];
  for (const f of [p.st.frame, p.st.draftFrame]) { const w = f.el.contentWindow, post = w.postMessage; w.postMessage = (m) => { if (m.t === "look") got.push(m.css); post(m); }; }
  p.q("#dx-props").click(); await sleep(20);
  p.all("[data-ap]").find((b) => b.getAttribute("data-ap") === "dark").click();
  const now = lookCss(await api("GET", `/api/artifacts/${sys.id}/ds/look`));
  assert.match(now, /--cds-radius:5px/);
  assert.deepEqual(got, [now, now]);
});

test("on the hosted site a dashboard's frame is given its system's fonts, and they are never saved into its look", async () => {
  const sys = await api("POST", "/api/artifacts", { type: "design-system", title: "Tangerine" });
  const font = Buffer.from("wOF2 not really a font, but bytes"), at = `/api/artifacts/${sys.id}/ds`;
  assert.ok((await realFetch(`${S.url}${at}/upload?path=fonts/brand.woff2`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: font })).ok);
  await api("POST", `${at}/files`, { files: { "tokens.json": JSON.stringify({ color: { themes: [{ id: "light" }], tokens: [{ name: "ink", value: "#112233" }] }, type: { families: { body: "Brand, sans-serif" }, fonts: [{ family: "Brand", file: "fonts/brand.woff2", weight: 400 }] } }) } });
  const raw = (await api("GET", `${at}/look`)).fontFaces;
  assert.match(raw, /url\(["']?\/a\//);
  const d = await board([html(WORDS), { op: "set", path: "dash/look", data: { ...LOOK("Tangerine"), system: { name: "Tangerine", designSystem: sys.id } } }]);
  const inside = `;base64,${font.toString("base64")}`, got = [];
  const local = await openPage(d);
  assert.ok(local.st.frame.el.markup.includes("brand.woff2") && !local.st.frame.el.markup.includes(inside), "on a computer the address does");
  local.close();
  const p = await openPage(d, { hosted: true });
  const w = p.st.frame.el.contentWindow, post = w.postMessage;
  w.postMessage = (m) => { if (m.t === "look") got.push(m.css); post(m); };
  p.q("#dx-props").click(); await sleep(60);
  p.all("[data-ap]").find((b) => b.getAttribute("data-ap") === "dark").click();
  await until(() => got.some((css) => css.includes(inside)), "the font in the look");
  p.change(p.q(".dx-num"), "12"); await sleep(200);
  assert.ok(!JSON.stringify((await d.get()).look).includes("base64"));
  await d.write([html(WORDS + "<i>x</i>")]);
  await until(() => p.text("i") === "x", "the new page");
  assert.ok(p.st.frame.el.markup.includes(inside), "a page drawn later has it from the start");
});

test("a downloaded page holds its brand font and which filters each source uses", async () => {
  const look = { fontFaces: '@font-face{font-family:"Brand";src:url("/a/x/files/b.woff2") format("woff2")}\n@font-face{font-family:"Gone";src:url(/a/x/files/no.woff2)}' };
  const out = await withFonts(look, async (u) => (/b\.woff2/.test(u) ? "data:font/woff2;base64,AAAA" : null));
  assert.equal(out.fontFaces, '@font-face{font-family:"Brand";src:url("data:font/woff2;base64,AAAA") format("woff2")}');
  const { buildSrcdoc } = await import("../viewer/dash.js");
  const { html: h } = buildSrcdoc({ files: { "index.html": WORDS }, datasets: { sales: REGIONS, plain: { source: { kind: "store", path: "x" } } } }, { d3: "", runtime: "", results: {}, look: { ...LOOK("B"), ...out } });
  assert.match(h, /data:font\/woff2;base64,AAAA/);
  assert.deepEqual(JSON.parse(/window\.__DASH=(.*);<\/script>/.exec(h)[1]).filters, { sales: ["region"] });
});

// ---------- what went wrong, said to the person

test("Edit file: a click beside it or Escape asks before it drops what was typed", async () => {
  const d = await board([html(WORDS)]);
  const up = await csv(d.b, "towns.csv", "town,n\nKiel,1\n");
  await d.write([{ op: "set", path: "datasets/towns", data: { title: "Towns", source: { kind: "file", url: up.url, name: up.name, format: "csv" } } }]);
  const p = await openPage(d);
  p.q("#dx-sources").click(); await sleep(50);
  p.q('.dx-src[data-id="towns"]').click(); await sleep(50);
  const edit = async () => { p.q('[data-a="edit"]').click(); return until(() => p.q(".dx-edit-text"), "the editor"); };
  await edit();
  p.q("dialog.dx-edit").click();
  assert.ok(!p.q("dialog.dx-edit"), "nothing typed: it closes");
  p.input(await edit(), "town,n\nKiel,2\n");
  p.q("dialog.dx-edit").click();
  await p.answer("Cancel"); await sleep(20);
  assert.equal(p.q(".dx-edit-text")?.value, "town,n\nKiel,2\n", "beside it");
  for (const e of [{ type: "cancel" }, { type: "keydown", key: "Escape", stopPropagation() {} }]) {
    let held = false;
    p.q("dialog.dx-edit").dispatchEvent({ ...e, preventDefault() { held = true; } });
    assert.ok(held, "Escape doesn't close it by itself");
    await p.answer("Cancel"); await sleep(20);
  }
  // saved, and the answer lost: Save again asks nothing
  let n = 0;
  net.fault = (m, u) => (/dash\/write/.test(u) && !n++ ? "lost" : null);
  const save = () => p.q("dialog.dx-edit").querySelector('[data-a="save"]').click();
  save(); await until(() => /Failed to fetch/.test(p.q(".dx-req-out").textContent), "word of it");
  save(); await until(() => !p.q("dialog.dx-edit"), "saved");
  // the same for a file added
  n = 0;
  const i = p.doc.getElementById("dx-file") || (p.q("#dx-sources").click(), p.doc.getElementById("dx-file"));
  if (i) {
    i.files = [Object.assign(new Blob(["a,b\n1,2\n"]), { name: "runs.csv" })]; i.dispatchEvent({ type: "change" });
    await until(() => p.toasts().some((t) => /File added/.test(t)), "added");
    assert.deepEqual(Object.keys((await d.get()).datasets).filter((k) => /runs/.test(k)), ["runs"]);
  }
  assert.ok(i, "there is a file input");
});

test("a document whose file is damaged is said in Sources, with what to do", async () => {
  const d = await board([html(WORDS), { op: "set", path: "dash/params", data: { region: "A" } }]);
  fs.writeFileSync(path.join(S.dataDir, "artifacts", d.a.id, "project/dash/params.json"), '{"region": "A"');
  const p = await openPage(d);
  assert.ok(p.q("#dx-sources").classList.contains("dx-has-off"));
  p.q("#dx-sources").click(); await sleep(80);
  assert.match(p.q(".dx-warn").textContent, /dash\/params can.*t be read: it isn.*t valid JSON.*restore an earlier version/s);
});

test("a script that throws, and what a source that loaded has to say, are in Sources", async () => {
  const d = await board([...(await sales()), html(`${REGION}<script>nothingHere();</script>`)]);
  net.fault = (m, u) => (/source\/sales/.test(u) ? { status: 200, body: { status: "ok", columns: ["amount"], rows: [{ amount: 1 }], message: "row 3 has more cells than the header" } } : null);
  const p = await openPage(d);
  await until(() => pageErrors(p.st.report).length, "the report");
  assert.ok(p.q("#dx-sources").classList.contains("dx-has-off"));
  p.q("#dx-sources").click(); await sleep(80);
  assert.match(p.q(".dx-warn").textContent, /Something on the page didn't work.*nothingHere/s);
  p.q('.dx-src[data-id="sales"]').click(); await sleep(80);
  assert.match(p.q(".dx-off").textContent, /Row 3 has more cells than the header\./);
  assert.equal(sourceNote({ status: "error", message: "x" }), null);
  assert.equal(sourceNote({ status: "ok", message: null }), null);
});
