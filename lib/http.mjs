// OpenRender HTTP app: pages, artifact files, the JSON API and live events. No dependencies.
//
// Pages
//   /                              the home page (the gallery)
//   /trash                         the home page showing the trash
//   /a/<id>                        an artifact's page
//   /viewer/*                      the pages' own files
// Files
//   /a/<id>/files/<path>           an artifact's file; any support.js is the board shim (viewer/dc-shim.js)
//   /a/<id>?version=<v>            the page showing a version, read-only (designs, whiteboards, decks)
//   /a/<id>/v/<v>/files/<path>     a file as it was in version <v> (else the current one)
//   /c/<canvas>/<path>             a pulled canvas's file, as before
//   /_blob/<asset id>              an image a board names by its asset id
// API (JSON)
//   An agent's write (with x-openrender-session) that would take away what it hasn't seen is refused: 409, data {unseen:
//   [{part, now}], confirm}. ?confirm=<that> on the same write goes ahead. ?read= on a GET notes what it was shown (shownTo
//   below). replaced: [{part, was}] in an answer: what went all the same. The rule: lib/unseen.mjs. ?call=<id> on a write:
//   all writes with one id are one to undo.
//   GET    /api/artifacts                    the list, with a preview for designs
//   POST   /api/artifacts                    {type, title?, designSystem?}  designSystem: the one a design or a deck uses,
//                                            null for none; left out, the default (/api/defaults)
//   GET    /api/artifacts/<id>               one artifact
//   PATCH  /api/artifacts/<id>               {title?, icon?, pinned?, folder?, archived?, thumbnail?, designSystem?, systemLook?, as?, name?}  icon: an
//                                            emoji, a word for one, or null; folder: a folder's id or name, or null;
//                                            thumbnail: the board the gallery card shows;
//                                            systemLook: "now" for the look its design system gives now, null for the one it
//                                            had before looks were counted (lib/ds.mjs earlier)
//   DELETE /api/artifacts/<id>               moves it to the trash: {id, deleted, trashId}
//   GET    /api/trash                        what's in the trash, newest first: [{trashId, id, type, title, deletedAt, files?}]
//                                            files: how many it keeps (lib/runtime-files.mjs), which go with it for good
//   POST   /api/trash/<trashId>/restore      brings it back (under a new id if its own is taken); the artifact
//   DELETE /api/trash/<trashId>              deletes it for good
//   POST   /api/artifacts/<id>/duplicate     a copy, always editable; with files kept, files: {copied, left, error?}: the shared
//                                            ones come along, nobody's own do, and error says why none did
//   POST   /api/artifacts/<id>/opened        {viewer?, visitor?}  marks it opened now and counts one view (only the
//                                            page sends it; a visitor is a browser on the public address)
//   GET    /api/made?since=<iso>             what agents made since then (none without since): {now, made: [{id, type, title,
//                                            agent, session, createdAt, url}]}, oldest first; the page says so (viewer/tabs.js)
//   GET    /api/artifacts/<id>/together      the renders made in the same agent session, itself too: [{id, type, title, url}];
//                                            [] when there are no others, or no agent session made it
//   GET    /api/artifacts/<id>/deck/doc      a doc's deck: {changes: null | {doc, hash, changed, added, gone}}, what its doc
//                                            changed since it was made; POST {do: plan | done | no, hash?, pictures?}
//                                            the ops that take it in (the page applies them), then done, or no
//   GET    /api/artifacts/<id>/related       {from: {id, title, type, url} | null, made: [...], together: [...]}: what it was
//                                            made from (url null once that is gone), what was made from it (copies, turned
//                                            into another type), the others its agent session made; each {id, type, title, url}
//                                            (together's with createdAt too)
//                                            x-openrender-made-in on a request that makes a render names the agent session
//                                            it is made in, where x-openrender-session doesn't (the hosted site's tokens)
//   GET    /api/artifacts/<id>/activity      {viewers, views, days: [{date, views}] (the last 30), people: [{name, views, last}]}
//   GET    /api/artifacts/<id>/storage       {total, parts: [{label, bytes}], folder?}  what its folder holds on disk; folder: where that is, asked on this computer
//   GET    /api/artifacts/<id>/files         the artifact's files; ?pictures=1 says how wide and high the pictures are;
//                                            ?times=1: the artboards' files alone, each with when it was last written (at, ms) and a hash of what it holds
//   GET    /api/artifacts/<id>/files/<path>  a file
//   PUT    /api/artifacts/<id>/files/<path>  writes a file (the body, as is); {path, size, hash}. ?base=<hash> (or
//                                            If-Match) says what its writer last read of it (lib/base.mjs): 409 when it
//                                            changed since, nothing written. What OpenRender keeps itself (comments.json,
//                                            timer.json, artifact.json...) is refused (lib/owned.mjs)
//   DELETE /api/artifacts/<id>/files/<path>  removes a file (?base= too); a copy is kept
//   GET    /api/artifacts/<id>/files?kept=1  files replaced or deleted this way in the last 30 days: [{key, path, why, at,
//                                            size}]; POST /api/artifacts/<id>/files?restore=<key> puts one back
//   An op that replaces a file (board.html, slide.html) takes base too, a slide's notes notesBase, and a design
//   system's files bases: {path: hash}
//   GET    /api/artifacts/<id>/canvas        a design's canvas.json as {rev, seq, canvas}
//   GET    /api/artifacts/<id>/canvas/backgrounds   each board's background colour, read from its file
//   POST   /api/artifacts/<id>/canvas/ops    {ops, base?, client?}  edits, applied in order, all or none
//                                            (viewer/canvas-ops.js lists them); one changed event
//   GET    /api/artifacts/<id>/board         a whiteboard as {rev, seq, board} (a v1 file reads as v2)
//   A batch of ops may carry batch, an id of the sender's own: sent again with the same id (no answer came the first
//   time), it is answered {repeated: true, ...} and not applied twice. A page that is closing sends all it has left
//   as {batches: [{id, ops}], client?}. Designs, boards, decks and sheets take both.
//   POST   /api/artifacts/<id>/board/ops     {ops, base?, client?}  whiteboard edits, applied in order, all or
//                                            none (viewer/board-ops.js lists them); one changed event
//   GET    /api/artifacts/<id>/system           the design system a design, deck, doc, sheet, whiteboard or web page uses: {designSystem, before?, href, vars, fontFaces?, kit?, sheet?}
//                                            (href: its tokens.css; vars: a deck's mapped ground, ink, accent...;
//                                            before: it keeps the look it had there, lib/ds.mjs earlier)
//   GET    /api/artifacts/<id>/thumbs?page=  the page's board thumbnails {available, thumbs: {file: url}, pending, missing,
//                                            left}; queues the missing ones (lib/thumbs.mjs); &peek: only says, queues
//                                            none; &boards=a,b: only those now; &more=n: n missing ones besides
//   GET    /api/artifacts/<id>/tweaks        a design's tweaks {tweaks, values} (viewer/tweaks.js)
//   PUT    /api/artifacts/<id>/tweaks        {tweaks}  the agent's list
//   PATCH  /api/artifacts/<id>/tweaks        {values?, reset?}  what the person turned them to
//   POST   /api/artifacts/<id>/export        {board?, rect?} or {page?}  a PNG (lib/export.mjs); rect {x, y, w, h};
//                                            {pdf: true}: a design or a whiteboard, every page, as one PDF; a whiteboard: {items: [id]} those things alone,
//                                            {format: "svg"} a page or its items as an .svg that stands alone; {boards: [file]}: a .zip of PNGs (GET: &boards= each)
//                                            takes a part of the board (an element); 501 without a browser
//   GET    /api/artifacts/<id>/look?board=|slide=|page=|sheet=&part=&width=&theme=dark&params=&format=png   a picture of it as people
//                                            see it {image (base64), type, w, h, part, parts, what, notes} (lib/look.mjs);
//                                            steps=[...] (JSON): a web page used first, on a copy of what it saves
//   GET    /api/look?url=&width=&steps=&part=&format=png  a page on this computer (127.0.0.1, localhost) as a picture, the
//                                            same answer; on your own computer only, never the hosted site
//   GET    /api/artifacts/<id>/deck          a deck of slides as {rev, seq, deck, hashes, theme, w, h}; ?texts=1 with
//                                            texts: {file: text}, every slide's (up to 4 MB in all), for Find on a site where
//                                            each request takes its turn
//   POST   /api/artifacts/<id>/deck/ops      {ops, base?, client?}  slide and deck edits, applied in order, all or none
//                                            (viewer/deck-ops.js lists them); one changed event with the slide files
//   GET    /api/artifacts/<id>/export?format=pdf|png|zip|pptx|html&slide=&fonts=current|basic|pictures
//                                            a deck as PDF, one slide as PNG, every slide as PNGs in a .zip, or
//                                            PowerPoint (lib/slides-export.mjs), 501 without a browser; html: one web
//                                            page that plays it (lib/design-out.mjs)
//   GET    /api/artifacts/<id>/pptx-back
//                                            a deck's PowerPoint come back (lib/deck-back.mjs): {waiting: [{key, slide,
//                                            by, file, edits: [{was, now}]}]}; POST {key}: taken or left
//   GET    /api/artifacts/<id>/viewing       the slide a person has in view on a deck's page, and what they did last
//                                            there: {slide, n, ago, did: {label, slide, n, ago}} (n: its number now, ago:
//                                            seconds) or {}; POST {slide, did} from the page. In memory a few minutes,
//                                            never an agent's
//   GET    /api/artifacts/<id>/export?format=html|source|pptx&board=|page=&fonts=current|basic|pictures
//                                            a design, a page or a board as one HTML file, its source as a .zip, or PowerPoint
//                                            (lib/design-files.mjs); X-OpenRender-Left-Out lists what didn't come along
//   GET    /api/defaults                     {designSystem: {id, title} | null}: what new designs and decks start on; PUT
//                                            {designSystem: id | null} sets it (lib/defaults.mjs)
//   POST   /api/artifacts/import?title=&file=<its name>   a .zip as the body: a new design from an exported source (lib/design-in.mjs);
//                                            or a PowerPoint .pptx: a new deck, {slides, skipped, notes} (lib/deck-in.mjs);
//                                            a Figma tokens .json: a new design system, {found, skipped} (lib/tokens-in.mjs);
//                                            or Markdown, told by its name (.md): a new doc, {words, skipped} (lib/doc-in.mjs);
//                                            or a Word .docx: a new doc with its pictures and comments, {words, comments,
//                                            notes} (lib/docx-in.mjs); a .txt: a doc of its words as they are (a sheet
//                                            when its lines are plainly a table); a web page .html, a React .jsx or .tsx, a
//                                            Mermaid .mmd: a code render (lib/code-in.mjs); a picture: a new design with it on a board;
//                                            or an Excel .xlsx or a .csv/.tsv, told by its name: a new sheet named after the
//                                            file (lib/sheet-in.mjs); with ask=1, {ask: {dates}} and nothing made when no date
//                                            in a column says whether the day comes first, then again with order=dmy|mdy;
//                                            400 with the reason when it would unpack to too much (lib/zip.mjs)
//   POST   /api/artifacts/<id>/canvas/picture?file=<its name>   a picture as the body: one more board in a design,
//                                            the picture on it at its shape (lib/picture-in.mjs) -> {id, board}
//   PUT    /api/artifacts/<id>/selected      {items: [words]}  what the person has selected in the open page, in words
//                                            (viewer/artifact.js); GET {items, ago (ms)}: what an agent's reads
//                                            (get_canvas, get_doc, get_deck ...) say. Kept in memory for half an hour; [] clears it
//   GET    /api/artifacts/<id>/timer         the shared timer {timer, now} (lib/timer.mjs)
//   POST   /api/artifacts/<id>/timer         {action: start | pause | reset | add | set, ms?}; a timer event follows. One
//                                            under way is set or reset for as: "agent" only with force: true
//   GET    /api/search?q=&type=&folder=&archived=&pinned=1&mine=1&since=&limit=   the words in every render (lib/search.mjs): {q, total, all, results:
//                                            [{id, type, title, ..., titleMarks, hits: [{kind, where, text, marks, url}], more}]}
//   GET    /api/room                         what takes the room: {disk, total, parts, renders} (lib/room.mjs); POST {free: "cards" |
//                                            "trash" | "pictures", days?} gives back what nobody's work is in. Not on a shared server
//   GET    /api/folders                      [{id, name, parent, renders}]  (lib/folders.mjs)
//   POST   /api/folders                      {name, parent?, id?, renders?: [ids]}  a new folder, with these renders in it
//   PATCH  /api/folders/<id>                 {name?, parent?}
//   DELETE /api/folders/<id>                 the folder only: what's in it moves to the folder above it (or to none)
//   GET    /api/info                         {version, export, publicUrl, local, not?, data?}  not: the types this server doesn't keep;
//                                            data: {dir, others: [{dir, renders}]}, where its renders are and other folders with some
//   GET    /api/artifacts/<id>/versions      any artifact's versions, newest first: {id, at, author, authors, current, ...}
//          ?count=1: {count, last}, how many and when the newest was last written
//   GET    /api/artifacts/<id>/versions/<v>  one version; on a design, whiteboard or deck with its canvas, board or deck
//   GET    /api/artifacts/<id>/versions/<v>/canvas|board|deck   that part alone, in the live shape
//   PATCH  /api/artifacts/<id>/versions/<v>          {name}  a name for it ("sent to Anna"), of every kind; "" takes it off
//   POST   /api/artifacts/<id>/versions/<v>/restore   {as?, name?}  brings it back as a new version (lib/versions.mjs
//                                            for designs, whiteboards and decks); 403 when read-only
//   GET    /api/artifacts/<id>/agent         what agents changed (lib/agent-changes.mjs): {writing: [{agent, change, places, ago}],
//                                            changes: [{id, agent, at, writes, summary, places, undone?}]}, newest first
//   GET    /api/artifacts/<id>/agent/changes/<c>        one change: its parts with what was there before and after, and
//                                            the later edits it overlaps
//   POST   /api/artifacts/<id>/agent/changes/<c>/undo   {overlaps?: keep | undo | {<key>: either}, as?, name?}  takes back
//                                            just that change; latest, by an agent: its last
//                                            write alone (one ?call), and still names what it did before; 409 {overlaps} when later edits sit on
//                                            the same words, nothing written; writes: n takes back only its last n
//                                            writes. x-openrender-session on any request tells two
//                                            agents of one name apart
//   POST   /api/artifacts/<id>/turn-into     {to, params?, pictures?, mid?}  a new artifact of another type made from this one, {id, type, title, url, left}; 201
//                                            (what can be made into what: viewer/turn-into.js); params: the filters a
//                                            dashboard is read with; pictures: a doc's diagrams, drawn by the page that asks
// Writes to a design, a whiteboard or a deck (ops, tweaks, files) take as: "agent" and name (in the body, or ?as=&name=
// on a file PUT), so the version they make names who made it.
// Comments and chat (lib/comments.mjs). A body with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/comments                        {user, threads}
//   POST   /api/artifacts/<id>/comments                        {text, anchor?, page?, kind?: "chat"}
//   POST   /api/artifacts/<id>/comments/resolve-all
//   PATCH  /api/artifacts/<id>/comments/<thread>               {resolved}, or {anchor} to move it (same kind of spot)
//   DELETE /api/artifacts/<id>/comments/<thread>               the whole thread (its author only)
//   POST   /api/artifacts/<id>/comments/<thread>/messages      {text, resolve?}  a reply
//   PATCH  /api/artifacts/<id>/comments/<thread>/messages/<m>  {text}  (its author only)
//   DELETE /api/artifacts/<id>/comments/<thread>/messages/<m>
//   POST   /api/artifacts/<id>/comments/<thread>/messages/<m>/restore   what an agent deleted of its own (m: last, its latest)
//   GET    /api/comments?status=open|resolved|all&id=          threads across artifacts, as the agent reads them
// Docs (lib/docs.mjs). A body with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/doc                       {title, fonts, wide, tabs: [{id, title, hash, words, chars, headings}]}
//   PATCH  /api/artifacts/<id>/doc                       {fonts?: {headings?, body?}, wide?: true | false}
//   POST   /api/artifacts/<id>/doc/tabs                  {title?}  a new tab
//   GET    /api/artifacts/<id>/doc/tabs/<tab>            {tab, title, markdown, hash, tabs}; ?sent=<hashes>&base= adds had
//   PUT    /api/artifacts/<id>/doc/tabs/<tab>            {markdown, base?, client?}  base: the hash it was made from;
//                                                        409 {markdown, hash} when the tab changed since. exact: the
//                                                        tab by its id only. sent: the hashes of texts this page sent
//                                                        and got no answer for; had in the 409 is the newest one saved
//   PATCH  /api/artifacts/<id>/doc/tabs/<tab>            {title}
//   DELETE /api/artifacts/<id>/doc/tabs/<tab>            ?base= refused with 409 when its text changed since
//   POST   /api/artifacts/<id>/doc/tabs/<tab>/edits      {edits, suggest?, read?}  targeted edits (viewer/doc-edits.js); read: the tab as the agent last read it
//   GET    /api/artifacts/<id>/doc/tabs/<tab>/check      {problems: [{block, name, problem}]}  charts and diagrams that
//                                                        can't be drawn, and why
//   GET    /api/artifacts/<id>/doc/versions              newest first, the first is current
//   GET    /api/artifacts/<id>/doc/versions/<v>          {tabs, md, previous}
//   PATCH  /api/artifacts/<id>/doc/versions/<v>          {name}  a name for it ("handed in"); "" takes it off
//   POST   /api/artifacts/<id>/doc/versions/<v>/restore  a new version with that text
//   POST   /api/artifacts/<id>/doc/versions/<v>/put-back {part, tab?}  one part of it (words in it, or "table") back where it stood
//   GET    /api/artifacts/<id>/doc/versions/<v>/picture?path=assets/x.png  a picture as it was then, for one in its pictures
//   GET    /api/artifacts/<id>/doc/suggestions?tab=&describe=1
//   POST   /api/artifacts/<id>/doc/suggestions           {tab, kind, ...}
//   POST   /api/artifacts/<id>/doc/suggestions/unbring   {ids}  what a Word file just put here goes, as if it hadn't come
//   PATCH  /api/artifacts/<id>/doc/suggestions/<s>       {quote?, text?, before?, after?}, or {edit} as in edits  (its author only)
//   POST   /api/artifacts/<id>/doc/suggestions/<s>/accept | reject | replies {text}   as: "agent" never accepts; it
//                                                        rejects (withdraws) only its own, and /restore brings that back
//   GET    /api/artifacts/<id>/doc/export?format=md|txt|html|docx|pdf&tab=&paper=a4|letter   X-OpenRender-Left-Out lists what didn't come
//                                                        along, diagrams nobody drew too; POST {pictures} sends them drawn (lib/doc-sent.mjs)
//   GET    /api/artifacts/<id>/doc/assets                the doc's images and videos
//   POST   /api/artifacts/<id>/doc/word                  a .docx as the body: {markdown, words, comments, notes} for the page to
//                                                put in where the person wants it; its pictures go in the doc's assets
// Sheets (lib/sheets.mjs). A body with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/sheet?sheets=s1,s2        {seq, run, book, sheets: {id: sheet}, moves}  the files, as they are
//   POST   /api/artifacts/<id>/sheet/ops                 {ops, client?, over?}  sheet ops (viewer/sheet-ops.js), in order, all or none.
//                                                        An agent's that change protected cells: 403, unless over: true
//   GET    /api/artifacts/<id>/sheet/values?sheet=&range=&formulas=1&formats=1&view=   the shown values, as the engine works them out
//          &since=<run>:<seq>   the range as it was then, followed to where its cells are now (followed, gone or lost)
//   POST   /api/artifacts/<id>/sheet/pull                {url | text, file, format?}  what an address or a file says now, as rows
//   POST   /api/artifacts/<id>/sheet/sources             {url | text, file, sheet?, at?, over?}  a range that fills from it;
//                                                        /sources/<source>/refresh reads it again ({over?}; a file: {text, file})
//   GET    /api/artifacts/<id>/sheet/info                the sheets with their used ranges
//   GET    /api/artifacts/<id>/sheet/history?sheet=&cell=   a cell's values in the versions
//   GET    /api/artifacts/<id>/sheet/versions            newest first; /versions/<v> one; POST /versions/<v>/restore
//   GET    /api/artifacts/<id>/sheet/export?format=xlsx|csv|pdf|print&sheet=&view=   view (csv): a saved view or shared, else every
//                                            row; pdf: the tab on one page (print: the page it is made of)
//   POST   /api/artifacts/<id>/sheet/import?format=csv|tsv|xlsx&sheet=&file=<its name>&text=1&client=   the file as the body: new tabs,
//                                                        {sheets: [{id, name, used}], renamed?, left?: what stayed out}. Without
//                                                        as: agent, name is the file's too
// Dashboards (lib/dash.mjs). A body (or the query) with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/dash                      every document: {seq, meta, params, look, settings, datasets, files, hashes, report, version, user}
//   POST   /api/artifacts/<id>/dash/write                {writes: [{op: set|update|delete, path, data}], client?}  all or none
//   POST   /api/artifacts/<id>/dash/remake               a dashboard whose read has old: {sheet, title, gone?, edited?} is written anew from that sheet; before: the version it was
//   POST   /api/artifacts/<id>/dash/start                {artifact, drop?}  a dashboard with nothing drawn on it yet gets its page from that sheet; drop: its file source the sheet was made from
//   POST   /api/artifacts/<id>/dash/upload?name=         the file as the body; answers {url: "/_blob/<hash>", hash, name, size, format}
//   GET    /api/artifacts/<id>/dash/source/<dataset>?params=<json>&format=csv   runs the source: {status, columns, rows,
//                                                        truncated, message, value?}; format=csv downloads its rows
//   POST   /api/artifacts/<id>/dash/source/<dataset>     {params?, from?, source?, text?}  the same: from a version's id or "draft:<id>"; with an
//                                                        edited source or file text (Test), reaching nowhere new
//   POST   /api/artifacts/<id>/dash/rows                 {op: add|set|update|delete, path, data}  a saved row from the page; once: a mark that makes an add sent twice one row
//   POST   /api/artifacts/<id>/dash/pencil               {file?, edits: [{n, old, inner}]}  hand edits to the page's words
//   POST   /api/artifacts/<id>/dash/report               {check?, runs?, page?, seq} or {hello: true}  what the open page found
//   GET    /api/artifacts/<id>/dash/report?wait=<s>&after=<seq>   waits for a check after the agent's last write; with
//                  &params=<filters as JSON> it is run with those filters, and the report is the answer only
//   GET    /api/artifacts/<id>/dash/versions             newest first; /versions/<v> one with its documents; POST /versions/<v>/restore
//   POST   /api/artifacts/<id>/dash/drafts               {kind: dashboard|scrollyteller|visual-short|visual-analysis|letter, from?: version, replace?: [ids]}  a new draft (409 {drafts} while one of theirs is written and unsaved)
//   POST   /api/artifacts/<id>/dash/drafts/<d>/save      {overwrite?: {path: hash}}  the draft becomes the page (one version; 409 {conflicts} when both changed); /discard puts it aside, /restore brings it back
//   GET    /a/<id>/_blob/<hash>                          an uploaded file
// Design systems (lib/ds.mjs). A body (or the query) with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/ds                        {seq, version, title, index, files: [{path, size, kind, what, text?}], drops, notes, libraries, static}
//   GET    /api/artifacts/<id>/ds/summary                README first, then tokens, components, assets and drops, as text
//   GET    /api/artifacts/<id>/ds/file?path=             one file under project/
//   POST   /api/artifacts/<id>/ds/sync                   {files, source: {name, key}, edits?: ask|mine|code}: the files a
//                                                        code folder gave, put together with the edits made here; 409 with
//                                                        {clashes} when both changed the same thing (lib/ds-sync.mjs)
//   POST   /api/artifacts/<id>/ds/files                  {files: {path: text | {base64} | null}, note?, client?}  all or none, the index last
//   POST   /api/artifacts/<id>/ds/upload?path=&base=     the file as the body (fonts/ are added to type.fonts); base: the hash
//                                                        of the file it replaces, "none" for a new one, 409 when that changed
//   GET    /api/artifacts/<id>/ds/look                   the system as a dashboard look; this and tokens.css with ?before=1:
//                                                        as for what keeps the look it had (lib/ds.mjs earlier)
//   GET    /api/artifacts/<id>/ds/tokens.css             tokens.css with the fonts named from the root, then the components'
//                                                        bundle.css in a layer under the rest (lib/ds.mjs useCss), for
//                                                        artboards, slides and web pages
//   GET    /api/artifacts/<id>/ds/export?format=zip|css  the files as a .zip, or tokens.css
//   GET    /api/artifacts/<id>/ds/versions               newest first; /versions/<v> one with its files; POST /versions/<v>/restore
//   GET    /a/<id>/files/project/components/<C>/preview.html?frame=<theme>   the preview in the frame it runs in
// Code renders: a web page, a React component, an SVG, a Mermaid diagram or a code file (lib/code.mjs). A body (or the
// query) with as: "agent" and name writes as that agent, else as the person.
//   GET    /api/artifacts/<id>/code?version=             {kind, language, file, text, hash, version, author, problem?, external?, kept?: {files, bytes, hosts}, run?}
//   PUT    /api/artifacts/<id>/code                      {text?, base?, kind?, language?, client?}  the whole text; base: the hash it
//                                                        was made from, 409 {hash} when it changed since; an agent must send it
//   POST   /api/artifacts/<id>/code/edits                {edits: [{find, replace, all?}], base?}  exact text replaced, all or none
//   GET    /api/artifacts/<id>/code/libs                 {kept: {files, bytes, hosts} | null}: the libraries kept beside a web page; POST: fetched anew the next time it runs
//   GET    /api/artifacts/<id>/code/diff?from=&to=       the changes between two versions (to: now, from: the one before it)
//   GET    /api/artifacts/<id>/export?format=            a code render as a file: file (its own text), a diagram also svg and
//                                                        png, an SVG also png; a dashboard: html (one file that works on its
//                                                        own), pdf, csv (&source=<dataset>); &params=<json> its filters (lib/page-file.mjs)
//   GET    /api/artifacts/<id>/code/download?version=    the file, named for the render
//   POST   /api/artifacts/<id>/code/report               {hash, errors}  what the open page found when it ran
//   GET    /api/artifacts/<id>/code/report?wait=<s>      {ran, ok, errors, watched} of the text as it is now, watched for s seconds; {ran: false, why | browser: false}
//   GET    /a/<id>                           its page, sent with its own title, first words, picture and tab icon
//                                            (lib/page-head.mjs)
//   GET    /a/<id>/app-icon.svg              its own icon, when one was picked for it (an emoji)
//   GET    /a/<id>/app.webmanifest           its web app manifest: a window of its own with its name and icon, and nothing
//                                            else (lib/app-manifest.mjs). Not on a shared server
//   GET    /a/<id>/picture.jpg               the picture that goes with a link to it, taken when asked for (lib/thumbs.mjs)
//   GET    /a/<id>/run/?v=<version>&theme=dark           the document it runs in, for a sandboxed frame only (lib/code-frame.mjs)
// Animations (lib/motion.mjs; the file and its ops: viewer/motion-ops.js). A body with as: "agent" and name writes as
// that agent.
//   GET    /api/artifacts/<id>/motion?version=           {motion, hash, version, vars, fonts, system}
//   PUT    /api/artifacts/<id>/motion                    {motion, base?, client?}  the whole file; an agent sends base
//   POST   /api/artifacts/<id>/motion/ops                {ops, base?, client?}  edits, all or none: {hash, length, scenes, changed,
//                                                        warnings?}; base: the hash they were made on. 409 {clashes} where
//                                                        somebody else changed the same thing since
//   GET    /api/artifacts/<id>/motion/export?format=html|json|srt|vtt&version=   one file that plays by itself, the file, the captions; mp4, mov, gif, zip (lib/page-file.mjs)
//   GET    /api/artifacts/<id>/look?times=2.5,open@1     those frames as one picture
// What a render can do from inside its frame: Claude, saved data, files it keeps, MCP servers, and what the person allowed
//   /api/artifacts/<id>/runtime/...                      listed at the top of lib/runtime.mjs
//   GET    /api/events                       Server-Sent Events: created, deleted, renamed, changed
//                                            (a canvas edit adds rev, seq, files and the editor's client id),
//                                            comments {id, thread, change}, thumb {id, file, url},
//                                            timer {id, timer, now}
//   GET    /thumbs/<name>                    a thumbnail
//   GET    /api/canvases                     the pulled canvases (kept for old links)
//   GET    /access, POST /access             the page that takes OPENRENDER_ACCESS_TOKEN, when one is set
// Who may ask for what: lib/gate.mjs, in front of every route.

import http from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import crypto from "node:crypto";
import fs, { keepTo } from "./files.mjs";
import path from "node:path";
import { brotliDecompress } from "node:zlib";
import { openStore, StoreError, safeRel, staysIn, unnamed } from "./store.mjs";
import { diskError } from "./atomic.mjs";
import { openRoom } from "./room.mjs";
import { createHub, watchArtifacts } from "./events.mjs";
import { openComments } from "./comments.mjs";
import { openThumbs } from "./thumbs.mjs";
import { sizeCap, checkPath, GENERATED, toRgb, hexOf, contrast, LOOK_NOW } from "../viewer/ds-compile.js";
import { openUnseen } from "./unseen.mjs";
import { openSessions } from "./agent-sessions.mjs";
import { heldBy as itemsIn } from "../viewer/board-ops.js";
import { openExport } from "./export.mjs";
import { cssOf } from "../viewer/tweaks.js";
import { own } from "../viewer/own.js";
import { textHash } from "../viewer/board-source.js";
import { groundVars, isDarkColour } from "../viewer/slide-layouts.js";
import { timerNow, applyTimer, TimerError } from "./timer.mjs";
import { pictureSizeAt } from "./picture-size.mjs";
import { openDocs } from "./docs.mjs";
import { chartColours } from "../viewer/doc-art.js";
import { openSlidesExport } from "./slides-export.mjs";
import { openPageTake } from "./turn-page.mjs";
import { openLook } from "./look.mjs";
import { openPageFile } from "./page-file.mjs";
import { openDesignFiles } from "./design-files.mjs";
import { openDeckIn, isPptx } from "./deck-in.mjs";
import { sayUserOn } from "../mcp/user-on.mjs";
import { openDeckBack } from "./deck-back.mjs";
import { createTalks, talkWord, TOPIC, ME } from "./talk.mjs";
import { openDocIn, isMarkdown, bareName } from "./doc-in.mjs";
import { openDocxIn, isDocx } from "./docx-in.mjs";
import { isCut } from "./zip.mjs";
import { openPictureIn, isPicture } from "./picture-in.mjs";
import { openTokensIn, isTokensFile } from "./tokens-in.mjs";
import { openCodeIn, isCodeFile } from "./code-in.mjs";
import { withoutParts, withoutTags } from "../viewer/tags-out.js";
import { openSheetIn, isSheetFile, tableText } from "./sheet-in.mjs";
import { readBack } from "./xlsx-back.mjs";
import { openDefaults } from "./defaults.mjs";
import { pageHead } from "./page-head.mjs";
import { appManifest, appIcon, appIconSvg, manifestUrl } from "./app-manifest.mjs";
import { openDsSync, syncedFrom } from "./ds-sync.mjs";
import { openSheets } from "./sheets.mjs";
import { saidOf } from "../viewer/sheet-read.js";
import { openDash } from "./dash.mjs";
import { openDs, DS_INDEX } from "./ds.mjs";
import { openCode } from "./code.mjs";
import { pageCsp } from "./code-frame.mjs";
import { openMotion } from "./motion.mjs";
import { motionPageCsp } from "./motion-doc.mjs";
import { DIAGRAM_FRAME, diagramFrame, docPageCsp } from "./doc-frame.mjs";
import { readCodeFile } from "./code-files.mjs";
import { KINDS } from "../viewer/code-kinds.js";
import { openActivity } from "./activity.mjs";
import { openVersions, VERSIONED } from "./versions.mjs";
import { openRuntime } from "./runtime.mjs";
import { openBatches } from "./batches.mjs";
import { createGate, askedHere, kindOf, publicUrl, accessPage, backTo } from "./gate.mjs";
import { shortPath } from "./short-path.mjs";
import { createEgress, onLoopback } from "./egress.mjs";
import { openSearch, typesOf } from "./search.mjs";
import { openFolders } from "./folders.mjs";
import { openAgentChanges } from "./agent-changes.mjs";
import { madeSince } from "./made.mjs";
import { viewerVersion } from "./viewer-version.mjs";
import { newerOnDisk, newerLine } from "./newer.mjs";

const VERSION = (() => {
  try { return JSON.parse(fs.readFileSync(new URL("../package.json", import.meta.url), "utf8")).version; } catch { return null; }
})();

const MIME = {
  ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".json": "application/json; charset=utf-8", ".svg": "image/svg+xml",
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
  ".avif": "image/avif", ".bmp": "image/bmp", ".woff2": "font/woff2", ".woff": "font/woff", ".ttf": "font/ttf", ".mp4": "video/mp4",
  ".jsx": "text/javascript; charset=utf-8", ".cjs": "text/javascript; charset=utf-8", ".otf": "font/otf", ".ico": "image/x-icon",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".m4a": "audio/mp4", ".wasm": "application/wasm", ".vtt": "text/vtt; charset=utf-8",
  ".webm": "video/webm", ".mov": "video/quicktime", ".m4v": "video/mp4", ".ogv": "video/ogg", ".pdf": "application/pdf", ".txt": "text/plain; charset=utf-8", ".md": "text/markdown; charset=utf-8",
};
const JSON_TYPE = MIME[".json"];
// ?since=<run>:<seq>, when a sheet's range was read (a slide's number or chart): {run, seq}, else null.
const sinceOf = (v) => { const i = String(v || "").lastIndexOf(":"), seq = Number(String(v).slice(i + 1)); return i > 0 && Number.isInteger(seq) && seq >= 0 ? { run: String(v).slice(0, i), seq } : null; };
const MAX_JSON = 1 << 20;          // 1 MB for API bodies
const MAX_FILE = 50 << 20;         // 50 MB for a file
const MAX_CODE_BODY = 48 << 20;    // a code render's whole text as JSON (23 MB of text, its quotes escaped)
const MAX_IMPORT = 200 << 20;      // 200 MB for a design brought in as a .zip
const MAX_OPS_BODY = 20 << 20;     // 20 MB for a batch of canvas ops (pasted boards carry their files)
// A render's HTML, SVG and XML are someone's content, not ours: opened on their own they run in a sandbox of their own
// (no origin, so none of this app's data or cookies), as they do in the app's frames. Never less than a frame allows.
const SANDBOX = "sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads";
const RUNS = /^(text\/html|image\/svg\+xml|application\/xhtml\+xml|(text|application)\/xml)\b/i;
// The app's own pages are never shown inside another site's.
const PAGE = { "content-security-policy": "frame-ancestors 'self'" };

// What a file with no extension is (an upload is kept under its hash), by its first bytes: a picture, a video, a font
// or a PDF. Text is never guessed at: it stays a download.
function sniff(file) {
  let b;
  try { const fd = fs.openSync(file, "r"); try { b = Buffer.alloc(16); fs.readSync(fd, b, 0, 16, 0); } finally { fs.closeSync(fd); } } catch { return null; }
  const at = (i, t) => b.toString("latin1", i, i + t.length) === t;
  if (at(0, "\x89PNG")) return MIME[".png"];
  if (at(0, "\xff\xd8\xff")) return MIME[".jpg"];
  if (at(0, "GIF8")) return MIME[".gif"];
  if (at(0, "RIFF") && at(8, "WEBP")) return MIME[".webp"];
  if (at(4, "ftypavif")) return MIME[".avif"];
  if (at(4, "ftypqt")) return MIME[".mov"];
  if (at(4, "ftyp")) return MIME[".mp4"];
  if (at(0, "\x1a\x45\xdf\xa3")) return MIME[".webm"];
  if (at(0, "wOF2")) return MIME[".woff2"];
  if (at(0, "wOFF")) return MIME[".woff"];
  if (at(0, "%PDF-")) return MIME[".pdf"];
  return null;
}
// The header that gives a download its name. A name cut in the middle of an emoji is still sent.
const attachment = (name) => ({ "content-disposition": `attachment; filename="${name.replace(/[^\w .,()-]+/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name.toWellFormed()).replace(/'/g, "%27")}` });
const typeOf = (file) => MIME[path.extname(file).toLowerCase()] || (path.extname(file) ? null : sniff(file)) || "application/octet-stream";

function inside(base, rel) {
  const p = path.resolve(base, "." + path.sep + rel);
  return p === base || p.startsWith(base + path.sep) ? p : null;
}

function send(res, status, body, type = "text/plain; charset=utf-8", extra = {}) {
  res.writeHead(status, { "content-type": type, "cache-control": "no-store", ...(RUNS.test(type) ? { "content-security-policy": SANDBOX } : {}), ...extra });
  res.end(body);
}
// replaced: what an agent's write took away of others', when it wasn't refused for it (lib/unseen.mjs).
const json = (res, status, obj) => send(res, status, JSON.stringify(res.replaced && status < 300 && obj && !Array.isArray(obj) ? { ...obj, replaced: res.replaced } : obj), JSON_TYPE);
const fail = (res, status, message) => json(res, status, { error: message });
// An agent's name as its requests give it (x-openrender-agent, URI-encoded): plain words, or none.
// Every <span ... data-oa-field="slidenum" ...>text</span> of a slide given the number n, in one pass forward (a regex
// with [^>]* on both sides of the field backtracks for minutes on a crafted file, on a process others share).
export function slideNumbered(text, n) {
  const FIELD = 'data-oa-field="slidenum"';
  let out = "", done = 0, at = 0;
  for (;;) {
    const s = text.indexOf("<span", at);
    if (s < 0) break;
    const e = text.indexOf(">", s + 5);
    if (e < 0) break;
    at = e + 1;
    if (/\w/.test(text[s + 5] || "") || !text.slice(s, e).includes(FIELD)) continue;
    const lt = text.indexOf("<", e + 1);
    if (lt < 0 || !text.startsWith("</span>", lt)) continue;
    out += text.slice(done, e + 1) + n;
    done = lt;
    at = lt + 7;
  }
  return done ? out + text.slice(done) : text;
}

export function agentNameOf(h) {
  if (typeof h !== "string" || !h || h.length > 300) return null;
  let s = h;
  try { s = decodeURIComponent(h); } catch {}
  s = s.replace(/[\u0000-\u001f\u007f<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 60);
  return s || null;
}

// Files are revalidated on every use (an ETag from size and time, so an unchanged board or image costs a 304,
// not a download) unless extra sets its own cache-control. API answers are never cached. extra can name a type of its
// own, and its content-security-policy stands over the sandbox a render's HTML or SVG gets (the app's own files).
// A board that doesn't load the board shim (a file written by hand or by a script, not through the tools) gets it in
// its frame, so the page can still look inside it: say which element a comment is on, edit it, follow its links. Only
// the copy a frame asks for; the file, and what the page reads of it, stay as they are. -> the html, or null
const SHIM_TAG = '<script src="./support.js"></script>';
function shimmed(req, rel, file) {
  if (!/\.dc\.html$/i.test(rel) || req.headers["sec-fetch-dest"] !== "iframe") return null;
  let html;
  try { if (fs.statSync(file).size > 4e6) return null; html = fs.readFileSync(file, "utf8"); } catch { return null; }
  if (/support\.js/.test(html)) return null;
  if (/<head[\s>]/i.test(html)) return html.replace(/<head(\s[^>]*)?>/i, (m) => m + SHIM_TAG);
  if (/<html[\s>]/i.test(html)) return html.replace(/<html[^>]*>/i, (m) => `${m}<head>${SHIM_TAG}</head>`);
  return SHIM_TAG + html;
}

function sendFile(res, file, extra = {}, head = false, req = null) {
  // Opened once: its size, its tag and its bytes are of one file, though a save may put another in its place meanwhile
  // (a longer or shorter body than was said breaks the next answer on the connection).
  fs.open(file, fs.constants.O_RDONLY | (fs.constants.O_NONBLOCK || 0), (no, fd) => {
    if (no) return send(res, 404, "not found");
    fs.fstat(fd, (err, st) => {
      if (err || !st.isFile()) { fs.close(fd, () => {}); return send(res, 404, "not found"); }
      try { answer(fd, st); } catch (e) { console.error(e); res.destroy(); }
    });
  });
  function answer(fd, st) {
    const done = () => { fs.close(fd, () => {}); res.end(); };
    const etag = `"s-${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}"`;
    const type = extra["content-type"] || typeOf(file);
    const headers = { "cache-control": "no-cache", etag, ...(RUNS.test(type) ? { "content-security-policy": SANDBOX } : {}), ...extra };
    if (req && req.headers["if-none-match"] === etag) {
      res.writeHead(304, headers);
      return done();
    }
    // A part of the file (a video seeks this way): bytes=start-end.
    const range = req && /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : Math.max(0, st.size - Number(range[2]));
      let end = range[1] && range[2] ? Math.min(Number(range[2]), st.size - 1) : st.size - 1;
      if (start >= st.size || start > end) {
        res.writeHead(416, { "content-range": `bytes */${st.size}`, ...headers });
        return done();
      }
      return flow(start, end, 206, { "content-type": type, "content-length": end - start + 1, "content-range": `bytes ${start}-${end}/${st.size}`, "accept-ranges": "bytes", ...headers });
    }
    flow(0, st.size - 1, 200, { "content-type": type, "content-length": st.size, "accept-ranges": "bytes", ...headers });

    function flow(start, end, status, all) {
      res.writeHead(status, all);
      if (head || end < start) return done();
      const from = fs.createReadStream(null, { fd, start, end });
      // Cut short (written over in place, or unreadable): the connection goes, since what was promised can't come.
      from.once("error", () => res.destroy());
      from.once("end", () => { if (from.bytesRead < end - start + 1) res.destroy(); else res.end(); });
      res.once("close", () => from.destroy());
      from.pipe(res, { end: false });
    }
  }
}

export const megabytes = (n) => `${+(n / 1048576).toFixed(n % 1048576 ? 1 : 0)} MB`;

// A body over its limit is refused with 413 and a plain sentence, answered before the rest of the body arrives: by
// its Content-Length when it says one, else as soon as it runs over. What is still coming is read and dropped, so the
// sender reads the answer instead of a reset; a sender still going a minute later is cut off.
function dropBody(req) {
  if (req.readableEnded) return;
  req.resume();
  const t = setTimeout(() => req.destroy(), 60000);
  t.unref();
  req.on("end", () => clearTimeout(t));
  req.on("close", () => clearTimeout(t));
}
function readBody(req, limit, message = `That's too big. OpenRender takes at most ${megabytes(limit)} at once.`) {
  const tooBig = () => new StoreError(413, message);
  const drop = () => dropBody(req);
  const declared = Number(req.headers["content-length"]);
  if (Number.isFinite(declared) && declared > limit) { drop(); return Promise.reject(tooBig()); }
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0, over = false;
    req.on("data", (c) => {
      if (over) return;
      size += c.length;
      if (size > limit) { over = true; chunks.length = 0; drop(); reject(tooBig()); return; }
      chunks.push(c);
    });
    req.on("end", () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on("error", reject);
  });
}

// From a web page, JSON says so: a form or a text/plain body is what another site can send without being asked.
async function readJsonBody(req, limit = MAX_JSON, message) {
  const buf = await readBody(req, limit, message);
  if (!buf.length) return {};
  if (req.fromBrowser && !/^application\/(json|[\w.-]+\+json)\s*(;|$)/i.test(String(req.headers["content-type"] || ""))) throw new StoreError(415, "send this as application/json");
  try {
    const v = JSON.parse(buf.toString("utf8"));
    if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error();
    return v;
  } catch { throw new StoreError(400, "body must be a JSON object"); }
}

// secret: this app belongs to a server many people share; it answers only requests that carry it (lib/gate.mjs).
// keep: {own, read} folders; every request is answered kept in them (lib/files.mjs), its own browser's too.
// uploads: {zip, xlsx} what a file brought in may unpack to, where that is less than lib/zip.mjs and lib/xlsx.mjs allow.
// To an agent whose cells may be others by now.
const MOVED = "Nothing was written: rows or columns of this sheet were put in, taken out or sorted since you read it, so the cells you named may be others now. Read it again with get_sheet, then write to where they are.";

export function createApp({ root, dataDir, canvasesDir, watch = true, browser, user, versionClock, codeRenders = true, runtimeOptions = {}, secret = null, env = process.env, webFetch = null, uploads = {}, remembers = true, keep = null, data = null } = {}) {
  const VIEWER = path.join(root, "viewer");
  let newer = null, newerAt = 0;      // GET /api/info's newer
  const gate = createGate({ secret, env, port: () => server.address()?.port ?? null });
  const store = openStore({ dataDir, canvasesDir });
  // The browser for pictures and exports goes out through a proxy of ours when the app is behind a secret or a token,
  // or listens where 127.0.0.1 doesn't reach it (a network's address only): its pages still name 127.0.0.1, the name
  // the app answers to, and the proxy takes them to where it listens.
  let egress = null;
  const hold = async () => (gate.guarded || !onLoopback(server.address()?.address)
    ? (egress ||= createEgress({ appPort: () => server.address()?.port, appHost: () => server.address()?.address, secret: gate.secret })).args() : []);
  const hub = createHub();
  const talks = createTalks();
  // Search hears every event the pages hear, so what it holds is never older than what they show; and the runtime every
  // change as it is made: one by somebody else ends what a render was allowed.
  const search = openSearch({ store, dataDir });
  let runtime = null;
  const tell = hub.emit;
  hub.emit = (evt) => { search.changed(evt); tell(evt); runtime?.onEvent(evt); };
  const folders = openFolders({ store, dataDir }), room = openRoom({ store, dataDir });
  let sheets = null;
  const comments = openComments({ store, dataDir, emit: hub.emit, ...(user != null ? { user } : {}), sheetCell: (...a) => sheets?.describeCell(...a), sheetTour: (...a) => sheets.tour(...a) });
  const thumbs = openThumbs({
    // hub.emit read at each event: the hosted site listens to it too (site/lib/supabase/host.mjs personOf)
    store, dataDir, hold, emit: (evt) => hub.emit(evt), ...(browser !== undefined ? { browser } : {}),
    // a board's picture is of its design system's tokens and fonts too
    // a deck's ":titles": its pictures from before its titles took the system's display face are drawn again
    extraKey: (id) => { try { const a = store.get(id), s = a.designSystem; return s ? `${s}:${ds.cssKey(s)}${a.type === "slides" ? ":titles" : ""}${ds.earlier(s, a.systemLook) ? "" : `:${LOOK_NOW}`}` : ""; } catch { return ""; } },
    origin: () => `http://127.0.0.1:${server.address()?.port}`,
    stillUrl: (...a) => motion.stillUrl(...a),
    drawsNothing: (id) => code.broken(id),
  });
  const exporter = openExport({ store, hold, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}` });
  const looker = openLook({ store, hold, browser: thumbs.browser, pageAt: exporter.pageAt, stillUrl: (...a) => motion.stillUrl(...a), origin: () => `http://127.0.0.1:${server.address()?.port}` });
  const pageFile = openPageFile({ store, hold, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}` });
  const slidesExport = openSlidesExport({ store, hold, secret: gate.secret, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}`, appHost: () => server.address()?.address });
  // A dashboard's filters as they come in an address, as JSON. A name its page has nowhere is refused, not ignored.
  function filtersOf(id, text) {
    if (!text) return null;
    let params = null;
    try { params = JSON.parse(text); } catch {}
    if (!params || typeof params !== "object" || Array.isArray(params)) throw new StoreError(400, "params is JSON: {\"filter\": value}");
    if (!Object.keys(params).length || store.get(id).type !== "data") return Object.keys(params).length ? params : null;
    // One the page's code or a source names without a default counts too, but not a column that only differs in its capitals.
    const d = dash.read(id), all = JSON.stringify([d.params, d.datasets, d.files, d.drafts]), names = [d, ...Object.values(d.drafts || {})].flatMap((x) => Object.keys(x.params || {}));
    const no = Object.keys(params).find((k) => !names.includes(k) && (!all.includes(k) || names.some((n) => n.toLowerCase() === k.toLowerCase())));
    if (no) throw new StoreError(404, `no filter ${JSON.stringify(no)}; the filters are ${names.join(", ") || "none yet"}`);
    return params;
  }
  // A dashboard's draft to look at or run: {draft} when it is there and has a page.
  function draftAsked(id, did) {
    if (!did) return {};
    if (store.get(id).type !== "data") throw new StoreError(400, `only a dashboard has drafts; ${id} is a ${store.get(id).type}`);
    const all = dash.read(id).drafts || {}, name = String(did).replace(/^drafts\//, "");
    if (!Object.hasOwn(all, name)) throw new StoreError(404, `no draft ${name}; ${Object.keys(all).length ? `the drafts are ${Object.keys(all).join(", ")}` : "there is none now: it was saved or discarded, or never started"}`);
    if (!all[name].files?.["index.html"]) throw new StoreError(400, `drafts/${name} has no page yet: write drafts/${name}/files/index.html first`);
    return { draft: name };
  }
  const pageTake = openPageTake({ hold, browser: thumbs.browser, origin: () => `http://127.0.0.1:${server.address()?.port}` });
  sheets = openSheets({ store, emit: hub.emit, user: comments.user, limits: uploads.xlsx, systemLook: (sysId) => ds.sheetLook(sysId) });
  const dash = openDash({ store, sheets, emit: hub.emit, user: comments.user, systemLook: (sysId, look) => ds.lookOf(sysId, { before: ds.earlier(sysId, look) }), manyPeople: !codeRenders });
  const ds = openDs({ store, emit: hub.emit, user: comments.user });
  const activity = openActivity({ dataDir, store });
  const docs = openDocs({ store, hold, emit: hub.emit, user: comments.user, threads: (id) => comments.list(id).threads, docLook: (sysId, look) => (ds.earlier(sysId, look) ? null : ds.docLook(sysId)), browser: thumbs.browser, site: () => publicUrl(env)?.href || "", origin: () => `http://127.0.0.1:${server.address()?.port}` });
  const versions = openVersions({ store, emit: hub.emit, user: comments.user, ...(versionClock ? { now: versionClock } : {}) });
  const code = openCode({ root, store, versions, emit: hub.emit, systemCss: (sid, look) => ds.useCss(sid, { before: ds.earlier(sid, look) }), ...(webFetch ? { fetchWeb: webFetch } : {}) });
  const motion = openMotion({ root, store, versions, ds, emit: hub.emit });
  // The code a render runs, for its permissions (lib/runtime.mjs): {hash, author, authors, restored, version}; null for
  // one that runs none. A code render's versions say who wrote what: an agent's every write is one of its own, so every
  // writer after the version `since` is there to find. Code that isn't the newest version's was changed outside.
  function codeOf(id, since = null) {
    const { type } = store.get(id);
    if (type === "data") return dash.code(id);
    if (type !== "code") return null;
    const c = readCodeFile(store.rootOf(id));
    if (!KINDS[c.kind]?.runs) return null;
    const list = versions.list(id);
    if (!list.length || versions.get(id, list[0].id).code.hash !== c.hash) return { hash: c.hash, author: ON_DISK, authors: [ON_DISK], version: null };
    const at = since ? list.findIndex((v) => v.id === since) : 0;
    const later = at < 0 ? [] : list.slice(0, at);
    return {
      hash: c.hash, version: list[0].id, author: list[0].author, restored: later.some((v) => v.restoredFrom || v.undoOf),
      authors: at < 0 ? [ON_DISK] : [...later, list[at]].flatMap((v) => v.authors || [v.author]),
    };
  }
  const ON_DISK = { name: "Edited on disk", kind: "file" };
  runtime = openRuntime({ store, dataDir, shared: gate.shared, emit: hub.emit, codeOf, env, user: () => comments.user.name, ...runtimeOptions });
  // Agents' writes, kept so that just those can be undone.
  // which agent sessions were at work when, this app's own (on the hosted site one per person)
  const sessions = openSessions(), touchSession = sessions.touch;
  const changes = openAgentChanges({ store, docs, sheets, dash, ds, code, motion, versions, sessions, emit: hub.emit, ...(versionClock ? { now: versionClock } : {}) });
  // A session guessed from the shell a command ran in (bin/openrender.mjs) is no reason to call renders made together.
  const madeIn = new AsyncLocalStorage();
  store.session.of = () => { const s = madeIn.getStore() || changes.session(); return s?.startsWith("shell-") ? null : s; };
  const madeName = new AsyncLocalStorage();
  store.session.name = () => madeName.getStore() || null;
  // What each agent was shown, so it takes nothing away that it hasn't seen (lib/unseen.mjs).
  const unseen = openUnseen({ store, sheets, sessions, ...(remembers ? {} : { wrote: (id) => changes.wrote(id) }), read: {
    canvas: (id) => store.readCanvas(id), tweaks: (id) => store.readTweaks(id), board: (id) => store.readBoard(id).board, deck: (id) => store.readDeck(id).deck,
    doc: (id) => docs.meta(id), sheet: (id) => sheets.read(id), motion: (id) => motion.read(id).motion,
  } });
  const ownWrite = (id, author, fn, o) => unseen.own(id, author, fn, o);
  // An agent makes room in free space, never by moving what the person put down: a write of an agent's that moves a
  // board, a note or a whiteboard item no agent's change still kept put there (lib/agent-changes.mjs added) and puts one
  // of its own where that was, is refused with 409, nothing written. Moving his alone (he asked it to tidy them) goes
  // through, and so does the same again with confirm (one that carries lib/unseen.mjs's too) when he asked for that.
  function roomFirst(id, body, req) {
    if (versions.authorOf(body).kind !== "agent") return;
    const ops = batches.listOf(body).flatMap((b) => (Array.isArray(b.ops) ? b.ops : []));
    const type = store.get(id).type;
    if (type !== "design" && type !== "whiteboard") return;
    const num = (v, d = 0) => (typeof v === "number" && Number.isFinite(v) ? v : d);
    const box = (o) => { const x = num(o.x), y = num(o.y), x2 = typeof o.x2 === "number" ? o.x2 : x + Math.max(1, num(o.w, 1)), y2 = typeof o.y2 === "number" ? o.y2 : y + Math.max(1, num(o.h, 1)); return { page: o.page ?? null, x: Math.min(x, x2), y: Math.min(y, y2), r: Math.max(x, x2), b: Math.max(y, y2), placed: typeof o.x === "number" && typeof o.y === "number" }; };
    const meets = (a, b) => (a.page ?? first) === (b.page ?? first) && a.x < b.r && b.x < a.r && a.y < b.b && b.y < a.b;
    const MOVES = ["x", "y", "x2", "y2", "page"], ours = changes.added(id), his = [], mine = [];
    let first = null;
    const moved = (key, name, item, set) => {
      if (!item || !set || typeof set !== "object" || !MOVES.some((k) => k in set && set[k] !== item[k])) return;
      if (ours.has(key)) mine.push(box({ ...item, ...set })); else his.push({ key, name, was: box(item), now: box({ ...item, ...set }) });
    };
    if (type === "design") {
      const { canvas: c } = store.readCanvas(id);
      first = c.pages?.[0]?.id ?? null;
      for (const o of ops) {
        if (o?.op === "board.update") moved(`b:${o.file}`, c.boards?.[o.file]?.title || o.file, c.boards?.[o.file], o.set);
        else if (o?.op === "note.update") moved(`n:${o.id}`, o.id, c.notes?.[o.id], o.set);
        else if (o?.op === "board.add" && o.entry) mine.push(box(o.entry));
        else if (o?.op === "note.add" && o.note) mine.push(box(o.note));
      }
    } else {
      const { board: b } = store.readBoard(id);
      first = b.pages?.[0]?.id ?? null;
      for (const o of ops) {
        if (o?.op === "item.update") moved(`i:${o.id}`, o.id, b.items?.[o.id], o.set);
        else if (o?.op === "item.add" && o.item) mine.push(box(o.item));
      }
    }
    pinsFirst(id, [...mine, ...his.map((h) => h.now)].filter((m) => m.placed), meets, box);
    const left = [...new Map(his.filter((h) => mine.some((m) => meets(h.was, m))).map((h) => [h.key, h])).values()];
    if (!left.length) return;
    const token = "room-" + crypto.createHash("sha1").update(JSON.stringify(left.map((h) => h.key).sort())).digest("hex").slice(0, 12);
    const given = new URL(req.url, "http://x").searchParams.get("confirm") || "";
    if (given.split(" ").includes(token)) return;
    const confirm = given ? `${given} ${token}` : token, names = left.slice(0, 8).map((h) => h.name).join(", ") + (left.length > 8 ? ` and ${left.length - 8} more` : "");
    throw new StoreError(409, `Nothing was moved: the user put ${names} where ${left.length === 1 ? "it is" : "they are"}, and yours would go in ${left.length === 1 ? "its" : "their"} place. Make room in free space instead: put yours where nothing is (a board without x and y goes right of the rest). Only if the user asked for this, send the same again with confirm: "${confirm}".`, { confirm, theirs: left.map((h) => h.key) });
  }
  // His comments on the canvas itself (not on a board, a note or an item), open: an agent's board, note or item never goes
  // over one (it would hide it, and a pin let go there would join it). Refused with a spot beside them; no confirm.
  function pinsFirst(id, mine, meets, box) {
    if (!mine.length) return;
    let threads;
    try { threads = comments.list(id).threads || []; } catch { return; }
    const PIN = 28;
    const pins = threads.filter((t) => t.kind !== "chat" && !t.resolved && t.anchor && t.anchor.board == null && t.anchor.note == null && t.anchor.item == null && Number.isFinite(t.anchor.x) && Number.isFinite(t.anchor.y))
      .map((t) => ({ t, at: box({ page: t.page ?? null, x: t.anchor.x - PIN, y: t.anchor.y - PIN, w: (Number.isFinite(t.anchor.w) ? t.anchor.w : 0) + 2 * PIN, h: (Number.isFinite(t.anchor.h) ? t.anchor.h : 0) + 2 * PIN }) }));
    const over = pins.filter((p) => mine.some((m) => meets(p.at, m)));
    if (!over.length) return;
    const said = over.slice(0, 5).map((p) => `“${String(p.t.messages?.[0]?.text || "").replace(/\s+/g, " ").trim().slice(0, 50)}” at x ${Math.round(p.t.anchor.x)}, y ${Math.round(p.t.anchor.y)}`).join("; ");
    // beside them: right of the pins it covers, at the same height
    const hit = mine.find((m) => over.some((p) => meets(p.at, m))), right = Math.max(...over.map((p) => p.at.r)) + 40;
    throw new StoreError(409, `Nothing was placed: yours would cover the user's comment${over.length > 1 ? "s" : ""} ${said}${over.length > 5 ? ` and ${over.length - 5} more` : ""}. Put it beside ${over.length > 1 ? "them" : "it"} instead, as near as you like without covering ${over.length > 1 ? "them" : "it"} (x ${Math.round(right)}, y ${Math.round(hit.y)} is clear of ${over.length > 1 ? "them" : "it"}).`, { pins: over.map((p) => p.t.id) });
  }
  // ?read= on a GET: the agent is shown what the answer holds. 1: all of it; list: that it is there, not what it says; or a
  // page, a section, a slide or files by name, as JSON.
  function shownTo(id, q, sub, rest) {
    let want = q.get("read");
    if (!want) return;
    try { want = JSON.parse(want); } catch { return; }
    if (want === 0) return unseen.look(id, { none: true });      // its list of versions
    if (sub === "sheet") return;                                 // asked there, once the range is known
    if (sub === "files") { const rel = decodeURIComponent(rest || ""), whole = { "project/canvas.json": /^(page|board|note) /, "project/tweaks.json": /^tweak /, "project/deck.json": /^(deck|slide|section)( |$)/, "whiteboard.json": /^(page|item) /, "doc.json": /^(tab |doc$)/ }[rel]; return unseen.look(id, { files: [rel], only: true, ...(whole ? { only: false, boxes: (b) => whole.test(b) } : {}) }); }
    const w = want && typeof want === "object" ? want : {}, type = store.get(id).type;
    if (w.title) return unseen.look(id, { only: true, boxes: (x) => x === "artifact" });      // get_artifact: how many of everything, and its title
    if (type === "whiteboard" && sub === "board" && want !== 1) {
      const b = store.readBoard(id).board, first = b.pages[0]?.id, held = w.section ? new Set([w.section, ...itemsIn(b, w.section)]) : null;
      const on = (k) => (held ? held.has(k) || ["from", "to"].some((e) => held.has(b.items[k]?.[e]?.item)) : (b.items[k]?.page ?? first) === (w.page || first));
      return unseen.look(id, { boxes: (x) => !x.startsWith("item ") || on(x.slice(5)) });
    }
    if (type === "design" && sub === "canvas" && w.page) {
      const { canvas: c } = store.readCanvas(id), on = (o) => (o?.page ?? c.pages[0]?.id) === w.page;
      return unseen.look(id, { boxes: (x) => x.startsWith("page ") || (x.startsWith("board ") && on(c.boards[x.slice(6)])) || (x.startsWith("note ") && on(c.notes?.[x.slice(5)])) });
    }
    if (type === "design") return unseen.look(id, { boxes: (x) => (sub === "tweaks" ? /^tweak / : /^(page|board|note) /).test(x) });
    if (type === "slides" && sub === "deck") { const d = store.readDeck(id).deck; return unseen.look(id, { ...(w.slide ? { boxes: (x) => !x.startsWith("slide ") || x === `slide ${w.slide}` } : {}), files: w.html ? d.slides.filter((s) => !w.slide || s.id === w.slide).map((s) => `project/${s.file}`) : false }); }
    if (type === "data") return unseen.look(id, { files: w.files !== false, boxes: (x) => !x.startsWith("doc rows/") && (w.draft || !x.startsWith("doc drafts/")) });
    if (type === "sheet") return unseen.look(id, { only: true, boxes: () => true });
    if (type === "motion" && sub === "motion" && want !== 1) return unseen.look(id, { part: motion.shows(id, w) });
    unseen.look(id, { files: false });
  }
  // A design out as one .html, its source or a PowerPoint, and its source back in.
  const designFiles = openDesignFiles({ store, ds, viewer: VIEWER, limits: uploads.zip, slides: slidesExport, exporter, origin: () => `http://127.0.0.1:${server.address()?.port}`, ...(webFetch ? { fetchWeb: webFetch } : {}) });
  // A PowerPoint file as a deck.
  const defaults = openDefaults({ store, dataDir });
  const dsSync = openDsSync({ ds });
  const pptxLimits = { ...uploads.zip, ...uploads.pptx };
  const deckIn = openDeckIn({ store, limits: pptxLimits }), docIn = openDocIn({ store, docs }), sheetIn = openSheetIn({ store, sheets });
  const docxIn = openDocxIn({ store, docs, comments, limits: { ...uploads.zip, ...uploads.docx } });
  const deckBack = openDeckBack({ store, comments, limits: pptxLimits });
  const viewing = new Map(), VIEWING_MS = 5 * 60000;     // deck id -> {slide, at, did: {label, slide, at}}: /viewing
  const pictureIn = openPictureIn({ store }), tokensIn = openTokensIn({ store, ds }), codeIn = openCodeIn({ store, code });
  // A version put back or an undo may take a board, a note or an item away: its comments' pins stay where it last was.
  const pinsStay = (id, fn) => { const was = store.spots(id), out = fn(); try { comments.left(id, store.goneSince(id, was)); } catch (e) { console.error(e); } return out; };
  // A design's, a whiteboard's or a deck's version after a write; a failure here never fails the write.
  // Turn a render into another type (lib/turn-into.mjs), loaded when first asked for. What it makes is new: no change card.
  const turnInto = { async turnInto(...a) { const t = (await import("./turn-into.mjs")).makeTurnInto({ store, docs, sheets, dash }); return changes.asNew(() => t.turnInto(...a)); } };
  const keepVersion = (id, author, { first, ...opts } = {}) => { try { return versions.record(id, author, first ? { first } : {}, opts); } catch (e) { console.error(e); return null; } };
  // mid: the page's own id for what was asked, so one asked again after its answer was lost gets the same render, unless
  // what it is made from was changed since.
  const midOf = (v) => (/^[\w-]{8,64}$/.test(v || "") ? String(v) : null), madeBy = (mid) => (mid ? store.list().find((a) => a.made === mid) : null);
  const turning = new Map(), imported = new Map();      // imported: what an import answered, by mid
  function turnOnce(id, body) {
    const mid = midOf(body.mid), key = `${id} ${body.to} ${mid}`;
    if (!mid) return turn(id, body, null);
    if (!turning.has(key)) turning.set(key, (async () => {
      const was = store.list().find((a) => a.origin?.made === mid && a.origin.duplicatedFrom === id);
      if (was && was.createdAt >= store.get(id).updatedAt) return { id: was.id, type: was.type, title: was.title, url: `/a/${encodeURIComponent(was.id)}`, left: [] };
      return turn(id, body, mid);
    })().finally(() => turning.delete(key)));
    return turning.get(key);
  }
  // A copy of a render. The page's mark (mid) goes on last, so one a crash cut short is never taken for the copy; asked
  // twice at once, both hear of the same one.
  const copying = new Map();
  function copyOnce(id, mid) {
    const key = `${id} ${mid}`;
    if (!mid) return copyOf(id, null);
    if (!copying.has(key)) {
      const there = madeBy(mid);
      if (there?.origin?.duplicatedFrom === id && there.createdAt >= store.get(id).updatedAt) return withUrl(there);
      copying.set(key, copyOf(id, mid).finally(() => copying.delete(key)));
    }
    return copying.get(key);
  }
  async function copyOf(id, mid) {
    const a = store.duplicate(id);
    let files = null;
    try {
      // Shared saved data and shared files come along; nobody's personal ones and no permission do.
      runtime.storage.copyShared(id, a.id);
      files = gate.shared ? null : await runtime.files.copyShared(id, a.id);
      if (mid) store.markMade(a.id, mid);
    } catch (e) { store.unmake(a.id); throw e; }
    unseen.made(a.id);
    hub.emit({ type: "created", id: a.id });
    // its files hold the original's title, which the next write to them would give back
    ({ data: dash, "design-system": ds })[a.type]?.syncTitle(a.id);
    return { ...withUrl(a), ...(files ? { files } : {}) };
  }
  // A code render that is a Markdown file: {markdown}, else null.
  const markdownIn = async (id) => { const c = await code.read(id); return c.kind === "code" && c.language === "markdown" ? { markdown: c.text } : null; };
  async function turn(id, body, mid) {
    const author = versions.authorOf(body), from = store.get(id).type;
    // a dashboard's page is read first, and a doc's diagrams are drawn (or the page that asks sends them along, drawn
    // there: lib/doc-sent.mjs); the rest is made all at once
    const page = from === "data" && ["doc", "slides"].includes(body.to) ? await pageTake.take(id, { params: body.params, w: body.to === "doc" ? 820 : 900 })
      : from === "code" ? await markdownIn(id) : null;
    const diagrams = from === "doc" && body.to === "slides" ? await docs.diagramsOf(id, body.pictures) : null;
    const r = await turnInto.turnInto(id, body.to, { author, page, diagrams, mid, ...(from === "slides" ? { vars: systemOf(id).vars } : {}) });
    keepVersion(r.id, author, { first: true });      // no edit joins it
    if (author.kind === "agent") unseen.made(r.id);
    hub.emit({ type: "created", id: r.id });
    return r;
  }
  // Whether ops may take away something of the person's (versions.record's apart): an agent's that remove, replace a
  // whole file or write words over, and anyone's that replace a file without saying what they read of it.
  const takes = (ops, author) => ops.some((o) => {
    const op = String(o?.op || ""), set = o?.set && typeof o.set === "object" ? o.set : o || {};
    if (/\.html$/.test(op) && o.base == null) return true;
    return author.kind === "agent" && (/\.(html|remove)$|^table\.cells$/.test(op) || (/\.update$/.test(op) && ["text", "title", "label", "notes", "d"].some((k) => k in set)));
  });
  // Files written straight on disk: one version for a burst of them.
  const diskTimers = new Map();
  const diskVersion = (id) => {
    clearTimeout(diskTimers.get(id));
    diskTimers.set(id, setTimeout(() => { diskTimers.delete(id); locked(id, () => keepVersion(id, ON_DISK)); }, 300));
  };
  // A design system's files written straight on disk: tokens.css, the manifest and the cards follow, once the burst is
  // over. A change to one of those starts nothing.
  const diskSystem = (id, rel) => {
    if (!rel.startsWith("project/") || GENERATED(rel.slice(8))) return;
    try { if (store.get(id).type !== "design-system") return; } catch { return; }
    const key = `${id} system`;
    clearTimeout(diskTimers.get(key));
    diskTimers.set(key, setTimeout(() => { diskTimers.delete(key); locked(id, () => ds.refresh(id)).catch((e) => console.error(e)); }, 300));
  };
  const watchers = [];
  if (watch) {
    watchers.push(watchArtifacts(store.artifactsDir, {
      // comments.json written by hand: the pages read it again.
      emit: (evt) => {
        hub.emit(evt);
        if (evt.path === "comments.json") hub.emit({ type: "comments", id: evt.id, thread: null, change: "file" });
        // (a doc's text: what waits on it may stand elsewhere now)
        if (/^doc\/[^/]+\.md$/.test(evt.path)) hub.emit({ type: "changed", id: evt.id, path: "doc/suggestions.json" });
        diskSystem(evt.id, evt.path);
      },
      skip: (id, rel) => store.wroteRecently(id, rel),
      onOwnChange: (id, rel) => { store.touch(id); if (rel !== "comments.json" && rel !== "timer.json") diskVersion(id); },
    }));
    if (canvasesDir && fs.existsSync(canvasesDir)) watchers.push(watchArtifacts(canvasesDir, { emit: hub.emit }));
  }

  const withUrl = (a) => ({ ...a, url: `/a/${encodeURIComponent(a.id)}` });
  // A copy names what it was made from: {id, title, url}, its title as it is now; url is null once that one is gone
  // (its title as it was then), and nothing is said when neither is known.
  // A folder deleted while its render was in the trash is gone: the render is in none.
  const inFolder = () => {
    let ids = null;
    try { ids = folders.ids(); } catch {}
    return ({ folder, ...a }) => (folder && (!ids || ids.has(folder)) ? { ...a, folder } : a);
  };
  const withBase = (a) => {
    const from = a.origin?.duplicatedFrom;
    if (!from) return a;
    let src = null;
    try { src = store.get(from); } catch {}
    const title = src?.title || a.origin.title || store.listTrash().find((t) => t.id === from)?.title;
    return title ? { ...a, basedOn: { id: from, title, url: src ? withUrl(src).url : null } } : a;
  };
  // The design system a design, a deck or a dashboard uses, by name: uses: {id, title, url,
  // before?: it keeps the look it had there (lib/ds.mjs earlier)}. A design system says where it
  // is synced from: synced: {name, at}.
  const withSystem = (a) => {
    try {
      const part = (rel) => JSON.parse(fs.readFileSync(path.join(store.rootOf(a.id), rel), "utf8"));
      if (a.type === "design-system") { const s = syncedFrom(part(DS_INDEX)); return s ? { ...a, synced: s } : a; }
      const its = a.type === "data" ? part("project/dash/look.json").system : { designSystem: a.designSystem, look: a.systemLook }, s = its?.designSystem ? store.get(its.designSystem) : null;
      return s?.type === "design-system" ? { ...a, uses: { id: s.id, title: s.title, url: withUrl(s).url, ...(a.type !== "sheet" && ds.earlier(s.id, its.look) ? { before: true } : {}) } } : a;
    } catch { return a; }
  };
  // A dashboard's design system is in its look (dash/look): put there or taken out, its tweaks kept. Nothing to write when
  // it is the one it has. look: by which rules it takes the system's look (store.mjs systemLook), sys left out: on the one it has.
  function dashOn(id, sys, by = null, client = null, fresh = false, look = undefined) {
    if (sys != null) {
      let d = null;
      try { d = typeof sys === "string" ? store.get(sys) : null; } catch {}
      if (!d) throw new StoreError(400, typeof sys === "string" ? `no design system ${sys}` : "designSystem is a design system's id, or null");
      if (d.type !== "design-system") throw new StoreError(400, `${sys} is a ${d.type}, not a design system`);
    }
    let had = {};
    try { had = JSON.parse(fs.readFileSync(path.join(store.rootOf(id), "project/dash/look.json"), "utf8")) || {}; } catch {}
    const now = had.system?.designSystem ?? null, number = look === undefined ? {} : { look: look === "now" ? LOOK_NOW : Number(look) || 1 }, tweaks = had.tweaks ? { tweaks: had.tweaks } : {};
    if (sys === undefined && !now) throw new StoreError(400, "systemLook goes with a dashboard that is on a design system");
    if (sys === undefined || (now === sys && look !== undefined)) return dash.write(id, [{ op: "set", path: "dash/look", data: { system: { designSystem: now, ...(had.system.classes ? { classes: true } : {}), ...number }, ...tweaks } }], { ...(by ? { author: by } : {}) });
    if (now === sys) return;
    dash.write(id, [{ op: "set", path: "dash/look", data: sys ? { system: { designSystem: sys, ...number, ...(by || fresh ? { classes: true } : {}) }, ...tweaks } : had.tweaks ? { system: { name: "Default look" }, ...tweaks } : {} }], { ...(by ? { author: by } : {}), ...(client ? { client } : {}) });
  }
  // The page of one render as it is sent: with its own title, words, picture and tab icon (lib/page-head.mjs). null when
  // anything about it can't be read: the page alone does then.
  let shell = null;
  function renderPage(a, file, req) {
    try {
      const at = fs.statSync(file).mtimeMs;
      if (shell?.at !== at) shell = { at, html: fs.readFileSync(file, "utf8") };
      const pub = publicUrl(env), base = `${pub ? pub.href.replace(/\/+$/, "") : `http://${req.headers.host}`}/a/${encodeURIComponent(a.id)}`;
      return pageHead(shell.html, { type: a.type, kind: a.kind, icon: a.icon, title: a.title, words: search.firstWords(a.id), url: base, picture: thumbs.browser ? `${base}/picture.jpg` : null, app: { manifest: manifestUrl(a.id), icon: appIcon(a.type) } });
    } catch (e) { console.error(`page of ${a.id}:`, e.message); return null; }
  }
  // In the gallery, the board set as an artifact's thumbnail: its size, its file, and its picture once taken.
  const withCover = (a) => {
    if (a.type === "design-system") {
      const p = a.preview;
      return p?.cover ? { ...a, thumbnail: { board: "Cover", w: 960, h: p.coverH || 288, src: `/a/${encodeURIComponent(a.id)}/files/project/components/Cover/preview.html?frame=${encodeURIComponent(p.theme || "light")}&cover=1` } } : a;
    }
    if (a.type === "data") {
      const url = thumbs.coverDash?.(a.id) || null;
      // The dark picture is taken after the light one; until then a dark home shows the light one.
      const urlDark = url ? thumbs.coverDash?.(a.id, { dark: true }) || null : null;
      return url ? { ...a, thumbnail: { board: "index.html", w: 1280, h: 800, src: `/a/${encodeURIComponent(a.id)}?embed=1`, url, ...(urlDark ? { urlDark } : {}) } } : a;
    }
    if (a.type === "code") {
      // Code that doesn't compile draws nothing: its card shows its first lines and says so, not a white picture.
      if (code.broken(a.id)) return { ...a, broken: true };
      const url = thumbs.coverCode?.(a.id) || null;
      return url ? { ...a, thumbnail: { board: "preview", w: 1280, h: 800, src: `/a/${encodeURIComponent(a.id)}?embed=1`, url } } : a;
    }
    if (a.type === "motion") {
      const url = thumbs.coverMotion?.(a.id) || null;
      return url ? { ...a, thumbnail: { board: "preview", w: a.preview.motion.size[0], h: a.preview.motion.size[1], src: url, url, picture: true } } : a;
    }
    if (a.type === "slides") {
      const t = store.thumbnailOf(a.id, a.thumbnail || null);
      const { thumbnail, ...rest } = a;
      return t ? { ...rest, thumbnail: { ...t, url: thumbs.cover(a.id, t.board) } } : rest;
    }
    // A design with none set: its first board, as a link to it shows (lib/thumbs.mjs pictureJob), not its boards as
    // blank sheets. (auto: none was set, so its board menu doesn't say it is the thumbnail.)
    if (!a.thumbnail && a.type === "design") {
      const file = firstBoardOf(a.id), t = file && store.thumbnailOf(a.id, file);
      return t ? { ...a, thumbnail: { ...t, url: thumbs.cover(a.id, file), auto: true } } : a;
    }
    if (!a.thumbnail) return a;
    const t = store.thumbnailOf(a.id, a.thumbnail);
    if (!t) { const { thumbnail, ...rest } = a; return rest; }
    return { ...a, thumbnail: { ...t, url: thumbs.cover(a.id, a.thumbnail) } };
  };
  // A design's first board: the top left one of the page it opens on.
  function firstBoardOf(id) {
    try {
      const { canvas } = store.readCanvas(id), page = canvas.launch?.page || canvas.pages?.[0]?.id, all = Object.entries(canvas.boards || {});
      const on = all.filter(([, b]) => (b?.page ?? canvas.pages?.[0]?.id) === page).sort(([, p], [, q]) => p.y - q.y || p.x - q.x);
      return (on[0] || all[0])?.[0] || null;
    } catch { return null; }
  }

  // One canvas edit at a time per artifact: each batch reads the latest canvas.json and writes it back before
  // the next one starts.
  const locks = new Map();
  function locked(id, fn) {
    const prev = locks.get(id) || Promise.resolve();
    const run = prev.then(fn, fn);
    const tail = run.catch(() => {});
    locks.set(id, tail);
    tail.then(() => { if (locks.get(id) === tail) locks.delete(id); });
    return run;
  }

  // A page's batches of ops, each applied once (lib/batches.mjs): apply(ops, batch) -> the answer, sent(answer) tells the
  // others. Of several, one that is refused leaves the rest to go on (one that joins others goes on as its parts), and
  // the answer is the last one's. A server that can't write, or can't read the files right now (again), stops there:
  // what is left comes again. {batches: []} only asks whether an edit could be saved.
  const batches = openBatches({ rootOf: store.rootOf });
  // A render an agent made right after working on a whiteboard, its call naming nothing it is made from (create_artifact
  // made_from): said made from that whiteboard once what it holds is about what the whiteboard holds (a few of its own
  // words in it), within the hour. One that never is stays as made.
  const guesses = new Map(), guessTimers = new Map(), GUESS_MS = 3600000;
  const COMMON = new Set("with that this from your have will what when where which their there they them then than into about also more some only just make made like each other these those page pages screen button click here back next done open close show name title text".split(" "));
  const wordsIn = (s, into = new Set()) => { for (const w of String(s).toLowerCase().match(/[\p{L}][\p{L}\p{N}'-]{3,}/gu) || []) if (!COMMON.has(w)) into.add(w); return into; };
  function guessed(id) {
    const g = guesses.get(id);
    if (!g) return;
    let a, src;
    try { a = store.get(id); src = store.get(g.from); } catch { guesses.delete(id); return; }
    if (a.origin || Date.now() - g.at > GUESS_MS || src.type !== "whiteboard") { guesses.delete(id); return; }
    const theirs = new Set();
    try { for (const it of Object.values(store.readBoard(src.id).board.items || {})) for (const k of ["text", "title", "label"]) if (typeof it?.[k] === "string") wordsIn(it[k], theirs); } catch { return; }
    wordsIn(src.title, theirs);
    const ours = new Set();
    try {
      for (const f of store.listFiles(id)) if (/\.(html|json|md|txt|jsx?|tsx?|css)$/i.test(f.path) && f.size < 2e6) wordsIn(withoutTags(withoutParts(fs.readFileSync(path.join(store.rootOf(id), f.path), "utf8"), ["script", "style"])), ours);
    } catch { return; }
    let n = 0;
    for (const w of theirs) if (ours.has(w)) n++;
    if (n < 3 || n < 0.2 * Math.min(theirs.size, 60)) return;
    guesses.delete(id);
    store.madeFrom(id, src);
    hub.emit({ type: "created", id, from: src.id });
  }
  const emitted = hub.emit;
  hub.emit = (evt) => {
    emitted(evt);
    if (evt?.type !== "changed" || !guesses.has(evt.id)) return;
    clearTimeout(guessTimers.get(evt.id));
    guessTimers.set(evt.id, setTimeout(() => { guessTimers.delete(evt.id); guessed(evt.id); }, 400).unref?.() ?? null);
  };

  // An artboard's file by a hash of what it holds, null when it isn't there.
  function boardHash(id, rel) {
    try { return crypto.createHash("sha1").update(fs.readFileSync(path.join(store.rootOf(id), rel))).digest("hex").slice(0, 12); } catch { return null; }
  }

  async function applyBatches(id, body, apply, again, sent = () => {}) {
    const list = batches.listOf(body);
    const many = list.length > 1 || !!list[0]?.else;
    const page = typeof body.client === "string" ? body.client.slice(0, 64) : null;
    if (!list.length) { await locked(id, () => batches.check(id)); return again(); }
    let r = null, err = null;
    while (list.length) {
      const b = list.shift();
      if (!Array.isArray(b.ops)) throw new StoreError(400, "ops is a list of operations");
      try {
        r = await locked(id, () => batches.once(id, b.batch, () => apply(b.ops, b), again, { left: b.left, page }));
        if (!r.repeated) sent(r);
      } catch (e) {
        if (!many || !(e.status < 500) || e.data?.again) throw e;
        err = e;
        if (b.else) { await locked(id, () => batches.split(id, b.batch)); list.unshift(...b.else); }
      }
    }
    if (!r && err) throw err;
    return r || again();
  }

  async function api(req, res, p) {
    const m = req.method;
    if (p === "/api/made") {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, madeSince(new URL(req.url, "http://x").searchParams.get("since"), store.metas()));
    }
    if (p === "/api/artifacts") {
      if (m === "GET") return json(res, 200, store.list().map(inFolder()).map((a) => withCover(withUrl(a))));
      if (m === "POST") {
        const body = await readJsonBody(req);
        // The hosted site keeps no code renders yet: said here, before one is made and lost.
        if (!codeRenders && ["code", "html", "react", "svg", "mermaid", "part"].includes(body.type)) throw new StoreError(400, "Code renders work in OpenRender on your own computer. The hosted site doesn't keep them yet.");
        if (!codeRenders && ["motion", "animation"].includes(body.type)) throw new StoreError(400, "Animations work in OpenRender on your own computer. The hosted site doesn't keep them yet.");
        // The design system a new design or deck starts on: the one asked for (null: none), else the default, if there is one.
        // A web page or a React component takes one only when it is asked for: one made before has its own styles.
        const ground = ["design", "slides", "motion", "animation"].includes(body.type), page = (body.type === "code" && ["html", "react", undefined].includes(body.kind)) || ["whiteboard", "doc", "sheet", "data", "dashboard"].includes(body.type);
        if (body.designSystem != null && !ground && !page) throw new StoreError(400, `a design system goes with a design, slides, a doc, a sheet, a dashboard, a whiteboard, an animation or a web page, not with a ${body.type}`);
        const system = page ? body.designSystem ?? null : !ground ? null : body.designSystem !== undefined ? body.designSystem : defaults.get().designSystem?.id || null;
        // Asked again because no answer came: the same one.
        const mid = midOf(body.mid), there = madeBy(mid);
        if (there) return json(res, 201, withUrl(there));
        // from: the render it is made from (a whiteboard a design comes out of): its Related list and its page say so.
        // One that isn't here (gone, or never was) makes it without.
        let src = null;
        if (typeof body.from === "string") try { src = store.get(body.from); } catch {}
        // fromGuess: the whiteboard an agent worked on last, the call naming none: said only once it is so (guessed).
        const guess = !src && typeof body.fromGuess === "string" ? body.fromGuess : null;
        let a = store.create({ type: body.type, title: body.title, kind: body.kind, language: body.language, about: body.about, timeZone: body.timeZone, ...(src ? { origin: { duplicatedFrom: src.id, title: src.title, empty: true } } : {}) });
        try {
          if (system && a.type === "data") { dashOn(a.id, system, agentNameOf(req.headers["x-openrender-agent"]) ? versions.authorOf({ as: "agent", name: agentNameOf(req.headers["x-openrender-agent"]) }) : null, null, true); a = { ...store.get(a.id), designSystem: system }; }
          else if (system) a = store.update(a.id, { designSystem: system });
          // Its colours and type come from the system then, so it starts with none of its own.
          if (system && a.type === "motion") motion.ops(a.id, [{ op: "doc.set", set: { theme: null } }], { author: versions.person });
          if (mid) store.markMade(a.id, mid);
        } catch (e) { store.unmake(a.id); throw e; }
        unseen.made(a.id);
        if (guess) guesses.set(a.id, { from: guess, at: Date.now() });
        hub.emit({ type: "created", id: a.id, ...(src ? { from: src.id } : {}) });
        return json(res, 201, withUrl(a));
      }
      return fail(res, 405, "use GET or POST");
    }
    if (p === "/api/room" && !secret) {
      if (m !== "GET" && m !== "POST") return fail(res, 405, "use GET or POST");
      if (m === "GET") return json(res, 200, await room.look());
      const b = await readJsonBody(req);
      return json(res, 200, await room.free(b.free, { days: b.days ?? 30 }));
    }
    if (p === "/api/trash") {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.listTrash().map((t) => { const n = runtime.files.countIn(path.join(dataDir, "trash", t.trashId)); return n ? { ...t, files: n } : t; }));
    }
    // A page an agent is building, on this computer, as a picture (lib/look.mjs pageHere). The hosted site has no such pages.
    if (p === "/api/look") {
      if (m !== "GET") return fail(res, 405, "use GET");
      if (!codeRenders) return fail(res, 400, "url works with OpenRender on your own computer, not on the hosted site");
      const q = new URL(req.url, "http://x").searchParams;
      const left = new AbortController();
      res.on("close", () => { if (!res.writableEnded) left.abort(); });
      const r = await looker.look(null, { url: q.get("url") || "", ...Object.fromEntries(["part", "width", "format", "steps"].map((k) => [k, q.get(k)]).filter(([, v]) => v)) }, left.signal);
      return json(res, 200, { ...r, image: r.image.toString("base64") });
    }
    if (p === "/api/search") {
      if (m !== "GET") return fail(res, 405, "use GET");
      const q = new URL(req.url, "http://x").searchParams;
      const types = typesOf(q.get("type"));
      const archived = own({ true: true, 1: true, false: false, 0: false }, q.get("archived")) ?? null;
      const r = await search.search(q.get("q") || "", {
        types, archived, folder: q.get("folder") ? folders.find(q.get("folder")).id : null, limit: Math.min(200, Number(q.get("limit")) || 50),
        pinned: q.get("pinned") === "1", mine: q.get("mine") === "1", since: Number(q.get("since")) || 0,
      });
      return json(res, 200, { ...r, results: r.results.map(inFolder()).map(withUrl) });
    }
    const fm = p.match(/^\/api\/folders(?:\/(.+))?$/);
    if (fm) {
      if (!fm[1] && m === "GET") return json(res, 200, folders.list());
      if (!fm[1] && m !== "POST") return fail(res, 405, "use GET or POST");
      if (fm[1] && m !== "PATCH" && m !== "DELETE") return fail(res, 405, "use PATCH or DELETE");
      const f = !fm[1] ? folders.create(await readJsonBody(req)) : m === "PATCH" ? folders.update(fm[1], await readJsonBody(req)) : folders.remove(fm[1]);
      hub.emit({ type: "folders" });
      return json(res, fm[1] ? 200 : 201, f);
    }
    if (p === "/api/defaults") {
      if (m === "GET") return json(res, 200, defaults.get());
      if (m !== "PUT") return fail(res, 405, "use GET or PUT");
      const d = defaults.set(await readJsonBody(req));
      hub.emit({ type: "defaults" });
      return json(res, 200, d);
    }
    if (p === "/api/artifacts/import") {
      if (m !== "POST") return fail(res, 405, "use POST with the file (a design's .zip, a PowerPoint .pptx, a Word .docx, a Markdown .md, an Excel .xlsx, a .csv or a Figma tokens .json) as the body");
      const q = new URL(req.url, "http://x").searchParams;
      const buf = await readBody(req, MAX_IMPORT);
      // Sent again because no answer came: the same render, not another one.
      const mid = midOf(q.get("mid")), there = madeBy(mid);
      if (there) return json(res, 201, { skipped: [], notes: [], made: [there.id], ...imported.get(mid), ...withUrl(there) });
      if (q.get("file") != null) q.set("file", q.get("file").replace(/[\u0000-\u001f\u007f]/g, "").trim());
      const named = q.get("file");
      if (named && !/\.(zip|pptx|ppsx|potx|pptm|ppsm|potm|md|markdown|mdown|mkdn?|mdwn|xlsx|csv|tsv|docx|docm|dotx|txt|json|tokens|html?|jsx|tsx|mermaid|mmd|png|jpe?g|gif|webp|svg|avif|bmp)$/i.test(named)) return fail(res, 400, `${named.split(/[\\/]/).pop().slice(0, 80) || "This file"} isn't a kind of file OpenRender brings in: a design's .zip, a PowerPoint .pptx, a Word .docx, a Markdown .md or a .txt, an Excel .xlsx, a .csv or .tsv, a Figma tokens .json, ${codeRenders ? "a web page .html, a component .jsx or .tsx, " : ""}or a picture`);
      if (!codeRenders && isCodeFile(named)) return fail(res, 400, `A ${/\.html?$/i.test(named) ? "web page" : /sx$/i.test(named) ? "React component" : "Mermaid diagram"} comes in only in OpenRender on your own computer. Here, give your agent the file and ask it for a design or a dashboard made from it.`);
      // (an empty text file is an empty doc)
      if (!buf.length && !/\.(md|markdown|mdown|mkdn?|mdwn|txt)$/i.test(named || "")) return fail(res, 400, `The file ${(named || "").split(/[\\/]/).pop().slice(0, 80)} is empty`.replace(/ {2}/, " "));
      if (/\.(zip|pptx|ppsx|potx|pptm|ppsm|potm|docx|docm|dotx|xlsx)$/i.test(named || "") && isCut(buf)) return fail(res, 400, `The file ${named.split(/[\\/]/).pop().slice(0, 80)} stops halfway: its end is missing. Download or copy it again, then bring it in.`);
      // A PowerPoint name on something else (a text file renamed): said as that, not as a design's .zip it isn't
      if (/\.(pptx|ppsx|potx|pptm|ppsm|potm)$/i.test(named || "") && !isPptx(buf, pptxLimits)) return fail(res, 400, `The file ${named.split(/[\\/]/).pop().slice(0, 80)} isn't a PowerPoint file. It may be another kind of file given a PowerPoint name.`);
      // A Word name on something else is said as that, as a PowerPoint name is.
      if (/\.(docx|docm|dotx)$/i.test(named || "") && !isDocx(buf, pptxLimits)) return fail(res, 400, `The file ${named.split(/[\\/]/).pop().slice(0, 80)} isn't a Word file. It may be another kind of file given a Word name.`);
      const word = /\.(docx|docm|dotx)$/i.test(named || "") || (!named && !isPptx(buf, pptxLimits) && isDocx(buf, pptxLimits));
      // A plain text file is a doc of its words as they are, unless it is plainly a table: a sheet.
      const txt = /\.txt$/i.test(named || ""), table = txt && tableText(buf);
      const from = isMarkdown(q.get("file")) || (txt && !table) ? docIn : isSheetFile(q.get("file")) || table ? sheetIn : word ? docxIn : isPicture(named) ? pictureIn : isTokensFile(named) ? tokensIn : isCodeFile(named) ? codeIn : isPptx(buf, pptxLimits) ? deckIn : designFiles;
      const file = bareName(q.get("file")), author = versions.authorOf({ as: q.get("as"), name: q.get("name") });
      const order = ["dmy", "mdy"].includes(q.get("order")) ? q.get("order") : null;
      // A Word file of a doc here, come back from someone: onto that doc, its tracked changes as suggestions and its new
      // comments as comments, by who made them in Word, for the person to accept or reject (lib/docx-in.mjs back). One
      // with neither comes in as a new doc, to compare.
      // new=1: a render of its own all the same (Open as a new one instead). A page sends a retry id (mid) with every
      // import: one come back is told apart by what it holds (lib/docx-in.mjs, sheets: brought back twice, nothing twice).
      const asNew = q.get("new") === "1";
      // An agent that gives it a title of its own means a new one: last month's file as this month's.
      const title = author.kind === "agent" ? (q.get("title") || "").trim().toLowerCase() : "";
      const onto = (h) => { if (!h || !title) return h; try { return store.get(h).title.trim().toLowerCase() === title ? h : null; } catch { return h; } };
      const home = from === docxIn && !asNew ? onto(docxIn.sourceOf(buf)) : null;
      // An Excel file of a sheet here, come back: beside that sheet as the changes made in it, for the person to take or
      // leave there, and its comments as comments; not a second sheet. One that changed nothing comes in as a new sheet.
      const sheetHome = from === sheetIn && !asNew ? onto(sheetBackOf(buf)) : null;
      let whyNew = "";
      if (sheetHome) {
        const r = await locked(sheetHome, () => backOnto(sheetHome, buf, { file, author }));
        if (r.back || r.comments) return json(res, 200, { ...withUrl(store.get(sheetHome)), ...r });
        whyNew = r.asNew ? `${r.asNew}. It came in as a new sheet.` : "";
      }
      if (home) {
        const r = docxIn.back(home, buf, { author });
        if (r.suggestions || r.comments || r.replies || r.resolved || r.already || (r.back && r.notes?.length)) return json(res, 200, { ...withUrl(store.get(home)), skipped: [], ...r });
      }
      // A deck's own PowerPoint, come back from someone: onto that deck. What they changed in its words waits there, slide
      // by slide, for the person to take or leave; their comments are comments on their slides (lib/deck-back.mjs).
      const homeDeck = from === deckIn && !asNew ? onto(deckBack.sourceOf(buf)) : null;
      if (homeDeck) {
        const r = await deckBack.back(homeDeck, buf, { name: String(q.get("file") || "").split(/[\\/]/).pop().slice(0, 200) });
        if (r.edits) hub.emit({ type: "changed", id: homeDeck, path: "pptx/back.json" });
        return json(res, 200, { ...withUrl(store.get(homeDeck)), skipped: [], ...r });
      }
      const r = await changes.asNew(() => from.bring(buf, { title: q.get("title"), file, name: q.get("file"), author, order, ask: q.get("ask") === "1", plain: txt && !table, there: q.get("there") === "1" }));
      if (r.ask) return json(res, 200, { ask: r.ask });      // a sheet's dates: asked first, nothing made
      if (whyNew) r.notes = [whyNew, ...(r.notes || [])];
      // in the folder that is open, where it is still there
      const folder = q.get("folder") && folders.list().find((f) => f.id === q.get("folder"));
      try {
        if (mid) store.markMade(r.id, mid);
        if (folder) store.update(r.id, { folder: folder.id });
      } catch (e) { for (const x of r.made || [r.id]) store.unmake(x); throw e; }
      if (mid) { imported.set(mid, r); if (imported.size > 50) imported.delete(imported.keys().next().value); }
      keepVersion(r.id, r.by || author, { first: true });
      for (const id of [r.designSystem, r.id]) if (id) { unseen.made(id); hub.emit({ type: "created", id }); }
      return json(res, 201, { ...withUrl(store.get(r.id)), ...r });
    }
    // A talk's channel (lib/talk.mjs): what one page on it says, the others hear.
    const tk = p.match(/^\/api\/talk\/([^/]+)(\/events)?$/);
    if (tk) {
      const topic = tk[1], me = new URL(req.url, "http://x").searchParams.get("me") || "";
      if (!TOPIC.test(topic) || !ME.test(me)) return fail(res, 400, "no such talk");
      if (tk[2]) { if (m !== "GET") return fail(res, 405, "use GET"); return talks.listen(req, res, topic, me); }
      if (m !== "POST") return fail(res, 405, "use POST");
      const word = talkWord(await readJsonBody(req, 2048));
      if (!word) return fail(res, 400, "a talk's word is at, go, hello, end or talk");
      if (!talks.say(topic, me, word)) return fail(res, 410, "this talk is over");
      return json(res, 200, { ok: true });
    }
    const tm = p.match(/^\/api\/trash\/([^/]+)(\/restore)?$/);
    if (tm) {
      const tid = decodeURIComponent(tm[1]);
      if (tm[2]) {
        if (m !== "POST") return fail(res, 405, "use POST");
        const a = store.restore(tid);
        hub.emit({ type: "created", id: a.id });
        return json(res, 200, withUrl(a));
      }
      if (m !== "DELETE") return fail(res, 405, "use DELETE, or POST .../restore");
      return json(res, 200, store.purge(tid));
    }
    const mm = p.match(/^\/api\/artifacts\/([^/]+)(?:\/(duplicate|opened|activity|storage|files|canvas|board|comments|thumbs|tweaks|export|timer|selected|doc|deck|sheet|dash|ds|code|motion|system|versions|agent|turn-into|together|related|runtime|look|talk|pptx-back|viewing)(?:\/(.*))?)?$/);
    if (!mm) return fail(res, 404, "no such route");
    const [, id, sub, rest] = mm;
    if (m === "GET" && req.url.includes("read=")) { store.get(id); shownTo(id, new URL(req.url, "http://x").searchParams, sub, rest); }
    if (sub === "runtime") return runtime.handle(req, res, id, rest, { json, readJsonBody, readBody, dropBody, sendFile, attachment });
    // A deck's talk channel, for its presenter and the same person's phone (lib/talk.mjs, viewer/talk.js).
    if (sub === "talk" && !rest) {
      if (m !== "GET") return fail(res, 405, "use GET");
      if (store.get(id).type !== "slides") return fail(res, 400, `${id} isn't a deck`);
      // ?start=1: a talk starts (the presenter), its ticket and name; ?ticket=: a phone's way to that talk's name
      const q = new URL(req.url, "http://x").searchParams, n = talks.names(id, { start: q.get("start") === "1", ticket: q.get("ticket") });
      if (!n) return fail(res, 410, "that talk is over");
      return json(res, 200, { via: "local", ...n });
    }
    if (sub === "comments") return commentsApi(req, res, id, rest);
    if (sub === "doc") return docApi(req, res, id, rest);
    if (sub === "sheet") return sheetApi(req, res, id, rest);
    if (sub === "dash") return dashApi(req, res, id, rest);
    if (sub === "ds") return dsApi(req, res, id, rest);
    if (sub === "code") return codeApi(req, res, id, rest);
    if (sub === "motion") return motionApi(req, res, id, rest);
    if (sub === "system" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      store.get(id);
      return json(res, 200, systemOf(id));
    }
    if (sub === "selected" && rest == null) {
      store.get(id);
      const t = Date.now(), had = selected.get(id);
      if (m === "GET") return json(res, 200, had && t - had.at < SELECTED_MS ? { items: had.items, ago: t - had.at } : { items: [] });
      if (m !== "PUT") return fail(res, 405, "use GET or PUT");
      if (req.headers["x-openrender-session"]) return fail(res, 403, "the page says what the person selected; an agent doesn't");
      const body = await readJsonBody(req);
      const items = (Array.isArray(body?.items) ? body.items : []).filter((x) => typeof x === "string" && x.trim()).slice(0, 20).map((x) => x.slice(0, 200));
      if (selected.size > 500) selected.clear();
      // ago: said a while back (the hosted site passes on what the open page answered: site/lib/supabase/ask-page.mjs)
      const ago = Math.min(Math.max(Number(body?.ago) || 0, 0), SELECTED_MS);
      if (items.length) selected.set(id, { items, at: t - ago }); else selected.delete(id);
      return json(res, 200, { items });
    }
    if (sub === "timer" && rest == null) {
      if (m === "GET") return json(res, 200, { timer: timerNow(store.readTimer(id)), now: Date.now() });
      if (m !== "POST") return fail(res, 405, "use GET or POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req);
      let t;
      try { t = applyTimer(store.readTimer(id), body); } catch (e) { if (e instanceof TimerError) throw new StoreError(400, e.message); throw e; }
      store.writeTimer(id, t);
      const out = { timer: timerNow(t), now: Date.now() };
      hub.emit({ type: "timer", id, ...out });
      return json(res, 200, out);
    }
    if (sub === "tweaks" && rest == null) {
      const a = store.get(id);
      if (a.type !== "design") throw new StoreError(400, `${id} is a ${a.type}; this tool works on designs`);
      if (m === "GET") return json(res, 200, store.readTweaks(id));
      if (m !== "PUT" && m !== "PATCH") return fail(res, 405, "use GET, PUT or PATCH");
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req);
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = m === "PUT" ? ownWrite(id, versions.authorOf(body.as == null ? { as: "agent", name: body.name } : body), () => store.setTweaks(id, body.tweaks)) : store.setTweakValues(id, body);
      keepVersion(id, versions.authorOf(m === "PUT" && body.as == null ? { as: "agent", name: body.name } : body));
      hub.emit({ type: "changed", id, path: r.path, ...(client ? { client } : {}) });
      return json(res, 200, r);
    }
    if (sub === "deck" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.readDeck(id, { withTexts: new URL(req.url, "http://x").searchParams.get("texts") === "1" }));
    }
    // A doc's deck and its doc changed since (lib/turn-into.mjs docChanges): GET what changed, null for nothing;
    // POST {do: "plan", pictures?} the ops that take it in (the page applies them, so its undo has them), then
    // {do: "done", hash} once they are in, or {do: "no", hash} when the person said no: not said again for that doc.
    if (sub === "deck" && rest === "doc") {
      const t = (await import("./turn-into.mjs")).makeTurnInto({ store, docs, sheets, dash });
      if (store.get(id).type !== "slides") throw new StoreError(400, `${id} is not a deck`);
      if (m === "GET") return json(res, 200, { changes: t.docChanges(id) });
      if (m !== "POST") return fail(res, 405, "use GET or POST");
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const body = await readJsonBody(req, 8 << 20);
      if (body.do === "plan") {
        const c = t.docChanges(id);
        if (!c) return json(res, 200, { ops: [] });
        const diagrams = await docs.diagramsOf(c.doc.id, body.pictures).catch(() => null);
        return json(res, 200, t.planDocChanges(id, { diagrams }));
      }
      if (body.do === "done" || body.do === "no") return json(res, 200, t.followDone(id, { hash: body.hash, dismissed: body.do === "no" }));
      throw new StoreError(400, 'do is "plan", "done" or "no"');
    }
    if (sub === "deck" && rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      if (!Array.isArray(body.ops) && !Array.isArray(body.batches)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"slide.add\", ...}]}");
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      let named = null;       // the name it takes from its first heading, for the page that wrote it (the hosted site has no live events)
      const r = await applyBatches(id, body,
        (ops) => { const out = ownWrite(id, versions.authorOf(body), () => store.deckOps(id, ops, { base: body.base })); out.version = keepVersion(id, versions.authorOf(body), { apart: takes(ops, versions.authorOf(body)) }); return out; },
        () => ({ id, ...store.readDeck(id), results: [], files: [] }),
        (out) => { hub.emit({ type: "changed", id, path: out.path, rev: out.rev, seq: out.seq, files: out.files, ...(client ? { client } : {}) }); named = nameDeck(id, out.deck) || named; });
      return json(res, 200, named ? { ...r, title: named } : r);
    }
    // A picture of it as people see it, for an agent to check its own work (lib/look.mjs).
    if (sub === "look" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const q = new URL(req.url, "http://x").searchParams;
      let tweaks = null;
      try { tweaks = q.get("tweaks") ? JSON.parse(q.get("tweaks")) : null; } catch { return fail(res, 400, "tweaks is JSON: {id: value}"); }
      const params = filtersOf(id, q.get("params"));
      const left = new AbortController();
      res.on("close", () => { if (!res.writableEnded) left.abort(); });
      const r = await looker.look(id, { saved: runtime.mine(req), ...Object.fromEntries(["board", "slide", "page", "sheet", "part", "width", "theme", "format", "times", "steps"].map((k) => [k, q.get(k)]).filter(([, v]) => v)), ...(tweaks && typeof tweaks === "object" ? { tweaks } : {}), ...(params ? { params } : {}), ...draftAsked(id, q.get("draft")) }, left.signal);
      return json(res, 200, { ...r, image: r.image.toString("base64") });
    }
    if (sub === "export" && rest === "measured") {
      if (m === "GET") {
        const frames = slidesExport.framesOf(id, new URL(req.url, "http://x").searchParams.get("token"));
        return frames ? json(res, 200, { frames }) : fail(res, 404, "nothing to measure");
      }
      if (m !== "POST") return fail(res, 405, "use POST");
      const body = await readJsonBody(req, MAX_FILE);
      return json(res, slidesExport.measured(id, body.token, body.data) ? 200 : 404, { ok: true });
    }
    if (sub === "export" && rest == null && ["data", "code"].includes(store.get(id).type)) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return fileOf(req, res, id);
    }
    // A deck's PowerPoint come back: what waits for the person, slide by slide; {key} once taken or left.
    if (sub === "pptx-back" && rest == null && store.get(id).type === "slides") {
      if (m === "GET") return json(res, 200, { waiting: deckBack.waiting(id) });
      if (m !== "POST") return fail(res, 405, "use GET or POST");
      if (store.get(id).readOnly) return fail(res, 403, `${id} is read-only`);
      const b = await readJsonBody(req);
      const r = deckBack.done(id, String(b.key || ""), Array.isArray(b.left) ? b.left : null);
      hub.emit({ type: "changed", id, path: "pptx/back.json" });
      return json(res, 200, r);
    }
    // Which slide he has in view, and what he did last, so an agent told "too much text" or "more like this" knows where
    // he is. The page says it; an agent's request never counts.
    if (sub === "viewing" && rest == null && store.get(id).type === "slides") {
      const t = Date.now(), v = viewing.get(id);
      if (m === "GET") return json(res, 200, viewingOf(id));
      if (m !== "POST") return fail(res, 405, "use GET or POST");
      if (req.headers["x-openrender-session"]) return fail(res, 403, "the page says where a person is; an agent doesn't");
      const b = await readJsonBody(req, 4096), ok = (x) => typeof x === "string" && /^[\w-]{1,64}$/.test(x);
      if (!ok(b?.slide)) return fail(res, 400, "slide: the id of the slide in view");
      const label = typeof b.did === "string" ? b.did.replace(/\s+/g, " ").trim().slice(0, 60) : "";
      // (a page only saying it is still open on another slide than the one he did something on lately: that one stays)
      if (b.keep === true && v && v.slide !== b.slide && t - v.at < VIEWING_MS) return json(res, 200, { ok: true, kept: false });
      if (viewing.size > 500) viewing.delete(viewing.keys().next().value);
      // ago, didAgo: said a while back (the hosted site passes on what the open page answered: site/lib/supabase/ask-page.mjs)
      const back = (x) => Math.min(Math.max(Number(x) || 0, 0), VIEWING_MS);
      viewing.set(id, { slide: b.slide, at: t - back(b.ago), did: label ? { label, slide: b.slide, at: t - back(b.didAgo ?? b.ago) } : v?.did, asked: v?.asked });
      return json(res, 200, { ok: true });
    }
    // A design: the page and the boards he has in view, the one in the middle first (viewer/design-where.js), so an agent
    // asked "this one" or "the one with the map" while he looks at it knows which board he means.
    if (sub === "viewing" && rest == null && store.get(id).type === "design") {
      const t = Date.now(), v = viewing.get(id);
      if (m === "GET") return json(res, 200, viewingOf(id));
      if (m !== "POST") return fail(res, 405, "use GET or POST");
      if (req.headers["x-openrender-session"]) return fail(res, 403, "the page says where a person is; an agent doesn't");
      const b = await readJsonBody(req, 8192);
      if (typeof b?.page !== "string" || !/^[\w-]{1,64}$/.test(b.page)) return fail(res, 400, "page: the id of the page in view");
      const boards = [...new Set((Array.isArray(b.boards) ? b.boards : []).filter((f) => typeof f === "string" && /^[^/\\]{1,200}\.dc\.html$/.test(f)))].slice(0, 6);
      const shown = Math.max(boards.length, Math.min(Math.floor(Number(b.shown) || 0), 100000));
      // (another window where he moved since stays the one in view; this one only says it is still open)
      if (b.keep === true && v && JSON.stringify([v.page, v.boards]) !== JSON.stringify([b.page, boards]) && t - v.at < VIEWING_MS) return json(res, 200, { ok: true, kept: false });
      if (viewing.size > 500) viewing.delete(viewing.keys().next().value);
      const back = (x) => Math.min(Math.max(Number(x) || 0, 0), VIEWING_MS);
      viewing.set(id, { page: b.page, boards, shown, at: t - back(b.ago), asked: v?.asked });
      return json(res, 200, { ok: true });
    }
    if (sub === "export" && rest == null && store.get(id).type === "slides") {
      if (m !== "POST" && m !== "GET") return fail(res, 405, "use GET or POST");
      const q = new URL(req.url, "http://x").searchParams;
      const body = m === "POST" ? await readJsonBody(req) : {};
      const opt = (k) => body[k] ?? q.get(k) ?? null;
      // (one web page of it needs no browser here: lib/design-out.mjs)
      const r = opt("format") === "html" ? await designFiles.run(id, { format: "html" }) : await slidesExport.run(id, { format: String(opt("format") || "pdf"), slide: opt("slide"), fonts: opt("fonts") });
      // its words as they went out, for the file to come back onto the deck
      if (r.stamp) try { deckBack.sent(id, r.body, r.stamp, r.places); } catch (e) { console.error(e); }
      return send(res, 200, r.body, r.type, {
        ...attachment(r.name),
        ...(r.left?.length ? { "x-openrender-left-out": encodeURIComponent(JSON.stringify(r.left)) } : {}),
      });
    }
    if (sub === "export" && rest == null) {
      if (m !== "POST" && m !== "GET") return fail(res, 405, "use POST");
      const q = new URL(req.url, "http://x").searchParams;
      const body = m === "POST" ? await readJsonBody(req) : {};
      const board = body.board ?? q.get("board"), page = body.page ?? q.get("page");
      const rect = body.rect && typeof body.rect === "object" ? body.rect : null;
      const disp = (name) => (attachment(name));
      const format = String(body.format ?? q.get("format") ?? "");
      // One it doesn't have is said, never answered with a PNG under another name.
      const type = store.get(id).type, has = { design: [...designFiles.FORMATS, "pdf", "png"], whiteboard: ["png", "svg", "pdf"] }[type], only = type === "whiteboard" ? body.items ?? (q.get("items") || null) : null;
      const at = { doc: "doc", sheet: "sheet", "design-system": "ds" }[type];
      if (at) throw new StoreError(400, `a ${type} is exported at /api/artifacts/${id}/${at}/export?format=`);
      if (has && ((format && !has.includes(format)) || (body.pdf && type !== "design" && type !== "whiteboard"))) throw new StoreError(400, `a ${type} is saved as ${has.join(", ")}, not ${format || "pdf"}`);
      if (designFiles.FORMATS.includes(format)) {
        const r = await designFiles.run(id, { format, board: board || null, page: page || null, fonts: body.fonts ?? q.get("fonts") });
        return send(res, 200, r.body, r.type, { ...disp(r.name), "x-openrender-left-out": encodeURIComponent(JSON.stringify(r.left)) });
      }
      if (format === "svg") { const r = exporter.boardFile(id, page ? String(page) : null, only); return send(res, 200, r.svg, "image/svg+xml", { ...disp(r.name), "x-openrender-left-out": encodeURIComponent(JSON.stringify(r.left)) }); }
      // The whole design or whiteboard as one PDF, or several boards as a .zip of PNGs.
      // (One board: a page its own size.)
      if ((body.pdf || q.get("format") === "pdf") && board) { const r = await exporter.boardPdf(id, String(board)); return send(res, 200, r.pdf, "application/pdf", disp(r.name)); }
      if (body.pdf || q.get("format") === "pdf") { const r = await exporter.designPdf(id); return send(res, 200, r.pdf, "application/pdf", disp(r.name)); }
      const boards = Array.isArray(body.boards) ? body.boards : q.getAll("boards");
      if (boards.length || Array.isArray(body.boards)) { const r = await exporter.boards(id, boards); return send(res, 200, r.zip, "application/zip", disp(r.name)); }
      const r = board ? await exporter.board(id, String(board), rect) : await exporter.page(id, page ? String(page) : null, { only });
      return send(res, 200, r.png, "image/png", disp(r.name));
    }
    if (sub === "board" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.readBoard(id));
    }
    if (sub === "board" && rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      if (!Array.isArray(body.ops) && !Array.isArray(body.batches)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"item.add\", ...}]}");
      roomFirst(id, body, req);
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = await applyBatches(id, body,
        (ops) => { const { gone, ...out } = ownWrite(id, versions.authorOf(body), () => store.boardOps(id, ops, { base: body.base })); comments.left(id, gone); out.version = keepVersion(id, versions.authorOf(body), { apart: takes(ops, versions.authorOf(body)) }); return out; },
        () => { const { board, ...now } = store.readBoard(id); return { id, path: "whiteboard.json", ...now, results: [] }; },
        (out) => hub.emit({ type: "changed", id, path: out.path, rev: out.rev, seq: out.seq, ...(client ? { client } : {}) }));
      return json(res, 200, r);
    }
    if (sub === "thumbs" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const q = new URL(req.url, "http://x").searchParams;
      // boards: the ones to take now (in view and just around it); more: so many missing ones besides, a few at a time
      const only = q.has("boards") ? new Set(q.get("boards").split(",").filter(Boolean).slice(0, 400)) : null;
      const more = Math.min(24, Math.max(0, Math.floor(Number(q.get("more")) || 0)));      // (a page's worth: design.js thumbsAhead)
      return json(res, 200, thumbs.forPage(id, q.get("page"), { queue: !q.has("peek"), only, more }));
    }
    if (sub === "canvas" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.readCanvas(id));
    }
    if (sub === "canvas" && rest === "backgrounds") {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.boardBackgrounds(id));
    }
    // One more picture as a board of its own (the next picture of a drop, after the first made the design).
    if (sub === "canvas" && rest === "picture") {
      if (m !== "POST") return fail(res, 405, "use POST with the picture as the body");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const q = new URL(req.url, "http://x").searchParams, buf = await readBody(req, 31 << 20);
      const who = versions.authorOf({ as: q.get("as"), name: q.get("name") });
      const r = ownWrite(id, who, () => pictureIn.add(id, buf, { file: String(q.get("file") || "picture.png").replace(/[\u0000-\u001f\u007f]/g, "").trim() }));
      keepVersion(id, who);
      hub.emit({ type: "changed", id, path: "project/canvas.json" });
      return json(res, 201, r);
    }
    if (sub === "canvas" && rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);                         // 404 and 403 before reading a body for nothing
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      if (!Array.isArray(body.ops) && !Array.isArray(body.batches)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"note.add\", ...}]}");
      roomFirst(id, body, req);
      const client = typeof body.client === "string" ? body.client.slice(0, 64) : undefined;
      const r = await applyBatches(id, body,
        (ops) => {
          // Each artboard written whole (board.html), by a hash of what it held and holds now (as files?times=1 has it):
          // the page that wrote it knows its own write and doesn't draw it again.
          const dir = String(store.get(id).index || "").replace(/[^/]*$/, ""), html = [...new Set(ops.filter((o) => o?.op === "board.html" && typeof o.file === "string" && /^[^/\\][^\\]*\.dc\.html$/.test(o.file) && !o.file.split("/").includes("..")).map((o) => dir + o.file))], was = html.map((p) => boardHash(id, p));
          const { gone, ...out } = ownWrite(id, versions.authorOf(body), () => store.canvasOps(id, ops, { base: body.base })); comments.left(id, gone); out.version = keepVersion(id, versions.authorOf(body), { apart: takes(ops, versions.authorOf(body)) });
          if (html.length) out.boards = html.map((p, i) => ({ path: p, was: was[i], hash: boardHash(id, p) }));
          return out;
        },
        () => { const { canvas, ...now } = store.readCanvas(id); return { id, ...now, results: [], files: [] }; },
        (out) => hub.emit({ type: "changed", id, path: out.path, rev: out.rev, seq: out.seq, files: out.files, ...(client ? { client } : {}) }));
      return json(res, 200, r);
    }
    if (sub === "versions") return versionsApi(req, res, id, rest);
    if (sub === "agent") return agentApi(req, res, id, rest);
    if (sub === "related" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const card = (a) => withUrl({ id: a.id, type: a.type, title: a.title, ...(a.kind ? { kind: a.kind } : {}), ...(a.icon ? { icon: a.icon } : {}), ...(a.archivedAt ? { archivedAt: a.archivedAt } : {}) });
      const b = withBase(store.get(id)).basedOn;
      let src = null;
      if (b?.url) try { src = store.get(b.id); } catch {}
      const { made, together, used } = store.related(id);
      return json(res, 200, { from: b ? { ...b, type: src?.type ?? null, ...(src?.kind ? { kind: src.kind } : {}), ...(src?.icon ? { icon: src.icon } : {}) } : null, made: made.map(card), ...(store.get(id).type === "design-system" ? { used: used.map(card) } : {}), together: together.map((a) => ({ ...card(a), createdAt: a.createdAt })) });
    }
    if (sub === "together" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, store.together(id).map((a) => withUrl({ id: a.id, type: a.type, title: a.title, ...(a.kind ? { kind: a.kind } : {}), ...(a.icon ? { icon: a.icon } : {}), ...(a.archivedAt ? { archivedAt: a.archivedAt } : {}) })));
    }
    if (sub === "turn-into" && rest == null) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const body = await readJsonBody(req, MAX_OPS_BODY);
      return json(res, 201, await turnOnce(id, body));
    }
    if (!sub) {
      if (m === "GET") return json(res, 200, withSystem(withBase(withUrl(inFolder()(store.get(id))))));
      if (m === "PATCH") {
        let body = await readJsonBody(req), by = null;
        if (body.as != null) { const { as, name, ...patch } = body; by = versions.authorOf({ as, name }); body = patch; }
        const before = store.get(id);
        if (body.folder != null) body.folder = folders.find(body.folder).id;
        if ("title" in body) unseen.askTitle(id, by, String(body.title ?? ""));
        const dashSys = before.type === "data" && "designSystem" in body ? body.designSystem ?? null : undefined;
        const dashLook = before.type === "data" && "systemLook" in body ? body.systemLook : undefined;
        if (dashSys !== undefined || dashLook !== undefined) { const { designSystem: _, systemLook: __, ...rest } = body; body = rest; ownWrite(id, by || versions.person, () => dashOn(id, dashSys, by, null, false, dashLook)); }
        const a = ownWrite(id, by, () => store.update(id, body), { free: true });
        if ("title" in body && a.title !== before.title) {
          if (a.type === "doc") docs.syncTitle(id);
          if (a.type === "data") dash.syncTitle(id);
          if (a.type === "design-system") ds.syncTitle(id);
          hub.emit({ type: "renamed", id, title: a.title });
        }
        // Not a change of its files, so undo says how it goes back instead of taking back what was before it.
        if ("designSystem" in body && (a.designSystem ?? null) !== (before.designSystem ?? null)) changes.aside(id, by, { what: "its design system", how: `use_design_system {id: "${id}", system: ${JSON.stringify(before.designSystem ?? null)}} puts back ${before.designSystem ? "the one it had" : "that it had none"}.` });
        if ("icon" in body || "pinned" in body || "thumbnail" in body || "designSystem" in body || "systemLook" in body || "folder" in body || "archived" in body) hub.emit({ type: "changed", id, path: "artifact.json" });
        return json(res, 200, dashSys === undefined ? withUrl(a) : withSystem({ ...withUrl(a), ...(dashSys ? { designSystem: dashSys } : {}) }));
      }
      if (m === "DELETE") {
        const r = store.remove(id);
        hub.emit({ type: "deleted", id });
        return json(res, 200, { id, deleted: true, trashId: r.trashId });
      }
      return fail(res, 405, "use GET, PATCH or DELETE");
    }
    if (sub === "duplicate" && rest == null) {
      if (m !== "POST") return fail(res, 405, "use POST");
      return json(res, 201, await copyOnce(id, midOf((await readJsonBody(req))?.mid)));
    }
    if (sub === "opened" && rest == null) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const body = await readJsonBody(req).catch(() => ({})) || {};
      const a = store.markOpened(id);
      // One view: by the person (or the name this browser goes by), or by a visitor on the share link.
      const shared = publicUrl(env)?.host === String(req.headers.host || "").toLowerCase();
      try { activity.record(id, { viewer: shared ? body.viewer : body.viewer || comments.user.name, visitor: body.visitor, shared }); } catch {}
      hub.emit({ type: "changed", id, path: "artifact.json" });
      return json(res, 200, withUrl(a));
    }
    if (sub === "activity" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return json(res, 200, activity.summary(id));
    }
    if (sub === "storage" && rest == null) {
      if (m !== "GET") return fail(res, 405, "use GET");
      // folder: where it is on this computer, for whoever sits at it (its Storage menu, an agent that is asked)
      return json(res, 200, { ...activity.storage(id), ...(!gate.shared && askedHere(req) ? { folder: shortPath(store.rootOf(id)) } : {}) });
    }
    if (sub === "files") {
      const q = new URL(req.url, "http://x").searchParams;
      const author = queryAuthor(req);
      // base: what the writer last read of the file (lib/base.mjs), in the query or as If-Match.
      const match = req.headers["if-match"]?.replace(/^W\//, "");
      const base = q.get("base") ?? (match && match !== "*" ? match : null);
      const ofSheet = (id, rel) => store.get(id).type === "sheet" && /^project\/(sheet|sheets\/[^/]+)\.json$/.test(rel);
      const write = (rel, data, { back = false } = {}) => locked(id, () => ownWrite(id, author, () => {
        // A doc's tab is written as the doc's own write: with a version, and the open page merges it.
        const tab = store.get(id).type === "doc" ? /^doc\/([^/]+)\.md$/.exec(rel)?.[1] : null;
        if (tab && docs.info(id).tabs.some((t) => t.id === tab)) {
          const r = docs.writeTab(id, tab, data.toString("utf8"), { base, author });
          return { id, path: rel, size: data.length, hash: r.hash, version: r.version };
        }
        // A design system's file too: with a version, and what is generated from it follows (tokens.css from tokens.json).
        const own = store.get(id).type === "design-system" && /^project\/(.+)$/.exec(rel)?.[1];
        if (own && GENERATED(own)) throw new StoreError(400, `${rel} was not written: it is generated on every save, from tokens.json and the other files. Change those`);
        const no = own && checkPath(own).reason;
        if (no && !back) throw new StoreError(400, `${rel} was not written: ${no}`);      // one that was there and is put back may come
        if (own && !no) {
          store.mayWrite(id, rel, data);
          const r = ds.write(id, { [own]: { base64: data.toString("base64") } }, { author, ...(base != null ? { bases: { [own]: base } } : {}), apart: base == null });
          if (!r.wrote.includes(own)) throw new StoreError(400, `${rel}: ${(r.skipped.find((s) => !s.kept) || r.skipped[0])?.reason || "not kept"}`);      // a file that is kept can come with a word too
          return { id, path: rel, size: data.length, hash: r.hashes[own], version: r.version, ...(r.drops.length ? { drops: r.drops } : {}) };
        }
        if (author.kind === "agent" && store.get(id).type === "design") store.mayCanvas(id, rel, data);
        const out = store.writeFile(id, rel, data, { base, keep: base == null || !versions.holds(id, rel) });
        if (ofSheet(id, rel)) sheets.fileWritten(id);
        keepVersion(id, author, { apart: base == null || author.kind === "agent" });
        hub.emit({ type: "changed", id, path: out.path, ...(store.get(id).type === "data" ? dash.touched(id, out.path, author) : {}) });
        return out;
      }, { free: true }));
      if (!rest) {
        // Files replaced or deleted by their path, kept for a while: the list, and one put back.
        // times: each artboard's file and when it was last written, for a comment from before words were kept with it
        // (viewer/comments.js adopt): one on a board written since it was made stays where it is.
        if (m === "GET" && q.get("times")) return json(res, 200, store.listFiles(id).filter((f) => f.path.endsWith(".dc.html")).map((f) => { let at = null; try { at = Math.round(fs.statSync(path.join(store.rootOf(id), f.path)).mtimeMs); } catch {} return { path: f.path, at, hash: boardHash(id, f.path) }; }));
        if (m === "GET") return json(res, 200, q.get("kept") ? store.keptFiles(id) : q.get("pictures") ? store.listFiles(id).map((f) => ({ ...f, ...pictureSizeAt(path.join(store.rootOf(id), f.path)) })) : store.listFiles(id));
        if (m !== "POST" || !q.get("restore")) return fail(res, 405, "use GET, or POST ?restore=<key>");
        const k = store.keptFile(id, q.get("restore"));
        codeFileGuard(id, k.path, author);
        return json(res, 200, await write(k.path, k.data, { back: true }));
      }
      if (m === "GET" || m === "HEAD") {
        const { file } = store.readFile(id, rest);
        return sendFile(res, file, rawCode(id, rest, res) || {}, m === "HEAD", req);
      }
      // A dashboard's drafts and uploads keep who wrote them and what they hold: they go through their own routes.
      if (/^project\/(drafts|blobs)(\/|$)/i.test(rest) && store.get(id).type === "data") throw new StoreError(400, "a dashboard's drafts and uploaded files aren't written as files: use edit_dashboard (drafts/<id>/files/index.html) or upload_dashboard_file");
      if (m === "PUT") {
        store.get(id);                       // 404 before reading a body for nothing
        if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
        codeFileGuard(id, rest, author);
        const body = await readBody(req, MAX_FILE);
        return json(res, 200, await write(rest, body));
      }
      if (m === "DELETE") {
        codeFileGuard(id, rest, author);
        const own = store.get(id).type === "design-system" && /^project\/(.+)$/.exec(rest)?.[1];
        if (own && !checkPath(own).reason && !GENERATED(own)) {
          store.mayWrite(id, rest, null);
          ds.readOne(id, own);       // 404 when there is none
          await locked(id, () => ownWrite(id, author, () => ds.write(id, { [own]: null }, { author, ...(base != null ? { bases: { [own]: base } } : {}), apart: true }), { free: true }));
          return json(res, 200, { id, path: rest, deleted: true });
        }
        const r = await locked(id, () => ownWrite(id, author, () => {
          const out = store.deleteFile(id, rest, { base, keep: true });
          if (ofSheet(id, rest)) sheets.fileWritten(id);
          keepVersion(id, author);
          if (store.get(id).type === "design-system") ds.refresh(id);
          hub.emit({ type: "changed", id, path: out.path, ...(store.get(id).type === "data" ? dash.touched(id, out.path, author) : {}) });
          return out;
        }, { free: true }));
        return json(res, 200, r);
      }
      return fail(res, 405, "use GET, PUT or DELETE");
    }
    return fail(res, 404, "no such route");
  }

  // ---------- docs

  async function docApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const body = async (limit = MAX_JSON) => {
      const b = m === "GET" || m === "DELETE" ? {} : await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const clientOf = (b) => (typeof b.client === "string" ? b.client.slice(0, 64) : undefined);
    const hashes = (v) => (Array.isArray(v) ? v : []).filter((h) => typeof h === "string" && /^[\w-]{1,64}$/.test(h)).slice(0, 40);
    const [what, sub, action] = parts;
    const suggestAside = (b, said, how) => changes.aside(id, docs.authorOf(b), { what: said, how });
    if (!what) {
      if (m === "GET") return json(res, 200, docs.info(id));
      if (m === "PATCH") {
        const b = await body();
        const who = docs.authorOf(b);
        return json(res, 200, ownWrite(id, who, () => ({ ...(b.fonts || b.wide === undefined ? docs.setFonts(id, b.fonts, who) : {}), ...(b.wide !== undefined ? docs.setWide(id, b.wide, who) : {}) })));
      }
      return fail(res, 405, "use GET or PATCH");
    }
    if (what === "tabs") {
      if (!sub) {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await body();
        // ?restore=<tab>: a tab deleted lately, back where it was (its Undo)
        if (q.get("restore")) return json(res, 200, ownWrite(id, docs.authorOf(b), () => docs.restoreTab(id, q.get("restore"), docs.authorOf(b))));
        return json(res, 201, ownWrite(id, docs.authorOf(b), () => docs.addTab(id, b, docs.authorOf(b))));
      }
      if (!action) {
        if (m === "GET") return json(res, 200, docs.readTab(id, sub, { base: q.get("base"), sent: hashes((q.get("sent") || "").split(",")) }));
        if (m === "PUT") {
          const b = await body(MAX_OPS_BODY);
          return json(res, 200, ownWrite(id, docs.authorOf(b), () => docs.writeTab(id, sub, b.markdown, { base: b.base ?? null, author: docs.authorOf(b), client: clientOf(b), exact: b.exact === true, sent: hashes(b.sent) })));
        }
        if (m === "PATCH") { const b = await body(); return json(res, 200, ownWrite(id, docs.authorOf(b), () => docs.renameTab(id, sub, b.title, docs.authorOf(b)))); }
        if (m === "DELETE") { const who = docs.authorOf(await body()); return json(res, 200, ownWrite(id, who, () => docs.removeTab(id, sub, who, { base: q.get("base") }))); }
        return fail(res, 405, "use GET, PUT, PATCH or DELETE");
      }
      if (action === "check") {
        if (m !== "GET") return fail(res, 405, "use GET");
        const t = docs.readTab(id, sub);
        return json(res, 200, { problems: await docs.artProblems(t.markdown, { draw: true, wide: t.wide }) });
      }
      if (action === "edits") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await body(MAX_OPS_BODY);
        const r = ownWrite(id, docs.authorOf(b), () => docs.edit(id, sub, b.edits, { author: docs.authorOf(b), suggest: !!b.suggest, client: clientOf(b), read: typeof b.read === "string" ? b.read : null }), { free: true });
        if (b.suggest && r.suggestions.length) suggestAside(b, r.suggestions.length === 1 ? "a suggestion" : `${r.suggestions.length} suggestions`, `Withdraw ${r.suggestions.length === 1 ? "it" : "each"} with answer_suggestion {suggestion, withdrawn: true}: ${r.suggestions.slice(0, 8).map((s) => s.id).join(", ")}.`);
        return json(res, 200, r);
      }
    }
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, docs.versions(id, { changes: true })) : fail(res, 405, "use GET");
      if (!action) {
        if (m === "GET") return json(res, 200, docs.version(id, sub));
        if (m === "PATCH") return json(res, 200, docs.nameVersion(id, sub, (await body()).name));
        return fail(res, 405, "use GET or PATCH");
      }
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        { const who = docs.authorOf(await body()); unseen.mayRestore(id, who); return json(res, 200, ownWrite(id, who, () => docs.restore(id, sub, who), { free: true })); }
      }
      if (action === "put-back") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await body(), who = docs.authorOf(b);
        return json(res, 200, ownWrite(id, who, () => docs.putBack(id, sub, { tab: b.tab ?? null, part: b.part, author: who })));
      }
      if (action === "picture") {
        if (m !== "GET") return fail(res, 405, "use GET");
        const rel = String(q.get("path") || ""), data = docs.pictureThen(id, sub, rel);
        return data ? send(res, 200, data, typeOf(rel)) : fail(res, 404, "that version shows the picture that is there now");
      }
    }
    if (what === "suggestions") {
      if (!sub) {
        if (m === "GET") return json(res, 200, q.get("describe") ? docs.describeSuggestions(id, q.get("tab") || null) : docs.suggestions(id, q.get("tab") || null));
        if (m === "POST") {
          const b = await body(MAX_OPS_BODY), s = docs.addSuggestion(id, b, docs.authorOf(b));
          suggestAside(b, "a suggestion", `Withdraw it with answer_suggestion {suggestion: "${s.id}", withdrawn: true}.`);
          return json(res, 201, s);
        }
        return fail(res, 405, "use GET or POST");
      }
      if (!action) {
        if (m === "PATCH") {
          const b = await body(MAX_OPS_BODY), s = docs.updateSuggestion(id, sub, b, docs.authorOf(b));
          suggestAside(b, "a change to a suggestion", `Change it again, or withdraw it, with answer_suggestion {suggestion: "${sub}"}.`);
          return json(res, 200, s);
        }
        if (m === "POST" && sub === "unbring") { const b = await body(); return json(res, 200, docs.unbringSuggestions(id, b.ids, docs.authorOf(b))); }
        return fail(res, 405, "use PATCH");
      }
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await body();
      if (action === "accept") return json(res, 200, docs.acceptSuggestion(id, sub, docs.authorOf(b), { over: b?.over === true }));
      if (action === "reject" || action === "restore") {
        const back = action === "restore", r = docs[back ? "restoreSuggestion" : "rejectSuggestion"](id, sub, docs.authorOf(b));
        suggestAside(b, back ? "a suggestion brought back" : "a suggestion withdrawn", `${back ? "Withdraw it" : "Bring it back"} with answer_suggestion {suggestion: "${sub}", withdrawn: ${back}}.`);
        return json(res, 200, r);
      }
      if (action === "replies") {
        const s = docs.replySuggestion(id, sub, b, docs.authorOf(b));
        suggestAside(b, "a reply to a suggestion", "It stays on the card: reply again to put it right.");
        return json(res, 201, s);
      }
    }
    if (what === "export" && !sub) {
      if (m !== "GET" && m !== "POST") return fail(res, 405, "use GET");
      const format = q.get("format") || "md";
      // pictures: diagrams (and charts, for Word) the page drew itself, where the server has no browser (lib/doc-sent.mjs)
      const { pictures } = m === "POST" ? await readJsonBody(req, MAX_OPS_BODY) : {};
      // pages: {heading's slug: its page} for a printout's contents (lib/docs.mjs, the PDF's second printing)
      let pages = null;
      try { const p = q.get("pages") && JSON.parse(q.get("pages")); if (p && typeof p === "object" && !Array.isArray(p)) pages = Object.fromEntries(Object.entries(p).filter(([k, v]) => k.length < 300 && Number.isInteger(v) && v > 0 && v < 100000).slice(0, 2000)); } catch {}
      // A Markdown file of the code renders goes out as a doc does: Word, PDF, HTML.
      const text = store.get(id).type === "code" ? (await markdownIn(id))?.markdown : undefined;
      if (format === "html" && text == null && store.get(id).type === "code" && (await code.read(id)).kind === "html") return codeApi(req, res, id, "download");      // a web page is one already
      if (store.get(id).type === "code" && text == null) throw new StoreError(400, "only a Markdown file goes out as Word, PDF or HTML; format file gives this one as it is");
      const r = await docs.exportDoc(id, format, { text, tab: q.get("tab") || null, pictures, paper: q.get("paper") === "a4" ? "a4" : q.get("paper") === "letter" ? "letter" : null, pages });
      const disp = format === "print" ? {} : attachment(r.name);
      if (r.pages) disp["x-openrender-pages"] = String(r.pages);
      if (r.left?.length) disp["x-openrender-left-out"] = encodeURIComponent(JSON.stringify(r.left));
      return send(res, 200, r.body, r.type, disp);
    }
    if (what === "assets" && !sub) return m === "GET" ? json(res, 200, docs.assetsOf(id)) : fail(res, 405, "use GET");
    // A Word file into this doc (lib/docx-in.mjs into): its words as Markdown for the page to put in, its pictures kept.
    if (what === "word" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST with the .docx as the body");
      const buf = await readBody(req, MAX_IMPORT);
      if (!isDocx(buf, { ...uploads.zip, ...uploads.docx })) return fail(res, 400, isCut(buf) ? "The file stops halfway: its end is missing. Download or copy it again, then bring it in." : "That isn't a Word file (.docx).");
      // (its own Word file, come back: its tracked changes and comments onto it, not its words in again; only for a page
      // that says it knows, back=1: one left open from before that would say the file has no words)
      if (q.get("back") === "1" && docxIn.sourceOf(buf) === id) { const r = docxIn.back(id, buf, { author: docs.authorOf({}) }); if (r.suggestions || r.comments || r.replies || r.resolved || r.already || (r.back && r.notes?.length)) return json(res, 200, r); }
      return json(res, 200, docxIn.into(id, buf));
    }
    return fail(res, 404, "no such route");
  }

  // ---------- sheets

  async function sheetApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const [what, sub, action] = parts;
    const jsonBody = async (limit = MAX_JSON) => {
      const b = await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    if (!what) return m === "GET" ? json(res, 200, sheets.read(id, q.get("sheets") ? q.get("sheets").split(",") : null, Number(q.get("since")) || 0, q.get("cells") === "1")) : fail(res, 405, "use GET");
    if (what === "ops" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is a pulled canvas and read-only; duplicate it to edit`);
      const b = await jsonBody(MAX_OPS_BODY);
      if (!Array.isArray(b.ops) && !Array.isArray(b.batches)) throw new StoreError(400, "ops is a list of operations: {ops: [{op: \"cells.set\", at: \"A1\", values: [[1]]}]}");
      const session = req.headers["x-openrender-session"], agents = b.as === "agent" && session;
      // An agent's moves of rows are told from everybody else's by its session.
      const client = agents ? `agent-${session}`.slice(0, 64) : typeof b.client === "string" ? b.client.slice(0, 64) : undefined;
      // An agent that names its base is held to that one. One that doesn't is asked by what it was shown, which knows the very
      // cells that moved (lib/unseen.mjs); where that isn't known, by its tool's last read.
      const asked = agents && b.based !== true && unseen.knowsCells(id);
      if (b.since && !asked && sheets.movedSince(id, b.since, client, b.ops)) throw new StoreError(409, MOVED);
      const r = await applyBatches(id, b, (ops, x) => ownWrite(id, sheets.authorOf(b), () => sheets.ops(id, ops, { author: sheets.authorOf(b), client, over: b.over === true, on: x.on, batch: x.batch, joined: x.joined || !!x.else })), () => { const { seq, run } = sheets.read(id, []); return { seq, run, results: [], sheets: [] }; });
      return json(res, 200, r);
    }
    // Ranges that fill from a web address or a file. Reading one happens before the sheet is held, as it may take a while.
    if (what === "pull" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await jsonBody(MAX_OPS_BODY);
      // a source the sheet has, due on a page that has it open (sheet-source.js): one reading for all who ask at once
      // (req.ahead: said by the hosted site inside this process, never by who sends the request: a reading in its turns)
      const inTurn = req.ahead === "turn" && !(Number(b.every) > 0) && typeof b.text !== "string" ? sheets.inReadTurn : (fn) => fn();
      if (b.source != null) return json(res, 200, await inTurn(() => sheets.reading(id, { sheet: b.sheet, source: String(b.source), every: Number(b.every) || 0, ...(typeof b.text === "string" ? { text: b.text, name: b.file } : {}) })));
      return json(res, 200, await inTurn(() => sheets.pull(id, { ...b, name: b.file })));
    }
    if (what === "sources") {
      if (m !== "POST" || (sub && action !== "refresh")) return fail(res, 405, "POST to /sheet/sources adds one, to /sheet/sources/<id>/refresh reads it again");
      const b = await jsonBody(MAX_OPS_BODY), stale = () => { if (b.since && sheets.movedSince(id, b.since, b.client, [{ at: b.at, range: sub && /:/.test(sub) ? sub : null }])) throw new StoreError(409, MOVED); };
      stale();
      const was = sub ? sheets.sourceOf(id, sub, b.sheet) : null;
      if (was?.kind === "file" && typeof b.text !== "string" && !b.url) throw new StoreError(400, `${was.name} is a file, which isn't read again by itself: give it again (path, with source: ${was.id}), or url for a web address`);
      const from = typeof b.text === "string" ? { text: b.text, name: b.file || was?.name || "data.csv", format: b.format } : { url: b.url || was?.url, format: b.format || was?.format };
      // read a moment ago by someone who has the sheet open (or being read now): that reading, not another
      const same = (at, why) => { const { seq, run } = sheets.read(id); return { seq, run, results: [{ sheet: was.sheet, id: was.id, range: was.range }], source: was.id, range: was.range, rows: was.rows ?? 0, at, unchanged: true, note: why }; };
      // (a page's reading that kept what was there: fewer rows, other columns, the same rows: what it read goes in here as
      // the agent asked; one the page is writing is not written twice)
      const lately = was && !b.url && typeof b.text !== "string" ? await sheets.readLately(id, was.sheet, was.id) : null;
      if (lately?.kind === "new" && !b.over) return json(res, 200, same(new Date(lately.at).toISOString(), "It was read a moment ago, by someone who has the sheet open: nothing was read again."));
      // req.ahead, said by the hosted site inside this process and never by who sends the request. "read": only the reading,
      // held for the write that comes next (none where that needs none); its name: that write
      if (req.ahead === "read") return json(res, 200, { held: lately || !from.url ? null : await sheets.readAhead(id, from) });
      const got = lately ? lately.got : (req.ahead && sheets.heldReading(req.ahead)) || await sheets.pull(id, from);
      if (was) sheets.noteReading(id, was.sheet, was.id);
      const again = was && !b.url;
      return json(res, 200, await locked(id, () => {
        stale();
        // by its sheet's id: the sheet may have been renamed meanwhile
        if (was && !b.url && typeof b.text !== "string") sheets.sourceOf(id, was.id, was.sheet, was);
        // the same rows as the range has: nothing is written (no version, nobody told of a change)
        const plan = again ? sheets.fillPlan(id, was.sheet, was.id, got.values, { raw: got.raw }) : null;
        if (plan?.kind === "same") return same(got.at, "It gives the same rows as the sheet has: nothing was written.");
        // more rows than it has, with something right under it (a Total, a note): rows are put in for them first, which
        // the total, the table, the charts and names over it count (rows.insert with widen)
        const room = was && !b.over ? sheets.fillPlan(id, was.sheet, was.id, got.values, { raw: got.raw }).room : 0, g = room && /^[A-Z]+(\d+)(?::[A-Z]+(\d+))?$/.exec(sheets.sourceOf(id, was.id, was.sheet).range);
        const r = ownWrite(id, sheets.authorOf(b), () => sheets.ops(id, [...(room ? [{ op: "rows.insert", sheet: was.sheet, at: Number(g[2] || g[1]) + 1, count: room, widen: true }] : []), sheets.fillOp(id, got, { sheet: was ? was.sheet : b.sheet, source: was ? was.id : null, at: b.at, url: was ? (typeof b.text === "string" ? null : b.url) : typeof b.text === "string" ? null : from.url, name: from.name, format: b.format, over: !!b.over })], { author: sheets.authorOf(b), client: typeof b.client === "string" ? b.client.slice(0, 64) : undefined }), { free: true });
        const fill = r.results.at(-1), note = saidOf(fill.said);       // how its columns were read, where nothing in them proves it
        if (room) r.results = [fill];
        return { ...r, source: fill.id, range: fill.range, rows: got.values.length - 1, at: got.at, ...(got.truncated ? { truncated: true } : {}), ...(got.message ? { message: got.message } : {}), ...(note ? { note } : {}) };
      }));
    }
    if (what === "values" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const flag = (k) => ["1", "true", "yes"].includes(String(q.get(k) || "").toLowerCase());
      const v = sheets.values(id, { sheet: q.get("sheet") || null, range: q.get("range") || null, formulas: flag("formulas"), formats: flag("formats"), raw: flag("raw"), view: q.get("view") || null, max: Math.min(20000, Number(q.get("max")) || 4000), version: q.get("version") || null, since: sinceOf(q.get("since")) });
      if (q.get("read") && !q.get("version") && v.sheet) unseen.look(id, { sheet: v.sheet.id, range: v.range, cut: Number(q.get("cut")) || 0, boxes: () => true });
      return json(res, 200, v);
    }
    if (what === "info" && !sub) return m === "GET" ? json(res, 200, sheets.info(id)) : fail(res, 405, "use GET");
    if (what === "history" && !sub) return m === "GET" ? json(res, 200, sheets.cellHistory(id, q.get("sheet") || "", q.get("cell") || "")) : fail(res, 405, "use GET");
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, sheets.versions(id)) : fail(res, 405, "use GET");
      // (as text kept from the last read of it: a version that is over doesn't change, and a big one holds the server up)
      if (!action) return m === "GET" ? send(res, 200, sheets.versionText(id, sub), JSON_TYPE) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await jsonBody();
        return json(res, 200, await locked(id, () => { unseen.mayRestore(id, sheets.authorOf(b)); return ownWrite(id, sheets.authorOf(b), () => sheets.restore(id, sub, sheets.authorOf(b)), { free: true }); }));
      }
    }
    if (what === "export" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const format = q.get("format") || "xlsx";
      const r = sheets.exportFile(id, format === "pdf" ? "print" : format, { sheet: q.get("sheet") || null, view: q.get("view") || null, rows: q.get("rows") || null, seen: q.get("seen") || "" });
      const left = r.left?.length ? { "x-openrender-left-out": encodeURIComponent(JSON.stringify(r.left.slice(0, 30))) } : {};
      if (format === "print") return send(res, 200, r.body, r.type, {});
      // a tab on one page, by the browser that prints a doc: it reads the print page above
      if (format === "pdf") {
        const at = new URLSearchParams({ format: "print", ...Object.fromEntries(["sheet", "view", "rows", "seen"].filter((k) => q.get(k)).map((k) => [k, q.get(k)])) });
        const pdf = await docs.printPdf(`http://127.0.0.1:${server.address()?.port}/api/artifacts/${encodeURIComponent(id)}/sheet/export?${at}`);
        return send(res, 200, pdf, "application/pdf", { ...left, ...attachment(r.name) });
      }
      return send(res, 200, r.body, r.type, { ...left, ...attachment(r.name) });
    }
    // An Excel file of this sheet come back: its changes beside it to take or leave (lib/sheets.mjs cameBack)
    if (what === "back") {
      if (!sub) { if (m !== "GET") return fail(res, 405, "use GET"); return json(res, 200, sheets.backs(id)); }
      if (m === "GET") return json(res, 200, sheets.backFile(id, sub));
      if (m === "DELETE") { const r = sheets.leaveBack(id, sub); hub.emit({ type: "sheet-back", id }); return json(res, 200, r); }
      return fail(res, 405, "use GET or DELETE");
    }
    if (what === "import" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const buf = await readBody(req, MAX_FILE);
      const author = q.get("as") === "agent" ? { name: (q.get("name") || "Agent").slice(0, 60), kind: "agent" } : sheets.person;
      const file = q.get("file") || (author.kind === "agent" ? null : q.get("name"));
      // (its own Excel file, come back: its changes beside it, not its tabs in again)
      const own = sheetBackOf(buf) === id ? await locked(id, () => backOnto(id, buf, { file, author })) : null;
      if (own && !own.asNew) return json(res, 200, own);
      // look=1: what it holds, nothing brought in
      if (q.get("look") === "1") return json(res, 200, sheets.lookIn(buf, (q.get("format") || "").toLowerCase()));
      // back=1: only if it is (a file dropped: else the page asks where it goes first)
      if (q.get("back") === "1") return json(res, 200, { notBack: true, ...(own ? { why: own.asNew } : {}) });
      const r = await locked(id, () => ownWrite(id, author, () => sheets.importFile(id, buf, { format: (q.get("format") || "").toLowerCase(), sheet: q.get("sheet") || null, name: file, text: q.get("text") === "1", order: ["dmy", "mdy"].includes(q.get("order")) ? q.get("order") : null, ask: q.get("ask") === "1", client: q.get("client")?.slice(0, 64) || undefined, author }), { free: true }));
      // a sheet nobody named yet takes the file's name, as one made from the file on home does
      const called = file && bareName(file).replace(/\s+/g, " ").trim().slice(0, 120);
      if (!r.ask && called && author.kind !== "agent" && unnamed("sheet", store.get(id).title)) {
        store.update(id, { title: called });
        hub.emit({ type: "renamed", id, title: called });
        r.title = called;
      }
      return json(res, 200, own ? { ...r, why: own.asNew } : r);
    }
    return fail(res, 404, "no such route");
  }

  // ---------- dashboards

  async function dashApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const [what, sub, action] = parts;
    const jsonBody = async (limit = MAX_JSON) => {
      const b = await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const clientOf = (b) => (typeof b.client === "string" ? b.client.slice(0, 64) : undefined);
    const download = (body, type, name) => send(res, 200, body, type, attachment(name));
    const draftAside = (aid, did, b) => changes.aside(aid, dash.authorOf(b), { what: `in the draft drafts/${did}`, how: "The dashboard itself hasn't changed by it: write the draft's earlier text back with edit_dashboard, or the person discards the draft." });
    if (!what) return m === "GET" ? json(res, 200, { ...dash.read(id), code: codeOf(id).hash }) : fail(res, 405, "use GET");
    if (what === "write" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(MAX_OPS_BODY);
      return json(res, 200, await locked(id, () => {
        const r = ownWrite(id, dash.authorOf(b), () => dash.write(id, b.writes, { author: dash.authorOf(b), client: clientOf(b) }));
        if (r.paths.every((x) => /^drafts\//.test(x))) draftAside(id, r.paths[0].split("/")[1], b);
        return r;
      }));
    }
    if (what === "remake" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(), { makeTurnInto } = await import("./turn-into.mjs");
      return json(res, 200, await locked(id, () => ownWrite(id, dash.authorOf(b), () => makeTurnInto({ store, docs, sheets, dash }).remake(id, { author: dash.authorOf(b) }))));
    }
    if (what === "start" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(), by = dash.authorOf(b), { makeTurnInto } = await import("./turn-into.mjs");
      if (typeof b.artifact !== "string") throw new StoreError(400, "artifact is the id of the sheet to start from");
      return json(res, 200, await locked(id, () => ownWrite(id, by, () => {
        const { called, ...r } = makeTurnInto({ store, docs, sheets, dash }).start(id, b.artifact, { author: by, drop: typeof b.drop === "string" ? b.drop : null });
        if (called) { store.update(id, { title: called }); dash.syncTitle(id); hub.emit({ type: "renamed", id, title: called }); }
        return called ? { ...r, title: called } : r;
      })));
    }
    if (what === "upload" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const buf = await readBody(req, MAX_FILE);
      return json(res, 201, dash.upload(id, q.get("name") || q.get("file") || "file", buf));
    }
    if (what === "source" && sub && !action) {
      if (m !== "GET" && m !== "POST") return fail(res, 405, "use GET or POST");
      const b = m === "POST" ? await jsonBody(MAX_OPS_BODY) : {};
      let params = b.params;
      if (params == null && q.get("params")) { try { params = JSON.parse(q.get("params")); } catch { throw new StoreError(400, "params is JSON: {\"name\": value}"); } }
      const viewer = dash.authorOf({ as: b.as ?? q.get("as"), name: b.name ?? q.get("name") });
      const opts = { params: params || {}, source: b.source || null, text: typeof b.text === "string" ? b.text : null, viewer, from: typeof b.from === "string" ? b.from : null };
      // (req.ahead: as for sheet/pull, said by the hosted site inside this process: what it does once only an address is waited for)
      if (typeof req.ahead === "function") opts.begun = req.ahead;
      if (q.get("format") === "csv") {
        const a = store.get(id);
        return download((await dash.csvOf(id, sub, opts)).body, "text/csv; charset=utf-8", `${a.title.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80)} - ${sub}.csv`);
      }
      const n = Number(q.get("read")), rows = n && !b.source ? dash.read(id).datasets[sub]?.source : null, r = await dash.run(id, sub, opts);
      // read: how many of its rows the agent sees, from offset on, those with a text longer than cut not in full. Rows of
      // another source, tried in place of the saved one, are no saved rows.
      if (rows) {
        if (rows.kind === "store") {
          const at = `doc rows/data/${String(rows.path || "").replace(/^\/*(data\/)?/, "").replace(/\/+$/, "").replace(/^users\/me\b.*/, "users")}`, from = Number(q.get("offset")) || 0, cut = Number(q.get("cut")) || Infinity;
          const seen = new Set(r.rows.slice(from, from + n).filter((x) => !Object.values(x).some((v) => typeof v === "string" && v.length > cut)).map((x) => String(x.id)));
          unseen.look(id, { boxes: (b) => (b === at || b.startsWith(`${at}/`)) && seen.has(b.split("/").at(-1)) });
        }
      }
      return json(res, 200, r);
    }
    if (what === "rows" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await jsonBody(MAX_OPS_BODY);
      return json(res, 200, await locked(id, () => ownWrite(id, dash.authorOf(b), () => dash.rowWrite(id, b, dash.authorOf(b)))));
    }
    if (what === "pencil" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await jsonBody(MAX_OPS_BODY);
      return json(res, 200, await locked(id, () => ownWrite(id, dash.authorOf(b), () => dash.pencil(id, b, dash.authorOf(b), clientOf(b)), { free: true })));
    }
    if (what === "report" && !sub) {
      if (m === "POST") return json(res, 200, dash.report(id, await jsonBody(4 << 20)));
      if (m !== "GET") return fail(res, 405, "use GET or POST");
      const s = Math.min(120, Math.max(0, Number(q.get("wait")) || 0));
      const ctrl = new AbortController();
      res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
      req.socket.setTimeout(0);
      // With filters other than its defaults, or a draft in its place: run for this answer only, whoever has it open.
      const params = filtersOf(id, q.get("params")), { draft = null } = draftAsked(id, q.get("draft"));
      if (params || draft) {
        const ran = await looker.run(id, { of: dash.seqOf(id), params, draft });
        if (!ran?.report) throw new StoreError(504, `the ${draft ? "draft" : "dashboard"} didn't finish${params ? " with those filters" : ""} in 30 seconds; try again`);
        return json(res, 200, { ...ran.report, ...(params ? { params } : {}), ...(draft ? { draft } : {}), fresh: true, open: false });
      }
      const after = q.get("after") != null && q.get("after") !== "" ? Number(q.get("after")) : null;
      // Nobody has it open: the server's own browser runs it once and reports, as an open page would.
      // run=1: it is started and the answer is what there is now (the hosted site asks again by itself).
      const run = q.get("run") === "1", now = (s || run) && looker.available ? await dash.waitReport(id, { after }) : null;
      let running = !!now && !now.fresh && !now.open;
      // A run of an older text says nothing of this one, and once the browser is done there is nothing more to wait for.
      if (running) looker.run(id, { of: now.seq }).then(() => { running = false; ctrl.abort(); });
      const r = now?.fresh ? now : await dash.waitReport(id, { ms: Math.max(s, s && now && !now.open ? 45 : 0) * 1000, after, signal: ctrl.signal });
      if (ctrl.signal.aborted && (!res.writable || res.destroyed)) return;
      return json(res, 200, running && !r.fresh ? { ...r, running } : r);
    }
    if (what === "drafts") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody();
      if (!sub) return json(res, 201, await locked(id, () => { const d = ownWrite(id, dash.authorOf(b), () => dash.newDraft(id, { kind: b.kind, from: b.from || null, replace: b.replace }, dash.authorOf(b)), { free: true }); draftAside(id, d.id, b); return d; }));
      if (action === "save") return json(res, 200, await locked(id, () => ownWrite(id, dash.authorOf(b), () => dash.saveDraft(id, sub, dash.authorOf(b), { overwrite: b.overwrite }), { free: true })));
      if (action === "discard") return json(res, 200, await locked(id, () => dash.discardDraft(id, sub)));
      if (action === "restore") return json(res, 200, await locked(id, () => dash.restoreDraft(id, sub)));
      return fail(res, 404, "no such route");
    }
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, dash.versions(id)) : fail(res, 405, "use GET");
      if (!action) return m === "GET" ? json(res, 200, dash.version(id, sub)) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await jsonBody();
        return json(res, 200, await locked(id, () => { unseen.mayRestore(id, dash.authorOf(b)); return ownWrite(id, dash.authorOf(b), () => dash.restore(id, sub, dash.authorOf(b)), { free: true }); }));
      }
    }
    return fail(res, 404, "no such route");
  }

  // ---------- design systems

  async function dsApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const parts = rest ? rest.split("/").filter(Boolean) : [];
    const [what, sub, action] = parts;
    const jsonBody = async (limit = MAX_JSON) => {
      const b = await readJsonBody(req, limit);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const clientOf = (b) => (typeof b.client === "string" ? b.client.slice(0, 64) : undefined);
    const download = (r) => send(res, 200, r.body, r.type, attachment(r.name));
    if (!what) return m === "GET" ? json(res, 200, ds.read(id)) : fail(res, 405, "use GET");
    if (what === "summary" && !sub) return m === "GET" ? send(res, 200, ds.summary(id)) : fail(res, 405, "use GET");
    if (what === "file" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const f = ds.readOne(id, q.get("path") || "");
      return send(res, 200, f.buf, f.text != null ? "text/plain; charset=utf-8" : "application/octet-stream");
    }
    if (what === "files" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(MAX_OPS_BODY * 4);
      return json(res, 200, await locked(id, () => ownWrite(id, ds.authorOf(b), () => ds.write(id, b.files, { author: ds.authorOf(b), client: clientOf(b), note: b.note, bases: b.bases }))));
    }
    // A design system read out of a code folder by the CLI or the MCP server, put here for the first time or again (lib/ds-sync.mjs).
    if (what === "sync" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      if (store.isPulled(id)) throw new StoreError(403, `${id} is read-only`);
      const b = await jsonBody(MAX_OPS_BODY * 4);
      return json(res, 200, await locked(id, () => ownWrite(id, ds.authorOf(b), () => dsSync.sync(id, b, { author: ds.authorOf(b), client: clientOf(b) }), { free: true })));
    }
    if (what === "upload" && !sub) {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      // each kind of file has its own limit (an asset 12 MB, a font 15 MB...), said before the bytes are read
      const cap = Math.min(MAX_FILE, sizeCap(String(q.get("path") || "").replace(/^project\//, "")).max);
      const buf = await readBody(req, cap, `A file can be at most ${megabytes(cap)}.`);
      const author = ds.authorOf({ as: q.get("as"), name: q.get("name") });
      return json(res, 201, await locked(id, () => ownWrite(id, author, () => ds.upload(id, q.get("path") || "", buf, { author, client: q.get("client") || undefined, base: q.get("base"), family: q.get("family"), weight: q.get("weight"), style: q.get("style") }))));
    }
    // ?before=1: as a render that has no number of a look (lib/ds.mjs earlier) shows it: as it did, until the system changes.
    const before = q.get("before") === "1" && ds.earlier(id);
    if (what === "look" && !sub) return m === "GET" ? json(res, 200, ds.lookOf(id, { before })) : fail(res, 405, "use GET");
    if (what === "tokens.css" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return send(res, 200, ds.useCss(id, { before }), MIME[".css"], { "cache-control": "no-cache" });
    }
    if (what === "export" && !sub) {
      if (m !== "GET") return fail(res, 405, "use GET");
      return download(ds.exportFile(id, q.get("format") || "zip"));
    }
    if (what === "versions") {
      if (!sub) return m === "GET" ? json(res, 200, ds.versions(id)) : fail(res, 405, "use GET");
      if (!action) return m === "GET" ? json(res, 200, ds.version(id, sub)) : fail(res, 405, "use GET");
      if (action === "restore") {
        if (m !== "POST") return fail(res, 405, "use POST");
        const b = await jsonBody();
        return json(res, 200, await locked(id, () => { unseen.mayRestore(id, ds.authorOf(b)); return ownWrite(id, ds.authorOf(b), () => ds.restore(id, sub, ds.authorOf(b)), { free: true }); }));
      }
    }
    return fail(res, 404, "no such route");
  }

  // ---------- code renders

  // A code render's files by their plain address: its text, never a page. The code runs in its frame only; here it would
  // run as OpenRender itself. Pictures stay pictures.
  const RAW = { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox" };
  function rawCode(id, rel, res) {
    let type = null;
    try { type = store.get(id).type; } catch {}
    if (type !== "code") return null;
    res.removeHeader("access-control-allow-origin");      // no frame loads it: nobody else's code gets to read it
    const mime = MIME[path.extname(rel).toLowerCase()] || "";
    return /^image\/(png|jpeg|gif|webp|avif)/.test(mime) ? RAW : { ...RAW, "content-type": "text/plain; charset=utf-8" };
  }

  // An agent's plain file write would skip the check that a person hasn't edited the text since (code, code/edits).
  function codeFileGuard(id, rel, author) {
    if (author.kind === "agent" && /^project\/motion\.json$/i.test(path.posix.normalize(rel)) && store.get(id).type === "motion") throw new StoreError(409, "Nothing was written: an animation is changed with edit_motion, or written whole with write_motion, which keep the user's edits");
    if (author.kind === "agent" && !/^assets\//.test(path.posix.normalize(rel)) && store.get(id).type === "code") throw new StoreError(409, "Nothing was written: a code render is changed with edit_code (edits, or code for the whole text), which keeps the user's edits. write_file only puts its pictures in assets/");
  }

  const leftHead = (left) => (left?.length ? { "x-openrender-left-out": encodeURIComponent(JSON.stringify(left.slice(0, 30))) } : {});
  // A dashboard or a code render as a file: its own text and a source's rows straight away, the rest by way of its page.
  async function fileOf(req, res, id) {
    const q = new URL(req.url, "http://x").searchParams, a = store.get(id), as = (q.get("format") || (a.type === "data" ? "html" : "file")).toLowerCase();
    let params = null;
    if (q.get("params")) { try { params = JSON.parse(q.get("params")); } catch { throw new StoreError(400, "params is JSON: {\"name\": value}"); } }
    if (a.type === "code" && as === "file") return codeApi(req, res, id, "download");
    if (a.type === "data" && as === "csv") {
      const ids = Object.keys(dash.read(id).datasets || {}), one = q.get("source") || (ids.length === 1 ? ids[0] : null);
      if (!one || !ids.includes(one)) throw new StoreError(one ? 404 : 400, ids.length ? `${one ? `no source ${one}` : "csv is one source's rows"}: give source, one of ${ids.join(", ")}` : "this dashboard has no source yet, so there are no rows to export");
      const { body, left } = await dash.csvOf(id, one, { params: params || {}, viewer: dash.authorOf({ as: "agent" }) });
      return send(res, 200, body, "text/csv; charset=utf-8", { ...leftHead(left), ...attachment(`${a.title.replace(/[\\/:*?"<>|]+/g, "_").slice(0, 80)} - ${one}.csv`) });
    }
    // A web page or a React component as a picture: what look_at shows of it (its first part when it is tall).
    if (a.type === "code" && as === "png" && (code.kindIs(id, "html") || code.kindIs(id, "react"))) {
      if (!looker.available) throw new StoreError(501, "png needs Google Chrome or Chromium on the computer that runs OpenRender");
      const r = await looker.look(id, { format: "png", ...(q.get("width") ? { width: q.get("width") } : {}) });
      const left = r.parts > 1 ? [`Only its first part of ${r.parts}: look_at with part shows the others`] : [];
      return send(res, 200, r.image, "image/png", { "x-content-type-options": "nosniff", ...leftHead(left), ...attachment(`${a.title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "_").replace(/^\.+/, "").slice(0, 80) || "render"}.png`) });
    }
    const has = [...(a.type === "data" ? ["csv"] : ["file"]), ...pageFile.formats(id)];
    if (!has.includes(as)) throw new StoreError(400, `this one is saved as ${has.join(", ")}, not ${as}${a.type === "code" && as === "png" && !code.kindIs(id, "code") ? "; look_at shows it as a picture" : ""}`);
    const r = await pageFile.make(id, as, { params });
    // Always a download, never a page here: what is in it is the render's own code.
    return send(res, 200, r.body, r.type, { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", ...leftHead(r.left), ...attachment(r.name) });
  }

  async function codeApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const [what, more] = rest ? rest.split("/").filter(Boolean) : [];
    if (more) return fail(res, 404, "no such route");
    const jsonBody = async (limit = MAX_JSON, said) => {
      const b = await readJsonBody(req, limit, said);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const big = [MAX_CODE_BODY, "A code render can be at most 23 MB."];
    const by = (b) => ({ author: versions.authorOf(b), client: typeof b.client === "string" ? b.client.slice(0, 64) : undefined });
    if (!what) {
      if (m === "GET") return json(res, 200, await code.read(id, { version: q.get("version") || null }));
      if (m !== "PUT") return fail(res, 405, "use GET or PUT");
      store.get(id);
      const b = await jsonBody(...big);
      return json(res, 200, await locked(id, () => ownWrite(id, versions.authorOf(b), () => code.write(id, b, by(b)), { free: true })));
    }
    if (what === "edits") {
      if (m !== "POST") return fail(res, 405, "use POST");
      store.get(id);
      const b = await jsonBody(...big);
      return json(res, 200, await locked(id, () => ownWrite(id, versions.authorOf(b), () => code.edit(id, b.edits, { base: b.base, ...by(b) }), { free: true })));
    }
    // The libraries kept beside a web page (lib/code-libs.mjs), and fetched anew the next time it runs.
    if (what === "libs") {
      store.get(id);
      if (m === "GET") return json(res, 200, { kept: code.libs.kept(id) });
      return m === "POST" ? json(res, 200, { kept: code.libs.renew(id) }) : fail(res, 405, "use GET or POST");
    }
    if (what === "diff") return m === "GET" ? json(res, 200, code.diff(id, { from: q.get("from") || null, to: q.get("to") || null })) : fail(res, 405, "use GET");
    if (what === "download") {
      if (m !== "GET") return fail(res, 405, "use GET");
      const c = await code.read(id, { version: q.get("version") || null });
      const name = code.downloadName(id, c);
      // Always a download, never a page: the text is untrusted and this address is OpenRender's own.
      const text = c.kind === "html" && c.files?.some((f) => f.id) ? code.whole(id, c.text) : c.text;
      return send(res, 200, text, "application/octet-stream", { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", ...attachment(name) });
    }
    if (what === "report") {
      if (m === "POST") return json(res, 200, code.report(id, await jsonBody()));
      if (m !== "GET") return fail(res, 405, "use GET or POST");
      const ctrl = new AbortController();
      res.on("close", () => { if (!res.writableFinished) ctrl.abort(); });
      const s = Math.min(60, Math.max(0, Number(q.get("wait")) || 0));
      const had = await code.waitReport(id, {});
      if (!s || (had.ran && code.enough(had, s))) return json(res, 200, had);
      // No open page has run it for that long: the server's own browser does.
      const ours = looker.available && !code.kindIs(id, "code");
      let why = ours ? "OpenRender's browser was busy" : null;
      const seen = code.waitReport(id, { want: s, ms: (ours ? 45 + s : Math.max(s, 10)) * 1000, signal: ctrl.signal });
      const r = await (ours ? Promise.race([seen, looker.run(id, { of: code.hash(id), watch: s, saved: runtime.mine(req) }).then((x) => { why = x.why || "it ended early"; return code.waitReport(id, { want: s, ms: 500 }); })]) : seen);
      if (ctrl.signal.aborted) return;
      ctrl.abort();       // nobody waits for seen any more
      return json(res, 200, r.ran ? r : { ran: false, ...(ours ? { why } : { browser: false }), note: r.note });
    }
    return fail(res, 404, "no such route");
  }

  // ---------- animations

  async function motionApi(req, res, id, rest) {
    const m = req.method, q = new URL(req.url, "http://x").searchParams, version = q.get("version") || null;
    const body = async () => { const b = await readJsonBody(req, MAX_OPS_BODY); if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); } return b; };
    const by = (b) => ({ base: b.base ?? null, author: versions.authorOf(b), client: typeof b.client === "string" ? b.client.slice(0, 64) : undefined });
    if (!rest) {
      if (m === "GET") return json(res, 200, motion.read(id, { version }));
      if (m !== "PUT") return fail(res, 405, "use GET or PUT");
      const b = await body();
      return json(res, 200, await locked(id, () => { const o = by(b); return ownWrite(id, o.author, () => motion.write(id, b.motion, o)); }));
    }
    if (rest === "ops") {
      if (m !== "POST") return fail(res, 405, "use POST");
      const b = await body(), o = by(b);
      const r = await applyBatches(id, b, (ops) => ownWrite(id, o.author, () => motion.ops(id, ops, o)), () => { const { motion: _, vars, fonts, ...now } = motion.read(id); return now; });
      return json(res, 200, r);
    }
    // Where somebody speaks in one of its sounds, in seconds of the file: an agent's captions are timed by it.
    if (rest === "speech") {
      if (m !== "GET") return fail(res, 405, "use GET");
      const src = String(q.get("src") || "");
      store.readFile(id, src);
      return send(res, 200, (await pageFile.make(id, "speech", { of: src })).body, "application/json; charset=utf-8");
    }
    if (rest === "export" && /^(mp4|mov|gif|zip)$/i.test(q.get("format") || "")) {
      if (m !== "GET") return fail(res, 405, "use GET");
      if (version) throw new StoreError(400, "an earlier version goes out as html; restore it first for a video");
      const f = await pageFile.make(id, q.get("format").toLowerCase());
      return send(res, 200, f.body, f.type, { "x-content-type-options": "nosniff", ...leftHead(f.left), ...attachment(f.name) });
    }
    if (rest === "export") {
      if (m !== "GET") return fail(res, 405, "use GET");
      const f = motion.exportFile(id, { format: q.get("format") || "html", version });
      return send(res, 200, f.body, "application/octet-stream", { "x-content-type-options": "nosniff", "content-security-policy": "default-src 'none'; sandbox", "x-openrender-left-out": encodeURIComponent(JSON.stringify(f.left)), ...attachment(f.name) });
    }
    return fail(res, 404, "no such route");
  }

  // ---------- versions: of every type at one path; a design, a whiteboard or a deck keeps them in lib/versions.mjs,
  // the others under their own paths (doc, sheet, dash, ds), which this hands on to.

  const queryAuthor = (req) => {
    const q = new URL(req.url, "http://x").searchParams;
    return versions.authorOf({ as: q.get("as"), name: q.get("name") });
  };

  async function versionsApi(req, res, id, rest) {
    const m = req.method;
    const a = store.get(id);
    const [vid, action, more] = rest ? rest.split("/").filter(Boolean) : [];
    const own = VERSIONED.includes(a.type);
    const other = { doc: docs, sheet: sheets, data: dash, "design-system": ds }[a.type];
    if (!own && !other) throw new StoreError(400, `a ${a.type} keeps no versions`);
    const bodyOf = async () => {
      const b = await readJsonBody(req);
      const q = new URL(req.url, "http://x").searchParams;
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    if (!vid) {
      if (m !== "GET") return fail(res, 405, "use GET");
      if (new URL(req.url, "http://x").searchParams.get("count") === "1") { const l = own ? null : other.versions(id); return json(res, 200, own ? versions.brief(id) : { count: l.length, last: l[0]?.at || null }); }
      return json(res, 200, own ? versions.list(id) : other.versions(id, { changes: true }));
    }
    if (!action) {
      if (m === "PATCH") {
        if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
        const { name } = await readJsonBody(req);
        return json(res, 200, await locked(id, () => (own ? versions : other).nameVersion(id, vid, name)));
      }
      if (m !== "GET") return fail(res, 405, "use GET, or PATCH with a name");
      return json(res, 200, own ? versions.get(id, vid) : other.version(id, vid));
    }
    if (action === "restore" && !more) {
      if (m !== "POST") return fail(res, 405, "use POST");
      if (a.readOnly) throw new StoreError(403, `${id} is read-only; duplicate it to edit`);
      const b = await bodyOf();
      if (own) return json(res, 200, await locked(id, () => { if (a.type === "code") code.restorable(id, b.base, versions.authorOf(b)); if (a.type !== "code") unseen.mayRestore(id, versions.authorOf(b)); return pinsStay(id, () => ownWrite(id, versions.authorOf(b), () => versions.restore(id, vid, versions.authorOf(b)), { free: true })); }));
      const author = other.authorOf(b);
      return json(res, 200, await locked(id, () => { unseen.mayRestore(id, author); return ownWrite(id, author, () => other.restore(id, vid, author), { free: true }); }));
    }
    // The artifact as it was, in the shape the live path reads it: canvas, board or deck.
    if (own && !more && ["canvas", "board", "deck", "code", "motion"].includes(action)) {
      if (m !== "GET") return fail(res, 405, "use GET");
      const v = versions.get(id, vid);
      const part = v.canvas || v.board || v.deck || v.code || v.motion;
      if (!v[action]) throw new StoreError(400, `a ${a.type} has no ${action}`);
      return json(res, 200, part);
    }
    return fail(res, 404, "no such route");
  }

  // ---------- what agents changed, and taking one change back (lib/agent-changes.mjs)

  async function agentApi(req, res, id, rest) {
    const m = req.method;
    const [what, cid, action, more] = rest ? rest.split("/").filter(Boolean) : [];
    if (!what) return m === "GET" ? json(res, 200, changes.list(id)) : fail(res, 405, "use GET");
    if (what !== "changes" || !cid || more) return fail(res, 404, "no such route");
    if (!action) return m === "GET" ? json(res, 200, changes.get(id, cid)) : fail(res, 405, "use GET");
    if (action !== "undo") return fail(res, 404, "no such route");
    if (m !== "POST") return fail(res, 405, "use POST");
    const b = await readJsonBody(req);
    const ok = (v) => v === "keep" || v === "undo";
    const overlaps = b.overlaps ?? null;
    if (overlaps != null && !ok(overlaps) && !(typeof overlaps === "object" && !Array.isArray(overlaps) && Object.values(overlaps).every(ok))) throw new StoreError(400, "overlaps is \"keep\", \"undo\" or {<key>: \"keep\" | \"undo\"}");
    // As its own writes go to a sheet, or the rows its undo puts back read as somebody else's.
    const session = changes.session(), client = b.as === "agent" && session ? `agent-${session}`.slice(0, 64) : typeof b.client === "string" ? b.client.slice(0, 64) : undefined;
    const who = versions.authorOf(b);
    const r = await locked(id, () => pinsStay(id, () => ownWrite(id, who, () => changes.undo(id, cid, who, { overlaps, client, writes: b?.writes ?? null, only: b?.only ?? null }), { free: true })));
    // A doc: the agent's last word in a comment on the words it changed doesn't stand as done any more.
    if (r?.undone && who.kind !== "agent" && r.agent?.kind === "agent" && r.places?.some((p) => p.tab)) { try { comments.undoneOn(id, { agent: r.agent, places: r.places, by: who }); } catch {} }
    return json(res, 200, r);
  }

  // ---------- comments

  async function commentsApi(req, res, id, rest) {
    const m = req.method;
    const q = new URL(req.url, "http://x").searchParams;
    const body = async () => {
      const b = m === "GET" ? {} : await readJsonBody(req);
      if (q.get("as") && b.as == null) { b.as = q.get("as"); if (q.get("name")) b.name = q.get("name"); }
      return b;
    };
    const parts = rest ? rest.split("/") : [];
    if (!parts.length) {
      if (m === "GET") return json(res, 200, comments.list(id));
      if (m === "POST") return json(res, 201, comments.create(id, await body()));
      return fail(res, 405, "use GET or POST");
    }
    if (parts.length === 1 && parts[0] === "resolve-all") {
      if (m !== "POST") return fail(res, 405, "use POST");
      return json(res, 200, comments.resolveAll(id, await body()));
    }
    const [tid, what, mid] = parts;
    if (parts.length === 1) {
      if (m === "PATCH") return json(res, 200, comments.update(id, tid, await body()));
      if (m === "DELETE") return json(res, 200, comments.removeThread(id, tid, await body()));
      return fail(res, 405, "use PATCH or DELETE");
    }
    if (what === "messages" && parts.length === 2) {
      if (m !== "POST") return fail(res, 405, "use POST");
      return json(res, 201, comments.reply(id, tid, await body()));
    }
    if (what === "messages" && parts.length === 3) {
      if (m === "PATCH") return json(res, 200, comments.editMessage(id, tid, mid, await body()));
      if (m === "DELETE") return json(res, 200, comments.deleteMessage(id, tid, mid, await body()));
      return fail(res, 405, "use PATCH or DELETE");
    }
    if (what === "messages" && parts.length === 4 && parts[3] === "restore") return m === "POST" ? json(res, 200, comments.restoreMessage(id, tid, mid, await body())) : fail(res, 405, "use POST");
    return fail(res, 404, "no such route");
  }

  // The access token, given once in a browser: a cookie stands for it from then on.
  async function access(req, res, url) {
    if (!gate.needsToken) return send(res, 404, "not found");
    if (req.method === "GET" || req.method === "HEAD") return send(res, 200, accessPage(url.searchParams.get("next")), MIME[".html"], PAGE);
    if (req.method !== "POST") return send(res, 405, "method not allowed");
    const form = new URLSearchParams((await readBody(req, 4096)).toString("utf8"));
    const cookies = gate.signIn(req, form.get("token"));
    if (!cookies) return send(res, 401, accessPage(form.get("next"), true), MIME[".html"], PAGE);
    res.writeHead(303, { location: backTo(form.get("next")), "set-cookie": cookies, "cache-control": "no-store" });
    res.end();
  }

  // The folder of the render a file was found in (/_blob/ looks in every one).
  const renderOf = (f) => {
    const base = f.startsWith(store.artifactsDir + path.sep) ? store.artifactsDir : canvasesDir;
    return path.join(base, path.relative(base, f).split(path.sep)[0]);
  };

  // A picture named by its hash in a board or a note copied from another design is still found, in the design it came from
  // (the hosted site loads that one first: loadCopied in site/lib/supabase/host.mjs). null: it has it itself, or nobody does.
  // Only pictures: not a page, nor a dashboard's upload (those have no ending).
  const PICTURE = /\.(png|jpe?g|gif|webp|avif|svg)$/i;
  const copied = (id, rel) => {
    const hash = /^assets\/([0-9a-f]{32})\.[a-z0-9]{1,5}$/.exec(rel)?.[1];
    const f = hash && store.get(id) && !fs.existsSync(path.join(store.rootOf(id), rel)) ? store.sharedBlob(hash) : null;
    return f && PICTURE.test(f) ? f : null;
  };
  // A file served through another render's address, or by its name alone: a code render's keeps the rules of its own
  // (rawCode), whichever of the two it is.
  const heldBy = (f, res) => rawCode(path.basename(renderOf(f)), path.basename(f), res) || {};

  async function handle(req, res) {
    const url = new URL(req.url, "http://localhost");
    let p;
    try { p = decodeURIComponent(url.pathname); } catch { return send(res, 400, "bad path"); }

    // Every route below is behind this (lib/gate.mjs).
    const kind = kindOf(p);
    res.setHeader("x-content-type-options", "nosniff");
    // What a sandboxed frame may read (its origin is "null"): fonts, scripts, data files. No other site's, and no "*".
    if (kind === "file" || kind === "app") res.setHeader("access-control-allow-origin", "null");
    else if (kind === "private") res.setHeader("cross-origin-resource-policy", "same-origin");
    const no = gate.check(req, p);
    if (no) {
      req.resume();
      if (no.login) return send(res, 401, accessPage(url.pathname + url.search), MIME[".html"], PAGE);
      return p.startsWith("/api/") ? fail(res, no.status, no.message) : send(res, no.status, no.message);
    }
    if (p === "/access") return access(req, res, url);

    if (p === "/api/events") return hub.connect(req, res);
    if (p.startsWith("/api/")) {
      if (p !== "/api/info") store.here();
      if (p === "/api/comments") {
        if (req.method !== "GET") return fail(res, 405, "use GET");
        const q = url.searchParams;
        return json(res, 200, comments.all({ id: q.get("id") || null, status: q.get("status") || "open" }));
      }
      if (p === "/api/info") {
        const pub = (env.OPENRENDER_PUBLIC_URL || "").trim().replace(/\/+$/, "");
        // data: the folder this server keeps renders in, and other folders on this machine with renders (server.mjs
        // dataFolders), for the home page and the MCP server to say which is which. Only from start() on the default.
        // viewer: the app's files as this server has them; an open page that finds another one after the server was
        // gone a while offers to reload (viewer/install.js)
        let viewer = null;
        try { viewer = viewerVersion(VIEWER); } catch {}
        // newer: a higher OpenRender on this computer already (lib/newer.mjs), the line that says how to get it; looked
        // for again a minute on. Not on a shared server, whose people don't run it.
        if (!secret && Date.now() - newerAt > 60000) { newerAt = Date.now(); try { newer = newerLine(newerOnDisk(root), { server: true }) || null; } catch { newer = null; } }
        return json(res, 200, { version: VERSION, viewer, export: exporter.available, browser: !!thumbs.browser, publicUrl: pub || null, local: !pub, ...(codeRenders ? {} : { not: ["code", "motion"] }), ...(data ? { data } : {}), ...(newer && !secret ? { newer } : {}) });
      }
      // Claude Code's hooks for an agent's session (bin/at-work.mjs): {asker, state: "asked" | "done"}
      // The plugin's hook as he sends a message (bin/at-work.mjs where): {asker} -> {say: [lines for the agent]}
      if (p === "/api/agent/where") {
        if (req.method !== "POST") return fail(res, 405, "use POST");
        const b = await readJsonBody(req, 4096);
        if (typeof b?.asker !== "string" || !/^[a-f0-9]{16,64}$/.test(b.asker)) return fail(res, 400, "asker (a hash)");
        return json(res, 200, { say: whereFor(b.asker) });
      }
      if (p === "/api/agent/at-work") {
        if (req.method !== "POST") return fail(res, 405, "use POST");
        const b = await readJsonBody(req, 4096);
        if (typeof b?.asker !== "string" || !/^[a-f0-9]{16,64}$/.test(b.asker) || !["asked", "done"].includes(b.state)) return fail(res, 400, "asker (a hash) and state (asked or done)");
        return json(res, 200, { pages: atWork(b.asker, b.state) });
      }
      if (p === "/api/canvases") {
        return json(res, 200, store.list().filter((a) => a.readOnly).map((a) => ({
          name: a.id, title: a.title, index: store.get(a.id).index, source: a.source,
        })));
      }
      return api(req, res, p);
    }
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "method not allowed");
    // ours: a file of the app. serve: a render's, which must really be inside its folder (a link out of it is not).
    const ours = (f, extra = PAGE) => sendFile(res, f, extra, req.method === "HEAD", req);
    const serve = (f, root, extra = {}) => (staysIn(root, f) ? sendFile(res, f, extra, req.method === "HEAD", req) : send(res, 403, "no"));
    // A board's file in its frame, the board shim added when it has none (shimmed).
    const serveBoard = (f, root, rel, extra) => {
      let html = staysIn(root, f) && !extra ? shimmed(req, rel, f) : null;
      // a slide's number from PowerPoint (its slide-number field): the number it has in the deck now, counted as
      // PowerPoint counts, skipped ones too
      if (!extra && /^project\/slide-[\w-]+\.html$/.test(rel) && staysIn(root, f)) {
        let text = html;
        try { if (text == null && fs.statSync(f).size < 4e6) text = fs.readFileSync(f, "utf8"); } catch {}
        if (text?.includes('data-oa-field="slidenum"')) {
          let n = 0;
          try { n = JSON.parse(fs.readFileSync(path.join(root, "project", "deck.json"), "utf8")).slides.findIndex((x) => x.file === rel.slice("project/".length)) + 1; } catch {}
          if (n > 0) html = slideNumbered(text, n);
        }
      }
      if (html == null) return serve(f, root, extra);
      return send(res, 200, req.method === "HEAD" ? undefined : html, MIME[".html"], { "content-security-policy": SANDBOX, "cache-control": "no-cache", vary: "sec-fetch-dest" });
    };

    if (p === "/") search.warm();
    if (p === "/" || p === "/index.html" || p === "/trash") return ours(path.join(VIEWER, "home.html"));
    if (p === "/favicon.ico") return ours(path.join(VIEWER, "favicon.svg"));
    // The frame a doc's diagrams are drawn in: for a frame, never a page of its own (HEAD: the page asks if it is here).
    if (p === DIAGRAM_FRAME) {
      const dest = req.headers["sec-fetch-dest"], f = diagramFrame(req.headers.host);
      if (req.method === "GET" && dest && dest !== "iframe") return send(res, 403, "This runs inside a doc's page only.");
      return send(res, 200, req.method === "HEAD" ? undefined : f.html, MIME[".html"], f.headers);
    }
    // The geometry library of 3D parts, kept packed: asked for by a thread in a sandboxed frame, whose origin is nobody's.
    if (p === "/viewer/vendor/cad/opencascade.wasm") {
      const f = path.join(VIEWER, "vendor/cad/opencascade.wasm.br"), head = { "content-type": "application/wasm", "access-control-allow-origin": "*", vary: "accept-encoding" };
      if (/\bbr\b/.test(req.headers["accept-encoding"] || "")) return ours(f, { ...head, "content-encoding": "br" });
      return brotliDecompress(fs.readFileSync(f), (no, wasm) => (no ? send(res, 500, "it can't be unpacked") : send(res, 200, req.method === "HEAD" ? undefined : wasm, head["content-type"], head)));
    }
    if (p.startsWith("/viewer/")) {
      const f = inside(VIEWER, p.slice("/viewer/".length));
      return f ? ours(f) : send(res, 403, "no");
    }
    if (p.startsWith("/thumbs/")) {
      const f = thumbs.file(p.slice("/thumbs/".length));
      // A thumbnail's name is a hash of its board file: the same name is always the same picture.
      return f ? ours(f, { "cache-control": "public, max-age=31536000, immutable" }) : send(res, 404, "no such thumbnail");
    }
    if (p.startsWith("/_blob/")) {
      const f = store.findBlob(p.slice("/_blob/".length).split("/")[0]);   // only ever a file inside its own render
      // Asset ids are content hashes: the same id is always the same bytes.
      return f ? serve(f, renderOf(f), { "cache-control": "public, max-age=31536000, immutable", ...heldBy(f, res) }) : send(res, 404, "no such asset");
    }
    let m = p.match(/^\/a\/([^/]+)\/?$/);
    if (m) {
      let a = null;
      try { a = store.get(m[1]); } catch {}
      const type = a?.type, extra = type === "code" ? { "content-security-policy": pageCsp(req.headers.host, m[1]) } : type === "motion" ? { "content-security-policy": motionPageCsp(req.headers.host, m[1]) } : type === "doc" ? { "content-security-policy": docPageCsp(req.headers.host, m[1]) } : PAGE;
      const f = path.join(VIEWER, "artifact.html"), html = a && !secret ? renderPage(a, f, req) : null;
      if (!html) return ours(f, extra);
      const etag = `"p-${crypto.createHash("sha1").update(html).digest("base64url").slice(0, 20)}"`, headers = { "cache-control": "no-cache", etag, ...extra };
      if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
      return send(res, 200, req.method === "HEAD" ? undefined : html, MIME[".html"], headers);
    }
    // What makes a render installable as an app of its own; not on a shared server, whose pages don't name it.
    m = !secret && p.match(/^\/a\/([^/]+)\/app\.webmanifest$/);
    if (m) return send(res, 200, JSON.stringify(appManifest(store.get(m[1]))), "application/manifest+json; charset=utf-8", { "cache-control": "no-cache" });
    m = !secret && p.match(/^\/a\/([^/]+)\/app-icon\.svg$/);
    if (m) { const svg = appIconSvg(store.get(m[1])); return svg ? send(res, 200, svg, "image/svg+xml", { "cache-control": "no-cache" }) : send(res, 404, "it has its kind's icon"); }
    // The picture that goes with a link to a render, taken when somebody asks for it (lib/thumbs.mjs). On a shared
    // server too: there only the render's owner gets here (the hosted site reads the row as theirs first).
    m = p.match(/^\/a\/([^/]+)\/picture\.jpg$/);
    if (m) {
      store.get(m[1]);
      const f = await thumbs.picture(m[1]);
      return f ? ours(f, { "cache-control": "no-cache" }) : send(res, 404, "no picture of it");
    }
    // The document a code render runs in: for a frame, never a page of its own.
    m = p.match(/^\/a\/([^/]+)\/run\/$/);
    if (m) {
      const dest = req.headers["sec-fetch-dest"], moves = store.get(m[1]).type === "motion";
      // A frame of an animation as a picture (lib/look.mjs): a page of its own, sandboxed by its headers all the same.
      if (moves && url.searchParams.has("still")) { const q = url.searchParams, f = motion.still(m[1], { times: q.get("still"), w: q.get("w"), cols: q.get("cols"), host: req.headers.host }); return send(res, 200, f.html, MIME[".html"], f.headers); }
      if (dest && dest !== "iframe") return send(res, 403, "This runs inside its render's page only.");
      if (moves) { const f = motion.frame(req.headers.host); return send(res, 200, req.method === "HEAD" ? undefined : f.html, MIME[".html"], f.headers); }
      const f = await code.frame(m[1], { host: req.headers.host, version: url.searchParams.get("v") || null, hash: url.searchParams.get("h") || null, dark: url.searchParams.get("theme") === "dark", card: url.searchParams.has("card"), libs: !gate.needsToken });
      return send(res, 200, req.method === "HEAD" ? undefined : f.html, MIME[".html"], f.headers);
    }
    // A file a web page names beside it (style.css, app.js): the code file of that title made with it (lib/code.mjs beside), for its frame.
    m = p.match(/^\/a\/([^/]+)\/run\/([A-Za-z0-9][A-Za-z0-9._-]{0,80})$/);
    if (m) {
      const dest = req.headers["sec-fetch-dest"];
      if (dest && !["script", "style", "empty"].includes(dest)) return send(res, 403, "This loads inside its page only.");
      const f = code.sibling(m[1], m[2]);
      if (!f) return send(res, 404, `no code file titled ${m[2]} beside this page`);
      return send(res, 200, req.method === "HEAD" ? undefined : f.text, f.type, { "cache-control": "no-store", "x-content-type-options": "nosniff" });
    }
    // A library, a style or a font the page loads from the web, as it is kept beside it (lib/code-libs.mjs).
    m = url.pathname.match(/^\/a\/([^/]+)\/run\/libs\/([a-z0-9.-]+)((?:\/.*)?)$/);
    if (m) {
      const dest = req.headers["sec-fetch-dest"], id = decodeURIComponent(m[1]);
      if (dest && !["script", "style", "font", "empty", "worker"].includes(dest)) return send(res, 403, "This loads inside its page only.");
      if (store.get(id).type !== "code") return send(res, 404, "not a web page");
      const f = await code.libs.get(id, m[2], m[3] + url.search), open = { "x-content-type-options": "nosniff" };
      if (!f) return send(res, 404, "not a host a page loads from");
      if (f.to) return send(res, 302, undefined, undefined, { ...open, location: f.to, "cache-control": "no-store" });
      return send(res, 200, req.method === "HEAD" ? undefined : f.buf, f.type, { ...open, "cache-control": "no-cache" });
    }
    m = p.match(/^\/a\/([^/]+)\/_blob\/([0-9a-f]{32})$/);
    if (m) {
      const f = dash.blobFile(m[1], m[2]);
      return f ? serve(f, store.rootOf(m[1]), { "cache-control": "public, max-age=31536000, immutable" }) : send(res, 404, "no such file");
    }
    // A file as it was in a version, for a version shown read-only: the shim as always, a file the version doesn't
    // hold (an image it doesn't name) as it is now.
    m = p.match(/^\/a\/([^/]+)\/v\/([A-Za-z0-9_-]{1,40})\/files\/(.+)$/);
    if (m) {
      if (path.posix.basename(m[3]) === "support.js") return serveShim(req, res, m[1]);
      if (!safeRel(m[3])) return send(res, 403, "no");
      const old = versions.fileOf(m[1], m[2], m[3]);
      if (old) {
        const type = MIME[path.extname(m[3]).toLowerCase()] || "application/octet-stream";
        const raw = rawCode(m[1], m[3], res);
        return serve(old, store.rootOf(m[1]), { ...raw, "content-type": raw?.["content-type"] || type, "cache-control": "public, max-age=31536000, immutable" });
      }
      const other = copied(m[1], m[3]);
      if (other) return serve(other, renderOf(other), { ...heldBy(other, res), ...rawCode(m[1], path.basename(other), res) });
      const { file } = store.readFile(m[1], m[3]);
      return serveBoard(file, store.rootOf(m[1]), m[3], rawCode(m[1], m[3], res) || undefined);
    }
    m = p.match(/^\/a\/([^/]+)\/files\/(.+)$/);
    if (m) {
      if (path.posix.basename(m[2]) === "support.js") return serveShim(req, res, m[1]);
      if (!safeRel(m[2])) return send(res, 403, "no");
      // A design system's preview in the frame it runs in: tokens, fonts, bundle.css, the carried libraries and
      // bundle.js loaded, data-theme set. Scripts load only from this server.
      if (url.searchParams.has("frame") && /^project\/components\/[^/]+\/preview\.html$/.test(m[2])) {
        const a = store.get(m[1]);
        if (a.type === "design-system") {
          const html = ds.frame(m[1], m[2].slice("project/".length), { theme: url.searchParams.get("frame"), cover: url.searchParams.has("cover") });
          const origin = `http://${req.headers.host || "127.0.0.1"}`;
          return send(res, 200, html, MIME[".html"], { "content-security-policy": `${SANDBOX}; script-src 'unsafe-inline' 'unsafe-eval' ${origin}` });
        }
      }
      const other = copied(m[1], m[2]);
      if (other) return serve(other, renderOf(other), { ...heldBy(other, res), ...rawCode(m[1], path.basename(other), res) });
      const { file } = store.readFile(m[1], m[2]);
      return serveBoard(file, store.rootOf(m[1]), m[2], rawCode(m[1], m[2], res) || undefined);
    }
    m = p.match(/^\/c\/([^/]+)\/(.*)$/);
    if (m && canvasesDir) {
      const base = inside(canvasesDir, m[1]);
      if (!base) return send(res, 403, "no");
      if (path.basename(m[2]) === "support.js") return serveShim(req, res, null);
      const f = safeRel(m[2]) && inside(base, m[2]);
      return f ? serveBoard(f, base, m[2]) : send(res, 403, "no");
    }
    send(res, 404, "not found");
  }

  // A deck still called "Untitled presentation" takes the words of its first slide's heading as its name, once
  // they are there, so the tab, Your renders and the PDF and PPTX are named for it. A name given by hand stays.
  function nameDeck(id, deck) {
    try {
      const a = store.get(id);
      if (a.type !== "slides" || !unnamed("slides", a.title)) return;
      const first = deck?.slides?.[0];
      if (!first) return;
      const text = fs.readFileSync(store.slideFile(id, first.file), "utf8");
      const h = /<(h[1-3])\b[^>]*>([\s\S]*?)<\/\1>/i.exec(text);
      const words = h ? h[2].replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim() : "";
      if (!words) return;
      const na = store.update(id, { title: words.slice(0, 120) });
      hub.emit({ type: "renamed", id, title: na.title });
      return na.title;
    } catch {}
  }

  // The board shim, after a line that sets the design's tweaks. Revalidated by a hash of what is sent.
  let shimCache = null;
  // The design system a design or a deck uses, as its boards and slides take it: the tokens.css link, and for a deck
  // the variables it maps from the system (ground, ink, accent, lines, body and title fonts) over the deck's own. Every mapped
  // name is there, null when nothing sets it, so a page that sends these to a slide can also take them away.
  const DECK_MAPPED = ["ink", "ink-2", "accent", "line", "soft", "placeholder", "slide-bg", "font", "font-heading"];
  function systemOf(id) {
    const meta = store.get(id);
    const type = meta.type;
    const sysId = ["design", "slides", "code", "whiteboard", "doc", "sheet"].includes(type) && meta.designSystem ? meta.designSystem : null;
    let title = null;
    try { title = sysId ? store.get(sysId).title : null; } catch {}
    // it keeps the look it had until the system changes or he asks for the new one (lib/ds.mjs earlier)
    const before = !!sysId && ds.earlier(sysId, meta.systemLook);
    const out = { designSystem: sysId, ...(title ? { title } : {}), ...(before ? { before } : {}), href: sysId ? `/api/artifacts/${encodeURIComponent(sysId)}/ds/tokens.css${before ? "?before=1" : ""}` : null, vars: null };
    if (sysId && (type === "design" || type === "slides")) try { out.kit = ds.kitOf(sysId, { before, had: type === "slides" }); } catch {}
    if (sysId && type === "sheet") try { out.sheet = ds.sheetLook(sysId); } catch {}
    if (type === "slides") {
      let vars = store.deckVars(id);
      if (sysId) {
        try {
          const own = vars?.["slide-bg"];
          // a colour in any form the system may write it, as the hex isDarkColour and groundVars read
          const hex = (c) => (toRgb(c) ? hexOf({ ...toRgb(c), a: 1 }) : c);
          vars = { ...(vars || {}), ...ds.deckVars(sysId, { before }), ...(own && !/^#fff(fff)?$/i.test(own) ? { "slide-bg": own } : {}) };
          // The deck's own dark background over a system with dark text: light text after all.
          // Only its text turns light: the system's accent, lines and cards stay.
          if (isDarkColour(hex(vars["slide-bg"])) && (!vars.ink || isDarkColour(hex(vars.ink)))) {
            const g = groundVars(hex(vars["slide-bg"]));
            vars = { ...vars, ink: g.ink, "ink-2": g["ink-2"], placeholder: g.placeholder };
          }
        } catch {}
      }
      out.vars = { ...Object.fromEntries(DECK_MAPPED.map((k) => [k, null])), ...(vars || {}) };
    }
    // A whiteboard: the system's own names on its world, so a note's fill: var(--name) is the system's, and its font.
    if (type === "whiteboard" && sysId) {
      try { const sans = ds.lookOf(sysId, { before }).fonts?.sans; out.vars = { ...ds.tokenVars(sysId), ...(sans ? { "note-font": sans } : {}) }; } catch {}
    }
    // A doc: its headings in the system's display or heading face, its words in its body face, both in its ink, links in its
    // accent, a table in its lines (ds.docLook);
    // the system's own font files with them. A doc's headings are in its serif and its words in its sans unless a person
    // picked others in its Style, so those two are what the system sets.
    if (type === "doc" && sysId) {
      try {
        const look = ds.docLook(sysId, { before });
        out.vars = { "doc-sans": look.sans, "doc-serif": look.serif, "doc-link": look.link, accent: look.link, ink: look.ink, "ink-2": look.ink2, "doc-head": look.head, line: look.line, "surface-2": look.soft, ...Object.fromEntries((look.charts.length ? chartColours(look.charts) : []).map((c, i) => [`doc-chart-${i + 1}`, c])) };
        if (look.fontFaces) out.fontFaces = look.fontFaces;
      } catch {}
    }
    return out;
  }

  function serveShim(req, res, id) {
    const file = path.join(VIEWER, "dc-shim.js");
    let st;
    try { st = fs.statSync(file); } catch { return send(res, 404, "not found"); }
    if (!shimCache || shimCache.mtime !== st.mtimeMs) shimCache = { mtime: st.mtimeMs, text: fs.readFileSync(file, "utf8") };
    let tweaks = null, sys = "";
    if (id) {
      try {
        const meta = store.get(id);
        const type = meta.type;
        // The design system a design or a deck uses: its tokens.css first in every board's head, so var(--name) works
        // there and the board's own styles still win. A change to the system reaches open boards as a "ds" message.
        const sy = systemOf(id);
        if (sy.href) {
          sys = `(function(){try{var l=document.createElement("link");l.rel="stylesheet";l.href=${JSON.stringify(sy.href)};l.setAttribute("data-oa-ds","");var h=document.head||document.documentElement;h.insertBefore(l,h.firstChild);}catch(e){}})();\n`;
        }
        if (type === "design") {
          const t = store.readTweaks(id);
          if (t.tweaks.length) tweaks = cssOf(t.tweaks, t.values);
        } else if (type === "slides") {
          // A deck on a design system takes its ground, ink, accent, lines, body font and title font.
          const vars = Object.fromEntries(Object.entries(sy.vars || {}).filter(([, v]) => v != null));
          if (Object.keys(vars).length) tweaks = { vars, attrs: {} };
        }
      } catch {}
    }
    const body = sys + (tweaks ? `window.__OPENRENDER_TWEAKS=${JSON.stringify(tweaks).replace(/</g, "\\u003c")};\n` : "") + shimCache.text;
    const etag = `"${textHash(body)}"`;
    const headers = { "cache-control": "no-cache", etag };
    if (req.headers["if-none-match"] === etag) { res.writeHead(304, headers); return res.end(); }
    res.writeHead(200, { "content-type": MIME[".js"], ...headers });
    res.end(req.method === "HEAD" ? undefined : body);
  }

  // The agent session a render made by this request is made in, when the request names it apart from its session.
  // x-openrender-agent: the agent's name (encoded), kept with what it makes.
  const inSession = (req, fn) => {
    const s = req.headers["x-openrender-made-in"], named = () => { const n = agentNameOf(req.headers["x-openrender-agent"]); return n ? madeName.run(n, fn) : fn(); };
    return typeof s === "string" && /^[\w-]{4,64}$/.test(s) ? madeIn.run(s, named) : named();
  };
  // An agent reading an artifact (a GET with its session) is said to its open pages, so a person sees it at work from its
  // first read and not only at its first write, which can come half a minute later. Once in 4 s each, per session.
  const readAt = new Map();
  // What the person has selected in each open render, in words (PUT /selected), for its agent.
  const selected = new Map(), SELECTED_MS = 30 * 60000;
  // Anything else it sends (a suggestion, a reply, a write) says it did something: "is reading" goes, as with a write.
  function readSign(session, req) {
    const m = /^\/api\/artifacts\/([\w-]{4,64})(?:\/(?!events|thumb)|\?|$)/.exec(req.url) || (/^\/api\/comments\?/.test(req.url) && /[?&](?:id|artifact)=([\w-]{4,64})/.exec(req.url));
    if (!m) return;
    noteAsker(req, m[1]);
    const read = req.method === "GET", where = read ? readWhere(m[1], req.url) : null, k = `${session} ${m[1]} ${read} ${where}`, t = Date.now();
    if (t - (readAt.get(k) || 0) < (read ? 4000 : 1000)) return;
    if (readAt.size > 500) readAt.clear();
    readAt.set(k, t);
    hub.emit({ type: "agent", id: m[1], state: read ? "reading" : "did", ...(where ? { where } : {}), agent: { name: agentNameOf(req.headers["x-openrender-agent"]) || "Agent", kind: "agent" } });
  }
  // Where in a sheet it reads (get_sheet: sheet/values?sheet=&range=): "B1:E122 on Bank lines", or the tab's name. Where in
  // a deck: a slide's file read, or the deck read for one slide (get_deck {slide}): "slide 4".
  function readWhere(id, url) {
    const slide = /\/files\/project\/([^/?]+\.html)(?:\?|$)/.exec(url) || /\/deck\?(?:.*&)?slide=([\w-]{1,64})/.exec(url);
    if (slide) {
      try {
        const name = decodeURIComponent(slide[1]), n = store.readDeck(id).deck.slides.findIndex((s) => s.file === name || s.id === name);
        return n >= 0 ? `slide ${n + 1}` : null;
      } catch { return null; }
    }
    if (!/\/sheet\/values\?/.test(url)) return null;
    try {
      const q = new URL(url, "http://x").searchParams, s = q.get("sheet"), range = q.get("range");
      const tabs = sheets.live(id).model.book.sheets, name = (s ? tabs.find((x) => x.id === s || x.name.toLowerCase() === s.toLowerCase()) : tabs[0])?.name;
      return name ? (range && /^[A-Z]{1,3}\d{0,7}(:[A-Z]{1,3}\d{0,7})?$/i.test(range) ? `${range.toUpperCase()} on ${name}` : name).slice(0, 80) : null;
    } catch { return null; }
  }
  // The sheet an Excel file was sent from (its custom properties say), when that sheet is here and can be written.
  function sheetBackOf(buf) {
    if (!sheets || buf.length < 4 || buf.readUInt32LE(0) !== 0x04034b50) return null;
    let id = null;
    try { id = readBack(buf).source; } catch { return null; }
    try { const a = id && store.get(id); return a && a.type === "sheet" && !a.readOnly ? id : null; } catch { return null; }
  }
  // Its changes beside the sheet, and its comments that aren't there already as comments, by who wrote them in Excel.
  // -> what cameBack says, comments: how many came, title
  function backOnto(id, buf, { file, author }) {
    const r = sheets.cameBack(id, buf, { file });
    if (r.asNew) return r;      // it comes in as any other file, and says why
    const text = (v) => String(v || "").replace(/\s+/g, " ").trim();
    const said = (x) => (x.author ? `${x.author} (in Excel): ${x.text}` : x.text).slice(0, 4000);
    const had = new Set((comments.list(id).threads || []).flatMap((t) => t.messages.map((m) => text(m.text))));
    const list = r.comments.filter((c) => !had.has(text(said(c)))).map((c) => ({ body: { anchor: { sheet: c.sheet, cell: c.cell }, text: said(c), ...(author ? { as: author.kind, name: author.name } : {}) }, ...(c.at ? { at: c.at } : {}), replies: c.replies.map((x) => ({ body: { text: said(x) }, ...(x.at ? { at: x.at } : {}) })) }));
    const threads = list.length && comments.createMany ? comments.createMany(id, list) : [], made = threads.length;
    if (r.back) hub.emit({ type: "sheet-back", id, back: r.back });
    return { id, title: store.get(id).title, type: "sheet", backTo: true, ...r, comments: made, threads: threads.map((t) => t.id), skipped: [], notes: r.comments.length > made ? [`${r.comments.length - made === 1 ? "A comment" : `${r.comments.length - made} comments`} in the file ${r.comments.length - made === 1 ? "was" : "were"} here already`] : [] };
  }
  // An agent's session in Claude Code, by a hash of its id (x-openrender-asker, from mcp/server.mjs): the renders it worked
  // on lately. Its hooks (bin/at-work.mjs) say the moment the person sends it a message and the moment it stops, so the
  // pages it was working on show it at work from then on, before its first call, which can come half a minute later.
  const askers = new Map();         // asker -> {name, ids: Map(artifact id -> when)}
  const ASKED_MS = 30 * 60 * 1000;
  // kept in the data folder, so a server started again (updated, or the computer woke up) still knows them
  const askersFile = dataDir ? path.join(dataDir, ".at-work.json") : null;
  try { for (const [k, a] of Object.entries(JSON.parse(fs.readFileSync(askersFile, "utf8")))) if (/^[a-f0-9]{16,64}$/.test(k) && a && Array.isArray(a.ids)) askers.set(k, { name: String(a.name || "Agent").slice(0, 60), ids: new Map(a.ids.filter((x) => Array.isArray(x) && /^[\w-]{4,64}$/.test(x[0]) && Date.now() - x[1] < ASKED_MS)) }); } catch {}
  let askersSoon = null;
  const keepAskers = () => { if (!askersFile || askersSoon) return; askersSoon = setTimeout(() => { askersSoon = null; try { const t = Date.now(), o = {}; for (const [k, a] of askers) { const ids = [...a.ids].filter(([, at]) => t - at < ASKED_MS); if (ids.length) o[k] = { name: a.name, ids }; } fs.writeFileSync(askersFile, JSON.stringify(o)); } catch {} }, 3000); askersSoon.unref?.(); };
  function noteAsker(req, id) {
    const k = req.headers["x-openrender-asker"];
    if (typeof k !== "string" || !/^[a-f0-9]{16,64}$/.test(k)) return;
    let a = askers.get(k);
    if (!a) { if (askers.size > 200) askers.delete(askers.keys().next().value); askers.set(k, a = { ids: new Map() }); }
    a.name = agentNameOf(req.headers["x-openrender-agent"]) || "Agent";
    const fresh = Date.now() - (a.ids.get(id) || 0) > 60000;
    a.ids.delete(id); a.ids.set(id, Date.now());
    // Asked something and not done: a render it goes to now, the first in this turn (a new one, or one from before the last
    // half hour), shows it at work from here until it is done, also while it writes a long change between its calls.
    if (a.asked && Date.now() - a.asked < ASKED_MS && !a.told?.has(id)) {
      (a.told ??= new Set()).add(id);
      hub.emit({ type: "agent", id, state: "asked", agent: { name: a.name, kind: "agent" } });
    }
    if (a.ids.size > 20) a.ids.delete(a.ids.keys().next().value);
    if (fresh) keepAskers();
  }
  // asked: at work on the (at most three) renders it worked on in the last half hour; done: it stopped. -> how many pages
  // Where he is on a deck's page (/viewing): {slide, n, ago, did?, asked?} with today's slide numbers, or {}; on a design's:
  // {page, pageName, boards: [{file, title}] (the middle one first), shown, ago, asked?}
  function viewingOf(id, t = Date.now()) {
    const v = viewing.get(id), ago = (at) => Math.round((t - at) / 1000);
    if (!v || t - v.at >= VIEWING_MS) return {};
    if (v.page) {
      // a design: today's page names and board titles; boards gone since are left out
      let c;
      try { c = store.readCanvas(id).canvas; } catch { return {}; }
      const named = (page, files, shown) => {
        const p = c.pages.find((x) => x.id === page);
        if (!p) return null;
        const boards = files.filter((f) => c.boards[f]).map((f) => ({ file: f, title: c.boards[f].title || f.replace(/\.dc\.html$/, "") }));
        return { page, pageName: p.name, boards, shown: Math.max(shown || 0, boards.length) };
      };
      const now = named(v.page, v.boards, v.shown), was = v.asked?.page && t - v.asked.at < 30 * 60000 ? named(v.asked.page, v.asked.boards, v.asked.shown) : null;
      return now ? { ...now, ago: ago(v.at), ...(was ? { asked: { ...was, ago: ago(v.asked.at) } } : {}) } : {};
    }
    let order = [];
    try { order = store.readDeck(id).deck.slides.map((s) => s.id); } catch { return {}; }
    const n = (sid) => order.indexOf(sid) + 1;
    const did = v.did && t - v.did.at < VIEWING_MS && n(v.did.slide) ? { label: v.did.label, slide: v.did.slide, n: n(v.did.slide), ago: ago(v.did.at) } : null;
    // the slide in view when he sent his agent the message it works on (its hook said so: atWork)
    const asked = v.asked && t - v.asked.at < 30 * 60000 && n(v.asked.slide) ? { slide: v.asked.slide, n: n(v.asked.slide), ago: ago(v.asked.at) } : null;
    return n(v.slide) ? { slide: v.slide, n: n(v.slide), ago: ago(v.at), ...(did ? { did } : {}), ...(asked ? { asked } : {}) } : {};
  }
  // What the agent is handed with his message (the plugin's hook, bin/at-work.mjs where): where he is on the decks and designs this
  // session worked on lately, so "this one" is known before it reads anything. [] when he is on none.
  function whereFor(k) {
    const a = askers.get(k), t = Date.now();
    if (!a) return [];
    return [...a.ids].filter(([, at]) => t - at < ASKED_MS).sort((x, y) => y[1] - x[1]).slice(0, 3)
      // (he is sending the message now: the slide in view now is the one meant, not the one at his message before)
      .map(([id]) => { if (!viewing.has(id)) return null; const { asked, ...v } = viewingOf(id, t); return sayUserOn(id, v); }).filter(Boolean);
  }
  function atWork(k, state) {
    let a = askers.get(k);
    const t = Date.now();
    // asked before it went to any render here (since this server started): the first it goes to is told then
    if (!a && state === "asked") { if (askers.size > 200) askers.delete(askers.keys().next().value); askers.set(k, a = { name: "Agent", ids: new Map() }); }
    if (!a) return 0;
    let ids = [...a.ids].filter(([, at]) => t - at < ASKED_MS).sort((x, y) => y[1] - x[1]).slice(0, 3).map(([id]) => id);
    // done: also where this turn went after it was asked
    if (state === "done") { ids = [...new Set([...ids, ...(a.told || [])])]; a.asked = null; a.told = null; } else { a.asked = t; a.told = new Set(ids); }
    for (const id of ids) hub.emit({ type: "agent", id, state: state === "asked" ? "asked" : "done", agent: { name: a.name, kind: "agent" } });
    // a deck he has open: the slide in view the moment he asked, for "this one" when he has moved on since (/viewing)
    if (state === "asked") for (const id of ids) { const v = viewing.get(id); if (v && t - v.at < VIEWING_MS) v.asked = v.page ? { page: v.page, boards: v.boards, shown: v.shown, at: t } : { slide: v.slide, at: t }; }
    return ids.length;
  }
  const server = http.createServer((req, res) => inSession(req, () => {
    const session = /^[\w-]{4,64}$/.test(req.headers["x-openrender-session"] || "") ? req.headers["x-openrender-session"] : null;
    if (session) { touchSession(session, agentNameOf(req.headers["x-openrender-agent"])); readSign(session, req); }
    // Where an agent's calls may each reach another server (the hosted site), what it was shown isn't known here: its writes go
    // by the base they give, and the answer says what they wrote over (replaced).
    const answer = () => unseen.during({ session: remembers ? session : null, confirm: /[?&]confirm=([\w-]+)/.exec(req.url)?.[1] ?? null, res }, () => changes.during(session, () => handle(req, res), /[?&]call=([\w-]{4,64})/.exec(req.url)?.[1] ?? null));
    (keep ? keepTo(keep, answer) : answer()).catch((e) => {
      const disk = e instanceof StoreError ? null : diskError(e);
      const status = e instanceof StoreError ? e.status : disk?.status || 500;
      if (status >= 500 && e.data?.code !== "disk" && !e.data?.away) console.error(e);      // (said once, by the store)
      if (res.headersSent) return res.end();
      const isApi = req.url.startsWith("/api/");
      if (isApi) json(res, status, { error: disk?.message || e.message, ...(e.data || {}) });
      else send(res, status, e.message);
    });
  }));

  // A slow line takes longer over 20 MB than the five minutes Node gives a request.
  if (!gate.shared) server.requestTimeout = 20 * 60_000;

  const close = () => new Promise((resolve) => {
    for (const w of watchers) w.close();
    runtime.close();
    for (const t of diskTimers.values()) clearTimeout(t);
    thumbs.close();
    looker.close();
    code.close();
    egress?.close();
    hub.close();
    talks.close();
    server.close(() => resolve());
    server.closeAllConnections?.();
  });

  return { server, store, hub, comments, thumbs, docs, sheets, dash, ds, code, versions, runtime, close };
}
