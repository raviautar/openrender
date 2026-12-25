// OpenRender: the letters of a text file from before UTF-8. A plain CSV saved by Excel is written in the letters of its
// computer's country, and nothing in the file says which. Read by the page (viewer/dash-page.js) and the server
// (lib/dash-sources.mjs) alike. No imports.
//
//   oldLetters(bytes)        "shift_jis", "gbk", "euc-kr" or "windows-1251" when the bytes read clean as that and look like
//                            Japanese, Chinese, Korean or Russian; else null: Western European, which is how the rest is read
//   lettersLost(bytes, text) whether text, read as Western European, looks like it was written in other letters (£ódŸ), for a
//                            line that says so. Never for a file in UTF-8 or UTF-16
//
// It only says a language when much speaks for it: Crème brûlée, “it’s” and Ärzte all read clean as some Asian one too.

const HEAD = 1 << 16;

// The part to look at: from the line of the first letter that isn't a plain one, whole lines.
function part(b) {
  let h = 0;
  while (h < b.length && b[h] < 128) h++;
  if (h === b.length) return null;
  while (h > 0 && b[h - 1] !== 10 && b[h - 1] !== 13) h--;
  let end = Math.min(b.length, h + HEAD);
  if (end < b.length) { const cut = end; while (end > h && b[end - 1] !== 10 && b[end - 1] !== 13) end--; if (end === h) end = cut; }
  return b.subarray(h, end);
}
const readAs = (name, b) => { try { return new TextDecoder(name, { fatal: true }).decode(b); } catch { return null; } };
const count = (t, re) => (t.match(re) || []).length;

export function oldLetters(bytes) {
  const b = part(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes));
  if (!b) return null;
  let high = 0, beside = 0, small = 0, vowels = 0, ends = 0, words = 0;
  for (let i = 0; i < b.length; i++) {
    const x = b[i];
    if (x < 128) continue;
    high++;
    if (b[i - 1] > 127 || b[i + 1] > 127) beside++;
    if (x >= 0xe0) small++;
    if (x === 0xe0 || x === 0xe5 || x === 0xe8 || x === 0xee || x === 0xb3) vowels++;      // а е и о, and the Ukrainian і
    if (x >= 0xfb || (x >= 0xc0 && x < 0xe0)) ends++;                          // ы ь э ю я, and the capitals
  }
  // Russian and its neighbours: words all in such letters, mostly small ones, with their vowels (Greek has other ones in
  // these places) and capitals or the last of the alphabet (Hebrew has neither)
  for (let i = 0; i < b.length; i++) {
    if (b[i] < 128) continue;
    let j = i;
    while (j < b.length && b[j] > 127) j++;
    const near = (x) => (x >= 65 && x <= 90) || (x >= 97 && x <= 122);
    if (j - i >= 3 && !near(b[i - 1]) && !near(b[j])) words += j - i;
    i = j;
  }
  if (high >= 6 && words >= high * 0.7 && small >= high * 0.6 && vowels >= high * 0.25 && ends) return "windows-1251";

  // Japanese: its syllables (kana), or signs whose two bytes both stand past the plain letters
  const jp = readAs("shift_jis", b);
  if (jp) {
    const all = count(jp, /[^\x00-\x7f]/g), kana = count(jp, /[\u3041-\u30ff]/g), signs = count(jp, /[\u4e00-\u9fff]/g);
    let usual = 0;      // the signs in everyday use
    for (let i = 0; i < b.length; i++) if ((b[i] >= 0x81 && b[i] <= 0x9f) || b[i] >= 0xe0) { if (b[i] >= 0x88 && b[i] <= 0x97) usual++; i++; }
    if (kana + signs >= all * 0.7 && (kana >= 2 || (signs >= 3 && beside >= high * 0.4 && usual >= signs * 0.7))) return "shift_jis";
  }
  // Korean and Chinese: every such byte has another beside it, and the pairs are the common syllables and signs
  // (not one pair in a word of plain letters: that is DESCRIÇÃO, SITUAÇÃO)
  if (high >= 4 && beside >= high * 0.95) {
    let pairs = 0, korean = 0, chinese = 0, inWord = 0;
    const letter = (x) => (x >= 65 && x <= 90) || (x >= 97 && x <= 122);
    for (let i = 0; i < b.length; i++) {
      if (b[i] < 128) continue;
      const x = b[i], y = b[i + 1];
      pairs++;
      if (letter(b[i - 1]) && !(b[i + 2] > 127)) inWord++;
      if (x >= 0xa1 && x <= 0xa3) { korean++; chinese++; }      // marks: ，。（
      else if (y >= 0xa1) { if (x >= 0xb0 && x <= 0xc8) korean++; if (x >= 0xb0 && x <= 0xd7) chinese++; }
      i++;
    }
    if (inWord >= pairs * 0.5) return null;
    if (pairs >= 4 && korean >= pairs * 0.95 && readAs("euc-kr", b)) return "euc-kr";
    if (chinese >= pairs * 0.75 && readAs("gbk", b)) return "gbk";
  }
  return null;
}

export function lettersLost(bytes, text) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  if ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || b.subarray(0, 4096).includes(0)) return false;
  if (readAs("utf-8", b) != null || oldLetters(b)) return false;
  // three such letters in a row, or a sign in the middle of a word
  return /[\u00a1-\u00ff\u0152\u0153\u0160\u0161\u0178\u017d\u017e\u0192]{3,}|[\u00b9\u00b3\u00bc\u00be]\p{L}|\p{L}[\u00bf\u00a3]\p{L}|(^|[^\p{L}\d])[\u00a3][\u00c0-\u00ff]/mu.test(text);
}
export const LOST = "Some letters may have come in wrong: the file doesn't say which alphabet it was saved in. If they look odd, save it once more as CSV UTF-8 and bring that in";
