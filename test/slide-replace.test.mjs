// Find and replace in a slide's words (viewer/slide-replace.js): only the letters that match change, so a sign written
// as a code (&euro;, &mdash;, &eacute;) stays as it was written; a chart's drawing, a style and a script are left
// alone, as find leaves them. Made-up words.
import { test } from "node:test";
import assert from "node:assert/strict";
import { replaceWords, countWords, replaceText } from "../viewer/slide-replace.js";

test("signs written as codes stay; a match inside one is found by what it shows", () => {
  const h = `<body><p>Hall rent &euro;400 &mdash; caf&eacute; included &rarr; &copy; &times; 3&deg;</p><p>R&amp;D rent</p></body>`;
  assert.equal(replaceWords(h, "rent", "hire").html, `<body><p>Hall hire &euro;400 &mdash; caf&eacute; included &rarr; &copy; &times; 3&deg;</p><p>R&amp;D hire</p></body>`);
  assert.equal(replaceWords(h, "café", "bar").html, `<body><p>Hall rent &euro;400 &mdash; bar included &rarr; &copy; &times; 3&deg;</p><p>R&amp;D rent</p></body>`);
  assert.equal(replaceWords(h, "R&D", "Lab & co").html, `<body><p>Hall rent &euro;400 &mdash; caf&eacute; included &rarr; &copy; &times; 3&deg;</p><p>Lab &amp; co rent</p></body>`);
  assert.equal(replaceWords(h, "rent", "hire", { only: 1 }).html, h.replace("R&amp;D rent", "R&amp;D hire"));
});

test("a chart's drawing, a style and a script aren't changed, and aren't counted", () => {
  const h = `<head><style>.rent{}</style></head><body class="slide"><h2 class="rent">Rent 2025</h2><svg data-oa-chart="{}"><text>2025</text><text>2025</text></svg><script>var y="2025"</script></body>`;
  assert.equal(countWords(h, "2025"), 1);
  assert.equal(replaceWords(h, "2025", "2026").html, h.replace("Rent 2025", "Rent 2026"));
  assert.deepEqual(replaceText("Rent 2025, rent 2025", "rent", "Hire", { only: 1 }), { text: "Rent 2025, Hire 2025", n: 1 });
});
