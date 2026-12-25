// A web page with libraries from the web opens in a Chrome without a connection, once they are kept beside it
// (lib/code-libs.mjs): a script with its hash, an import map, a module that names the next one, a style with its font. The
// web is a made-up one, asked by the server alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import { journey, skip } from "./journey-kit.mjs";

const LIB = "window.Lib = 'the library';"
const WEB = {
  "https://cdnjs.cloudflare.com/ajax/libs/lib/1.0.0/lib.min.js": ["application/javascript", LIB],
  "https://unpkg.com/shapes@1/build/shapes.module.js": ["text/javascript", `import { side } from "./side.js"; export const box = side * 3;`],
  "https://unpkg.com/shapes@1/build/side.js": ["text/javascript", "export const side = 2;"],
  "https://cdn.jsdelivr.net/npm/sum@1/+esm": ["application/javascript", `export{sum}from"/npm/inner@1/+esm";`],
  "https://cdn.jsdelivr.net/npm/inner@1/+esm": ["application/javascript", "export const sum=(a,b)=>a+b;"],
  "https://fonts.googleapis.com/css2?family=Boat&display=swap": ["text/css", "@font-face { font-family: Boat; src: url(https://fonts.gstatic.com/s/boat.woff2) format('woff2'); }"],
  "https://fonts.gstatic.com/s/boat.woff2": ["font/woff2", "wOF2, not a real one"],
};
const PAGE = `<!doctype html><html><head><title>Boats</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Boat&display=swap">
<script src="https://cdnjs.cloudflare.com/ajax/libs/lib/1.0.0/lib.min.js" integrity="sha384-${crypto.createHash("sha384").update(LIB).digest("base64")}" crossorigin="anonymous"></script>
<script type="importmap">{"imports": {"shapes": "https://unpkg.com/shapes@1/build/shapes.module.js"}}</script></head>
<body><p id="out" style="font-family: Boat">…</p><script type="module">
import { box } from "shapes"; import { sum } from "https://cdn.jsdelivr.net/npm/sum@1/+esm";
await document.fonts.load("16px Boat").catch(() => {});
if (Lib + box + sum(1, 2) !== "the library63") throw new Error("not all here");
document.getElementById("out").textContent = "All here";
</script></body></html>`;

test("the page runs without a connection, says a library that isn't there by its own address, and gets them again", { skip, timeout: 90000 }, async () => {
  let on = true, asked = 0;
  const webFetch = async (url) => { asked++; if (!on || !WEB[url]) throw new Error("no connection"); return { buf: Buffer.from(WEB[url][1]), type: WEB[url][0], url }; };
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "code", kind: "html", title: "Boats" });
    await J.call(`/api/artifacts/${a.id}/code`, { text: PAGE }, "PUT");
    const run = async () => { await J.open(`/a/${a.id}`); let r; for (let i = 0; i < 60; i++) { r = await J.call(`/api/artifacts/${a.id}/code/report`); if (r.ran && (r.watched >= 3 || !r.ok)) break; await J.wait(150); } return r; };
    assert.deepEqual((await run()).errors, []);
    assert.deepEqual((await J.call(`/api/artifacts/${a.id}/code/libs`)).kept.hosts.sort(), ["cdn.jsdelivr.net", "cdnjs.cloudflare.com", "fonts.googleapis.com", "fonts.gstatic.com", "unpkg.com"]);
    const first = asked;
    on = false;
    assert.deepEqual((await run()).errors, []);
    assert.equal(asked, first, "the web isn't asked again");
    await J.click(`document.querySelector("#more-btn")`, "the menu");
    await J.click(`[...document.querySelectorAll(".menu [role^=menuitem]")].find((x) => /^Libraries/.test(x.textContent.trim()))`, "Libraries");
    await J.until(`/Kept beside this page/.test(document.querySelector(".menu.sub")?.textContent) && /unpkg\\.com/.test(document.querySelector(".menu.sub").textContent)`, "the menu says what is kept");
    await J.click(`[...document.querySelectorAll(".menu.sub [role^=menuitem]")].find((x) => /^Get them again/.test(x.textContent.trim()))`, "Get them again");
    await J.wait(500);
    assert.deepEqual((await run()).errors, [], "without a connection the copies stay");
    assert.ok(asked > first);
    await J.call(`/api/artifacts/${a.id}/code`, { text: PAGE.replace("lib/1.0.0", "lib/2.0.0"), base: (await J.call(`/api/artifacts/${a.id}/code`)).hash }, "PUT");
    const r = await run();
    assert.ok(r.errors.some((e) => /A script didn't load: https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/lib\/2\.0\.0\/lib\.min\.js/.test(e.message)), JSON.stringify(r.errors));
  }, { server: { webFetch }, flags: ["--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1"] });
});
