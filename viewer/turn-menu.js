// "Turn into" in a render's ··· menu: what it can be made into (TARGETS in turn-into.js; lib/turn-into.mjs makes it, with
// no model), and "Ask the agent to do it", which puts a request in the chat box for the person to change and send.
//
//   turnItems(A, {chat: () => chat, info, before, params}) -> [] or ["Turn into" with its items]
//     info: /api/info; before: saves what was just typed, -> false when it can't be saved now; params: a dashboard's filters as they are set

import { api, toast } from "./ui.js";
import { targetsOf, askWords, kindWord } from "./turn-into.js";

const LABEL = { doc: "Doc", slides: "Slides", design: "Design", data: "Dashboard" };
const FROM = { slides: "the slides", doc: "the doc", whiteboard: "the whiteboard", sheet: "the sheet", data: "the dashboard" };

export function turnItems(A, { chat = () => null, info = {}, before = async () => {}, params = () => null } = {}) {
  const all = targetsOf(A.type);
  if (!all.length) return [];
  // A dashboard is read off its page by the server's browser: without one only the agent can do it.
  const can = A.type === "data" && info && info.browser === false ? [] : all;
  const ask = (to) => ({ label: LABEL[to], icon: to, onSelect: () => chat()?.open(askWords(A.type, to)) });
  return [{ label: "Turn into", icon: "turnInto", items: [
    ...can.map((to) => ({ label: LABEL[to], icon: to, onSelect: () => turn(A, to, before, params) })),
    ...(can.length ? ["-"] : []),
    { label: "Ask the agent to do it", icon: "chat", ...(all.length > 1 ? { items: all.map(ask) } : { onSelect: ask(all[0]).onSelect }) },
  ] }];
}

// One asked for whose answer never came keeps its id in this tab, so asked again it is there once (lib/http.mjs turnOnce).
function idOf(key) {
  let mid = null;
  try { mid = sessionStorage.getItem(key); } catch {}
  mid ||= "t" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
  try { sessionStorage.setItem(key, mid); } catch {}
  return mid;
}
const forget = (key) => { try { sessionStorage.removeItem(key); } catch {} };
const making = new Set();

// The new render, beside this one, opened; this one stays as it is.
async function turn(A, to, before, params) {
  const what = `${A.id} ${to}`;
  if (making.has(what)) return;       // its toast still says so
  making.add(what);
  const busy = toast(`Making ${kindWord(to)} from ${FROM[A.type]}…`, { ms: 90000 });
  let key = null;
  try {
    if ((await before()) === false) { busy.remove(); toast("Some of your own edits aren't saved yet. Try again once they are.", { error: true }); return; }
    const p = params() || {};
    key = `oa-turn:${what}:${JSON.stringify(p)}`;
    const r = await api.turnInto(A.id, to, { ...(Object.keys(p).length ? { params: p } : {}), mid: idOf(key) });
    forget(key);
    busy.remove();
    location.href = r.url;
  } catch (e) {
    busy.remove();
    if (key && e.status && e.status < 500) forget(key);
    toast(key && !e.status ? `OpenRender didn't answer. It may have made ${kindWord(to)} all the same: choose it again to open it, it isn't made twice.` : e.message, { error: true, ms: 10000 });
  } finally { making.delete(what); }
}
