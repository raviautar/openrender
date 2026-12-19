// "Turn into" in a render's ··· menu: what it can be made into (TARGETS in turn-into.js; lib/turn-into.mjs makes it, with
// no model), and "Ask the agent to do it", which puts a request in the chat box for the person to change and send.
//
//   turnItems(A, {chat: () => chat, info, before, params, sends}) -> [] or ["Turn into" with its items]
//     info: /api/info; before: saves what was just typed, -> false when it can't be saved now; params: a dashboard's filters as they
//     are set; sends: draws a doc's diagrams here, for a server that has no browser to (doc-send.js)

import { api, toast } from "./ui.js";
import { idOf, forget } from "./asked-once.js";
import { targetsOf, askWords, kindWord } from "./turn-into.js";
import { needsDrawing } from "./needs-drawing.js";

const LABEL = { doc: "Doc", slides: "Slides", design: "Design", data: "Dashboard" };
const FROM = { slides: "the slides", doc: "the doc", whiteboard: "the whiteboard", sheet: "the sheet", data: "the dashboard" };

export function turnItems(A, { chat = () => null, info = {}, before = async () => {}, params = () => null, sends = null } = {}) {
  const all = targetsOf(A.type);
  if (!all.length) return [];
  // A dashboard is read off its page by the server's browser: without one, as on the hosted site, only the agent can do it.
  const can = A.type === "data" && needsDrawing(info) ? [] : all;
  const ask = (to) => ({ label: LABEL[to], icon: to, onSelect: () => chat()?.open(askWords(A.type, to)) });
  return [{ label: "Turn into", icon: "turnInto", items: [
    ...can.map((to) => ({ label: LABEL[to], icon: to, onSelect: () => turn(A, to, before, params, needsDrawing(info) ? sends : null) })),
    ...(can.length ? ["-"] : []),
    { label: "Ask the agent to do it", icon: "chat", ...(all.length > 1 ? { items: all.map(ask) } : { onSelect: ask(all[0]).onSelect }) },
  ] }];
}

// One asked for whose answer never came keeps its id, so asked again it is there once (lib/http.mjs turnOnce).
const making = new Set();

// The new render, beside this one, opened; this one stays as it is.
async function turn(A, to, before, params, sends) {
  const what = `${A.id} ${to}`;
  if (making.has(what)) return;       // its toast still says so
  making.add(what);
  const busy = toast(`Making ${kindWord(to)} from ${FROM[A.type]}…`, { ms: 90000 });
  let key = null;
  try {
    if ((await before()) === false) { busy.remove(); toast("Some of your own edits aren't saved yet. Try again once they are.", { error: true }); return; }
    const p = params() || {};
    // Diagrams that can't be drawn here are no reason for no slides: they get the code, and the deck says so.
    const pictures = sends ? (await sends().catch((e) => { console.error(e); return null; }))?.pictures : null;
    key = `oa-turn:${what}:${JSON.stringify(p)}`;
    const r = await api.turnInto(A.id, to, { ...(Object.keys(p).length ? { params: p } : {}), ...(pictures?.length ? { pictures } : {}), mid: idOf(key) });
    forget(key);
    busy.remove();
    location.href = r.url;
  } catch (e) {
    busy.remove();
    if (key && e.status && e.status < 500) forget(key);
    toast(key && !e.status ? `OpenRender didn't answer. It may have made ${kindWord(to)} all the same: choose it again to open it, it isn't made twice.` : e.message, { error: true, ms: 10000 });
  } finally { making.delete(what); }
}
