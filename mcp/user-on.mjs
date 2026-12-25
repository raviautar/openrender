// Where the person is on a deck's page (GET /viewing, said by the page): the slide in view and their last step there, for
// an answer the agent reads anyway, so "this one", "here" or a short ask that names no slide lands on that slide. null when
// nobody is on it (or the server is one without it). sayUserOn is the words alone, also what the server hands the agent
// with each message (POST /api/agent/where, from the plugin's hook).
const enc = encodeURIComponent;
export function sayUserOn(aid, v) {
  if (!v?.n) return null;
  const did = v.did ? `; their last step there: ${v.did.label} on slide ${v.did.n}, ${v.did.ago} s ago` : "";
  // moved on since they sent the message: the slide they had in view then is the one meant
  if (v.asked && v.asked.slide !== v.slide) return `When the user sent their last message they had slide ${v.asked.n} (${v.asked.slide}) of ${aid} in view; they have moved to slide ${v.n} since${did}. An ask that names no slide, "this one" or "here", most likely means slide ${v.asked.n}: change only it unless they say the whole deck.`;
  return `The user has slide ${v.n} (${v.slide}) of ${aid} in view${v.ago < 90 ? " now" : `, ${Math.round(v.ago / 60)} min ago`}${did}. An ask that names no slide, "this one" or "here", most likely means that slide: change only it unless they say the whole deck.`;
}
export async function userOn(client, aid) {
  return sayUserOn(aid, await client.call("GET", `/api/artifacts/${enc(aid)}/viewing`).catch(() => null));
}
