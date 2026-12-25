// Two people in one heading of an artboard and of a slide: he is typing in it when somebody else's change to the same words
// is saved. Afterwards both people's words are in it; where they don't fit, his are on an artboard or a slide beside it,
// said, and what he types on there is there once (viewer/words-both.js, design-save.js and slides.js keepWords).
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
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

test("words of his that waited for the line are put beside somebody else's while he types on: he types on, nothing is replaced", { skip, timeout: 60000 }, async () => {
  await journey(async (J) => {
    const a = await J.call("/api/artifacts", { type: "slides", title: "Typing on" }), ops = (list) => J.call(`/api/artifacts/${a.id}/deck/ops`, { ops: list });
    await ops([{ op: "slide.add", id: "one", layout: "title", text: { title: "Garden plan" } }]);
    const read = async (f) => (await fetch(`${J.s.url}/a/${a.id}/files/project/${f}`)).text(), slides = async () => (await (await fetch(`${J.s.url}/api/artifacts/${a.id}/deck`)).json()).deck.slides.map((s) => s.file);
    const heads = async () => Promise.all((await slides()).map(async (f) => h1(await read(f))));
    let line = true;
    const up = new URL(J.s.url), proxy = http.createServer((req, res) => {
      if (!line) return req.socket.destroy();
      const r = http.request({ host: up.hostname, port: up.port, method: req.method, path: req.url, headers: { ...req.headers, host: up.host, ...(req.headers.origin ? { origin: J.s.url } : {}) } }, (u) => { res.writeHead(u.statusCode, u.headers); u.pipe(res); });
      r.on("error", () => req.socket.destroy()); req.pipe(r); res.on("close", () => r.destroy());
    });
    await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
    try {
      await J.open(`http://127.0.0.1:${proxy.address().port}${new URL(a.url, J.s.url).pathname}`);
      const sel = ".slide-box iframe.on.ready";
      await J.until(`!!document.querySelector('${sel}')`, "it is there", 15000);
      await J.wait(1500);
      const go = async () => { const r = await J.run(`(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [r.left + r.width * 0.12, r.top + r.height * 0.46]; })()`); await J.clickAt(r, { count: 2 }); await J.wait(300); await J.key("End"); };
      line = false; proxy.closeAllConnections();
      await go(); await J.type(" golf"); await J.key("Escape");
      await J.until(`[...document.querySelectorAll(".toast")].some((t) => /kept here/.test(t.textContent))`, "it waits", 10000);
      const [f] = await slides(), t = await read(f);
      await ops([{ op: "slide.html", slide: f, html: t.replace("Garden plan", "Something else"), base: textHash(t) }]);
      await go(); await J.type(" ho");
      line = true;
      await J.run(`dispatchEvent(new Event("online"))`);
      for (const ch of "tel india and juliett") { await J.type(ch); await J.wait(150); }
      await J.key("Escape");
      await J.server(heads, (l) => l.length === 2 && l.includes("Something else") && l.some((x) => /golf/.test(x) && /hotel india and juliett/.test(x) && /plan/.test(x)), "every word is on the slide after it, once", 12000);
    } finally { proxy.closeAllConnections(); proxy.close(); }
  });
});
