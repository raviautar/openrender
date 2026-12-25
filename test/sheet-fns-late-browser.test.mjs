// A sheet's first look has the common functions; the rarer ones (viewer/sheet-fns.js) come right after it. Here they are
// held back: a sheet that asks for one of them waits for it and never shows #NAME?; one that doesn't is there without
// them, and a formula written meanwhile, by him or by an agent, is worked out as soon as they are in. In a real Chrome.
import test from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";

const LIST = [["Rent", 640], ["Gas", 60]];
test("the rarer functions held back: a sheet with one waits, one without is there, and what is written meanwhile is right", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const make = async (f) => { const a = await J.call("/api/artifacts", { type: "sheet", title: "Costs" }); await J.call(`/api/artifacts/${a.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "A1", values: [...LIST, ["Total", f]] }] }); return a; };
    let hold = true; const held = [], pass = (m) => J.b.send("Fetch.continueRequest", { requestId: m.requestId }, J.S).catch(() => {});
    const off = J.b.on((e) => { if (e.method !== "Fetch.requestPaused" || e.sessionId !== J.S) return; if (hold) held.push(e.params); else pass(e.params); });
    const release = () => { hold = false; held.splice(0).forEach(pass); };
    const at = (r, c = 1) => J.run(`import("/viewer/sheet.js").then((m) => { const v = m.hooks.X?.G.engine?.value("s1", ${r}, ${c}); return v?.error || v; })`);
    const go = (a) => J.b.send("Page.navigate", { url: new URL(a.url, J.s.url).href }, J.S).catch(() => {}), there = `!!document.body && !document.body.classList.contains("opening") && document.querySelector(".sx-dock [data-a=b]")?.offsetWidth > 0`;
    await J.b.send("Network.setCacheDisabled", { cacheDisabled: true }, J.S);
    await J.b.send("Fetch.enable", { patterns: [{ urlPattern: "*/viewer/sheet-fn-*.js*" }, { urlPattern: "*/viewer/sheet-fns.js*" }] }, J.S);
    try {
      const plain = await make("=SUM(B1:B2)");
      go(plain); await J.until(there, "it is there without them", 20000); assert.equal(await at(2), 700);
      // typed at once, and written by an agent
      await J.click(`document.querySelector(".sx-name")`, "the name box"); await J.type("B4\n"); await J.type("=SUBTOTAL(9,B1:B2)\n");
      await J.server(async () => (await J.call(`/api/artifacts/${plain.id}/sheet/values?range=B4&sheet=s1`)).rows[0][0], (v) => v === "700", "it is saved, and right on the server");
      await J.call(`/api/artifacts/${plain.id}/sheet/ops`, { ops: [{ op: "cells.set", at: "B5", values: [["=QUOTIENT(B1,B2)"]] }] });
      await J.until(`import("/viewer/sheet.js").then((m) => !!m.hooks.X.G.model.sheets.s1.cells.B5)`, "the agent's is here", 8000);
      assert.ok(held.length, "they were asked for"); assert.equal(await at(3), "#NAME?");
      release(); await J.until(`import("/viewer/sheet.js").then((m) => m.hooks.X.G.engine.value("s1", 3, 1) === 700 && m.hooks.X.G.engine.value("s1", 4, 1) === 10)`, "both are worked out once they are in", 8000);
      await J.type("=SUBT"); await J.until(`/SUBTOTAL/.test(document.querySelector(".sx-suggest")?.innerText || "")`, "and offered while typing", 4000); await J.key("Escape");
      // a sheet that has one: nothing is drawn before they are in
      hold = true; const rare = await make("=SUBTOTAL(9,B1:B2)");
      go(rare); for (let i = 0; i < 80 && !held.length; i++) await J.wait(100);
      assert.ok(held.length, "asked for before the first look"); await J.wait(600); assert.equal(await J.run(there), false, "not drawn yet");
      release(); await J.until(there, "there once they are in", 20000); assert.equal(await at(2), 700);
    } finally { off?.(); await J.b.send("Fetch.disable", {}, J.S).catch(() => {}); }
  });
});
