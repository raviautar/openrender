---
name: openrender
description: Make and change OpenRender artifacts (designs, prototypes, whiteboards, docs, slides, sheets, dashboards, design systems, web pages, React components, SVGs, Mermaid diagrams, code files) while the user watches in the browser. Use when the user asks for one, mentions OpenRender, or pastes a link with /a/<id> in it.
---

# OpenRender

OpenRender keeps artifacts as files on the user's machine and shows them in the browser. Every write shows on the user's open page at once, and they edit the same artifact by hand. This is the loop every type shares. The type's skill holds its format and tools: design, whiteboard, docs, slides, sheets, data (dashboards), design-system or code (web pages, React components, SVGs, Mermaid diagrams and code files), and comments for comments and chat on any of them.

## The loop

1. `list_artifacts` to find one, or `search_artifacts {query}` to find it by words inside it (`get_artifact` for its files and pages), or `create_artifact {type, title}` with `design`, `whiteboard`, `doc`, `slides`, `sheet`, `data`, `design-system` or `code` (`create_code` makes one and writes it in one call). Both give you the link.
2. Give the user the link before you build.
3. Build with the type's tools.
4. Say in a line or two what changed, and give the link again. `open_url` links to a page or a board; `board` with `play: true` gives play mode; `open: true` also opens it on macOS.

## Read before every change

The user edits while you work, and other agents may too. Read again before each change: `get_canvas` (then `read_file` for a board), `get_whiteboard`, `get_doc`, `get_deck`, `get_sheet`, `get_dashboard`, `get_design_system` or `get_code`.

- Keep what the user changed. Don't move, restyle or remove what you didn't make unless they ask.
- Anything with `locked: true` stays put: leave it, or ask.
- A write the user overtook is refused: read again and redo your change on top of theirs.
- A tool that replaces something whole (`write_doc`, `write_file`, `update_board` with html, `write_slide`, notes in `update_slide`, `theme_css` in `set_deck`, `write_design_system`) goes by what you last read. The reads print its `base`; pass that as `base` when you read it a while ago, or before a reconnect. A write over something you haven't read is refused and says how to read it.
- Errors say what to do. A pulled canvas is read-only, say: `duplicate_artifact` makes a copy you can edit.

## Versions, files and the rest

- Every artifact keeps versions naming who made them, you too. `list_versions {id}` lists them; `restore_version {id, version}` brings one back as a new version, only when the user asks.
- `search_artifacts {query, type, folder}` looks in the words of every type, and in comments and chat. Every word has to be there. Each hit says where it is, shows the words around it, and has a link that opens there: give that link when the user asks where something was. Nothing in the trash is found; archived ones are, marked `archived`.
- Folders and the archive keep the user's home page tidy: `list_folders`, `edit_folder {action: create | update | delete}`, and `organize_artifact {id, folder, archived, pinned}` (a folder by id or name; `folder: null` takes it out). Deleting a folder keeps what's in it. Move, archive or pin only what the user asked you to. The hosted site has no folders or archive yet and says so.
- The user sees you work: who is writing and where, what just changed, and then a card with your name on it ("Claude changed this") and Undo. Your writes less than a minute apart are one change there, so make an edit in one go, not spread over minutes.
- Got something wrong, or the user says undo that? `undo_change {id}` takes back just your last change and keeps everything the user did since; `list_changes {id}` shows your changes, each with its text before and after. When the user edited the same place since, nothing is undone and you get the list: ask them, then call again with `overlaps`. Don't undo by writing the old text back, and don't restore a version for it: both lose what came after.
- `export_artifact {id, format}` saves an artifact as a file (HTML, PDF, PowerPoint, Word, Excel and so on, whatever its type has) and `import_design {path}` makes a design from a .zip and `import_deck {path}` a deck from a PowerPoint file. Tell the user what the answer says could not come along.
- `rename_artifact`, `duplicate_artifact`; `delete_artifact` only when the user asks.
- `list_files`, `read_file`, `write_file` reach any file in an artifact, such as an image in `assets/`. Comments, suggestions and the timer are kept by OpenRender: they have their own tools and can't be written as files.
- A render whose own code asks Claude, remembers things, takes files or uses tools: the render-runtime skill. It also covers reading, loading and clearing what a render saved.
- When the user asks you to look at their comments or chat, work through them as the comments skill says.

## Turn one render into another

`turn_into {id, to}` makes a new render beside the original, offline, from what is there: slides to a doc or a design, a doc to slides, a whiteboard to a doc or slides, a sheet to a dashboard (`to: "data"`, its numbers live from the sheet), a dashboard to a doc or slides (`params` for its filters). It rewrites nothing. `left` lists what had no place; the new one lists it at its end too. The original is never changed. On the hosted site a dashboard is refused: read it and write the doc or the slides yourself.

- Use it when the person wants the same content in another form, or a first draft fast. Then read the new one, and fix what reads badly: a slide that is a wall of text, a heading that only labels, a chart nobody needs.
- Write the new render yourself, from the original, when it has to be told another way: a pitch from a long doc, a plan from a messy board, a summary for someone else, slides in their design system. The result of `turn_into` is the content, not the story.
- Say what was left out, and give the link.

## Good to know

- Links look like `http://localhost:4321/a/<id>`, or start with `OPENRENDER_PUBLIC_URL` when set. Always give the one the tool returns.
- Artifacts are plain files under the data folder, in `artifacts/<id>/`. The user can put it in git.
- Hand off to an agent: a design, deck, dashboard or design system has "Hand off to an agent" under Export in its title menu. It copies a prompt for a coding agent in the user's codebase: the artifact's link and id, the tools that read it, and their instructions. Given such a prompt, read the artifact with those tools first, then build it with that codebase's own components.
- Without MCP, `openrender help` lists the CLI (`doc`, `get` and `ds` print a base on stderr; give it to `doc-write`, `put` or `ds-write`), and `OPENRENDER_URL` points it at a server.
- Not built yet, so don't offer it: share links with accounts.
