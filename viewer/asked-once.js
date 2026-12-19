// Something a page asks the server to make (a render turned into another, an imported file), with an id of its own kept in
// this tab until the answer comes: asked again after a lost answer, the server knows it and makes it once.
//   idOf(key) -> the id for what key says; forget(key): it was answered

export function idOf(key) {
  let mid = null;
  try { mid = sessionStorage.getItem(key); } catch {}
  mid ||= "t" + Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join("");
  try { sessionStorage.setItem(key, mid); } catch {}
  return mid;
}
export const forget = (key) => { try { sessionStorage.removeItem(key); } catch {} };
