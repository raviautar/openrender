---
name: whiteboard
description: Make or change an OpenRender whiteboard (stickies, shapes, sections, connectors, tables, pages). Use for a whiteboard, brainstorm, flow chart, process map, retro, affinity map, mind map or diagram in OpenRender.
---

# Whiteboards in OpenRender

A whiteboard is pages of items: stickies, text, shapes, sections that hold other items, connectors, strokes, stickers, pictures, videos and tables.

Follow the loop in the openrender skill. Here you read with `get_whiteboard` (every item on a page with its id, kind, box, words, section and ends) before each change, and write with `add_items`, `update_items`, `remove_items`, `connect` and `whiteboard_ops`.

## Start

1. One page per topic. A whiteboard starts with "Page 1"; `add_page`, `rename_page`, `move_page` and `remove_page` work here too, and the item tools take a `page` id.
2. Add things with `add_items`, all of a step in one call. Leave `x` and `y` out: the tool places the items right of what is on the page (or under it, when the page is already wide), so you never cover the user's work.

## add_items

`add_items {id, page?, layout?, items: [...]}`. Each item has a `kind` (or `type`, the same thing) and its fields:

| Kind | Fields |
| --- | --- |
| `sticky` | `text`, `fill` (yellow, orange, pink, green, blue, purple, grey, white). 180 × 180. |
| `text` | `text`, `size` (16; 28 large, 48 title, 96 huge), `bold`, `color`. |
| `shape` | `shape` (rect, ellipse, pill, diamond, hexagon, parallelogram, cylinder, queue, document, cloud, person), `text`, `fill`, `border`, `textSize`. 200 × 100. |
| `section` | `title`. It grows to fit what you put in it. |
| `connector` | `from`, `to` (an id, a `ref` from this call, `{item, side}` or `{x, y}`), `label`, `route` (elbow or straight), `head` (end, both, none), `dash`, `color`. |
| `sticker` | `name` (thumbs-up, heart, star, check, cross, question, idea, ... or `me`), `size`. |
| `image` | `src`: `assets/<file>` written with `write_file`, or an http(s) address. `w`, `h`. |
| `table` | `rows`: `[["Name", "Score"], ["Ada", "12"]]`, short words in each cell; the first row is bold unless `header: false`. `fills` colours cells (`{"1,0": "green"}`, rows and columns from 0); `heat: [1]` shows column 1 as a heat map. 120 wide per column, 36 high per row. |
| `video` | `src`: `assets/<file>` (MP4, WebM or MOV), `poster`: a picture in assets. 480 × 270. It plays in place. |
| `stroke` | `d`, an SVG path relative to `x`, `y`; `tool` (pen, marker, highlighter), `color`. |
| `pagecard` | `target`: the id of a page on this whiteboard. A card with a picture of that page and its name; a click opens it. 240 × 180. |

- `ref` names an item inside one call, so a connector or a `section` field can point at it before it has an id. The result lists each item's `ref`, `id` and box.
- `section` on an item puts it in that section (an id, or a ref). Items without `x`, `y` stand in a grid inside it, under what it holds already.
- `layout` places the items you leave unplaced: `row` (default), `column`, `grid`, or `flow`. Flow lays out what the call's connectors join, left to right, one column per step, and branches one above the other; anything else in the call goes in a row under it.
- Colours for text, lines and ink: ink, terracotta, blue, green, purple.
- Stickies, shapes and texts take `list` (`bullet` or `number`: each line of `text` is an item) and `link` (an http(s), mailto: or tel: address).
- Your items carry your name as their author.

A flow chart in one call:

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

A brainstorm: one `section` per theme, with its stickies given `section: "<ref>"`, in `layout: "row"`.

A table: `{"type": "table", "rows": [["Option", "Cost", "Votes"], ["A", "12", "4"], ["B", "30", "9"]], "heat": [2]}`. To change cells, `update_items` with the whole `rows` (read it first: the user types in cells too).

## Pages and links

- `add_page {id, name, parent}` makes a subpage, after the parent's other subpages. `get_whiteboard` lists the pages in order, each with its `parent` and item count.
- `move_page {id, page, at?, parent?}`: `at` is its place among its siblings (from 0), `parent` puts it under another page (`null`: back to the top level). Subpages move with their page; a page can't go under its own subpage.
- `remove_page` on a page with subpages or items needs `force: true`, and its subpages go too.
- Words can point at a page. In `add_items` and `update_items`, write `@Page name (page <id>)` for a mention (a chip) or `[Page name] (page <id>)` for a link; `add_page` returns the `mention` to use, and `get_whiteboard` shows them the same way. They work in a sticky, a text, a shape's words and a table cell, follow a rename, and show "Deleted page" when the page goes.
- In the file, a mention is `@[Page name](page:<id>)` and a link `[Page name](page:<id>)`.

## Changing things

- `update_items {id, items: [{id, ...fields}]}`. `null` removes a field. Moving a section (`x`, `y`) moves what is in it. `section: null` takes an item out of its section.
- `connect {id, from, to, label?}` joins two items that are already there. Connectors leave and enter at the sides that face each other unless you name a side, and follow the items when the user moves them.
- `remove_items {id, ids}`. A removed item's connectors go with it; what was in a removed section stays.
- `whiteboard_ops {id, ops}` for anything else: `item.add`, `item.update`, `table.cells`, `item.remove`, `page.add`, `page.update`, `page.remove`, `page.move`, `order.set`, `group`, `ungroup`. The list with each op's fields is at the top of `viewer/board-ops.js`.

Every call is one batch: it lands whole or not at all, and an error says which item and why. Changes to `locked` items are refused.

A comment on a whiteboard can sit on an item: `anchor.item` with its `kind`, `text` and `section` (see the comments skill).

## By keyboard and screen reader

People go through a board with Tab, in rows from left to right and then down, into a group with Return, and hear each item's kind and words. Give every section a title, and put the words on the item itself, not in a text laid over it.

## Votes

People vote by putting stickers on items. `get_whiteboard` gives `votes` when there are any: what was voted on, the most votes first, with `votes` (a thumbs up, +1, heart, star, check or a person's own dot), `against` (a thumbs down or a cross) and the stickers they were. Any other sticker is a remark, not a vote. Read the result from there; don't count stickers by their places. The user sees the same totals on the items, and the list under ··· Votes.

To set up a vote, put each option on its own sticky or shape with room between them, so that a sticker sits on one only.

## Into a doc or slides

`turn_into {id, to: "doc" | "slides"}` keeps a board's sections, its flows (on slides as boxes and arrows; in a doc a plain flow becomes a Mermaid diagram, one whose arrows go round a drawing and a list of steps), its tables and its votes. It works best on a board with titled sections and arrows that are tied to items (`from` and `to`); loose stickies come out as one list. When the person wants the outcome of a workshop and not its stickies, read the board and write the doc yourself.

## The file

`whiteboard.json`: `{v: 2, pages: [{id, name, parent?}], items: {id: item}, order: [ids, back to front]}`. Write it through ops when the user may be editing.
