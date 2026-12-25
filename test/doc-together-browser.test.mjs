// Him and an agent in one doc, in a real Chrome (test/journey-kit.mjs):
//   The agent's first read shows at once in the top bar ("Claude is reading"), not only its first write.
//   An agent's change above where he is (a paragraph cut short, a list made a table) leaves his line where it was on
//   the screen, and his caret in it.
//   ⌘⇧↑ on a heading moves its section, its subsections too, above the section before it; ⌘⇧↓ back; one Undo.
//   His own Word file, back with tracked changes, dropped on the doc: they are suggestions, the words stay.
// Made-up words. Needs a Mac and Chrome (skipped without them).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { journey, skip } from "./journey-kit.mjs";
import { people } from "./over-cases.mjs";
import { readZip, zip } from "../lib/zip.mjs";

const filler = (n, w) => Array.from({ length: n }, (_, i) => `${w} ${i} of words that make the page long enough to scroll.`).join(" ");

test("an agent at work beside him: seen from its first read, his view holds, a section moves whole", { skip, timeout: 180000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-together-")));
  try {
    await journey(async (J) => {
      const MD = `## One\n\nTOP ${filler(12, "Top")}\n\n- **Apples.** Red.\n- **Pears.** Green.\n- **Plums.** Blue.\n\n${filler(6, "Mid")}\n\n## Two\n\nHERE he reads. ${filler(4, "Two")}\n\n### Two a\n\nUnder two.\n\n## Three\n\nThird part.\n\nTo do: talk to the council, ask the shop for a deal, fix the booking page\n\n${filler(20, "End")}\n`;
      const a = await J.call("/api/artifacts", { type: "doc", title: "Together" });
      await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD }, "PUT");
      const md = async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`)).markdown;
      const agent = people({ url: J.s.url }).agent({ name: "Claude" });
      const blk = (re) => `[...document.querySelectorAll(".doc-editor .blk")].find((b) => ${re}.test(b.textContent))`;
      await J.open(a.url, 1200);
      await J.click(blk(/^HERE he reads/), "his line", { at: { dx: -3, dy: 10 } });
      await J.key("Home");
      // (read in the middle of the screen, with words scrolled off above: room for the page to hold him)
      await J.run(`${blk(/^HERE he reads/)}.scrollIntoView({ block: "center" }), 1`);
      await J.wait(300);
      const y = () => J.run(`(() => { const r = getSelection().getRangeAt(0).getBoundingClientRect(); return Math.round(r.top); })()`);
      const y0 = await y();
      // Its first read: the top bar says so before anything is written.
      await agent.run("get_doc", { id: a.id });
      await J.until(`/is reading/.test(document.querySelector(".al-sign:not([hidden])")?.textContent || "")`, "the agent's read shows at once");
      // Its change above him: his line stays where it was on the screen.
      await agent.run("edit_doc", { id: a.id, edits: [{ find: `TOP ${filler(12, "Top")}`, replace: "Short now." }, { find: "- **Apples.** Red.\n- **Pears.** Green.\n- **Plums.** Blue.", replace: "| Fruit | Colour |\n| --- | --- |\n| Apples | Red, a longer cell that wraps more than the list did |\n| Pears | Green |\n| Plums | Blue |" }] });
      await J.until(`document.querySelector(".doc-editor table")`, "the table is in");
      await J.wait(800);
      const y1 = await y();
      assert.ok(Math.abs(y1 - y0) <= 4, `his line was at ${y0} on the screen, now ${y1}`);
      assert.match(await J.run(`getSelection().anchorNode.parentElement.closest(".blk").textContent`), /^HERE he reads/, "his caret is where it was");
      await J.until(`/is writing/.test(document.querySelector(".al-sign:not([hidden])")?.textContent || "") || !document.querySelector(".al-sign:not([hidden])")`, "then it is writing, or done");

      // His paragraph made into a list while his caret is at its end: the caret goes with its words, to the last item.
      await J.click(blk(/^To do: talk/), "his to-do line", { at: { dx: -3, dy: 10 } });
      await J.key("End");
      await agent.run("get_doc", { id: a.id });
      await agent.run("edit_doc", { id: a.id, edits: [{ find: "To do: talk to the council, ask the shop for a deal, fix the booking page", replace: "- Talk to the council\n- Ask the shop for a deal\n- Fix the booking page" }] });
      await J.until(`[...document.querySelectorAll(".doc-editor .blk")].some((b) => b.textContent === "Fix the booking page")`, "the list is in");
      await J.wait(500);
      assert.deepEqual(await J.run(`(() => { const s = getSelection(); return [s.anchorNode.parentElement.closest(".blk").textContent, s.anchorOffset, s.anchorNode.textContent.length]; })()`).then(([t, o, n]) => [t, o === n]), ["Fix the booking page", true], "his caret is at the end of the words it was after");

      // His own move: ⌘⇧↑ on the heading "Two" takes its section and its subsection above "One".
      await J.click(blk(/^Two$/), "the heading Two", { at: { dx: -3, dy: 8 } });
      await J.key("meta+shift+ArrowUp");
      await J.server(md, (m) => /^## Two\n\nHERE he reads[\s\S]*### Two a\n\nUnder two\.\n\n## One\n\nShort now\./.test(m), "the section Two, with Two a, is above One");
      await J.key("meta+shift+ArrowDown");
      await J.server(md, (m) => /## One[\s\S]*## Two\n\nHERE he reads[\s\S]*Under two\.\n\n## Three/.test(m), "and back down, above Three");
      await J.key("meta+shift+ArrowDown");
      await J.server(md, (m) => /## Three\n\nThird part\.[\s\S]*\n\n## Two\n\nHERE he reads[\s\S]*Under two\.\n$/.test(m), "past Three, to the end");
      await J.wait(700);
      await J.key("meta+z");
      await J.server(md, (m) => /## Two\n\nHERE he reads[\s\S]*Under two\.\n\n## Three/.test(m), "one Undo takes the last move back");

      // His Word file, sent out and back with a tracked change: dropped on the doc, it is a suggestion, not words again.
      const out = Buffer.from(await (await fetch(`${J.s.url}/api/artifacts/${a.id}/doc/export?format=docx`)).arrayBuffer());
      const files = readZip(out), doc = files.find((f) => f.name === "word/document.xml");
      const A = 'w:author="Mila Okafor" w:date="2026-12-20T10:00:00Z"';
      doc.data = Buffer.from(doc.data.toString("utf8").replace(/<w:r>(<w:rPr>(?:(?!<\/w:rPr>).)*<\/w:rPr>)?<w:t xml:space="preserve">Third part\.<\/w:t><\/w:r>/, (m, rpr = "") => `<w:r>${rpr}<w:t xml:space="preserve">Third </w:t></w:r><w:del w:id="901" ${A}><w:r>${rpr}<w:delText>part</w:delText></w:r></w:del><w:ins w:id="902" ${A}><w:r>${rpr}<w:t>section</w:t></w:r></w:ins><w:r>${rpr}<w:t xml:space="preserve">.</w:t></w:r>`));
      const p = path.join(dir, "together-mila.docx");
      fs.writeFileSync(p, zip(files));
      const before = await md();
      // (without the stream of changes, as on the hosted site: the page reads what came by itself)
      await J.b.send("Network.enable", {}, J.S);
      await J.b.send("Network.setBlockedURLs", { urls: ["*/api/events*"] }, J.S);
      await J.open(a.url, 1200);
      const [x, yy] = await J.spot(blk(/^Under two/), { dx: 10, dy: 4 });
      for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y: yy, data: { items: [], files: [p], dragOperationsMask: 1 } }, J.S);
      await J.toast("/together-mila\\.docx came back onto this doc: 1 tracked change as suggestions by Mila Okafor/", "the drop says what came back");
      assert.equal(await md(), before, "the words are as they were");
      await J.until(`[...document.querySelectorAll("button")].some((b) => b.offsetParent && /^Accept/.test(b.getAttribute("aria-label") || b.textContent.trim()))`, "her suggestion shows, to accept or reject");
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
