// "Turn into" in a render's ··· menu: what it can be made into (TARGETS in turn-into.js; lib/turn-into.mjs makes it, with
// no model), and "Ask the agent to do it", which puts a request in the chat box for the person to change and send.
//
//   turnItems(A, {chat: () => chat, info, before, params}) -> [] or ["Turn into" with its items]
//     info: /api/info; before: waits until what was just typed is saved; params: a dashboard's filters as they are set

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

// The new render, beside this one, opened; this one stays as it is.
async function turn(A, to, before, params) {
  const busy = toast(`Making ${kindWord(to)} from ${FROM[A.type]}…`, { ms: 90000 });
  try {
    await before();
    const p = params();
    const r = await api.turnInto(A.id, to, p && Object.keys(p).length ? { params: p } : {});
    busy.remove();
    location.href = r.url;
  } catch (e) { busy.remove(); toast(e.message, { error: true }); }
}
