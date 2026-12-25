// An artboard on a slow line: an agent changed it, its page is on its way again, and a person double-clicks into the one
// still shown and types. The words are there afterwards, once, and so are the next ones (viewer/inspect.js comes, design.js
// reloadFrame). And a slide and an artboard first seen without a line come by themselves once it is back (frame-in.js).
// A real Chrome, the page's requests held or cut on their way (test/journey-kit.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { journey, skip } from "./journey-kit.mjs";

const page = (words) => `<!doctype html><html><body style="margin:0;padding:40px;font:20px sans-serif;background:#fff"><h1 style="margin:0">${words}</h1></body></html>`;
const HOME = `document.querySelector('.board[data-file="home.dc.html"]')`;

test("words typed while an artboard's new version is on its way stay, and a frame that found no line comes when it is back", { skip, timeout: 90000 }, async () => {
  await journey(async (J) => {
    const d = await J.call("/api/artifacts", { type: "design", title: "Slow line" }), ops = (id, part, list) => J.call(`/api/artifacts/${id}/${part}/ops`, { ops: list });
    await ops(d.id, "canvas", [{ op: "page.add", page: { id: "pg2", name: "Second" } }]);
    await ops(d.id, "canvas", [{ op: "board.add", file: "home.dc.html", entry: { x: 0, y: 0, w: 900, h: 400, title: "Home" }, html: page("Fresh bread") }, { op: "board.add", file: "far.dc.html", entry: { x: 0, y: 0, w: 900, h: 400, title: "Far", page: "pg2" }, html: page("Oats far") }]);
    const s = await J.call("/api/artifacts", { type: "slides", title: "Slow line slides" });
    await ops(s.id, "deck", ["one", "two", "three", "four"].map((w) => ({ op: "slide.add", id: w, layout: "title", text: { title: `Slide ${w}` } })));
    const file = async () => (await (await fetch(`${J.s.url}/a/${d.id}/files/project/home.dc.html`)).text()).replace(/<script[^]*?<\/script>|<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    let hold = 0, line = true, reloads = 0;
    // the page comes over a line of its own: a small proxy that holds an artboard asked for again, or answers nothing
    const up = new URL(J.s.url), proxy = http.createServer((req, res) => {
      const again = /home\.dc\.html\?r=/.test(req.url), go = () => {
        if (!line) return req.socket.destroy();
        const r = http.request({ host: up.hostname, port: up.port, method: req.method, path: req.url, headers: { ...req.headers, host: up.host, ...(req.headers.origin ? { origin: J.s.url } : {}) } }, (u) => { res.writeHead(u.statusCode, u.headers); u.pipe(res); });
        r.on("error", () => req.socket.destroy()); req.pipe(r); res.on("close", () => r.destroy());
      };
      if (again) reloads++;
      setTimeout(go, again ? hold : 0);
    });
    await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
    const at = (url) => `http://127.0.0.1:${proxy.address().port}${new URL(url, J.s.url).pathname}`, cut = () => { line = false; proxy.closeAllConnections(); };
    try {
      await J.open(at(d.url));
      const words = async (re) => (await J.frameTexts()).some((t) => re.test(typeof t === "string" ? t : JSON.stringify(t)));
      const seen = async (re, what, ms = 15000) => { for (const end = Date.now() + ms; !(await words(re)); await J.wait(150)) if (Date.now() > end) assert.fail(what); };
      await seen(/Fresh bread/, "the artboard is there");
      await J.wait(1200);
      // typing in it: a double-click on the heading, then letters
      const type = async (w) => { const r = await J.run(`(() => { const r = ${HOME}.getBoundingClientRect(); return [r.left + r.width * 0.12, r.top + r.height * 0.15]; })()`); await J.clickAt(r, { count: 2 }); await J.wait(150); await J.key("End"); await J.type(` ${w}`, { delay: 60 }); await J.key("Escape"); };
      hold = 2500;
      const said = await fetch(`${J.s.url}/api/artifacts/${d.id}/canvas/ops`, { method: "POST", headers: { "content-type": "application/json", "x-openrender-agent": "Claude", "x-openrender-session": "agent0001" }, body: JSON.stringify({ ops: [{ op: "board.html", file: "home.dc.html", html: page("Fresh bread").replace("</body>", "<p>Oats by the agent</p></body>") }], force: true }) });
      assert.ok(said.ok, await said.text());
      for (const end = Date.now() + 8000; !reloads;) { assert.ok(Date.now() < end, "the artboard is asked for again"); await J.wait(20); }
      await type("Bravo");
      await J.server(file, (t) => /Fresh bread Bravo/.test(t), "the words typed meanwhile are saved", 12000);
      assert.match(await file(), /Fresh bread Bravo Oats by the agent$/, "and the agent's are there too");
      hold = 0;
      await J.wait(800);
      await type("Charlie");
      await J.server(file, (t) => /Fresh bread Bravo Charlie Oats by the agent$/.test(t), "and it can be typed in as before", 8000);
      // the line goes, and he goes to a page he hasn't seen
      cut();
      await J.run(`location.hash = "page-pg2"`);
      await J.wait(2500);
      assert.equal(await words(/Oats far/), false);
      line = true;
      await seen(/Oats far/, "the artboard comes once the line is back", 12000);
      await J.open(at(s.url));
      await J.until(`!!document.querySelector(".slide-box iframe.on.ready")`, "the first slide is there", 10000);
      await J.wait(1000);
      cut();
      await J.run(`document.querySelector("#stage, .stage")?.focus()`);
      for (let i = 0; i < 3; i++) { await J.key("ArrowDown"); await J.wait(150); }
      await J.wait(2500);
      assert.equal(await J.run(`!!document.querySelector(".slide-box iframe.on.ready")`), false);
      assert.match(await J.run(`document.querySelector(".slide-box iframe.on").srcdoc`), /This shows when it's back/);
      line = true;
      await J.until(`!!document.querySelector(".slide-box iframe.on.ready")`, "the slide comes once the line is back", 12000);
    } finally { proxy.closeAllConnections(); proxy.close(); }
  });
});
