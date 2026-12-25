// OpenRender: a page's small questions end by themselves when nobody answers. On a line that went dead without a word (a
// tunnel, another network, a server that hangs) a request can stay open for good. A browser keeps six to one address
// at a time, so a few of them stop everything the page asks after them, its saves too, also once the line is back.
//
//   window.fetch = patient(window.fetch)
//
// What has a signal has its own end. What is written waits for its answer as long as its own code says (save-queue.js,
// save-wait.js); a file being made (an export, a Word file) takes the time it takes.

const SMALL = /\/(selected|viewing)(\?|$)/, LONG = /\/(export|word|pdf|pptx[\w-]*|zip|events)(\/|\?|$)/;
const LIMIT = 30000;

export function patient(plain, limit = LIMIT) {
  return function (url, o) {
    const at = String(url?.url || url), get = !(url instanceof Object && "method" in url) && /^get$/i.test(o?.method || "get");
    if (o?.signal || !(get ? !LONG.test(at) : SMALL.test(at))) return plain.call(globalThis, url, o);
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), limit);
    return plain.call(globalThis, url, { ...o, signal: ctl.signal }).finally(() => clearTimeout(t));      // (from here on it is answering)
  };
}
