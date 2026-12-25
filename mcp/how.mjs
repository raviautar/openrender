// What an agent needs to know to build one kind of artifact, said where it builds one: in what create_artifact answers,
// and the first time a connection reads one of that kind. The tool list, which every chat pays for, names the fields;
// this says what they take.

import { ITEMS } from "./board-tools.mjs";
import { styleHelp } from "./slide-tools.mjs";

// How a first draft becomes this person's and not a template's: two directions that differ with the subject, so no one
// look is taught. Given with each kind people look at.
const DIRECTION = `a direction from the subject, not a template's: a bike repair shop, oil black and signal orange, a condensed sans, packed; a midwives' practice, clay tones, a soft serif, airy.`;

export const HOW = {
  // (three drafts of one page of house rules in a row had a second title in the text or a table past its edge, and a round to put that right)
  doc: `The title stands at the top of the doc already: the text starts with its first sentence, and its headings with ##. A table is as wide as the text by itself. A page holds about 600 words, 300 with headings, lists and tables; look_at says how many it prints on. The docs skill has the rest: outlines, callouts, charts, dates.`,
  design: `How a design is built (design_ops): a board is one screen or page, its file <name>.dc.html; other boards link to it with <a href="Home.dc.html">, and interactive: true lets Play walk them. html is the screen's markup with its styles in <helmet><style>...</style></helmet>, or a whole board file (<!doctype html>, <script src="./support.js">, <x-dc>). A picture goes in with write_file to assets/<name>; a board names it <img src="../assets/<name>">. A phone is 390 × 844 (body text 15 to 17 px, the app's own items), a web page 1280 to 1440 wide (body 16 to 20 px; its first 800 to 900 px say what this is, for whom). A board without x, y goes 80 px right of the page's last one. Notes: their fields are in the design skill. A sticky, a title, a rect and an oval turn into each other in place: note.update {set: {kind}} keeps its comments and arrows. Group a row's title, screens, notes and arrows (group {ids}): x, y given to one moves them all. The same piece on many boards (a header, a tab bar): one board.same {file, find: "header", html}, not an edit per board. The first screen goes up alone, as soon as it is written: until then the user sees an empty page. Styles every board shares: with a design system (use_design_system) its var(--name) colours and type classes reach every board, so a colour changes in one place; else each board carries its own copy.
Take ${DIRECTION}`,
  slides: `How a deck is built: add_slide with a layout and its words, or html. A slide is 1920 × 1080 and loads project/theme.css: text styles ${styleHelp}. Your own html is the body's markup (a flex column with gaps; words in a <div> of yours touch until it has a gap too), or a whole file with its <link> to ./theme.css and <script src="./support.js">. A chart: an empty <svg width="1600" height="700" data-oa-chart='{"type": "bar|column|stacked|line|area|pie", "labels": ["Jan", "Feb"], "series": [{"name": "Bikes", "values": [352, 368]}], "colours": ["#hex"]}'></svg> is drawn (in PowerPoint a chart). Numbers from a sheet: the slides skill.
Make the theme this talk's first (deck.update theme_css: --font, --ink, --accent, --slide-bg): take ${DIRECTION} One point a slide, said in its heading, with a picture, chart or big number. Propose a split or plan only if they asked for one, marked so; a fact is a gap.`,
  whiteboard: `${ITEMS}
In the user's style: create_artifact with design_system, or use_design_system {id, system}, and a fill or color can be var(--name) of the system's colours, so the board follows the system; its words take its font. Don't copy its colours.`,
  data: `How a dashboard is built (edit_dashboard, paths and their data):
files/index.html {text}: the page; .js and .css files beside it load when it names them (edit_file changes part of one, write_file {from} takes one drafted in a file: project/files/index.html)
datasets/<id> {title, description?, link?, source}: source is {kind: "file", url, name, format: csv|tsv|json|text, more?: [{url, name}], key?: [columns]} (upload_dashboard_file gives the url; more and key take later exports: the data skill), {kind: "sheet", artifact, sheet?, range?}, {kind: "url", url, format?, headers?}, {kind: "sqlite", file, query} or {kind: "store", path}. {{name}} in a url, range or query is a filter, with source.rules {name: {enum | pattern | type: number, minimum?, maximum? | items, minItems?, maxItems?}}
dash/meta {title, lang?}, dash/params {name: default}, dash/look {system: {name: Harbor|Iris|Sky|Default look}, tweaks?: {chartColors, pageColor, font, corners, textSize}}: make it this business's (its name, its colours in chartColors, its currency); no data: sample rows with the page saying so at the top, or ask when the numbers are the point
data/<collection>/<doc>: a saved row; under data/users/ only data/users/me/...
The page, here for a source invoices and dash/params {today: "2026-04-15"} (plain scripts, no imports; d3 and dash are there; look_at with steps uses it):
<meta name="dash-one-writer"><style>.card{background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:var(--cds-pad-lg)}</style>
<h1>Who to chase</h1><p><b data-draw="total" data-source="total"></b> is late.</p>
<section class="card" id="late"><h2>Late, by client</h2><table data-source="late" data-row-key="Client"><thead><tr><th data-field="Client">Client</th><th data-field="Amount">Amount</th></tr></thead><tbody data-draw="late"></tbody></table></section>
<script>
const eur = (n) => "€" + d3.format(",.0f")(n);
dash.calc("late", {inputs: ["invoices"], title: "Late", description: "Due and not paid", fn: (rows) => d3.rollups(rows.filter((r) => !r.Paid && r.Due < dash.params().today), (v) => d3.sum(v, (r) => +r.Amount), (r) => r.Client).map(([Client, Amount]) => ({Client, Amount}))});
dash.calc("total", {inputs: ["late"], fn: (rows) => d3.sum(rows, (r) => r.Amount)});
dash.draw("total", (el) => { const t = dash.data("total"); el.textContent = t.status === "ok" ? eur(t.data) : t.message || "…"; });
dash.draw("late", (el) => d3.select(el).selectAll("tr").data(dash.data("late").data || []).join("tr").selectAll("td").data((r) => [r.Client, eur(r.Amount)]).join("td").text(String));
</script>
dash.data(id): {status: ok|loading|error|missing, data, columns, message}. Dates and a CSV's numbers are text as shown (give a sheet's dates yyyy-mm-dd, and they compare). dash.setParams({today}) sets a filter. A calc or drawing runs again when what it read changes. The check compares each marked number with its data. A chart: data-source on its box, your own SVG with d3 in var(--dash-chart-1) to 8, and dash.describe(el, {type, title}, {labels, series: [{name, values}]}). The first screen answers what was asked: who or what, by name with its amount; for a choice, what each option brings, with what that rests on beside it. Under it: what was counted and left out.
drafts/<draft>/...: a proposal the person saves or discards, started by new_draft {kind, from?}.`,
  code: `A page people look at: ${DIRECTION} Its choices as CSS variables at the top.
Data between visits: window.storage, text only (localStorage doesn't last), this render's alone (pages that share data are one page with views):
await storage.get(key, shared?) -> {value}; it throws when nothing is saved
await storage.set(key, text, shared?) writes over
await storage.update(key, (now) => next, shared?) builds on what is saved now (now null when nothing is) and runs again if someone wrote between: all that is shared (a list, bookings, votes) changes with update, never get then set
storage.list(prefix?, shared?), storage.delete(key, shared?), storage.onChange(fn) for someone else's change
await claude.complete(prompt) asks Claude; use_design_system {id, system} puts the user's style first. The code skill has the rest.
Use it before you call it done: look_at with steps, on a copy of its data.`,
  part: `A 3D part is one JavaScript file: it imports from "replicad" and nothing else, in millimetres with z up, and exports params and a function that returns a solid:
import { drawRoundedRectangle, drawCircle } from "replicad";
export const params = { width: { value: 60, min: 30, max: 120, about: "Outside" }, wall: { value: 2, min: 1, max: 5, step: 0.5 }, feet: true };
export default function tray({ width, wall, feet }) {
  let t = drawRoundedRectangle(width, 40, 6).sketchOnPlane("XY").extrude(20).shell(wall, (f) => f.inPlane("XY", 20));
  if (feet) for (const x of [-width / 3, width / 3]) t = t.fuse(drawCircle(4).translate(x, 0).sketchOnPlane("XY", -2).extrude(2.5));
  return t;
}
params: what the person changes beside the part, each a plain value or {value, min, max, step, options, label, unit, about}; with min and max it has a slider. Every size they may want goes in, written as a number; what follows from others is worked out in the function
Outlines: drawRectangle(w, h), drawRoundedRectangle(w, h, r), drawCircle(r), drawPolysides(r, sides), drawText(text, {fontSize}), all round [0, 0]; draw([x, y]).hLine(d).vLine(d).lineTo([x, y]).sagittaArcTo([x, y], bulge).customCorner(r).close(). They take .cut .fuse .intersect .translate(x, y) .rotate(degrees) .fillet(r) .offset(d)
Solids: outline.sketchOnPlane("XY" | "XZ" | "YZ", offset).extrude(h), towards +z, -y or +x; .revolve() of an outline on "XZ" with x of 0 or more; sketch.loftWith(sketch); makeCylinder(r, h, [x, y, z], [0, 0, 1]), makeSphere(r), makeBox(corner, corner). They take .cut .fuse .intersect .translate(x, y, z) .rotate(degrees, [x, y, z], axis) .mirror("XY")
.fillet(r, (e) => e.inDirection("Z")) or .chamfer: edges by inDirection, inPlane("XY", z), ofLength, ofCurveType("CIRCLE"), containsPoint([x, y, z]), either([...]), not(...). .shell(wall, (f) => f.inPlane("XY", top)) hollows it, that face open
translate, rotate, mirror and scale use the shape up: shape.clone().translate(...) when it is needed again
So that it closes: joined solids overlap a little, a cutter goes 1 mm past the face it cuts, corners are rounded in the outline, and a fillet comes last, with room at both ends of its edge
Several pieces: return [{shape, name: "Lid", color: "#c2410c"}, ...], set apart as they are printed; clearance between pieces that fit: 0.2 to 0.4 mm
get_code run says its size, its volume and a gap in its surface; look_at shows it from above, the front, the side and at an angle with its sizes: hold them against what was asked. export_artifact format stl or 3mf (printing), step (CAD). The person turns it, changes params and takes the files out themselves.`,
  motion: `An animation is one JSON file (motion in create_artifact and write_motion; edit_motion changes parts of it). Scenes play one after another, times are seconds into the scene:
{"size": [1920, 1080], "theme": {"ground": "#f4efe6", "ink": "#1b2a22", "accent": "#d9582b"}, "scenes": [
 {"id": "hook", "length": 4, "camera": {"keys": {"zoom": [[0, 1], ["tail", 1.05, "linear"]]}}, "elements": [
  {"id": "title", "type": "text", "text": "Forty loaves", "y": 470, "size": 180, "weight": 700, "in": {"type": "slide", "by": "word"}},
  {"id": "count", "type": "text", "text": "{value} sold by nine", "y": 690, "size": 64, "value": 0, "from": 0.5, "in": {"type": "fade"}, "keys": {"value": [[0.7, 0], [2, 40, "out"]]}}]},
 {"id": "end", "length": 3, "transition": {"type": "push"}, "elements": [
  {"id": "sun", "type": "shape", "shape": "ellipse", "w": 420, "h": 420, "fill": "var(--accent)", "from": 0.4, "in": {"type": "pop"}}]}],
 "sounds": [{"id": "music", "make": {"mood": "warm"}, "volume": 0.5}, {"id": "whoosh", "make": {"effect": "whoosh"}, "at": 3.6}]}
x, y: an element's middle (left out: the frame's). type: text, shape (rect, ellipse, line, polygon, path), image and video (src "assets/...", put there with write_file {from}), svg, group, code. in, out: fade, slide, pop, blur, wipe, reveal, draw, type; by word or letter. keys: {property: [[time, value, ease]]} moves any number. under, over: elements below or above every scene.
Sounds: src is the user's file; make has mood (calm, warm, bright, steady, playful, tense) or effect (whoosh, swish, pop, click, tick, chime, done, rise, hit, drop, sparkle, typing). duck: {"under": "voice"} turns one down under another.
A voice of the user's: add it as a sound, make the scenes as long as it is, then edit_motion {captions: "one line\\nfor each caption"} with the words said times them to its pauses. get_motion has those times: build the scenes on them.
Big type (headlines from 110 px, nothing under 36), one idea a scene, 2 to 5 s each; something moves slowly while the rest stands still; the end rests. look_at {id, times} before you call it done; export_artifact makes the mp4. The motion skill has the rest.`,
  "design-system": `A design system's files (write_design_system {path: text | {"from": your file or folder} | {"base64"} | null}): tokens.json alone first, so the user sees it while you write the rest, in a call or two
tokens.json: {"color": {"themes": [{"id": "light", "name": "Light"}, {"id": "dark", "name": "Dark"}], "tokens": [{"name": "ink", "value": {"light": "#14202E", "dark": "#EEF2F7"}, "usage": "Body copy on surface"}, {"name": "focus", "value": "{ink}"}]}, "type": {"families": {"sans": "\\"Work Sans\\", system-ui, sans-serif"}, "groups": [{"name": "Text", "family": "sans", "styles": [{"name": "body", "fontSize": 16, "lineHeight": 1.5, "fontWeight": 400}]}]}, "spacing": {"tokens": [{"name": "space-1", "value": 4}]}}; radius, shadow (a value per theme) and any other family are like spacing, but there a length says its unit: "1px". A name is var(--name), a type style is the class .name; colours are hex or rgb() and the like, another as {name}; fix what it refused
README.md, the brand book: its idea, rules naming tokens; other *.md are sections
components/bundle.css: the components' classes, made of var(--name), with every state; all that is on this system loads it
components/<Comp>/preview.html (line 1: <!-- @dsCard group="Actions" height=88 -->; shown 700 wide, states side by side, a hover as a class too: .btn.is-hover) and README.md (first sentence: the summary); components/bundle.js for scripts (sets window.<namespace>), lib/*.js; components/Cover/preview.html is the cover: the look in use, 960 wide, 240 to 360 high
design-system.json: title, namespace, group order; fonts/<file> (joins tokens.json), assets/<Group>/<file>
tokens.css, manifest.json, api/ and part of the README are generated.
Screenshots go in first (assets/Screens/1.png): the answer measures colours, boxes, corners.`,
};

// The kind of artifact a tool reads, for the first read of one on a connection. A design system is read far more often to
// build with it than to write it: its files are said when one is made.
export const READS = { get_canvas: "design", get_deck: "slides", get_whiteboard: "whiteboard", get_dashboard: "data", get_code: "code", get_motion: "motion" };
