// Figures older than their sheet, before something goes out (a deck's or a doc's PDF, PowerPoint, Word, a picture, a
// print, a show): the same words everywhere, and the same question with one press to take the sheet's numbers first.
// Nothing changes unless that is pressed. An agent is told in its tool's answer, never asked (oldTold).
//
// oldWords({numbers, charts, where, sheets, said}) -> {lead, it}: where "on slide 4", "in this doc"; said: the lines.
// askOld({lead, it, sheet}, take) -> Promise<false: don't go on | true: go on (after take() when it was pressed)>
// oldTold({lead, it, sheet}, how) -> the lines an agent is told: what is old, that the file has it as it was, and how.
// Plain JavaScript, runs in Node and in browsers.

export const quote = (t) => `“${t.length > 48 ? t.slice(0, 47).trimEnd() + "…" : t}”`;

export function oldWords({ numbers = 0, charts = 0, where, sheets = 1, said = [] }) {
  const all = numbers + charts;
  const what = [numbers ? (numbers === 1 ? "a number" : `${numbers} numbers`) : "", charts ? (charts === 1 ? "a chart" : `${charts} charts`) : ""].filter(Boolean).join(" and ").replace(/^a/, "A");
  return {
    lead: `${what} ${where} ${all === 1 ? "no longer matches its sheet" : sheets === 1 ? "no longer match their sheet" : "no longer match their sheets"}`,
    it: `${said.slice(0, 3).join("; ")}${said.length > 3 ? "; …" : ""}.`,
  };
}

export async function askOld({ lead, it, sheet = null }, take) {
  const { confirmDialog } = await import("./ui.js");
  const a = await confirmDialog({ title: `${lead}${sheet ? ` ${quote(sheet)}` : ""}`, body: `${it} Take the sheet's numbers first?`, confirm: "Take them, then go on", other: "Go on as it is" });
  if (a === false) return false;
  if (a === true) await take();
  return true;
}

export const oldTold = ({ lead, it, sheet = null }, how) => [`${lead}${sheet ? ` ${quote(sheet)}` : ""}: ${it} The file has them as they were. ${how}`];
