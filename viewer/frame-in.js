// OpenRender: a page in a frame (an artboard, a slide) that doesn't come. A browser asks for it once: without a line it
// puts a page of its own there and leaves it at that, and on a line that died without a word it waits for minutes.
//
//   askedFor(frame, coming, again, away)   the frame was just given an address. coming(): its page hasn't said yet that
//                        it's ready. Loaded without saying so, or not there in FIRST ms (three times as long each time: it
//                        may be a big one on a slow line), it is asked for once more by again(), as soon as the server
//                        answers. Until then the frame says so, unless away() shows something else there (it says true)
//   forWords(ready, any)  a double-click on one that is still on its way (ready: a promise of whether it came): what is
//                        typed goes in when it's there, and the page says so. A press anywhere leaves it at that; any():
//                        something was typed, which is then said. -> whether the words can go in

import { lineBack } from "./later.js";
import { toast } from "./ui.js";

const FIRST = 15000, SAYS = 1500, TRIES = 3;
const state = new WeakMap();      // frame -> {n: how often it was asked for, tries, out: no server, t}
const LINE = `<body style="margin:0;height:100vh;display:grid;place-content:center;padding:0 8%;box-sizing:border-box;font:400 28px/1.4 system-ui,sans-serif;color:#808080;text-align:center">OpenRender can't be reached. This shows when it's back.`;
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
let asking = null;                // one question for all the frames that wait
const there = () => asking ||= fetch("/api/info", { cache: "no-store", signal: AbortSignal.timeout?.(8000) }).then((r) => r.ok, () => false).finally(() => { asking = null; });

export function askedFor(frame, coming, again, away = () => false) {
  const s = state.get(frame) || { n: 0, tries: 0 }, n = ++s.n;
  state.set(frame, s);
  s.out = false;
  if (frame.hasAttribute("srcdoc")) frame.removeAttribute("srcdoc");
  const waits = () => s.n === n && coming() && frame.isConnected;
  const look = async (loaded) => {
    if (!waits() || s.out) return;
    while (!(await there())) {
      if (!waits()) return;
      if (!s.out && !away()) frame.srcdoc = LINE;
      s.out = true;
      await Promise.race([lineBack(), pause(5000)]);
      if (!waits()) return;
    }
    if (!s.out && loaded) await pause(FIRST);      // (it has its page, whose fonts may take a while)
    if (!waits() || (!s.out && s.tries >= (loaded ? 1 : TRIES))) return;
    s.tries = s.out ? 0 : s.tries + 1;
    again();
  };
  clearTimeout(s.t);
  s.t = setTimeout(look, FIRST * 3 ** s.tries);
  frame.addEventListener("load", () => { if (!waits()) { if (s.n === n) s.tries = 0; } else { clearTimeout(s.t); s.t = setTimeout(look, SAYS, true); } }, { once: true });
}

export async function forWords(ready, any) {
  const over = new AbortController();
  let note = null;
  const left = new Promise((r) => document.addEventListener("pointerdown", () => r(false), { capture: true, signal: over.signal }));
  const t = setTimeout(() => { note = toast("Still loading: what you type goes in as soon as it's there", { ms: 60000 }); }, 1500);
  const came = await Promise.race([ready, left]);
  clearTimeout(t);
  note?.remove();
  over.abort();
  if (!came && any()) setTimeout(() => toast("It wasn't loaded yet, so what you typed isn't in it", { error: true }));
  return came;
}
