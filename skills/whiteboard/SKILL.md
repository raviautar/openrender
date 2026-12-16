---
name: whiteboard
description: Make or change an OpenRender whiteboard with the MCP tools: stickies, text, shapes, sections, connectors, stickers, pictures, videos and tables, laid out for you, while the user watches and edits in the browser. Use when the user asks for a whiteboard, a brainstorm, a flow chart, a process map, a retro board, an affinity map, a mind map or a diagram in OpenRender, or to change one that's there.
---

# Whiteboards in OpenRender

A whiteboard is pages of items on an open board: stickies, text, shapes with words in them, sections that hold other items, connectors between them, freehand strokes, stickers, pictures, videos and tables. The user works on it by hand at the same time: they add stickies, drag things around, draw, group and lock, and vote with stickers. So read before you write, every time, and change only what was asked.

## Start

1. `create_artifact {type: "whiteboard", title}` and give the user the link. Or, to change one, `get_whiteboard {id}` first: it lists every item on a page with its id, kind, box, words, section and ends.
2. One page per topic. A whiteboard starts with "Page 1"; `add_page`, `rename_page`, `move_page` and `remove_page` work on whiteboards too, and the item tools take a `page` id. Pages nest: see Pages and links below.
3. Add things with `add_items`, all of a step in one call. Leave `x` and `y` out: the tool places the items right of what is on the page (or under it, when the page is already wide), so you never cover the user's work.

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
- Stickies, shapes and texts take `list` (`bullet` or `number`: each line of `text` is an item) and `link` (an http(s) address).
- Your items carry your name as their author, shown at the bottom of a sticky.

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

- A page can sit under another: `add_page {id, name, parent}` makes a subpage (it goes after the parent's other subpages). `get_whiteboard` lists the pages in order, each with its `parent` and item count.
- `move_page {id, page, at?, parent?}`: `at` is its place among its siblings (from 0), `parent` puts it under another page (`null`: back to the top level). Subpages move with their page, and a page can't go under its own subpage.
- `remove_page` on a page with subpages or items needs `force: true`, and its subpages go too. Only when the user asks.
- Words can point at a page. In `add_items` and `update_items`, write `@Page name (page <id>)` for a mention (a chip with the page's name) or `[Page name] (page <id>)` for a link; `add_page` returns the `mention` to use. `get_whiteboard` shows them the same way. They work in a sticky, a text, a shape's words and a table cell.
- A mention, a link and a card all follow a rename, and show "Deleted page" when the page goes. A click on one opens the page, on a share link too.
- In the file, a mention is `@[Page name](page:<id>)` and a link `[Page name](page:<id>)`.

## The shared timer

The clock button in the page bar starts a countdown everyone on the board sees: start, pause, a minute more or less, reset. The server keeps it in `timer.json`. `GET /api/artifacts/<id>/timer` reads it; there is no MCP tool for it.

## Changing things

- `update_items {id, items: [{id, ...fields}]}`. `null` removes a field. Moving a section (`x`, `y`) moves what is in it. `section: null` takes an item out of its section.
- `connect {id, from, to, label?}` joins two items that are already there. Connectors leave and enter at the sides that face each other unless you name a side, and follow the items when the user moves them.
- `remove_items {id, ids}`. A removed item's connectors go with it; what was in a removed section stays.
- `whiteboard_ops {id, ops}` for anything else: `item.add`, `item.update`, `item.remove`, `page.add`, `page.update`, `page.remove`, `page.move`, `order.set`, `group`, `ungroup`. The list with each op's fields is at the top of `viewer/board-ops.js`.

Every call is one batch: it lands whole or not at all, and an error says which item and why.

## Rules

- Read before you write: `get_whiteboard` again before each change. The user moves, edits and deletes things while you work.
- Versions: `get_whiteboard` says how many versions the board has (a version is its whole whiteboard.json). `list_versions {id}` lists them with who made each; `restore_version {id, version}` brings one back as a new version, only when the user asks.
- Don't move, restyle or remove what the user made unless they ask. Leave `locked` items alone; changes to them are refused.
- Keep words short: a sticky holds a few lines, a shape a few words.
- When you're done, say in a line or two what you added and give the link again.
- Comments on a whiteboard can sit on an item: `wait_for_comments` gives `anchor.item` with its `kind`, `text` and `section` (see the comments skill).

## Without MCP

`openrender board <id> [page]` lists the items, `openrender board-ops <id> [file|-]` applies ops. The file is `whiteboard.json`: `{v: 2, pages: [{id, name, parent?}], items: {id: item}, order: [ids, back to front]}`; write it through ops when the user may be editing.
