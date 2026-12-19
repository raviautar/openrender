// The code page's saving (viewer/code.js) without a browser: a fake DOM, a stand-in editor and a server that fails on cue.
import test from "node:test";
import assert from "node:assert/strict";
import { makeWindow } from "./fake-dom.mjs";

const { win, document } = makeWindow();
const body = document.body;
body.innerHTML = `<div class="subbar"><div class="left"></div><div class="right"></div></div><div id="toolbar"></div>`;
const noop = () => {};
Object.assign(globalThis, {
  document, window: globalThis, top: globalThis, addEventListener: noop, removeEventListener: noop, innerWidth: 1200, innerHeight: 800,
  location: { hash: "", search: "", pathname: "/a/x", origin: "http://localhost" }, matchMedia: () => ({ matches: false, addEventListener: noop }),
  MutationObserver: class { observe() {} disconnect() {} }, requestAnimationFrame: (f) => setTimeout(f, 0),
  localStorage: { getItem: () => null, setItem: noop, removeItem: noop }, sessionStorage: { getItem: () => null, setItem: noop, removeItem: noop },
});

test("a save refused while the server goes away is tried again, not stuck on Saving", async () => {
  const server = { text: "one\n", hash: "h1", fail: 0, puts: [] };
  const answer = (status, j) => new Response(JSON.stringify(j), { status, headers: { "content-type": "application/json" } });
  globalThis.fetch = async (url, o = {}) => {
    if ((o.method || "GET") === "GET") {
      if (server.fail-- > 0) throw new TypeError("Failed to fetch");
      return answer(200, { id: "x", kind: "code", language: "text", file: "code.txt", text: server.text, hash: server.hash });
    }
    const b = JSON.parse(o.body);
    server.puts.push(b);
    if (b.base !== server.hash) return answer(409, { error: "changed", hash: server.hash });
    Object.assign(server, { text: b.text, hash: "h3" });
    return answer(200, { hash: "h3", kind: "code", language: "text", file: "code.txt" });
  };
  const { startCode } = await import("../viewer/code.js");
  const page = await startCode({ id: "x", type: "code", title: "X" }, { bare: true });
  const S = page._state;
  let mine = "one\nmine\n";
  S.ed = { getText: () => mine, setText: (t) => { mine = t; }, setLanguage: noop, setDark: noop, canUndo: () => false, canRedo: () => false };
  S.dirty = true;
  // Somebody else wrote first, and the server is gone for a moment when the page asks what they wrote.
  Object.assign(server, { text: "theirs\none\n", hash: "h2", fail: 1 });
  await page.refresh().catch(noop);
  assert.equal(S.saving, null, "no save is left hanging");
  assert.equal(S.dirty, true, "the words still wait to be saved");
  await page.refresh().catch(noop);
  for (let i = 0; i < 100 && server.hash !== "h3"; i++) { await new Promise((r) => setTimeout(r, 30)); }
  assert.equal(server.text, "theirs\none\nmine\n");
  clearTimeout(S.timer);
});
