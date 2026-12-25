// A tool call is done once, also when it comes twice. Plain JavaScript, so the tests run it in Node.
//
// On a bad line a call arrives and is done, and its answer is lost: the agent hears only that the connection broke, and
// sends the same call again. That one is answered with what the first did, and says so; nothing is done a second time.
// An agent that wants it twice adds again: 2, then 3 (the answer names it; no tool lists it), which makes it another call.
//
// What isn't taken for a call sent again, and is done:
//   one that starts within SOON_MS of the other's end: calls sent side by side or by a script. An agent that lost an
//     answer has to hear of it first
//   one that comes after the agent read that render, or used what the first made: it knows what is there
//   one that comes after the agent changed something else in that render: a cell set to 5, to 6 and to 5 again, a second
//     thing taken back. (Not when that came within SOON_MS too: calls sent together, the first one's answer lost. Nor
//     for one that adds something: the agent may have gone on with the next of its calls after waiting for the answer in
//     vain, and it would stand there twice)
//   one that comes after the agent named something the first made, a slide by its id: it had the answer
//   one whose first try failed, or wrote nothing
// The same call still at work after SLOW_MS (the agent stopped waiting) is waited for.
//
// Kept in this instance's memory: a call sent again that another instance takes is done again.

import crypto from "node:crypto";

export const KEEP_MS = 10 * 60 * 1000, SOON_MS = 1000, SLOW_MS = 10 * 1000;
const MAX = 400, LONG = 64 * 1024;      // calls kept in all, and how much of one's answer
const ADDS = /^add_|^reply_/;
const READS = /^(get|list|read|search|look|export|query)_|^sheet_functions$/;

const sorted = (v) => (Array.isArray(v) ? v.map(sorted) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const ago = (ms) => (ms < 90000 ? `${Math.max(1, Math.round(ms / 1000))} seconds` : `${Math.round(ms / 60000)} minutes`);

export function openOnce({ now = Date.now } = {}) {
  const kept = new Map();      // key -> {who, chat, id, start, end, done: a promise of its texts or null, words}

  // The agent looked, or works on what a call made: it has seen how that ended.
  function knows(who, chat, name, id, at, text) {
    for (const [k, c] of kept) {
      if (c.who !== who || c.chat !== chat || !c.end || c.end > at) continue;
      if (c.id === id ? READS.test(name) || (id && !c.adds && at - c.end >= SOON_MS) || c.made.some((x) => text.includes(x)) : id && c.words.includes(id)) kept.delete(k);
    }
  }

  // who: the token's agent; chat: its MCP session; work() -> {content, wrote: whether it changed anything}.
  async function run({ who, chat = null, name, args }, work) {
    const { again = null, ...given } = args && typeof args === "object" && !Array.isArray(args) ? args : {};
    const id = typeof given.id === "string" ? given.id : null, at = now(), text = JSON.stringify(given);
    if (READS.test(name)) { knows(who, chat, name, id, at, text); return (await work(args)).content; }
    const key = crypto.createHash("sha256").update(JSON.stringify([who, name, again, sorted(given)])).digest("hex");
    const was = kept.get(key);
    if (was && (was.end ? at - was.end >= SOON_MS && at - was.end < KEEP_MS : at - was.start >= SLOW_MS)) {
      const texts = await was.done;
      if (texts) return [{ type: "text", text: `This same call came ${ago(at - was.start)} ago and was done then, so nothing was done now. What it answered:` }, ...texts, { type: "text", text: `If it was changed or taken back since, or you want it once more, send it with again: ${(Number(again) || 1) + 1}.` }];
    }
    knows(who, chat, name, id, at, text);
    const c = { who, chat, id, adds: ADDS.test(name), start: at, end: 0, words: "", made: [], done: null };
    let settle;
    c.done = new Promise((r) => { settle = r; });
    kept.delete(key); kept.set(key, c);
    for (const [k, o] of kept) { if (kept.size <= MAX && !(o.end && at - o.end >= KEEP_MS)) break; kept.delete(k); }
    let texts = null;
    try {
      const { content, wrote } = await work(again == null ? args : given);
      if (wrote) { texts = content.filter((p) => p.type === "text"); c.words = texts.map((p) => p.text).join("\n"); if (c.words.length > LONG) { texts = [{ type: "text", text: `${c.words.slice(0, 2000)}…` }]; c.words = c.words.slice(0, LONG); } }
      c.made = [...new Set([...c.words.matchAll(/"([\w-]{6,24})"(?!:)/g)].map((m) => m[1]))].filter((x) => /\d|[a-z][A-Z]/.test(x) && !text.includes(x)).slice(0, 100);
      return content;
    } finally {
      c.end = now();
      if (!texts && kept.get(key) === c) kept.delete(key);
      settle(texts);
    }
  }
  return { run, size: () => kept.size };
}
