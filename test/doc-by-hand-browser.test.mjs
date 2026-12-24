// A doc written by hand the way someone used to Google Docs, Notion and Word goes, in a real Chrome with real mouse,
// keys, clipboard and file drops (test/journey-kit.mjs): what they found that moved, did nothing or was lost.
//   Files dropped on the words or beside them go between lines (a word is never cut in two) as what they are: a
//   picture, a .csv as a table, a Word file's words; a PDF says in one line why it isn't added; the page stays.
//   Pasted: a web page's pictures that don't come along are said; Word's list marks don't stay in the words.
//   ⇧⌘H opens Find with Replace, and Tab goes from what to find to what to put instead.
//   "``` " makes a code block without a space in it; Down from its last line, at the doc's end, gets out of it.
//   Backspace at the start of a line under a table goes into the table's last cell. Quotes typed come out curly.
//   Export has Print. A toast's Undo takes back only the step it is about.
// Made-up words. Needs a Mac and Chrome (skipped without them).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { journey, skip } from "./journey-kit.mjs";

function png(w = 40, h = 30) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const o = y * (w * 3 + 1) + 1 + x * 3; raw[o] = 200; raw[o + 1] = 120 + y; raw[o + 2] = 60; }
  const table = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let x = 0xffffffff; for (const v of b) x = table[(x ^ v) & 255] ^ (x >>> 8); return (x ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
  const ih = Buffer.alloc(13); ih.writeUInt32BE(w, 0); ih.writeUInt32BE(h, 4); ih[8] = 8; ih[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ih), chunk("IDAT", zlib.deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

test("a doc by hand: drops, pastes, find and replace, code blocks, under a table, Print", { skip, timeout: 240000 }, async () => {
  const dir = path.resolve(fs.mkdtempSync(path.join(os.tmpdir(), "or-doc-by-hand-")));      // (Chrome reads the dropped files by this path)
  try {
    await journey(async (J) => {
      const file = (name, body) => { const p = path.join(dir, name); fs.writeFileSync(p, body); return p; };
      // a Word file, from the app's own export
      const src = await J.call("/api/artifacts", { type: "doc", title: "Letter" });
      await J.call(`/api/artifacts/${src.id}/doc/tabs/t1`, { markdown: "# Letter to the council\n\nDear council, we ask for the lot.\n" }, "PUT");
      const docx = file("letter.docx", Buffer.from(await (await fetch(`${J.s.url}/api/artifacts/${src.id}/doc/export?format=docx`)).arrayBuffer()));
      const files = { png: file("plan.png", png()), csv: file("budget.csv", 'Item,Cost\nSeeds,40\n"Tools, big",120\n'), docx, pdf: file("flyer.pdf", "%PDF-1.4\n%%EOF\n") };

      const a = await J.call("/api/artifacts", { type: "doc", title: "Proposal" });
      const MD = "# Proposal\n\nFirst paragraph of the proposal with some words in it.\n\nSecond paragraph.\n\nThird paragraph.\n";
      await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`, { markdown: MD }, "PUT");
      const md = async () => (await J.call(`/api/artifacts/${a.id}/doc/tabs/t1`)).markdown;
      const blk = (re) => `[...document.querySelectorAll(".doc-editor .blk")].find((b) => ${re}.test(b.textContent))`;
      const drop = async (p, [x, y]) => {
        const data = { items: [], files: [p], dragOperationsMask: 1 };
        for (const type of ["dragEnter", "dragOver", "drop"]) await J.b.send("Input.dispatchDragEvent", { type, x, y, data }, J.S);
      };
      const clearToasts = () => J.run(`document.querySelectorAll(".toast").forEach((t) => t.remove()), 1`);
      await J.open(a.url, 1200);
      const url = await J.run("location.pathname");

      // A picture dropped on the middle of a line: after that line, its words whole.
      await drop(files.png, await J.spot(blk(/^First paragraph/), { dx: 150, dy: -6 }));
      await J.server(md, (m) => /First paragraph of the proposal with some words in it\.\n\n!\[[^\]]*\]\(assets\/[^)]+\)\n\nSecond paragraph/.test(m), "the picture goes after the line, the line's words whole");
      // Beside the words, at the height of the second paragraph's lower half: after it. The page stays the doc.
      const second = await J.spot(blk(/^Second paragraph/), { dx: 0, dy: -3 });
      await drop(files.csv, [Math.max(10, second[0] - 140), second[1]]);
      await J.server(md, (m) => /Second paragraph\.\n\n\| Item \| Cost \|\n\| --- \| --- \|\n\| Seeds \| 40 \|\n\| Tools, big \| 120 \|\n\nThird/.test(m), "a .csv dropped beside the words is a table after that line");
      await J.toast("/budget\\.csv: a table of 3 rows/", "the drop says what it put in");
      assert.equal(await J.run("location.pathname"), url, "the page stays on the doc");
      // A Word file: its words, where it was dropped.
      await clearToasts();
      await drop(files.docx, await J.spot(blk(/^Third paragraph/), { dx: 40, dy: -2 }));
      await J.server(md, (m) => /Third paragraph\.\n\n# Letter to the council\n\nDear council, we ask for the lot\./.test(m), "a Word file's words go in after the line");
      await J.toast("/letter\\.docx: \\d+ words? put in/", "the Word file's drop says so");
      // A PDF: one line says why it isn't added; nothing changes.
      await clearToasts();
      const before = await md();
      await drop(files.pdf, await J.spot(blk(/^Second paragraph/), { dx: 20, dy: 6 }));
      await J.toast("/flyer\\.pdf not added: a doc takes pictures/", "a PDF dropped is said, not lost without a word");
      await J.wait(600);
      assert.equal(await md(), before, "the PDF changed nothing");
      assert.equal(await J.run("location.pathname"), url);

      // Pasted from a web page with a picture on it: the picture that doesn't come along is said.
      await clearToasts();
      await J.click(blk(/^Dear council/), "the last line", { at: { dx: -3, dy: 10 } });
      await J.key("End");
      await J.key("Enter");
      await J.clipboard({ html: `<h2>Why gardens</h2><p>Gardens <b>help</b>.</p><img src="https://example.org/pic.jpg" alt="A garden">`, text: "Why gardens\nGardens help." });
      await J.paste();
      await J.server(md, (m) => m.includes("## Why gardens\n\nGardens **help**."), "the page's words are pasted");
      await J.toast("/A picture on what you copied didn't come along/", "the picture left behind is said");
      // From Word, a list whose marks Word didn't say to ignore: no "·" in the words.
      await J.key("meta+End");
      await J.key("Enter");
      await J.clipboard({ html: `<html xmlns:o="urn:schemas-microsoft-com:office:office"><body><!--StartFragment--><p class=MsoListParagraphCxSpFirst style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>Seeds and soil<o:p></o:p></p><p class=MsoListParagraphCxSpLast style='text-indent:-18.0pt;mso-list:l0 level1 lfo1'><![if !supportLists]><span style='font-family:Symbol'>·<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;</span></span><![endif]>Tools<o:p></o:p></p><!--EndFragment--></body></html>`, text: "Seeds and soil\nTools" });
      await J.paste();
      await J.server(md, (m) => /\n- Seeds and soil\n- Tools\n/.test(m), "Word's list comes in as a list without its marks in the words");

      // "``` " then code, Down at the doc's end: out of the code, on a line of its own.
      await J.key("meta+End");
      await J.key("Enter");
      await J.key("Enter");
      await J.type("``` ");
      await J.type("cost = 40");
      await J.key("ArrowDown");
      await J.type("After the code.");
      await J.server(md, (m) => /\n```\ncost = 40\n```\n\nAfter the code\.\n$/.test(m), "no space starts the code, and Down gets out of it");

      // Backspace at the start of a line with words under a table: into the table's last cell, nothing joined.
      const was = await md();
      await J.click(blk(/^Third paragraph/), "the line under the table", { at: { dx: 2, dy: 10 } });
      await J.key("Home");
      await J.key("Backspace");
      await J.until(`getSelection().anchorNode?.parentElement?.closest("td, th")?.textContent === "120"`, "the caret is in the table's last cell");
      await J.type("0");
      await J.server(md, (m) => m.includes("| Tools, big | 1200 |") && m.replace("1200", "120") === was, "typing goes on in that cell, the line under it as it was");

      // Quotes typed come out curly, as in Google Docs and Word; ⌘Z right after one gives the straight one back.
      await J.click(blk(/^Gardens help/), "a line", { at: { dx: -3, dy: 10 } });
      await J.key("End");
      await J.type(` "Yes," we said. It's done.`);
      await J.server(md, (m) => m.includes("Gardens **help**. \u201cYes,\u201d we said. It\u2019s done."), "curly quotes and an apostrophe");
      await J.type(` "`);
      await J.key("meta+z");
      await J.type("x");
      await J.server(md, (m) => m.includes("It\u2019s done. \"x"), "⌘Z right after a quote gives the straight one back");

      // ⇧⌘H: Find with Replace; Tab goes to what to put instead; All replaces every match.
      await J.key("meta+shift+h");
      await J.until(`document.activeElement?.matches("#find-bar input[type=search]") && !document.querySelector("#find-bar .rrow")?.hidden`, "⇧⌘H opens find with replace");
      await J.type("paragraph");
      await J.wait(500);
      await J.key("Tab");
      await J.until(`document.activeElement?.matches("#find-bar .rrow input")`, "Tab goes from Find to Replace with");
      await J.type("part");
      await J.click(`document.querySelector('#find-bar [data-f="all"]')`, "Replace all");
      await J.server(md, (m) => !m.includes("paragraph") && m.includes("Second part.") && m.includes("Third part."), "every match replaced with what was typed");
      await J.key("Escape");

      // A toast's Undo takes back only the step it is about: right after the drop it takes the table out again; once
      // words were typed since, it says it can't and leaves both (it took back the words instead).
      const tables = (m) => m.split("| Item | Cost |").length - 1;
      await clearToasts();
      const plain = await md();
      await drop(files.csv, await J.spot(blk(/^After the code/), { dx: 20, dy: -2 }));
      await J.server(md, (m) => tables(m) === tables(plain) + 1, "the table dropped at the end");
      await J.toastAction("/budget\\.csv: a table/", "its toast has Undo");
      await J.server(md, (m) => m === plain, "the toast's Undo right away takes the table out");
      await clearToasts();
      await drop(files.csv, await J.spot(blk(/^After the code/), { dx: 20, dy: -2 }));
      await J.server(md, (m) => tables(m) === tables(plain) + 1, "dropped again");
      await J.click(blk(/^After the code/), "the line above it", { at: { dx: -3, dy: 10 } });
      await J.key("End");
      await J.type(" More words.");
      await J.server(md, (m) => m.includes("After the code. More words."), "words typed after the drop");
      await J.toastAction("/budget\\.csv: a table/", "its toast's Undo, later");
      await J.toast("/Couldn't undo that: something changed since/", "it says it can't");
      await J.wait(500);
      const now = await md();
      assert.ok(now.includes("After the code. More words.") && tables(now) === tables(plain) + 1, "the words typed and the table both stay");
      await J.key("meta+z");
      await J.server(md, (m) => !m.includes("More words.") && tables(m) === tables(plain) + 1, "⌘Z takes back the words, the last step");

      // Print, in Export.
      const rows = await J.menuRows();
      assert.ok(rows.some(([p]) => p.join(" > ") === "Export > Print…"), "Export has Print…");
    });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
