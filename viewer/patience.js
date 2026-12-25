// OpenRender: a page's small questions end by themselves when nobody answers. On a line that went dead without a word (a
// tunnel, another network, a server that hangs) a request can stay open for good. A browser keeps six to one address
// at a time, so a few of them stop everything the page asks after them, its saves too, also once the line is back.
//
//   window.fetch = patient(window.fetch)
//
// What has a signal has its own end. What is written waits for its answer as long as its own code says (save-queue.js,
// save-wait.js); a file being made (an export, a Word file) takes the time it takes.
//
// A picture, video or sound put into a render goes up under a name of its own, so sending it again changes nothing: with
// no answer, or none of the server's own, it waits like an edit does and goes again until it is in. What put it there
// (a doc, a board, a slide, a design) hears of it then, and only a real no is an error.

import { answerFrom, keepTrying, isLater, down } from "./save-wait.js";

const SMALL = /\/(selected|viewing)(\?|$)/, LONG = /\/(export|word|pdf|pptx[\w-]*|zip|events)(\/|\?|$)/;
const FILE = /\/api\/artifacts\/[^/]+\/files\/assets\/[^/?]+$/;
const LIMIT = 30000;

export function patient(plain, limit = LIMIT) {
  return function (url, o) {
    const at = String(url?.url || url), get = !(url instanceof Object && "method" in url) && /^get$/i.test(o?.method || "get");
    if (!o?.signal && FILE.test(at) && /^put$/i.test(o?.method || "")) return sent(at, o, limit);
    if (o?.signal || !(get ? !LONG.test(at) : SMALL.test(at))) return plain.call(globalThis, url, o);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), limit);
    return plain.call(globalThis, url, { ...o, signal: ctl.signal }).finally(() => clearTimeout(t));      // (from here on it is answering)
  };
}

// (each try has twice the time for its size of the one before: a big photo on a slow line gets there)
async function sent(url, o, limit) {
  const size = o.body?.size ?? o.body?.byteLength ?? o.body?.length ?? 0;
  let tries = 0, broken = 0, res, text;
  await keepTrying(async () => {
    try { ({ res, text } = await answerFrom(url, { ...o, limit: limit + (size / 20) * 2 ** Math.min(4, tries++) })); } catch { return { later: null }; }
    let said = null;
    try { said = JSON.parse(text); } catch {}
    if (text == null) return { later: null };
    if (res.status >= 500) broken++;
    return isLater(res.status, said?.error, broken, down(res.status, said)) ? { later: said?.error || null } : res.ok ? { res } : null;
  });
  return new Response(text, { status: res.status, headers: res.headers });
}
