// A doc with a sheet's chart whose sheet has newer numbers, about to go out (Word here): asked first in the words a deck
// has (viewer/old-figures.js), Cancel doesn't go on, Take them, then go on puts the sheet's numbers in first. Made-up
// numbers. Real Chrome (journey-kit).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { writeChart, readChart } from "../viewer/doc-art.js";

test("a doc's Word export with a chart behind its sheet: asked first, Cancel, then Take them, then go on", { skip, timeout: 180000 }, async () => {
  await journey(async (J) => {
    const rid = (await J.call("/api/artifacts", { type: "sheet", title: "Made-up bakery sales" })).id;
    await J.call(`/api/artifacts/${rid}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Month", "Bread"], ["Jan", 10], ["Feb", 20]] }, { op: "chart.add", type: "bar", range: "A1:B3", title: "Bread by month", id: "c1" }] });
    const sid = (await J.call(`/api/artifacts/${rid}/sheet/values?range=A1`)).sheet.id;
    const doc = (await J.call("/api/artifacts", { type: "doc", title: "Bakery report" })).id;
    const tab = (await J.call(`/api/artifacts/${doc}/doc`)).tabs[0].id;
    const md = `# Report\n\n\`\`\`chart\n${writeChart({ type: "bar", title: "Bread by month", id: "k1", from: `${rid}/${sid}/c1`, rows: [["Month", "Bread"], ["Jan", "10"], ["Feb", "20"]] })}\n\`\`\`\n\nThe end.\n`;
    await J.call(`/api/artifacts/${doc}/doc/tabs/${tab}`, { markdown: md }, "PUT");
    await J.call(`/api/artifacts/${rid}/sheet/ops`, { ops: [{ op: "cells.set", at: "B3", values: [[25]] }] });
    const rows = async () => { const t = (await J.call(`/api/artifacts/${doc}/doc/tabs/${tab}`)).markdown; return readChart(/```chart\n([\s\S]*?)\n```/.exec(t)[1]).rows; };
    await J.open(`/a/${doc}`);
    await J.until(`!!document.querySelector("figure.art")`, "the chart in the doc");
    await J.menu("Export", "Word (.docx)");
    await J.until(`!!document.querySelector("dialog.oa-dialog[open]")`, "asked before it goes out");
    assert.match(await J.run(`document.querySelector("dialog.oa-dialog").innerText`), /A chart in this doc no longer matches its sheet “Made-up bakery sales”[\s\S]*the chart “Bread by month”\. Take the sheet's numbers first\?/);
    await J.run(`[...document.querySelectorAll("dialog.oa-dialog button")].find((x) => x.textContent.trim() === "Cancel").click()`);
    await J.wait(600);
    assert.deepEqual((await rows())[2], ["Feb", "20"], "nothing changed");
    await J.menu("Export", "Word (.docx)");
    await J.until(`!!document.querySelector("dialog.oa-dialog[open]")`, "asked again");
    await J.run(`[...document.querySelectorAll("dialog.oa-dialog button")].find((x) => x.textContent.trim() === "Take them, then go on").click()`);
    await J.server(rows, (r) => r[2][1] === "25", "the sheet's numbers in the doc");
  });
});
