# Two renders that keep files

Whole web pages (`create_code {kind: "html"}`). What the calls do is in SKILL.md. Change the words, the look and the shape of what is saved to what the person asked for; keep how they handle a no, a file too big and a change made elsewhere.

## A receipt tracker

Photos stay, Claude reads them, and a receipt it couldn't read has a button.

```html
<!doctype html>
<title>Receipts</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 640px; margin: 32px auto; padding: 0 16px; color: #1d2733 }
  ul { padding: 0 } li { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; padding: 10px 0; border-top: 1px solid #dde3ea }
  li span { flex: 1 1 140px; overflow-wrap: anywhere } img { width: 48px; height: 48px; object-fit: cover; border-radius: 8px; background: #eef1f5 }
  button { font: inherit; padding: 6px 12px; border: 1px solid #c5ced9; border-radius: 8px; background: #fff; cursor: pointer }
</style>
<h1>Receipts</h1>
<p><button id="add">Add photos</button> <button id="rest" hidden></button> <button id="show" hidden>Show my receipts</button></p>
<p id="say" role="status"></p>
<ul id="list"></ul>
<p id="sum"></p>
<script>
const { files, pickFiles } = openrender, $ = (id) => document.getElementById(id);
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const say = (text) => { $("say").textContent = text; };
const why = (e) => (e.code === "denied" ? "You said no to that. Reload the page to be asked again." : e.message);
const SHAPE = { type: "object", required: ["shop", "date", "total"], properties: { shop: { type: "string" }, date: { type: "string", description: "YYYY-MM-DD" }, total: { type: "number" } } };
let turn = 0, facts = new Map(), unread = [];

// What Claude read, {shop, date, total}, is saved under the file's id: two pages never write over each other.
async function factOf(id) {
  if (!facts.has(id)) facts.set(id, await storage.get(id).then((r) => JSON.parse(r.value), (e) => { if (e.code !== "no_key") throw e; }));
  return facts.get(id);
}
const total = (fact) => Number(fact?.total) || 0;
async function load(ask) {
  const mine = ++turn;
  try {
    const l = await files.list({ ask });
    for (const f of l.files) await factOf(f.id);
    if (mine !== turn) return;               // a newer load is under way
    unread = l.files.filter((f) => !facts.get(f.id));
    $("list").replaceChildren(...l.files.map(row));
    $("rest").hidden = unread.length < 2;
    $("rest").textContent = `Read the ${unread.length} new ones`;
    $("sum").textContent = l.files.length ? `Total ${l.files.reduce((n, f) => n + total(facts.get(f.id)), 0).toFixed(2)}`
      : l.kept ? `${l.kept} kept, but this page ${l.access === "ask" ? "has to ask you before it shows them" : "can't show them here"}.` : "No receipts yet.";
    $("show").hidden = l.access !== "ask" || !l.kept;
  } catch (e) { say(why(e)); }
}
function row(f) {
  const img = make("img", { alt: "" }), fact = facts.get(f.id);
  files.preview(f.id).then((src) => { if (src) img.src = src; }, () => {});
  return make("li", {}, img, make("span", {}, fact ? `${fact.shop}, ${fact.date}` : `${f.name}: not read yet`),
    fact ? make("b", {}, total(fact).toFixed(2)) : make("button", { onclick: () => read([f]) }, "Read it"),
    make("button", { onclick: () => drop(f), ariaLabel: `Delete ${f.name}` }, "Delete"));
}
async function take(picked) {
  if (!picked.length) return;
  say(`Keeping ${picked.length === 1 ? picked[0].name : `${picked.length} photos`}…`);
  const wrong = new Set(), added = [];       // a no is said once, not for each photo
  await Promise.all(picked.map((file) => files.add(file).then((f) => added.push(f), (e) => wrong.add(why(e)))));
  await load();
  await read(added.filter((f) => !f.already), wrong);
}
async function read(list, wrong = new Set()) {
  for (const f of list) {
    say(`Reading ${f.name}…`);
    try {
      const fact = await claude.complete("Read this receipt.", { files: [await files.get(f.id)], schema: SHAPE });
      await storage.set(f.id, JSON.stringify(fact));
      facts.set(f.id, fact);
    } catch (e) { wrong.add(why(e)); break; }   // Claude takes 10 a minute: the rest keep their button
    await load();
  }
  say([...wrong].join(" "));
}
async function drop(f) {                     // the file first: a total without its photo shows nowhere
  try { await files.delete(f.id); facts.delete(f.id); await storage.delete(f.id); } catch (e) { say(why(e)); }
  load();
}
$("add").onclick = async () => take(await pickFiles({ accept: "image/*", multiple: true }));
$("show").onclick = () => load(true);
$("rest").onclick = () => read(unread);
files.onChange(() => load());
storage.onChange(() => { facts = new Map(); load(); });
load();
</script>
```

## A shared file drop

Everyone who opens it sees the files, adds their own and saves what they need; a CSV opens as a table.

```html
<!doctype html>
<title>File drop</title>
<style>
  body { font: 15px/1.5 system-ui, sans-serif; max-width: 860px; margin: 32px auto; padding: 0 16px; color: #1d2733 }
  #drop { display: block; width: 100%; padding: 32px 16px; border: 2px dashed #b4c0ce; border-radius: 14px; background: #f7f9fb; font: inherit; cursor: pointer }
  #drop.over { border-color: #2563eb; background: #eaf1ff } ul { padding: 0; list-style: none } progress { vertical-align: middle }
  .wide { overflow-x: auto } table { width: 100%; border-collapse: collapse } th, td { padding: 8px 10px 8px 0; border-top: 1px solid #dde3ea; text-align: left; white-space: nowrap }
  td button { font: inherit; margin-right: 6px }
</style>
<h1>File drop</h1>
<button id="drop">Drop files here, or click to pick them. Up to 20 MB each.</button>
<ul id="up"></ul>
<p id="say" role="status"></p>
<p id="none"></p>
<p><button id="show" hidden>Show the files</button></p>
<div class="wide"><table id="files"></table></div>
<h2 id="name"></h2>
<div class="wide"><table id="csv"></table></div>
<script>
const { files, pickFiles } = openrender, $ = (id) => document.getElementById(id), BY = { you: "You", owner: "The owner", visitor: "A visitor", agent: "An agent" };
const make = (tag, props, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const say = (text) => { $("say").textContent = text; };
const why = (e) => (e.code === "denied" ? "You said no to keeping files. Reload the page to be asked again." : e.message);
const size = (n) => (n < 1e6 ? `${Math.ceil(n / 1e3)} KB` : `${(n / 1e6).toFixed(1)} MB`);
const line = (cell, ...cells) => make("tr", {}, ...cells.map((c) => make(cell, {}, ...[c].flat())));
const button = (text, name, onclick) => make("button", { onclick, ariaLabel: `${text} ${name}` }, text);
let turn = 0;

async function load(ask) {
  const mine = ++turn;
  try {
    const l = await files.list({ shared: true, ask });
    if (mine !== turn) return;               // a newer load is under way
    $("files").replaceChildren(...(l.files.length ? [line("th", "Name", "Size", "Added", "By", "")] : []), ...l.files.map(row));
    $("none").textContent = l.files.length ? `${size(l.room)} left.` : !l.kept ? "Nothing here yet."
      : `${l.kept} kept, but this page ${l.access === "ask" ? "has to ask you before it shows them" : "can't show them here"}.`;
    $("show").hidden = l.access !== "ask" || !l.kept;
  } catch (e) { say(why(e)); }
}
const row = (f) => line("td", f.name, size(f.size), new Date(f.at).toLocaleDateString(), BY[f.by], [
  button("Save", f.name, () => files.save(f.id).catch((e) => say(why(e)))),
  ...(f.type === "text/csv" ? [button("Open", f.name, () => showTable(f))] : []),
  ...(f.canDelete ? [button("Delete", f.name, () => files.delete(f.id).then(() => load(), (e) => say(why(e))))] : []),
]);
async function take(dropped) {
  const wrong = new Set();                   // a no is said once, not for each file
  say("");
  await Promise.all(Array.from(dropped, async (file) => {
    const bar = make("progress", { max: file.size || 1, value: 0 }), li = make("li", {}, bar, ` ${file.name}`);
    $("up").append(li);
    try { await files.add(file, { shared: true, onProgress: (sent) => { bar.value = sent; } }); } catch (e) { wrong.add(why(e)); say([...wrong].join(" ")); }
    li.remove();
    load();
  }));
}
function cells(text) {                       // a CSV with , or ; and quoted cells
  const sep = /^[^\n,]*;/.test(text) ? ";" : ",", out = [[""]];
  let quoted = false, last = "";
  for (const c of text.replace(/\r\n?/g, "\n").trimEnd()) {
    const now = out.at(-1), add = (t) => { now[now.length - 1] += t; };
    if (c === '"') { if (!quoted && last === '"') add(c); quoted = !quoted; }
    else if (quoted || (c !== sep && c !== "\n")) add(c);
    else if (c === sep) now.push(""); else out.push([""]);
    last = c;
  }
  return out;
}
async function showTable(f) {
  try {
    const [head, ...rest] = cells(await (await files.get(f.id)).text());
    $("name").textContent = `${f.name}${rest.length > 500 ? `, the first 500 of ${rest.length} rows` : ""}`;
    $("csv").replaceChildren(line("th", ...head), ...rest.slice(0, 500).map((r) => line("td", ...r)));
  } catch (e) { say(why(e)); }
}
$("drop").onclick = async () => take(await pickFiles({ multiple: true }));
const over = (on) => (e) => { e.preventDefault(); $("drop").className = on ? "over" : ""; };
document.ondragover = over(true);            // anywhere on the page: a miss would open the file instead
document.ondragleave = over(false);
document.ondrop = (e) => { over(false)(e); take(e.dataTransfer.files); };
$("show").onclick = () => load(true);
files.onChange(({ shared }) => { if (shared) load(); });
load();
</script>
```
