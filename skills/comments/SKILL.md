---
name: comments
description: 'Work through the comments and chat messages the user left in OpenRender. Use when the user says "check my comments", "answer my comments" or "read the chat", or pastes a link with #comment- or #chat in it.'
---

# Comments and chat in OpenRender

The user pins comments on designs, whiteboards, slides and code renders, comments on words in a doc, and writes in the Chat panel. Nothing sends them to you: you read them when the user asks you to.

## Working through them

1. `list_comments {id?}`: the open threads, oldest first. Without `id`, across every artifact. `status` on each is `open` (the user spoke last), `answered` (you did) or `asked` (you asked them something); skip those two unless the user points at one.
2. For each thread, read where it sits:
   - `artifact` is the artifact; `page` the page id and name.
   - `anchor.board` is a design's board file (`anchor.file` its path, `anchor.title` its name); `x`, `y` the spot from its top left, in board pixels. `anchor.element`, when there, names the element as the layers show it (`Heading "Welcome"`, `Button "Create account"`). `read_file` the board.
   - `anchor.note` is a note on a design (`kind`: sticky, text, rect, oval, arrow, line, pen; `text` for a sticky or text). `get_canvas` to see it.
   - `anchor.item` is an item on a whiteboard (`kind`: sticky, text, shape, section, connector, stroke, sticker, image; `text` its words; `section` the section it is in); `x`, `y` the spot from its top left. `gone: true` means it was removed since. `get_whiteboard` to see it.
   - `anchor.canvas` is a spot on the canvas or whiteboard, often where they want something new.
   - `anchor.area` (`{w, h}`), on any of the four above and on a slide: they dragged a rectangle instead of clicking a spot. `x`, `y` is its top left corner, and the comment is about everything in it. `anchor.inside` says what that is: on an artboard or a slide the elements in words, as they were when the comment was made; on a whiteboard the items (`item`, `kind`, `text`, and an arrow's `from` and `to`), on a design's canvas the artboards and notes, as they are now. `anchor.more` counts those left out of a long list. Change only what is inside, unless the words ask for more.
   - `anchor.slide` is a slide's number, with `slideId` and `file`; `x`, `y` the spot in slide pixels, and `element` what the pin sits on. Read it with `get_deck {id, slide, html: true}`, change it with `deck_ops` (`slide.html`, `slide.update`).
   - `anchor.quote` is words in a doc. `anchor.tab` and `anchor.tabTitle` say which tab, `anchor.before` and `anchor.after` are a little text on each side (to find the right place when the words repeat), `anchor.section` is the heading above, and `gone: true` means the words are no longer there. Read with `get_doc`, change with `edit_doc`, with `suggest: true` for the user's own words.
   - `anchor.line` is a line of a code render, with `text` its words (`gone: true`: they are no longer there, and `line` is where they were), and `words` the ones they picked in it, when they did. `anchor.preview` is a spot in its preview: `element` what is there, `x`, `y` in the preview's pixels. Read it with `get_code`, change it with `edit_code`.
   - Sheets, dashboards and design systems have anchors of their own; their skills list them.
   - `kind: "chat"` is a message about the artifact as a whole, with no spot. One that starts "About Home, the sticky “…”:" names what was selected.
   - `messages` is the whole thread. Read all of it: later messages change what the first one asked.
3. Read the artifact again, then make the change with its type's tools, and `look_at` the spot.
4. `reply_to_comment {id, thread, text}` in one or two plain lines that say what changed: "Made the heading blue and 32 px.", not "Done!". Leave the thread open: the user reads your answer under their comment and resolves it.
5. When you can't do it, or it needs a decision, reply with the question and leave it open. Two that ask for opposite things: do neither, and ask in both. End such a reply with the question itself: that is how the user's page shows it waits for them.

Several at once, across a page and its files: read them all first, then change each artifact in one write (one `edit_code` with an edit for each comment there; on a design one write per artboard), so every file gets one version the user can compare and undo. Reply to a comment as soon as the write it asked for is in, before the next one: the user watches them come in one by one, not all at the end. Ask what needs a decision first, so they can answer while you work.

Then two lines in the chat, 40 words at most: how many are done, and which wait for them, by a link to the thread. What a reply says, and what you asked in one, isn't said again: they read it where they pinned it.

6. Asked to undo what you did for one comment: `undo_change {id, only: ["<the board, item or slide>"]}` takes back just that place.

## Your own comments

- `add_comment {id, text, on}` starts one, for a question or something to check: `on: {board: "Home", x: 40, y: 60}`, `{slide: 2, x, y}`, `{quote: "words as they read"}`, `{picture: "its description"}`, `{cell: "B4", sheet: "Costs"}`, `{tour: [...]}` (a guided tour of a sheet: the sheets skill), `{item: "<id>"}`, `{line: 12}`, `{element: "<id>"}`, `{section: "colors", name: "accent"}`, `{note: "<id>"}`, `{page, x, y}`, `{chart: "<id>"}`, `{scene, time}`. With `w` and `h` beside `x` and `y` it is an area. Without `on` it is a message in the chat.
- `edit_comment {id, thread, text}` changes what you wrote last in a thread, `deleted: true` takes it away and `deleted: false` brings it back. Once the user answered under your comment it stays: resolve it.

## Rules

- A comment whose premise is wrong (the number is right, the button is already there) gets what you found, with where to see it, and stays open. Don't change the work to fit it.
- `note` in the answer of `list_comments` says when another agent is at work on the same artifact: take the threads it hasn't answered, and read the thread again before you reply.
- Resolving is the user's: they read your answer in the thread, then tick it. A resolved thread leaves their page (its pin and the open list), so one you resolve hides your answer from them. Resolve only when they ask you to, with `resolve: true` on your reply or alone: `reply_to_comment {id, thread, resolve: true}`. `resolve: false` opens one again.
- One reply per thread per round. Don't reply only to say you read it.
- Chat messages are answered with `reply_to_comment` too; there is nothing to resolve.
- `list_comments {id?, status}`: `open` (default: comments not resolved, and chat messages you haven't answered), `resolved` or `all`.
- Pulled canvases take comments too, but are read-only. To change one, `duplicate_artifact` first and say so in the reply.
- A thread's link opens the comment on the user's page: give it when you point them at one.
- Without MCP, `OPENRENDER_AGENT` sets the name your replies are signed with.
