// Search on Your renders, past the newest ones. Plain JavaScript (the same rule as the laptop's viewer/hits.js
// createAsker), so the tests run it in Node.
//
// The server reads the newest renders that may hold the words first and says how many it didn't get to (unread). Asked
// again it goes on from there, since what it read stays read. So while unread goes down the same words are asked
// again, and each fuller answer is shown, until all is read or a round got no further: then it says stuck.

export const MORE_ROUNDS = 30;

// get(): the next answer (throws when it fails). show(answer): each answer, the last one with stuck: true when some
// stay unread. gone(): true once other words were typed. Resolves when it is done.
export async function searchOn(get, show, gone = () => false) {
  let last = await get();
  if (gone()) return;
  show(last);
  for (let i = 0; (last.unread || 0) > 0 && i < MORE_ROUNDS; i++) {
    let next;
    try { next = await get(); } catch { break; }
    if (gone()) return;
    if (!((next.unread || 0) < last.unread)) break;
    show((last = next));
  }
  if ((last.unread || 0) > 0 && !gone()) show({ ...last, stuck: true });
}
