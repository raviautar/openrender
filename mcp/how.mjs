// What an agent needs to know to build one kind of artifact, said where it builds one: in what create_artifact answers,
// and the first time a connection reads one of that kind. The tool list, which every chat pays for, names the fields;
// this says what they take.

import { ITEMS } from "./board-tools.mjs";
import { styleHelp } from "./slide-tools.mjs";
import { STICKY_FILLS } from "./notes.mjs";

export const HOW = {
  design: `How a design is built (design_ops): a board is one screen or page, its file <name>.dc.html; other boards link to it with <a href="Home.dc.html">, and interactive: true lets Play walk them. html is the screen's markup with its styles in <helmet><style>...</style></helmet>, or a whole board file (<!doctype html>, <script src="./support.js">, <x-dc>). A picture goes in with write_file to assets/<name>; a board names it <img src="../assets/<name>">. A phone is 390 × 844, a web page 1280 to 1440 wide and 800 to 900 for its first screen. A board without x, y goes 80 px right of the page's last one. Notes: sticky (text, fill: ${STICKY_FILLS.join(", ")}, w 240, size 16), title (big text above a row of boards: text, size 75, maxW), arrow and line (x, y to x2, y2; from and to "n:<note id>" or "b:<board file>" make an end follow it), rect and oval (text, fill, color), pen (d: an SVG path from x, y) and image (src: assets/<name> from write_file, alt); "• " starts a bullet, color is the words' or the stroke's. A sticky, a title, a rect and an oval turn into each other in place: note.update {set: {kind}} keeps its comments and arrows. Group a row's title, screens, notes and arrows, and a capture with its marks and stickies (group {ids}): x, y given to one of a group moves them all, as dragging one does on the page. Styles every board shares: with a design system (use_design_system) its var(--name) colours and type classes reach every board, so a colour changes in one place; else each board carries its own copy.`,
  slides: `How a deck is built: add_slide with a layout and its words, or html. A slide is 1920 × 1080 (4:3: 1440 × 1080) and loads the deck's project/theme.css, with the text styles ${styleHelp}. Your own html is markup for the slide's body (a flex column with padding), or a whole file that keeps <link rel="stylesheet" href="./theme.css"> and <script src="./support.js">. transition magic: what both slides show (same id or words) moves and resizes, the rest fades. Speaker notes go in notes, never in the slide. A chart: an empty <svg width="1600" height="700" data-oa-chart='{"type": "bar|column|stacked|line|area|pie", "title": "...", "labels": ["Jan", "Feb"], "series": [{"name": "Bikes", "values": [352, 368]}], "colours": ["#hex"]}'></svg> is drawn for you, and PowerPoint gets a real chart. Numbers from a sheet: "from": {"sheet": "<its id>", "range": "A1:A11, E1:E11"} in place of labels and series (first row: the names, first column: the labels); when the sheet changes, get_deck says which charts it no longer matches, and the same empty tag draws one again.`,
  whiteboard: `${ITEMS}
In the user's style: create_artifact with design_system, or use_design_system {id, system}, and a fill or color can be var(--name) of the system's colours, so a change to the system reaches the board; its words take the system's font. Don't copy its colours.`,
  data: `How a dashboard is built (edit_dashboard, paths and their data):
files/index.html {text}: the page; .js and .css files beside it load when it names them (edit_file changes part of one: project/files/index.html)
datasets/<id> {title, description?, link?, source}: source is {kind: "file", url, name, format: csv|tsv|json|text, more?: [{url, name}], key?: [columns]} (upload_dashboard_file gives the url; the next export of the same rows goes in more, and a later row with the same key takes the earlier one's place, so a day is added or corrected without copying rows; dash.data(id).came says when its rows came in), {kind: "sheet", artifact, sheet?, range?}, {kind: "url", url, format?, headers?}, {kind: "sqlite", file, query} or {kind: "store", path}. {{name}} in a url, range or query is a filter, with source.rules {name: {enum | pattern | type: number, minimum?, maximum? | items, minItems?, maxItems?}}
dash/meta {title, lang?}, dash/params {name: default}, dash/look {system: {name: Harbor|Iris|Sky|Default look}, tweaks?: {chartColors, pageColor, font, corners, textSize}}
data/<collection>/<doc>: a saved row; under data/users/ only data/users/me/...
drafts/<draft>/files|datasets|dash/params: the same in a draft, which the person sees in the page's place and saves or discards; new_draft {kind: dashboard, scrollyteller, visual-short or visual-analysis, from?: a version to remix} starts one, to propose another form or a big change, and paths without drafts/ then go into it.`,
  code: `How a web page or a React component keeps data between visits (window.storage; text only, localStorage doesn't work):
await storage.get(key, shared?) -> {value}, and it throws when nothing is saved: start from a default
await storage.set(key, text, shared?) writes over whatever is there: for what is only this person's
await storage.update(key, (now) => next, shared?) changes it on top of what is saved now (now is null when nothing is); when someone else wrote in between it runs again, so two people adding at the same moment both stay. Everything shared (a list, bookings, votes) changes with update, never get then set
storage.list(prefix?, shared?), storage.delete(key, shared?), storage.onChange(({shared}) => reload()) for another person's or an agent's change
Asking Claude: await claude.complete(prompt). The render-runtime skill has files and tools too.
In the user's style: use_design_system {id, system} puts the system's tokens first in the page, so var(--name) and its classes work and follow the system when it changes; don't copy its colours.
alert, confirm and prompt do nothing in a page (it can't open dialogs): ask and confirm in the page itself.
A page can't read a sheet: numbers that follow a sheet live are a dashboard's (create_artifact dashboard, a dataset with source {kind: "sheet", artifact}).
Use it before you call it done: look_at steps [{click: "Book"} (its words, a CSS selector, or [x, y] in the page), {type: "Sam", into: "Name"} (a field's label, placeholder or selector; a list takes the option of those words), {press: "Enter"} (or ArrowLeft, Space, Escape, a letter...), {wait: 500 or "Booked"}], 20 at most, with a real mouse and keys, then the picture where they left it (width 390: a phone). It runs on a copy of what the page saves, so nothing reaches the user's data; the answer says what it saved, a step that found nothing, and errors in its console.`,
  "design-system": `How a design system's files are written (write_design_system, {path: text | {"base64": "..."} | null to remove it}):
tokens.json: color (with themes), type (fonts, families, groups of styles), spacing, radius, shadow, any other {tokens: [...]}; the design-system skill has the grammar, and the answer lists every value it refused, with why: fix those
README.md: the brand book, its rules naming tokens; other *.md files are sections
components/<Comp>/README.md (first sentence: the summary) and components/<Comp>/preview.html (line 1: <!-- @dsCard group="Actions" height=88 -->); components/bundle.js (a classic script that sets window.<namespace>), bundle.css, index.d.ts, lib/*.js; components/Cover/preview.html is the cover, 960 wide and 240 to 360 high
design-system.json: title, namespace, the order of groups and of what is in them
fonts/<file> (it joins tokens.json), assets/<Group>/<file>
tokens.css, manifest.json, api/ and the README's generated part are written for you.`,
};

// The kind of artifact a tool reads, for the first read of one on a connection. A design system is read far more often to
// build with it than to write it: its files are said when one is made.
export const READS = { get_canvas: "design", get_deck: "slides", get_whiteboard: "whiteboard", get_dashboard: "data", get_code: "code" };
