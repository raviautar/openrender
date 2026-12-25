# Changelog

## Unreleased

### Sheets

- A sheet stands there half a second sooner on a phone with a slow line (3.5 s where it was 4.0): the functions few sheets use come right after the first picture, and before it only in a sheet that uses one.
- In a list of 40,000 rows, a formula on every row that asks for two things at once is there in seconds: a lookup by customer and day (MATCH or XLOOKUP by conditions, or by columns joined with &), FILTER, the sum of the last seven days, the place in an order by SUMPRODUCT, SUM of an IF, a search with * or ? in the middle of a word. Such a column took from one minute to half an hour.
- A running total up to a date on every row of 40,000, by SUMIFS, SUMIF or SUMPRODUCT, for one customer or kind too, is there in about a second. It took most of a minute, and so did a place in an order within a group. A search with * in the middle of a word takes three seconds where it took seventeen.

### The hosted site

- An agent reads a design, a whiteboard or a deck with many versions sooner. Every old version was loaded first, only to count them; for a big one that was several megabytes each time.
- Your agent sees sooner what you have selected in a render with many versions; every old version was loaded first there too, and once more at the first thing you picked on a page.
- Your agent no longer loses which artboards you have in view on a design; "make this one blue" could leave it asking which one you mean.
- A dashboard with many versions shows its numbers sooner when it is opened; every old version was loaded first, and twice.
- Your renders by keyboard: after Return or Esc in Rename the arrows go on from that render; they did nothing there. From a render's ··· button they go to the next one's, and from its box to the next box. Press somewhere else while you rename, the search field for instance, and you go on there. A link dropped on the page says to copy and paste it.
- In a long Trash, what you just did and its Undo stay in sight. They stood at the top of the page, so the few seconds to undo Delete for good went by unseen further down.
- Search on a phone's keyboard, in Your renders and in the Trash, puts the keyboard away, so you see what was found.
- New design, New doc and the others on Your renders keep the page when you have no connection, and say so. They led to the browser's own error page.
- A new render you ask for again because the first answer got lost is the one that was made, not a second one.

### Docs

- Words you typed without a connection are there once when it is back, also when the doc was open in two windows. They could stand there twice, and an agent's words beside them too.
- A tab you delete right after picking another one stays when your agent wrote in it in that moment, and so do words of yours in it that weren't saved yet. They went with it.
- Two people, or you and your agent, in one line at the same moment: both changes go in where it is certain what each meant. One rewrites a word and the other splits the line there, takes out the words beside it, or takes out the same word: before, the whole line stood there twice. Where both wrote in the same place, both versions stay, with the note that says so. The same holds for words on a slide or an artboard and for slide notes.
- A line one of you splits while the other writes in it or moves something beside it keeps its two halves in order, and leaves no empty line or stray space behind.
- Put this back, as in sheets: in an older version, one part of it (a table, a list, a paragraph, a picture) back where it stood, the rest as it is now, one Undo. Your agent does the same with one call (restore_version with part).
- A doc's Word file dropped on Your renders goes back onto that doc, its changes waiting as suggestions, as a sheet's Excel and a deck's PowerPoint do; the line says which doc, and Open as a new one instead makes a doc of its own and takes those suggestions off the old one. A doc in the Trash gets a new one.

### Dashboards

- You and somebody else add a word at the same place in the same moment, and one starts with the letters of the other (car, carpet): you are asked which stays. The shorter one went without a word.
- ⌘Z pressed right after ⇧⌘Z, just as the dashboard is drawn again, counts. It sometimes did nothing.

### Designs

- Hold Space, take the hand tool or press the middle button, and a drag moves you about wherever it begins, on whiteboards too. Begun on a comment it moved the comment, and after a click on a button Space did nothing, so the drag moved an artboard.
- A thin box with no fill drawn round some artboards leaves them to you: you click, box-select, edit and comment on the artboards in it, and pick the box by its line. It took every press inside it, so a drag in an artboard moved the whole box.
- A box you draw round artboards lies behind them, and Send to back puts a shape or a picture there; a filled one covered the artboards. Bring to front takes it out again.
- Hold what you drag at the edge of the window and the view moves on with it: artboards, shapes, a selection box, a comment, and the things on a whiteboard. A scroll on the way keeps it under the pointer.
- Zoomed out on a big design or whiteboard, comments that would lie on each other are one mark with their number; press it to zoom in on them. Hide comments, in the menu beside Comment or with ⇧⌥⌘M, puts them out of the way, on slides too, until you show them again or take the Comment tool.
- An artboard or a note you drag snaps to the edges and centres of the ones near it, and an artboard to the same gap as its neighbours have, with red lines that show it. Hold ⌘ (Ctrl) to place it freely.
- On a phone, a comment, an artboard's name or a sticky you hold and then drag moves every time. On a big design that was still drawing, the canvas could move instead, or a menu opened.
- A copy you drag out with Option lies where you let it go and the canvas stays. It jumped to put the copy in the middle when part of it was out of sight.

## 0.18.0, 25 December 2026

### In every render

- What an agent makes shows its title and a line on what it will show from the first second, dashboards, design systems and web pages too, in place of "No data yet" or an empty page.
- Your agent's closing message is short: the link, and what you have to check first. After a small change it is two lines on what is different, without the same questions again.
- What your agent makes takes its colours and the way it is drawn from the subject. Much of it came out deep green, with a flat drawing under the heading, and fewer pages now stand on a pale grey ground.
- The heading of what your agent makes is the answer: "Under twelve? Take the short course" in place of "Which course is for you?", with the chart under it showing the number the heading names. A page says each thing once; the date, the price and the promise came back in a strip of facts and at the end. People are shown by their things or as one simple figure, and it offers a file for others once, not after every change.
- A price page your agent makes shows everything there is to choose at once, on a phone too, each with its price; the small and the medium dog were behind a tap.
- Ask your agent for a logo and the idea sits in the name itself: one letter that is what you do (the i of a driving school as a learner in a belt), made from the typeface's own outline, in place of a bold word with a coloured full stop.
- Forms your agent makes for a pen have boxes to tick of 5 mm and room to sign in; the boxes were 3 mm. On its slides the words that explain the picture can be read from the last row.
- Ask your agent what changed since yesterday and it says what looks different: "the buttons on 14 screens went from round to square". It said it couldn't tell, and missed a change to a style the screens share.
- Ask your agent where a render is on your computer and it tells you the folder; it didn't know, and made a copy nobody asked for. ··· > Details > Storage copies the folder's path, and `openrender show` prints it. Only on the computer OpenRender runs on.
- Search finds a render by what your agent said it is about when it made it: "allotment" finds "De Groene Hoek: the club app", though the word stands nowhere on it. A month or a day that only stands in the words of a render (April in a list of costs) no longer has it said that it was made, changed or opened then.
- When the line drops or OpenRender doesn't answer, what you do waits and goes in by itself once it is back, and the page says so meanwhile: words typed in a design or on a slide a few seconds after, a picture where you put it, a new title at your next visit too. The words waited until the page was opened again, and a picture was refused or hung without a word. When somebody gave the render another title meanwhile, yours is offered.
- A page that opens while the line drops stays and opens once it is back; one that had just opened could load itself again under what you were typing, or end on the browser's error page. A menu that can't be loaded without a line says that you're offline, and opens once you're back; it told you to reload the page. The version history says that it can't be read, not that there are no versions.
- While a design system's changes can't be saved the page keeps saying so, and says when they are in. A dashboard no longer says "Saved" for an edit it gave up, and tries as long as the server is away. A doc says that OpenRender can't be reached, not "signal timed out".
- A message at the bottom (“Deleted 3 things. Undo”) no longer lies on what you press or type: it stands above a sheet’s tools, an animation’s bar and a deck’s notes, and goes to the top while you write where it would be. The line over a slide about a PowerPoint that came back keeps off the tool bar of the words you picked.
- When you type in a heading or a text of a design or a slide and somebody else, or your agent, changes the same words before you are done, both changes are in it afterwards. Where they don't fit together, yours are on an artboard or a slide beside it. Your words were lost, with a short note that the element wasn't there any more.
- In the table of a chart in a doc or on a slide, a click or a tap on a cell picks what it holds, and what you type takes its place; 7 typed on 21 made 721, and a new chart kept its sample names in yours ("BeansA"). A second one puts the caret in it. On a phone the buttons of a slide's chart editor hold their words, which stuck out.
- An export of a doc from Share, and a dashboard as HTML, say what came down once it is there, as every other export does.
- On a phone, ··· opens at the first press while the keyboard is up, where that press only closed the keyboard; the buttons of a comment (Resolve, ··· and Close) are as big as a thumb; and the name of the agent at work stays inside its place at the top, where a long one ran over the comment button.

### Whiteboards

- A click or a tap on the dot at a box's side offers the next box there, joined by an arrow; a second one makes it, ready to type in. Only dragging the dot did something.
- A board for a retro or a workshop comes ready to work on: the question on top, what you told as stickies, blank stickies to write on, votes laid out.
- With the arrow or another tool in hand, the bar of what you picked before is out of the way. On a phone it lay over the next note, and no arrow could start there.
- A picture you add puts the pen away, so dragging it moves it; the pen drew a line across it. It is no wider than what you see of the board, a video too, so on a phone all of it shows; it ran off the right side.
- The words on an arrow are about as large as the words it joins.
- When Undo can't take something back because an agent or somebody else changed it a moment before, the board says so. It just came back.
- A column or row you add to a table is on the board once. When the board was read again in the same moment it could show twice, until the next change.

### Design systems

- Ask your agent for a brand kit or a house style and it makes a design system, with its page open in a few seconds, and draws the shirts, the van and the sign with it. It sometimes made a loose design, which nothing made later could use.
- A name in a logo your agent makes is drawn in its real typeface, from Google Fonts or the kit's own .ttf or .woff, so it looks the same in a picture, in print and on a sign. Only the typeface's name is asked of Google Fonts, never your words.
- A colour, type style or font family takes a name as you type it: "Moss green" becomes Moss-green. It was refused.
- On a phone a colour has its name and buttons on one line and its values under them; a name was cut after seven letters, and the second theme was out of sight. The window for a type style fits the screen.
- The contrast shown by a colour counts only the grounds it is said to carry words on, not those it says never to use.
- ⌘Z pressed right after a file, a component or a set is deleted or added takes that back. Until it was saved, it took back the change before.
- The same design system open in two tabs without a line, and both closed: what was changed in each is saved at the next visit. The second one's changes took the place of the first's.
- A colour, size or part you added stays there once when the answer to its save got lost on the way. It could say that the name was used already, and that your change wasn't saved.

### The hosted site

- Connect your agent says when your agent has come in, with something to ask it first right there, and what to do when a line doesn't work; Cursor is named, and where each agent keeps its file. A chat on a render says when no agent is connected to your account yet, with the way to connect one; it said it was waiting for one.
- An empty Your renders starts with connecting your agent, and takes a file you drop on it or choose. It only said to drop one, which a phone can't.
- Share starts with Export, its choices open, since a link opens a render only for you; the link is below it.
- A new sheet takes the name of the file you bring into it, and a new deck its first heading, as on your computer.
- A render opens about a second sooner on a slow phone, sheets and slides most of all. Menus, side panels and the like come right after: one you press before it is there opens as soon as it is, and when the connection drops the page says so and offers to try again.
- A dashboard you only open stays where it is in Your renders, with its date and the agent's name. It said it was edited just now and went to the top, each time.
- Search finds a render by the colours it shows ("blue", "plum"), as it does on your computer. A render gets its colours the next time it is saved.
- The Trash on a phone shows the day each render is gone for good (it was cut off) and the box to pick it with.
- What you copied in a render (a slide, boards, an element, its look) goes from the browser when you sign out, or when someone else signs in on it, so the next person can't paste it. The sign-in method you used last stays.
- An agent that can't run commands tells you where to drop a file from your computer. One whose connection breaks in the middle of a call can send the same call again: what it did is there once, and the answer says it was done already.
- A page whose connection died without a word (another network, a hotel's router) hears again within seconds of what somebody else changed; it could take minutes. A render opened in the minutes the site gets a new version opens by itself; its page could stay empty until it was reloaded, and so could a dashboard's picture in Your renders.
- A dashboard that reads from web addresses loads them side by side, three at a time, and typing or arranging in it no longer waits for a slow one. They came one after the other: five slow addresses took five times as long.
- Some pages and texts no longer hold the server for everybody on it. An artboard cut off in the wrong place (a tag or a style that is never closed), or a page that shows one picture thousands of times, took from 6 seconds to minutes when its changes were listed, searched or exported; a long run of one sign (spaces or tabs pasted from a file, a line of dots) in a doc, whiteboard, sheet, CSV or design tokens file up to 40 seconds. Each is about a second now, or less.

### Docs

- On a phone, the bar at the bottom makes a line a heading (with the lists), and a table, a picture or a divider goes under the line you tapped; it cut that line in two. Deleting a line, a table or a picture says so, with an Undo beside it.
- You can go on writing while a picture is still being added: your words stay in one piece and the picture goes where you put it. Before, the caret jumped to the picture and the rest of the sentence went under it.
- Pasted from a web page, Word or Google Docs, words keep a colour or a highlight somebody chose; the page's own black, grey, white, link blue, and the one colour a whole page is written in, stay out.
- A long paragraph pasted over a long list, or a list joined into one line, comes in at once also where somebody else has the doc open or commented on it (3,000 lines took 18 seconds), and an agent's rewrite of such a doc is shown and undone at once.
- An agent's suggestion stays on its own line, whatever you do to the lines round it: words changed, lines put in, taken out, moved or swapped, a whole section moved, an earlier version restored, or the doc's file changed outside OpenRender. When it can't be told any more which line that is, the suggestion waits and says so. It could go into another line that read much the same.
- An agent's edit by a heading that is there more than once is refused, with names that tell them apart ("Leiden > Costs"). It changed the first one without a word. On the hosted site, an agent that replaces a section is told which lines somebody else wrote there went with it, and how to bring them back.
- A doc's page reloaded while a save was on its way no longer brings words back twice, or says that both of you changed them, when that save lands after all.
- A Word file that comes back finds its lines better. Each paragraph goes out with its own id, so a change to one of two lines that read the same goes to its own line; where the id and the words point at different lines, it waits. When a line was taken out and the one beside it reworded, and you changed one of the two meanwhile, both wait for your look; your words could end up in the other line.
- Tabs in a Word file stay tabs, in the doc, on paper and back out to Word, so opening hours and other columns made with tabs line up; a tab put in or taken out in a file that comes back is a change. They came in as spaces.
- A Word file's contents list has its page numbers at once (about where Word puts them; Word puts in its own when it updates the file). It had none until then.
- A column left empty in a doc's table, for names or notes to be filled in, has room for them, in Word too; it was as narrow as its heading. Figures and short words stay whole when a phone is turned or a window made narrow; they broke in two ("12, 960") until a reload. Words an agent holds together with a hard space don't break inside.
- The line that says a tab was deleted goes once ⌘Z has brought the tab back. It stayed, with an Undo that did nothing.
- An equation with a full stop or dots in it (x = 1. or 1, 2, ..., n) is drawn, and its doc exports to Word and HTML again. One with one } too many inside a matrix, cases or aligned lines shows as typed, in red, with what isn't understood; it stopped the page, and the server on an export. One that couldn't be drawn because the line was down, or a diagram, is drawn when it is back.
- The find box in a doc says "Find in the doc" (it said "Find on every page").

### Designs

- On a phone, a double tap on an artboard's words brings the keyboard, one tap when they are picked already, and a tap in them moves the caret; so do the text tool and an empty design's first artboard, where what you type replaces its heading. The words looked open for typing and no keyboard came. Deleting something says so, with an Undo.
- On a phone or a tablet, an artboard's own buttons (···, open full window) can be pressed again. The artboard's name lay over them.
- A button, a card and whatever else has a fill shows it in its bar, to change with one press; the bar had only the colour of the words. On a phone the colours to choose from no longer run off the screen.
- An artboard's background is in its properties (··· > Size and background…), and Text size has − and + beside the sizes. With the text or a drawing tool in hand, no bar lies over the place you press.
- A picture added with nothing selected goes on the artboard when it is the only one in view, as on a phone, and so into its PNG and PDF. It went under the artboard.
- Export of a design whose page has one artboard gives that artboard as a PNG or an HTML file without selecting it first; the two rows were grey.
- The artboard tool pressed on an artboard puts the new one beside it, as large, and brings it into view. It lay over the one there, which on a phone is all there is to press.
- Ask for the journeys of an app and its screens stand on the canvas by name before they are drawn, so you can say what is missing. A screen that is merged or moved to another page leaves no hole in its row.
- A new design your agent has just drawn fills the screens in view first, on the hosted site eight at a time: with fifteen screens in a row the last one in view was white for 3 to 4 seconds and is there after about 2.
- An agent can name an artboard as you would a screen ("Wrong code"): the name stays its title, and links to it work. A space in a name refused every screen sent with it.
- A comment on a screen that went to another page is listed there, not on the page it was made on.
- Words on an artboard can be edited when the line has dropped, once that artboard was selected. It said only that OpenRender couldn't be reached.
- An artboard you changed on a slow or broken line doesn't load again once the change is saved.
- Words typed in an artboard are kept in more places: right after a double-click while it is still loading, while it still shows its picture, and while a new version of it is on its way because an agent had just changed it. They went nowhere, or went with the old one. An artboard that finds no connection says so and comes by itself once there is one; it stayed empty.

### Slides

- Before a deck goes out (PDF, PowerPoint, a picture, Present), numbers and charts older than their sheet are said, with Take them, then go on, Go on as it is, or Cancel; nothing changes unless you press it.
- Speaker notes a colleague changed in the PowerPoint come back as a change on their slide, with Take it and Keep mine as for the words; until now that change was lost without a word.
- On a phone, one tap on a new slide's title brings the keyboard, and so do a text box and a table you add; they looked ready to type and nothing came. Text size, colour and alignment have "All 4 lines" for a list, so its points change together.
- On a phone the ··· menu of a deck says “Look and properties” where its colours, font, size and layouts are, and a whiteboard's says “Layers”; both said “Properties”. A slide's own menu says Move left and Move right, as the slides stand there.
- A new table's empty rows are as high as filled ones, so it no longer grows over what stands under it, a second table for instance. A column you give no name shows none when you present; it said “Column”.
- A PowerPoint you bring in keeps its own masters, layouts and theme: it goes out on them again, a new slide can be made on any of its layouts by name (Section Header, Comparison), and such a slide gets that layout's background, footer and bullets.
- A chart's legend can stand at the right, top or left, as in PowerPoint and Excel, and comes in and goes out where it was. Bars across go out in PowerPoint's own order, so they read the same way round there.
- A chart with a few bars draws them narrower, and a target an agent marks as a line stays a line over the bars. Looking at a slide says when a few bars have no numbers on them, or a target is one more bar.
- In the presenter window a pen draws on the room's screen too, and E wipes both. The phone remote says the next slide's title.
- You can type on while words you wrote without a connection are being saved. That could close the text under your hands, and the next letter replaced all of it.
- Undo after adding or duplicating a slide no longer says that the slide was deleted somewhere else.
- Changes to a deck that couldn't be saved on your last visit and go in a little after you open it again are on the page as they were saved. Notes or the order of slides could stay as they were until the next change.
- A slide opened without a connection says so and comes by itself once there is one; the browser's own error page stayed in its place.
- Find and Replace in a deck read every slide's words in one request: on the site, where each request waits for the one before, a deck of 120 took seven seconds when the server was busy.

### Sheets

- Return after a tab's new name no longer empties the cell you had picked: the line it types went into that cell and took the place of what was there. The same after a filter or a chart asked for in words.

#### Next month's rows

- Next month's file for a list you have: paste it under the list, over it, or drop the file on the sheet, and it asks once before it adds. Each column goes under its own name, also when one is new, renamed or stands elsewhere; rows that are in the list already, or on last month's tab, aren't added again; a row that now says something else, a customer written a little differently, and an order in your list that the new export no longer has are shown to you. Totals, pivots, charts, colour rules and dashboards take the new rows in, the message says which rows they are and how many your filter hides, and one Undo takes all of it back. The rows went in as they came, with their names once more in the middle and the values a column off, or into a sheet of their own, and the totals stayed last month's without a word.
- Your agent does the same with a CSV or an Excel file you give it. It could only bring an Excel file in as new tabs.
- A dropped file goes to the list on the tab you have open first, also when you emptied it. It was offered to the first tab's list.
- New rows pasted over a list's old ones: when there are more of them, it asks whether the Total stays under them, where it was written over without a word; when there are fewer, it says how many old rows are still under them, with a button that clears them. Rows without their names, a column off, are asked about first.
- A row you put in or type right under the names of a list is counted by every total over its range of rows, such as =SUM(B2:B9), and gets its own amount, as one in the middle does. On an invoice the total took it in and the VAT by rate gave a wrong amount or an error.
- A new row in a list with tick boxes or dropdowns has them too, put in between two others or typed under the last one, and it takes the look the rows above and under it share. Rows with nothing but empty tick boxes no longer count as rows of the list on a dashboard.
- A column for each month: one put in before the Total is counted by it, and by the average, the chart, the colours, a named range and other tabs that read the months, also when somebody else typed over the months in the same moment. They stopped at the month before. Typing Mar beside Feb takes the chart, the colours and the totals under the months along too. A line says what changed, with an Undo.
- A tab for each month: a copy of January's tab adds up its own cells. Its pivot table and its named ranges went on reading January, without a word. A list you empty and fill with more rows than it had is counted to its last row, and a line says which totals, with an Undo.
- A total written as =B2+B3+B4 counts a row or a column you put in between or right before it, as a SUM does. It left it out without a word. One right under the names only a SUM takes in. Delete one of its rows and it goes on without it; it read #REF!. A row dragged or cut into another part of the list is counted by that part's total, and no longer by the one it left.
- A list whose columns are months, years or week numbers (Jan 26, 2026, 1) keeps its names. A row typed under it counts in the totals, the colours and the other tabs, where only the chart took it in; sorting leaves the names on top, where they went in among the rows; and rows pasted with their names go in each under its own, where the years went in as a row and were added up.
- Drag the Total row to the top, right under the names, and what stands under the rows, an average say, doesn't count the total as one of them.
- A chart over a whole pivot table goes along with it: next month's new product is in the chart, where it drew the first rows only and others fell off the end. One made before says how many rows it leaves out, with a press to take them in. One made from a single cell of a pivot table is of the whole table, without its total.

#### On a phone

- Return goes on to the next cell with the keyboard up, so a whole column can be typed; it closed after every cell. The keys over the number pad (−, =, abc) work under a finger, which they didn't, and stay on the screen in the last column; new there are ↓ and Σ, the total of the numbers above. A deleted row or column says so, with an Undo.
- Find has a place of its own over the grid; it lay on the first rows, so in a small list the cell it found was under it. On a wide screen it steps aside from the cell. It finds what a pivot table shows as well.
- On a phone, the note a tap on a cell shows (what a total leaves out, what the cell was in an older version) goes at the next tap anywhere. It stayed over a panel or the list of versions opened after it.
- Held sideways, the cell you type in stays in sight above the keyboard.

#### On paper

- The PDF and the printout of a tab have its charts, where they stand on the grid, and no page ends in the middle of one. They were left out, and only "See what" said so.
- The PDF and the CSV of a tab with a pivot table, or a list a formula fills, have all of it. They stopped at the last cell somebody had typed beside it, so the last rows and the figures could be missing.
- A print area: only those cells are in the PDF and the print. Select them, then Print area in the title's menu.
- A PDF of a sheet keeps the line breaks in a cell, draws the lines you gave cells on all their sides, leaves out rows folded away in a group, and makes a number too long for its cell smaller instead of cutting it off.

#### From Excel and back

- An Excel file keeps what it used to lose, on the page, in the PDF and back in Excel: words in one cell in several styles (**Due:** in red, m², CO₂), a title centred across cells, shrink to fit, double and accounting underlines, the € of an accounting format at the left edge, pattern fills, slanted lines, justified and spread words, a character that fills the cell, and Excel’s own checkboxes; its indents, turned words (week headings that read upwards) and hidden gridlines; the colours of a table; and its typefaces.
- It prints as it did: the print area, the rows on every page, paper, margins, header and footer, and page breaks set by hand. The button of a group stands at its total, as in the file.
- In the menus for these: Indent, Turn text, Double, Double underline, Centre across cells, Shrink to fit, Accounting among the number formats, and Gridlines under View.
- A formula with a comment, a link or a list of choices on its cell comes in as a formula. It came in as its last number, without a word.
- A dropdown can take its options from cells, on another tab too: Dropdown, then Take them from cells (or Data validation, One of a list). It offers what stands there now. One from Excel keeps following its cells, with its message and what it refuses, and goes back so; it came in with that day's options as fixed words.
- Names go back to Excel, also one that belonged to one tab, and a filter by a condition goes as one. Files written by a program (Python's openpyxl) are no longer said to be protected when they aren't.
- A sheet with a number under a format that is for words alone ("Nr. "@, from an Excel file) is drawn again: the number shows as it is, as in Excel.
- A CSV with amounts as India writes them (12,34,567.50, ₹1,00,000, Rs. 950/-) comes in as numbers, shown the way the file writes them; they were left out of every sum. A range filled from a file on this computer reads it in the letters it was saved in (Excel’s plain CSV, Unicode text), so Zoë and Köln arrive whole.
- Import a file into an open sheet, and the message has an Undo (⌘Z too): its tabs go with their charts, rules and names, the empty tab it replaced comes back, and Redo brings the file in again. An agent’s undo of an import works too when the tabs read each other.

#### More

- "Walk me through this sheet": your agent shows a big sheet on the page step by step, with Back and Next. The cells a step is about are lit up, the ones you type in and where the figures come from each have a colour, a hidden tab is shown for its step, and nothing is written into the sheet. The tour stays in the chat (··· has it too), and its cells go along when rows move.
- In a Dutch, German or French sheet a formula from before this version that counts 1,21 as two numbers (=SUM(B1*1,21) adds 21) has a small ring; its card says what the cell would be with one number, and one press changes it, in the cell or on the whole tab. Nothing changes by itself.
- Pick an empty cell and ask for a chart: it is of the one list on the tab, and stands where you picked. It only said to select the numbers first.
- An option in a dropdown that is a number or a percentage goes in as one, so a column of them adds up. It went in as text, and a column that holds such texts goes on that way until it is emptied, so nothing in it is counted by half.
- A colour rule or a check that reads another tab follows it when rows go in there or the tab gets another name. A rule or a filter "over 8:00" no longer takes in a shift of exactly eight hours worked out over midnight.
- An agent's pivot table is no longer written over a cell that holds something; it could take the place of a column's name.
- Something you typed without a line, in a row that somebody deleted before you were back: the page now says it isn't saved, and where you had typed it, also when it opens while the server is away for a moment. Then it said nothing.
- Long sheets are quicker: one opens three times as fast the first time after the server starts; 20,000 rows of SUMPRODUCT, of XLOOKUP for the nearest value or of lookups with * are worked out in a second or three, where SUMPRODUCT took minutes; 300 rows pasted under 1,000 no longer stop the page for 6 seconds. What you type in the name box while one is still opening goes there; it went into A1.

### Dashboards

- A new dashboard starts from a file or a sheet without an agent: choose one and the page is there, with its totals and charts; a file becomes a sheet, and the page follows it. It said "No data yet", also after a file was added.
- The bar over a dashboard says how old its data is: “Updated yesterday” is when the sheet or the file behind it last changed, and pointing at it (··· > Refresh on a phone) gives that time and the last date in the data. It said “Updated now” each time it was opened, also over last month's figures. Print says it too.
- Press a number on a dashboard and it names the cells it comes from: which rows of which sheet, with “Show in the sheet”. It works on a page an agent wrote too; a number that isn’t tied to any data says so.
- A dashboard your agent makes is shorter and says each figure once: the sentence, the charts with the amounts on their bars, a table only of what you look up or act on, and at the end what is to be settled. It wears the business's own colours, on the page too, and is there to open before the sums are done.
- A chart you add can be shown as bars, columns, a line, an area or a pie from the menu of its card, as the message says; Show as was only on the chart inside the card. On a phone a chart of four months names all four, where it named every second one. Deleting a part says so once, with Undo.
- When two people add words at the same place of a text on a dashboard at the same time, both stay. The second one was asked whose to keep.
- Your agent hears when a chart it drew can’t be read on a phone, also when names in it run into each other ("AugSep").
- A dashboard made from a sheet starts with what asks for something, in plain words (10 of 222 orders are still to ship), reads months that stand side by side as months, averages a survey’s marks and the days a ticket took, and says how much was refunded or cancelled, with a click to leave it out. On a phone its cards stand two in a row and its table starts with the columns that matter.
- It goes by the time its list covers: a list with times in one month (orders by the minute) adds up by day, and one that starts in a single month goes over to months by itself once it has two, the last one with the day it runs to. It went on with a point for every day.
- It writes figures as the sheet does: €1.234,50 from a Dutch, German or French one, not €1,234.50 (its sentences are still English), and the numbers over a price's columns have their cents, 5.60 beside 6.15. Another currency that turns up in the list later has a total of its own, and the charts stay in the first, instead of adding them up.
- It reads a list more carefully. The last row is no longer taken for a total when only one of its columns happens to add up, with a click for the other reading when it may be one. A rate written as =C2/B2*100 is worked out from the totals, not as the average of the rows. The highest is named only when one row has it, and where spending is kept as amounts below zero the lowest is named ("The lowest is Rent, with -900").
- One made from a list of members leaves out who has left, when a column says so (Left, Status, Active), and says how many, with a click to count them too. A cancelled booking counts as a booking, with a click that leaves it out, and is no member who left.
- A dashboard made from a sheet with a column for each month says when the sheet has the next month, and Make it again puts it on the page: the same link, its colours kept, one Undo. It went on showing the months it was made with, under a total that counted the new one.
- Months side by side against a budget: behind a filter the budget is still that of every month there is, and whether it is for one month or for all of them is read again as months are filled in. The first gave a budget too low, the second one month's budget for a whole year.
- A dashboard on exactly a whole list (Sheet1!A1:H61) counts the rows added under it later. It stayed at the rows it was made with. One that reads only a part of a list says so under Sources, with a press to count the rest.
- While OpenRender can't be reached a dashboard keeps its numbers, says since when they are, and loads them again by itself when it's back. Loading again without a line put "error" in their place and said that nothing changed. Words typed on a dashboard without a line are saved at your next visit when the page was closed meanwhile; they were lost, though the page said they were kept.

### Code

- In the local app a web page (.html), a React component (.jsx, .tsx) and a Mermaid diagram come in as files: dropped on home, picked under New, or by your agent. What Claude's artifacts give as a download runs as it is. Files the page loads from beside it are named. On the hosted site, which keeps no web pages yet, it says what to do instead; it only said no.
- In the local app a tool server (MCP) that has an address can be added on a render's page: ··· > Details > What this render may do. It is kept once it answers, and a render still asks you before it uses it and before each tool. A tool server that is a program on your computer still goes in the file you write.
- An agent can take a web page out as `html`, as it asks for it; only `file` worked.
- 3D parts: ⌘Z pressed right after a size takes that size back. For a moment after each change it did nothing, or took back the change before.

### For developers

- `openrender list`, `show` and `kept` print times by your computer's clock; they were in UTC without saying so. `--json` still gives UTC.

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
- Sort moves only the rows of data, also in an export with an empty row in it and a total under it. Titles, names, totals and notes stay where they are, and a sort that would change a total isn't done and says why. Remove duplicates and Split into columns are in the same menu.
- Find and replace over this tab, all tabs or the selection. Rows and columns fold in groups and are dragged by their headers. Paste special, and the keys of Excel and Google Sheets, with F6 from the cells to the panel, the tools and the tabs.
- Charts: donut, bars with a line, waterfall, histogram and radar, the ten largest or smallest only, and a chart changed by saying it in its settings ("by month", "as a line"). Made from a list of orders, a chart shows the amount by month or by a column of few names.
- A range filled from a web address or a file (CSV, TSV or JSON), read again when you ask or by itself, every minute to every day, while the sheet is open (a file only where the browser can read it again). The same rows write nothing, and one Undo takes a reading back.
- After a file comes in, one line says what looks off (rows twice, amounts that are text, totals between the rows, stray spaces), each with one click to put it right and one Undo. A date like 03-04-2026 is read by its whole column, or you are asked. A time with a time zone (2026-01-31T23:30:00Z) is a date, and the line says which zone.
- An Excel file of your sheet that a colleague changed comes back onto the sheet it was sent from. A button says whose it is and what changed; take some cells, take all, or leave it. Each change lands on its own row, whatever either of you sorted or put in meanwhile, and what could go on two rows is a question. Their comments come along.
- More of Excel survives the trip: tables, filters, grouped rows, drop-downs, validation, colour rules with bars and icons, notes, tab colours and how it prints. What didn't come in is said.
- Sheets of 40,000 rows: sorting, typing, filling and inserting no longer stop the page. Thousands of rows pasted in one go take half a second. A CSV of up to a million cells comes in whole (500,000 on the hosted site).
- TODAY() is today for your agent, in a dashboard and in a file you download. A sheet has the time zone of the person who made it.
- Two currencies in one column are added up without a sign, 7 typed where the cells are percentages is 7%, `25:30` is a length of time and `(500)` a negative amount. ⌥= under a list that isn't filled in yet adds up all its rows.
- A few results follow Excel now and can differ from before: 0^0 and an XLOOKUP over ranges of different length are errors, SUMIFS over a deleted tab is #REF!, and a date written as text with a year from 30 to 49 is in the 1900s.
- Rows a filter hides are no longer deleted, cleared or formatted along with the ones around them.
- A comment can go on a range of cells. It follows them when rows are put in, moved or sorted.
- On a phone or an iPad: two fingers zoom the grid, Done on the keyboard saves the cell, and the formula bar stays above the keyboard. A tap on a cell shows its note, its link, or what its error means.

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
- Keys as in Google Docs and Word: ⇧⌘↑ and ↓ select to the start and the end, ⌘↩ breaks the page, ⌥⌘F puts a footnote, ⇧⌘V pastes the words exactly as written, and ⌘Z after a typed "1. " or "- " gives the marks back. "--", (c), 1/2 and -> become their signs. On a Mac, ⌃K, ⌃E, ⌃B and ⌃Y are the Mac's own text keys again.
- Find and replace with ⇧⌘H, with Match case and Whole words, headings 1 to 6, sections that fold, footnotes that lead back, a wide page, and `@` for a date, a tab or another render.
- Word files come in as docs: headings with their numbers, lists, tables, pictures, footnotes, equations, headers and footers, comments with their replies, and tracked changes as suggestions by who made them. They go back out the same way, on A4 or Letter, with page numbers, a table of contents, Word's own highlights and numbered captions. A Word file can also go into the open doc at the cursor.
- A Word file of your doc that a colleague changed comes back onto that doc: changes as suggestions, comments as comments, your words as they are until you accept. Changes made without tracking come too. What isn't certain waits apart, says why, and Accept all leaves it.
- Suggestions are smaller: one cell, one row, one paragraph at a time, by you, an agent or a Word file. One whose words you changed since isn't put in over yours.
- Version history compares any two versions. Each paragraph, list or table that isn't in today's doc, or was changed since, has Put back, and each paragraph of an agent's change has an Undo of its own.
- Two docs side by side, marked against each other, with Take this and Take out for a paragraph.
- A comment can go on a picture, a chart, a table's row or words in a cell. When an agent rewrites the words a comment is on, the comment goes onto the new ones.
- You and an agent in one doc: your caret stays in your own line, ⌘Z takes back only your own change, and two changes to one table lose no word. A deleted tab comes back with ⌘Z.
- Selected words can be dragged to another place, or copied there with Option held.
- A doc your agent made opens for reading, so a click on a link follows it. Press Edit to change it.
- Pasting from Word, Google Docs, a web page or a chat keeps bold and italic, lists, tables with merged cells, footnotes and equations. Plain text stays as it was written.
- A Markdown file opens as a doc and is written back the way it was. Docs go out as Word, PDF, HTML, Markdown and plain text. The PDF has a printed document's margins, the fonts of the page and a title over the contents and the notes.
- On a phone or a tablet, a tap on a picture opens its menu: describe it, its size, replace it, delete it.

### Slides

- A PowerPoint file comes in as a deck, with its layouts, pictures, tables, charts with their numbers (a doughnut and a radar too), sections and theme. One line says what differs. New slides use the file's own layouts and master.
- A deck goes out to PowerPoint with lists, charts, numbering, links and titles that stay editable. A long deck goes out about four times faster (120 slides: 7.6 s, now 1.7 s, on one laptop).
- A PowerPoint of your deck that a colleague changed comes back onto that deck. A line over the slide says what changed and how, with Take it, one Undo, or Keep mine. A change whose place isn't certain waits on the line and is never taken for you.
- Export, Web page (.html): the deck as one file that plays in any browser, offline too, without your notes and skipped slides.
- Charts by hand, from a small table you type or paste in. Charts and numbers can come from a sheet, follow their cells, and say when the sheet changed, with one press for all of them.
- One more layout, Big numbers. A slide with words can change its layout, and Look gives the whole deck its font, colours and background, with one Undo.
- Several slides picked in the strip move, copy and delete together. Find has Replace, in the words and in the notes. ⌘G groups, Tab moves a bullet in, ⌘K links.
- Presenting: your phone shows the notes, the time, and Back and Next (on the hosted site, or when your phone can reach your OpenRender). B makes the screen black and W white until you go on. Rehearse times each slide against the talk's length. A reload goes on at the same slide, and Copy link to present from here opens the show there. A film on a slide plays and pauses with a click, or by itself when its slide shows if it is set to, and stops when the slide goes.
- Presenting: D or the pen in the bar draws on the slide, E wipes it, Esc stops. When the connection goes in the middle of a talk, the show goes on with the slides it has loaded, up to twelve.
- A deck made from a doc says when the doc changed since, and takes in its new words slide by slide. It never writes over a slide you worked on.
- A comment pinned on a slide's words follows them.
- An older version names the slides that are new, gone, moved or changed, and on a slide which words and boxes.
- On a phone: typing brings the words up close, and the whole slide comes back when you are done.
- Long decks: a change no longer reads every slide again. On the hosted site, twenty slides moved in a deck of 120 are saved in about a second; it took seven.

### Designs

- Pictures dropped, pasted or picked go beside the artboards or into one.
- A design goes out as one HTML file that opens without a network, as PowerPoint with text you can edit, as a PDF with a page per artboard, as PNGs, or as a .zip that comes in again as the same design.
- Same on the other artboards: a header, a button or a tab bar changed on one artboard is changed on every artboard that has it, each keeping its own words, with one Undo. The ones it leaves alone say why.
- Arrows and lines hold on to what they point at and follow it. Rectangles and ellipses take a label. Size and position are fields you can type in, with the common screens a pick away.
- On a page of many artboards a small map stands in the corner, and every artboard still shows the start of its name.
- With nothing selected, the arrow keys move around the page. Pictures of the artboards come about three times sooner in the app on your computer.
- ⌘Z takes back only your own change. Words typed just before you close the page are saved.
- Artboards, slides and whiteboards can be used by keyboard, and tell a screen reader what is selected (not tried with one yet).
- A comment on words that stand on an artboard more than once (Book now on three cards) stays where you put it when those words change.

### Whiteboards

- Export has SVG and PDF beside PNG, with words you can select in both. What you selected can go out alone or be copied as a picture.
- Votes are counted: a total on each item with two stickers or more, and a list of everything voted on.
- Cells from a sheet or Excel paste as a table.
- On a phone a whiteboard opens with all of it in view, or on its first section when all of it would be too small to read.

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

- Search looks inside every render: words in docs, cells, slides, artboards, comments and chat. It takes a day ("yesterday", "last week", "3 weeks ago") and a name with a slip in it, and on your own computer a colour the render shows.
- Drop many files or a whole folder: Word, Excel, CSV, PowerPoint, Markdown, text, pictures and design .zips. One report says what came in and what didn't, and one Undo takes it all back.
- Pick several renders at once to move, archive or delete them. Filter by kind and by when they changed, and sort by last used, opened, edited or name.
- Folders and an archive, on your own computer. ⌘K jumps to a render, searches or makes one, from anywhere.
- Home says when a newer OpenRender is on your computer already but isn't the one running. It looks at your disk only.

### In every render

- See your agent at work: who is reading or writing, and where. When it is done a card says what it changed, with Undo, which keeps everything done since. The card folds into the top bar by itself.
- Ask agent on what you picked: words, cells, an element, a slide, a sticky, part of a chart or an animation. Your agent also reads what is picked, so "this" typed in a terminal lands there.
- Notify me when my agent is done, under Details. Off until you turn it on.
- An older version can be compared with the one before, with now or with any other, in docs, sheets and slides. A version of any kind can have a name ("Sent to Anna") and then stays when old ones are thinned.
- Turn into: a doc into slides, a whiteboard into a doc or slides, a sheet into a dashboard, a dashboard into a doc or slides, slides into a doc or a design. The original stays, and the new one says what it is based on. The arrow beside a title lists what was made from it, and what the same agent session made.
- A render can have an icon of its own, be installed as an app, and fill the screen (⇧⌘F).
- Send to agent is gone. Comments wait until you ask your agent to read them, and it answers in the thread and leaves it open for you to resolve.
- What you type while the server is away or the connection is down is kept in the browser and saved when it is back.
- A render and the home page open when Google's font server is slow or blocked: without its fonts after about two seconds, and with them when they come. They stayed closed until the fonts were there.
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
- `import_file` brings in PowerPoint, Word, Markdown, text, Excel, CSV, a design's .zip and Figma tokens, `export_artifact` saves one in any of its formats, `turn_into`, `search_artifacts`, `add_comment` and `restore_artifact` do what you do on the page.
- The descriptions of the tools take less of your agent's context, and every skill was rewritten.
- The plugin's hooks tell the OpenRender on your computer when you send your agent a message and when it stops, so its pages show it at work at once, and hand the agent the slide, or the page and artboard of a design, you have in view. Nothing you type is sent. `OPENRENDER_AT_WORK=off` turns them off.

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
