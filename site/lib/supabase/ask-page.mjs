// What the person has selected and in view on a render's open page, asked of the page itself when an agent wants it.
//
// The site runs as several instances, and what a page tells its server (PUT /selected, POST /viewing) lands in one of
// them; the agent's call may come to another. So the instance answering the agent asks the page, over the Realtime
// broadcast channel the page already has open for the agent's signs (host.mjs signs: an HMAC of who and which render,
// with the server's secret, so only that person's pages are on it). Nothing is kept anywhere: a question only when an
// agent reads, and an answer from each open page of that render.
//
// The page says it is there when it joins (presence), so with no page open the answer is [] at once (null: not known). Every step is
// capped: an agent's call is never held up for long (ASK_MS at most) or fails through it, it only gets nothing.

export const ASK_MS = 1200;     // at most, from the first byte to the last answer
const MORE_MS = 150;            // after the first answer: another window of the same render may answer too

export function askPage({ url, key, topic, ms = ASK_MS, WS = globalThis.WebSocket }) {
  return new Promise((resolve) => {
    if (!url || !key || !topic || typeof WS !== "function") return resolve(null);
    const T = `realtime:${topic}`, q = Math.random().toString(36).slice(2, 10), answers = [];
    let s, done = false, more = null, ref = 0, nobody = false;
    const end = () => {
      if (done) return;
      done = true;
      clearTimeout(cap); clearTimeout(more);
      try { s?.close(); } catch {}
      resolve(answers.length ? answers : nobody ? [] : null);
    };
    const cap = setTimeout(end, ms);
    const raw = (event, payload) => { try { s.send(JSON.stringify({ topic: T, event, payload, ref: String(++ref) })); } catch { end(); } };
    const ask = () => raw("broadcast", { type: "broadcast", event: "agent", payload: { type: "where", q } });
    try { s = new WS(`${url.replace(/^http/, "ws")}/realtime/v1/websocket?apikey=${encodeURIComponent(key)}&vsn=1.0.0`); } catch { return end(); }
    s.onerror = end;
    s.onclose = end;
    s.onopen = () => raw("phx_join", { config: { broadcast: { self: false, ack: false }, presence: { key: `ask-${q}`, enabled: true }, private: false } });
    let asked = false;
    s.onmessage = (ev) => {
      let d;
      try { d = JSON.parse(typeof ev.data === "string" ? ev.data : ev.data.toString()); } catch { return; }
      if (d.topic !== T) return;
      if (d.event === "phx_reply" && d.payload?.status && d.payload.status !== "ok") return end();
      // Who is there once joined: no page, no question.
      if (d.event === "presence_state") {
        const pages = Object.keys(d.payload || {}).filter((k) => !k.startsWith("ask-"));
        if (!pages.length) { nobody = true; return end(); }
        if (!asked) { asked = true; ask(); }
      }
      // (A Realtime without presence: asked once joined, and the cap ends it.)
      if (d.event === "phx_reply" && d.payload?.status === "ok" && !asked) setTimeout(() => { if (!asked && !done) { asked = true; ask(); } }, 250);
      const w = d.event === "broadcast" ? d.payload?.payload : null;
      if (w?.type === "here" && w.q === q) {
        answers.push(w);
        more ||= setTimeout(end, MORE_MS);
      }
    };
  });
}

// Of several open pages' answers, the one he is at: the selection that changed last, the deck window he did something
// in last (else the one that said it last), the design window he moved in last.
export function hereOf(answers) {
  const fresh = (x) => Number.isFinite(x?.ago) && x.ago >= 0;
  let selected = null, viewing = null;
  for (const a of answers || []) {
    const s = a?.selected;
    if (s && Array.isArray(s.items) && fresh(s) && (!selected || s.ago < selected.ago)) selected = { items: s.items.filter((x) => typeof x === "string").slice(0, 20), ago: s.ago };
    const v = a?.viewing;
    if (v && typeof v.page === "string" && Array.isArray(v.boards) && fresh(v)) {
      const moved = (x) => (Number.isFinite(x.movedAgo) && x.movedAgo >= 0 ? x.movedAgo : 1e12 + x.ago);
      if (!viewing?.page || moved(v) < moved(viewing)) viewing = { page: v.page, boards: v.boards.filter((x) => typeof x === "string").slice(0, 6), shown: Number(v.shown) || 0, ago: v.ago, movedAgo: v.movedAgo };
    } else if (v && typeof v.slide === "string" && fresh(v)) {
      const score = (x) => (Number.isFinite(x.didAgo) ? x.didAgo : 1e12 + x.ago);
      if (!viewing || score(v) < score(viewing)) viewing = { slide: v.slide, ago: v.ago, ...(typeof v.did === "string" && Number.isFinite(v.didAgo) ? { did: v.did, didAgo: v.didAgo } : {}) };
    }
  }
  return { selected, viewing };
}
