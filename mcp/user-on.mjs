// Where the person is on a deck's page (GET /viewing, said by the page): the slide in view and their last step there (on a
// design: the page and the boards in view, the middle one first), for
// an answer the agent reads anyway, so "this one", "here" or a short ask that names no slide lands on that slide. null when
// nobody is on it (or the server is one without it). sayUserOn is the words alone, also what the server hands the agent
// with each message (POST /api/agent/where, from the plugin's hook).
const enc = encodeURIComponent;
export function sayUserOn(aid, v) {
  if (v?.pageName) return sayDesign(aid, v);
  if (!v?.n) return null;
  const did = v.did ? `; their last step there: ${v.did.label} on slide ${v.did.n}, ${v.did.ago} s ago` : "";
  // moved on since they sent the message: the slide they had in view then is the one meant
  if (v.asked && v.asked.slide !== v.slide) return `When the user sent their last message they had slide ${v.asked.n} (${v.asked.slide}) of ${aid} in view; they have moved to slide ${v.n} since${did}. An ask that names no slide, "this one" or "here", most likely means slide ${v.asked.n}: change only it unless they say the whole deck.`;
  return `The user has slide ${v.n} (${v.slide}) of ${aid} in view${v.ago < 90 ? " now" : `, ${Math.round(v.ago / 60)} min ago`}${did}. An ask that names no slide, "this one" or "here", most likely means that slide: change only it unless they say the whole deck.`;
}
// On a design: the page and the board in the middle of his view, and the ones beside it. Zoomed out over many boards at
// once, none of them is meant more than another.
const one = (b) => `${b.title} (${b.file})`;
function where(v) {
  if (!v.boards.length) return `page "${v.pageName}", no board in view`;
  if (v.shown > 4) return `page "${v.pageName}", zoomed out over ${v.shown} boards`;
  return `page "${v.pageName}", board ${one(v.boards[0])} in the middle${v.boards.length > 1 ? `, beside it ${v.boards.slice(1, 4).map(one).join(", ")}` : ""}`;
}
const meant = (v) => (v.boards.length && v.shown <= 4 ? `most likely means board ${one(v.boards[0])}: change only it unless they say more` : "may mean any board on that page: look first, or ask");
function sayDesign(aid, v) {
  if (v.asked && JSON.stringify([v.asked.page, v.asked.boards[0]?.file]) !== JSON.stringify([v.page, v.boards[0]?.file])) return `When the user sent their last message they had ${where(v.asked)} of ${aid} in view; they have moved to ${where(v)} since. An ask that names no board, "this one" or "here", ${meant(v.asked)}.`;
  return `The user has ${where(v)} of ${aid} in view${v.ago < 90 ? " now" : `, ${Math.round(v.ago / 60)} min ago`}. An ask that names no board, "this one" or "here", ${meant(v)}.`;
}
export async function userOn(client, aid) {
  return sayUserOn(aid, await client.call("GET", `/api/artifacts/${enc(aid)}/viewing`).catch(() => null));
}
