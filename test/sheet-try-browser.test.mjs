// Other numbers tried in a sheet with sliders, by hand: the grid and the result follow, the sheet on the server doesn't,
// closing the panel puts everything back, Keep is one step with one Undo, and what somebody else writes meanwhile stays.
// A real Chrome, a real mouse (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const row = (label) => `[...document.querySelectorAll(".menu [role^=menuitem]")].find((b) => (b.querySelector(".label")?.firstChild?.textContent || b.textContent).trim() === ${JSON.stringify(label)})`;
const go = async (J, a) => { await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.key("meta+a"); await J.type(a); await J.key("Enter"); await J.until(`document.querySelector(".sx-name").value === ${JSON.stringify(a)} && !document.activeElement.classList.contains("sx-name")`, `at ${a}`); };
const cell = async (J, a) => { await go(J, a); await J.key("F2"); const at = await J.until(`(() => { const r = document.querySelector(".sx-editor").getBoundingClientRect(); return r.width ? [r.left + 12, r.top + r.height / 2] : null; })()`, "the editor on it"); await J.key("Escape"); return at; };
const made = async (J) => { const id = (await J.call("/api/artifacts", { type: "sheet", title: "Garden stall" })).id; const r = await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Money", 110], ["VAT", 0.2], ["With VAT", "=B1*(1+B2)"], ["Stall", 60], ["Left over", "=B3-B4"]] }] }); assert.ok(!r.error, JSON.stringify(r).slice(0, 200)); return id; };
const kept = async (J, id) => Object.values((await J.call(`/api/artifacts/${id}/sheet`)).sheets)[0].cells;
const out = `[...document.querySelectorAll(".sx-try .ty-out")].map((x) => [x.querySelector("b").textContent, x.querySelector(".tr-val").textContent, x.querySelector("small").textContent])`;
const slide = async (J, i, to) => { const b = await J.run(`(() => { const r = document.querySelectorAll(".sx-try input[type=range]")[${i}].getBoundingClientRect(); return [r.left, r.right, r.top + r.height / 2]; })()`), x = (k) => b[0] + 8 + (b[1] - b[0] - 16) * k; await J.drag([x(0.5), b[2]], [x(to), b[2]]); };
// (its row stands under Follow the numbers where the cell has another one)
const follow = async (J) => { await J.until(`!!${row("Follow the numbers")} || !!${row("Try other numbers")}`, "the cell's menu"); if (await J.run(`!!${row("Follow the numbers")}`)) await J.click(row("Follow the numbers"), "Follow the numbers"); };
const tried = async (J, a) => { await J.clickAt(await cell(J, a), { button: "right" }); await follow(J); await J.click(row("Try other numbers"), "Try other numbers"); await J.until(`!!document.querySelector(".sx-try input[type=range]")`, "the sliders"); };

// Which of these cells have the colour of a change on the grid: the shade at their right end, away from the words and lines.
const marked = async (J, at) => { await J.wait(150); return J.run(`(() => { const out = {}; for (const [a, [x, y]] of Object.entries(${JSON.stringify(at)})) { const c = document.elementsFromPoint(x, y).find((e) => e.tagName === "CANVAS"), b = c.getBoundingClientRect(), k = c.width / b.width; const [r, g, bl] = c.getContext("2d").getImageData((x - 8 - b.left) * k, (y - 7 - b.top) * k, 1, 1).data; out[a] = r - bl > 25; } return out; })()`); };

test("a result made from more numbers than there is room for names the others, and one press adds them", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = (await J.call("/api/artifacts", { type: "sheet", title: "Harvest" })).id;
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [["Crop", "Kilos", "Price", "Money"], ["Beans", 12, 3.5, "=B2*C2"], ["Kale", 7, 4, "=B3*C3"], ["Leeks", 20, 2, "=B4*C4"], ["Plums", 5, 3, "=B5*C5"], ["Total", "", "", "=SUM(D2:D5)"]] }] });
    await J.open(`/a/${id}`, 1500);
    await tried(J, "D6");
    const more = `document.querySelector(".sx-try [data-do=rest]")`;
    assert.equal(await J.run(`${more}.textContent.trim()`), "2 more numbers: Plums, Kilos; Plums, Price");
    const heads = `[...document.querySelectorAll(".sx-try h3")].map((x) => x.textContent)`;
    assert.deepEqual(await J.run(heads), ["Result", "6 of the 8 numbers behind it"]);
    await J.click(more, "the others");
    assert.deepEqual(await J.run(heads), ["Result", "8 numbers behind it"]);
    assert.equal(await J.run(`document.querySelectorAll(".sx-try input[type=range]").length`), 8);
    assert.equal(await J.run(`!!${more}`), false);
  });
});

test("a slider moves the result and the grid, not the sheet; closed, it is as it was; kept, one step", { skip, timeout: 120000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1500);
    const at = { B4: await cell(J, "B4"), B5: await cell(J, "B5"), B1: await cell(J, "B1") };
    await tried(J, "B5");
    assert.deepEqual(await marked(J, at), { B4: false, B5: false, B1: false });
    assert.deepEqual(await J.run(`[...document.querySelectorAll(".sx-try .ty-in b")].map((x) => x.textContent)`), ["Stall", "Money", "VAT"]);
    assert.deepEqual(await J.run(out), [["Left over", "72", "B5"]]);
    await slide(J, 0, 0.75);
    await J.until(`${out}[0][1] === "42"`, "90 for the stall leaves 42");
    assert.equal(await J.run(`${out}[0][2]`), "was 72: −30, −41.7%");
    assert.equal((await kept(J, id)).B4.v, 60, "the sheet has its own number");
    // the cells that show a tried number, or what comes of it, are marked; the others aren't
    assert.deepEqual(await marked(J, at), { B4: true, B5: true, B1: false });
    // the grid is not for typing meanwhile
    await go(J, "B4"); await J.type("5"); await J.wait(200);
    assert.match(await J.run(`document.body.textContent`), /You're trying other numbers/);
    // Escape with the sheet in hand closes it; what was tried is one press away
    await J.key("Escape");
    await J.until(`!document.querySelector(".sx-try")`, "Escape closes the panel");
    await J.click(`[...document.querySelectorAll(".toast button")].find((b) => b.textContent === "Try them again")`, "Try them again");
    await J.until(`${out}[0][1] === "42"`, "the number tried is back");
    assert.equal(await J.run(`[...document.querySelectorAll(".toast")].some((t) => t.textContent.includes("The sheet is as it was"))`), false, "and nothing says the sheet is as it was");
    await J.click(`document.querySelector(".sx-try [data-do=close]")`, "close");
    assert.equal((await kept(J, id)).B4.v, 60);
    await go(J, "B5"); await go(J, "B4");
    assert.equal(await J.run(`document.querySelector(".sx-field input, .sx-field textarea").value`), "60");

    // again, from the number itself: its results; somebody writes elsewhere meanwhile; kept as one step
    await tried(J, "B4");
    assert.deepEqual(await J.run(`${out}.map((x) => x[0])`), ["Left over"]);
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A7", values: [["Weather: dry"]] }] });
    // typed at once, the result goes along before Enter; Escape brings the number back and leaves the panel
    await J.type("90");
    await J.until(`${out}[0][1] === "42"`, "90 leaves 42, while it is typed");
    await J.key("Escape");
    await J.until(`${out}[0][1] === "72" && document.querySelector(".sx-try input[type=text]").value === "60"`, "the number from before");
    await J.key("ArrowUp");
    await J.until(`${out}[0][1] === "71"`, "a step up");
    await J.key("meta+a"); await J.type("80"); await J.key("Enter");
    await J.until(`${out}[0][1] === "52"`, "80 leaves 52");
    await J.click(`document.querySelector(".sx-try [data-do=keep]")`, "Keep these numbers");
    await J.server(async () => (await kept(J, id)).B4.v, (v) => v === 80, "80 is in the sheet");
    assert.equal((await kept(J, id)).A7.v, "Weather: dry", "what was written meanwhile is there");
    await J.key("meta+z");
    await J.server(async () => (await kept(J, id)).B4.v, (v) => v === 60, "one Undo takes it back");
  });
});

test("on a phone: the result over the sliders, both in sight, thumb-sized", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.open(`/a/${id}`, 1500);
    await tried(J, "B5");
    const at = await J.run(`["aside.sx-try", ".sx-try .ty-out", ".sx-try input[type=range]", ".sx-try [data-do=keep]"].map((s) => { const r = document.querySelector(s).getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.top), Math.round(r.bottom)]; })`);
    for (const r of at) assert.ok(r[0] >= 0 && r[1] <= 390 && r[3] <= 844, JSON.stringify(at));
    assert.ok(at[1][3] <= at[2][2] && at[2][3] <= at[3][2], "result, slider, button, one under the other");
    assert.ok(at[2][3] - at[2][2] >= 30 && at[0][2] > 300, JSON.stringify(at));
    await slide(J, 0, 0.75);
    await J.until(`${out}[0][1] === "42"`, "the result follows");
  }, { width: 390, height: 844 });
});

test("a try closed without keeping it is still there when the panel opens again; an error is no result", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const id = await made(J);
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A6", values: [["Per kilo", "=B5/C9"]] }] });
    await J.open(`/a/${id}`, 1500);
    await tried(J, "B4");
    assert.deepEqual(await J.run(`${out}.map((x) => x[0])`), ["Left over"], "not Per kilo, which says #DIV/0!");
    assert.equal(await J.run(`!!document.querySelector(".sx-try [data-do=last]")`), false);
    await slide(J, 0, 0.75);
    await J.until(`${out}[0][1] === "42"`, "90 for the stall leaves 42");
    await J.key("Escape");
    await J.until(`!document.querySelector(".sx-try")`, "closed");
    await J.open(`/a/${id}`, 1500);                          // also after a reload
    await tried(J, "B4");
    const back = `document.querySelector(".sx-try [data-do=last]")`;
    assert.equal(await J.run(`${back}.textContent.trim()`), "Your last try: 90");
    assert.ok(await J.run(`${back}.getBoundingClientRect().bottom <= document.querySelector(".sx-try .ty-in").getBoundingClientRect().top + 1`), "over the sliders, where it is seen");
    await J.click(back, "the last try");
    await J.until(`${out}[0][1] === "42" && !${back}`, "it is back");
    assert.equal((await kept(J, id)).B4.v, 60);
    // a row put in over it, then a reload: it is still that number's; the number itself changed: it isn't offered
    await J.click(`document.querySelector(".sx-try [data-do=close]")`, "close");
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "rows.insert", at: 2, n: 1 }] });
    await J.wait(600);
    await J.open(`/a/${id}`, 1500);
    await tried(J, "B5");
    assert.equal(await J.run(`${back}?.textContent.trim()`), "Your last try: 90");
    await J.key("Escape");
    await J.call(`/api/artifacts/${id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B5", values: [[61]] }] });
    await J.open(`/a/${id}`, 1500);
    await tried(J, "B5");
    assert.equal(await J.run(`!!${back}`), false, "it was tried on another number");
  });
});
