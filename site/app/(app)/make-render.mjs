// A new render from one of the site's own pages: {go: its address} or {error: what to say here}. The page stays until the
// render is there: a form's own way ends on the browser's error page when the line is down.

const LONG = 20000, AGAIN_MS = 5 * 60000;
const unanswered = new Map();      // kind -> {mid, at}: asked for with no answer. Asked again, the server gives the one it made then.
const newId = () => "s" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");

export async function makeRender(what, { send = fetch, online = () => navigator.onLine !== false, limit = LONG, now = Date.now } = {}) {
  if (!online()) return { error: "You're offline. Nothing was made. Try again once you're back." };
  const was = unanswered.get(what.type), mid = was && now() - was.at < AGAIN_MS ? was.mid : newId();
  unanswered.set(what.type, { mid, at: now() });
  let res, made;
  try {
    res = await send("/api/artifacts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...what, mid }), signal: AbortSignal.timeout(limit) });
    made = await res.json().catch(() => null);
    if (res.ok && !made?.id) throw new Error("half an answer");
  } catch { return { error: "OpenRender can't be reached. Try again in a moment." }; }
  if (res.status < 500) unanswered.delete(what.type);
  if (res.ok) return { go: `/a/${encodeURIComponent(made.id)}` };
  if (res.status === 401) return { go: "/signin?next=%2Frenders" };
  return { error: res.status < 500 && made?.error ? `Not made: ${made.error}` : "That didn't work. Try again in a moment." };
}
