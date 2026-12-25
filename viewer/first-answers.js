// On the hosted site a render's page comes with the answers to the first things it asks (window.__orFirst, which
// site/lib/supabase/host.mjs firstAnswers puts at its end): the render, its canvas or words, its comments. The page's
// scripts ask as they do anywhere and find them here, without a trip to the server for each, one after the other.
//
//   const first = firstAnswers();
//   first.take(url, init)   the answer that came along (a Response), or null
//   first.rev               the revision the render was at when they were read, or null
//   first.over()            they are old: this page saved something, or somebody else did. Everything is asked again.
//
// They are over by themselves after KEEP_MS: what a page asks later is asked of the server.
const KEEP_MS = 10000;
// What a page tells the server as it opens, which changes none of the answers.
const TELLS = /\/(opened|viewing|selected|dash\/report)$/;

export function firstAnswers(w = globalThis.window, now = () => performance.now()) {
  const came = w?.__orFirst || {}, from = now();
  if (w) w.__orFirst = null;
  let answers = new Map(Object.entries(came.answers || {}));
  const over = () => { answers = new Map(); };
  return {
    rev: Number.isInteger(came.rev) ? came.rev : null,
    over,
    take(url, init = {}) {
      if (typeof url !== "string") return null;
      if ((init.method || "GET").toUpperCase() !== "GET") { if (!TELLS.test(url)) over(); return null; }
      if (now() - from > KEEP_MS) over();
      // Who is signed in is asked on purpose, past what is kept, when a render is suddenly not there.
      const a = answers.get(url);
      if (!a || (init.cache && url === "/api/info")) return null;
      return new Response(a.body, { status: 200, headers: { "content-type": a.type } });
    },
  };
}
