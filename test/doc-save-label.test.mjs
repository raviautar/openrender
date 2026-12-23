// The doc's "Saving…" and "Saved" (viewer/doc-sync.js): "Saving…" only while words are on their way, "Saved" only when
// every word typed is on the server, and while someone types on, a save at least every couple of seconds. It used to
// say "Saving…" from the first key of a paragraph to its end while nothing was sent, which read as stuck.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createSync } from "../viewer/doc-sync.js";
import { hashText } from "../viewer/doc-md.js";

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
