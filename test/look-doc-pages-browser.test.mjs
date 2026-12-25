// A picture of a doc says how many pages it prints on: an agent asked for one page made a PDF of it after every change,
// only to count them. Needs Chrome; OPENRENDER_TEST_BROWSER=0 skips it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";

const chrome = process.env.OPENRENDER_TEST_BROWSER === "0" ? null : findBrowser();
test("look_at on a doc says on how many pages it prints, as its PDF has", { skip: chrome ? false : "no Chrome here", timeout: 90000 }, async () => {
  const s = await startServer({ watch: false, browser: chrome });
  try {
    const call = async (m, p, body) => { const r = await fetch(s.url + p, { method: m, headers: { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); return r; };
    const { id } = await (await call("POST", "/api/artifacts", { type: "doc", title: "House rules" })).json(), tab = (await (await call("GET", `/api/artifacts/${id}/doc`)).json()).tabs[0].id;
    const write = async (markdown) => { const t = await (await call("GET", `/api/artifacts/${id}/doc/tabs/${tab}`)).json(); const r = await call("PUT", `/api/artifacts/${id}/doc/tabs/${tab}`, { markdown, base: t.hash }); assert.ok(r.ok, await r.text()); };
    const look = async () => { const r = await call("GET", `/api/artifacts/${id}/look`), j = await r.json(); assert.ok(r.ok, j.error); return j.what; };
    await write("# House rules\n\nShoes off at the door.\n");
    assert.match(await look(), /prints on 1 page\b/);
    await write(`# House rules\n\n${Array.from({ length: 90 }, (_, i) => `Rule ${i + 1}: leave the cottage as you found it, please.`).join("\n\n")}\n`);
    const said = Number(/prints on (\d+) pages/.exec(await look())?.[1]);
    const pages = Number((await call("GET", `/api/artifacts/${id}/doc/export?format=pdf`)).headers.get("x-openrender-pages"));
    assert.ok(said > 1, `${said}`);
    assert.equal(said, pages, "as many as its PDF");
  } finally { await s.stop(); }
});
