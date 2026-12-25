// The render pages' tab row lives in sessionStorage under "or-tabs" (viewer/tabs.js): {list: [{id, type, title, kind?,
// session?}], cur, jobs}. Your renders writes it when he opens several together (the agent's line, or picked ones), so
// the first render page he lands on shows them in its row, in this order.

const KEY = "or-tabs";
const card = (a) => ({ id: a.id, type: a.type, title: String(a.title || "Untitled"), ...(a.kind ? { kind: a.kind } : {}), ...(a.icon ? { icon: a.icon } : {}), ...(a.session ? { session: a.session } : {}) });
const MOST = 200;

// list: the renders, in the order the row shows them; go: the one to open (else the last). Returns its address.
export function openTogether(list, go = null) {
  const seen = new Set(), tabs = [];
  for (const a of list) if (a && typeof a.id === "string" && !seen.has(a.id)) { seen.add(a.id); tabs.push(card(a)); }
  const cur = (go && seen.has(go) ? go : tabs[tabs.length - 1]?.id) || null;
  const jobs = [...new Set(tabs.map((t) => t.session).filter(Boolean))];
  try { sessionStorage.setItem(KEY, JSON.stringify({ list: tabs.slice(-MOST), cur, jobs })); } catch {}
  return cur ? `/a/${encodeURIComponent(cur)}` : "/renders";
}
