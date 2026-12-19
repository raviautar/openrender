// Something a page asks the server to make (a render turned into another, an imported file, a new one, a copy), with an id
// of its own kept in this tab until the answer comes: asked again after a lost answer, the server knows it and makes it once.
//   idOf(key) -> the id for what key says; forget(key): it was answered
//   once(key, ask(id)) -> what ask gives, asked with the same id again for five minutes after no answer came (an error
//                         with no status, or a 5xx)

export function idOf(key) {
  let mid = null;
  try { mid = sessionStorage.getItem(key); } catch {}
  mid ||= "t" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
  try { sessionStorage.setItem(key, mid); } catch {}
  return mid;
}
export const forget = (key) => { try { sessionStorage.removeItem(key); } catch {} };

const AGAIN_MS = 5 * 60000;
export async function once(key, ask) {
  const at = `${key}:at`;
  try { if (Date.now() - (Number(sessionStorage.getItem(at)) || 0) > AGAIN_MS) forget(key); sessionStorage.setItem(at, String(Date.now())); } catch {}
  const done = () => { forget(key); forget(at); };
  try { const r = await ask(idOf(key)); done(); return r; } catch (e) { if (e?.status && e.status < 500) done(); throw e; }
}
