// An import says which other addresses the design or doc loads from as it opens: a quiet note, not something left out.
// Links to click are no load and aren't named.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { zip } from "../lib/zip.mjs";
import { hostsIn, outsideLine } from "../lib/outside-hosts.mjs";
import { imported } from "../mcp/file-tools.mjs";
import { startServer } from "./helpers.mjs";

let S;
before(async () => { S = await startServer({ watch: false }); });
after(async () => { await S?.stop(); });
const send = async (file, body) => { const r = await fetch(`${S.url}/api/artifacts/import?file=${encodeURIComponent(file)}`, { method: "POST", headers: { "content-type": "application/zip" }, body }); return { status: r.status, body: await r.json() }; };

test("the hosts a page loads from: scripts, styles, fonts, pictures, frames, a meta refresh; not its links", () => {
  const html = `<!doctype html><html><head>
    <link rel="stylesheet" href="https://fonts.example.com/css?family=Inter">
    <script src="//cdn.example.net/lib.js"></script>
    <meta http-equiv="refresh" content="5; url=https://away.example.org/">
    <style>@import "https://styles.example.com/a.css"; body { background: url('https://pics.example.com/bg.png'); }</style>
  </head><body>
    <img src="photo.png" srcset="https://img.example.com/a.png 1x, https://img2.example.com/b.png 2x">
    <iframe src="https://frame.example.com/embed"></iframe>
    <a href="https://link.example.com/">a link</a> <img src="./local.png"> <img src="/assets/x.png">
  </body></html>`;
  assert.deepEqual([...hostsIn(html)].sort(), ["away.example.org", "cdn.example.net", "fonts.example.com", "frame.example.com", "img.example.com", "img2.example.com", "pics.example.com", "styles.example.com"]);
  assert.deepEqual([...hostsIn("![a cat](https://cats.example.com/1.jpg) and [a link](https://link.example.com)")], ["cats.example.com"]);
  assert.equal(outsideLine(new Set()), null);
  assert.equal(outsideLine(new Set(["b.example.com", "a.example.com"])), "As it opens it loads from other addresses: a.example.com, b.example.com. Those load only while you're online.");
  assert.match(outsideLine(new Set(["1.example", "2.example", "3.example", "4.example", "5.example", "6.example", "7.example"])), /5\.example and 2 more\./);
});

test("a design imported from a .zip names the hosts its boards and styles load from; one that loads nothing from outside says nothing", async () => {
  const board = (body, head = "") => `<!doctype html><html><head><script src="./support.js"></script>${head}</head><body>${body}</body></html>`;
  const out = await send("outside.zip", zip([
    { name: "project/Home.dc.html", data: board('<h1>Home</h1><a href="https://link.example.com/">a link</a>', '<link rel="stylesheet" href="https://fonts.example.com/css2?family=Inter"><link rel="stylesheet" href="styles.css">') },
    { name: "project/About.dc.html", data: board('<img src="https://img.example.com/team.jpg">') },
    { name: "project/styles.css", data: "body { background: url(//pics.example.net/bg.png) }" },
  ]));
  assert.equal(out.status, 201, JSON.stringify(out.body));
  assert.deepEqual(out.body.skipped, []);
  assert.deepEqual(out.body.notes, ["As it opens it loads from other addresses: fonts.example.com, img.example.com, pics.example.net. Those load only while you're online."]);
  assert.match(imported({ ...out.body, type: "design", title: "Outside", id: out.body.id }, "url"), /Good to know: As it opens it loads from other addresses: fonts\.example\.com/);
  const own = await send("own.zip", zip([{ name: "project/Home.dc.html", data: board('<h1>Home</h1><a href="https://link.example.com/">a link</a>') }]));
  assert.equal(own.status, 201);
  assert.deepEqual(own.body.notes, []);
});

test("a doc imported from Markdown names the hosts its pictures load from", async () => {
  const out = await send("trip.md", Buffer.from("# Trip\n\n![The lake](https://pics.example.com/lake.jpg)\n\nSee [the map](https://maps.example.com/x).\n"));
  assert.equal(out.status, 201, JSON.stringify(out.body));
  assert.deepEqual(out.body.notes, ["As it opens it loads from another address: pics.example.com. Those load only while you're online."]);
  assert.match(imported({ ...out.body, type: "doc" }, "url"), /Good to know: As it opens it loads from another address: pics\.example\.com/);
});
