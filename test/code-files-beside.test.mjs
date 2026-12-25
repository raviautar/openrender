// A web page in several files: <link href="style.css"> and <script src="app.js"> load the code files of those titles in
// the page's folder, from its frame's own address; the page's read names them, and its download has them inside.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";

let S;
const call = async (method, p, body) => {
  const r = await fetch(S.url + p, { method, headers: body ? { "content-type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json();
  assert.ok(r.ok, `${method} ${p}: ${JSON.stringify(j)}`);
  return j;
};
const make = async (kind, title, text, language) => {
  const a = await call("POST", "/api/artifacts", { type: "code", kind, title, ...(language ? { language } : {}) });
  await call("PUT", `/api/artifacts/${a.id}/code`, { text });
  return a.id;
};
const get = (p, dest = "style") => fetch(S.url + p, { headers: { "sec-fetch-dest": dest, "sec-fetch-mode": "no-cors", "sec-fetch-site": "cross-site" } });

const PAGE = `<!doctype html>
<html><head><link rel="stylesheet" href="style.css"><script src="./app.js" defer></script><script src="data.js"></script></head>
<body><p id="out">0</p></body></html>`;
let page, css, js, stray;

before(async () => {
  S = await startServer({ watch: false, browser: null });
  page = await make("html", "Tip splitter", PAGE);
  css = await make("code", "style.css", "body { background: #123456 }", "css");
  js = await make("code", "app.js", "document.getElementById('out').textContent = '</script> 7';", "javascript");
  await call("POST", "/api/folders", { name: "Tip", renders: [page, css, js] });
  stray = await make("code", "style.css", "body { background: red }", "css");     // outside the folder: never taken
});
after(() => S?.stop());

test("the frame loads each file from the page's folder, as its own type", async () => {
  const r = await get(`/a/${page}/run/style.css`);
  assert.equal(r.status, 200);
  assert.match(r.headers.get("content-type"), /^text\/css/);
  assert.equal(r.headers.get("cache-control"), "no-store");
  assert.equal(await r.text(), "body { background: #123456 }");
  const s = await get(`/a/${page}/run/app.js`, "script");
  assert.equal(s.status, 200);
  assert.match(s.headers.get("content-type"), /^text\/javascript/);
});

test("a name with no file beside it, a page opened as a document, and another type are refused", async () => {
  const none = await get(`/a/${page}/run/data.js`, "script");
  assert.equal(none.status, 404);
  assert.match(await none.text(), /no code file titled data\.js/);
  assert.equal((await get(`/a/${page}/run/style.css`, "document")).status, 403);
  assert.equal((await get(`/a/${page}/run/notes.md`)).status, 404);
  assert.equal((await get(`/a/${css}/run/style.css`)).status, 404, "a code file has no files beside it");
});

test("an archived file is not taken", async () => {
  const old = await make("code", "app.js", "/* older */", "javascript");
  await call("PATCH", `/api/artifacts/${old}`, { folder: "Tip" });
  await call("PATCH", `/api/artifacts/${old}`, { archived: true });
  assert.equal(await (await get(`/a/${page}/run/app.js`, "script")).text(), "document.getElementById('out').textContent = '</script> 7';");
});

test("the frame's policy lets its own folder in, and no other render's", async () => {
  const r = await fetch(`${S.url}/a/${page}/run/`, { headers: { "sec-fetch-dest": "iframe", "sec-fetch-mode": "navigate", "sec-fetch-site": "same-origin" } });
  assert.equal(r.status, 200);
  const csp = r.headers.get("content-security-policy"), allow = r.headers.get("connection-allowlist");
  const own = `/a/${page}/run/`;
  assert.match(csp, new RegExp(`script-src [^;]*${own}`));
  assert.match(csp, new RegExp(`style-src [^;]*${own}`));
  assert.ok(allow.includes(`${own}*`), allow);
  assert.ok(!csp.includes(`/a/${css}/`));
});

test("reading the page names its files and which render each is", async () => {
  const c = await call("GET", `/api/artifacts/${page}/code`);
  assert.deepEqual(c.files, [{ name: "style.css", id: css }, { name: "app.js", id: js }, { name: "data.js", id: null }]);
  const plain = await call("GET", `/api/artifacts/${css}/code`);
  assert.equal(plain.files, undefined);
});

test("the download is one page with its files inside, where they would have run", async () => {
  const r = await fetch(`${S.url}/api/artifacts/${page}/code/download`);
  const t = await r.text();
  assert.match(t, /<style>\nbody \{ background: #123456 \}\n<\/style>/);
  assert.ok(!t.includes('href="style.css"'));
  assert.ok(!t.includes("app.js"), "the deferred script is inside, without its src");
  assert.match(t, /<script>\n[^]*<\\\/script> 7[^]*<\/script>\n<\/body>/, "a deferred script runs at the end of the body; its own </script> is escaped");
  assert.ok(t.includes('<script src="data.js"></script>'), "one with no file beside it stays as it was");
  assert.ok(!t.includes("red"));
});

test("a script with $' and $& in it is in the download as it was written", async () => {
  const text = "const money = (n) => '$' + n.toFixed(2);\nconst esc = (t) => t.replace(/[.*+?]/g, \"\\\\$&\");\n";
  const js = await make("code", "money.js", text, "javascript");
  const bill = await make("html", "Bill", '<!doctype html>\n<html><head><script src="money.js" defer></script></head>\n<body><p>1</p></body></html>');
  await call("POST", "/api/folders", { name: "Bills", renders: [bill, js] });
  const out = await (await fetch(`${S.url}/api/artifacts/${bill}/code/download`)).text();
  assert.ok(out.includes(text.trim()), out);
  assert.equal(out.match(/<\/html>/g).length, 1);
});

test("a file's download keeps its title as its name, once: style.css, not style.css.css", async () => {
  const name = async (id) => /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec((await fetch(`${S.url}/api/artifacts/${id}/code/download`)).headers.get("content-disposition"))?.[1];
  assert.equal(decodeURIComponent(await name(css)), "style.css");
  assert.equal(decodeURIComponent(await name(js)), "app.js");
  assert.equal(decodeURIComponent(await name(page)), "Tip splitter.html");
});
