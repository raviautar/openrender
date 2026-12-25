// Search on Your renders, past the newest ones. Plain JavaScript (the same rule as the laptop's viewer/hits.js
// createAsker), so the tests run it in Node.
//
// The server reads the newest renders that may hold the words first and says how many it didn't get to (unread). Asked
// again it goes on from there, since what it read stays read. So while unread goes down the same words are asked
// again, and each fuller answer is shown, until all is read or a round got no further: then it says stuck.

export const MORE_ROUNDS = 30;

// Looking inside renders reads every one that may hold the words, so the page asks only once a word says something:
// from 3 letters (2 in Chinese, Japanese or Korean, where two characters are often a word), and a moment after typing
// stops. Names are filtered at once all the same, on the page.
export const INSIDE_LETTERS = 3;
export const INSIDE_AFTER = 500;      // ms
const SYLLABLES = /[\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u;
export const lettersToGo = (term) => Math.max(0, (SYLLABLES.test(term) ? 2 : INSIDE_LETTERS) - [...term].length);
export const looksInside = (term) => lettersToGo(term) === 0;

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

// Search on a phone's own keyboard puts that keyboard away: what was found is under it. With a real keyboard Return leaves
// the field as it is.
export function keysAway(e, touch = matchMedia("(hover: none)").matches) {
  if (e.key !== "Enter" || !touch || e.nativeEvent?.isComposing || e.keyCode === 229) return;
  e.preventDefault();
  e.currentTarget.blur();
}
