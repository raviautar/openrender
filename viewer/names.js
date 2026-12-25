// OpenRender: a name typed while the server can't be reached (a render's title, a folder, a doc's tab). It shows at
// once and is sent again (save-wait.js) until the server has it, instead of going back to the old one. A newer name
// for the same thing takes its place.
//
//   await saveName(url, {title}, {was}) -> the server's answer, or null when a newer name took its place. Throws what
//                                   the server says no with. was: the name before it; with it the new one is kept in
//                                   this browser while it waits, should the page be closed (left-here.js)
//   nameLeft(url, fn)            -> fn({title, was}): the name an earlier visit couldn't save
//   withName(url, thing)         -> the thing with the name on its way there, for a list that was read meanwhile
//   renamed(now, back)           -> says "Renamed to “now”" with an Undo that calls back (as a resolve's toast)

import { keepTrying, isLater, down } from "./save-wait.js";
import { toast } from "./ui.js";
import { later } from "./later.js";

const HERE = later("./left-here.js", { plain: true });
const hereOf = (m, url) => m?.leftHere(`oa-name ${url}`);
export const nameLeft = (url, fn) => HERE().then((m) => hereOf(m, url).take(fn)).catch(() => {});

export const renamed = (now, back) => toast(`Renamed to “${now}”`, { action: { label: "Undo", onClick: back } });

const going = new Map();      // url -> the name on its way, {title} or {name}
const before = new Map();     // url -> the server's name before those on their way

export const withName = (url, x) => (going.has(url) ? { ...x, ...going.get(url) } : x);

export async function saveName(url, body, { was = null } = {}) {
  was = going.has(url) ? before.get(url) : was;
  going.set(url, body);
  before.set(url, was);
  let here = null;
  const mine = () => going.get(url) === body;
  let broken = 0;
  try {
    const r = await keepTrying(async () => {
      if (!mine()) return { answer: null };
      const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
      let res = null, j = null;
      try {
        res = await fetch(url, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: ctl.signal });
        j = await res.json().catch(() => null);
      } catch { res = null; } finally { clearTimeout(t); }
      if (res?.ok && j) return { answer: j };
      if (res?.status >= 500) broken++;
      if (res?.status !== 404 && isLater(res?.ok ? 0 : res?.status, j?.error, broken, down(res?.status, j))) {
        if (was != null) (here ||= hereOf(HERE.now(), url))?.keep({ ...body, was });
        return { later: j?.error || null };
      }
      throw new Error(j?.error || "OpenRender couldn't do that just now. Try again.");
    });
    return mine() ? r.answer : null;
  } finally { here?.keep(null); if (mine()) going.delete(url); }
}
