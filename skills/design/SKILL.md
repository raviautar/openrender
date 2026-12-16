---
name: design
description: Make or revise an OpenRender design canvas with the MCP tools: pages, boards (phone screens and web pages), stickies, titles and arrows, and the board file format the viewer runs. Use when the user asks you to design screens, a flow, a mockup, a landing page or a clickable prototype in OpenRender, or to change one that's there.
---

# Designing in OpenRender

A design is a canvas with pages. Each page holds boards (one screen or web page each, real HTML) and notes (stickies, text, arrows, shapes) around them. The user watches it fill in, so build in an order that reads well: the first screen first, then the next one to its right.

The user edits the same canvas by hand: they drag boards and notes, resize them, draw artboards, stickies, text, shapes, arrows and pen strokes, change colours and sizes, lock things, and add, rename or delete pages. So read before you write, every time, and change only what was asked.

## Start

1. `create_artifact {type: "design", title}` and give the user the link. Or, to change one, `get_canvas` first and `read_file` the boards you'll touch: the user may have changed them.
2. One page per flow or topic. The design starts with "Page 1"; `add_page` adds more, `rename_page` renames one, `move_page {id, page, at}` puts one in another place (from 0), and `add_board`/`add_note` take a `page` id. `remove_page` only when the user asks. The user can also duplicate a page from its menu: the copy's boards get new files (`<name>-copy.dc.html`) and links between them point at the copies.
3. Add boards left to right in the order a person goes through them. Leave `x` and `y` out and `add_board` puts each one 80 px right of the last board on the page.

## Boards

| Kind | Size |
| --- | --- |
| Phone screen | 390 × 844. A screen that scrolls can be taller (390 × 1200, say). |
| Web page | 1280 to 1440 wide, 800 to 900 high for the first screen, taller for a whole page. |

- `name` is the board's file name: `Home`, `Sign-up`, `Checkout-2`. Letters, digits, dot, dash, underscore. It's also what links use.
- `title` is the name above the board ("1.1 Welcome"). It defaults to the name.
- `interactive: true` on every board that links to another. Play starts at the first interactive board; Play ▾ lists the interactive boards as prototypes and the others as static artboards. A board plays live at `#play-<board>` (its file without `.dc.html`): `open_url {id, board, play: true}` gives that link.
- To change a board, `update_board` with the whole new `html`; only the fields you pass change.

### The board file

You can pass just the screen's markup as `html`; `add_board` wraps it in this skeleton. Or pass the whole file:

```html
<!doctype html>
<html><head><meta charset="utf-8"><script src="./support.js"></script></head>
<body>
<x-dc>
  <helmet>
    <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600;700&display=swap">
    <style>html,body{margin:0}body{background:#fff;font-family:Inter,sans-serif}</style>
  </helmet>
  <main style="width:390px;height:844px">...the screen...</main>
  <a href="Details.dc.html">Next</a>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"$preview":{"width":390,"height":844}}'>
class Component extends DCLogic { renderVals() { return {}; } }
</script>
</body></html>
```

What the viewer does with it, today:

- `<x-dc>` holds the screen and takes no box of its own, so the screen lays out as if it sat in `<body>`.
- Whatever is in `<helmet>` moves into `<head>`: styles, font links (Google Fonts load fine).
- `<a href="Other.dc.html">` (or `<a href="#Other">`, by the board's name) opens that board in play mode, and the browser's back button goes back a screen. Other links do nothing. On the canvas itself boards don't take clicks.
- Versions: `get_canvas` says how many versions the design has. A version holds the canvas, every board file, the tweaks and the assets the boards name. `list_versions {id}` and `restore_version {id, version}` work on designs; restore only when the user asks.
- Plain `<script>` tags run, so a tab or a toggle can work. Each board runs in its own sandbox and can't reach the page around it.
- Images: `write_file` the image to `assets/<name>.png` (base64), then `<img src="../assets/<name>.png">` in the board.
- The `text/x-dc` block runs, but the values `renderVals()` returns are not put into the page yet. `{{name}}` shows as the literal text `{{name}}`, `<sc-for>` shows its content once as written, and `<sc-if>` always shows its content. So write every screen out in full: real text in place, list items repeated by hand, one board per state. Keep `renderVals()` returning `{}`.

Keep the screen the size of the board's `w` and `h`. On the canvas, anything past it is cut off.

## Notes

`add_note {kind, x, y, ...}`, all in canvas pixels:

- `sticky`: `text`, `w` (240, or the board's width), `size` (16), `fill`: yellow (default), gray, red, orange, green, teal, blue, purple, pink. Lines that start with `• ` become a list. Use them for what a screen is for, open questions, and what the user asked for.
- `title`: `text`, `size` (75). One above each row of boards, at about 300 px above the row's top so it clears the board names at every zoom. In canvas.json it's `kind: "title1"`; the text tool makes the same kind at size 28 with `bold: false`.
- `arrow` and `line`: from (`x`, `y`) to (`x2`, `y2`), `width` 4 to 8. An arrow between two boards in a row: from the right edge of the first to the left edge of the next, at half their height.
- `rect` and `oval`: `w`, `h`, `fill` (a sticky colour name or a CSS colour), `color` and `width` for a border. Good for grouping or a quick wireframe block.
- `pen`: `d`, an SVG path relative to (`x`, `y`), with `color` and `width`.

## Layout

- 80 px between boards in a row (`add_board` does this for you).
- A title about 300 px above each row.
- Stickies 40 px under the board they're about, as wide as the board.
- The next row 300 px below the lowest thing in the row above, stickies included.
- Variants of one screen go in a row of their own, titled ("Empty state", "Error").

## What makes it good

- Real content: names, prices, dates, messages that fit the product. No lorem ipsum, no "Button", no grey boxes where text belongs.
- Real controls with real labels: "Create account", not "Submit". One main action per screen, and it looks like the main one.
- Text people can read: body text 15 to 17 px on a phone, contrast of at least 4.5 to 1 against its background, nothing lighter than mid grey on white.
- Room to breathe: spacing on an 8 px grid, 16 to 24 px side margins on a phone, the top 47 px and bottom 34 px of a phone screen kept for the status bar and the home bar.
- The states that matter: empty, loading, error and success get their own boards when the flow needs them.
- Consistency: one font family, one accent colour, the same button and card styles on every board.

## What the user makes by hand

What the tools on the canvas write to canvas.json, so you can read it:

- Text: `{kind: "title1", size: 28, w: 240, bold: false, text}`, maybe with `italic`, `color` and `maxW`.
- Sticky: `{text, w: 240, size: 16}`, maybe with `fill`, `bold`, `italic` and `color`.
- Artboard: a board `Artboard-<4 characters>.dc.html` titled "Artboard 1", "Artboard 2" and so on, with `handmade: true`. Its file is an empty white page.
- Pen: `{kind: "pen", d, x, y, w, h, css: {"stroke-width": "2"}}`, `d` relative to (`x`, `y`). Without a stroke colour it is drawn in the ink colour.
- Rectangle and ellipse: `{kind: "rect" | "oval", x, y, w, h}`. Line and arrow: `{kind: "line" | "arrow", x, y, x2, y2, css: {"stroke-width": "2"}}`.
- Anything can carry `locked: true`. Locked things can't be moved, resized or removed, by you or the user, until they're unlocked.

The user also edits inside boards. Double-clicking an element lets them change its words, inline style (colour, size, spacing, layout, border, radius), link and lock, and each change is written into the board's file in place: the element's `style` attribute, its text, `href`, or `data-oa-locked` (leave an element with that attribute alone). The rest of the file stays as you wrote it.

They also change the tree. They add tables: a plain `<table><tbody>` with inline styles, the header row in `<th>` cells on a light grey fill. They cut, copy, paste, duplicate, delete, group (a `<div>` around the elements), wrap in a flex or grid `<div>`, ungroup, flip, scale (`zoom`) and reorder (`z-index`). And they move things inside a board: a drag in a flex or grid parent moves the element among its siblings in the file, and in a parent whose elements are placed absolutely it sets `left` and `top`. The corner and side handles set `width` and `height` in px. So:

- Put styles inline on the elements (`style="..."`) where you can. That is what the side panel shows and changes; a rule in `<helmet><style>` shows as "From" and can't be changed there.
- One element per thing a person would pick: a heading, a line of text, a button, an image. Words sit straight in their element, not in a stray text node between elements.
- Write the elements into the file. Elements a script makes show as "made by a script", and the user can only ask you to change them.
- For a table, write a real `<table>` with `<th>` and `<td>` cells, styled inline. The user can then add rows and columns, move them, switch the header row and type in the cells.
- Lay a screen out with flex or grid where the order of things matters, and place things absolutely only where they float. Then a drag does what the user expects.
- Read the board again before you change it: elements may have moved, and new ones may be there.

## Using a design system

When the user has a design system (`list_artifacts`, type `design-system`) or asks for one, `use_design_system {id, system}`. Its tokens.css then loads first in every board, with its fonts: use `var(--name)` for colours, spacing, radii and shadows, and its type styles as classes (`class="body"`), never the raw values. Read it first with `get_design_system` (the README is the brand book) and the cards of the components you build with. `get_canvas` names the system a design uses. To change the system itself, see the design-system skill.

## Tweaks

Tweaks let the user try variations on every board at once: an accent colour, a corner radius, density, dark mode. `set_tweaks {id, tweaks}` defines them (the list replaces the old one); `get_tweaks {id}` reads them with the values the user picked. They live in `project/tweaks.json`.

- Each tweak is `{id, label, type, value}`, type `color`, `number` (`min`, `max`, `step`, `unit`), `select` (`options`), `toggle` or `text`. It sets the CSS variable `--<id>` (or `--<var>`) on every board.
- A board opts in with a fallback: `background: var(--accent, #2f6bff)`, `border-radius: var(--radius, 12px)`. A toggle sets 1 or 0 and `data-<id>="true"` or `"false"` on `<html>`; a select also sets `data-<id>`, so a `<style>` rule can say `html[data-dark="true"] body { background: #0f1115 }`.
- Add a few that matter (three to six), with clear labels. The user's values stay when you change a tweak's label or range; changing its type or your value drops theirs.

## Revising

- Read first: `get_canvas`, then `read_file` the board. The user may have changed its words or styles by hand; keep those changes when you rewrite it.
- A comment's `anchor.element` names the element it is about, as the layers show it: `Heading "Welcome"`, `Button "Create account"`.
- Change only what was asked. Keep the user's notes, the places they moved boards to and the sizes they gave them. Leave locked things alone.
- Asked to build a screen in an artboard the user drew: `update_board` that board with `html`, and keep its name, place and size unless they say otherwise.
- After a change, say what changed in a line and give the link to the board (`open_url {id, board}`).
- A change asked in a comment is answered in that thread (`reply_to_comment`): see the comments skill.
