// A Markdown file's ··· menu: Export has Word, PDF, HTML and the file itself; Turn into, Doc makes a doc beside it and opens
// it. On a phone's width too. A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const make = async (J) => { const id = (await J.call("/api/artifacts", { type: "code", kind: "code", language: "markdown", title: "notes.md" })).id; await J.call(`/api/artifacts/${id}/code`, { text: "# Bed notes\n\nThe north bed is **dry** in May.\n" }, "PUT"); return id; };

test("a Markdown file out as Word and PDF, and turned into a doc", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await make(J);
    await J.open(`/a/${id}`, 1200);
    const menu = async (sub) => { await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row(sub), sub); };
    await menu("Export");
    const word = await J.download(() => J.click(row("Word"), "Word"), "the Word file");
    assert.equal(word.name, "Bed notes.docx"); assert.equal(word.bytes.subarray(0, 2).toString(), "PK");
    await menu("Export");
    const pdf = await J.download(() => J.click(row("PDF"), "PDF"), "the PDF", 60000);
    assert.equal(pdf.name, "Bed notes.pdf"); assert.equal(pdf.bytes.subarray(0, 5).toString(), "%PDF-");
    await menu("Turn into");
    await J.click(row("Doc"), "Doc");
    await J.until(`document.body.classList.contains("is-doc") || !!document.querySelector(".doc-editor")`, "the doc opens", 15000);
    await J.until(`/The north bed is dry in May/.test(document.querySelector(".doc-editor")?.innerText || "")`, "with the file's words");
    assert.match(await J.run(`document.title`), /^Bed notes · /, "called by the file's own heading, with no (doc) after it");
  });
});

test("on a phone the same rows are there", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const id = await make(J);
    await J.open(`/a/${id}`, 1200);
    await J.click(`document.querySelector("#more-btn")`, "the ··· menu"); await J.click(row("Export"), "Export");
    const word = await J.download(() => J.click(row("Word"), "Word"), "the Word file");
    assert.equal(word.name, "Bed notes.docx");
  }, { width: 390, height: 844 });
});
