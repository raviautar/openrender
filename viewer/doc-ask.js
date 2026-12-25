// What Ask agent puts in the chat for a doc, or for words picked in a file: the selection goes along whole. A few words in quotes; more (lines, a
// list, a table, several blocks) as a quote under the message, up to ASK_MAX characters, saying how much more there was.

export const ASK_MAX = 4000;

// words: the selection as Markdown ("" for none); tab: the tab's title when the doc has several. what, at: for something
// that is not a doc, what the words are in and where (", line 12").
export function askText(words = "", tab = "", { what = "the doc", at = "" } = {}) {
  const on = at || (tab ? `, tab “${tab}”` : "");
  if (!words) return `About this doc${on}: `;
  if (words.length <= 80 && !words.includes("\n")) return `About “${words}”${on}: `;
  const cut = words.length > ASK_MAX ? words.slice(0, ASK_MAX).replace(/\s+\S*$/, "") : words;
  const more = words.length - cut.length;
  return `About these words in ${what}${on}:\n${cut.split("\n").map((l) => `> ${l}`.trimEnd()).join("\n")}${more ? `\n> … (${more.toLocaleString("en")} more characters)` : ""}\n\n`;
}
