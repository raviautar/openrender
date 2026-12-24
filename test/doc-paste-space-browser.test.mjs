// Words pasted after a word keep the space they start with, as plain text and as a web page's HTML; at the start of
// a line or after a space they don't add one. A real Chrome, real keys and clipboard (test/journey-kit.mjs).
import { test } from "node:test";
import { journey, skip } from "./journey-kit.mjs";

test("words pasted after a word keep their leading space", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "doc", title: "Paste spaces" });
    const tab = (await J.call(`/api/artifacts/${a.id}/doc`)).tabs[0].id;
    await J.call(`/api/artifacts/${a.id}/doc/tabs/${tab}`, { markdown: "Fresh rye\n\nOat buns \n" }, "PUT");
    const md = async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/${tab}`)).markdown;
    const end = async (i) => { await J.click(`[...document.querySelectorAll(".doc-editor .blk")][${i}]`, `line ${i + 1}`, { at: { dx: -4, dy: 12 } }); await J.key("End"); };
    await J.open(a.url);

    await end(0);
    await J.clipboard({ text: " and spelt" });
    await J.paste();
    await J.server(md, (m) => m.startsWith("Fresh rye and spelt\n"), "plain words after a word keep their space");
    await J.clipboard({ html: '<meta charset="utf-8"><span style="color:#000"> baked today</span>', text: " baked today" });
    await J.paste();
    await J.server(md, (m) => m.startsWith("Fresh rye and spelt baked today\n"), "a web page's words after a word keep their space");
    await J.clipboard({ text: "  two lines\n  of words" });
    await J.paste();
    await J.server(md, (m) => /^Fresh rye and spelt baked today two lines\n+of words\n/.test(m), "several lines: the first joins with one space, the next starts clean");

    await end(2);
    await J.clipboard({ text: " with seeds" });
    await J.paste();
    await J.server(md, (m) => /Oat buns with seeds/.test(m) && !/buns {2}with/.test(m), "after a space no second one");
  });
});
