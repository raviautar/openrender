// A doc on a design system in what leaves the app: its PDF's page, HTML file and Word file have the system's faces and
// colours, and the faces picked in the doc's Style (lib/doc-look.mjs, lib/ds.mjs docLook); its page asks for the same.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { unzip } from "../lib/zip.mjs";
import { exportLook } from "../lib/doc-look.mjs";
import { chartPicture, paperOf, THEMED } from "../viewer/doc-art.js";
import { PALETTE } from "../viewer/chart-draw.js";
import { hosted } from "./fake-supabase.mjs";

const TOKENS = {
  color: { themes: [{ id: "light", name: "Light" }], tokens: [
    { name: "sand", value: "#f6f1e7", usage: "Page ground" }, { name: "paper", value: "#ffffff", usage: "Cards" }, { name: "rope", value: "#d9cfbd", usage: "Every hairline: borders" },
    { name: "ink", value: "#16262b", usage: "Body copy" }, { name: "ink-soft", value: "#52656b", usage: "Captions" }, { name: "deep", value: "#0b3c49", usage: "Headings, prices" },
    { name: "tide", value: "#0f7173", usage: "The primary colour: buttons, links" }, { name: "buoy", value: "#e4572e", usage: "The accent" }] },
  type: { families: { display: "Bitter, Georgia, serif", body: '"Work Sans", system-ui, sans-serif' }, groups: [{ name: "Text", styles: [{ name: "headline", family: "display", fontSize: "32px" }, { name: "body", family: "body", fontSize: "16px" }] }] },
};
const DOC = "Four crossings.\n\n## Routes\n\n| Route | Fare |\n| --- | --- |\n| Skerry | £14 |\n\nSee [the site](https://example.com).\n\n```chart\ntype: bar\ntitle: Passengers\nRoute, 2025, 2026\nSkerry, 38, 41\nHolm, 27, 28\n```\n";

async function made(api) {
  const s = (await api("/api/artifacts", { method: "POST", body: { type: "design-system", title: "Ferries" } })).json.id;
  assert.equal((await api(`/api/artifacts/${s}/ds/files`, { method: "POST", body: { files: { "tokens.json": JSON.stringify(TOKENS) } } })).status, 200);
  const make = async (extra) => {
    const id = (await api("/api/artifacts", { method: "POST", body: { type: "doc", title: "Season", ...extra } })).json.id, tab = (await api(`/api/artifacts/${id}/doc/tabs/t1`)).json;
    assert.equal((await api(`/api/artifacts/${id}/doc/tabs/t1`, { method: "PUT", body: { markdown: DOC, base: tab.hash } })).status, 200);
    return id;
  };
  return { s, make };
}

let S;
before(async () => { S = await startServer(); });
after(() => S.stop());
const api = async (url, { method = "GET", body } = {}) => { const r = await fetch(S.url + url, { method, ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) }); return { status: r.status, json: await r.json() }; };
const out = async (id, format) => Buffer.from(await (await fetch(`${S.url}/api/artifacts/${id}/doc/export?format=${format}`)).arrayBuffer());
const styles = (docx) => unzip(docx)["word/styles.xml"].toString();

test("a doc on a system: its page, its HTML and its Word file have the system's faces, inks, lines and chart colours", async () => {
  const { s, make } = await made(api), id = await make({ designSystem: s });
  const v = (await api(`/api/artifacts/${id}/system`)).json.vars;
  assert.deepEqual([v.ink, v["ink-2"], v["doc-head"], v["doc-link"], v.line, v["surface-2"], v["doc-chart-1"]], ["#16262b", "#52656b", "#0b3c49", "#0f7173", "#d9cfbd", "#f6f1e7", "#0f7173"]);
  for (const format of ["html", "print"]) {
    const html = (await out(id, format)).toString();
    assert.match(html, /body\{font-family:"Work Sans"[^}]*;color:#16262b\}/, format);
    assert.match(html, /\.doc-title\{font-family:"?Bitter"?/);
    assert.match(html, /h1,h2,h3,h4,\.doc-title\{color:#0b3c49\}/);
    assert.match(html, /a\{color:#0f7173\}/);
    assert.match(html, /th\{background:#f6f1e7\}/);
    assert.match(html, /<rect[^>]*fill="#0f7173"/, "the chart's bars");
    assert.match(html, /fonts\.googleapis\.com[^"]*Work\+Sans/);
  }
  const x = styles(await out(id, "docx"));
  assert.match(x, /<w:docDefaults>.*w:ascii="Work Sans".*<w:color w:val="16262B"\/>/);
  assert.match(x, /w:styleId="Heading1".*w:ascii="Bitter".*<w:color w:val="0B3C49"\/>/);
  assert.match(x, /w:styleId="Hyperlink".*<w:color w:val="0F7173"\/>/);
});

test("a doc on no system goes out as it did; the faces picked in its Style go out with it", async () => {
  const { make } = await made(api), id = await make({}), was = (await out(id, "html")).toString();
  assert.doesNotMatch(was, /--doc-sans|--doc-chart/);
  assert.match(styles(await out(id, "docx")), /w:ascii="Arial".*w:styleId="Heading1".*w:ascii="Georgia"/s);
  assert.equal((await api(`/api/artifacts/${id}/doc`, { method: "PATCH", body: { fonts: { headings: "sans", body: "serif" } } })).status, 200);
  const html = (await out(id, "html")).toString(), x = styles(await out(id, "docx"));
  assert.match(html, /body\{font-family:"Source Serif 4"/);
  assert.match(html, /\.doc-title\{font-family:"Public Sans"/);
  assert.match(x, /<w:docDefaults>.*w:ascii="Georgia"/);
  assert.match(x, /w:styleId="Heading1".*w:ascii="Arial"/);
  assert.equal(html.replace(/<style>:root\{--doc-sans.*?<\/style>/s, ""), was, "nothing else differs");
});

test("a system's own font file travels in the file; what is no font rule never does; a colour paper can't show stays ours", () => {
  const face = '@font-face { font-family: "Bitter"; src: url("/a/s1/files/project/fonts/b.woff2") format("woff2"); }';
  const got = exportLook({ look: { sans: "system-ui, sans-serif", serif: '"Bitter", serif', fontFaces: `${face}\nbody { display: none }\n@font-face { x: </style><script> }` }, file: () => "data:font/woff2;base64,AA" });
  assert.match(got.head, /url\("data:font\/woff2;base64,AA"\)/);
  assert.doesNotMatch(got.head, /display: none|<script/);
  assert.equal(got.word.body, "Arial", "Word has no system-ui");
  assert.equal(got.word.head, "Bitter");
  assert.deepEqual(exportLook({}), { head: "", word: null });
});

test("a chart on the page is in names the page fills in, and in our colours where none are", () => {
  const c = "type: line\nMonth, A, B\nJan, 1, 2\nFeb, 2, 3", on = chartPicture(c, { theme: THEMED }).svg;
  assert.ok(on.includes(`var(--doc-chart-1, ${PALETTE[0]})`) && on.includes(`var(--doc-chart-2, ${PALETTE[1]})`));
  assert.equal(chartPicture(c, { theme: paperOf(null) }).svg, chartPicture(c).svg);
  assert.ok(chartPicture(c, { theme: paperOf({ charts: ["#0f7173"] }) }).svg.includes("#0f7173"));
});

test("hosted: the same doc on the same system", async (t) => {
  const w = hosted(t), ann = w.person("ann"), h = w.host();
  const api = async (url, { method = "GET", body } = {}) => { const r = await ann.call(method, url, body, h); return { status: r.status, json: r.body }; };
  const { s, make } = await made(api), id = await make({ designSystem: s });
  assert.equal((await api(`/api/artifacts/${id}/system`)).json.vars["doc-head"], "#0b3c49");
});
