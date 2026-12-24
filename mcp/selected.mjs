// What the person has selected in the open page now, in words with ids (lib/http.mjs selected): when they say "those
// two" or "this", these are the ones. {} when nothing is, or the server doesn't keep it (the hosted site).
const enc = encodeURIComponent;

export async function selectedNow(client, id) {
  let s;
  try { s = await client.call("GET", `/api/artifacts/${enc(id)}/selected`); } catch { return {}; }
  if (!Array.isArray(s?.items) || !s.items.length) return {};
  const ago = Math.round((Number(s.ago) || 0) / 1000);
  return { selected: `${s.items.join(", ")}: picked in the open page ${ago < 60 ? `${ago} s` : `${Math.round(ago / 60)} min`} ago. "This", "these", "those" mean them.` };
}
