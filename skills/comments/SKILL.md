---
name: comments
description: Work through the comments and chat messages the user sends to the agent in OpenRender. Use when the user mentions comments, feedback pinned to a board or on words in a doc, "the comments loop", "answer my comments", "I sent you comments", or a chat message from the OpenRender page, or pastes a link with #comment- or #chat in it.
---

# Comments and chat in OpenRender

The user pins comments on a design (on a board, a sticky or a shape, or on empty canvas) or on a whiteboard, on a slide, comments on words in a doc, and writes in the Chat panel beside it. A comment reaches you only when they send it: they tick "Queue for agent" and send the queued ones together, or press "Send to agent" on one. A chat message is sent at once. Their page shows "Sent to agent · waiting" until you answer, and the answer appears in the thread the moment you post it.

While you wait for comments, their page knows an agent is listening. When no agent has waited or answered for two minutes, the chat panel tells them so. So run the loop whenever they want to work this way.

## The loop

1. `wait_for_comments` (300 s by default, up to 1800). It returns as soon as anything is sent, each sent thread once, or `[]` when the time runs out. On `[]`, wait again unless the user has moved on.
2. For each thread, read where it sits:
   - `artifact` is the artifact; `page` the page id and name.
   - `anchor.board` is the board file (`anchor.file` its path in the artifact, `anchor.title` its name); `x`, `y` is the spot on the board from its top left, in board pixels. `read_file` the board. `anchor.element`, when there, names the element the comment is about as the layers show it (`Heading "Welcome"`, `Button "Create account"`).
   - `anchor.note` is a note (`kind`: sticky, text, rect, oval, arrow, line, pen; `text` for a sticky or text). `get_canvas` to see it.
   - `anchor.item` is an item on a whiteboard (`kind`: sticky, text, shape, section, connector, stroke, sticker, image; `text` its words; `section` the section it is in). `x`, `y` is the spot from its top left. `get_whiteboard` to see it. `gone: true` means it was removed since.
   - `anchor.canvas` is a spot on the canvas or the whiteboard, often where they want something new.
   - `anchor.slide` is a slide of a deck: its number, `slideId` and `file`; `x`, `y` is the spot on the slide in slide pixels, and `element` names what the pin sits on. `get_deck` with `slide` and `html: true` to read it; change it with `write_slide` or `update_slide` (see the slides skill).
   - `anchor.quote` is words in a doc: `tab` and `tabTitle` say which tab, `before` and `after` are a little text on each side, `section` is the heading above them, `gone: true` means the words are no longer there. `get_doc` to read it; change it with `edit_doc` or `suggest_doc` (see the docs skill).
   - `kind: "chat"` is a chat message about the artifact as a whole, with no spot. A message that starts "About Home, the sticky “…”:" names what was selected.
   - `messages` is the whole thread. Read all of it: later messages change what the first one asked.
3. Make the change with the design tools (`update_board`, `update_note`, `add_board`, ...), the whiteboard tools (`update_items`, `add_items`, ...), the doc tools (`edit_doc`, `suggest_doc`) or the slide tools (`write_slide`, `update_slide`, `add_slide`). Read before you write: the user edits too. The user sees each change land on their page.
4. `reply_to_comment {id, thread, text}` in one or two plain lines that say what changed: "Made the heading blue and 32 px." Not "Done!", not a summary of the request. Add `resolve: true` when the comment is fully handled.
5. When you can't do it, or it needs a decision, reply with the question and leave it open.
6. Then `wait_for_comments` again.

## Rules

- You may resolve only threads that were sent to you. A thread they didn't send is theirs; reply if you must, don't resolve it.
- One reply per thread per round. Don't reply to a thread only to say you read it.
- Chat messages are answered with `reply_to_comment` too; there is nothing to resolve.
- `list_comments {id?, status}` shows threads at any time: `open` (default), `sent` (sent to you and not answered yet), `resolved` or `all`. Use it to catch up after a break; `wait_for_comments` hands out each sent thread only once.
- Read-only (pulled) canvases take comments too. To change one, `duplicate_artifact` first and say so in the reply.
- Links in the threads open the comment on the user's page: give one when you point them at a thread.

## Without MCP

`openrender wait`, `openrender comments [id] [--status sent]`, `openrender reply <id> <thread> <text> [--resolve]`, `openrender resolve <id> <thread>`. Set `OPENRENDER_AGENT` to the name replies are signed with.
