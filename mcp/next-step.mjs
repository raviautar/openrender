// What an agent does next after a refusal whose words come from the server or from what the page shares with it: there
// they are said for a person ("version history still has it"), so the tools that do it are named here. One place, for
// every tool, here and on the hosted site (mcp/tools.mjs).
//   [a refusal's words, what they become]
const NEXT = [
  // whiteboards (viewer/board-ops.js)
  [/no item undefined$/, "id is needed: the item's id, as get_whiteboard shows it"],
  [/(no item "[^"]*")$/, "$1; get_whiteboard shows the ids, a page at a time"],
  [/item (\S+) is locked$/, 'item $1 is locked. Only when the user asks, unlock it first, in a call of its own: update_items {items: [{"id": "$1", "locked": false}]}'],
  [/an item is an object$/, 'item is needed: {"op": "item.add", "item": {"kind": "sticky", "text": "…", "x": 0, "y": 0, "w": 180, "h": 180}}; add_items places and sizes it for you'],
  [/set is an object$/, 'set is needed, with the fields to change: {"id": "…", "set": {"text": "…"}}'],
  [/ needs (?:x and y|w and h above 0)$/, " needs x, y, w and h; add_items places and sizes it for you"],
  [/parent ("[^"]*") is not a section$/, "parent $1 is not a section's id; get_whiteboard shows the ids"],
  [/; pass force: true to remove (?:it|them) too$/, ", which would go too: only if the user wants that, send it again with force: true"],
  // undo and versions
  [/^\S.* has made no change here since it connected\. Its last/, "You changed nothing here since you connected. Your last"],
  [/^\S.* has made no change here since it connected\. The last by that name/, "You changed nothing here since you connected. The last by your name"],
  [/^\S.* has no change here that can be undone$/, "You have no change here to undo. list_changes {id} shows what other agents changed, list_versions what it was like before"],
  [/^(no change \S+ here); an agent's last (\d+) changes are kept$/, "$1; list_changes {id} lists the last $2, which are kept"],
  [/^One part of a sheet's change can't be undone on its own: .*$/, "only doesn't work on a sheet: writes: 1 takes back your last write, and set_cells puts single cells back"],
  [/[Vv]ersion history (?:still )?has (it|what was there before)\.?$/, "list_versions shows $1, restore_version brings it back"],
  [/An earlier version can be brought back\.$/, "list_versions and restore_version bring back an earlier one, or write_motion writes it whole"],
  [/^(no version \S+)$/, "$1; list_versions lists them with their ids"],
  // things named by their id
  [/^(no design system \S+)$/, '$1: give its id; list_artifacts {type: "design-system"} lists them'],
  [/^(no folder ".*")$/, '$1; list_folders lists them, edit_folder {action: "create", name} makes one'],
  [/^(no comment thread \S+ on \S+)$/, "$1; list_comments shows them"],
  [/^(no suggestion \S+ is open: .*)$/, "$1. get_doc with suggestions: true lists the open ones"],
  [/^(no file \S+ in this design system)$/, "$1; get_artifact shows its files"],
  [/^only its author changes a suggestion$/, "only its author changes a suggestion: answer_suggestion with reply says what you would change, or make your own with edit_doc (suggest: true)"],
  [/to take the suggestion back, withdraw it$/, "withdrawn: true takes the suggestion back"],
  [/duplicate it to edit$/, "duplicate_artifact makes a copy you can edit"],
  [/^unknown type (".*"); one of .*$/, "unknown type $1; one of design, whiteboard, doc, slides, sheet, dashboard, design-system, motion; a web page, React, SVG, Mermaid or code file: create_code"],
  // what isn't there where OpenRender runs
  [/^a picture needs Chrome or Chromium where OpenRender runs$/, "a picture needs Chrome or Chromium where OpenRender runs, and there is none: trying again won't change that. Read the render back instead (get_canvas, get_doc, get_sheet, get_deck...) and tell the user nobody has looked at it yet"],
  [/^(Export|PDF|Reading a dashboard) needs Chrome or Chromium where OpenRender runs$/, "$1 needs Chrome or Chromium where OpenRender runs, and there is none: trying again won't change that, so tell the user. Formats that are only text (html, md, docx, xlsx, csv) don't need it"],
  [/; sheet\.hide \{sheet, hidden: false\} shows it$/, '; edit_sheet {ops: [{"op": "sheet.hide", "sheet": "…", "hidden": false}]} shows it, if the user wants that'],
  // dashboards' sources (lib/dash-sources.mjs)
  [/^This reads from somewhere the dashboard doesn't read from yet\. .*$/, 'Nothing was read: this dashboard doesn\'t read from there yet. Write it as a dataset first (edit_dashboard {"op": "set", "path": "datasets/<id>", "data": {"title": "…", "source": {…}}}), then query_source shows its rows'],
  [/^(the (?:later )?file .*?) isn't here$/, "$1 isn't stored in this dashboard: upload_dashboard_file stores it and gives the url for the source"],
  [/^refused: (\S+) has no rule, so it takes only plain values \(no quotes or backslashes\)$/, 'refused: the filter $1 has a quote or a backslash in it and no rule: add "rules": {"$1": {"type": "string"}} to the dataset\'s source'],
  [/^(refused: (\S+) is (?:a private or local address \(.*\)|this computer)); add it to OPENRENDER_DATA_HOSTS to allow it$/, "$1. Save its answer as a file and give that instead (upload_dashboard_file, or fill_from_source with path); only the user can allow the address, by starting OpenRender with OPENRENDER_DATA_HOSTS=$2"],
  [/^refused: sqlite sources read files under OPENRENDER_DATA_SQL_DIR, and it isn't set$/, "refused: a sqlite file is read only when the user starts OpenRender with OPENRENDER_DATA_SQL_DIR, the folder it is in. Save the rows as CSV and give that instead (upload_dashboard_file)"],
  [/ \(over HTTP: [^)]*\)$/, ""],
];
const FIRST = /^(?:Nothing was (?:changed|written|done)[:.] )?(?:op \d+ \(\S+\): )?/;
// m: the refusal's words. What was not done and which op it was stay in front.
export function nextStep(m) {
  if (typeof m !== "string") return m;
  const front = FIRST.exec(m)[0], rest = m.slice(front.length);
  for (const [re, to] of NEXT) if (re.test(rest)) return front + rest.replace(re, to);
  return m;
}
