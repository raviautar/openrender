---
name: whiteboard
description: Make or change an OpenRender whiteboard (stickies, shapes, sections, connectors, tables, pages). Use for a whiteboard, brainstorm, flow chart, process map, retro, affinity map, mind map or diagram.
---

# Whiteboards in OpenRender

A whiteboard is pages of items: stickies, texts, shapes, sections that hold other items, connectors, strokes, stickers, pictures, videos, tables and cards that open a page.

Read the openrender skill as well, before the first write: the loop all types share, what makes a render theirs, and your answer at the end (under 90 words; after a change they asked for, 40 at most).

Follow the loop in the openrender skill. Read with `get_whiteboard` before each change (a line per item: id, kind, box, words, section, ends; defaults left out), write with the tools below, then look at the page with `look_at {id, page}` before you call it done.

## Add

`add_items {id, page?, layout?, items: [...]}`, all of a step in one call. The tool's description lists each kind's fields; a field the kind doesn't have is refused, with the ones there are.

- Make room in free space, never by moving what the user put down, and never over their open comments: beside the pin. Leave `x` and `y` out: items are placed clear of the user's work, as `layout` says: `row` (default), `column`, `grid`, or `flow`, which lays out what the call's connectors join, left to right, one column per step.
- `ref` names an item inside the call, so a connector or a `section` can point at it.
- `section` puts an item in a section, in a grid under what it holds. A section fits what it holds; leave its `w` and `h` out unless you want room to spare. Its title stands above its box, so with your own `x` and `y` leave 1.3 × the title's `size` + 10 px free there and none inside. One given `x`, `y`, `w` and `h` round things that are there takes them in, as when a person draws it.
- A picture (`src: "assets/x.png"`, put there with `write_file` first) keeps its own shape, 480 px at most; `w` or `h` alone makes it another size. `alt` says what it shows. A drawing's `d` gets its box by itself.
- Stickers: me (a vote, with `initial`), thumbs-up, thumbs-down, plus-one, heart, star, check, cross, question, warning, flag, fire, idea, rocket, clap, eyes, party, pin, target, clock, coffee, sparkle, smile, sad.
- For a wall or a print, make headings larger: `size` on a section is its title's (14 px by default), on a table its text's.
- Colours: see the tool. When colours mean something, say so on the board ("Blue is Facilities, green is HR", or a row of small boxes, each in one colour with its name in it): `turn_into` then writes it in the doc too.

The answer gives each item's `ref`, `id` and box (of more than 40, only the `ids` in order, the `refs` and the area), and `notes` on what came out other than you asked: a section that grew and what it now covers, a title that is cut, a word too wide for its column. Put those right.

A flow chart:

```json
{"id": "...", "layout": "flow", "items": [
  {"ref": "a", "kind": "shape", "shape": "pill", "text": "Sign up"},
  {"ref": "b", "kind": "shape", "shape": "diamond", "text": "Email ok?"},
  {"ref": "c", "kind": "shape", "text": "Send welcome mail"},
  {"ref": "d", "kind": "shape", "text": "Ask again", "fill": "orange"},
  {"kind": "connector", "from": "a", "to": "b"},
  {"kind": "connector", "from": "b", "to": "c", "label": "yes"},
  {"kind": "connector", "from": "b", "to": "d", "label": "no"}
]}
```

A brainstorm: one `section` per theme, its stickies with `section: "<ref>"`.

A board people work on (a retro, a workshop, a kickoff, a plan with the team) is the wall a good facilitator has ready when they walk in:

- On top the question, the largest words on the board, and what they leave the room with. Beside it the steps with their minutes; set the clock for the first (`timer`).
- What the user told you hangs there already, a sticky each where it belongs (the two outages, the release that slipped), so nobody starts from nothing.
- People write on stickies. Each area has blank ones ready, as many as will be written (6 people, two each: 12), under one question, and is as large as they need. A large empty box, or a grid of empty shapes, is a form nobody wants to fill in.
- Votes lie ready in a row beside where they are used, all of them (`sticker` star or check, 32 px).
- It ends in a table: what we do, who, by when.
- The first look is at the whole board on a laptop, 1400 px wide: so 2400 px at most from side to side, words 24 and up, headings 40 and up. More than fits goes on a page for each step (`add_page`), not into smaller words.
- One quiet tint for the areas and colours only on the stickies, where each means something.

A table: `{"kind": "table", "rows": [["Option", "Votes"], ["A", "4"], ["B", "9"]], "heat": [1]}`. Columns fit their words, up to 320 px, and longer cells wrap (200 characters at most). `w` fixes the width, `cols` each column's. A table a person made keeps one line a cell: `cut` in `get_whiteboard` names the cells that don't fit, and new `rows` or `cols` from you make them wrap.

## Change

"This", "these", "those two": read `get_whiteboard` first; its `selected` is what the user has picked in the open page.
- `update_items {id, items: [{id, ...fields}]}`; `null` takes a field off. A section that moves takes its items along. An item moved onto a section joins it and one moved off leaves it, and `notes` says so; `section` says it outright and, without `x` and `y`, puts the item in the section's grid (so a messy board is sorted with one call), `null` takes it out. Stickers lie loose: move one with what it was put on. The rest of a group doesn't move along: move each.
- `page` moves an item to another page; a section takes what it holds. An item leaves a section that stays behind (give `section` too to put it in one there), and a connector whose ends are then on two pages goes. What would cover something there is placed clear of it.
- A table takes all its `rows`: read them first, the user types in cells too. `whiteboard_ops` leaves the other cells alone: `{op: "table.cells", id, cells: {"1,0": "Ada"}}`, `{op: "row.add", id, at: 1, cells: ["Cy", "9"]}`, `row.remove`, `col.add`, `col.remove`. The fills and the heat map move along.
- A connector joins two items, new ones by their `ref` or ones that are there by id: `add_items {id, items: [{kind: "connector", from, to, label?}]}`. Leave sides out and it picks the ones that face each other. Connectors follow their items and keep clear of each other; leave 80 px or more between items for a label.
- `remove_items {id, ids}`: its connectors go too, what was in a removed section stays.
- `whiteboard_ops {id, ops}` for the rest:
  - Copy: `{op: "item.copy", ids: ["s1"]}` (a section with what it holds, and the connectors between) goes beside everything; `dx`, `dy` or `page` put it elsewhere. `{op: "page.copy", id, name}` copies a page, not its subpages. The answer has each old id with its new one.
  - Order: `{op: "order.set", ids, to: "front"}` or `"back"`. Groups: `group {ids}`, `ungroup {ids}`.
- The clock: `whiteboard_ops {id, timer: {action: "start", minutes: 10}}`, also `pause`, `reset`, `set`, `add`. Everyone on the board sees it; one that is under way is refused unless `force: true`, which is for when the user asks. `get_whiteboard` has the time left.
- On a long board read one section: `get_whiteboard {id, section}`. `version` (from `list_versions`) reads it as it was.

Every call lands whole or not at all. `locked` items refuse to move.

## Pages

- `add_page {id, name, parent?}`, `rename_page {id, page, name?, at?, parent?}` (`at`: place among its siblings from 0; `parent: null`: back to the top) and `remove_page` (`force: true` when it holds items or subpages) work here. The id of a removed page is never given again.
- Write `@Page name (page <id>)` for a mention or `[Page name] (page <id>)` for a link in a sticky, text, shape or cell; both follow a rename. A `pagecard` is a card with a picture of the page.

## By keyboard and screen reader

People go through a board with Tab, in rows from left to right and then down, into a group with Return, and hear each item's kind and words. Give every section a title, and put the words on the item itself, not in a text laid over it.

## Votes

People vote by putting stickers on items. `get_whiteboard` gives `votes` when there are any: what was voted on, the most votes first, with `votes` (a thumbs up, +1, heart, star, check or a person's own dot), `against` (a thumbs down or a cross) and the stickers they were. Any other sticker is a remark, not a vote. Read the result from there; don't count stickers by their places. The user sees the same totals on the items, and the list under ··· Votes.

To set up a vote, put each option on its own sticky or shape with room between them, so that a sticker sits on one only.

## Into a doc or slides

`turn_into {id, to: "doc" | "slides"}` keeps sections, flows, tables and votes. In a doc a section's title and the heading at its top become one heading, a plain flow a Mermaid diagram, any other a drawing with its steps in words, a page card or a mention a link. `left` in the answer names what didn't come along; the doc doesn't say it. It works best with titled sections and connectors tied to items. When the person wants the outcome of a workshop and not its stickies, write the doc yourself.

A design, a doc or a deck you make from a whiteboard: `create_artifact {type, made_from}` with the whiteboard's id, so the whiteboard says so with a link and lists it under Related.

A comment can sit on an item: `anchor.item` (see the comments skill).

The file is `whiteboard.json`: `{v: 2, pages: [{id, name, parent?}], items: {id: item}, order: [ids, back to front]}`. Change it with the tools, not by hand.
