// A file's card on the home page: a code file's first lines from their first letter (long lines were cut at both ends), a
// Markdown file as its page, with its heading, bold words and tick boxes. A real Chrome (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

test("a code file's card starts where its lines start; a Markdown file's card is its page", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const file = async (title, language, text) => { const id = (await J.call("/api/artifacts", { type: "code", kind: "code", language, title })).id; await J.call(`/api/artifacts/${id}/code`, { text }, "PUT"); return id; };
    await file("beds.py", "python", "def water(bed, days=7):\n    return f\"Water {bed} every {days} days, in the evening when the sun is off it, not before\"\n");
    await file("notes.md", "markdown", "# Bed notes\n\nThe north bed is **dry** in May. Water it twice a week, in the evening when the sun is off it.\n\n- [ ] Buy a hose\n- [x] Weed the path\n");
    const list = await J.call("/api/artifacts");
    assert.deepEqual(list.find((a) => a.title === "notes.md").preview.page, { title: "Bed notes", lines: [{ k: "p", t: "The north bed is dry in May. Water it twice a week, in the evening when the sun is off it." }, { k: "check", t: "Buy a hose" }, { k: "check", t: "Weed the path", c: 1 }] });
    assert.equal(list.find((a) => a.title === "beds.py").preview.page, undefined);
    await J.open("/", 1200);
    await J.shot("home-file-cards");
    const at = await J.until(`(() => { const s = document.querySelector("#results .codesheet"), p = s?.querySelector("pre"); if (!p) return null; const a = s.getBoundingClientRect(), r = document.createRange(); r.setStart(p.firstChild.nodeType === 3 ? p.firstChild : p.firstChild.firstChild, 0); r.setEnd(r.startContainer, 1); const b = r.getBoundingClientRect(); return [a.left, b.left, a.top, b.top]; })()`, "the code file's card");
    assert.ok(at[1] >= at[0] + 5 && at[1] < at[0] + 30, `its first letter is on the card: ${at}`);
    assert.deepEqual(await J.run(`(() => { const s = document.querySelector("#results .docsheet"); return [s.querySelector(".dt").textContent, ...[...s.querySelectorAll(".dl")].map((x) => x.textContent)]; })()`), ["Bed notes", "The north bed is dry in May. Water it twice a week, in the evening when the sun is off it.", "☐ Buy a hose", "☑ Weed the path"]);
    await J.shot("home-file-cards");
  });
});
