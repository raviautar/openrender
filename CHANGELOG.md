# Changelog

## Unreleased

- Docs on paper (PDF): margins as a printed document has them (20 mm top, 18 mm bottom), the fonts the doc shows on screen instead of the server's, a Contents title and a Notes title over the footnotes, note numbers in the text's colour, the subtitle and captions in their own look, square pictures, and a size within half a point of the paragraph's (a slip in a Word file) no longer makes words jump mid-sentence. The length told to an agent counts the new margins.
- Docs out to Word: a picture centred and kept with its caption, highlights as Word's own highlight (Word's No Color takes them off), figure and table numbers in captions as Word's numbering fields, a short bold line kept with the lines under it, and comments in Word's comment style.
- Docs on a phone or a tablet: a picture tapped opens its menu (describe it, its size, replace it, delete it); a tap picked it and offered nothing.
- Docs: a picture taken from a doc side by side (Take this) is copied into this doc: it showed nothing, its address pointed at this doc's own files.
- Docs, keys as in Google Docs and Word: Cmd+Shift+Up and Down select to the doc's start and end (they moved the line; the line now moves with Ctrl+Shift+Up and Down). On a Mac, Ctrl+K, Ctrl+E, Ctrl+B and Ctrl+Y are the Mac's own text keys again, not link, code, bold and redo. Up and Down through a table keep the column they started at, also into and out of it. Cmd+Fn+Delete at a line's end joins the next line in the doc, not only on screen.
- Docs: Cmd+Z right after typing "1. ", "- " or "> " gives the typed marks back as words; Return twice in a table's last cell leaves it on a new empty line (typed words joined the line under it); one Undo takes a new footnote's number and note together; Cmd+Enter puts a page break and Cmd+Opt+F a footnote; Backspace over several cells empties them; a folded heading's part prints; Backspace at the start of a heading joins it to the line above.
- Docs: pasted from Word, bold and italic words stay bold and italic; words on one line pasted while suggesting become a suggestion; Cmd+Shift+V pastes the words exactly as written; "--" becomes a dash and (c), 1/2 and -> their signs as a word ends (one Undo gives the letters back); find and replace has Match case and Whole words, and Cmd+G steps through the matches.
- Docs: lines kept from a window closed before it could save, taken in by another window, no longer come back twice when an agent changes them meanwhile (a line it split stood once split and once whole).
- Slides: Replace keeps a sign written as a code (€, —, é in a slide's file) as it was, and leaves the words drawn in a chart alone, as Find does. A slide number from PowerPoint says the number the slide has now: after a move, in a copy.
- Slides from PowerPoint: a doughnut chart comes in as a doughnut (it was a pie) and a radar chart as a radar (it was a marked place with its numbers); an area chart's areas are filled as PowerPoint draws them; a link has the theme's link colour, not its first accent.
- Sheets in Dutch, German and French: a sheet you already have gives the figures it gave. TEXT(A1,"ddd") stays Sat there, so a formula that compares it goes on working, and "#.###" stays up to three decimals; a sheet whose language is chosen from now on has Excel's names (za, Sa, sam.). A formula an agent, a file or the API writes keeps its arguments: =SUM(A1*2,10) isn't read as 2.10 there. What you type yourself still is.
- Sheets follow Excel in a few more places, so a cell can show something else than before: 0^0 and an XLOOKUP over two ranges of different length are errors, SUMIFS over a deleted tab is #REF!, amounts in two currencies add up without a sign, and a date typed as text with the years 30 to 49 is in the 1900s.
- Dashboards from a sheet with a Currency column: only the money loses its total when there are two currencies; visitors, sign-ups and tickets keep theirs.
- Text and CSV files from a Portuguese Windows program: DESCRIÇÃO comes in as DESCRIÇÃO, not with a Chinese sign in it.
- The small pictures of designs, slides and dashboards, on their cards and in a deck's strip, are never kept as an empty white one, and show an artboard or a slide once it has finished moving in.
- Docs: a Word file that comes back with a change on words that stand twice in their line ("We pay 900 for the hall and 900 for the shop") waits for a look and says where they stand, and Accept all leaves it: he may have changed the one she changed, and hers would land on the other. An agent's suggestion on such words, where the words round them aren't the ones it had, is refused unasked and left by Accept all, as one over changed words.
- Sheets in Dutch, German and French: a sum with a decimal comma in it counts as it is written. =SUM(B1*1,21) added 21 instead of taking 1.21 times; a formula saved that way before stays as it was until you type it again. € 10 and € 5,50 together show € 15,50, not € 16, and "400,-" in a file is 400, not minus 400.
- Sheets: TODAY() is today for your agent, in a dashboard and in a file you download too; it stood still at the sheet's last change. A new sheet goes by the time zone of the person who makes it.
- Sheets: two currencies in one column are added up without a sign, not under the first one's. A condition written half (SUMIFS with a range and nothing to look for) says #VALUE!, not a figure. Long numbers kept as text are told apart to their last digit.
- Sheets: Data validation, as in Excel and Google Sheets: whole numbers, amounts, dates, lengths of text, a list or a formula, with your own message. What doesn't fit is refused or gets a red corner, whichever you choose. An Excel file's own checks come in and go out again.
- Sheets: a chart can show the 10 largest (or smallest) only, writes its months and amounts in the sheet's language, and is changed by saying it in its settings: "by month", "the 5 largest", "as a line".
- Sheets: "or" in a filter (over 800 or under 100), in its window and in words.
- Sheets: the list in a filter's window, and the one of a pivot table, has amounts and days in their own order; $1,018 stood before $120, and April before March.
- Sheets: a formula, a colour rule, a filter or a chart asked for in plain words ("total of cost where status is paid") is made at once, without an agent, when the words are clear. When they aren't, your agent gets them with the cells named.
- Sheets: an error in a cell says what is wrong and where it starts, with the likely fix one press away.
- Sheets: after a file comes in, a line says what looks off (amounts that are text, rows that stand there twice, totals between the rows) and puts it right in one press, with Undo.
- Sheets of 40,000 rows: sorting, typing, filling and inserting no longer stop the page. Sort, Remove duplicates and a table take in all rows of an export with an empty row now and then; they stopped at the first one.
- Sheets: Sort takes the whole of an export that ends with its total. An empty row in it and a total under it made it sort the rows before that empty row only, without a word.
- Sheets: Make chart on a list of orders draws the amount by month, or by a column of few names; it drew a line through every order number.
- A .txt your agent or the command line brings in is a doc of its words, as on the home page; it became a sheet of one column. One whose lines are plainly a table (tabs, or the same commas or semicolons in every line) is a sheet, on the home page too.
- Sheets: a range filled from a file no longer offers to refresh every 15 minutes where nothing can read that file again. An agent that asks for it hears why.
- Sheets on a phone: what looks off after a file comes in is said over the width of the screen, and leaves half of the sheet in sight.
- Sheets on a phone: a tap on the filter button of a selected heading opens the filter, the name box is as wide as the names in it, and sorting says A to Z or Oldest first.
- Dashboards from a sheet: totals between the rows, dates written as text and two currencies are read as a person would; how many and how much never share an axis; the leading figure has the first chart, and what is open or unpaid says what it comes to. A dashboard you already have keeps its page as it is.
- Dashboards from a sheet: income or an offer that stands under the Total of a budget is no longer added to that budget, and a month's count with one "not counted" in it no longer ends the table there (two of four months were left out). Amounts in two or more currencies get a total each, and an invoice that is there twice is said. Sort and filter take the same rows.
- Dashboards from a sheet: a list with a few figures of it beside it (its total, its average, the total with VAT) is what the dashboard is about; it was left out, and those figures were added up to a headline of their own.
- Agents making a dashboard are told how its page is written, with an example that works, also on the site; they used to print OpenRender's own code on your page to find out. An agent that writes in cells under a chart is told so.
- Slides from PowerPoint: a doughnut chart comes in as a doughnut (it was a pie) and a radar chart as a radar (it was a marked place with its numbers); an area chart's areas are filled as PowerPoint draws them; a link has the theme's link colour, not its first accent. A table that comes back: rows between the same rows on both sides pair by place, so a row she typed over goes in as her row.
- Designs: an artboard you just pasted or duplicated keeps its words when you copy, cut or delete it again before it is saved; the copy, or what Undo brought back, was empty.
- Designs: something you move or change while the page reads the design again (the connection is back) stays as you put it; it could jump back until the next change.
- Docs: a suggestion whose very word or figure you changed since (it says 900 to 950, you made it 870) isn't put in over yours by Accept all: its card says what is there now ("It says “870” here now"), Accept all leaves it and counts it with those waiting for a look, and Accept on its card puts it in over yours. Asked without the page, accept refuses it as before, unless asked with over: true.
- Web pages: the libraries, styles and fonts a page loads from cdnjs, jsDelivr, unpkg, jQuery, Tailwind, Plotly and Google Fonts are kept beside it the first time you open it, so it opens without a connection after that, and with the same files. The page's menu, Libraries, says which and gets them again.
- Slides on a design system: Recolour the charts, in the deck's menu, draws charts from before a change of the system in the colours it has now, with their numbers, and one Undo. Use the system's new look takes them along. An agent does it with use_design_system and charts: true.
- Hosted: a render's page shows its title at once, and with it a doc's first lines, a sheet's first rows (on a phone) or a deck's cover, where the page itself then has them. On a slow phone that is after 0.7 s, every kind; it was a white page for four to five. How soon it can be worked in has not changed.
- Slides, a PowerPoint file that comes back with a table: its rows are paired by what is in them, so a row she put in or took out no longer moves her figures onto the rows under it; that row waits on the line as one ("a row taken out: South, 0"), never taken. A cell goes in only when the rows above and below it are still the ones it had, or he only sorted the rows; a row of his with the same words, or fewer rows alike than went out, waits for you.
- Design systems: a Figma tokens file (from the Tokens Studio plugin, Figma's own export of variables, or any W3C tokens file) becomes a design system: New, Import a design, pictures or tokens…, or drop it on the home page. References, sums, themes, shadows and the colours the plugin lightens, darkens or mixes come out as Figma shows them. An agent does the same with `import_file`.
- Design systems made by an agent from screenshots: each picture's colours, boxes and corners are measured and told to the agent, which used to guess them by eye.
- Design systems read from code: a heading size whose typeface is set with `@apply` keeps that typeface, a length that is a sum comes out worked out, and a number without its unit among borders and sizes is said, with what to write.
- On the site, a change an agent makes to a design system shows in the decks, dashboards and designs open on it within a second or two, also in a window left alone for some minutes; that took up to 15 seconds.
- Docs: taking an agent's suggestion after you wrote right beside it keeps your words: it struck "12 " and you made lamps chandeliers, it gives "Order chandeliers", not "Order lamps"; it made Monday Tuesday and you wrote "the first Monday after Easter" round it, only Monday changes. A figure you changed since to one that doesn't hold the suggestion's (1.250 you made 1.350) is still found when you take the suggestion by hand.
- Docs: a Word file that comes back with a figure she made longer or shorter (12 to 12.50, 1.250 to 1.250,50) changes that whole figure, so where he changed it since (112) hers waits apart and, taken by hand, reads 12.50, never 112.50. Her change to a line he took out since waits apart, saying the line isn't in the doc any more (with its words), and never goes onto another line that begins the same.
- An agent reading a doc is told who wrote it (the user, and which agent changed it since) and that the user's own words are changed with suggestions unless they asked for an outright change.
- Markdown files: words you pick in code on the page (a block, or a word in backticks) are found in the file, also with brackets or tags in them, such as list[0](x) or <b>. The comment, and what an agent gets, named the block's first line instead.
- Design systems: Undo no longer stops at a value that is only written in another order. A colour you added, whose light value you cleared and brought back, stayed there at the next Undo as if somebody else had changed it.
- Docs: a Word file you bring in a second time no longer offers what you accepted or rejected the first time. A word they had added, accepted twice, stood in the doc twice. It says how many of its changes were decided before, and offers only what is new in it.
- Docs: accepting a suggestion that replaces a whole table no longer takes away a figure you changed in that table since. In a table of more than a few rows the old figure came back without a word; now the suggestion says its words are no longer there, and the table stays yours.
- Dashboards: an agent that puts one with colours of its own on a design system is told the right way back, Undo of its change, which brings those colours back. It was told to take the system off, which left the dashboard with neither.
- Slides, a PowerPoint file that comes back: Take it keeps a link, a bold figure or a mark in the line: each word she changed is changed where it stands (See the plan on Monday, with the plan a link, becomes Read the plan on Tuesday with its link). A change that runs across a link or a mark waits on the line, to do by hand, instead of taking the line as plain words.
- Designs, decks, docs, whiteboards, dashboards, web pages and animations that are on a design system look after the update exactly as they did, in the page, on their card and in every file. The new look (a font the system only names comes from Google Fonts, a doc's links, table lines and charts are in its colours, a better pick of the ground and the accent) is for what is put on a system from now on. One that was on it before gets it when the system itself changes, or with one press: ···, Use the system's new look. Undo of either brings the old look back.
- Whiteboards: a colour of the design system in a note or a shape shows again on a system that names a font without a file; the note was white.
- Dashboards: a style picked in Properties no longer takes the design system's classes out of a dashboard made on it.
- Slides: several slides picked in the strip (a click, then Shift or ⌘ and a click) and dragged go together, in their order, with one Undo; before, only the one under the pointer moved. Their menu has Move N slides to…. Find (⌘F) has Replace, as docs and sheets have: in the words every slide shows and in the notes, not in a style or a script, every slide in one step with one Undo; 440 words in a deck of 120 slides in 2 s.
- Slides, a PowerPoint file that comes back: a line she took out that was changed here since, and maybe moved, is shown with the words it has here now, not let go; a line that stands fewer times than when it went out is only taken where both lines round it are word for word what they were; a line that was the slide's first and has a line over it now waits for you.
- Slides: an agent that changes a colour of a deck's theme no longer takes away a font that only the slides name (a deck made of a PowerPoint names its fonts there): the title fell back to another font. In a theme with more than one :root the new value goes where it counts, and so does the background.
- Slides and designs: words typed in one place and then in the next, or typed on in the same one, are all there when you close the page while the first are still on their way; the last ones were put on a slide or an artboard of their own at your next visit.
- Slides: speaker notes typed on after a short pause are saved when you close the page right then; the last words weren't, and the next visit said the notes had changed since. Closed just as someone else's notes came between, yours are kept with theirs.
- Docs: lines typed while OpenRender couldn't be reached, taken in by a second window and typed on there, are in the doc once; when both windows had saved, a line was there twice, as it was and as it became.
- Docs: a tab you delete right after picking another one stays when somebody wrote in it a moment ago, and the line says which tab it is; it went with their words.
- On the site, an artboard an agent writes in while the design is still opening shows the new words within seconds; it kept the old ones until you reloaded the page.
- Docs: a suggestion's words are found only where they still stand as whole words: when he and she changed the same figure or word (9% he made 19%, she 21%), hers waits apart and, taken by hand, stands whole in place of his (21%, never 121%; Femke, never Femkeneke); the same for an agent's suggestion on a figure he changed since. A reply in Word under a comment whose words were taken out there comes back under that comment.
- On the site, an agent reads the signed-in person's own versions and comments as the user's ("Tom Aarts (the user)"), as it reads "You" on a computer of one's own, so it suggests changes to their own text instead of rewriting it.
- On the site, a doc sent out as Word many times stays as quick to save as before. A copy of each file sent is kept, to compare with when it comes back; they piled up without end and came down again for every save. Now the last eight are kept, they are fetched only when a Word file comes back, and sending the same doc again saves nothing.
- Slides: an agent that gives a deck's theme a dark or a print version (in an @media) no longer turns the whole deck black: that part counts in the dark or in print only. A picture's address with a semicolon in the theme stays whole; cut there, it broke the styles after it.
- Docs: an agent's change to a table loses nothing on its way in. A row and a column added in one go left out the figure where the two meet, a renamed row got its new figure empty, and a row replaced by another could only be taken half (an old figure under the new name). Changes that only make sense together are one card again, and so is a change of more than 30 cells; the others stay a card each. The same for a table that comes back in a Word file, where the card names everyone who changed it.
- Slides: a PowerPoint file that comes back changes the card or cell she changed, known by the lines round it and, in a table, by its row and column, not by counting: two cards that both said 12%, swapped here after it was sent, or two rows sorted here, get her 14% on the one she changed, and the line says which ("the one after “North”"). Nothing she changed is let go before you have seen it: a change goes from the line only when it is really in the slide at its place, not because the same words stand elsewhere. A second file from "Microsoft Office User", or with no name, no longer throws away the first one's changes. Where it isn't sure (two rows exactly alike, a heading with a line break, a list inside a list) the line says it couldn't find the place and leaves it to you. A deck of 100 slides comes back in milliseconds when one word changed (it held the server 17 s), and a big change lets others through while it reads.
- On a phone: a design system's Add and small buttons are 40 px, and a row's buttons show without a hover.
- Docs: Accept all on a Word file that came back puts each change on its own line, as the doc is now: lines are paired between the copy that went out and today's doc (lines you moved, added, took out or changed since), not found by the first line with the same words, so a change to "Rent" no longer lands in "Rent in Leiden". Where two lines read the same ("TBD" twice, or a line she adds that reads like one there), the change waits apart and says which lines it could be. A line taken out next to one reworded is two changes, so your edit in the second isn't doubled; a line rewritten whole comes as out and in together. Accepting one suggestion no longer sends the next ones looking in the wrong place, also for an agent's suggestions.
- Files in: a file that is cut off, locked, empty or not what its name says is refused in words that say what to do; a damaged or missing picture, words an Excel file lost or a tab it doesn't hold are said, and the rest comes in. An Excel file with 5,000 names no longer holds the server for 23 s.
- Text and CSV files from before UTF-8 in Japanese, Chinese, Korean, Russian and Western European letters come in as what they say; 's-Hertogenbosch keeps its apostrophe and +31 its plus; a quote never closed is said and no longer swallows the rows after it.
- Pasting: a table with merged cells keeps its figures under their headings in a doc, Excel's cells are a table in a doc and on a whiteboard, not a picture, and an equation from ChatGPT or Wikipedia comes in once.
- Pictures: AVIF and BMP come in, a PNG named .svg is drawn, a picture cut off halfway says so. On the site a phone photo over 4 MB goes into an open doc, deck, whiteboard or animation as a JPEG that fits.
- Sheets: 7 typed where the cells are percentages is 7%, as in Excel and Google Sheets, no longer 700%.
- Docs: 20,000 toggles in a file are read in a fifth of a second; it took 18 and everybody on the server waited.
- Animations: Add, Music and effects: a piece of music as long as the animation in one of six moods, and twelve effects, each heard with one press. They are made by code on your computer, so there is no file to find and nothing to pay for. Pick one on the timeline to change its mood, tune or pitch. Agents make them too, or write their own notes.
- Animations: Export, Video (MOV): the MP4's picture (H.264) in a QuickTime file, its sound not squeezed.
- Animations: Add, All captions: all of them in one card, as a text with a line for each. Paste what is said and it is cut into captions and timed to the pauses in your voice on the timeline; nothing is sent anywhere. Change words there and the others keep their times. Recorded your voice after writing them? “Fit the captions to it” does that. What an agent or another window changes while the card is open stays when you save; a line you both changed is said first, and goes in with a second Save. The × and From a file… ask before they leave words behind, as Escape does.
- Animations: an agent makes the MP4, the MOV, the GIF and the PNG frames with a clear background too, and gives captions as plain lines, timed to a voice in the animation.
- Animations: an agent without the skill's files is told how one is written when it makes its first; it used to find out from refusals.
- Animations: ⌘C, ⌘V, ⌘D and S (split) work on a sound and on a caption; they did nothing. An effect used more than once has one row on the timeline.
- On the site, an agent's refresh of a web address that answers slowly no longer holds up your own edits of that sheet, and the address is read once.
- On the site, a render deleted for good takes the small pictures of its boards with it; they stayed. An address that doesn't exist answers 404 at once.
- A first open on a slow phone shows its page half a second sooner, every kind (a doc after 3.9 s, before 4.4; a sheet 5.0, before 5.5): two of its styles were asked for only once another had come.
- On the site, a long CSV, Markdown or text file (up to 40 MB) comes in, and a paste of up to 500,000 cells is saved; past 4 MB both were refused, a CSV on an open sheet with "Unexpected token 'R'".
- On the site, a page left open while a new version goes up goes on whole: the parts it loads later (a slide by its layout, a menu) are its own version's. They came from the new one, and four of nineteen didn't fit.
- On the site, a page opened in the minute a new version goes up, whose scripts don't come, loads itself again and says so if that doesn't help; it stayed empty. A page whose parts are gone offers the reload at once, also after a step back to an older version.
- On the site, a render opens with far fewer questions: its page brings the first answers with it (its words, canvas or slides, its comments). Opened again on a slow phone, a doc of 80 pages is there in 1.4 s (it took 3.6), a deck of 60 slides in 0.8 s (2.0). A deck asked for each of its slides by itself, 97 requests; now 14.
- On the site, a first visit loads a quarter less script, and a dashboard's own files are kept by the browser.
- New: a 3D part, a kind of code render. An agent writes it with replicad (exact geometry), you turn it, read its sizes, click a face or an edge to measure it, and change its sizes with sliders beside it: each change goes into the code and takes one ⌘Z. It comes out as STL and 3MF for printing and as STEP for a CAD program. A gap in its surface that a printer would trip over is said, with the line it comes from. On your own computer only; the site doesn't keep code renders.
- React components: a page with shadcn's table and a button no longer loses all its styles. It came out as plain text down the left side, without a word, whenever two kinds of bracket classes met on one page.
- React components: every kind of Plotly chart draws (gauges, radar, candlesticks, sankey, sunburst, waterfall, tables and 17 more came out as something else), and 3D, maps and bars go in one render. three has its OrbitControls, loaders, passes and 60 more add-ons under the names people import them by.
- Design systems: a colour changed there is seen in everything made with it: a deck's charts, a doc on the page and in its PDF, Word and web page, a sheet's Fill menu and charts, a dashboard an agent made. The system's page has Undo and Redo for every change, an added colour too, and a colour an agent adds shows while you are in the list.
- Docs: while an agent writes, your caret stays in your own line, known by the line itself, not by its words: an agent rewriting the words before it next to a line that ends the same way (Milk from the market, Bread from the market) no longer sends what you type, or Backspace over your selection, to the other line; inside your line it goes after the agent's new words where it was after the old ones. A line the agent rewrote beside one it took out or put in keeps its place as yours.
- Docs: a comment or an answer written in Word arrives also when it reads like one that is on the doc already ("Why?" on another line, "Yes" under another comment), and an answer lands under the comment it was written under, also when two comments read the same. The same file brought in again adds nothing twice, also after the doc's words changed, and a comment you deleted stays deleted unless there is a new answer under it.
- Sheets: what an agent deleted of its own comments can still be brought back after rows or columns with comments on them were put in, moved or sorted; it was gone for good.
- Docs: a Word file of a doc that comes back drops nothing without a word: words changed there without tracking (1.250 to 12.50, -500 to 500, a line split or joined, a table's cell) come back as suggestions marked "changed in Word without tracking", told apart from what you changed here since; where their place isn't certain they say so and Accept all leaves them; a reply under your own comment, a comment marked resolved there, and a change only in the header or footer are said too. A line split or joined there is one suggestion. Exporting a big doc as Word is quick again.
- Docs: in an older version, each paragraph, list, table or picture that isn't in today's doc has Put back: it goes where it was (over the line it became since, else after the line before it then), the rest of today's doc as it is, and one ⌘Z or the Undo on its line takes it out again.
- Docs: when you undo an agent's change, its answer in the comment on those words says "You undid this change", and an agent reading the comments is told the same, instead of it still reading as done.
- Docs: a deleted tab comes back with ⌘Z and with Undo on the line that says it went, in its place in the list, with its words, comments and suggestions; also one deleted by an agent or in another window, whose line names who. Deleting a tab asks nothing first any more.
- Docs: a suggestion on a table is one cell's words, or one row or column put in or taken out, shown there in the table, never the whole table taken out and put in again. An agent's three suggestions on three rows stand side by side and each is kept or left on its own; a Word file back with changes in a table brings each cell's change as a suggestion by who made it, and a cell's suggestion goes out to Word as a tracked change in that cell.
- Ask agent by what you picked, in every kind: in the bar over a slide's or an artboard's element, a sticky, several things at once, in the right-click menu of an element, an artboard, a whiteboard item, a slide in the strip and a part of an animation. The chat starts with what it is and where ("About Heading "Beans did well" on slide 3:"); on slides it said only the slide. Your agent also reads what is picked with a deck, a doc, a dashboard, a code file and an animation, so "this" typed in a terminal lands there.
- Code: words picked on a Markdown file's page have Comment and Ask agent beside them, as in its source; several comments, in several files of a job, go to your agent in one line. Comment mode on the page lands on the line you click, and the marks show on the page.
- A render can have an icon of its own, an emoji: click the mark beside its title, or Icon… in the ··· menu. It shows on the browser's tab, on home, in search, in the tabs and on the installed app. An agent sets it with organize_artifact.
- Sheets: a picked cell that shows an error has a button beside it: what the error means, and Ask agent to fix it. A formula typed in plain words ("=total of north column") offers your agent first, instead of saving #NAME?.
- Sheets: a colour given by its name, by an agent too (yellow, light green, rgb(255, 0, 0)), is that colour everywhere: it showed on the screen, but not in the PDF or in Excel. What is no colour is refused in words; it was kept and drew nothing.
- Sheets: a fix from the card beside an error keeps the $ signs of the formula: put in for the cells beside it too, each went on to a cell further down (=B3/$E$1 became =IF(E2=0,"",B3/$E$1)), and a share stayed empty.
- Sheets: a name of one to three letters that a formula reads as a column isn't given: with a range called B, =SUM(A2:B) stopped at that range and showed another total without a word. It says which formula, and a name that would do.
- Sheets: a lookup that misses because its list isn't in order says that, with Look for the exact one to press; it blamed a space after the word, which wasn't there, and its fix changed nothing.
- Sheets: Where it comes from, in a cell's right-click menu: what a result is made of, each part by its name on the sheet ("Beans, Kilos") with its value and its colour on the grid, and what reads the cell. A click follows it, down to what was typed, with a way back.
- Sheets, Where it comes from: opens at once for a number that thousands of formulas read with rows between them; a rate used in every other row of 20,000 held the page for 13 s, again at every change while the panel was open.
- Sheets, Try other numbers and Where it comes from: what they don't list they count and say ("6 of the 62 numbers behind it", "22 others aren't listed: click one in the sheet to try it"); a result over a longer list said 2 numbers. A total of a whole column (B2:B) can be tried too, a range up to a name (Costs!B1:End) is one part with its sum, and a name that stands for a formula says which, with what that reads.
- Sheets, Try other numbers: a filter just for you that you set while trying stays when the panel closes; it was gone, with the rows it hid back on the screen.
- Sheets: Try other numbers, in the same menu: a slider for a number, or for the numbers behind a result, and what comes of it, before and after. The whole sheet works with them; nothing in it changes until Keep these numbers, which is one Undo.
- Sheets, Try other numbers: a number you keep goes into its own row when somebody put rows in or sorted while you tried it; it went into the row that had its place by then, without a word when that held the same number. The same for Put mine in, Try them again and Your last try; one whose row was deleted is said.
- Sheets, Try other numbers: 25 typed over 21% is 25%, as it is in the cell itself; it was 2500%, and Keep put 25 in the sheet.
- Sheets: a colour rule that looks at a whole column (more than once, above the average, the highest ten) no longer slows a long sheet down: the column is read once for every cell the grid or the PDF draws, not again for each row.
- Sheets: a CSV of up to a million cells comes in whole, as one step; over 500,000 it had to be split first. (The hosted site takes 500,000.)
- Dashboards: a fifth format, Letter: the numbers told in a page of words, with a small chart or two, and as a plain page in print.
- Dashboards: a page with a class of its own called letter (the letters of an alphabet, a crossword) keeps its look; each became a page 680 wide, and was told to end with who it is from. The Letter format goes by its own parts.
- Animations: Export, Clear background (PNG frames): a numbered PNG for each frame, in a .zip with the sound beside them and the frames a second in its name. DaVinci Resolve, Premiere and After Effects open them as an image sequence, to lay over a film. All of it or one scene.
- Animations: Add, Record: your voice, talked while the animation plays from where you are; your camera, round in the corner over every scene; or your screen, as a scene of its own. One Undo takes it out. The browser asks first, and the recording stays on this OpenRender.
- Version history: a version of any kind can have a name ("Sent to Anna"), as a doc's could: Name the current version, or Name while you look at an older one. A named version stays when old ones are thinned, and what is changed after it is a version of its own. Your agent sees the names in list_versions.
- Notify me when my agent is done, under Details in the ··· menu: when an agent finishes or answers while you're in another window, your computer says so. Off until you turn it on; the browser asks then.
- Slides: Export, Web page (.html): the deck as one file that plays in any browser, offline too, with its transitions and links, without your notes and skipped slides. Made without a browser on the server, so the hosted site has it too. Agents: export_artifact with format html.
- Agents: export_artifact saves a sheet as PDF. Ask agent under a dashboard starts with the part you picked.
- Agents: a comment can go on an element of an animation, or a spot of it at a time (it failed), and on an element of a web page by its id or its words.
- Whiteboards: Export has SVG and PDF beside PNG, and what you selected can go out alone, as PNG or SVG, or be copied as a picture (right click, or ⇧⌘C). The SVG has every item: tables, stickers, pasted pictures, page cards. Agents: export_artifact with format svg or pdf, and items for some of them. PDF and PNG need a browser on the server, SVG doesn't.
- Markdown files: Export makes Word, PDF or a web page of the one that is open, and Turn into makes a doc of it. The file stays as it is.
- Dashboards: Export, Picture (PNG), and a right click on a chart or figure has Copy as picture and Download picture. The page draws it itself, so the hosted site has it too.
- Dashboards: a cell you picked stays picked when Sources opens beside it, and the number over the tallest column of a chart made from a sheet is no longer cut off.
- Code on a phone: the top bar fits (it ran over the edge with comments waiting for your agent), and a map drawn with Plotly is no longer said to be empty.
- On the site, typing in a cell of a long sheet is saved in about a second. In one of 40,000 rows each edit took 5 to 14 seconds and was sent up twice.
- On the site, an older version you put back shows in the open page at once, and so does a sheet whose file your agent wrote whole.
- On the site, an agent whose token was deleted or cut off is told that, with the page where you make a new one.
- On a phone, the note at the bottom ("Renamed. Undo") no longer lies over a menu's last rows: a tap on Delete there undid the rename. An empty design's first artboards fit the screen.
- On the site, a page left open asks one small question every five seconds, not four and more, and less often once nothing has changed for a while. An agent's change shows within a second of its answer (it took up to five), and your other window on the same render hears of a save at once.
- On the site, an open design, deck or dashboard follows its design system, or the sheet or doc it was made from, when that changes in another tab; it did only after a reload.
- On the site, changes sent at the same moment (an agent's calls side by side, your save beside them) are all saved. When each went to a server of its own, a third one was refused with "changed somewhere else meanwhile".
- Agents on the site: "This wrote over" names what somebody else wrote, not the agent's own words; export_artifact says what doesn't come along, and says at once when a render can't be exported that way; an agent can set the design system new designs start on; what it is told first matches what the site does.
- Decks: a PowerPoint that comes back changes the paragraph she changed, and only that one. With the same figure twice on a slide, her change to the first goes to the first (it went to the last), and when both changed both go in (only the last did, without a word). Each paragraph is known by its box in the file, which PowerPoint keeps when words change or boxes move, and by its place on the slide. Where it isn't certain which paragraph a change is (the words stand more than once and the slide changed since, words moved round, a slide copied there, a line changed next to one put in, a file that lost its boxes), the change waits apart on the line with what is here and what came, is never taken with Take it, and stays until it is done by hand or Done. A table cell she emptied stays an empty cell; a line break (Shift+Enter) no longer glues two words; the same comment on two slides comes on both; her newer file with a change taken back leaves nothing waiting; a file with a slide she added says so, not "no words changed in it"; slides sorted in a file that lost their names are matched by their words; a file with more than 200 changed slides no longer drops the oldest from what waits. The same on the hosted site, where what waits is kept in the deck's row.
- On a phone: the agent's sign ("● Claude") and the line of its last change no longer lie over each other in the top bar. On a deck, its card, the toasts and a reload offer stand above the tool bar instead of over the thumbnails and the notes. A toast is as wide as the screen lets it (it wrapped at half the screen, four lines), and its Undo, Reload or Look at it takes a thumb.
- On a phone: a PowerPoint come back to a deck shows its line as wide as its words, with 40 px Take it and Keep this, and the toast after Take it has its own Undo (a phone has no ⌘Z). An Excel file come back to a sheet: its button and its Take these cells, Take all and Leave it are 40 px. A dashboard's Ask agent is as big as the tools beside it (it was 29 x 30).
- Presenting from a phone with the notes on: the notes get almost half the screen and the controls stand above them (they lay over the lines being read), with 44 px buttons.
- Agents: with each message the agent is handed which slide the person has in view on a deck it worked on in the last half hour (the plugin's hook asks the OpenRender on this computer), so "this one" lands right even when it answers without reading. An agent's change card waits till the agent is done, instead of coming up for a moment between two writes far apart.

- Sheets: thousands of rows pasted, or written by an agent, in one go take half a second (5,000 rows of six columns took 40 s, with the page or the whole server standing still meanwhile).
- Sheets on the hosted site: an open sheet that nobody changed isn't sent again every five seconds, and one an agent changed brings the changed cells only. A sheet with a long history no longer asks for itself without a pause, and you are told when what you type goes over a cell an agent wrote, whichever of the site's servers has your page.
- On the site, an agent sees what you have selected on a sheet, a whiteboard or a design, and the slide you have in view, whichever of the site's servers answers it: the open page is asked, over the channel it already has open.
- On the site, a Word, Excel or PowerPoint file, a picture or a font handed to an agent goes to an address of its own with one curl command (once, ten minutes, at most 4 MB, yours only), then lands as if you had dropped it: back on the render it came from, or as a new one.
- Undo inside an artboard or a slide gives its file back exactly: typing over words with a dash, an arrow or © in them (&mdash; in the file) and undoing showed "&mdash;" on the page; an icon deleted from a button came back behind the word; and the step before (an artboard duplicated, a slide added, a deck made 4:3) could not be undone, "it was changed since". A property named twice in a style (height:100vh;height:100dvh) is changed where it counts. A slide's layout is what it was after Undo.
- An animation's caption style: Redo after Undo is saved, not only shown.
- Your renders, search: a render called what you typed ("friday menu") comes first again, before what was made, changed or opened last Friday; it came last, or not at all when much was made that day.
- Agents on your computer read your text as it is: a time in it (2026-12-24T17:38:05Z in a code file, a doc or a sheet) was shown in this computer's zone, so an edit of that line was refused and a file written back had other times in it. Only OpenRender's own times (when it was changed, by whom) are said in your zone.
- A web page downloaded with its script inside works when the script has $' or $& in it.
- Sheets: Redo of frozen columns works, and "no frozen columns" on a wide tab stays chosen after the sheet is opened again.
- On the site, an open render says "Claude is reading" and "is working" from the agent's first call, as it does locally: the site sends it over Supabase Realtime's broadcast on a name only the owner's page gets, after the agent's answer has gone.
- The hosted site: an agent's suggestion in a doc, and a Word, Excel or PowerPoint file brought back elsewhere, show on the open page within a read (about 5 s); they showed only after a reload.
- The hosted site: a Word, Excel or PowerPoint file that came back, dropped on Your renders or given to an agent, is saved with the render it goes onto. It stayed in one server's copy only (lost when another answered), or came in as a second render where that server had no copy.
- Agents on the hosted site: deck_ops says to give a slide's base with slide.html (each call there stands alone), so a slide is rewritten at the first try; it was refused once first.
- Sheets and agents: the cells you have selected reach your agent, so "add vat here" lands on them; it went by the sheet changed last. get_sheet says them.
- Sheets on the hosted site: its own Excel file dropped on the open sheet says it came back and shows the button over the sheet; it landed but the page showed nothing until a reload.
- Your renders, hosted: a search for a day ("tuesday") keeps what was made, changed or opened that day first; a render with the word in its name changed since came first, under the line that says the day.
- On the hosted site a page left open offers a reload when a new version was put up since, as on a laptop; it never did there. It looks once in ten minutes.
- Dashboards on the hosted site: a part moved or made wider while an agent wrote the page is moved on what it wrote; the move was refused as "changed since" and lost.
- Word and Excel files that come back from somebody else, dropped on Your renders, now go back onto their own doc or sheet as suggestions or changes with the comments, as a PowerPoint did; they came in as a second render. The line that says so has Open and "Open as a new one instead".
- Agents at work: a page shows an agent from its first read, not only from its first write: "Claude is reading", then "Claude is working" while it thinks, then "is writing in …". In a walk a person waited 10 to 36 s with nothing on the page after asking. Once it has written or sent something (a suggestion, a reply), it doesn't stay on "working".
- Docs: an agent's change above where you are (a paragraph cut short, a list made a table) leaves your line where it was on the screen; it moved up to 256 px. Your caret goes with its words when your line is split or made into a list (it landed mid-word in another item).
- Docs: ⌘⇧↑ and ⌘⇧↓ on a heading move its whole section, subsections too, past the section next to it, as Word's navigation pane does (the heading alone went into the words of the section above).
- Docs: a Word file sent out from a doc and changed in Word comes back onto that doc: its tracked changes as suggestions by who made them, its new comments as comments, the words as they are until you accept. By an agent's import or by dropping it on the doc. It came in as a second doc, and an agent worked the changes in itself, deciding a colleague's question for you. The Word file says which doc it is from in its properties.
- Agents at work from the moment you ask: the plugin's hooks tell the OpenRender on your computer when you send the agent a message and when it stops (only once that Claude session has used OpenRender, the message sent from a process of its own so Claude waits a moment at most, and nothing said where there is no node, only that it is at work and nothing of what you typed, never to a hosted server; `OPENRENDER_AT_WORK=off` turns them off), so the pages it worked on in the last half hour say "Claude is working" within 2 s (an afternoon's walk in a sheet: 6 to 19 s, at its first call; nothing at all when it answered without one), and keep saying so between its writes until it is done. Reading a sheet says where ("Claude is reading B1:E122 on Bank lines"); writing names the cells, not "Sizes on Summary".
- Sheets: what somebody changed in an Excel file of your sheet lands on its own row when the file comes back, whatever either of you sorted, put in or took out meanwhile: rows and columns are matched by what is in them. A figure could land on the row that had its number. What could go on more than one row, and a row or a column they took out that you wrote in since, is a question: under Changes with what is there now and what came, left out by Take all, and the file waits until you put it in or leave it.
- Sheets: Take all on an Excel file that came back gives exactly that file, row for row, as long as nothing changed in the sheet here since it went out (rows they sorted or moved keep your order, and that is said). With the same row in a sheet more than once, their change to one of them could land on another: they changed the second of three Coffee rows and you saw the last one change. Rows that read the same go by their order now, the first here with the first there, and when you took one of them out or changed one since, it's a question. So is a row they typed over until it read just like another one, when you had changed that other one here; it was taken for it without a word. A row they only cleared stays, empty and with its look; it was taken out.
- Sheets, an Excel file that came back: with two rows of one name, their change to one no longer counts as in the sheet already because you gave the other one the same figure; it was dropped without a word. A row they gave another name, which you took out while you put a new one in under the old name, is a question; their name went on your new row. Some cells of a new row of theirs taken first, then all: the row comes in once, also with a row of yours beside it. An agent that takes the file in leaves a total as long as theirs.
- Sheets from Excel: a colour rule for duplicates, for what is there once or for above the average that goes over two ranges at once comes in, and looks in both. One that can't (the highest ten of two ranges) is named again among what was left out; for a few days it went without a word.
- Sheets: a tab somebody put in front of yours in the Excel file comes back as a new tab; it emptied your first one. A formula Excel doesn't have (SPARKLINE, REGEXMATCH, ARRAYFORMULA), a tab name over 31 characters and a very long text no longer count as changed in the file, so Take all leaves them as they are.
- Sheets: an Excel file that comes back after the copy of the sheet as you sent it has gone comes in as a new sheet and says why; your own changes since were shown as theirs. A sheet sent again without a change keeps no second copy, and a file that waits keeps the one it went out as.
- Sheets: rows or columns somebody only took out in the Excel file wait to be taken like any other change (they went from the list at once), and taking some cells leaves the rest waiting. A file they only sorted says so, instead of that nothing differs.
- Agents: with an Excel file that came back an agent reads the figure that was there, dates as dates, which rows go, and what it has to ask you about. The edit it gets keeps text as text ("1E5", "=1+2") and a date its format.
- Your renders: an Excel file that comes back with only comments says how many went onto its sheet (it said "Not imported. Cannot read properties of undefined"), and "Open as a new one instead" takes its changes and comments off the sheet again.
- The hosted site: a sheet downloaded as Excel in the moment something else of it is saved keeps the copy it went out as, and those copies go to the storage bucket past 2 MB, as old versions do, so they no longer fill the render.
- Sheets: an Excel file sent out and changed by someone else (a bookkeeper) comes back onto the sheet it was sent from as their changes, to take or leave, not as a second sheet. A button over the sheet and a line say whose file came back and what changed; looked at, their changes are marked against the sheet as it went out, so what you changed since isn't counted as theirs. Take these cells or Take all (rows and columns they put in go in where they are, one Undo), or Leave it. Their comments come as comments on the same cells. By home's import, a drop on the sheet, or an agent's import, which is told where each change goes and the edit that takes it all. The Excel file says which sheet it is from in its properties.
- Agents: times in OpenRender's answers are in this computer's zone (an agent told someone at 18:38 that it changed things "at 17:38 UTC"). After looking at its work an agent says in a few lines what changed. What an agent reads before its first call stays at 33,693 characters or less (a test holds it).
- Slides: a deck's PowerPoint sent out and changed by someone else comes back onto the deck it was sent from, not as a second deck. A line over the slide says whose copy changed it and how ("costs 12%" → "costs only 12%"), with Take it (one Undo) or Keep this, and Show for the other slides that wait; their comments come in as comments on the slides. By an agent's import or by dropping the file on the deck; the agent is told what changed on which slide and that nothing was put in.
- Agents on a deck: the slide you have in view and your last step there (a picture added) go with the deck to the agent, so "this one has too much text" or "more like this" lands on that slide; it cut all nine slides or asked which one. "Claude is reading slide 4" says which slide it reads. "What agents changed" and its Undo say slides by the numbers they have after you moved them (they said the old ones). The "Claude is working" the hooks put up goes when the agent stops, also under claude -p (it stayed ten minutes).

- Hosted Trash: Delete for good and Empty trash wait 10 seconds with Undo, as on your own computer. Leaving the page in those seconds deletes them then, and the line says so.
- Search: a name with a day's word in it ("Monday delivery plan") is found again when something of that day has the other words.
- Design systems: a change kept in the browser and put back later never goes over a value changed since in another window or by an agent; the line says how many stayed.
- Hosted search: day words ("yesterday", "tuesday", "what did I do last week", "rye on tuesday") on your own clock, and a name with a slip in it ("croisant") is found when nothing has the words. The search stays in the address through a reload and Back. Times within the week say "yesterday" or the day's name. "last week" and "this week" work on your own computer too.
- Hosted render pages name their picture for a link, for you signed in; somebody signed out still gets nothing of a render.
- A newer OpenRender already on your computer is said in one line on the home page and with the agent's first answer: the plugin's copy Claude Code refreshed ("claude plugin update openrender@openrender, then a new session") or a clone's last fetch ("git pull"). Nothing is asked of any server.

- Code: a web page's style.css and app.js are the ones made with it in the same agent session, one linked to it (create_code with page), or ones a person keeps with it in a folder. Two pages from two jobs never take each other's file of the same name, and an old page never takes one made since.
<!-- No "Unreleased" list until 0.17.0 is out: add a line to its group below. In a merge conflict here keep this side whole, then add only your new line. -->

## 0.17.0, 25 December 2026

What you made stays where it is and keeps its look. A few results in sheets follow Excel now, see Sheets. To update the plugin from GitHub: `claude plugin marketplace update openrender`, then `claude plugin update openrender@openrender`, then a new session. From a clone: `git pull` and start the server again.

### Sheets

- Over 500 functions, up from 89: LET, LAMBDA with MAP, REDUCE and BYROW, OFFSET, INDIRECT, FILTER, PIVOTBY, loans, statistics, dates and text, and formulas you give a name. Each has a line of help while you type, and they go to Excel and back. A name it doesn't know gives #NAME? and keeps what you wrote.
- Dutch, German, French and British sheets read and write their own way: a decimal comma in a formula (`=SUM(B1*1,21)`), `;` between arguments, "400,-", € 1.250, months and days by name, in charts too. SOM or SVERWEIS says which function it is here. A sheet you already had goes on reading its formulas as before.
- A formula, a filter, a colour rule or a chart can be asked for in plain words ("total of cost where status is paid"). When the words are clear it is made at once, without an agent; when they aren't, your agent gets them with the cells named.
- Where it comes from, in a cell's right-click menu under Follow the numbers: what a result is made of, each part by its name with its value and its colour on the grid, down to what was typed. Try other numbers: a slider for the numbers behind a result; nothing in the sheet changes until you keep them.
- A cell with an error has a button that says what is wrong and where it starts, with the likely fix one press away, or your agent to fix it.
- Data validation as in Excel and Google Sheets: whole numbers, amounts, dates, lengths of text, a list or a formula, with your own message. What doesn't fit is refused or marked, whichever you choose.
- Filter and sort for yourself or for everyone, by several columns, with "or" in a filter, and save what you see as a view with a name. A total that counts other rows than you see says so.
- Sort moves only the rows of data. Titles, names, totals and notes stay where they are, and a sort that would change a total isn't done and says why. Remove duplicates and Split into columns are in the same menu.
- Find and replace over this tab, all tabs or the selection. Rows and columns fold in groups and are dragged by their headers. Paste special, and the keys of Excel and Google Sheets; F6 goes from the cells to the panel, the tools, the tabs and the top bar.
- Charts: donut, bars with a line, waterfall, histogram and radar, the ten largest or smallest only, and a chart changed by saying it in its settings ("by month", "as a line").
- A range filled from a web address or a file (CSV, TSV or JSON), read again when you ask or by itself, every minute to every day, while the sheet is open. The same rows write nothing, and one Undo takes a reading back.
- After a file comes in, one line says what looks off (rows twice, amounts that are text, totals between the rows, stray spaces), each with one click to put it right and one Undo. A date like 03-04-2026 is read by its whole column, or you are asked.
- An Excel file of your sheet that a colleague changed comes back onto the sheet it was sent from. A button says whose it is and what changed; take some cells, take all, or leave it. Each change lands on its own row, whatever either of you sorted or put in meanwhile, and what could go on two rows is a question. Their comments come along.
- More of Excel survives the trip: tables, filters, grouped rows, drop-downs, validation, colour rules with bars and icons, notes, tab colours and how it prints. What didn't come in is said.
- Sheets of 40,000 rows: sorting, typing, filling and inserting no longer stop the page. Thousands of rows pasted in one go take half a second. A CSV of up to a million cells comes in whole (500,000 on the hosted site).
- TODAY() is today for your agent, in a dashboard and in a file you download. A sheet has the time zone of the person who made it.
- Two currencies in one column are added up without a sign, 7 typed where the cells are percentages is 7%, `25:30` is a length of time and `(500)` a negative amount.
- A few results follow Excel now and can differ from before: 0^0 and an XLOOKUP over ranges of different length are errors, SUMIFS over a deleted tab is #REF!, and a date written as text with a year from 30 to 49 is in the 1900s.
- Rows a filter hides are no longer deleted, cleared or formatted along with the ones around them.
- A comment can go on a range of cells. It follows them when rows are put in, moved or sorted.
- On a phone or an iPad: two fingers zoom the grid, Done on the keyboard saves the cell, and the formula bar stays above the keyboard.

### Dashboards

- Made from a sheet, a dashboard counts total and subtotal rows once, reads on after an empty line, gives two currencies a total each, takes the last bank balance instead of adding them up, and keeps how many and how much off one axis. It puts one figure in the headline; Lead with, under it, picks another.
- A fifth format, Letter: the numbers told in a page of words, with a small chart or two. The other formats and Letter are in Properties and under Turn into; your agent writes a draft, and you save it or discard it.
- The check reads figures as people write them (€, 1.2M, 12,5, 45%), and a source that was cut says so in Sources and at the download.
- Sources can load again by themselves: every minute, 5, 15 or 30 minutes, hour or day. It rests while the page is hidden and waits while you edit.
- A dashboard can read a table or a named range of a sheet, and follows it when rows and columns are put in or moved.
- Export has Picture (PNG), and a right click on a chart or a figure copies it as a picture. The PDF has all of the page, with no row cut at a page's end.
- A comment can go on any area of the page and keeps to the part it lies on.
- On a phone, the names of a wide table's rows stay in view while the numbers scroll.

### Docs

- Equations: LaTeX between `$$` lines or in a sentence, drawn on the page, in the HTML and the PDF, and Word's own equations in Word, both ways.
- Charts and diagrams: `/chart` has a small table you edit in place, `/diagram` and `/timeline` are Mermaid, and a chart can be taken from one of your sheets and says when the sheet has other numbers.
- Tables: a total row that follows the cells, dropdowns, cells pasted from a sheet a cell each, rows and lines moved with ⌃⇧↑ and ↓. A heading moves with its whole section.
- Keys as in Google Docs and Word: ⇧⌘↑ and ↓ select to the start and the end, ⌘↩ breaks the page, ⇧⌘V pastes the words exactly as written, and ⌘Z after a typed "1. " or "- " gives the marks back. "--", (c) and 1/2 become their signs.
- Find and replace with ⇧⌘H, with Match case and Whole words, headings 1 to 6, sections that fold, footnotes that lead back, a wide page, and `@` for a date, a tab or another render.
- Word files come in as docs: headings with their numbers, lists, tables, pictures, footnotes, equations, headers and footers, comments with their replies, and tracked changes as suggestions by who made them. They go back out the same way, on A4 or Letter, with page numbers and a table of contents. A Word file can also go into the open doc at the cursor.
- A Word file of your doc that a colleague changed comes back onto that doc: changes as suggestions, comments as comments, your words as they are until you accept. Changes made without tracking come too. What isn't certain waits apart, says why, and Accept all leaves it.
- Suggestions are smaller: one cell, one row, one paragraph at a time, by you, an agent or a Word file. One whose words you changed since isn't put in over yours.
- Version history compares any two versions. Each paragraph, list or table that isn't in today's doc has Put back, and each paragraph of an agent's change has an Undo of its own.
- Two docs side by side, marked against each other, with Take this and Take out for a paragraph.
- A comment can go on a picture, a chart, a table's row or words in a cell. When an agent rewrites the words a comment is on, the comment goes onto the new ones.
- You and an agent in one doc: your caret stays in your own line, ⌘Z takes back only your own change, and two changes to one table lose no word. A deleted tab comes back with ⌘Z.
- A doc your agent made opens for reading, so a click on a link follows it. Press Edit to change it.
- Pasting from Word, Google Docs, a web page or a chat keeps lists, tables with merged cells, footnotes and equations. Plain text stays as it was written.
- A Markdown file opens as a doc and is written back the way it was. Docs go out as Word, PDF, HTML, Markdown and plain text.

### Slides

- A PowerPoint file comes in as a deck, with its layouts, pictures, tables, charts with their numbers, sections and theme. One line says what differs. New slides use the file's own layouts and master.
- A deck goes out to PowerPoint with lists, charts, numbering, links and titles that stay editable. A long deck goes out about four times faster (120 slides: 7.6 s, now 1.7 s, on one laptop).
- A PowerPoint of your deck that a colleague changed comes back onto that deck. A line over the slide says what changed and how, with Take it, one Undo, or Keep mine. A change whose place isn't certain waits on the line and is never taken for you.
- Export, Web page (.html): the deck as one file that plays in any browser, offline too, without your notes and skipped slides.
- Charts by hand, from a small table you type or paste in. Charts and numbers can come from a sheet, follow their cells, and say when the sheet changed, with one press for all of them.
- One more layout, Big numbers. A slide with words can change its layout, and Look gives the whole deck its font, colours and background, with one Undo.
- Several slides picked in the strip move, copy and delete together. Find has Replace, in the words and in the notes. ⌘G groups, Tab moves a bullet in, ⌘K links.
- Presenting: your phone shows the notes, the time, and Back and Next (on the hosted site, or when your phone can reach your OpenRender). B makes the screen black and W white until you go on. Rehearse times each slide against the talk's length. A reload goes on at the same slide, and Copy link to present from here opens the show there. A film on a slide plays and pauses with a click, or by itself when its slide shows if it is set to, and stops when the slide goes.
- A deck made from a doc says when the doc changed since, and takes in its new words slide by slide. It never writes over a slide you worked on.
- A comment pinned on a slide's words follows them.
- An older version names the slides that are new, gone, moved or changed, and on a slide which words and boxes.
- On a phone: typing brings the words up close, and the whole slide comes back when you are done.

### Designs

- Pictures dropped, pasted or picked go beside the artboards or into one.
- A design goes out as one HTML file that opens without a network, as PowerPoint with text you can edit, as a PDF with a page per artboard, as PNGs, or as a .zip that comes in again as the same design.
- Same on the other artboards: a header, a button or a tab bar changed on one artboard is changed on every artboard that has it, each keeping its own words, with one Undo. The ones it leaves alone say why.
- Arrows and lines hold on to what they point at and follow it. Rectangles and ellipses take a label. Size and position are fields you can type in, with the common screens a pick away.
- On a page of many artboards a small map stands in the corner, and every artboard still shows the start of its name.
- ⌘Z takes back only your own change. Words typed just before you close the page are saved.
- Artboards, slides and whiteboards can be used by keyboard, and tell a screen reader what is selected (not tried with one yet).
- A comment on words that stand on an artboard more than once (Book now on three cards) stays where you put it when those words change.

### Whiteboards

- Export has SVG and PDF beside PNG, with words you can select in both. What you selected can go out alone or be copied as a picture.
- Votes are counted: a total on each item with two stickers or more, and a list of everything voted on.
- Cells from a sheet or Excel paste as a table.

### Design systems

- Bring one in from your code (`openrender ds-sync <folder>`: tokens in CSS, SCSS, Tailwind or JSON, fonts, components, logos), and again when the code changed; what you edited by hand stays. Or from a Figma tokens file: Tokens Studio, Figma's own export of variables, or any W3C tokens file.
- One system for every kind: designs, whiteboards, docs, slides, sheets, dashboards, web pages and animations. Its colours, fonts and type styles come first in the pickers.
- A colour changed in the system changes wherever it is used. A system can be the default for every new design and deck, yours and your agent's.
- What was on a system before this update keeps its look until the system changes, or until you press Use the system's new look. Undo brings the old look back.
- Undo and Redo for every change on the system's page.

### Code renders

- A new kind: a web page, a React component, an SVG, a Mermaid diagram or a code file in 67 languages, with a switch between Preview and Code. It saves as you type, and every change is a version you can compare. On your own computer only.
- React runs offline with the libraries people use in Claude's: Tailwind, shadcn/ui, lucide-react, recharts, Plotly, d3, three and more. A web page's libraries and fonts from the usual CDNs are kept beside it the first time you open it, so it opens without a connection after that.
- A 3D part: an agent writes it, you turn it, measure it and change its sizes with sliders. It comes out as STL and 3MF for printing and as STEP for a CAD program.
- A Markdown file shows as a page. Pick words or point at a sentence to comment or ask your agent, over several files at once. It goes out as Word, PDF or a web page, or turns into a doc.
- A render's code can ask Claude, keep data and files between visits, and use the MCP tools you allow. Asking Claude and saving data go by the names Claude Artifacts uses, so a page written for them works here. You are asked before it uses Claude, files or a tool. It can't reach OpenRender or your other renders, and its code can't send anything to other servers (outside Chrome and Edge that isn't complete).
- An error shows with its line, and one press puts it in the chat for your agent.

### Animations

- A new kind: short pieces made from code, up to 5 minutes, with scenes, words, shapes, pictures, videos, keyframes, transitions, captions and sound, on a timeline you can drag. On your own computer only.
- Record your voice, your camera or your screen into it. The browser asks first, and the recording stays on this OpenRender.
- Music in six moods and twelve effects, made by code on your computer, so there is no file to find.
- All captions in one card: paste what is said, and it is cut into captions and timed to the pauses in your voice.
- Your browser makes the MP4, MOV, GIF, a picture, or a numbered PNG for each frame with a clear background, to lay over a film.

### Home

- Search looks inside every render: words in docs, cells, slides, artboards, comments and chat. It takes a day ("yesterday", "last week", "3 weeks ago"), a colour the render shows, and a name with a slip in it.
- Drop many files or a whole folder: Word, Excel, CSV, PowerPoint, Markdown, text, pictures and design .zips. One report says what came in and what didn't, and one Undo takes it all back.
- Pick several renders at once to move, archive or delete them. Filter by kind and by when they changed, and sort by last used, opened, edited or name.
- Folders and an archive, on your own computer. ⌘K jumps to a render, searches or makes one, from anywhere.
- Home says when a newer OpenRender is on your computer already but isn't the one running. It looks at your disk only.

### In every render

- See your agent at work: who is reading or writing, and where. When it is done a card says what it changed, with Undo, which keeps everything done since. The card doesn't stay over your work: it folds into the top bar, and in a sheet, a dashboard or a doc on a phone it waits there from the start.
- Ask agent on what you picked: words, cells, an element, a slide, a sticky, part of a chart or an animation. Your agent also reads what is picked, so "this" typed in a terminal lands there.
- Notify me when my agent is done, under Details. Off until you turn it on.
- An older version can be compared with the one before, with now or with any other, in docs, sheets and slides. A version of any kind can have a name ("Sent to Anna") and then stays when old ones are thinned.
- Turn into: a doc into slides, a whiteboard into a doc or slides, a sheet into a dashboard, a dashboard into a doc or slides, slides into a doc or a design. The original stays, and the new one says what it is based on. The arrow beside a title lists what was made from it, and what the same agent session made.
- A render can have an icon of its own, be installed as an app, and fill the screen (⇧⌘F).
- Send to agent is gone. Comments wait until you ask your agent to read them, and it answers in the thread and leaves it open for you to resolve.
- What you type while the server is away or the connection is down is kept in the browser and saved when it is back.
- Easier to read and to use by keyboard: enough contrast, less motion for who asked for it, a list of shortcuts that is true for each kind.

### The hosted site

- Sign in with Google or a link by email, and open your designs, whiteboards, docs, slides, sheets, dashboards and design systems on any device. They are private to your account. Code renders, animations, folders and the archive are in the local app only.
- A render shows its title at once, with a doc's first lines and, on a phone, a sheet's first rows. A deck's cover follows before the deck itself is there. Opening one takes far fewer requests, and a cell typed in a sheet of 40,000 rows is saved in about a second.
- Connect an agent with a token of its own and one command. It signs with the token's name, so two of them can be told apart. Its changes show on the open page within a second or two.
- A long CSV or text file (up to 40 MB) comes in, and a phone photo over 4 MB goes in as a JPEG that fits.
- On Your renders several can also be opened together or pinned, there is a filter for who made them, and you can download a doc, a deck, a sheet, a design or a design system from its card. Deleted renders stay in the Trash for 30 days.
- When the site is updated, a page you have open keeps working and offers a reload.

### Agents

- An agent sees its own work: `look_at` gives a picture of any render, names words that are cut off or on top of each other, and measures a dashboard or a web page on a phone too.
- If you changed something your agent hasn't seen, its write there is stopped and it is shown what is there now: for every kind, from the tools and the command line alike.
- It works in small steps: part of a file (`edit_file`), many artboards or slides in one go (`design_ops`, `deck_ops`), one step back (`undo_change`).
- `import_file` brings in PowerPoint, Word, Markdown, Excel, CSV, a design's .zip and Figma tokens, `export_artifact` saves one in any of its formats, `turn_into`, `search_artifacts`, `add_comment` and `restore_artifact` do what you do on the page.
- The descriptions of the tools take less of your agent's context, and every skill was rewritten.
- The plugin's hooks tell the OpenRender on your computer when you send your agent a message and when it stops, so its pages show it at work at once, and hand the agent the slide you have in view. Nothing you type is sent. `OPENRENDER_AT_WORK=off` turns them off.

### For developers

- Renders are kept in `~/.openrender/data`, however you installed OpenRender. A clone that already kept renders in its own `data/` goes on using that, and nothing is moved.
- Without `OPENRENDER_URL`, the MCP server uses the OpenRender on port 4321 only when that keeps the same data folder, or when its own folder is still empty. It tells the agent which one it uses.
- Other websites open in your browser can't read or change your renders through the local server. Under a name of your own, set `OPENRENDER_PUBLIC_URL` or `OPENRENDER_ALLOWED_HOSTS`. `OPENRENDER_ACCESS_TOKEN` asks everyone for a token.
- Gone: `wait_for_comments`, `openrender wait`, `/api/comments/wait`, `/api/agents` and the send routes. `list_comments` is how an agent reads comments.
- `openrender room` says what takes the room on the disk, `openrender kept <id>` lists files replaced or deleted by their path for 30 days, and `openrender tools` lists every tool the MCP server has.
- A write lands whole or not at all, also when the disk is full. A second server on the same data folder doesn't start.
- `site/scripts/import-local.mjs` copies the renders on your computer to the site. It only looks unless you give it `--copy`, and says what stays behind and why.
- A file that is cut off, locked, or unpacks to far more than its size is refused in words that say why.
- From a clone, Claude Code gets the plugin from the clone itself: `claude plugin marketplace add "$PWD"`.

## 0.16.0, 16 December 2026

- Open Artifacts is now OpenRender. The repo is github.com/raviautar/openrender; the old address forwards there.
- The plugin is `openrender@openrender`. To move over: `/plugin uninstall open-artifacts@open-artifacts`, then `/plugin marketplace add raviautar/openrender` and `/plugin install openrender@openrender`. Your artifacts stay where they were: an installed plugin keeps using `~/.open-artifacts/data` until `~/.openrender` exists.
- The command line is `openrender` (was `oa`), the server `openrender-server` and the MCP server `openrender-mcp`. The skill is `openrender`.
- Environment variables start with `OPENRENDER_` instead of `OA_`: `OPENRENDER_DATA`, `OPENRENDER_URL`, `OPENRENDER_PUBLIC_URL`, `OPENRENDER_AGENT` and the rest.

## 0.15.0, 15 December 2026

- Designs, whiteboards and decks keep versions, like docs, sheets and dashboards. Versions on these three types are our own addition. Version history in the title menu lists them; edits less than a minute apart make one version, which names everyone who made them, you and your agent alike.
- Pick a version to see it read-only under a bar with Back to current and Restore this version. A design or a whiteboard shows its canvas, which you can pan and zoom; a deck shows its slides and notes. Restore makes a new version, so the one you had is kept too.
- A design's version is the whole project: the canvas, every board file, the tweaks and the pictures its boards use. Files that don't change between versions are stored once. Every version of the last day is kept, then one an hour for a week, then one a day; the panel says so.
- A design, whiteboard or deck made before this version starts its history at its first change.
- Turn into in a deck's title menu makes a doc or a design from the deck and opens it, leaving the deck as it was. The doc has a section per slide (skipped slides left out) with its lists, tables and pictures, and the speaker notes under each. The design has a board per slide at the deck's size, four to a row, named "Slide 1: <title>" and so on.
- Playing a design: Play ▾ lists the prototypes (the first with ⌘↩) and the static artboards. Play mode opens one board at `#play-<board>`, with ← back to the canvas, a Screens menu, full screen, Fill or Fit, reload, tweaks, comments and Share. Links between boards open the next board in play mode, and the browser's back and forward walk the screens. It replaces the full-size view.
- A board's name on the canvas now shows its buttons: download, reload, play and full window on an interactive board; expand and download on a static one.
- Title menus follow the same order on every type: when it was updated, Version history, Export, Edit and View, then Pin, Rename, Duplicate and the rest, then Delete.
- In a narrow window (a phone), the bottom toolbar stays on screen with Ask agent as its icon, the zoom control moves above it, and the page picker keeps its name. A sheet's bottom toolbar puts borders, table, chart and the cell type buttons under ···. A Visual short's controls are no longer covered by the toolbar, and the draft bar's Save looks disabled until there is a page to save.
- For agents: `list_versions` and `restore_version` take every type; `get_canvas`, `get_whiteboard` and `get_deck` say how many versions there are; the tools sign the agent's writes so versions name it. `turn_into {id, to}` turns a deck into a doc or a design, and `open_url` takes `play: true` for a board's play link. The CLI has `oa versions <id>`, `oa restore <id> <version>` and `oa turn-into <id> doc|design`.

## 0.14.0, 15 December 2026

- Pivot tables in sheets. Pick "Pivot table" from a cell's menu on a block of data: a new "Pivot table" sheet opens with the pivot and its panel. Set the data range, Rows, Columns, Values (Sum, Count, Distinct count, Average, Smallest, Largest, % of total, with a sort) and Filters (keep chosen values, or values that match a condition). Each change is one undo step. Click a pivot cell to open the panel again.
- A pivot is one `=PIVOT(...)` formula: a bold header and Total row, then a row per value, with blanks where nothing falls. It follows its data as you type. Pivot formulas written by Claude's sheets open as working pivots.
- Excel export now writes charts as Excel charts (bar, column, stacked, line, area, pie and scatter, with titles, series names, legends and our colours), and importing the file brings them back as ours. A pivot goes out as its values, with a note naming its data.
- Dashboards have formats. Properties lists Dashboard, Scrollyteller, Visual short and Visual analysis: picking one starts a draft and asks the agent in chat to rewrite the page in that format. The draft shows in place of the page with Save and Discard, and nobody else sees it until you save. Save makes one version naming everyone who wrote it.
- Remix in version history makes a draft from an earlier version.
- A Visual short plays: the title at rest, Play and Pause, chapter buttons, captions that build, space and the arrow keys, your own speed, and no motion when your system asks for less. A Scrollyteller reveals its sections as you scroll, with the figure in view beside them on a wide screen.
- Listen reads a page's marked text aloud, a paragraph at a time, when your browser has a voice for its language. It skips tables and controls, reads charts by their labels, and stops when you leave.
- For agents: `pivot.add` and `pivot.update` in `edit_sheet`, pivots in `get_sheet`; drafts in `get_dashboard`, `drafts/<id>/...` paths in `edit_dashboard`, and `showing` in `get_dashboard_report`. The sheets and data skills describe them.
- Not here yet: a Visual short's voice doesn't follow its captions, and a pivot can't have more than one value with a column field.

## 0.13.0, 15 December 2026

- Whiteboard pages can have subpages. Hover a page in the picker and press + to add one; it opens with its name selected, so you can type a new one. Subpages are indented under their page, and the chevron folds them (the fold is remembered for you).
- Every page on a design or a whiteboard has a ··· menu (or right-click the row): Rename page, Duplicate page, Copy link to page, Move up or down, Add subpage on whiteboards, and Delete page. A page moves with its subpages. Deleting a page that holds things asks first, and its subpages go with it. ⌘Z brings it back.
- Duplicating a page copies everything on it. On a design the copied boards get their own files, and links between them point at the copies.
- The page picker shows how many pages there are when there are two or more.
- Point at a page from a whiteboard: type "@" in a sticky, a text, a shape or a table cell, pick a page (type to filter, arrows and Return), and choose Mention for a chip, Link for a link, or Card for a card with a picture of the page under the item. Your last choice is remembered. A click opens the page, on a share link too. Renaming a page renames every chip, link and card; a deleted page shows "Deleted page".
- Hand off to an agent, under Export in the title menu of designs, decks, dashboards and design systems: it copies a prompt for your coding agent that says where the artifact is and how to read it. Add your own instructions first if you like.
- Details now has Activity (viewers, views and a dotted line of the last 30 days; an agent's reads don't count) and Storage (what the artifact takes on disk, by part). It also hides the header for the session, hides comment pins, and hides the bottom toolbar (⌥⌘.), which stays hidden for you until you bring it back.
- For agents: `add_page` takes `parent` on whiteboards, `move_page` moves a page or puts it under another, and `get_whiteboard` lists each page's parent and shows mentions as `@Page name (page <id>)`. Write that form, or `[Page name] (page <id>)` for a link, in `add_items` and `update_items`. A page card is the `pagecard` item, with `target` naming its page. The ops have `page.move`, and `page.add` and `page.update` take `parent`.
- Older whiteboards and designs open as they were.

## 0.12.0, 15 December 2026

- Design systems work now. Make one from + New and ask your agent to build it from your brand: a brand book, colours in each theme, type styles and fonts, spacing, corners, shadows, components with live previews, a cover and your logos and icons. It is all files, so it travels with you.
- One long page, with the sections on the left following as you scroll. The Overview shows the cover and the brand book; edit the brand book in place, with Markdown shortcuts (⌘/ lists them).
- Colors are grouped by name, one column per theme. Click a swatch for the picker: drag, type a hex, set the alpha, or link it to another colour. A text colour shows its contrast on the grounds its usage names, with a warning below 4.5:1 (3:1 for large text). Add, rename and delete colours and add a theme; an alias follows a rename.
- Typography shows each style on a sample line, with its font and size. Add a style and set its family, size, line height, weight and letter spacing; upload font files. Spacing, corner radius, shadows and any other family have their own tables.
- Components show live previews, in any of the system's themes, with their usage notes a click away. Every edit to a token reaches the previews and the cover at once.
- Assets come in sets of tiles. Drop files anywhere on the page: fonts go to Typography, a folder becomes a set, the rest goes to Assets. Preview, download, rename and delete them.
- Search finds tokens, styles, components and assets by name and usage. Files lists every file with what it is and where it shows. Comment on any row, component or section and send it to the agent. Version history keeps one version a minute, naming who edited, with Restore. Export the system as a .zip, or tokens.css alone.
- Use a system elsewhere: a design or a deck picks one in Properties, and its tokens and fonts load in every board and slide. A dashboard picks one in Properties, beside the looks, takes its colours, fonts and corners, and follows later edits to it.
- A design system made for Claude opens as it is: the same files, tokens and preview markers.
- For agents: `create_artifact {type: "design-system"}`, `get_design_system` (README first, then a summary), `read_design_system_file`, `write_design_system` (every file in one call, all or none, with every value it skipped and why), `upload_design_system_asset` and `use_design_system`. `get_canvas`, `get_deck` and `get_dashboard` name the system in use. The CLI has `oa ds`, `oa ds-write` and `oa ds-upload`. A new design-system skill describes the files, the tokens grammar, previews and how to build a system from a brand's real sources.
- Not here yet: a preview that needs a library the system doesn't carry shows without its scripts, and the page says why.

## 0.11.1, 15 December 2026

- Drag with the right mouse button to pan a design or a whiteboard. A right-click that doesn't move still opens the menu.

## 0.11.0, 15 December 2026

- Data dashboards work now. Make one from the Data tile and ask your agent for a dashboard: it adds the data and draws the page while you watch. A dashboard is a page of figures, charts and tables, with a sentence at the top that says what the data shows.
- Data comes from a file you attach (CSV, TSV or JSON), one of your sheets, a web address, a SQLite file, or rows people save from the page. A sheet's edits show up on the dashboard as you type them.
- Every number shows where it came from. Open Sources (the database button, with a count) and click a figure, a table cell or a chart: it gets a blue outline, and the panel shows its source, the value large with its field, and a preview of the rows. A worked-out number shows its formula and its result. Files can be expanded, copied, downloaded as CSV and edited in place: change a value, Test, Save, and the page follows. A web address source shows its request and its filters' rules, and keeps the earlier version when you change it, so you can go back.
- Filters run again only the sources that use them. A value a filter's rule doesn't allow never runs, and the page says why.
- The pencil marks the words you can change, and you type over them on the page, with bold, italic and undo. Numbers drawn from data stay as they are. Your edits and the agent's changes elsewhere on the page both stay.
- Properties sets the look: Harbor, Iris, Sky or a look the agent made for you, then the chart colours, the page colour, the font, the corners and the text size. Light, dark or the app's own appearance, for you alone.
- Comment on a figure, a cell or a chart: the agent gets its source, field, row and value, answers in the thread and resolves it.
- Version history shows any version on today's data, with Restore. "Updated" in the bar says when the data last loaded; click it to load again.
- Print or save as PDF, download the page as HTML with its data in it, download a source as CSV, and show a single card in another artifact with a link ending in `#card-id`. The gallery card shows the dashboard itself.
- For agents: `create_artifact {type: "data"}`, `get_dashboard`, `edit_dashboard` (every document in one batch, all or none), `upload_dashboard_file`, `query_source` (a source's rows, with filters filled in) and `get_dashboard_report` (what the open page found after the last write: passed or failed, what threw or disagrees with its data, and where). `list_versions` and `restore_version` work on dashboards too. The CLI has `oa dash`, `oa dash-write` and `oa dash-upload`, and `oa new dashboard`. A new data skill describes the format, the sources and filters, the page's scripts and marks, and how to build a dashboard people can use.
- Web address sources reach only public addresses unless you list a host in `OA_DATA_HOSTS`; SQLite sources read only from the folder in `OA_DATA_SQL_DIR`, and only read.
- Not here yet: live queries through other apps' connectors, and the scroll story, visual short and visual analysis formats.

## 0.10.0, 10 December 2026

- Sheets work now. Make one from the Sheets tile. A grid with column letters and row numbers, a formula bar with the cell's name, and tabs at the bottom. Type and press Tab or Return to move on. What you type is read as you'd mean it: "12%" is a percent, "$1,200" a currency, "1,200" keeps its thousands separator, "2026-12-10" is a date.
- Formulas start with "=". The functions that match show as you type, with their arguments; each reference gets its own colour, in the bar and as an outline on the grid. Click or drag cells to put their reference in. 88 functions, from SUM, AVERAGE and IF to COUNTIFS, SUMIFS, VLOOKUP, XLOOKUP, INDEX and MATCH, text and date functions, and FILTER, SORT, UNIQUE and SEQUENCE, which spill into the cells below. Errors show as #DIV/0!, #REF!, #N/A and the like, and a formula that leads back to itself as #CYCLE!.
- Drag the corner of a selection to fill a series (numbers, dates, weekdays, months) or copy formulas, which move with it. Insert and delete rows and columns, and every formula follows, on other tabs too. Copy, cut and paste within a sheet, between tabs, and from a web page or another spreadsheet; after a cut, formulas that pointed at the cut cells follow them. ⇧⌘V pastes values only.
- The bar at the bottom sets bold, italic, underline, colours, borders, alignment, wrap and the number format, with decimals, currency and percent a click away and your own pattern. Cell types: a checkbox, a dropdown with coloured options, a date with a picker, a person. "@" in a cell offers today's date, a dropdown or a person. Merge, freeze, resize and hide rows and columns, colour scales and rules, named ranges, protected ranges, and View ▸ Show formulas. A selection shows its sum at the bottom right, or its average, count, min or max.
- A header typed with rows under it, or a block pasted, becomes a table: a tinted header and a filter mark on each column, to show rows by value or by a condition, a search, and sorts that keep the total row at the bottom.
- Charts: bar, column, stacked, line, area, pie and scatter, drawn on the grid from the selected cells. They follow the cells as they change, leave out filtered rows, and drag to move and resize; their panel sets the type, the range and the title.
- Comment on a cell: the agent gets the tab, the cell, its value and its formula, answers in the thread and resolves it. Version history keeps one version of edits less than a minute apart, naming everyone who made them, with Restore; a cell's own history is in its menu.
- Export to Excel (every tab, with formulas, formats, merges, frozen rows and column widths) and CSV; import both, into an empty sheet or as a new tab.
- 10,000 rows of formulas scroll smoothly and an edit recalculates only what depends on it.
- In docs too, edits less than a minute apart now make one version, even when you and the agent both wrote, and the history names you both.
- For agents: `create_artifact {type: "sheet"}`, `get_sheet` (what the user sees, values worked out, with formulas and formats when asked), `set_cells`, `format_cells` and `edit_sheet` (every sheet op, all or none). The agent and the user can type in the same sheet at once and neither loses work. `list_versions` and `restore_version` work on sheets too. The CLI has `oa sheet` and `oa sheet-ops`. A new sheets skill describes the format, the functions, the ops and how to build a sheet people can use.

## 0.9.1, 10 December 2026

- On a slide, click a text and just type, or double-click to put the caret where you clicked. Fast typing keeps every letter.
- ⌘A selects everything on the slide; while you type it selects that text, and in the notes the notes.
- View ▸ Grid shows slides side by side with their notes under them, under a "Describe this section" line you can type in.
- A 4:3 deck shows 4:3 everywhere: the strip, the grid, the presenter view and the gallery card.
- Magic move leaves alone what is the same on both slides and moves only what changed.
- The style menu shows each text style in its own look.
- A comment on a shape tells the agent which shape it is, like "Ellipse".

## 0.9.0, 10 December 2026

- Slides work now. Make a deck from the Slides tile. It opens with "Nothing here yet" and four first slides to pick from: Title, Bullets, Image + caption and Blank. The slides sit in a strip on the left, the slide in the middle, speaker notes below.
- Ten layouts in our theme, with Public Sans and our colours: Title, Section, Title + body, Bullets, Two columns, Table, Quote, Image + caption, Closing and Blank. + Add slide shows them all; a slide you haven't typed on yet shows a row of layouts under it to switch to. Grey placeholders say what goes where and disappear when you present or export.
- Type straight on the slide. The toolbar adds text, a picture or a video (a file, or a link to one), a table and ten shapes; click to place, or drag to size. Select anything for the bar above it: the text style (Styles: Display, Heading 1 to 3, Lead, Eyebrow, Body, Caption; or Custom), bold, italic, colour, lists, alignment, link, lock and comment. Drag, resize and nudge, with the same editing as inside a design board.
- The strip: drag slides to reorder, and its menu (or a right-click) duplicates, copies, pastes, skips, moves, deletes a slide, copies a link to it, adds one after it and sets it as the gallery card. View ▾ has One slide and Grid; the grid groups slides into named sections and shows their notes.
- The side panel (the sliders button) sets the deck's size, 16:9 or 4:3, where whatever is placed by position moves and scales with it; the slide's transition; and the background.
- Play full screen with ⌘↵, in this window, or in a new window with a presenter view: this slide, the next, your notes, a timer and Previous, Next and End. From the beginning is ⇧⌘↵. Arrows, Space, Page Up and Down, Home, End and the number keys move; S shows the notes; Escape ends. Transitions: fade, push, and Magic move, where an element both slides have (the same id or the same words) moves and resizes into place while the rest fades.
- Comments pin to a spot on a slide. The agent gets the slide's number, its file and the element under the pin, answers in the thread and resolves it.
- Export from Share: PDF, PNG (this slide, or every slide in a zip) and PowerPoint in three kinds: with the deck's fonts, with fonts every computer has, or each slide as one picture. The first two stay editable: text boxes, shapes, pictures and tables where they sit, with speaker notes and transitions. Skipped slides are left out. It uses the server's Chrome, like the other exports.
- Keyboard shortcuts for slides are in ⌘/, among them ⌘D to duplicate, ⌃M for a new slide, ⌥⌘L to copy a link to a slide, ⌘' to ask the agent and ⌘\ to hide the slide strip.
- For agents: `create_artifact {type: "slides"}`, `get_deck`, `add_slide` (a layout with its placeholders filled, or your own HTML), `write_slide` (refused when the user changed the slide since you read it), `update_slide` (notes, skip, transition, section), `move_slide`, `remove_slide` and `set_deck` (size, background, theme.css). The CLI has `oa deck` and `oa deck-ops`. A new slides skill describes the format and how to build a good deck.

## 0.8.1, 10 December 2026

- An agent's suggestions now come one per change. A word swap shows right in the line, old words struck and new words outlined in green, and Accept or Reject takes both together.
- Markdown export now starts with the doc's title, like Word, PDF and HTML.
- A checklist typed right under a bulleted list now stays its own list, in the saved file and in every export.

## 0.8.0, 10 December 2026

- Docs work now. Make one from the Docs tile or a + menu. A centred column with a serif title and headings and sans body text; a new doc says "Title" and "Start typing".
- Type Markdown as you go: `# ` to `### ` for headings, `- `, `1. `, `[] ` and `> `, ` ``` ` for code and `---` for a divider. Return on an empty list item ends the list; Tab and ⇧Tab indent.
- "/" opens a menu at the caret that filters as you type ("/callout" then Return): headings, table, dropdown, lists, callout, checklist, code block, date, divider, footnote, image or video, quote, table of contents, toggle list, alignment and indent.
- Select words for a bar above them: the text style with its menu (Styles: Body and Heading 1 to 3 with ⌥⌘0 to ⌥⌘3, and Font styles for the doc's heading and body fonts; Custom: a font and a size), bold, italic, underline, strikethrough, inline code, text colour, highlight, lists, line spacing, alignment, link (⌘K) and comment.
- The bottom bar inserts a table, an image or a video, a list, a code block, a divider, a table of contents, a dropdown, a date or a footnote. "…" counts the words and characters in the tab. Ask agent starts a chat message about the doc or the selected words.
- A handle beside each block drags it to a new place, or opens its menu: Comment, Turn into, Duplicate, Delete, and for a table its width, borders, header row, rows and columns. Headings fold their section and copy a link to themselves. Undo and redo with ⌘Z and ⇧⌘Z. Copy gives rich text and Markdown; paste takes either, and HTML from web pages.
- Your agent edits the same tab while you type. The page saves a moment after you stop; when the agent wrote in between, your changed blocks go onto its text, and a block you both changed is kept twice and flagged. 300 blocks type without lag.
- Tabs: the outline button lists every tab with its headings, makes a new tab, renames and deletes one, and "Show on page" pins the outline on the left. The mark at the left edge shows it on hover.
- Comments on words: the comment button marks the words and opens a card in the margin with "Send to agent" ticked. The agent gets the tab, the words, a little text around them and the heading above; its reply and resolve show at once. The comments button shows all comments or hides them in the margin.
- Version history: one version per author per minute, newest first, with "Current", who and when. Open one to see it read-only with what changed marked, and Restore it, which makes a new version. Files lists the doc's pictures and videos.
- Suggesting: Editing ▾ switches to Suggesting, and what you type is outlined in green and what you delete struck through, each with a card (who, when, Add: or Delete:, ✓, ×, Reply). The agent's suggestions show the same way. They are kept beside the Markdown, never in it.
- Export to Word (a .docx we write ourselves), PDF (through the server's Chrome; without one the dialog says so), Markdown and HTML. ⌘F finds words in every tab. The title menu has Version history, Export, Copy link, Open chat, Edit, View, Rename, Duplicate, Details (Pin, Refresh) and Delete.
- Gallery cards of docs show the top of the first tab.
- For agents: `create_artifact {type: "doc"}`, `get_doc`, `write_doc`, `edit_doc` (`{find, replace}`, `{after_heading, insert}`, `{replace_section, markdown}`, `{append}`), `suggest_doc`, `list_versions` and `restore_version`; comments on a doc carry `anchor.quote` and `anchor.section`. The CLI has `oa doc`, `oa doc-write` and `oa doc-edit`. A new docs skill describes the format.

## 0.7.1, 10 December 2026

- Escape now leaves a table cell or any text you're typing in a board and keeps your words; ⌘Z takes them back.
- Double-click any table cell, empty or not, to type in it. The cell menu's Header row shows ✓ when the table has one, and switches it off and on.
- Pasting into a board keeps links and image addresses exactly as written. A duplicated board lands in free space instead of on top of the next one.

## 0.7.0, 10 December 2026

- Tables in a design. Pick Table (⇧T) and click inside a board: a 3 by 3 table goes into the board's file where you clicked, with a grey header row, and its first cell opens for typing. Tab and ⇧Tab go from cell to cell, and Tab past the last cell adds a row. The round + buttons add a column and a row, the handles select one, and the right-click menu inserts, moves and deletes rows and columns, switches the header row and deletes the table. Clicking outside a board says "Click inside an artboard to add a table."
- Right-click an element inside a board for cut, copy, copy link, paste, paste here, duplicate, lock, copy as PNG, SVG or HTML, copy and paste properties, group, ungroup, wrap in a flex or grid, scale, flip, swap fill and border, remove fill, bring to front, forward, backward, send to back and delete. Each has its shortcut. Copy and paste work between boards, as HTML. Copy as PNG uses the server's Chrome and says so when there is none.
- Move things inside a board. Drag an element to reorder it in a flex or grid parent (a blue line shows where it lands) or to move it where elements are placed absolutely. Corner and side handles resize to fixed pixels. Arrow keys move by 1 px or one place, ⇧ by 10. Edges and centres snap to the siblings, with thin guides. A drag is one undo step.
- A board's menu has Copy as PNG or HTML and Set as thumbnail: the gallery card then shows that board. A board that runs a script gets a ↻ button that runs it again.
- The title menu has View: the zoom with − and +, Fit artboards, 100%, Layout guides and Keyboard shortcuts. Details ▸ Hide comment pins hides the pins.
- Keyboard shortcuts (⌘/) lists the keys that work, with a switch to turn single-key shortcuts off in this browser. New keys: N and ⇧N or Page Down and Page Up for the next and previous board, ⇧2 to zoom to the selection, ⌘\ to hide the bars, ⌘↵ to play, Z held to zoom, Space held to pan, ⌥A, ⌥H, ⌥D, ⌥W, ⌥V and ⌥S to align, and for text ⇧⌘X, ⇧⌘U, ⇧⌘8, ⇧⌘7, ⇧⌘. and ⇧⌘,.
- Whiteboards get tables (Media ▸ Table, or `{type: "table", rows}` from the agent): short words in rows and columns, the first row bold, cells you type in, cell colours, a heat map per column, and + for rows and columns.
- Whiteboards get video: Media ▸ Video, or drop a file. It is kept with the artifact's assets, shows a poster and plays in place.
- Whiteboards get queue and person shapes, and bulleted lists, numbered lists and links for stickies, shapes and text.
- A shared timer on whiteboards: the clock in the page bar opens a card with start, pause, reset, a minute more or less and a bar for the time left. The server keeps it, so everyone on the board sees the same countdown, and it survives a reload. The clock turns blue while it runs.
- Find (⌘F) looks on every page, says which page a match is on and goes there.
- The element bar on a read-only canvas shows the style buttons switched off, instead of a message on each click.
- When a tweak changes, boards drop their old pictures and show the new background straight away.
- Undo keeps its last 100 steps over a reload in the same tab, and drops them if the file changed meanwhile.

## 0.6.0, 9 December 2026

- You can edit inside a board now. Double-click an element for a blue outline with handles and a bar above it: text style, bold, italic, underline, colour, list, alignment, link, lock, comment and the side panel. Double-click again or press Return to type in it. A click picks another element of the same board; Escape goes to the parent, then out of the board.
- The sliders button in the bar under the title opens the side panel. Properties lists the layers of the page (titles, notes, boards and, inside a board, its elements by role: Heading, Text, Button, Image, Row, Column, Frame, List, Link, Input, with their words), opened to what you selected. Below come alignment and the Text, Size, Layout, Appearance and Link sections. On a whiteboard it lists the page's items.
- Code shows the element's words and its CSS. Edit them and they apply when you leave the field or press ⌘Enter. "From <div>" shows what it gets from the elements around it.
- Every change is written into the board's `.dc.html`, with the rest of the file left as it was. If your agent rewrites the board while you have an element selected, the selection follows the element, and a change you make lands on the new file. ⌘Z and ⇧⌘Z undo and redo these changes too.
- A read-only canvas shows what an element is made of and offers "Duplicate to edit". An element a script made says so and offers "Ask agent".
- A comment on an element tells your agent which element it is, as in `Heading "Welcome"`.
- Tweaks: your agent can add controls to a design (a colour, a number, a choice, a switch, a text) that change every board at once. They're in the Tweaks tab; your values are kept in `project/tweaks.json`, and Reset goes back to the agent's.
- Find with ⌘F: words in a design's titles, notes and boards, or in a whiteboard's items. Return and Shift-Return step through them.
- Export from the title menu or Share: the selected board or the whole page as PNG, and the board's HTML file. The download button on a board's name exports that board. The PNG is taken by Google Chrome or Chromium on the computer that runs Open Artifacts, at 2x when it stays within 8000 px; without one, the menu says so. Whiteboard pages export the same way.
- Share shows the link with Copy link, says that anyone who can reach this server can open it, and whether that is only this computer or the address in `OA_PUBLIC_URL`.
- The title menu says when the artifact was last updated and has Edit (Undo, Redo, Find) and Export.
- Whiteboards: connectors that would cross an item go round it, back edges in a flow run below or above the row, and two connectors between the same items take different sides.
- For agents: `get_tweaks` and `set_tweaks` in the MCP server, and `anchor.element` on comments. The design skill says how to write boards people can edit and how tweaks work.
- Steadier: the MCP server waits longer for a server that is starting, a second server on the same data folder stops with a clear message, and the page no longer stalls when you open many artifacts in a row.

## 0.5.0, 9 December 2026

- Whiteboards work now. A white board with a faint grid, pages, and a bar at the bottom: Select (V), Hand (H), Text (T), Section (F), Sticky (S), Draw (P), Shapes (R, the last one used stays on the button), Connector (L), Stickers, Picture and Ask agent.
- A sticky is 180 square, in a soft colour, a little tilted, with your name at the bottom; start typing right after you place it. Shapes come in nine outlines and hold centred text. A section is a frame with a title above it: what you drop in it moves with it.
- Select a sticky, shape, text or section and drag the dot on one of its sides to draw a connector. Let go on another item to join them, or on empty board for a box of the same kind: click it or press Return. Connectors take elbow routes with rounded corners, follow their items, and can be straight, dashed, coloured, labelled and re-attached by their ends.
- Draw with a pen, a marker or a highlighter in five inks; the eraser takes whole strokes. Stickers are our own drawings, 24 of them with search, including a vote dot with your initial. Pick, drop or paste pictures.
- Select, Shift-click and drag an area; move, resize, nudge, duplicate, copy and paste (between whiteboards too), group with ⌘G, lock with ⇧⌘L, undo and redo your own edits. Stickies stay square when you resize them; Shift keeps a shape's proportions. The bar above a selection and the right-click menu hold the rest, including Copy link to item, Tidy up and Connect to.
- Comments on a whiteboard can sit on an item and move with it. The agent gets what the item is, its words and its section.
- For agents: `get_whiteboard`, `add_items`, `update_items`, `remove_items`, `connect` and `whiteboard_ops` in the MCP server, and the page tools work on whiteboards too. `add_items` places items you leave without x, y next to what is there, in a row, a column, a grid or as a flow chart along their connectors. Agent-made stickies carry the agent's name. In the CLI: `oa board` and `oa board-ops`. A new whiteboard skill describes it all.
- With 500 items on a page, panning and zooming hold 60 frames a second. Add `?perf` to the link to see the count.
- Fixed: a queued thread's reply box said "Send 2 to agent" when only that thread was queued. Fixed: with Chat open, the Chat button's tooltip showed as a dark bar under the top bar.
- Not built yet on whiteboards: tables, a shared timer, find, PNG export, video, and pages inside pages.

## 0.4.0, 9 December 2026

- You can pin comments now. Press C or the bubble in the bar under the title, then click a board, a sticky, a shape or empty canvas. A pin on a board or a note moves with it. The comment button above a selected sticky or shape starts one on it.
- Comments reach your agent. Tick "Queue for agent" on the ones you want sent; with some queued, the box reads "Send N to agent" and sends them all with the one you're writing. "Send to agent" on a thread sends just that one.
- Your agent answers in the thread, and you see the answer and the change arrive. A thread says "Sent to agent · waiting" until then. The agent can resolve the threads you sent it, and only those.
- A thread has replies, edit and delete for your own messages, resolve and reopen, and a link to the comment. Resolved threads leave the canvas.
- "All comments" (the ▾ next to the bubble) lists every comment by page, with Resolve all and a filter for open, resolved and sent to agent. Click one to go to it.
- Chat opens a panel beside the artifact for messages to and from your agent. "Ask agent" in the bottom bar starts a message about what you selected. When no agent has listened for two minutes, the panel says so.
- Comments and chat work on read-only canvases and on whiteboards too.
- For agents: `wait_for_comments`, `list_comments`, `reply_to_comment` and `resolve_comment` in the MCP server, and `oa wait`, `oa comments`, `oa reply` and `oa resolve` in the CLI. The comments skill describes the loop.
- A design zoomed out to fit shows its screens in miniature again. With Google Chrome or Chromium installed, the server takes a thumbnail of each board in the background and keeps it until the board changes. Without one, the boards in view load live a few at a time once you stop moving.
- The pen draws a thin 2 px line in the ink colour. The colour and weight pickers still change it.
- Known issue: a page opened against a server older than 0.4.0 shows no comments; restart the server after updating.

## 0.3.0, 9 December 2026

- You can edit a design by hand now. The bar at the bottom has Select, Hand, Text, Artboard, Sticky, Pen and a Shape button for rectangles, ellipses, lines and arrows. Keys: V, H, T, A, S, P, R, O, L and Shift+L. After you place one thing the tool goes back to Select; double-click a tool to keep it.
- Click to select, Shift-click to add, drag on empty canvas to select an area. Drag to move, pull the handles to resize, arrow keys to nudge, Delete to remove. Hold Space to pan with any tool.
- A small bar above what you select sets text size, bold, italic, text colour, sticky colour, fill, border, line colour and weight, and locks it in place.
- Double-click a sticky or a text to type in it. Lines that start with "- " become bullets in a sticky.
- Right-click a board or its name for Copy, Copy link, Paste, Duplicate, Lock, Move to page, Rename, Play on canvas, Open full window and Delete. Notes have their own menu with Bring to front and Send to back. Copy and paste work between designs, boards included.
- ⌘Z and ⇧⌘Z undo and redo your own edits. Your agent's edits stay put.
- The page picker can add, rename and delete pages. Deleting a page that holds things asks first.
- You and your agent can edit at the same time: each edit goes to the server as a small change, so neither overwrites the other.
- Big designs are quicker. Only the boards in and near the view are live, and boards too small to see show as plain boxes in their own colour. Add `?perf` to a link to see the frame rate.
- Pulled canvases stay read-only: the drawing tools say so, and you can still select, copy and open boards.
- Known issue: "Ask agent" and comments come in the next cycle, and a board's contents can't be edited by hand yet.

## 0.2.0, 9 December 2026

- There's a home page now: every artifact in one gallery, with search, a type filter, grid or list, and pinned and recent ones in the sidebar.
- You can make a design or a whiteboard from the tiles or the + menu, and rename, duplicate, pin or delete any artifact. Deleted ones go to a trash folder, not away.
- A design opens in its own page with a top bar and a page bar, in a blue and purple theme that follows your light or dark setting.
- Hook it up to your agent: Open Artifacts is a Claude Code plugin and an MCP connector for any MCP client. The agent makes artifacts, boards, stickies and pages, and you see each change the moment it lands.
- Canvases pulled from Claude Design open read-only. Duplicate one to get a copy you can change.
- Known issue: whiteboards are empty boards for now, and nothing on a design can be edited by hand yet. Both come in the next cycles.
