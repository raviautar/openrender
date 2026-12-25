// Two people in one heading of an artboard and of a slide: he is typing in it when somebody else's change to the same words
// is saved. Afterwards both people's words are in it; where they don't fit, his are on an artboard or a slide beside it,
// said, and what he types on there is there once (viewer/words-both.js, design-save.js and slides.js keepWords).
import { test } from "node:test";
import assert from "node:assert/strict";
import { journey, skip } from "./journey-kit.mjs";
import { textHash } from "../viewer/board-source.js";

const page = (words) => `<!doctype html><html><body style="margin:0;padding:40px;font:20px sans-serif;background:#fff"><h1 style="margin:0">${words}</h1></body></html>`;
const h1 = (t) => /<h1[^>]*>([^]*?)<\/h1>/.exec(t)?.[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();

test("two in one heading: both people's words are there, or his beside it", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const ops = (id, part, list) => J.call(`/api/artifacts/${id}/${part}/ops`, { ops: list });
    const read = async (id, f) => (await fetch(`${J.s.url}/a/${id}/files/project/${f}`)).text();
    for (const kind of ["design", "slides"]) {
      const deck = kind === "slides", part = deck ? "deck" : "canvas";
      const a = await J.call("/api/artifacts", { type: kind, title: `Two in one ${kind}` });
      await ops(a.id, part, [deck ? { op: "slide.add", id: "one", layout: "title", text: { title: "Garden plan" } } : { op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 900, h: 400, title: "Home" }, html: page("Garden plan") }]);
      const files = async () => { const d = await (await fetch(`${J.s.url}/api/artifacts/${a.id}/${part}`)).json(); return deck ? d.deck.slides.map((s) => s.file) : Object.keys((d.canvas || d).boards); };
      const heads = async () => Promise.all((await files()).map(async (f) => h1(await read(a.id, f))));
      const theirs = async (from, to) => { const [f] = await files(), t = await read(a.id, f); assert.equal(h1(t), from); await ops(a.id, part, [{ op: deck ? "slide.html" : "board.html", [deck ? "slide" : "file"]: f, html: t.replace(from, to), base: textHash(t) }]); };
      await J.open(a.url);
      const sel = deck ? ".slide-box iframe.on.ready" : '.board[data-file="home.dc.html"] iframe';
      await J.until(`!!document.querySelector('${sel}')`, "it is there", 15000);
      await J.wait(1500);
      const go = async () => { const r = await J.run(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.left + r.width * ${deck ? 0.12 : 0.1}, r.top + r.height * ${deck ? 0.46 : 0.16}]; })()`); await J.clickAt(r, { count: 2 }); await J.wait(300); await J.key("End"); };
      await go(); await J.type(" golf");
      await theirs("Garden plan", "Garden plan kilo");
      await J.wait(1500);
      await J.type(" hotel"); await J.key("Escape");
      await J.server(heads, (l) => l.length === 1 && /golf hotel/.test(l[0]) && /kilo/.test(l[0]) && /plan/.test(l[0]), `${kind}: both people's words in the heading`, 10000);
      await J.wait(1500);
      // the same place, other words: his go beside it
      const [now] = await heads();
      await go(); await J.type(" india");
      await theirs(now, "Something else");
      await J.wait(1500);
      await J.key("Escape");
      await J.server(heads, (l) => l.length === 2 && l.includes("Something else") && l.some((x) => /golf hotel/.test(x) && /india/.test(x)), `${kind}: the other's stay, his are beside it`, 10000);
      await J.until(`[...document.querySelectorAll(".toast")].some((t) => /^Someone changed .* Your words are on/.test(t.textContent))`, "and it says so", 5000);
    }
  });
});
