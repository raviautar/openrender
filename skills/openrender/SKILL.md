---
name: openrender
description: Make and change OpenRender artifacts (designs, whiteboards, docs, slides, sheets, dashboards, design systems, web pages, React components, SVGs, Mermaid diagrams, code files, short animations) while the user watches in the browser. Use when the user asks for one, mentions OpenRender, or pastes a link with /a/<id> in it.
---

# OpenRender

OpenRender keeps artifacts as files on the user's machine and shows them in the browser. Every write shows on the user's open page at once, and they edit the same artifact by hand. This is the loop every type shares. Read the type's own skill too: design, whiteboard, docs, slides, sheets, data (dashboards), design-system, code, motion (animations), and comments for comments and chat.

## The loop

1. Find it (`search_artifacts {query}` by the words in it, `list_artifacts {type}`) or make it (`create_artifact {type, title, about}`, `create_code {kind, title, about}` for code). Both give you the link. Asked for a new one, make it first, titled from their request, before you plan its look or read on: `organize_artifact` changes the title later. `about` is a line on what it will show, in their terms ("Who is waiting, how fast we answer, who is on today"): with the title it stands on the page from the first second, until the first part is there. A brand kit, a house style, "logo, colours and font" is a `design-system`, so that everything made after it can use them; the shirt, the van and the bag are boards of a design that uses it (`design_system`), made once its colours stand.
2. Give the user the link in the same breath: they watch.
3. Build with the type's tools, a part at a time (a board, a slide, a section): each shows as soon as it is written. The most telling part goes first, whole and as good as it will be: of a page its first screen with the picture that carries it, of a brand its colours and type. The title and `about` hold the page meanwhile: take the time its idea needs (below), then write it; the rest and the finer details come after it, while they watch.
4. Look at it once all of it is there: `look_at {id}` gives a picture of a board, a slide, a sheet with its charts, a dashboard, a doc or a code render, as the user sees it, and of an animation at the `times` you name. Look at all you want to see in one go (a phone's width too), fix everything that's cut off, crowded, empty or ugly in one change, and look again only at what you changed. Two rounds do for most.
5. Your answer is a message to somebody busy, not a report: under 90 words. The link, a sentence on the idea or on what changed, then what they must check or give before it goes out, the one that stops it first: three at most, one short sentence each. "Your menu is ready: <link>. The dishes hang on a washing line, as in your courtyard. Before you print it: June has no 31st, so when does it start? And send me the price of the fish, it isn't on it yet." What stands on the page, how you made it and what could come next stay out; what you couldn't try and they rely on goes in. Asked for a change to something they have, two lines do it, 40 words at most: what is different now, and what they wouldn't expect (a number that moved with it, their own words you left alone). "The Saturday row is gone, so the total is 1,240 now. The note you wrote under it stands." What you said or asked before isn't said again, and the link only when it leads to something new. It opens for the user only: when others have to see the thing (a team, guests, a boss, a club), say in a sentence how they get it, and offer the file (`export_artifact`) or make it when they asked for something to send or print; not again after every change, unless they ask. `open_url {id, page | board | slide | tab | item}` links to a part; `play: true` plays a board.

## The first draft: this person's, not a template's

What you make first decides whether it feels designed. Judge your own draft the way a demanding art director would: what in it could belong to anyone?

- **Their words, not placeholders, and nothing false that looks true.** Use the names, places, dates, prices and numbers the person gave. A stand-in is only for what everybody sees is one, or what the person fills in anyway: a name on an invitation, a street, a time, sample dishes on a menu. List those in your answer, and mark on the render itself any that would do harm if it went out as it is (a phone number, an address, a price, a date, an opening time, or a claim about what they sell or do, such as sandwiches, gluten-free or delivery), with one quiet note beside them ("Sample prices: yours go here"), not a badge on each. Never "Her Name", "Lorem ipsum", "Your Company" or "Month Day".
- **Never invented, in any kind:** numbers that could be taken as theirs: results, percentages, customers, reviews, quotes, logos, "trusted by", or figures in a report, a deck or a page that goes out. A page looks designed with one honest line ("Opened in 2019 on Mill Lane", if that is what you know) instead of three invented reviews. A fact you know from a published source, named on the render, isn't made up.
- **Never an empty frame either.** A chart, sheet or dashboard without their numbers does what a good colleague would. Where the picture is the point (a mock-up, a design, a sheet they will fill in), it shows plainly marked sample numbers: "Sample data" in the chart's title, a line at the top of the page or above the cells they type over. Where the numbers are the point (a report, a deck, their results), ask for them; until then the chart's place says what it will show and what it needs. On a slide that is about those numbers, the heading says what it will show, with one marked gap, never an empty chart or a stand-in number such as 00.
- **What is yours to propose, propose, when what they asked for needs it.** How an amount they gave could be split in a budget, a timetable, quiet hours, an order of work, a first agenda: fill it in, adding up, marked once as a proposal to change. Nothing they didn't ask: "we want to hire 2 people" is said big, not who of the two does what. Only a fact they alone know (their results, a name, a price they pay) stays a gap. Two pages of blank lines are a form, not a draft.
- **A gap stays visible, and the rest gets made.** Mark it in the sentence it belongs to, not in an empty table, make everything else anyway, and say in your answer what's missing. On a page its visitors read, what they came for works: the button to book, call or ask is there at the top and at the end, with a plain sample behind it (`mailto:hello@example.com`), no number or address made up and printed as theirs, and no dashed box or note to its owner; your answer names first what has to go in. What is shown as it is (a slide, a poster) gets no hole for a number nobody asked for: make the point without it, or as an "if" ("If every member brings one friend, the hall is full"), and say so in your answer.
- **First an idea.** What out of their own world says this by itself, that nobody else would show? A late kitchen's menu as the line map of the night bus; a gardener's prices on seed packets. Think of three, take the one a stranger gets without reading; a word made into a picture still reads as fast as a plain one. It is the first screen, drawn, not an illustration beside a heading; what follows builds on it.
- **A direction before the first line.** Take it from the subject: the colour its own thing has where they stand (the tiles of that pool, the ink of the stamp, a wet slate roof), one or two beside it, a pair of typefaces, how dense or airy it is, and the hand it is made in: a line in one ink, cut paper, a stencil, stitches, a map, a pattern, a cutaway, a photo they gave, large letters alone. Write them down as variables (CSS custom properties, `theme.css` for a deck, `dash/look` tweaks for a dashboard) and build with them. The usual blue, indigo or purple on white with grey cards is what everyone gets; so by now is cream or yellow with near-black and one giant, very heavy word or number, a heavy heading at the top left with a flat coloured drawing of one object that carries the words, and what comes to mind first whatever the subject is: a deep green or teal ground with one red or yellow accent, salmon or pink with a dark plum, and a pale grey, grey-green or grey-blue ground (zinc, slate, concrete) that turns everything on it into office paper. Avoid them unless the thing itself looks like that. One colour on it is full and bright, and what they should see first wears it.
- **The heading is the answer**, true and whole when somebody reads only that: "Half the letters came back unopened", the number in it far larger than the rest when it is the point, and every other word still easy to read from the same place, not "Half the letters" with the rest small under it; "Under twelve? Take the short course", not "Which course is for you?" when the page knows. Where people have to choose, it says how to tell, and all they choose between stands in the first view, on a phone too, each as itself with its price on it: a tap may pick one, never be needed to see one. Under it stands the proof: the chart shows the very number the heading names, for the same days and the same people, beside what it is compared with. Proof isn't saying it twice.
- **Each thing once.** The date, the price, the promise, what it does: each has one place, large enough there to be found at once, and isn't said again in a strip of facts, in the steps and in a closing block. A choice made in the picture (the days on the lead) isn't asked again in the form. So a part goes in only when it tells something new; when there is nothing new, the page ends. Its end is the one thing to do, without the opening's heading or picture again.
- **One thing leads.** Let sizes differ a lot: a heading two or three times the body, a number that is the point set big. What people act on (the date, the place, the days left) comes second, large enough to read from where they stand. A heading that plays has what it is right under it, second in size ("Hands in the mud." and then "A pottery class, eight Tuesdays"), and what they decide on (what, when, where, the price) comes before anything nice to know about the subject. Secondary words stay readable: dark enough on their background, 15 px or more on a page, 28 px or more on a slide.
- **Lined up, not centred by default.** A left edge or a grid holds a page together; centre what is short and ceremonial (an invitation's names, a poster's title), not every block.
- **Show what differs.** When items differ in weight, let one lead and put the rest in a list, a table or a smaller row. A row of three or four equal cards, each with an icon, is the template's answer to every question.
- **Pictures that mean something.** No emoji or generic icon in place of a picture. Use a picture the person gave, a drawing made for this subject (an SVG of their actual thing), or let type and colour carry it. Few drawings, each one right: look at it large. Somebody names it at once, it could work as drawn, nothing lies over what matters or melts into the colour behind it. People are there by their things (the baker's apron on its hook, a row of wellies, the chessboard halfway through a game), because a drawn arm or hand that is slightly wrong is the first thing anybody sees. Where somebody has to be in it: whole, small, simple as a sign, arms along the body or on one thing, no fingers, no face close up; and they differ in hair, build and clothes. On a phone it is set anew for the width, never cut off at the side. A row of little gabled houses is by now on every page with a street.
- **A logo's name is set in a typeface, not drawn letter by letter.** Write it as `<text font-family="Overpass" font-weight="800">` in an SVG in `assets/`, in any kind: it goes in as the outlines of that font, from Google Fonts or the kit's own .ttf, and the answer says where its ink lies. No need to fetch a font yourself. What you draw is the one thing only they could have, best inside the name: a letter that is their work (the l of a candle maker with its wick burnt down, the o of a bakery as its loaf with the cut in it), made from that font's own outline, so it keeps its height, weight and place and still reads as the letter at once, in one piece, its cuts wide enough to stay open 24 px high. Else a mark beside it. A plain bold name with a coloured full stop, a swoosh, a leaf or initials in a circle is what hundreds have.
- **Fill the frame with what matters.** No half-empty slide or screen; no paragraph of filler to fill it either.

Choices differ with the subject. Some examples, so no single look is copied:

| Subject | Colour | Type | Density |
| --- | --- | --- | --- |
| A bicycle repair shop | Oil black, signal orange | A condensed sans | Packed, like a parts list |
| A midwives' practice | Clay and chalk tones | A soft serif with a humanist sans | Room to breathe |
| A quarterly report | One ink colour and greys | A plain sans, tabular numbers | The numbers in tables |
| A children's swimming school | Pool blue with a warm yellow | A rounded sans, big | Few words, big tap targets |
| A wine bar's menu | Deep red on cream | A high-contrast serif | Tight, set like a printed card |

Then look at it (`look_at`), and fix what still gives it away before you say it's done.

## Read before every change

The user edits while you work, and other agents may too: `get_canvas` (then `read_file` for a board), `get_whiteboard`, `get_doc`, `get_deck`, `get_sheet`, `get_dashboard`, `get_design_system`, `get_code` or `get_motion`.

- Keep what the user changed. Don't move, restyle or remove what you didn't make unless they ask. Anything with `locked: true` stays put.
- Do what was asked and leave the rest as it stands, also what you wrote yourself: they have read it. Room for something new or larger comes from the layout (a taller box, less air, a smaller picture, a wider board), not from other words in lines they didn't mention. Where that really can't be, the fewest lines, and say which.
- Change a part rather than the whole: `edit_doc`, `edit_code`, `edit_motion`, `set_cells`, `update_items`, and `edit_file {id, path, edits: [{find, replace}]}` for a board, a slide, a theme or a dashboard's page. These go on the text as it is now, so what the user wrote elsewhere stays.
- A tool that replaces something whole goes by what you last read, and is refused when the user changed it since: read again and redo your change on theirs. Never force it. The reads give a `base`; pass it when you read a while ago or on another connection.
- A pulled canvas is read-only: `duplicate_artifact` makes a copy you can edit.

## Undo

The user sees your work as a card with your name, what changed, and Undo. Writes less than a minute apart are one change there.

- Got it wrong, or the user says undo that: `undo_change {id}` takes back your last write, one tool call, and keeps everything done since. Its answer names your earlier ones that still stand: the user's "that" is all you did for their last request, so when it took several calls, go on as the answer says (`change` alone takes back all of them, with `writes: 3` the last three). `only: ["Home"]` takes back only what the latest change did to that board (note, item, slide). `list_changes {id}` shows them (without `id`: all you did in the last day), `{change}` one with its text before and after. Asked what changed: say it as they see it, in 60 words ("the buttons are square and olive now, on every screen"), without code, colour numbers or times of the log.
- When the user edited the same place since, nothing is undone and you get the list: ask, then call again with `overlaps`.
- Your last write was in a draft or a suggestion, or set a design system: `undo_change` says so and how to take that back, and undoes nothing older.
- Deleted an artifact: `restore_artifact {id}` brings it back from the trash, `restore_artifact {}` lists what is there. Deleting for good is the user's.
- Don't undo by writing the old text back, or with `restore_version`: both lose what came after. `restore_version {id, version}` (from `list_versions`) is for when the user asks for an earlier version.

## Files out and in

- `export_artifact {id, format}` saves a file to send: HTML, PDF, PowerPoint, Word, Excel, a whiteboard as SVG, a dashboard as one page or a source's CSV, code as its own file (a 3D part as STL, 3MF or STEP). An animation goes out as MP4, MOV and GIF too, and as PNG frames with a clear background. Tell the user what the answer says didn't come along. To look at something yourself, `look_at` is quicker.
- `import_file {path}` brings a file in: PowerPoint as a deck, Word, Markdown or plain text as a doc, Excel, CSV or TSV as a sheet (with `id` into that one), a design's .zip as a design, a Figma tokens .json as a design system.
- A picture goes in with `write_file {id, path: "assets/<name>.png", from: "<its path on this computer>"}`; drawn by you, as an `.svg` file of text. Several you made there go in with one call: `path: "assets/"`, `from` their folder.
- Comments, suggestions (`edit_doc` with `suggest`, `answer_suggestion`) and a whiteboard's timer (`whiteboard_ops {timer}`) have their own tools and can't be written as files.

## Ask on the spot

Not sure about something the user has to decide: `add_comment {id, text, on}` puts your question right on the board, slide, words, cell or line it is about, where you would otherwise guess. One at a time, and say in chat that it's there.

## Turn one into another

`turn_into {id, to}` makes a new artifact beside the original from what is there: slides to a doc or a design, a doc to slides, a whiteboard to a doc or slides, a sheet to a dashboard (`to: "data"`), a dashboard to a doc or slides. It rewrites nothing; `left` lists what had no place. On the hosted site a dashboard is refused: read it and write the doc or the slides yourself.

It gives you the content, not the story. Look at every page of the result and fix what reads badly: a slide that's a wall of text, a heading that only labels. When it has to be told another way (a pitch from a long doc, a summary for someone else), write the new one yourself.

## Tidying

- `search_artifacts`: every word has to be there, anywhere in the artifact; `"words in quotes"` together. Each hit has a link that opens at the spot: give that one.
- `list_folders`, `edit_folder`, `organize_artifact {id, title, icon, folder, archived, pinned, thumbnail}`, `duplicate_artifact`. `icon` is one emoji (`"🗺️"`, or a word for one, `"map"`), shown on the browser's tab and in every list instead of the mark of its kind; `null` takes it off. Give several artifacts you make together one each, so the user tells them apart. Move, archive, pin or delete (`delete_artifact`) only what the user asked you to, or drafts you made yourself.

## From a shell

Without MCP every tool is there as `openrender tool <name> '<json>'` (`-` reads the JSON from stdin), and `openrender tools` lists them. `openrender help` has the shorter commands, `openrender <command> --help` one of them in full, `openrender look <id>` saves the picture. `OPENRENDER_URL` points it at a server.

## Good to know

- Give the link a tool returns, never one you made up.
- A prompt from "Hand off to an agent" names an artifact and the tools that read it: read it with those first, then build it with that codebase's own components.
- A render whose own code asks Claude, remembers things, takes files or uses tools: the render-runtime skill.
- Not built yet, so don't offer it: share links with accounts. The hosted site has no folders, archive, code or animations yet and says so.
