// Amounts in a CSV that would come in as another number than the file says: a dash or n/b between them, whole euros,
// spaces and apostrophes between thousands, dates of a file that writes a decimal comma. Every sum here is counted by
// hand. Made-up files, read as the import reads them.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readColumns } from "../viewer/sheet-read.js";
import { parseDelimited, importCell } from "../viewer/sheet-io.js";
import { createEngine } from "../viewer/sheet-engine.js";
import { applySheetOps, emptyBook, emptySheet } from "../viewer/sheet-ops.js";
import { toSerial } from "../viewer/sheet-format.js";
import { findIssues } from "../viewer/sheet-tidy.js";

// into: the language of a sheet that has cells already; none: a new one, which takes the file's
export function brought(csv, into = null) {
  const locale = into || "en-US", read = readColumns(parseDelimited(csv).map((r) => r.map(importCell)), locale, { places: true });
  const m = { book: { ...emptyBook(), locale: (!into && read.lang) || locale }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: read.rows }]);
  const e = createEngine(m);
  return { ...read, m, e, locale: m.book.locale, col: (c) => read.rows.slice(1).map((_, r) => e.value("s1", r + 1, c)), sum: (f) => e.evalAll(f, "s1", 90, 9), shown: (r, c) => e.show("s1", r, c).text };
}

test("a dash or n/b between the amounts doesn't make thousands of them one and a bit", () => {
  const us = brought('Customer,Sales\nA,"1,234"\nB,-\nC,950.00\nD,-\nE,"2,500"\nF,12.50\n', "nl-NL");
  assert.deepEqual(us.col(1), [1234, "-", 950, "-", 2500, 12.5]);
  assert.equal(us.sum("=SUM(B2:B7)"), 4696.5);
  const nl = brought("Klant;Omzet\nA;1.234\nB;-\nC;950,00\nD;n/b\nE;2.500\nF;12,50\nG;n.v.t.\nH;3.750\nI;—\n", "en-US");
  assert.equal(nl.sum("=SUM(B2:B10)"), 8446.5);
  assert.equal(brought("Klant;Omzet\nA;1.234\nB;-\nC;950,00\nD;-\nE;2.500\nF;12,50\n").sum("=SUM(B2:B7)"), 4696.5, "in a new sheet too");
});
test("other words between the amounts: read as the file writes them when half are amounts, never against it", () => {
  const half = brought("Dienst;Prijs\nA;1.234\nB;op aanvraag\nC;950,00\nD;op aanvraag\nE;2.500\nF;inbegrepen\n", "en-US");
  assert.deepEqual(half.col(1), [1234, "op aanvraag", 950, "op aanvraag", 2500, "inbegrepen"]);
  // notes: 2,5 there stays the word it was, and 1.234 isn't read as one and a bit where the prices prove a decimal comma
  const notes = brought("Dienst;Prijs;Notitie\nA;12,50;zie blad\nB;3,00;1.234\nC;4,25;vol\nD;1,00;leeg\n", "en-US");
  assert.deepEqual(notes.col(2), ["zie blad", 1234, "vol", "leeg"]);
  assert.deepEqual(readColumns([["N"], ["2,5"], ["see page 4"], ["none"], ["n/a"]], "en-US").rows.slice(1).flat(), ["2,5", "see page 4", "none", "n/a"]);
});

test("whole euros: € 1.250 is a thousand and more, in a new sheet and in an English one, and it is said", () => {
  const csv = "Post;Begroot;Voorraad\nHuur;€ 1.250;1.234\nEten;€ 400;980\nLoon;€ 3.200;12.500\n";
  for (const into of [null, "en-US", "nl-NL"]) {
    const x = brought(csv, into);
    assert.deepEqual([x.sum("=SUM(B2:B4)"), x.sum("=SUM(C2:C4)")], [4850, 14714], String(into));
    assert.match(x.said.join(". "), /“Begroot”: € 1\.250 was read as a thousand and more, as money has no three decimals/);
  }
  assert.equal(brought(csv).shown(1, 1), "€ 1.250");
  for (const t of ["1.250 €", "EUR 1.250", "CHF 1.250", "-€ 1.250", "(€ 1.250)"]) assert.equal(Math.abs(brought(`a;b\nx;${t}\ny;${t.replace("1.250", "400")}\n`, "en-US").col(1)[0]), 1250, t);
  assert.deepEqual(brought('a,b\nx,"€1,250"\ny,€400\n', "nl-NL").col(1), [1250, 400]);
});
test("a price a gallon or a litre keeps its three decimals: a dollar's point, and a file that proves its mark", () => {
  const gas = brought("Station,Price\nA,$3.459\nB,$3.899\n");
  assert.deepEqual([gas.col(1), gas.locale], [[3.459, 3.899], "en-US"]);
  assert.deepEqual(brought("Artikel;Stuk;Totaal\nA;€ 1,125;€ 112,50\nB;€ 2,250;€ 9,00\n").col(1), [1.125, 2.25]);
  assert.deepEqual(brought("a;b\nx;€ 1,859\ny;€ 0,995\n").col(1), [1.859, 0.995]);
  // bare numbers prove nothing still
  assert.deepEqual(brought("Artikel;Voorraad\nA;1.234\nB;980\n").col(1), [1.234, 980]);
});

test("thousands apart with a space are numbers beside the others, whichever space it is and whatever the sheet's language", () => {
  for (const [name, sp] of [["a plain space", " "], ["U+00A0", "\u00a0"], ["U+202F", "\u202f"]]) for (const into of [null, "nl-NL", "en-US", "fr-FR"]) {
    const x = brought(`Produit;Quantité;Prix\nA;1${sp}234;1${sp}012,50 €\nB;12${sp}500;3,00 €\nC;980;4,25 €\n`, into);
    assert.deepEqual([x.sum("=SUM(B2:B4)"), x.sum("=SUM(C2:C4)")], [14714, 1019.75], `${name} into ${into}`);
    if (!into) assert.equal(x.locale, "fr-FR", name);
  }
  assert.deepEqual(brought("a,b\nx,1 234.50\ny,980.25\n", "nl-NL").col(1), [1234.5, 980.25]);
  assert.deepEqual(brought("a;b\nx;-1 234\ny;12 500\n", "en-US").col(1), [-1234, 12500]);
});
test("phone numbers and ids written with spaces stay as they are", () => {
  for (const list of [["612 345 678", "911 234 567", "698 765 432"], ["+34 612 345 678", "911 234 567", "12 345"], ["020 123 456", "12 345 678", "070 654 321"]]) {
    assert.deepEqual(brought(`Naam;Nummer\n${list.map((x, i) => `${i};${x}`).join("\n")}\n`, "nl-NL").col(1), list);
  }
});

test("a file that writes a decimal comma writes the day first: 03-02-2026 is 3 February, with nothing to ask", () => {
  const csv = "Datum;Bedrag\n03-02-2026;12,50\n04-02-2026;1.250,00\n", feb3 = toSerial(2026, 2, 3);
  for (const into of [null, "en-US", "nl-NL"]) {
    const x = brought(csv, into);
    assert.deepEqual([x.col(0), x.unsure, x.shown(1, 0)], [[feb3, feb3 + 1], [], "03-02-2026"], String(into));
    assert.doesNotMatch(x.said.join(), /first/);
  }
  // what is asked for still goes before it, and a file that proves no comma still asks
  assert.equal(readColumns([["Datum", "Bedrag"], ["03-02-2026", "12,50"]], "en-US", { order: "mdy" }).rows[1][0].v, toSerial(2026, 3, 2));
  assert.equal(brought("Date,Amount\n03/02/2026,12.50\n").unsure.length, 1);
});

test("Swiss amounts, 1'234.50 with either apostrophe, are numbers; feet and inches are not", () => {
  for (const q of ["'", "\u2019"]) for (const into of [null, "nl-NL"]) {
    const x = brought(`Datum;Betrag;Total;Saldo\n03.02.2026;1${q}234.50;CHF 1${q}250.00;(1${q}000.25)\n04.02.2026;950.00;CHF 12.50;12.00\n05.02.2026;1${q}250${q}000.75;CHF 100.00;-2${q}500.00\n`, into);
    assert.deepEqual([x.sum("=SUM(B2:B4)"), x.sum("=SUM(C2:C4)"), x.sum("=SUM(D2:D4)")], [1252185.25, 1362.5, -3488.25], `${q} ${into}`);
    assert.equal(x.shown(1, 1), into ? "1.234,50" : "1,234.50");
  }
  assert.equal(brought("Datum;Betrag\n03.02.2026;1'234,50\n04.02.2026;950,00\n").sum("=SUM(B2:B3)"), 2184.5, "with a decimal comma");
  assert.deepEqual(brought("Posten;Stück\nA;1'234\nB;980\nC;2'500-\n").col(1), [1234, 980, -2500]);
  assert.deepEqual(brought("Name;Height\nA;5'11\nB;6'2\n").col(1), ["5'11", "6'2"]);
});
test("400,- and 50.- are whole amounts, on import and in the tidy line, never minus 400", () => {
  const nl = brought("Post;Prijs;Kaal\nA;€ 1.250,-;400,-\nB;€ 400,-;75,--\nC;€ 12,50;12,50\n");
  assert.deepEqual([nl.sum("=SUM(B2:B4)"), nl.sum("=SUM(C2:C4)"), nl.locale], [1662.5, 487.5, "nl-NL"]);
  assert.deepEqual(brought("Post;Preis\nA;50.-\nB;1'250.\u2013\nC;12.50\n").col(1), [50, 1250, 12.5]);
  assert.deepEqual(brought("Post;Prijs\nA;980-\nB;1.250,50-\nC;12,50\n").col(1), [-980, -1250.5, 12.5], "a minus behind the figures is still one");
  const m = { book: { ...emptyBook(), locale: "nl-NL" }, sheets: { s1: emptySheet() } };
  applySheetOps(m, [{ op: "cells.set", at: "A1", values: [["Post", "Prijs"], ["A", { v: "€ 1.250,-" }], ["B", { v: "400,-" }], ["C", 12.5], ["D", 3], ["E", { v: "75,50-" }]] }]);
  const it = findIssues(m, "s1", (r, c) => m.sheets.s1.cells[`${"AB"[c]}${r + 1}`]?.v ?? null).find((x) => x.kind === "text");
  assert.deepEqual(it.ops.filter((o) => o.op === "cells.set").map((o) => o.values[0][0]), [1250, 400, -75.5]);
});

test("a header with a comma in a heading, Datum;Bedrag, EUR, is cut where the rows are", () => {
  const cut = (s) => parseDelimited(s).map((r) => r.length);
  const x = brought("Datum;Bedrag, EUR\n03-02-2026;12,50\n04-02-2026;1.250,00\n05-02-2026;7\n");
  assert.deepEqual([x.sum("=SUM(B2:B4)"), x.rows[0]], [1269.5, ["Datum", "Bedrag, EUR"]]);
  assert.deepEqual(cut("Datum;Bedrag, EUR\n3-2;12,50\n4-2;13,50"), [2, 2, 2], "every row with a comma too, no line break at the end");
  assert.deepEqual(cut("Datum;Bedrag, EUR, incl. btw\n3-2;12\n4-2;13,50\nTotaal\n"), [2, 2, 2, 1]);
  assert.deepEqual(cut("Kosten 2026\n\nDatum;Bedrag, EUR\n3-2;12,50\n4-2;13\n"), [1, 1, 2, 2, 2], "under a title");
  // a comma file with a semicolon in a heading or in its texts
  assert.deepEqual(cut("Name,Size; colour\nA,M; red\nB,L; blue\n"), [2, 2, 2]);
  assert.deepEqual(cut("Name,Notes; more\nA,fine\nB,see page 4\n"), [2, 2, 2]);
  assert.deepEqual(cut("a,b;c"), [2]);
});

test("amounts with their side of the books behind them stay text and that is said; sizes and hours are left alone", () => {
  const datev = brought("Datum;Betrag;Konto\n03.02.2026;1.234,50 S;1200\n04.02.2026;99,00 H;1200\n05.02.2026;12,00 H;1400\n");
  assert.deepEqual(datev.col(1), ["1.234,50 S", "99,00 H", "12,00 H"]);
  assert.deepEqual(datev.said, ["“Betrag”: 1.234,50 S and 99,00 H stay text and a sum leaves them out, as nothing says which side counts as minus"]);
  assert.match(brought('Date,Amount\n13/02/2026,"1,234.50 DR"\n14/02/2026,99.00 CR\n').said.join(), /1,234\.50 DR and 99\.00 CR stay text/);
  assert.deepEqual(brought("Item,Size,Time\nA,38 D,3 H\nB,36 C,4 H\nC,40 D,5 S\n").said, []);
});
test("WAAR, WAHR and VRAI are TRUE in a column of nothing else, as Excel writes them in a CSV; words in a sentence's letters stay", () => {
  const nl = brought("Naam;Actief;Bedrag\nAnna;WAAR;12,50\nBas;ONWAAR;3,00\nCor;WAAR;4,00\n");
  assert.deepEqual(nl.col(1), [true, false, true]);
  assert.equal(nl.sum("=SUMIF(B2:B4,TRUE,C2:C4)"), 16.5);
  assert.match(nl.said.join(), /“Actief”: WAAR and ONWAAR came in as TRUE and FALSE/);
  assert.deepEqual(brought("Nom;Actif\nAnna;VRAI\nBen;FAUX\nCleo;-\n").col(1), [true, false, "-"]);
  const de = brought("Name;Aktiv;Betrag\nAnna;WAHR;12,50\nBen;WAHR;3,00\n");
  assert.deepEqual([de.col(1), de.said.at(-1)], [[true, true], "“Aktiv”: WAHR came in as TRUE"]);
  for (const csv of ["Zin;Woord\nA;waar\nB;Waar\nC;onwaar\n", "Name,Leather\nA,FAUX\nB,FAUX\n", "Naam;Stand\nA;WAAR\nB;ONWAAR\nC;WEET NIET\n"]) assert.ok(brought(csv).col(1).every((v) => typeof v === "string"), csv);
});
