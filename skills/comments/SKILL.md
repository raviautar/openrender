---
name: comments
description: 'Work through the comments and chat messages the user sends you in OpenRender. Use when the user says "I sent you comments", "answer my comments" or "the comments loop", or pastes a link with #comment- or #chat in it.'
---

# Comments and chat in OpenRender

The user pins comments on designs, whiteboards and slides, comments on words in a doc, and writes in the Chat panel. A comment reaches you only when they send it ("Send to agent", or the queued ones together); a chat message is sent at once.

## The loop

1. `wait_for_comments {timeout_s}` (300 by default, up to 1800). It returns each sent thread once, or `[]` on time out: then wait again unless the user has moved on.
2. For each thread, read where it sits:
   - `artifact` is the artifact; `page` the page id and name.
   - `anchor.board` is a design's board file (`anchor.file` its path, `anchor.title` its name); `x`, `y` the spot from its top left, in board pixels. `anchor.element`, when there, names the element as the layers show it (`Heading "Welcome"`, `Button "Create account"`). `read_file` the board.
   - `anchor.note` is a note on a design (`kind`: sticky, text, rect, oval, arrow, line, pen; `text` for a sticky or text). `get_canvas` to see it.
   - `anchor.item` is an item on a whiteboard (`kind`: sticky, text, shape, section, connector, stroke, sticker, image; `text` its words; `section` the section it is in); `x`, `y` the spot from its top left. `gone: true` means it was removed since. `get_whiteboard` to see it.
   - `anchor.canvas` is a spot on the canvas or whiteboard, often where they want something new.
   - `anchor.slide` is a slide's number, with `slideId` and `file`; `x`, `y` the spot in slide pixels, and `element` what the pin sits on. Read it with `get_deck {id, slide, html: true}`, change it with `write_slide` or `update_slide`.
   - `anchor.quote` is words in a doc. `anchor.tab` and `anchor.tabTitle` say which tab, `anchor.before` and `anchor.after` are a little text on each side (to find the right place when the words repeat), `anchor.section` is the heading above, and `gone: true` means the words are no longer there. Read with `get_doc`, change with `edit_doc`, or `suggest_doc` for the user's own words.
   - Sheets, dashboards and design systems have anchors of their own; their skills list them.
   - `kind: "chat"` is a message about the artifact as a whole, with no spot. One that starts "About Home, the sticky “…”:" names what was selected.
   - `messages` is the whole thread. Read all of it: later messages change what the first one asked.
3. Read the artifact again, then make the change with its type's tools.
4. `reply_to_comment {id, thread, text}` in one or two plain lines that say what changed: "Made the heading blue and 32 px.", not "Done!". Add `resolve: true` when it's fully handled.
5. When you can't do it, or it needs a decision, reply with the question and leave it open.
6. `wait_for_comments` again.

## Rules

- Resolve only threads sent to you, with `resolve: true` or `resolve_comment {id, thread}`. A thread they didn't send is theirs: reply if you must, don't resolve it.
- One reply per thread per round. Don't reply only to say you read it.
- Chat messages are answered with `reply_to_comment` too; there is nothing to resolve.
- `list_comments {id?, status}` shows threads at any time: `open` (default), `sent` (sent to you, not answered yet), `resolved` or `all`. Use it to catch up after a break.
- Pulled canvases take comments too, but are read-only. To change one, `duplicate_artifact` first and say so in the reply.
- A thread's link opens the comment on the user's page: give it when you point them at one.
- Without MCP, `OPENRENDER_AGENT` sets the name your replies are signed with.
