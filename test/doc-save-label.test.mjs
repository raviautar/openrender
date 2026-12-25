// The doc's "Saving…" and "Saved" (viewer/doc-sync.js): "Saving…" only while words are on their way, "Saved" only when
// every word typed is on the server, and while someone types on, a save at least every couple of seconds. It used to
// say "Saving…" from the first key of a paragraph to its end while nothing was sent, which read as stuck.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSync } from "../viewer/doc-sync.js";
import { hashText, parseDoc, serializeDoc } from "../viewer/doc-md.js";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setup({ ms = 30 } = {}) {
  let text = "One.\n";
  const server = { text, inFlight: 0, puts: [] }, said = [];
  const E = {
    blocks: [], composing: false, markdown: () => text,
    setBlocks() {}, leave: () => ({ blocks: [], history: null }), replaceKeepingCaret() {},
  };
  const get = async (tab) => ({ tab, markdown: server.text, hash: hashText(server.text) });
  const put = async (tab, md) => {
    server.inFlight++; server.puts.push(md);
    await sleep(ms);
    server.inFlight--; server.text = md;
    return { hash: hashText(md) };
  };
  // What the bar says, and whether it was true when it said it.
  const status = (t) => said.push({ t, sending: server.inFlight > 0 || null, saved: server.text === text });
  const sync = createSync({ E, withIds: (x) => x, get, put, status, delay: 60, most: 200 });
  return { sync, server, said, type: (s) => { text = text.replace(/\n$/, s + "\n"); sync.schedule(); }, text: () => text };
}

test("typing on for a while: saves go every couple of seconds, \"Saved\" only once all is in, never while words wait", async () => {
  const S = setup();
  await S.sync.open("t1");
  for (let i = 0; i < 25; i++) { S.type(" x"); await sleep(25); }          // 25 keys, 25 ms apart: never a 60 ms pause
  assert.ok(S.server.puts.length >= 2, `saved while typing on: ${S.server.puts.length} saves`);
  await sleep(300);
  assert.equal(S.server.text, S.text(), "all of it is in");
  for (const x of S.said) {
    if (x.t === "Saved") assert.ok(x.saved, "said Saved with words not on the server");
  }
  assert.equal(S.said.at(-1).t, "Saved");
  // "Saving…" is said when a save starts (or goes on), not at a key with nothing on its way.
  const keysSaid = S.said.filter((x) => x.t === "Saving…").length;
  assert.ok(keysSaid <= S.server.puts.length + 1, `"Saving…" ${keysSaid} times for ${S.server.puts.length} saves`);
});

test("a key after \"Saved\" takes it away at once; one key and a pause: \"Saved\" a moment later", async () => {
  const S = setup();
  await S.sync.open("t1");
  S.type(" a");
  await sleep(150);
  assert.equal(S.said.at(-1).t, "Saved");
  S.type(" b");
  assert.equal(S.said.at(-1).t, "", "not Saved any more: b isn't in");
  await sleep(150);
  assert.deepEqual([S.said.at(-1).t, S.server.text], ["Saved", S.text()]);
});

// A page reloaded while its last save was under way: that save can still land, after the page was opened again.
test("a save that was on its way when the page was reloaded lands later: it is his own, so nothing is there twice and nobody is told that both changed", async () => {
  let text = "One two\n", kept = null;
  const saved = [hashText(text)], told = [], held = [];
  const write = (md, base, sent = []) => {
    if (base !== hashText(text)) { const since = saved.slice(saved.lastIndexOf(base) + 1), had = since.findLast((h) => sent.includes(h)) || null; throw Object.assign(new Error("stale"), { status: 409, data: { markdown: text, hash: hashText(text), ...(sent.length ? { had } : {}) } }); }
    text = md; saved.push(hashText(md)); return { hash: hashText(md) };
  };
  const page = (put) => {
    let blocks = [], n = 0;
    const ids = (l) => { for (const b of l) b.id ||= `b${n++}`; return l; };
    const E = { get blocks() { return blocks; }, composing: false, markdown: () => serializeDoc(blocks), setBlocks(b) { blocks = ids(b); }, leave: () => ({ blocks, history: null }), replaceKeepingCaret(b) { blocks = ids(b); } };
    const drafts = { all: () => (kept ? [{ tab: "t1", key: "k", raw: JSON.stringify(kept), d: kept }] : []), set(t, d) { kept = d; }, drop() { kept = null; } };
    const get = async (tab, { base, sent } = {}) => ({ tab, markdown: text, hash: hashText(text), ...(sent?.length ? { had: saved.slice(saved.lastIndexOf(base) + 1).findLast((h) => sent.includes(h)) || null } : {}) });
    const sync = createSync({ E, withIds: ids, get, put, drafts, merged: (c, b) => told.push(...c, ...b), delay: 1e6 });
    return { sync, write(md) { blocks = ids(parseDoc(md)); sync.schedule(); } };
  };
  const a = page((tab, md, base, sent) => new Promise(() => { held.push(() => write(md, base, sent)); }));
  await a.sync.open("t1");
  a.write("One two three\n\nFour five\n");
  a.sync.save(); await sleep(5);                                      // under way, no answer yet
  a.write("One two three\n\nFour\n\nfive six\n");
  a.sync.keep();                                                      // the page goes: its words are kept in the browser
  const b = page(async (tab, md, base, sent) => write(md, base, sent));
  await b.sync.open("t1");
  held[0]();                                                          // now the first save lands
  b.write("One two three\n\nFour\n\nfive six seven\n");
  assert.equal(await b.sync.save(), true);
  assert.equal(text, "One two three\n\nFour\n\nfive six seven\n");
  assert.deepEqual(told, []);
  assert.equal(kept, null);
});
