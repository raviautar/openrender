// OpenRender: an Excel, CSV or TSV file on this computer brought into a sheet, by the MCP tool import_sheet and by
// `openrender import`. The server reads it (POST /api/artifacts/<id>/sheet/import); it only ever adds.

import { readBack } from "../lib/xlsx-back.mjs";
import { tableText } from "../lib/sheet-in.mjs";
import path from "node:path";
import { localFile } from "./local-file.mjs";

const enc = encodeURIComponent;
const str = (description) => ({ type: "string", description });

// The file itself instead of its path: for a file that isn't on this computer, and on the hosted site.
export const SENT = {
  name: str("orders.csv..."), content: str("A .csv, .tsv or .md's text."),
  base64: str("An .xlsx, .pptx or .zip's bytes."),
};

export const IMPORT_SHEET = {
  name: "import_sheet", also: "import_file",
  description: "Bring an Excel, CSV or TSV file into a new sheet; with id into that one, as new tabs; with sheet too, next month's rows into the list that tab holds (told which it has already). Tell the user what the answer says didn't come in.",
  inputSchema: { type: "object", properties: {
    path: { type: "string" }, ...SENT, id: { type: "string" }, sheet: str("The tab whose list gets the file's new rows, or an empty one a CSV fills."), title: { type: "string" },
    text: { type: "boolean", description: "CSV: keep 7.50 and =1+2 as text." },
  }, additionalProperties: false },
};

export const isSheetFile = (p) => /\.(xlsx|csv|tsv)$/i.test(String(p || ""));
// Whether a plain text file goes in as a sheet: said so (into a sheet, or its values as text), or plainly a table; else it
// is a doc of its words, as on the home page.
export const isSheetText = (buf, { id, sheet, text } = {}) => !!(id || sheet || text) || tableText(buf);
// What to do with a file that another import tool takes, or that has to be saved as something else first; null when it's
// one for `tool`.
export function otherTool(file, tool) {
  const ext = path.extname(String(file || "").trim()).toLowerCase(), name = path.basename(String(file || ""));
  const right = /^\.(xlsx|csv|tsv)$/.test(ext) ? "import_sheet" : /^\.(pptx|ppsx|potx|pptm|ppsm|potm)$/.test(ext) ? "import_deck" : ext === ".zip" ? "import_design" : /^\.(md|markdown|docx)$/.test(ext) ? "import_doc" : /^\.(json|tokens)$/.test(ext) ? "import_tokens" : null;
  if (right && right !== tool) return `${name} is ${{ import_sheet: "a spreadsheet", import_deck: "a PowerPoint file", import_design: "a .zip", import_doc: ext === ".docx" ? "a Word file" : "a Markdown file", import_tokens: "a JSON file" }[right]}: use import_file`;
  if (/^\.(doc|odt|rtf|pages)$/.test(ext)) return `${name} can't be read as it is: save it as a Word file (.docx) and give that to import_file`;
  if (/^\.(xls|xlsm|xlsb|xltx|xltm|ods|numbers)$/.test(ext)) return `${name} can't be read as it is: save it as an Excel workbook (.xlsx) and give that to import_file`;
  return null;
}

// call(method, path, body, type) -> the answer. name: the agent's. -> {id, title, made, url, ...the route's answer}
// sent: the file itself, {buf, file: its name}, instead of path.
export async function importSheet({ call, name, path: from, sent = null, id = null, sheet = null, title = null, text = false, Err = Error }) {
  const no = otherTool(sent ? sent.file : from, "import_sheet");
  if (no) throw new Err(no);
  if (sent && !/\.(xlsx|csv|tsv|txt)$/i.test(sent.file)) throw new Err(`import_sheet takes an Excel (.xlsx), CSV or TSV file, not ${sent.file}`);
  const buf = sent ? sent.buf : localFile(from, { kind: "sheet", arg: "path", ToolError: Err });
  const file = sent ? sent.file : path.basename(String(from).trim()), ext = path.extname(file).slice(1).toLowerCase(), format = ext === "txt" ? "csv" : ext;
  if (!buf.length) throw new Err(`${file} is empty`);
  if (format === "xlsx" && text) throw new Err("text is for a CSV or TSV file: an Excel file brings each value as it is stored");
  if (!id && sheet) throw new Err("sheet is a tab of the sheet that id names; leave it out for a new sheet");
  if (id && title) throw new Err("title names a new sheet; with id the file goes into that one, and organize_artifact renames it");
  // An Excel file of a sheet here, come back: onto that sheet as the changes made in it, not a new one (lib/xlsx-back.mjs),
  // unless it was given a title of its own: last month's file as this month's
  let why = "";
  if (!id && format === "xlsx") {
    let home = null;
    try { home = readBack(buf).source; } catch {}
    if (home) try { home = await call("GET", `/api/artifacts/${enc(home)}`); if (home.type !== "sheet" || home.readOnly || (title && String(title).trim().toLowerCase() !== String(home.title).trim().toLowerCase())) home = null; } catch { home = null; }
    if (home) {
      const r = await call("POST", `/api/artifacts/${enc(home.id)}/sheet/import?${new URLSearchParams({ format, file, as: "agent", name, back: "1" })}`, buf, "application/octet-stream");
      if (!r.notBack) return { ...r, id: home.id, title: home.title, url: home.url, made: false, file };
      why = r.why || "";      // (it can't be told what they changed: a new sheet, and that is said)
    }
  }
  let a;
  if (id) {
    a = await call("GET", `/api/artifacts/${enc(id)}`);
    if (a.type !== "sheet") throw new Err(`${id} is not a sheet: id names the sheet the file's tabs go into; leave it out for a new sheet${a.type === "data" ? ", or give a dashboard its data with upload_dashboard_file" : ""}`);
  } else a = await call("POST", "/api/artifacts", { type: "sheet", title: title || file.replace(/\.[^.]+$/, "").slice(0, 200) });
  const q = new URLSearchParams({ format, file, as: "agent", name, ...(sheet ? { sheet } : {}), ...(text ? { text: "1" } : {}) });
  try { return { ...(await call("POST", `/api/artifacts/${enc(a.id)}/sheet/import?${q}`, buf, "application/octet-stream")), ...(why ? { why } : {}), id: a.id, title: a.title, url: a.url, made: !id, file }; } catch (e) {
    if (!id) await call("DELETE", `/api/artifacts/${enc(a.id)}`).catch(() => {});      // all of it or nothing
    throw e;
  }
}

const MOST = 40;
const listed = (lines) => [...lines.slice(0, MOST).map((l) => `- ${l}`), ...(lines.length > MOST ? [`- and ${lines.length - MOST} more`] : [])];
// What it did, in lines for an agent or a terminal.
export function sheetImported(r, link, { undo = "To take it back: undo_change" } = {}) {
  if (r.backTo) return cameBackLines(r, link);
  if (r.into) return addedLines(r, link, undo);
  const tabs = r.sheets.map((s) => `${s.id} “${s.name}” ${s.used || "(empty)"}${s.hidden ? " (hidden)" : ""}`), left = (r.left || []).map((l) => `${l.what}: ${l.why}.`);
  return [
    `${r.made ? `Made the sheet "${r.title}" (${r.id}) from` : `Added to "${r.title}" (${r.id}):`} ${r.file}${r.rows ? `, ${r.rows.toLocaleString("en-US")} row${r.rows === 1 ? "" : "s"}` : ""}`,
    link,
    ...(tabs.length === 1 ? [`Tab: ${tabs[0]}`] : ["Tabs:", ...tabs.map((t) => `- ${t}`)]),
    // (In a sheet that was there, the rows of its other tabs may have moved since they were read: get_sheet says.)
    ...(r.why ? [`${r.why}. ${r.made ? "So it is a sheet of its own now" : "So its tabs are beside the sheet's own now"}: tell the user.`] : []),
    ...(r.made && r.run ? [`base: ${r.seq}.${r.run}`] : []),
    ...(r.near ? [`${r.near.from ? `The columns of its “${r.near.from}”` : "Its columns"} are those of the list on “${r.near.tab}” (${r.near.range}). When these are that list's next rows: undo_change, then import_file again with sheet ${JSON.stringify(r.near.sheet)}: its new rows go under the list, each column in its place, without the ones already there, and the answer names the new columns and what is spelled otherwise ("Anna" for "Ana"), for you to set right after.`] : []),
    ...(r.notEmpty ? [`“${r.notEmpty}” holds something, so the file has a tab of its own.`] : []),
    ...(r.renamed?.length ? [`Taken already, so named differently here: ${r.renamed.map((x) => `${x.tab ? "tab" : "name"} “${x.tab || x.name}” is now “${x.now}”`).join(", ")}.`] : []),
    ...(r.odd ? [`Stayed text in a column of numbers or dates, so a sum leaves ${r.odd.length + (r.oddMore || 0) === 1 ? "it" : "them"} out: ${r.odd.map((x) => `${x.at} “${x.says}”`).join(", ")}${r.oddMore ? ` and ${r.oddMore} more` : ""}.`] : []),
    ...(r.note ? [r.note] : []),
    ...(r.abroad ? [`Many cells stayed text that read as another country's way of writing numbers or dates (${r.abroad.slice(0, 3).map((x) => `“${x}”`).join(", ")}), and a date that did come in may have its day and month the wrong way round. Say the file's country first (edit_sheet ${JSON.stringify({ id: r.id, ops: [{ op: "book.update", locale: "nl-NL" }] })}, for a Dutch one), then bring the file in again with this id and delete the tab “${r.sheets[0].name}”.`] : []),
    ...(left.length ? ["What didn't come in as it is in the file. Tell the user:", ...listed(left)] : []),
    ...(r.made ? [] : [`${undo[0].toUpperCase()}${undo.slice(1)}.`]),
  ].join("\n");
}

// A CSV whose names are those of a list that is there: what went in under it, and what to tell or ask the user.
function addedLines(r, link, undo) {
  const x = r.into, n = (k) => `${k.toLocaleString("en-US")} row${k === 1 ? "" : "s"}`, sure = x.spelled.filter((s) => s.sure), ask = x.spelled.filter((s) => !s.sure), there = x.there - x.differ.length;
  return [
    x.add ? `Added ${n(x.add)} of ${r.file} to the list on “${x.tab}” of "${r.title}" (${r.id}), rows ${x.at} to ${x.at + x.add - 1}, each column under its own name.` : `Nothing in ${r.file} is new to the list on “${x.tab}” of "${r.title}" (${r.id}).`,
    link,
    ...(x.others ? [`Only its tab “${x.from}” was read: ${x.others.map((t) => `“${t}”`).join(", ")} stayed out.`] : []),
    ...(there ? [`${n(there)} of it ${there === 1 ? "was" : "were"} in the list already and went in no second time.`] : []),
    ...(x.twice ? [`${n(x.twice)} of it ${x.twice === 1 ? "is" : "are"} on “${x.kin}” already, day and all, and stayed out, so that the tabs together count nothing twice: say so.`] : []),
    ...(x.differ.length ? [`${n(x.differ.length)} of it ${x.differ.length === 1 ? "is" : "are"} in the list too but read otherwise. The list kept its own; ask the user:`, ...listed(x.differ.map((d) => `row ${d.r + 1}${d.key ? ` (${d.key})` : ""}: ${d.cells.map((c) => `${c.name} is ${c.was}, ${c.now} in the file`).join("; ")}`))] : []),
    ...x.cols.map((c) => (c.how === "like" ? `Its column “${c.name}” went in “${c.to}”, by what is in it: say so.` : c.how === "new" ? `“${c.name}” is a new column, after the list's own.` : c.how === "sum" ? `“${c.name}” is worked out by the list's own formula, not taken from the file.` : `“${c.name}” isn't in the list and was left out: say so.`)),
    ...sure.map((s) => `“${s.from}” is written “${s.to}”, as in the list (${n(s.n)}).`),
    ...ask.map((s) => `“${s.from}” (${n(s.n)}) isn't in “${s.name}” yet, and “${s.to}” is: ask the user whether they are one.`),
    ...(x.totals ? [`${x.totals === 1 ? "Its last row adds" : `Its last ${x.totals} rows add`} up the others and stayed out.`] : []),
    ...(x.dropped?.length ? [`${n(x.dropped.length)} of the list ${x.dropped.length === 1 ? "isn't" : "aren't"} in the file, though the ones around ${x.dropped.length === 1 ? "it" : "them"} are (cancelled since?). ${x.dropped.length === 1 ? "It stays" : "They stay"} in the list and in its totals; ask the user:`, ...listed(x.dropped.map((d) => `row ${d.r + 1}: ${d.key}`))] : []),
    ...(x.missing.length ? [`It has nothing for ${x.missing.map((m) => `“${m}”`).join(", ")}: empty in the new rows.`] : []),
    ...(x.grew.length ? [`These take the new rows in: ${x.grew.slice(0, 12).join(", ")}${x.grew.length > 12 ? ` and ${x.grew.length - 12} more` : ""}.`] : x.add ? ["No total, chart or rule over the list took the new rows in: look at the formulas that should."] : []),
    ...(x.add ? [`${undo[0].toUpperCase()}${undo.slice(1)}.`] : []),
  ].join("\n");
}

// An Excel file of this sheet, come back: what was changed in it, where each change goes in the sheet now, what isn't
// certain where it goes, and the edit that takes what is, for when the user says so.
function cameBackLines(r, link) {
  const who = r.by || "whoever changed the file", said = r.said ? `${r.said[0].toUpperCase()}${r.said.slice(1)}` : "";
  const kept = r.kept?.length ? ["Not taken, the sheet keeps its own:", ...listed(r.kept)] : [], apart = r.apart || [];
  if (!r.back) return [
    `${r.file} came back onto "${r.title}" (${r.id}), the sheet it was sent from: ${r.kept?.length ? "there is nothing in it to take" : r.said ? `everything changed in it is in the sheet already (${r.said})` : "nothing in its cells differs from the sheet as it was sent"}.${r.comments ? ` ${r.comments === 1 ? "Its comment is" : `Its ${r.comments} comments are`} on the sheet now (list_comments).` : ""}`,
    ...kept, link].join("\n");
  const cells = r.cells.map((c) => `${c.at} on “${c.tab}”: ${c.was} → ${c.now}`), moved = [r.lines > (r.gone?.length || 0) && "with the rows and columns they put in", r.gone?.length && "before the ones they took out go"].filter(Boolean), takes = cells.length || r.gone?.length || r.plan?.length || !apart.length;
  return [
    `It came back onto "${r.title}" (${r.id}), the sheet it was sent from, as ${who}'s changes, kept beside it: nothing in the sheet changed. The user takes or leaves them on the sheet (Look at it, Take all). Meant as a new sheet? import_file again with a title of its own.`,
    link,
    `${said}, from the sheet as it was sent.${cells.length ? ` Where each goes in the sheet now${moved.length ? ` (${moved.join(", ")})` : ""}:` : ""}`,
    ...listed(cells), ...(r.more ? [`- and ${r.more} more`] : []),
    ...(r.gone?.length ? ["Taken out, by where they are in the sheet now:", ...listed(r.gone)] : []),
    ...(r.comments ? [`${r.comments === 1 ? "A comment" : `${r.comments} comments`} by ${who}, on their cells now (list_comments).`] : []),
    ...(apart.length ? [`Not certain where ${apart.length === 1 ? "this goes, so it isn't" : "these go, so they aren't"} in ${takes ? "the edit below or in " : ""}Take all. Ask the user about ${apart.length === 1 ? "it" : "each"}, don't guess:`, ...listed(apart)] : []),
    ...kept,
    ...(r.clash?.length ? [`Changed here too since it was sent, so theirs would go over it: ${r.clash.slice(0, 8).join(", ")}${r.clash.length > 8 ? ` and ${r.clash.length - 8} more` : ""}. Ask first.`] : []),
    ...(takes ? [r.plan ? `To take ${apart.length ? "the rest" : "all of it"} as it is in the file, when the user says so: edit_sheet ${JSON.stringify({ id: r.id, ops: r.plan })}` : "Too much to hand over as one edit: the user takes it on the sheet, or take the cells above with edit_sheet."] : []),
  ].join("\n");
}
