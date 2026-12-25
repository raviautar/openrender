// A sheet as a dashboard (lib/turn-into.mjs): the page, its datasets and its filters, written from the sheet's cells.
//
//   dashOf({id, title, model, engine, today}) -> {page, parts, datasets: {id: doc}, params, files: [{id, name, text}], left}
//
// Every dataset reads the sheet itself, so the dashboard follows it. Each sheet's blocks of cells are found first: one
// that reads as a table (a row of names over rows of data) becomes a chart and a table, the rows in it that add up others
// are left to the headline figures, and anything else (notes, single numbers) is shown as it stands under "Also in the
// sheet". The sheet's own charts are kept; a table without one gets the chart its columns ask for: columns or a line
// over time, bars for a list, how many of each for words alone. What is a total, which label goes with a row and which
// month comes last are worked out by the page from the rows it gets, with the functions used here. `files` holds the numbers of a chart that can't be read
// from the sheet as rows, as they are now. `left` says what didn't come along.

import { addr, colName, parseRange, rangeText, refsIn, inBook } from "../viewer/sheet-formula.js";
import { cellOf, labelsOf, goesOn, carriesOn, TOTAL } from "./sheet-place.mjs";
import { tidyColumn, dayFormat, textDay } from "../viewer/sheet-table.js";
import { linesOf } from "../viewer/sheet-lines.js";
import { filteredRows } from "../viewer/sheet-ops.js";
import { isDateFormat, isPercentFormat, fromSerial } from "../viewer/sheet-format.js";
import { chartData, autoTitle } from "../viewer/sheet-chart.js";
import { apart, leadOf, MONEY } from "../viewer/sheet-lead.js";
import { sameName } from "../viewer/sheet-table.js";

const MAX_FIGURES = 4, MAX_BARS = 12, MAX_SERIES = 5, MAX_LINES = 40, LAST_ROW = 1048575;

// ---------- what names say

// The words of a name: order_id, orderId and "Order ID" are the same two.
const wordsOf = (name) => name.replace(/([a-z0-9])([A-Z])/g, "$1 $2").toLowerCase().split(/[^\p{L}\p{N}%#]+/u).filter(Boolean);
const any = (a, re) => a.some((w) => re.test(w));
const NOT_A_MEASURE = /^(id|no\.?|nr\.?|#|number|row|index|year|zip|postcode|postal code|phone|code)$/i;
const ID = /^(ids?|no|nr|number|nummer|code|rank|ranking|rang|plz|postcode|zip|phone|sku|ean|iban)$|(nummer|nr|code)$/;
// a week, a month, a quarter or a day by its number: when a row is, not how much
const PLACES = [[/^(week|wk|woche|kw)$/, 53], [/^(month|maand|monat)$/, 12], [/^(quarter|qtr|kwartaal|quartal)$/, 4], [/^(day|dag|tag|weekday|weekdag|wochentag)$/, 31]];
const isPlace = (name, values) => { const w = wordsOf(name), of = w.length < 3 && !any(w, AVERAGED) && PLACES.find(([re]) => re.test(w.at(-1) || ""))?.[1]; return !!of && values.every((v) => Number.isInteger(v) && v >= 0 && v <= of); };
const COUNT = /^(number|no|nr|aantal|anzahl|count)$/, WHOLE = /^(total|totaal|gesamt|subtotal)|^(line|extended|sum|som|summe)$/;
// whole numbers that tell one row from another
const isId = (name) => { const w = wordsOf(name); return ID.test(w.at(-1) || "") && !(w.length > 1 && (COUNT.test(w[0]) || /^(total|totaal|gesamt)/.test(w[0]))); };
// never added up, whatever else the name says; by itself; and what a name with a total in it overrules
const AVERAGED = /^(rate|ratio|average|avg|mean|per|percent|percentage|pct|gemiddelde?|durchschnitt\p{L}*)$|%/u;
const LEVEL = /^(rating|age|temperature|speed|leeftijd|alter|snelheid|geschwindigkeit|temperatuur|temperatur)$/;
const MEAN = /\b(price|score|margin|share)\b/i;
const UNIT_PRICE = /^(unit|per unit|stuks|eenheids|einzel|stück) ?(price|cost|prijs|kosten|preis)$/;
function averaged(name, unit) {
  const w = wordsOf(name);
  if (any(w, AVERAGED)) return true;
  if (any(w, WHOLE)) return false;
  return any(w, LEVEL) || /^temp( \p{L})?$/u.test(w.join(" ")) || w.some((x, i) => UNIT_PRICE.test(x) || UNIT_PRICE.test(`${x} ${w[i + 1]}`)) || (MEAN.test(name) && !(unit && /\bmargin\b/i.test(name)));
}
// how much there is at a moment: over time the last one counts. What it is counted in may stand behind it (Balance EUR,
// Stock value), or what it comes after (Saldo na mutatie, as a bank has it)
const AT_A_MOMENT = /^(stock|inventory|balance|headcount|followers|volgers|\p{L}*(voorraad|saldo|bestand)|kontostand)$/u, SO_FAR = /^(cumulative|cumulatief|kumuliert|ytd)$/;
const MADE_OF = /^(eur|euro|usd|gbp|chf|value|waarde|wert|level|qty|quantity|units?|pcs|stuks|stück)$/, SINCE = /^(after|na|nach)$/;
const isLevel = (name) => {
  const w = wordsOf(name); let n = w.length - 1; while (n > 0 && MADE_OF.test(w[n])) n--;
  return AT_A_MOMENT.test(w[n] || "") || w.some((x, i) => AT_A_MOMENT.test(x) && SINCE.test(w[i + 1] || "")) || any(w, SO_FAR) || /\b(running total|(team|staff|crew|fleet) size)\b/.test(w.join(" "));
};
// rows and columns named for what is left of others
const LEFT_OVER = /(^|[^\p{L}])(profit|loss|net|gross|margin|result|ebitda?|surplus|deficit|balance|left|remaining|difference|winst|verlies|resultaat|saldo|verschil|over|marge|gewinn|verlust|ergebnis|differenz|überschuss)([^\p{L}]|$)/iu;
// a plan and what came of it: the news is how far over or under it went
const PLAN = /^(budget|budgeted|budgetted|plan|planned|target|begroot|begroting|budgetiert|soll|forecast)$/, REAL = /^(spent|spend|actual|actuals|real|werkelijk|uitgegeven|besteed|ist|used|uitgaven|kosten)$/;
// the words of an answer that is yes or no
const YES = /^(yes|y|ja|j|true|oui|si|sí)$/i, NO = /^(no|n|nee|nein|false|non)$/i;
// money that went back: what a status says of an order that is no sale any more
const BACK = /^(refund(ed)?|returned|cancell?ed|void(ed)?|charged back|chargeback|terugbetaald|geretourneerd|geannuleerd|erstattet|storniert|zurückgegeben|remboursée?|annulée?)$/iu;
// a list of people who belong to something, by a word over it or in its columns; and who of them has left: a status that
// says it, a column named for it (a day, a yes, a cross), or one called Active with a no
const BELONG = /(?<!\p{L})(members?|membership|leden|lid|lidnummer|lidmaatschap|ledenlijst|mitglied(er|schaft|snummer)?|membres?|adhérents?|club|vereniging|verein|contributie|cotisations?|mitgliedsbeitrag|dues|joined|lid sinds|staff|employees?|medewerkers?|personeel|mitarbeiter|volunteers?|vrijwilligers?|players?|spelers?|spieler|students?|pupils?|leerlingen)(?!\p{L})/iu;
const GONE = /^(left|has left|gone|resigned|withdrawn|cancell?ed|ended|lapsed|expired|former( member)?|ex-?member|inactive|not active|no longer( a)? member|opgezegd|uitgetreden|vertrokken|gestopt|be[eë]indigd|oud-?lid|niet actief|inactief|uit dienst|ausgetreten|gekündigt|ehemalig(es mitglied)?|inaktiv|nicht aktiv|parti|démissionné|résilié|ancien membre|inactif)$/iu;
const LEFT_IN = /^(date )?(left|left on|leaves|leaving|leaving date|resigned|resigned on|resignation|end date|ended|cancelled|cancelled on|opgezegd|opgezegd per|opgezegd op|uitgetreden|uittreding|uit dienst|vertrokken|einddatum|ausgetreten|austritt|austrittsdatum|gekündigt|gekündigt zum|départ|date de départ|sorti)\??$/iu;
const STILL_IN = /^(active|is active|still( a)? member|current|current member|actief|nog lid|aktiv|actif)\??$/iu, STANDING = /(?<!\p{L})(status|state|standing|membership|member|lidmaatschap|mitgliedschaft|situation|situatie)(?!\p{L})/iu;
// the column with the people themselves; rows that are something they did; and an end that may be that thing's own
const PERSON = /(?<!\p{L})(members?|names?|naam|lid|lidnummer|voornaam|achternaam|vorname|nachname|surname|mitglied|mitgliedsnummer|membre|adhérent|nom|prénom|players?|spelers?|spieler|students?|pupils?|leerling|employees?|medewerkers?|mitarbeiter|volunteers?|vrijwilligers?|person|persoon)(?!\p{L})/iu;
const DEAL = /(?<!\p{L})(bookings?|reservations?|reservering|boeking|buchung|réservation|orders?|bestelling|bestellung|commande|invoices?|factuur|rechnung|facture|tickets?|payments?|betaling|zahlung|paiement|lessons?|les)(?!\p{L})/iu;
const ITS_END = /^(cancell?ed|cancelled on|ended|expired|end date|einddatum|be[eë]indigd|geannuleerd)$/iu;
// the word in a status column that asks somebody to do something (Order beside OK, Late beside On time, Open beside Done):
// how many say it, and which, is what a person looks at first
const ACT = /^(order|re-?order|to order|order now|low|low stock|out of stock|late|too late|overdue|delayed|behind|open|to do|todo|pending|due|unpaid|not paid|missing|blocked|failed|at risk|urgent|action|check|to \p{L}+|waiting( \p{L}+)*|on hold|awaiting( \p{L}+)*|te \p{L}+|wacht(end)?( op \p{L}+)?|bestellen|bijbestellen|te laat|achterstallig|niet betaald|nachbestellen|offen|überfällig)$/iu;
// what somebody still has to do about the rows with a no: paid, signed, delivered
const TO_DO = /(?<!\p{L})(paid|payed|signed|returned|delivered|received|shipped|sent|invoiced|approved|confirmed|checked|done|finished|betaald|getekend|geleverd|ontvangen|verzonden|gedaan|afgerond|bezahlt|geliefert|erhalten|unterschrieben|erledigt|payée?|signée?|livrée?|reçue?)(?!\p{L})/iu;
// a day somebody or something has been there since: when each came, no time the amounts beside it belong to
const SINCE_DAY = /^((date )?joined( on)?|join(ing)? date|(member|customer|client|employed|with us|here) since|since|hired( on)?|hire date|date of hire|born( on)?|birthday|birth ?date|date of birth|dob|lid sinds|klant sinds|sinds|geboren|geboortedatum|in dienst( sinds)?|mitglied seit|kunde seit|seit|eintritt(sdatum)?|geburtsdatum|geboren am|membre depuis|né\(?e?\)? le|date de naissance|date d'adhésion)$/iu;
// marks people gave: a table that says it asked them
const ASKED = /(?<!\p{L})(survey|feedback|questionnaire|evaluations?|ratings?|satisfaction|poll|would (you |they )?(come|recommend|buy|use|visit|choose)( again)?|recommend(ed)?|enquête|evaluatie|beoordeling(en)?|tevredenheid|aanbevelen|umfrage|bewertung(en)?|zufriedenheit|weiterempfehl\p{L}*|sondage|enquête de satisfaction)(?!\p{L})/iu;
// how long something took, by its name or by the day it was done with: an average, never added up
const TOOK = /^((days?|hours?|minutes?|time) (to|until|till|open|taken|late|overdue)( \p{L}+)*|(lead|response|resolution|handling|waiting|wait|turnaround|cycle) (time|days|hours)|doorlooptijd|reactietijd|wachttijd|bearbeitungszeit|reaktionszeit|wartezeit|durchlaufzeit)$/iu;
const DONE_ON = /^(date )?(closed|resolved|solved|completed|finished|answered|done|gesloten|opgelost|afgerond|geschlossen|gelöst|erledigt)( on| at| date| op| am)?$/iu, IN_DAYS = /^(days?|dagen|tage|duration|duur|dauer|jours|hours?|uren|stunden)$/i;
// a line a number is held against (order more below it): one for each row, never added up
const THRESHOLD = /^(reorder|threshold|minimum|min|maximum|max|limit|drempel|bestelpunt|bestelniveau|minimumvoorraad|meldbestand|mindestbestand)$/;
const HELD_TO = /^(re )?order (below|under|at|level|point|when|from)\b|^(bij)?bestel(len|)? (onder|bij|vanaf)\b|^(par|safety) (level|stock)\b/;
const isLine = (name) => { const w = wordsOf(name); return any(w, THRESHOLD) || HELD_TO.test(w.join(" ")); };
const CURRENCY = /[$€£¥₹₽₩₺₪]|(?<![\p{L}])(?:USD|EUR|GBP|CHF|JPY|CNY|INR|CAD|AUD|NZD|SEK|NOK|DKK|PLN|CZK|HUF|TRY|BRL|ZAR|kr|zł)(?![\p{L}])/u;
// a whole cell that says which money its row is in; and numbers that are none beside it, by a word of their name
const COINS = /^(?:USD|EUR|GBP|CHF|JPY|CNY|INR|CAD|AUD|NZD|SEK|NOK|DKK|ISK|PLN|CZK|HUF|RON|BGN|TRY|UAH|RUB|BRL|MXN|ARS|CLP|COP|ZAR|NGN|KES|EGP|MAD|AED|SAR|ILS|SGD|HKD|TWD|KRW|THB|IDR|MYR|PHP|VND|PKR|euros?|dollars?|pounds?|(?:US|A|C|NZ|HK|S)?\$|[€£¥₹₽₩₺₪])$/i;
const NO_MONEY = /^(hours?|hrs|uren|uur|stunden|days?|dagen|tage|weeks?|weken|wochen|months?|minutes?|nights?|nachten|weight|gewicht|kg|km|miles|litres?|liters?|qty|quantity|quantities|units?|count|number|no|aantal|anzahl|menge|stuks?|stück|pcs|pieces|items|orders|bookings|visits|clicks|views|sessions|impressions|leads|customers|klanten|kunden|guests|people|pax|persons|users|seats|headcount|stock|voorraad|bestand|age|rating|score|rank)$/;
// a column that is money by a word of its name, in the languages the sheets here are in
const MONEY_NAME = /^(revenues?|amounts?|prices?|costs?|sales|fees?|totals?|subtotal|sum|values?|paid|unpaid|due|owed|balance|salary|salaries|wages?|pay|budget|spend|spent|spending|expenses?|income|earnings|profit|loss|margin|turnover|invoiced?|net|gross|tax|vat|discount|refunds?|deposit|payments?|rent|charges?|donations?|pledged?|cash|loan|debt|credit|debit|commission|bonus|worth|funding|raised|cogs|mrr|arr|gmv|purchases?|savings?|interest|omzet|inkoop|verkoop|marge|opbrengst|opbrengsten|bedrag|bedragen|prijs|prijzen|kosten|loon|salaris|betaald|saldo|btw|korting|huur|winst|verlies|inkomsten|uitgaven|totaal|waarde|begroot|umsatz|umsätze|erlös|erlöse|ertrag|erträge|einkauf|verkauf|gebühr|gebühren|betrag|beträge|preis|preise|gehalt|lohn|bezahlt|mwst|rabatt|miete|gewinn|verlust|einnahmen|ausgaben|summe|wert|gesamt|montant|prix|coût|coûts|recettes?|dépenses?|achats?|bénéfices?|frais|salaires?|ventes|solde|remise|loyer|valeur|importe|precio|costo|coste|ventas|valor|preço|custo|vendas|prezzo|importo|costi)$/;
// how long, by a word of the name, where the cells say 7:30 as a clock does; and what is on the clock after all
const HOURS = /^(hours?|hrs|uren|uur|stunden|std|duration|duur|tijdsduur|dauer|arbeitszeit|worked|gewerkt|overtime|overuren|überstunden|breaks?|pauzes?|pausen?|elapsed|spent)$/, ON_CLOCK = /^(start|starts|begin|beginn|end|ends|einde|eind|ende|from|to|van|tot|von|bis|at|open|opening|close|closing)$/;

// ---------- read here and by the page: these go into files/parts.js as they stand

const AVERAGE = /(^|[^\p{L}])(average|avg|mean|median|gemiddelde?|mediaan|durchschnitt|mittelwert)(?![\p{L}])/iu;
const ALL = /^(all|alle|alles|overall|in all|allemaal)$/i;
// a part of the year as a row's name (Q1, H2, 3rd quarter, kwartaal 2): a subtotal when its numbers are the rows' since
// the last one, else a row like any other (a sheet of quarters)
const PART = /^(q[1-4]|h[12]|hy[12]|kw ?[1-4]|qtr ?[1-4]|quarter ?[1-4]|[1-4](st|nd|rd|th|e|\.)? ?(quarter|qtr|kwartaal|quartal)|(kwartaal|quartal) ?[1-4]|(first|second|1st|2nd|1e|2e|eerste|tweede|1\.|2\.) ?(half|halfjaar|helft|halbjahr)|halfjaar|halbjahr|ytd|half ?year|semester ?[12])( ?(19|20)\d\d|'\d\d)?$/i;
const MONTHS = ["jan(?:uary|uari|uar)?", "feb(?:ruary|ruari|ruar)?", "mar(?:ch)?|maart|mrt|märz?|mrz", "apr(?:il)?", "may|mei|mai", "june?|juni", "july?|juli", "aug(?:ust|ustus)?", "sept?(?:ember)?", "o[ck]t(?:ober)?", "nov(?:ember)?", "de[cz](?:ember)?"];
const DAYS = ["mon(?:days?)?|maandag|ma|montag|mo", "tue(?:s|sdays?)?|dinsdag|dienstag|di", "wed(?:nesdays?)?|woensdag|wo|mittwoch|mi", "thu(?:rs?|rsdays?)?|donderdag|donnerstag|do", "fri(?:days?)?|vrijdag|vr|freitag|fr", "sat(?:urdays?)?|zaterdag|za|samstag|sa", "sun(?:days?)?|zondag|zo|sonntag|so"];

// What a row goes by: its words, cell by cell.
const who = (r, { cols, words }) => cols.map((c, i) => (words.includes(c) ? String(r[c] ?? "").trim() : i === 0 && r[c] != null ? "#" : "")).filter(Boolean).join("\u0001");
// Hours kept as a time (7:30, 31:45) as a number of hours (7.5, 31.75).
const hoursIn = (x) => { const m = typeof x === "string" ? /^(-?)(\d+):(\d\d)(?::(\d\d))?$/.exec(x.trim()) : null; return m ? (m[1] ? -1 : 1) * (+m[2] + m[3] / 60 + (m[4] || 0) / 3600) : x; };
const none = (label) => "No " + (/^\p{Lu}\p{Ll}/u.test(label) ? label[0].toLowerCase() + label.slice(1) : label);

// The rows of a table without the ones that add up others, each text trimmed. The name decides first (23 Dec 2026,
// night), the numbers after it:
// 1. the sheet's own totals (formulas, seen when this was made: by name, or by place, [place, name], where a name
//    doesn't tell) are totals;
// 2. a row whose name says total (Total, Subtotal, Q1, 1st half, All) is one when its numbers are the sum of its rows:
//    its group over or under it, a group of one too, or whole groups past other totals;
// 3. a row named like the rest (a month among months, a name among names) is a row, however its numbers add up, and
//    columns that move together never make it more;
// 4. a row without a name, or only its group's, is a total when its numbers add up its group and the sheet does the
//    same elsewhere, or it closes the whole block; once in a long list is chance;
// 5. only a word for a total whose numbers don't add up: the likely reading is taken (left out) and said in doubt.
// other: the names someone wants read the other way (the page's one click). The answer's left: the rows left out as
// totals; doubt: [{name, total, value, sum}], read either way; unsure stays empty (a page made with the one before this
// hid its figures on it). Also left out: a row named as an average whose number is the rows' average.
// fill: columns where a label stands once for the rows under it. join: two columns that make one, [month, year, their name].
// hours: columns of hours kept as times (7:30), numbers here. The row of names once more further down (pages pasted under
// each other) is no row. heads: names that stand over a group (Podium, over rows that end in Subtotal Podium), no rows while
// there is no number beside them. places gets the place each row had.
// rates: columns of numbers whose names say they don't add up (a price, a %, a rating).
export function kept(rows, { cols, words, totals = [], at = [], fill = [], join, every = false, other = [], hours = [], heads = [], rates = [] }, places = []) {
  // the work it may do on numbers at most, whatever the sheet: past it, a name for a total only looks at its own group
  let budget = 3e6;
  const nums = cols.filter((c) => !words.includes(c)), out = [];
  const names = (row) => { const has = cols.filter((c) => row[c] != null && row[c] !== ""); return has.length > 1 && has.every((c) => typeof row[c] === "string" && (row[c].trim().toLowerCase() === c.toLowerCase() || c.startsWith(row[c].trim() + "_"))); };
  // (formulas on a heading's line give 0 or an error)
  const heading = (row) => heads.length > 0 && heads.includes(String(row[words[0]] ?? "").trim()) && cols.every((c) => c === words[0] || !row[c] || (typeof row[c] === "string" && /^#[A-Z\d/!?]+$/.test(row[c])));
  const R = rows.map((row) => { const no = names(row) || heading(row); return Object.fromEntries(cols.map((c) => [c, no ? null : hours.includes(c) ? hoursIn(row[c]) ?? null : typeof row[c] === "string" ? row[c].trim() || null : row[c] ?? null])); });
  const n = R.length, blank = R.map((r) => cols.every((c) => r[c] == null));
  // 0 a row, 1 not told yet, 2 a total
  const state = R.map(() => 0), doubt = new Map();
  const V = Object.fromEntries(nums.map((c) => [c, R.map((r) => (typeof r[c] === "number" ? r[c] : null))])), P = Object.fromEntries(nums.map((c) => [c, V[c].map((x) => (x == null ? 0 : (String(x).split(".")[1] || "").length))]));
  const said = (i) => words.map((c) => R[i][c]).filter((x) => typeof x === "string").join(" "), id = (i) => said(i) || who(R[i], { cols, words });
  const filled = R.filter((r, i) => !blank[i]).length, named = R.filter((r, i) => !blank[i] && said(i)).length * 2 > filled;
  const NET = /^(net|netto|nett|balance|saldo)$/i, TOT = new RegExp(TOTAL.source, "giu");
  const word = (t) => TOTAL.test(t) || PART.test(t) || ALL.test(t) || NET.test(t);
  // only that word (and a year)
  const bare = (t) => PART.test(t) || ALL.test(t) || NET.test(t) || (TOTAL.test(t) && !/[\p{L}\d]/u.test(t.replace(TOT, " ").replace(/(19|20)\d\d/, "")));
  const many = Object.fromEntries(words.map((c) => [c, R.filter((r) => r[c] != null).length * 2 > filled]));
  // no name where the rows have one, the rest only the name of the rows beside it (North over its products)
  const groupOnly = (i) => words.some((c) => R[i][c] == null && many[c]) && words.every((c) => R[i][c] == null || [i - 1, i + 1].some((j) => j >= 0 && j < n && R[j][c] === R[i][c]));
  const last = (i) => { for (let k = i + 1; k < n; k++) { const x = who(R[k], { cols, words }); if (!blank[k] && !TOTAL.test(x) && !AVERAGE.test(x)) return false; } return true; };
  const number = (i) => nums.some((c) => V[c][i] != null);
  if (!every) R.forEach((r, i) => { const x = who(r, { cols, words }); if (!blank[i] && totals.includes(x) && (x || last(i))) state[i] = 2; });
  if (!every) for (const [p, x] of at) if (p < n && !blank[p] && who(R[p], { cols, words }) === x) state[p] = 2;
  // what a row's name is: 2 a word for a total, 1 none or only its group's, 3 none in a table without names, 0 a name
  // a sheet of quarters: Q1 to Q4 are its names
  const quarters = R.filter((r, i) => !blank[i] && PART.test(said(i))).length * 2 > R.filter((r, i) => !blank[i] && said(i)).length;
  const kind = R.map((r, i) => {
    if (every || blank[i] || state[i] || !number(i)) return 0;
    const t = said(i);
    return t && word(t) && !(quarters && PART.test(t)) ? 2 : !t ? (named ? 1 : [i - 1, i + 1].some((j) => j < 0 || j >= n || blank[j]) ? 3 : 0) : groupOnly(i) ? 1 : 0;
  });
  kind.forEach((k, i) => { if (k) state[i] = 1; });

  // the rows i's numbers add up: from a sum of them, per column; yes: columns that agree and aren't 0, no: those that don't
  const acc = () => ({ s: {}, size: {}, has: {}, dec: {}, sign: {}, k: 0, list: [] });
  const add = (a, j) => {
    a.k++; a.list.push(j); budget -= nums.length;
    for (const c of nums) { const y = V[c][j]; if (y == null) continue; a.s[c] = (a.s[c] || 0) + y; a.size[c] = (a.size[c] || 0) + Math.abs(y); a.has[c] = (a.has[c] || 0) + 1; if (P[c][j] > (a.dec[c] || 0)) a.dec[c] = P[c][j]; a.sign[c] = (a.sign[c] || 0) | (y < 0 ? 2 : y > 0 ? 1 : 0); }
  };
  const judge = (i, a) => {
    let yes = 0, no = 0, zero = 0, past = 0, live = 0;
    const off = [];
    for (const c of nums) {
      const t = V[c][i];
      if (t == null || !a.has[c]) continue;
      const s = a.s[c], pt = P[c][i], d = Math.abs(s - t), dec = a.dec[c] || 0;
      // typed, so maybe rounded: a part with more places than the total, or a cent
      const ok = d <= 1e-9 * Math.max(a.size[c], Math.abs(t)) || (dec > pt && d <= Math.min((a.has[c] + 1) * 0.5 * 10 ** -pt, 0.02 * Math.abs(t))) || (pt > 0 && d <= 1.000001 * 10 ** -pt && d <= 0.005 * Math.abs(t));
      if (!ok) { no++; off.push([c, t, +s.toFixed(Math.max(dec, pt))]); } else if (t !== 0) yes++; else zero++;
      if (t !== 0) { live++; if (a.sign[c] !== 3 && Math.abs(s) > Math.abs(t) * 1.02 + 1) past++; }
    }
    return { all: !no && yes + zero > 0, yes, no, off, past: live > 0 && past === live, list: a.list };
  };
  // its group: the rows from i towards dir up to an empty row, a total or a row not told yet
  // (first: the first rows of it that add up to i, more than one, where the name says total: Jan-Jun total over its
  // months and the next ones)
  // (for a name that says total, or none, enough that the columns that add up are no fewer than those that don't: a
  // rate or a share beside the sums is an average in its total row)
  const fits = (i, r) => r && (r.all || ((kind[i] === 2 || kind[i] === 1) && r.yes > 0 && r.yes >= r.no));
  const group = (i, dir, first = false) => {
    const a = acc();
    for (let j = i + dir; j >= 0 && j < n && !blank[j] && state[j] === 0; j += dir) {
      add(a, j);
      if (first && a.k > 1) { const r = judge(i, a); if (fits(i, r)) return r; if (r.past) break; }
    }
    return a.k ? judge(i, a) : null;
  };
  // whole groups past totals and empty rows: the first stretch that ends where a group does and adds up to i
  const whole = (i, dir) => {
    if (!nums.some((c) => V[c][i])) return null;
    const a = acc();
    let crossed = false;
    for (let j = i + dir; j >= 0 && j < n && budget > 0; j += dir) {
      if (blank[j] || state[j] !== 0) { crossed = true; continue; }
      add(a, j);
      const b = j + dir;
      if (!crossed || !(b < 0 || b >= n || blank[b] || state[b] !== 0)) continue;
      const r = judge(i, a);
      if (fits(i, r)) return { ...r, edge: b < 0 || b >= n };
      if (r.past) break;
    }
    return null;
  };
  const dirs = [-1, 1];
  // where the sheet has them: totals under their rows, or over
  {
    let up = 0, down = 0;
    kind.forEach((k, i) => { if (k === 2) { if (fits(i, group(i, -1, true))) up++; if (fits(i, group(i, 1, true))) down++; } });
    if (down > up) dirs.reverse();
  }
  // 2: a name for a total with numbers that agree; a group of one row when the name is only the word, or the group's
  // the word and the name of its group (South Subtotal over South's rows)
  // (or the heading over it: Subtotal Hall over the one row under Hall)
  const over = (r) => { const j = Math.min(...r.list) - 1; return j >= 0 && heading(rows[j]) ? [String(rows[j][words[0]])] : []; };
  const groupOf = (i, r) => { const of = new Set([...r.list.map(said), ...over(r)].flatMap((t) => t.toLowerCase().split(/[^\p{L}\d]+/u))); return said(i).replace(TOT, " ").split(/[^\p{L}\d]+/u).filter(Boolean).every((w) => of.has(w.toLowerCase())); };
  const ofGroup = (i, r) => r.list.length > 1 || bare(said(i)) || groupOf(i, r);
  const named2 = () => {
    let more = false;
    for (let i = 0; i < n; i++) {
      if (kind[i] !== 2 || state[i] !== 1) continue;
      for (const dir of dirs) {
        const g = group(i, dir, true), r = fits(i, g) && ofGroup(i, g) ? g : whole(i, dir);
        if (!fits(i, r)) continue;
        state[i] = 2; more = true;
        // a column of it that is no sum of its rows, though no smaller than any of them (not a share): said
        const o = r.off.find(([c, x]) => r.list.every((j) => V[c][j] == null || V[c][j] <= x));
        if (o) doubt.set(i, { name: id(i), total: true, value: o[1], sum: o[2] });
        break;
      }
    }
    return more;
  };
  if (!every) {
    for (let round = 0; round < 4 && named2(); round++);
    // 4: no name: a total when the sheet does it more than once, or it closes the whole block
    const hits = [];
    for (let i = 0; i < n; i++) {
      if ((kind[i] !== 1 && kind[i] !== 3) || state[i] !== 1) continue;
      const before = (d) => { const b = i - d; return b < 0 || b >= n || blank[b] || state[b] === 2; };
      for (const dir of dirs) {
        const g = group(i, dir), end = g && g.list.at(-1) + dir, closes = g && before(dir) && (end < 0 || end >= n || blank[end]);
        if (fits(i, g) && g.list.length > 1 && (kind[i] === 1 || closes)) { hits.push([i, closes]); break; }
        const w = kind[i] === 1 && whole(i, dir);
        if (w) { hits.push([i, w.edge && before(dir)]); break; }
      }
    }
    // (its other groups have totals, by name or the sheet's own: that is the sheet doing it too)
    const others = state.some((x) => x === 2);
    for (const [i, closes] of hits) if (hits.length > 1 || closes || others) state[i] = 2;
    kind.forEach((k, i) => { if ((k === 1 || k === 3) && state[i] === 1) state[i] = 0; });
    for (let round = 0; round < 4 && named2(); round++);
    // 5: a word for a total whose numbers don't add up its rows. Near their sum (a fifth) and no smaller than any: the
    // total, a row changed since. Else a quarter among quarters, or more than the word, is a row; only the word is read
    // as a total unless it is smaller than one of its rows. Either way it is said, with its number beside the rows'.
    for (let i = 0; i < n; i++) {
      if (kind[i] !== 2 || state[i] !== 1) continue;
      const t = said(i), g = dirs.map((d) => group(i, d)).find((x) => x) || null;
      const top = (c) => Math.max(...(g ? g.list : []).map((j) => V[c][j] ?? -Infinity));
      const only = bare(t) || (g && TOTAL.test(t) && groupOf(i, g)), near = only && g && g.list.length > 1 && nums.some((c) => { const x = V[c][i], o = g.off.find((y) => y[0] === c); return x != null && o && x >= top(c) && Math.abs(o[2] - x) <= 0.2 * Math.abs(o[2]); });
      if (!near && (!only || !(TOTAL.test(t) || ALL.test(t)))) { state[i] = 0; continue; }
      const total = near || !nums.some((c) => V[c][i] != null && V[c][i] < top(c));
      state[i] = total ? 2 : 0;
      const o = g?.off[0], c = o ? o[0] : nums.find((x) => V[x][i] != null);
      doubt.set(i, { name: id(i), total, value: c ? V[c][i] : null, sum: o ? o[2] : null });
    }
  }
  kind.forEach((k, i) => { if (state[i] === 1) state[i] = 0; });
  // the last row (or the first) that is the sum of every plain row above it (or under it), whatever its name (All shops,
  // Both years): a total, said with the click for the other reading, when three rows or more add up to it; with two it
  // can be chance (Jan 100, Feb 200, Mar 300): the name decides, and the doubt is said. Only the columns that add up
  // count: one whose number there is no bigger than its rows' (a share, an average, a %) counts for nor against it.
  if (!every) {
    const filled = R.map((r, i) => i).filter((i) => !blank[i]);
    for (const [i, dir] of [[filled.at(-1), -1], [filled[0], 1]]) {
      if (i == null || state[i] === 2 || doubt.has(i) || !number(i) || filled.length < 3) continue;
      const a = acc();
      for (let j = i + dir; j >= 0 && j < n; j += dir) if (!blank[j] && state[j] === 0) add(a, j);
      // (with two rows above, a sum is as often chance, Tom 1 + Maya 2 = Priya 3 on a sign-up sheet: nothing asked, the name decides)
      if (a.k < 3) continue;
      const r = judge(i, a), against = r.off.filter(([c, x]) => a.list.every((j) => V[c][j] == null || V[c][j] < x));
      if (!r.yes || against.length) continue;
      // another column has its rows' highest number there, not their sum (Ads 1,700 1,500 under 1,700 400, 800 650 and
      // 1,600 450): a row like the others whose other number is their sum by chance. Said, with the click, as it may not be
      // The last row too when it has fewer of what is counted in whole numbers than one of the rows (Search 4,000 visits
      // under 1,000, 9,000 and 500), unless that is their average, by itself or by the numbers that add up, or the latest.
      const chance = r.off.some(([c, x]) => {
        const js = a.list.filter((j) => V[c][j] != null), ys = js.map((j) => V[c][j]), top = Math.max(...ys);
        if (ys.length < 2 || x > top) return false;
        if (x === top) return Math.min(...ys) < x;
        if (dir > 0 || rates.includes(c) || x < 0 || x === ys[0] || ![x, ...ys].every((y) => Number.isInteger(y) && y >= 0)) return false;
        const by = [js.map(() => 1), ...nums.filter((k) => k !== c && !r.off.some((o) => o[0] === k)).map((k) => js.map((j) => V[k][j] ?? 0))];
        return !by.some((w) => { const all = w.reduce((p, q) => p + q, 0); return all > 0 && Math.abs(ys.reduce((p, y, i) => p + y * w[i], 0) / all - x) <= 1; });
      });
      const c = nums.find((x) => V[x][i]);
      if (!chance) state[i] = 2;
      doubt.set(i, { name: id(i), total: !chance, value: c ? V[c][i] : null, sum: null });
    }
  }
  // named as an average, and the rows' average: left out too
  const means = [];
  if (!every) R.forEach((r, i) => {
    if (state[i] || blank[i] || !AVERAGE.test(said(i))) return;
    let from = i - 1;
    while (from >= 0 && state[from] !== 2) from--;
    const all = R.slice(0, i).filter((_, k) => state[k] !== 2 && !blank[k]), since = R.slice(from + 1, i).filter((_, k) => !blank[from + 1 + k]);
    const mean = (l, c, x) => { const y = l.map((o) => o[c]).filter((z) => typeof z === "number"); return y.length > 1 && Math.abs(y.reduce((p, q) => p + q, 0) / y.length - x) <= 0.5 * 10 ** -(String(x).split(".")[1] || "").length + 1e-9 * Math.abs(x); };
    if (nums.some((c) => { const x = V[c][i]; return x != null && (mean(all, c, x) || mean(since, c, x)); })) { state[i] = 2; means.push(i); }
  });
  // (Average alone, once, with rows under it, may be an answer beside Good and Poor: said with the click)
  if (means.length === 1 && !last(means[0]) && !/[\p{L}\d]/u.test(said(means[0]).replace(AVERAGE, ""))) { const i = means[0], c = nums.find((x) => V[x][i] != null); doubt.set(i, { name: id(i), total: true, value: V[c][i], sum: null }); }
  // the other reading, where someone asked for it
  const flip = new Set(Array.isArray(other) ? other.map(String) : []);
  for (const [i, d] of doubt) if (flip.has(d.name)) { d.total = !d.total; state[i] = d.total ? 2 : 0; }
  const left = [], text = [];
  R.forEach((r, i) => {
    if (blank[i]) return;
    if (state[i] === 2) { left.push(id(i)); return; }
    // text where the column has numbers ("85 cash"): counted by nothing, so said (countedNote())
    for (const c of nums) if (typeof r[c] === "string" && V[c].some((x) => x != null)) text.push({ name: id(i), field: c, t: r[c], i: out.length });
    out.push(r); places.push(i);
  });
  for (const c of fill) { let was = null; for (const r of out) if (r[c] == null) r[c] = was; else was = r[c]; }
  if (join) for (const r of out) r[join[2]] = r[join[0]] == null ? null : [r[join[0]], r[join[1]]].filter((x) => x != null).join(" ");
  out.left = left;
  out.doubt = [...doubt.values()];
  out.unsure = [];
  out.text = text;
  out.blank = blank.filter(Boolean).length;
  return out;
}
// What kept() was before the numbers decided, for a page made with it (countsAgain).
export function keptBefore(rows, { cols, words, totals = [], maybe = [], fill = [], join, every = false, above = true, parts = true }, places = []) {
  const nums = cols.filter((c) => !words.includes(c)), out = [];
  const zero = () => Object.fromEntries(nums.map((c) => [c, { n: 0, sum: 0, size: 0, top: -Infinity }]));
  const all = zero();
  let since = zero();      // since the last total
  let quarters = false;    // a row since then named as a part of the year (a sheet of quarters)
  const near = (s, size, x) => Math.abs(s - x) <= 1e-9 * Math.max(size, Math.abs(x));
  const isTotal = (r, at, last) => {
    const id = who(r, { cols, words });
    if (totals.includes(id) && (id || last())) return true;
    const said = words.map((c) => r[c]).filter((v) => typeof v === "string"), text = said.join(" ").toLowerCase();
    const bare = (re) => said.some((t) => ALL.test(t) || (re.test(t) && !/[\p{L}\d]/u.test(t.replace(re, " ").replace(/(19|20)\d\d/, ""))));
    const part = parts && said.some((t) => PART.test(t.trim())), alone = bare(TOTAL), word = alone || TOTAL.test(text) || part, mean = AVERAGE.test(text);
    if (!word && !mean && !(maybe.includes(id) && last())) return false;
    return nums.some((c) => {
      const x = r[c], a = all[c], b = since[c];
      if (typeof x !== "number") return false;
      // a total over its rows
      if (!at && alone) { const under = rows.slice(1).map((o) => o[c]).filter((v) => typeof v === "number"); if (under.length > 1 && near(under.reduce((p, q) => p + q, 0), under.reduce((p, q) => p + Math.abs(q), 0), x)) return true; }
      if (!a.n) return false;
      const half = 0.5 * 10 ** -(String(x).split(".")[1] || "").length;
      if (mean) {
        const v = out.map((o) => o[c]).filter((y) => typeof y === "number").sort((p, q) => p - q), mid = (v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2;
        if ([a.sum / a.n, b.sum / b.n, mid].some((m) => Math.abs(m - x) <= Math.max(1e-9 * Math.abs(x), !last() ? 0 : bare(AVERAGE) ? Math.max(half, 0.05 * Math.abs(x)) : half))) return true;
      }
      if (!word && !maybe.includes(id)) return false;
      // of all the rows, or of those since the last total; typed, so maybe rounded
      if ([a, b].some((s) => s.n > 1 && (near(s.sum, s.size, x) || Math.abs(s.sum - x) <= Math.min((s.n + 1) * half, 0.02 * Math.abs(x))))) return true;
      if (a.n === 1 && alone && near(a.sum, a.size, x)) return true;
      // Q1 typed under its months, and a month changed since: still Q1, as long as no quarter stands among them
      if (part && !quarters && b.n > 1 && x >= b.top && Math.abs(b.sum - x) <= 0.2 * b.sum) return true;
      // typed under the rows, and the rows changed since
      if (alone && a.n > 1 && x >= a.top && Math.abs(a.sum - x) <= 0.2 * a.sum && last()) return true;
      if (!word || !x) return false;
      for (let i = out.length - 1, n = 0, sum = 0, size = 0; i >= 0 && n < 5000; i--) {
        const o = out[i], v = o[c];
        if (typeof v !== "number") continue;
        n++; sum += v; size += Math.abs(v);
        if (near(sum, size, x) && (n > 1 || words.some((w) => typeof o[w] === "string" && o[w].length > 1 && text.includes(o[w].toLowerCase())))) return true;
      }
      return false;
    });
  };
  // Typed over the rows it adds up, as many sheets have it: a row with a word for a total whose number is the sum of the
  // rows under it up to the next one with such a word (its own group), or of all the rows under it with or without those.
  // above: false counts as a page made before 22 Dec 2026 does, parts: false as one made before 23 Dec (keptAgain).
  const worded = rows.map((r) => TOTAL.test(words.map((c) => (typeof r[c] === "string" ? r[c] : "")).join(" ")));
  const heads = new Set();
  if (!every && above) rows.forEach((r, i) => {
    if (!worded[i]) return;
    const under = rows.slice(i + 1), end = worded.indexOf(true, i + 1);
    const lists = [end < 0 ? under : rows.slice(i + 1, end), under.filter((_, k) => !worded[i + 1 + k]), under];
    if (nums.some((c) => typeof r[c] === "number" && r[c] !== 0 && lists.some((l) => {
      const v = l.map((o) => o[c]).filter((y) => typeof y === "number");
      return v.length > 1 && near(v.reduce((p, q) => p + q, 0), v.reduce((p, q) => p + Math.abs(q), 0), r[c]);
    }))) heads.add(i);
  });
  rows.forEach((row, i) => {
    const r = Object.fromEntries(cols.map((c) => [c, typeof row[c] === "string" ? row[c].trim() || null : row[c] ?? null]));
    if (cols.every((c) => r[c] == null)) return;
    const last = () => { for (let k = i + 1; k < rows.length; k++) { const x = who(rows[k], { cols, words }); if (!TOTAL.test(x) && !AVERAGE.test(x)) return false; } return true; };
    if (!every && (heads.has(i) || isTotal(r, i, last))) { since = zero(); quarters = false; return; }
    if (parts && words.some((c) => typeof r[c] === "string" && PART.test(r[c]))) quarters = true;
    for (const c of nums) if (typeof r[c] === "number") for (const s of [all[c], since[c]]) { s.n++; s.sum += r[c]; s.size += Math.abs(r[c]); s.top = Math.max(s.top, r[c]); }
    out.push(r); places.push(i);
  });
  for (const c of fill) { let was = null; for (const r of out) if (r[c] == null) r[c] = was; else was = r[c]; }
  if (join) for (const r of out) r[join[2]] = r[join[0]] == null ? null : [r[join[0]], r[join[1]]].filter((v) => v != null).join(" ");
  return out;
}

// ---------- a page made before kept() knew totals above their rows and groups parted by empty rows (22 Dec 2026)

// What a parts.js made since has, and one made before hasn't.
// what today's kept() has and one made before hasn't: Q1 and H2 as subtotals (23 Dec 2026); totals above their rows (22 Dec)
// what today's kept() has and one made before hasn't: the name decides first, a doubt read either way (23 Dec 2026, night)
export const KEPT_MARK = "out.doubt = [", PARTS_MARK = "part = parts && said.some(", ABOVE_MARK = "const heads = new Set()";
// The page's parts.js with today's kept() in place of the one it was made with, or null when it has none to replace or
// has today's. The rest of the file, and the page's index.html, stay as they are, with whatever someone changed in them.
export function keptAgain(parts) {
  const text = String(parts || ""), at = text.indexOf("\nfunction kept(rows, ");
  if (at < 0 || text.includes(KEPT_MARK)) return null;
  const end = text.indexOf("\n}\n", at);
  // the words for a part of the year it reads, beside the function when the file has none
  return end < 0 ? null : text.slice(0, at + 1) + (/\bPART = /.test(text) ? "" : `const PART = ${PART};\n`) + (/\bALL = /.test(text) ? "" : `const ALL = ${ALL};\n`) + String(kept) + text.slice(end + 2);
}
// How the page's tables count their rows: [{dataset, keep}], read from its calcs (dash.calc("t1_rows", {inputs: ["t1"],
// ..., fn: (rows) => kept(rows, {...})})).
export function keepsOf(html) {
  const out = [];
  // (since 23 Dec 2026 with the rows someone asked to read the other way beside it)
  for (const m of String(html || "").matchAll(/dash\.calc\("[^"]*", \{inputs: \["([^"]+)"\],[^\n]*\n  fn: \(rows\) => kept\(rows, (?:\{ \.\.\.(\{.*\}), other: dash\.params\(\)\.other \|\| \[\] \}|(\{.*\}))\)\}\);/g)) {
    try { out.push({ dataset: m[1], keep: JSON.parse(m[2] || m[3]) }); } catch {}
  }
  return out;
}
// Whether today's kept() leaves out rows of these that one made before counted: a total typed over the rows it adds up.
// since: the page was made on or after 22 Dec 2026, when kept() learned totals over their rows.
// parts: the page was made on 23 Dec 2026, when kept() learned Q1 and H2 as subtotals.
export const countsAgain = (all, keep, since = false, parts = false, rows = all.filter((r) => !keep.cols.every((c) => r[c] == null || r[c] === "" || String(r[c]).trim().toLowerCase() === c.toLowerCase()))) => kept(rows, keep).length !== keptBefore(rows, { ...keep, ...(since ? {} : { above: false }), ...(parts ? {} : { parts: false }) }).length;

// When a label is: {y: its year, or null, n: its place, of: how many places before they start again, 0 when they don't},
// or null. how says what the label itself can't: "dmy" or "mdy" for 03/04/2026, "yy" when the number in Jan 26 is a year.
// A day with a time behind it (2026-01-03 14:26) is that day, with at: the part of the day that has gone by.
function when(label, how) {
  const clock = /^(.*\d)(?:T|,? )(\d{1,2}):(\d\d)(?::(\d\d)(?:\.\d+)?)?(?: ?([ap])\.?m\.?)?$/i.exec(String(label).trim());
  if (clock) { const d = when(clock[1], how), h = clock[5] ? clock[2] % 12 + (/p/i.test(clock[5]) ? 12 : 0) : +clock[2]; return d && d.of === 372 && h < 24 ? {...d, at: (h * 3600 + clock[3] * 60 + +(clock[4] || 0)) / 86400} : null; }
  const t = String(label).trim(), nth = (list, w) => list.findIndex((re) => new RegExp("^(?:" + re + ")$", "iu").test(w));
  const year = (y) => (y == null ? null : y.length === 2 ? 2000 + +y : +y);
  let m;
  if (/^(19|20)\d\d$/.test(t)) return { y: +t, n: 0, of: 1 };
  if ((m = /^(\d{4})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?$/.exec(t))) return { y: +m[1], n: (m[2] - 1) * 31 + +(m[3] || 0), of: 372 };
  if ((m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d\d)$/.exec(t))) {
    const [d, mo] = how === "dmy" ? [m[1], m[2]] : how === "mdy" ? [m[2], m[1]] : [];
    return d && mo <= 12 && d <= 31 ? { y: year(m[3]), n: (mo - 1) * 31 + +d, of: 372 } : null;
  }
  if ((m = /^(?:(\d{4})[ -]?)?[qk]([1-4])(?:[ -]?'?(\d{4}|\d\d))?$/i.exec(t))) return { y: year(m[1] || m[3]), n: m[2] - 1, of: 4 };
  if ((m = /^(?:week|wk|w|kw) ?(\d+)(?: (\d{4}))?$/i.exec(t))) return { y: year(m[2]), n: +m[1], of: 53 };
  if ((m = /^(day|sprint|month) ?(\d+)$/i.exec(t))) return { y: null, n: +m[2], of: 0 };
  if (nth(DAYS, t) >= 0) return { y: null, n: nth(DAYS, t), of: 7 };
  const w = t.replace(/^\p{L}+, (?=.*\p{L})/u, "").split(/[\s,./-]+/).filter(Boolean), at = w.findIndex((x) => nth(MONTHS, x) >= 0);
  if (at < 0 || at > 1 || w.length > 3) return null;
  const mo = nth(MONTHS, w[at]), rest = w.filter((_, i) => i !== at);
  let y = null, d = null;
  for (const x of rest) {
    if (/^\d{4}$/.test(x) || /^'\d\d$/.test(x)) y = year(x.replace("'", ""));
    else if (/^\d\d?$/.test(x) && d == null && (at === 1 || rest.length > 1 || how === "md")) d = +x;
    else if (/^\d\d$/.test(x) && (how === "yy" || d != null)) y = year(x);
    else return null;
  }
  return d == null ? { y, n: mo, of: 12 } : { y, n: mo * 31 + d, of: 372 };
}

// Labels over time, the latest last. With a year (or with numbers that only go up) by their date; months, weeks and days
// of the week without one start after the widest gap, so November to February stays as it is. "back": newest first.
function inOrder(labels, how) {
  if (!how || how === "as is") return labels;
  if (how === "back") return labels.slice().reverse();
  const at = new Map(labels.map((l) => [l, when(l, how)])), a = labels.map((l) => at.get(l));
  if (a.length < 2 || a.some((x) => !x || x.of !== a[0].of || (x.y == null) !== (a[0].y == null))) return labels;
  const by = (key) => labels.slice().sort((p, q) => key(at.get(p)) - key(at.get(q)));
  const { of } = a[0], n = a.map((x) => x.n);
  if (a[0].y != null) return by((x) => x.y * 1000 + x.n + (x.at || 0));
  if (n.every((x, i) => !i || x >= n[i - 1])) return labels;
  if (!of) return by((x) => x.n);
  // a whole year, or week: only a list that steps back every time is turned round
  if (n.length === of) return n.every((x, i) => !i || (n[i - 1] - x + of) % of === 1) ? labels.slice().reverse() : labels;
  const s = [...new Set(n)].sort((p, q) => p - q), gap = s.map((x, i) => (x - s.at(i - 1) + of) % of || of), most = Math.max(...gap);
  if (gap.filter((g) => g === most).length > 1) return labels;
  const from = s[gap.indexOf(most)];
  return by((x) => (x.n - from + of) % of);
}

const TIMES = [
  new RegExp(`^(${DAYS.join("|")})$`, "iu"), new RegExp(`^(${MONTHS.join("|")})\\.?([ -]?'?\\d{2,4})?$`, "iu"),
  /^(19|20)\d\d$/, /^[qk][1-4]( '?\d{2,4})?$/i, /^(19|20)\d\d[ -]?q[1-4]$/i, /^(week|wk|w|kw|day|sprint|month) ?\d+$/i, /^(19|20)\d\d-\d\d(-\d\d)?$/,
];
const isTime = (t) => TIMES.some((re) => re.test(t));

export const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const js = (v) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
const list = (a) => (a.length < 3 ? a.join(" and ") : `${a.slice(0, -1).join(", ")} and ${a.at(-1)}`);
// the word a title has for a column: its name, or the one a person reads for a field made of it (month)
const said = (c) => c.say || (/^(week|month|quarter|year)( of| starting| commencing| beginning| ending)$/i.exec(c.name)?.[1].toLowerCase() ?? c.name);

// ---------- the blocks of cells on one sheet

// Block a is made from block b on the same tab: the formulas on a's first rows read cells of b (A2 =H2, D2 =IF(M2="Af",…)).
function madeFrom(S, a, b) {
  for (let r = a.r1 + 1; r <= Math.min(a.r2, a.r1 + 3); r++) for (let c = a.c1; c <= a.c2; c++) {
    const f = S.cells[addr(r, c)]?.f;
    if (f && refsIn(f).some((x) => x.sheet == null && x.range && x.range.r1 >= b.r1 && x.range.r2 <= b.r2 && x.range.c1 >= b.c1 && x.range.c2 <= b.c2)) return true;
  }
  return false;
}

// A few figures of a list beside each other's names (Total, Average, Orders), in one column: worked out from the cells of
// another block, on its own tab or another, and nearly every one in its own way. They have no total and are no summary of
// that list by anything; one formula for every row (a SUMIFS by its month, or its typed name) is, and so is one that takes
// another tab or another column in each (Office, Travel, Staff: the sum of each one's own tab), with no more than their total.
function figuresOf(S, t, tables) {
  const g = t.g, f = (r) => S.cells[addr(r, g.c2)]?.f;
  if (g.c2 - g.c1 !== 1 || g.r2 - g.r1 > 12) return false;
  const ways = new Map(), each = new Set();
  let n = 0, from = false, parts = 0, figures = 0;
  for (let r = g.r1 + 1; r <= g.r2; r++) {
    if (S.cells[addr(r, g.c1)]?.f) return false;
    let text = f(r); if (text == null) continue;
    const own = (x) => x.sheet == null && x.range && x.range.r1 >= g.r1 && x.range.r2 <= g.r2 && x.range.c1 >= g.c1 && x.range.c2 <= g.c2;
    const refs = refsIn(text); n++;
    from ||= refs.some((x) => x.range && !own(x) && tables.some((u) => u !== t && (x.sheet == null ? u.sid === t.sid : u.sheet.name.toLowerCase() === String(x.sheet).toLowerCase()) && x.range.c1 >= u.g.c1 && x.range.c2 <= u.g.c2 && x.range.r2 > u.g.r1 && x.range.r1 <= u.g.r2));
    const bare = [...refs].reverse().reduce((t, x) => `${t.slice(0, x.start)}x${t.slice(x.end)}`, text);
    for (const x of [...refs].reverse()) text = text.slice(0, x.start) + (own(x) ? "own" : `${x.sheet || ""}!${x.range ? `${colName(x.range.c1)}:${colName(x.range.c2)}` : ""}`) + text.slice(x.end);
    const way = text.replace(/"[^"]*"/g, '""').replace(/\s+/g, "").toUpperCase();
    ways.set(way, (ways.get(way) || 0) + 1);
    if (/^=((SUM|AVERAGE)\((OWN,?)+\)|\+?OWN(\+OWN)+)$/.test(way)) continue;
    each.add(refs.some(own) ? "" : bare.replace(/\s+/g, "").toUpperCase()); parts++;
    // (Revenue, Costs and Hours are figures by their names, whatever they are worked out from)
    if (((w) => any(w, MONEY_NAME) || any(w, NO_MONEY))(wordsOf(String(S.cells[addr(r, g.c1)]?.v ?? "")))) figures++;
  }
  if (parts > 1 && each.size === 1 && !each.has("") && figures * 2 < parts) return false;
  return from && n >= 2 && n >= g.r2 - g.r1 - 1 && Math.max(...ways.values()) * 2 <= n;
}

function blocksOf(engine, S, sid) {
  const b = engine.bounds(sid), at = new Map();
  for (let r = 0; r < b.rows; r++) for (let c = 0; c < b.cols; c++) {
    const v = engine.value(sid, r, c);
    if (v != null && v !== "") at.set(r * 100000 + c, v);
  }
  const has = (r, c) => at.has(r * 100000 + c);
  const inside = (g, r, c) => r >= g.r1 && r <= g.r2 && c >= g.c1 && c <= g.c2;
  const out = [];
  // the row right under a named table that adds it up goes with it
  const under = (g) => { while (g.r2 + 1 < b.rows && formulasOf(S, g.r2 + 1, g).some((x) => x.kind === "sum" && x.up)) g.r2++; return g; };
  for (const t of S.tables || []) {
    const g = parseRange(t.range);
    if (!g) continue;
    const go = goesOn(engine, sid, g, g.r2 + 1), on = go < 0 ? carriesOn(engine, sid, g, g.r2 + 1) : -1;
    // A table the sheet made by itself while someone typed (and one from before 23 Dec that looks like it: no name, filter
    // or sort) doesn't decide what is counted when the rows go on under it, past an empty row or right under a subtotal it
    // stops at (the Q1 rows a table, "Q1 subtotal", the Q2 rows): they are read as if there were no table. One a person
    // made is counted as it is, and says which rows it covers.
    if ((go >= 0 || on >= 0) && (t.auto || (!t.own && !t.name && !(t.filters && Object.keys(t.filters).length) && !t.sort))) continue;
    out.push({ g: under({ ...g, r2: Math.min(g.r2, b.rows - 1), c2: Math.min(g.c2, b.cols - 1) }), name: t.name || null, named: true, table: t.id, header: t.header !== false, ...(go >= 0 ? { stops: { at: g.r2, after: [g.r2 + 2, go] } } : on >= 0 ? { stops: { at: g.r2, after: [g.r2 + 1, on], next: true } } : {}) });
  }
  const seen = new Set();
  for (const key of at.keys()) {
    const r0 = Math.floor(key / 100000), c0 = key % 100000;
    if (seen.has(key) || out.some((o) => o.named && inside(o.g, r0, c0))) continue;
    // every filled cell that touches another, corners too
    const g = { r1: r0, r2: r0, c1: c0, c2: c0 }, todo = [key];
    seen.add(key);
    while (todo.length) {
      const k = todo.pop(), r = Math.floor(k / 100000), c = k % 100000;
      g.r1 = Math.min(g.r1, r); g.r2 = Math.max(g.r2, r); g.c1 = Math.min(g.c1, c); g.c2 = Math.max(g.c2, c);
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const n = (r + dr) * 100000 + c + dc;
        if (c + dc < 0 || seen.has(n) || !at.has(n) || out.some((o) => o.named && inside(o.g, r + dr, c + dc))) continue;
        seen.add(n); todo.push(n);
      }
    }
    out.push({ g, name: null });
  }
  // blocks whose corners overlap are one
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < out.length && !again; i++) for (let j = i + 1; j < out.length; j++) {
      const p = out[i].g, q = out[j].g;
      if (out[i].named || out[j].named || p.r1 > q.r2 || q.r1 > p.r2 || p.c1 > q.c2 || q.c1 > p.c2) continue;
      out[i].g = { r1: Math.min(p.r1, q.r1), r2: Math.max(p.r2, q.r2), c1: Math.min(p.c1, q.c1), c2: Math.max(p.c2, q.c2) };
      out.splice(j, 1); again = true; break;
    }
  }
  const filled = (g, r) => { let n = 0; for (let c = g.c1; c <= g.c2; c++) if (has(r, c)) n++; return n; };
  return { out: out.sort((x, y) => x.g.r1 - y.g.r1 || x.g.c1 - y.g.c1), has, filled, bounds: b };
}

// A row of names over at least two rows of data? A year or a date may name a column; the corner may be empty.
function readsAsTable(engine, sid, g, B) {
  if (g.c2 - g.c1 < 1 || g.r2 - g.r1 < 2) return false;
  let words = 0;
  for (let c = g.c1; c <= g.c2; c++) {
    const v = engine.value(sid, g.r1, c), t = engine.show(sid, g.r1, c);
    if (v == null || v === "") { if (c === g.c1) continue; return false; }
    if (typeof v === "string") { if (v.length > 80) return false; words++; continue; }
    if (typeof v === "number" && (isDateFormat(t.fmt) || (isYear(v) && !markOf(t.text) && !isPercentFormat(t.fmt)))) { words++; continue; }
    return false;
  }
  let rows = 0;
  for (let r = g.r1 + 1; r <= g.r2; r++) if (B.filled(g, r) >= 2) rows++;
  // two columns of words with numbers nowhere is a list of notes only when its "names" say nothing new; keep it a table
  return words >= g.c2 - g.c1 && rows >= 2;
}

// ---------- what the formulas of a table do

const isYear = (v) => Number.isInteger(v) && v >= 1900 && v <= 2100;
// (€ 12.50 and EUR 12.50 under each other are the same money)
const SIGNS = { EUR: "€", GBP: "£", USD: "$" };
// one name for a money however its row writes it: eur, Euro and € are EUR, US$ and $ are USD; A$ and C$ stay their own
function coinOf(v) {
  const u = String(v ?? "").trim().toUpperCase();
  return /^(€|EUROS?)$/.test(u) ? "EUR" : /^((US)?[$]|DOLLARS?)$/.test(u) ? "USD" : /^(£|POUNDS?)$/.test(u) ? "GBP" : u;
}
const markOf = (text) => { const m = (String(text).match(CURRENCY) || [""])[0]; return SIGNS[m.trim().toUpperCase()] || m; };

// The formulas in a row of a table, each with what it makes of its own column. kind: "sum", "mean" or "other", null when
// it reads none of it; up: it takes two or more of that column's rows together, scaled: and a part of that; over: it reads
// rows of another column; apart: it takes rows of its own column from each other; ratio: the two columns it divides, times: and by how much that is multiplied (100).
function formulasOf(S, r, g) {
  const out = [];
  for (let c = g.c1; c <= g.c2; c++) {
    const f = S.cells[addr(r, c)]?.f;
    if (!f) continue;
    let all; try { all = refsIn(f); } catch { continue; }
    const refs = all.map((x) => x.range), here = all.every((x) => !x.sheet) && refs.every((x) => x.r1 >= g.r1);
    let rest = "", from = 0;
    for (const x of all) { rest += f.slice(from, x.start); from = x.end; }
    rest = (rest + f.slice(from)).replace(/"[^"]*"/g, "").replace(/,\s*-?\d+\s*(?=\))/g, "");
    const own = refs.filter((x) => x.c1 <= c && x.c2 >= c && (x.r2 < r || x.r1 > r)), runs = own.filter((x) => x.r2 > x.r1);
    const plus = own.length > 1 && own.length === refs.length && /^=[\s()+]*$/.test(rest);
    const kind = !own.length ? null : /\b(AVERAGE\w*|MEDIAN)\s*\(|SUBTOTAL\(\s*10?1\b|\/\s*(COUNTA?|ROWS)\s*\(/i.test(rest) ? "mean" : rest.includes("/") ? "other" : plus || /SUM\w*\s*\(|SUBTOTAL\(\s*(10)?9\b/i.test(rest) ? "sum" : "other";
    // (of this table: the sum of a list beside it that ends higher up is a row's own number)
    const over = refs.filter((x) => x.r2 > x.r1 && x.r2 < r && x.c1 <= g.c2 && x.c2 >= g.c1);
    const two = refs.length === 2 && refs[0].c1 !== refs[1].c1 && refs.every((x) => x.c1 === x.c2);
    // C2/B2*100, 100*C2/B2 and C2*100/B2 are that rate as a number of its own: times says a hundred of what
    let times = 1;
    const bare = rest.replace(/\*\s*(1000?)(?![\d.,])|(?<=[=(,]\s*)(1000?)\s*\*/, (_, a, b) => { times = +(a || b); return ""; }).replace(/(?<![A-Z])\(\s*\/\s*\)/i, "/");
    const ratio = two && ((refs.every((x) => x.r1 === r && x.r2 === r) && /^=\s*((IFERROR|ROUND)\(\s*)?\s*\/\s*(,[^()]*)?\)?$/i.test(bare)) || (over.length === 2 && /^=\s*SUM\(\)\s*\/\s*SUM\(\)$/i.test(rest)));
    // the same with a look at what it divides by first: =IF(B2=0,"",C2/B2), =IF(B2>0,C2/B2,0)
    const safe = refs.length === 3 && refs.every((x) => x.r1 === r && x.r2 === r && x.c1 === x.c2) && refs[0].c1 === refs[2].c1 && refs[1].c1 !== refs[2].c1 && /^=\s*IF\(\s*(?:=\s*0?\s*,\s*0?\s*,\s*\/|(?:<>|>)\s*0?\s*,\s*\/\s*,?)\s*\)$/i.test(bare);
    out.push({
      c, refs, kind, up: here && (plus || runs.some((x) => x.r2 < r || kind === "sum")), scaled: kind === "sum" && /[*-]/.test(rest), over: here && over.length > 0,
      own: here && own.length > 0, apart: here && rest.includes("-") && own.reduce((n, x) => n + x.r2 - x.r1 + 1, 0) > 1, ratio: ratio ? refs.map((x) => x.c1) : safe ? [refs[1].c1, refs[2].c1] : null, ...(times > 1 ? { times } : {}),
    });
  }
  return out;
}

// Which of a table's rows add up others, by their formulas. One that adds up rows of its own column is a total wherever
// it stands; an average, a highest or a count is one at the bottom. A window that slides along with the rows (the months
// before this one) is data, and so is a formula over another column beside numbers of its own.
function totalsOf(S, at, formulas, said, typed) {
  const out = new Set(), slides = (r, x) => [r - 1, r + 1].some((q) => formulas.get(q)?.some((y) => y.c === x.c && y.refs.some((b) => x.refs.some((a) => a.r2 > a.r1 && b.r1 - a.r1 === q - r && b.r2 - a.r2 === q - r))));
  let bottom = true;
  for (const r of at.slice().reverse()) {
    const xs = formulas.get(r).filter((x) => !slides(r, x));
    const is = out.size < at.length - 1 && (xs.some((x) => x.up && (said(r) || (!x.scaled && (bottom || x.kind === "sum")))) || (bottom && !typed(r) && xs.some((x) => x.over)));
    if (is) out.add(r); else bottom = false;
  }
  return out;
}

// Rows worked out from others, typed: what is left of one after another, or after the rows between them. A name that says
// so (profit, left, saldo) is enough over two columns; without one it takes three that all agree, and in one column, or
// without a name, figures too large to agree by chance.
function leftOvers(rows, names) {
  const out = [], same = (a, b) => a.every((x, i) => Math.abs(x - b[i]) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(b[i])));
  if (rows.length > MAX_LINES || !rows.length || !rows[0].length) return out;
  const full = rows.map((r) => r.every((v) => typeof v === "number")), minus = (a, b) => a.map((x, i) => x - b[i]), plus = (a, b) => a.map((x, i) => x + b[i]);
  rows.forEach((x, r) => {
    const named = LEFT_OVER.test(names[r]);
    if (!full[r] || r < 2 || x.every((v) => !v) || (!named && x.length < 3)) return;
    let tried = 0, hit = false;
    const look = (v) => { tried++; hit ||= same(v, x); };
    for (let a = 0; a < r; a++) for (let b = 0; b < r; b++) if (a !== b && full[a] && full[b]) look(minus(rows[a], rows[b]));
    let sum = rows[r - 1];
    for (let s = r - 2; s >= 0 && full[s] && full[s + 1]; s--) { look(minus(rows[s], sum)); sum = plus(sum, rows[s]); if (!named) look(sum); }
    if (hit && ((named && x.length > 1) || x.reduce((n, v) => n * (1 + Math.abs(v)), 1) >= 4 * tried ** 2)) out.push(r);
  });
  return out;
}

// ---------- one table, its columns read

// The names of the columns, as lib/sheets.mjs rows() gives them to the page.
function namesOf(engine, sid, g) {
  const seen = new Map(), out = [];
  for (let c = g.c1; c <= g.c2; c++) {
    const head = String(cellOf(engine, sid, g.r1, c) ?? "").trim(), name = head || colName(c), k = seen.get(name) || 0;
    seen.set(name, k + 1);
    out.push({ c, head, name: k ? `${name}_${k + 1}` : name });
  }
  return out;
}

// The decimals a cell shows. Without a format: two, or more when the number is all behind them.
function placesOf(fmt, v) {
  const f = String(fmt || "General").split(";")[0].replace(/"[^"]*"|\\.|\[[^\]]*\]/g, "");
  if (/[0#?]/.test(f) && !f.includes("/")) return /[0#?],+[^0#?]*$/.test(f) ? 0 : Math.min(6, (/\.([0#?]+)/.exec(f) || ["", ""])[1].length);
  const a = Math.abs(v), has = Math.min(6, (String(+a.toPrecision(10)).split(".")[1] || "").length);
  return Number.isInteger(v) || /e/.test(String(a)) ? 0 : Math.min(has, a >= 0.1 ? 2 : 4);
}

// A header of two rows (Q1 and Q2 over Units and Revenue): {over, under}, their words, else null. In the first few rows
// of g: one with words and gaps between them and no numbers, then one of words only, then rows with numbers.
function twoRows(engine, sid, g) {
  const cells = (r) => { const out = []; for (let c = g.c1; c <= g.c2; c++) { const v = engine.value(sid, r, c); out.push(v == null || v === "" ? null : v); } return out; };
  for (let r = g.r1; r + 2 <= g.r2 && r <= g.r1 + 2; r++) {
    const a = cells(r), b = cells(r + 1), n = a.length;
    const words = (x) => x.filter((v) => typeof v === "string").length;
    if (a.some((v) => typeof v === "number") || words(a) < 1 || words(a) >= n - 1 || b.some((v) => typeof v === "number") || words(b) < n - 1) continue;
    if (!cells(r + 2).some((v) => typeof v === "number")) continue;
    const over = a.filter((v) => typeof v === "string").map((v) => v.trim()), under = [...new Set(b.slice(1).filter((v) => typeof v === "string").map((v) => v.trim()))];
    return { over, under };
  }
  return null;
}

// every: no row is left out, for a table whose rows are worked out from each other.
function tableOf(engine, S, sid, g, B, every = false) {
  const all = namesOf(engine, sid, g), shown = all.filter((x) => !S.cols?.[colName(x.c)]?.hidden), cols = shown.map((x) => x.name);
  const rows = [], at = [], twoWays = [], hours = [], clocks = new Set(), typedDays = new Map();
  for (let r = g.r1 + 1; r <= g.r2; r++) {
    const row = Object.fromEntries(shown.map((x) => [x.name, cellOf(engine, sid, r, x.c)]));
    if (Object.values(row).some((v) => v != null)) { rows.push(row); at.push(r); }
  }
  // a date typed as text among dates, names written in more than one way: read as the dashboard's rows read them (lib/sheets.mjs)
  for (const x of shown) {
    let n = 0, of = 0;
    const day = new Map(), fmts = new Map();
    at.forEach((r, i) => { if (rows[i][x.name] == null) return; of++; const sh = engine.show(sid, r, x.c); if (typeof sh.value === "number" && isDateFormat(sh.fmt)) { n++; fmts.set(sh.fmt, (fmts.get(sh.fmt) || 0) + 1); day.set(i, sh.value); } });
    // dates kept as text are days as well (3-2-2026): among dates, or a whole column of them that can be read one way only,
    // by a day over 12 or by the sheet's language (not 3/2/2026 in an American sheet, which may be somebody else's)
    const { fmt, mixed } = dayFormat(fmts), parts = n ? [] : rows.map((row) => /^\s*(\d{1,2})[-/.](\d{1,2})[-/.](?:\d{4}|\d\d)\s*$/.exec(row[x.name] ?? "")).filter(Boolean);
    const first = parts.some((m) => m[1] > 12), second = parts.some((m) => m[2] > 12), how = n ? (/^\W*d/i.test(fmt || "") ? true : /^\W*m/i.test(fmt || "") ? false : null) : first !== second ? first : !first && !/^en-US\b/i.test(engine.locale || "en-US") ? true : null;
    if (n ? n * 2 >= of && n < of : of > 1 && parts.length >= of * 0.8 && how != null) {
      const days = new Map(); rows.forEach((row, i) => { const d = day.has(i) ? null : textDay(row[x.name], engine.locale, how); if (d != null) days.set(at[i], d); });
      if (days.size) typedDays.set(x.c, { days, fmt: fmt || (how ? "d-m-yyyy" : "m/d/yyyy") });
    }
    const now = tidyColumn(rows.map((row) => row[x.name]), n * 2 >= of ? fmt : null, engine.locale, (i) => day.has(i), mixed ? (i) => day.get(i) : null);
    rows.forEach((row, i) => { row[x.name] = now[i]; });
    if (now.twoWays) twoWays.push([x.name, now.twoWays]);
    // times without a day: how long something took (7:30, or 31:45, which no clock shows), or when on the day it was
    const plain = [...fmts.keys()].map((f) => String(f).split(";")[0]);
    if (n && n * 2 >= of && plain.every((f) => !/[yd]|m{3}/i.test(f.replace(/"[^"]*"/g, "")))) {
      const w = wordsOf(x.name), long = plain.every((f) => /^(\[h+\]|h{1,2}):mm(:ss)?$/i.test(f)) && (plain.some((f) => f.startsWith("[")) || (any(w, HOURS) && !any(w, ON_CLOCK)));
      if (long) { hours.push(x.name); rows.forEach((row) => { row[x.name] = hoursIn(row[x.name]); }); } else clocks.add(x.c);
    }
  }
  // words: columns with fewer numbers than words, and codes of which some start with a 0 (postcodes: 84544 and 07773)
  const codes = (n) => { let zero = 0; for (const r of rows) { const v = r[n]; if (typeof v === "string") { if (/^0\d+$/.test(v)) zero++; else return false; } else if (v != null && !(Number.isInteger(v) && v >= 0)) return false; } return zero > 1; };
  const words = cols.filter((n) => rows.filter((r) => typeof r[n] === "number").length < Math.max(1, rows.filter((r) => r[n] != null).length / 2) || codes(n));

  // the rows that add others up
  const formulas = new Map(at.map((r) => [r, formulasOf(S, r, g).filter((x) => shown.some((y) => y.c === x.c))]));
  const id = (i) => who(rows[i], { cols, words }), number = shown.filter((x) => !words.includes(x.name));
  const typed = (r) => number.some((x) => typeof engine.value(sid, r, x.c) === "number" && !S.cells[addr(r, x.c)]?.f);
  const sums = totalsOf(S, at, formulas, (r) => [TOTAL, AVERAGE].some((re) => re.test(id(at.indexOf(r)))), typed);
  // (one over a single row, or over none that has a number, by the name it has elsewhere and its formulas)
  const totals = new Set(at.flatMap((r, i) => (sums.has(r) && TOTAL.test(id(i)) ? [id(i)] : [])));
  at.forEach((r, i) => { if (!sums.has(r) && totals.has(id(i)) && !typed(r) && number.some((x) => S.cells[addr(r, x.c)]?.f)) sums.add(r); });
  const ids = (is) => [...new Set(at.flatMap((r, i) => (sums.has(r) === is ? [id(i)] : [])))], others = new Set(ids(false));
  const ofRate = shown.filter((x) => !words.includes(x.name) && averaged(x.name, x.unit)).map((x) => x.name);
  const keep = { cols, words, ...(hours.length ? { hours } : {}), ...(ofRate.length ? { rates: ofRate } : {}) };
  // a name over a group: a row further down says total of it (Subtotaal Podium), and there is no typed number beside it
  const first = words[0], calls = (i) => String(rows[i][first] ?? "").trim(), said = !first ? [] : [...new Map(at.flatMap((_, i) => (TOTAL.test(calls(i)) ? [[sameName(calls(i)), i]] : [])))];
  const heads = !said.length ? [] : at.flatMap((r, i) => { const n = sameName(calls(i)); return n && !TOTAL.test(calls(i)) && !typed(r) && !sums.has(r) && said.some(([t, j]) => j > i && t.endsWith(` ${n}`)) ? [calls(i)] : []; });
  if (heads.length) keep.heads = [...new Set(heads)];
  if (every) keep.every = true;
  else for (const [k, is] of [["totals", false], ["maybe", true]]) { const a = ids(true).filter((x) => others.has(x) === is); if (a.length) keep[k] = a; }
  // the sheet's own totals a name doesn't tell (none, or one a row has too): where each stands, as long as it still has that name
  if (!every) { const a = at.flatMap((r, i) => (sums.has(r) && (!id(i) || !keep.totals?.includes(id(i))) ? [[i, id(i)]] : [])); if (a.length) keep.at = a; }

  // a label that stands once for the rows under it: in cells the sheet has merged, or in a first column where every name
  // stands once and most have empty cells under them
  const bare = [];
  let data = kept(rows, keep, bare);
  const merged = (S.merges || []).map(parseRange).filter((m) => m && m.r2 > m.r1);
  const fill = shown.filter((x, i) => {
    const vs = data.map((r) => r[x.name]), gaps = vs.flatMap((v, k) => (v == null ? [at[bare[k]]] : [])), filled = vs.filter((v) => v != null);
    if (!gaps.length || !filled.length || !(words.includes(x.name) || filled.every(isYear))) return false;
    if (gaps.every((r) => merged.some((m) => m.c1 <= x.c && m.c2 >= x.c && m.r1 < r && m.r2 >= r))) return true;
    return i === 0 && vs[0] != null && gaps.length >= filled.length && new Set(filled).size === filled.length && words.some((w) => w !== x.name && data.every((r) => r[w] != null));
  }).map((x) => x.name);
  if (fill.length) { keep.fill = fill; data = kept(rows, keep); }
  const lines = bare.map((i) => at[i]);       // the sheet's row of each

  const out = shown.map(({ c, name, head }) => {
    const vals = data.map((r) => r[name]), typed = typedDays.get(c);
    const raw = lines.map((r) => typed?.days.get(r) ?? engine.value(sid, r, c)), shows = lines.map((r) => (typed?.days.has(r) ? { ...engine.show(sid, r, c), fmt: typed.fmt } : engine.show(sid, r, c)));
    const texts = vals.map((v, i) => (v == null ? "" : typeof v === "number" ? String(shows[i].text).trim() : String(v)));
    const is = (i) => typeof vals[i] === "number", nums = vals.filter((v) => typeof v === "number"), filled = texts.filter(Boolean);
    const dates = raw.filter((v, i) => typeof v === "number" && vals[i] != null && !is(i)).length;
    const marks = vals.map((v, i) => (!is(i) ? null : /%$/.test(texts[i]) || isPercentFormat(shows[i].fmt) ? "%" : markOf(texts[i])));
    const money = new Set(marks.filter((m) => m && m !== "%")), percent = marks.includes("%");
    // amounts of different kinds under each other: money and a percentage, or a count and one
    const things = percent && (money.size > 0 || vals.some((v, i) => marks[i] === "" && Math.abs(v) > 1.5));
    const number = filled.length > 0 && nums.length >= filled.length * 0.8 && dates === 0;
    const years = number && vals.every((v) => v == null || isYear(v)) && (any(wordsOf(name), /^(years?|jaar|jahr|fy|boekjaar)$/) || !texts.some((t, i) => marks[i] || /\D/.test(t)));
    const time = filled.length > 0 && !clocks.has(c) && (years || (!number && (dates >= filled.length * 0.8 || filled.every(isTime))));
    const counts = number && filled.length > 2 && vals.every((v, i) => v === vals[0] + i), whole = nums.every(Number.isInteger);
    const measure = number && !time && !NOT_A_MEASURE.test(name.trim()) && !(whole && isId(name)) && !isPlace(name, nums) && !(counts && c === g.c1) && money.size < 2;
    const unit = money.size < 2 && !things ? (percent ? "%" : marks.every((m) => m == null || (m && "$€£¥".includes(m))) ? [...money][0] || "" : "") : "";
    const places = vals.reduce((n, v, i) => (is(i) ? Math.max(n, placesOf(shows[i].fmt, v)) : n), 0);
    const col = { c, name, head, vals, raw, texts, all: filled.length, distinct: new Set(filled).size, number, time, measure, unit, places, things, shows };
    if (number && !measure && whole && money.size < 2) col.plain = true;
    if (money.size > 1) col.mixed = [...money];
    if (number && (things || money.size > 1)) {
      // each row keeps the sign it has in the sheet
      const signs = new Map();
      data.forEach((r, i) => { const k = who(r, keep); if (is(i)) signs.set(k, signs.has(k) && signs.get(k) !== marks[i] ? "" : marks[i]); });
      col.signs = Object.fromEntries([...signs].filter(([, m]) => m));
    }
    return col;
  });

  // a column that says which money each row is in (EUR, USD): with two of them the amounts beside it have no total, as with
  // two signs in the cells. One in a money of its own (Amount in EUR, a column of €) does, and so do hours and pieces.
  const coin = out.find((x) => !x.number && x.all > 1 && x.all >= data.length / 2 && x.texts.every((v) => !v || COINS.test(v)));
  const coins = coin ? coin.texts.filter(Boolean).filter((v, i, a) => a.findIndex((w) => coinOf(w) === coinOf(v)) === i) : [];
  if (coins.length > 1) {
    // the money: by its name, its decimals, or a month's own column; with none of those, every number that isn't hours or pieces
    const maybe = out.filter((x) => x.measure && !x.unit && !CURRENCY.test(x.name) && !CURRENCY.test(x.name.toUpperCase()) && !any(wordsOf(x.name), NO_MONEY));
    const sure = maybe.filter((x) => x.places > 0 || any(wordsOf(x.name), MONEY_NAME) || isTime(x.head));
    for (const x of sure.length ? sure : maybe) { x.measure = false; x.mixed = coins; x.coins = coin.name; }
  } else if (coins.length) {
    // one so far: the same columns, so that a second one that turns up later isn't added to it (inCoin() on the page)
    const maybe = out.filter((x) => x.measure && x.unit !== "%" && !CURRENCY.test(x.name) && !CURRENCY.test(x.name.toUpperCase()) && !any(wordsOf(x.name), NO_MONEY));
    const sure = maybe.filter((x) => x.unit || x.places > 0 || any(wordsOf(x.name), MONEY_NAME) || isTime(x.head));
    for (const x of sure.length ? sure : maybe) x.money = true;
  }

  const colAt = (c) => out.find((x) => x.c === c);
  // a column that adds up the ones beside it, or averages them: by its numbers, or with nothing but periods beside it. Its
  // name alone doesn't tell: the Total of an order is quantity times price, and what the page is about
  const adding = (x, name, made) => name.test(x.head) && ((o) => o.length > 1 && o.some((y) => y.vals.some((v, i) => v !== x.vals[i])) && (o.every((y) => isTime(y.head)) || x.vals.every((v, i) => typeof v !== "number" || Math.abs(made(o.map((y) => y.vals[i]).filter((n) => typeof n === "number")) - v) < 1e-6 * Math.max(1, Math.abs(v)))))(out.filter((y) => y.measure && y !== x && !TOTAL.test(y.head) && !AVERAGE.test(y.head)));
  const added = (a) => a.reduce((n, v) => n + v, 0), across = (x) => adding(x, TOTAL, added);
  const measures = out.filter((x) => x.measure && !across(x) && !adding(x, AVERAGE, (a) => added(a) / a.length));
  const t = {
    g: { ...g, r2: lines.at(-1) ?? g.r2 }, bottom: g.r2, cols: out, rows: data.length, total: data.length + data.blank < rows.length, keep, hours,
    measures: measures.length ? measures : out.filter((x) => x.measure), hidden: all.filter((x) => !shown.includes(x)).map((x) => x.name), columns: all.map((x) => x.name), twoWays,
  };
  if (coins.length === 1 && out.some((x) => x.money)) { t.coin = coin.name; t.coinIs = coins[0]; }
  // (when each member joined is no time their fees belong to: the list goes by who they are)
  const each = out.some((c) => !c.number && !c.time && c.all >= data.length * 0.9 && c.distinct > 12), came = (c) => SINCE_DAY.test(c.name.trim()) || LEFT_IN.test(c.name.trim());
  if (each && data.length > 4 && out.some((c) => c.time && SINCE_DAY.test(c.name.trim())) && out.every((c) => !c.time || came(c) || !c.raw.some((v) => typeof v === "number"))) t.since = out.find((c) => c.time && SINCE_DAY.test(c.name.trim())).name;
  t.label = (t.since ? null : out.find((c) => c.time)) || out.find((c) => !c.number && !clocks.has(c.c) && c.all && c.distinct > 1) || out.find((c) => !c.number && c.all && c.distinct > 1) || out.find((c) => !c.measure) || out[0];
  // a Total column that adds up the periods beside it (Jan, Feb, Mar, Total): what the headline leads with, kept out of
  // the charts so nothing is counted twice
  const whole = out.find((x) => x.number && !x.time && across(x));
  if (whole) t.whole = { ...whole, by: "sum" };
  // a column of codes, one for each row (SKU-0014), names its rows less well than one of words beside it, one for each
  // row too (Peanut butter, pack of 4): the words, as a shop says what it sells
  const coded = (x) => x.texts.filter(Boolean).every((v) => !/\s/.test(v) && /\d/.test(v) && /^[\p{L}\d_\-./#]+$/u.test(v));
  if (!t.label.time && !t.label.number && t.label.distinct === t.label.all && coded(t.label)) {
    const words = out.find((x) => x !== t.label && !x.number && !x.time && x.all === t.label.all && x.distinct === x.all && !coded(x) && x.texts.some((v) => /\p{L}{2}/u.test(v)));
    if (words) t.label = words;
  }

  // ---------- the order of time

  if (t.label.time) {
    const l = t.label, year = out.find((x) => x !== l && x.time && x.number), read = l.texts.map((x) => when(x));
    const pairs = new Map();
    if (year && read.every((x) => x && x.y == null && (x.of > 7 || x.of === 4))) l.texts.forEach((x, i) => pairs.set(x, (pairs.get(x) || new Set()).add(year.vals[i])));
    if ([...pairs.values()].some((s) => s.size > 1)) {
      let name = `${l.name} and ${year.name}`; while (cols.includes(name)) name += "_";
      keep.join = [l.name, year.name, name];
      data = kept(rows, keep);
      const texts = data.map((r) => r[name] || "");
      t.label = { ...l, c: -1, joined: true, name, texts, vals: texts, distinct: new Set(texts.filter(Boolean)).size };
    }
    t.order = orderOf(t.label);
  }

  // ---------- what each column's total is

  // over time: one row for each moment, or one for each of the same few things (stock in two shops)
  const thing = t.label.distinct === t.label.all ? null : out.find((x) => x !== t.label && !x.number && x.all === t.rows && new Set(x.texts.map((v, i) => `${t.label.texts[i]}\u0001${v}`)).size === t.rows && t.rows >= 0.8 * x.distinct * t.label.distinct);
  const once = t.label.distinct === t.label.all || !!thing;
  if (thing) t.each = thing.name;
  const under = [...sums].sort((a, b) => a - b).flatMap((r) => formulas.get(r));
  // marks out of ten, a column for each subject and a row for each pupil: their average, since their sum says nothing
  const tenth = (m) => !m.unit && m.vals.every((v) => v == null || (typeof v === "number" && v >= 0 && v <= 10));
  const marks = !t.label.time && !t.label.number && t.label.distinct === t.label.all && t.measures.length >= 2 && !t.measures.every((m) => isTime(m.head))
    && t.measures.every(tenth) && t.measures.some((m) => m.vals.some((v) => typeof v === "number" && !Number.isInteger(v)));
  const days = out.filter((x) => x.time && x.raw.some((v) => typeof v === "number")), done = days.filter((x) => DONE_ON.test(x.name.trim()));
  const took = (m) => TOOK.test(m.name.trim()) || (IN_DAYS.test(m.name.trim()) && done.some((b) => days.some((a) => {
    const on = m.vals.map((v, i) => [v, a.raw[i], b.raw[i]]).filter((x) => x.every((v) => typeof v === "number"));
    return a !== b && on.length > 2 && on.filter(([v, x, y]) => Math.abs(y - x - v) <= 1).length >= on.length * 0.9;
  })));
  for (const m of t.measures) {
    const says = under.filter((x) => x.c === m.c), kinds = says.map((x) => x.kind), rate = says.find((x) => x.ratio), over = rate?.ratio.map(colAt);
    const each = lines.filter((r) => formulas.get(r).some((x) => x.c === m.c));
    m.worked = each.length >= m.all / 2;
    if (kinds.includes("sum")) m.by = "sum";
    // a rate, worked out under the table as it is in each row
    else if (over?.every((x) => x?.number) && m.worked && each.every((r) => formulas.get(r).every((x) => x.c !== m.c || (x.ratio && x.times === rate.times && x.ratio.every((c, i) => c === over[i].c))))) m.by = [...over.map((x) => x.name), ...(rate.times ? [rate.times] : [])];
    else if (kinds.includes("mean") || m.unit === "%" || averaged(m.name, m.unit) || marks || (m.took = took(m))) m.by = "mean";
    else if (m.things || says.some((x) => x.kind || x.ratio) || isLine(m.name)) m.by = null;       // a highest, say: no total, and nothing called one
    else m.by = !t.label.time || !isLevel(m.name) ? "sum" : once ? "last" : null;
  }
  // a rate that every row works out from the same two columns (profit / revenue), with no formula of its own under it: one
  // sum divided by the other, never the average of the rows. (Not by what each row has of its own: a price, a pack size.)
  const addsUp = (x) => x && x.number && !x.mixed && x.unit !== "%" && (t.measures.includes(x) ? x.by === "sum" : across(x));
  const rates = t.measures.map((m) => {
    if (!m.by || Array.isArray(m.by) || m.by === "last" || under.some((x) => x.c === m.c)) return null;
    const own = lines.flatMap((r, i) => (typeof m.vals[i] === "number" ? [formulas.get(r).find((x) => x.c === m.c)] : []));
    if (own.length < 2 || !own[0]?.ratio || !own.every((x) => x?.ratio?.every((c, i) => c === own[0].ratio[i]) && x.times === own[0].times)) return null;
    const over = own[0].ratio.map(colAt);
    return over.every(addsUp) && !/^(size|grootte|größe)$/.test(wordsOf(over[1].name).at(-1)) ? [...over.map((x) => x.name), ...(own[0].times ? [own[0].times] : [])] : null;
  });
  t.measures.forEach((m, i) => { if (rates[i]) m.by = rates[i]; });

  // Rows worked out from each other (revenue, costs, profit), or of different kinds, have no total: each is a figure.
  const ms = t.measures, periods = ms.length > 1 && ms.every((m) => isTime(m.head));
  if (ms.length && t.label !== ms[0] && (periods || !t.label.time)) {
    const names = data.map((r) => who(r, { cols, words: [t.label.name] }));
    const worked = new Set(leftOvers(data.map((r) => ms.map((m) => r[m.name])), names));
    lines.forEach((r, i) => { if (!sums.has(r) && formulas.get(r).some((x) => ms.some((m) => m.c === x.c) && (periods ? x.own : x.apart))) worked.add(i); });
    // a row named as what is left over (profit) that is one row less another, with the rows it was told from taken for
    // totals by their numbers (revenue = costs + profit): rows worked out from each other, all of them
    if (!every && t.total && !worked.size) {
      const all = rows.map((r) => who(r, { cols, words: [t.label.name] }));
      if (leftOvers(rows.map((r) => ms.map((m) => r[m.name])), all).some((r) => LEFT_OVER.test(all[r]))) return tableOf(engine, S, sid, g, B, true);
    }
    if (worked.size || ms.some((m) => m.things)) {
      if (!every && t.total) return tableOf(engine, S, sid, g, B, true);
      const own = t.label.texts, one = t.rows <= MAX_LINES && new Set(own).size === own.length && own.every(Boolean);
      for (const m of ms) m.by = null;
      if (one) {
        const last = [...worked].sort((a, b) => a - b).slice(1 - MAX_FIGURES), pick = new Set([0, ...last]);
        for (let i = 0; i < t.rows && pick.size < MAX_FIGURES; i++) pick.add(i);
        t.lines = [...pick].sort((a, b) => a - b).map((i) => ({ name: own[i], i }));
        t.periods = periods;
      }
    }
  }

  // words that come back row after row: to choose by, and to colour a chart by
  t.groups = out.filter((c) => c !== t.label && !c.number && !c.time && !clocks.has(c.c) && c.distinct >= 2 && c.distinct <= 12 && c.all >= t.rows * 0.8 && t.rows >= c.distinct * 2 && Math.max(...c.texts.map((x) => x.length)) <= 40);
  if (!t.label.time && !t.label.number && t.label.distinct >= 2 && t.label.distinct <= 12 && t.rows >= t.label.distinct * 2) t.groups.unshift(t.label);
  t.repeats = t.label.distinct < t.label.all || t.rows - t.label.all > 1;
  // the fewest columns, from the left, that tell every row from every other
  const tells = (pick) => new Set(data.map((_, i) => pick.map((c) => c.vals[i] ?? "").join("\u0001"))).size === t.rows;
  const named = out.filter((c) => !/,/.test(c.name) && c.name === c.name.trim());
  t.key = named.map((c) => [c]).find(tells) || named.flatMap((a, i) => named.slice(i + 1).map((b) => [a, b])).find(tells) || null;
  return t;
}

// How the page reads when a label is (see when()): its own words, or, for a date the sheet shows in a way that can be read
// two ways, the reading that gives the sheet's date. null: it can't tell, and the rows stay as they come.
// The column of a list of members that says who has left, for here() on the page: {field, by: "left" | "active" | "word"}.
function goneIn(t, said) {
  if (!BELONG.test([said, ...t.cols.map((c) => c.name)].join(" | "))) return null;
  const all = t.cols.filter((c) => c.c >= 0), filled = (c) => c.texts.map((v) => String(v ?? "").trim()).filter(Boolean), marks = (c) => filled(c).every((v) => YES.test(v) || NO.test(v) || /^[x✓✔]$/i.test(v));
  // a row is a person when nobody is on the list twice. Where somebody is, or the rows are bookings or orders, "Cancelled"
  // and an end date are the booking's; "Left" is a person's until half the list is the same few people (their payments)
  const people = all.filter((c) => PERSON.test(c.name) && filled(c).length && !marks(c)), names = people.length ? people[0].vals.map((_, i) => people.map((c) => String(c.vals[i] ?? "").trim().toLowerCase()).join("\u0001")).filter((x) => /[^\u0001]/.test(x)) : [];
  const each = names.length ? new Set(names).size / names.length : 1, things = each < 1 || all.some((c) => DEAL.test(c.name));
  if (each < 0.8) return null;
  const of = (by, test) => { const c = all.find((x) => test(x) && !(things && (by === "left" ? ITS_END.test(x.name.trim()) : by === "word" && filled(x).some((v) => ITS_END.test(v))))); return c ? { field: c.name, by } : null; };
  // (a column called Member may hold their names: only one with a few words that come back says how somebody stands)
  const word = (c) => { const w = c.number || c.time ? [] : filled(c); return w.length > 0 && w.some((v) => !GONE.test(v)) && c.distinct <= 8 && !w.some((v) => /^(right|rechts|droite)$/i.test(v)); };
  return of("left", (c) => LEFT_IN.test(c.name.trim()) && filled(c).length && (c.time || (!c.number && marks(c))))
    || of("active", (c) => STILL_IN.test(c.name.trim()) && !c.number && filled(c).length && filled(c).every((v) => YES.test(v) || NO.test(v)))
    || of("word", (c) => word(c) && filled(c).some((v) => GONE.test(v)))
    || of("word", (c) => word(c) && c !== t.label && STANDING.test(c.name) && (!PERSON.test(c.name) || c.distinct * 2 <= c.all));
}
// The status column with orders that were refunded or cancelled among the others, where a sum of money leads and they
// are in it: {field, by: "back"}, for here() too. They count as the sheet has them; a click leaves them out.
function backIn(t, led) {
  if (!led || led.by !== "sum" || !(led.money || MONEY.test(led.name) || /[$€£¥]/.test(led.unit || ""))) return null;
  const hit = (c) => c.texts.map((v, i) => (BACK.test(String(v ?? "").trim()) ? i : -1)).filter((i) => i >= 0);
  const c = t.cols.find((x) => x.c >= 0 && !x.number && !x.time && x.distinct >= 2 && x.distinct <= 8 && hit(x).length && hit(x).length * 2 < x.all && hit(x).reduce((n, i) => n + (typeof led.vals[i] === "number" ? led.vals[i] : 0), 0) > 0);
  return c ? { field: c.name, by: "back" } : null;
}
// What a word of a status says of the rows, as a sentence goes on: {one, many} ("is open", "are still to ship"). A no
// under Paid: haven't paid (people), aren't paid yet (things), and which column says so. Null: the word as it stands.
const STATE = /^(open|overdue|late|too late|delayed|behind|pending|due|unpaid|not paid|missing|blocked|at risk|urgent|waiting( \p{L}+)*|on hold|out of stock)$/iu;
const DID = /^(paid|signed|returned|confirmed|answered|replied|registered|voted|booked|checked in|picked up|collected|shipped|delivered|sent|done|approved|invoiced|packed|finished|completed|closed|checked)(?!\p{L})/iu;
function sayOf(word, under, people) {
  const w = word.trim().toLowerCase();
  if (under) {
    const did = DID.exec(under.trim())?.[1].toLowerCase(), more = did && did.length < under.trim().length ? ` (“${under.trim()}” says ${word})` : "";
    return !did ? null : people && !/^(shipped|delivered|sent|done|approved|invoiced|packed|finished|completed|closed|checked)$/.test(did) ? { one: `hasn't ${did}${more}`, many: `haven't ${did}${more}` } : { one: `isn't ${did} yet${more}`, many: `aren't ${did} yet${more}` };
  }
  if (STATE.test(w)) return { one: `is ${w}`, many: `are ${w}` };
  return /^to (be )?\p{L}+$/u.test(w) ? { one: `is still ${w}`, many: `are still ${w}` } : null;
}
function orderOf(l) {
  const days = l.joined ? [] : l.texts.map((x, i) => [x, l.raw[i], l.shows[i]?.fmt]).filter(([x, v, fmt]) => x && typeof v === "number" && isDateFormat(fmt));
  if (!days.length) return "read";
  const right = (how) => days.every(([x, v]) => {
    const a = when(x, how), d = fromSerial(v);
    return a && (a.y == null || a.y === d.y) && (a.of === 372 ? a.n === (d.m - 1) * 31 + d.d || a.n === (d.m - 1) * 31 : a.of === 12 ? a.n === d.m - 1 : true);
  });
  return ["read", "dmy", "mdy", "yy", "md"].find(right) || (days.length === l.all && days.every(([, v], i) => !i || v < days[i - 1][1]) ? "back" : null);
}

// Marks a survey asked for (one to five, one to ten): averaged, and what the page is about. [their columns] or null
function askedIn(t, said) {
  if (t.rows < 5 || !ASKED.test([said, ...t.cols.map((c) => c.name)].join(" | "))) return null;
  const on = t.measures.filter((m) => !m.worked && !m.unit && !any(wordsOf(m.name), NO_MONEY) && m.vals.every((v) => v == null || (typeof v === "number" && v >= 0 && v <= 10 && Number.isInteger(v * 2))) && m.vals.some((v) => v > 1));
  for (const m of on) m.by = "mean";
  return on.length ? on : null;
}
// What the rows are called, when each is one of something: by the column that names them (Ticket, Order no) or by the
// page's title (Rowing club members). {name: "Tickets", more: "tickets"} or null
// the mark for the whole, of a few
const overallOf = (ms) => Math.max(0, ms.findIndex((m) => /(?<!\p{L})(overall|general|in general|total|whole|algemeen|algeheel|totaal|gesamt|insgesamt|global)(?!\p{L})/iu.test(m.name)));
const PIECE = /\b(price|prijs|preis|stukprijs|stückpreis|unit (price|cost))\b/i;
const WHOLE_NAME = /^(total|totaal|gesamt|sum|som|summe)$/i;
const THINGS = /^(ticket|order|invoice|booking|reservation|member|customer|client|guest|patient|case|issue|bug|task|project|call|visit|lead|candidate|applicant|employee|volunteer|student|pupil|player|participant|respondent|answer|complaint|request|claim|delivery|shipment|contract|donation|donor)s?$/i;
function thingsOf(t, said) {
  const own = t.cols.find((c) => !c.time && c.c >= 0 && c.all === t.rows && c.distinct >= 0.9 * c.all && THINGS.test(wordsOf(c.name)[0] || "")), w = own ? wordsOf(own.name)[0] : said.flatMap(wordsOf).findLast((x) => THINGS.test(x) && x.endsWith("s"));
  if (!w) return null;
  const more = w.endsWith("s") ? w : w.endsWith("y") ? `${w.slice(0, -1)}ies` : `${w}s`;
  let name = more[0].toUpperCase() + more.slice(1); while (t.columns.includes(name)) name += "_";
  return { name, more };
}
// Months (or weeks, or quarters) side by side as columns, a row for each category, and maybe what was planned beside
// them: {cols, word, plan, each: the plan is for one of them}. They are read as one row a month.
const A_MONTH = /[\s,(/]*(per|a|each|p\.?|pro|\/)?\s*(month|week|quarter|year|maand|kwartaal|jaar|monat|woche|quartal|jahr|monthly|weekly|maandelijks|monatlich)\)?$/iu;
function acrossIn(t) {
  if (t.lines || t.label.time || t.label.number || t.repeats || t.rows < 3) return null;
  const cols = t.measures.filter((m) => isTime(m.head)), rest = t.measures.filter((m) => !isTime(m.head)), plan = rest[0];
  if (cols.length < 4 || cols.some((m) => m.by !== "sum" || m.unit !== cols[0].unit) || rest.length > 1 || (plan && ((plan.by !== "sum" && !(plan.by === "mean" && A_MONTH.test(plan.name))) || plan.unit !== cols[0].unit || !any(wordsOf(plan.name), PLAN)))) return null;
  const total = (m) => m.vals.reduce((n, v) => n + (typeof v === "number" ? v : 0), 0), there = cols.filter((m) => total(m) !== 0), mean = there.reduce((n, m) => n + total(m), 0) / (there.length || 1), word = cols.every((m) => MONTHS.some((x) => new RegExp(`^(?:${x})\\b`, "i").test(m.head.trim()))) ? "Month" : cols.every((m) => /^(q|kw|qtr|quarter)/i.test(m.head.trim())) ? "Quarter" : cols.every((m) => /^(w|wk|week)/i.test(m.head.trim())) ? "Week" : cols.every((m) => /^(19|20)\d\d$/.test(m.head.trim())) ? "Year" : "Period";
  if (plan && !there.length) return null;
  if (plan) plan.by = "sum";      // ("Budget per month" is what each row may cost in one: together what all of them may)
  // (each: how it reads now. The page reads it again from the months there are by then: forOne())
  return { cols, word, unit: cols[0].unit, places: Math.max(...cols.map((m) => m.places)), big: Math.abs(mean) >= 1000, ...(plan ? { plan, each: Math.abs(total(plan)) < 2.5 * Math.abs(mean), planned: plan.name.replace(A_MONTH, "").trim() || plan.name } : {}) };
}
// How many months a table's dates fall in, when its rows are days that are no periods of their own: dates the sheet shows
// as dates, a step between them that changes (not every day, every weekday or every week), in two months or more. Every
// day too, when many days have several rows each (two years of orders): nobody reads 700 bars. Else 0.
function monthsOf(t) {
  const l = t.label;
  if (!l.time || l.joined || !["read", "dmy", "mdy", "yy", "md"].includes(t.order)) return 0;
  const days = l.raw.filter((v, i) => typeof v === "number" && l.vals[i] != null && isDateFormat(l.shows[i]?.fmt)).map(Math.floor);
  if (days.length < 6 || days.length < l.all * 0.8) return 0;
  const s = [...new Set(days)].sort((a, b) => a - b), steps = new Set(s.slice(1).map((v, i) => v - s[i]));
  if ((steps.size <= 1 || [...steps].every((x) => x === 1 || x === 3)) && !(s.length > 62 && days.length > s.length * 1.5)) return 0;
  const months = new Set(days.map((v) => { const d = fromSerial(v); return d.y * 12 + d.m; })).size;
  return months >= 2 ? months : 0;
}
// Whether a list has a day on nearly every row, so that a chart of it may go over to months later: a list with one month in
// it now, whose page is looked at again in spring.
function hasDays(t) {
  const l = t.label;
  if (!l.time || l.joined || l.say || t.asked || t.across || t.since || !["read", "dmy", "mdy", "yy", "md"].includes(t.order)) return false;
  const days = l.raw.filter((v, i) => typeof v === "number" && l.vals[i] != null && isDateFormat(l.shows[i]?.fmt) && v % 1 === 0);
  return days.length > 1 && days.length >= l.all * 0.8;
}
// How many days the times of a list fall on (orders by the minute, all in one month), when a day has several. Not
// readings made every so many minutes: those are drawn one by one. Else 0.
function daysOf(t) {
  const l = t.label;
  if (!l.time || l.joined || !["read", "dmy", "mdy", "yy", "md"].includes(t.order)) return 0;
  const at = l.raw.filter((v, i) => typeof v === "number" && l.vals[i] != null && isDateFormat(l.shows[i]?.fmt)).sort((a, b) => a - b), days = new Set(at.map(Math.floor)).size;
  if (at.length < 6 || at.length < l.all * 0.8 || at.filter((v) => v % 1).length * 2 < at.length || days < 2 || days === at.length) return 0;
  return new Set(at.slice(1).map((v, i) => Math.round((v - at[i]) * 1440))).size > 2 ? days : 0;
}

// ---------- the page

const field = (c) => ({ field: c.name, ...(c.unit ? { unit: c.unit } : {}), ...(c.places ? { places: c.places } : {}), ...(c.plain ? { plain: true } : {}), ...(c.signs ? { signs: c.signs } : {}) });
// Where it is read at a glance: an amount in the thousands without its cents, an average of whole numbers with one place.
const glance = (m) => {
  const vs = (m.vals || []).filter((v) => typeof v === "number"), sum = Math.abs(vs.reduce((n, v) => n + v, 0));
  return { ...field(m), ...(m.unit === "%" ? {} : m.by === "sum" && m.places === 2 && sum >= 1000 ? { digits: 0 } : m.by === "mean" && !m.places && vs.length && vs.every(Number.isInteger) && sum / vs.length >= 1 ? { digits: 1 } : {}) };
};
const adds = (by) => by === "sum" || by === "last";      // of two regions together, what both have
const MONTH_END = "Each month as it was on its last day in the sheet.";
const CALLED = { sum: "total", mean: "average", last: "latest" };
// (a column that is called Total or Average score already says it)
const SAID = { sum: /(^|\s)(totals?|sum|totaal|gesamt|summe|totale?)$/i, mean: /(^|\s)(averages?|avg|mean|gemiddelde?|durchschnitt|moyenne)(\s|$)/i };
const calledBy = (f) => (SAID[f.by]?.test(f.name) ? f.name : `${f.name}, ${CALLED[f.by] || "overall"}`);

// The figure a person leads with: a total over an average or a latest, money over a quantity or a percentage.
// leadOf: which figure the headline leads with (viewer/sheet-lead.js)
export { leadOf };

// Where a table's rows are read from. A table of the sheet by its id, which follows when rows and columns come and go; the
// sheet's other blocks by the names of their columns (lib/sheet-place.mjs), since making tables or names in the sheet would
// change what somebody else works in. Rows added under it come along: to the end of the sheet when nothing else was in the
// way, else up to the first empty row (past one between groups of the same rows). Total rows are in it: the page leaves
// them out.
function placeOf(engine, t) {
  const used = engine.bounds(t.sid), full = (r) => { for (let c = t.g.c1; c <= t.g.c2; c++) { const v = engine.value(t.sid, r, c); if (v != null && v !== "") return true; } return false; };
  let next = t.bottom + 1; while (next < used.rows && !full(next)) next++;
  const end = next >= used.rows, free = end || next > t.bottom + 1, columns = t.columns;
  const until = t.gaps ? "gaps" : "gap";
  if (t.table) return { free, range: t.table, columns, ...(free ? { until } : {}) };
  return end ? { free, range: rangeText({ ...t.g, r2: LAST_ROW }), columns } : { free, range: rangeText({ ...t.g, r2: t.bottom }), columns, until };
}

export function dashOf(of) { return inBook(of.model.book, () => makeDash(of)); }
// taken: ids of sources the dashboard has already
function makeDash({ id, title, model, engine, today = "", taken = [] }) {
  const ids = new Set(taken), datasets = {}, files = [], left = [], tables = [], loose = [];
  const shown = model.book.sheets.filter((s) => !s.hidden);
  for (const s of model.book.sheets) if (s.hidden) left.push(`the hidden tab “${s.name}”`);
  const idOf = (name) => {
    const base = String(name).normalize("NFKD").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 40) || "rows";
    let k = base; for (let n = 2; datasets[k] || ids.has(k) || /^(figures|lede)$/.test(k); n++) k = `${base}_${n}`;
    return k;
  };
  let heading = null;
  for (const s of shown) {
    const S = model.sheets[s.id];
    if (!S) continue;
    const B = blocksOf(engine, S, s.id), mine = [];
    // groups of the same rows under a table, an empty row between each (a blank line between regions): the table's own
    // a table's title lines, as sort, Make table and the import read them (viewer/sheet-lines.js): {g without them, over}
    const peel = (g0, named) => {
      const g = { ...g0 }, over = [], titles = named ? [] : linesOf(S, g, (r, c) => engine.value(s.id, r, c), true).titles;
      while (!named && g.r2 - g.r1 >= 3 && titles.includes(g.r1) && B.filled(g, g.r1) === 1 && B.filled(g, g.r1 + 1) <= g.c2 - g.c1 + 1) {
        let c = g.c1; while (!B.has(g.r1, c)) c++;
        if (typeof engine.value(s.id, g.r1, c) !== "string") break;
        over.push(engine.show(s.id, g.r1, c).text.trim()); g.r1++;
        while (g.c1 < g.c2 && ![...Array(g.r2 - g.r1 + 1)].some((_, i) => B.has(g.r1 + i, g.c1))) g.c1++;
      }
      return { g, over };
    };
    for (const o of B.out) {
      // a title right over the table is no row of it, here as below
      const t = o.named || o.gone || o.header === false ? null : peel(o.g, o.named).g;
      // (or a header with only its grand total under it, an empty row, then the groups it adds up)
      const sums = (r) => { for (let c = t.c1; c <= t.c2; c++) { const v = engine.value(s.id, r, c); if (typeof v === "string" && (TOTAL.test(v) || ALL.test(v.trim()))) return true; } return false; };
      const head = t && t.r2 > t.r1 && t.r2 - t.r1 <= 2 && [...Array(t.r2 - t.r1)].every((_, i) => sums(t.r1 + 1 + i));
      if (!t || (!head && !readsAsTable(engine, s.id, t, B))) continue;
      for (let e; (e = goesOn(engine, s.id, { ...o.g, r1: t.r1 }, o.g.r2 + 1, { again: !!o.gaps })) >= 0;) {
        const there = B.out.filter((p) => p !== o && !p.gone && p.g.r1 <= e && p.g.r2 > o.g.r2 && p.g.c2 >= o.g.c1 && p.g.c1 <= o.g.c2);
        if (there.some((p) => p.named || p.g.r1 <= o.g.r2 + 1 || p.g.r2 > e || p.g.c1 < o.g.c1 || p.g.c2 > o.g.c2)) break;
        for (const p of there) p.gone = true;
        o.g = { ...o.g, r2: e }; o.gaps = true;
      }
    }
    for (const { g: g0, name, named, table, header, gaps, stops } of B.out.filter((o) => !o.gone)) {
      // a line or two of words over a table: its name
      const { g, over } = peel(g0, named);
      if (header !== false && readsAsTable(engine, s.id, g, B)) mine.push({ ...tableOf(engine, S, s.id, g, B), B, sid: s.id, sheet: s, name: name || null, table, over, gaps, stops });
      else {
        const one = g0.r1 === g0.r2 && B.filled(g0, g0.r1) === 1;
        loose.push({ g: g0, sid: s.id, sheet: s, B, words: one ? engine.show(s.id, g0.r1, g0.c1).text.trim() : null, number: one && typeof engine.value(s.id, g0.r1, g0.c1) === "number", two: one ? null : twoRows(engine, s.id, g0) });
      }
    }
    // a name with a line or two under it at the top of the sheet, then an empty row and the first table
    const top = loose.findIndex((l) => l.sid === s.id && l.g.r1 <= 1 && l.g.r2 <= 4 && l.g.c1 === l.g.c2 && mine[0] && !mine[0].over.length && l.g.r2 < mine[0].g.r1);
    if (top >= 0) {
      const l = loose[top], lines = [];
      for (let r = l.g.r1; r <= l.g.r2; r++) { const v = engine.value(s.id, r, l.g.c1); lines.push(typeof v === "string" ? v.trim() : null); }
      if (lines.every(Boolean) && lines[0].length <= 80) { loose.splice(top, 1); mine[0].over = lines; }
    }
    // a word on its own just over a table, a row between them
    for (const t of mine) {
      if (t.over.length) continue;
      const i = loose.findIndex((l) => l.sid === s.id && l.words && !l.number && l.words.length <= 80 && l.g.r2 < t.g.r1 && t.g.r1 - l.g.r2 <= 3 && l.g.c1 >= t.g.c1 - 1 && l.g.c1 <= t.g.c2);
      if (i >= 0) t.over = [loose.splice(i, 1)[0].words];
    }
    for (const t of mine) {
      // the words at the top of the first sheet are the page's own title
      if (t.over.length && heading == null && !tables.length && t === mine[0] && (t.over.length > 1 || (mine.length === 1 && shown.length === 1))) heading = t.over[0];
      t.name ||= (t.over[0] !== heading && t.over[0]) || (shown.length > 1 && mine.length === 1 && !/^sheet ?\d*$/i.test(s.name) ? s.name : null);
      t.note = t.over.slice(1).join(" ");
      // a table a person made, with more of the same rows under it past an empty row: say what it counts
      // said live: once the table takes in more rows than it had, only that it counts the table as it is now
      if (t.stops) { const [a, b] = t.stops.after.map((r) => r + 1), at = parseRange(model.sheets[s.id].tables.find((x) => x.id === t.table).range); t.part = { now: `Counts the table ${rangeText(at)} on “${s.name}”; ${a === b ? `row ${a}` : `rows ${a} to ${b}`} under it, ${t.stops.next ? "with the same columns," : "past an empty row,"} ${a === b ? "is" : "are"} not in it.`, grown: `Counts the table on “${s.name}”, as far as it goes now.`, rows: at.r2 - at.r1 }; }
      tables.push(t);
    }
    if ((S.cf || []).length) left.push(`the colour rules on “${s.name}”`);
    for (const t of mine) for (const n of t.hidden) left.push(`the hidden column “${n}” on “${s.name}”`);
    // numbers kept as text that can be read two ways (1,500 where the column has both 1,5 and 2.5): left as text
    for (const t of mine) for (const [n, l] of t.twoWays || []) left.push(`${l.length === 1 ? "a number" : `${l.length} numbers`} in “${n}” on “${s.name}” that can be read two ways (“${l[0]}”: a thousand and more, or one and a bit), kept as text`);
    // rows hidden by hand or by a filter are counted all the same: said on top of the table's part, where its numbers are
    const sieved = filteredRows(S, s.id, engine.show);
    for (const t of mine) {
      const kinds = (x) => list(x.mixed.length > 5 ? [...x.mixed.slice(0, 4), `${x.mixed.length - 4} more`] : x.mixed), mixed = t.cols.filter((x) => x.mixed);
      t.apart = [...new Set(mixed.map(kinds))].map((k) => { const xs = mixed.filter((x) => kinds(x) === k); return `${list(xs.map((x) => `“${x.name}”`))} ${xs.length === 1 ? "is" : "are"} in ${k}, so ${xs.length === 1 ? "it has" : "they have"} no total here.`; }).concat(t.hours.length ? `${list(t.hours.map((x) => `“${x}”`))} ${t.hours.length === 1 ? "is" : "are"} counted in hours: 7:30 in the sheet is 7.5 here.` : []).join(" ");
      t.note = [t.note, t.apart].filter(Boolean).join(" ");
      const inside = (r) => r > t.g.r1 && r <= t.g.r2, rows = []; for (let r = t.g.r1 + 1; r <= t.g.r2; r++) rows.push(r);
      const away = rows.filter((r) => S.rows?.[String(r + 1)]?.hidden && S.rows[String(r + 1)].hidden !== "filter" && !sieved.has(r)).length, sift = [...sieved].filter(inside).length;
      const n = (k, one, more) => `${k.toLocaleString(writesIn(engine.locale))} ${k === 1 ? one : more}`;
      if (sift) t.note = [t.note, `The filter on “${s.name}” hides ${n(sift, "row", "rows")} of these; the dashboard counts every row, also ${sift === 1 ? "that one" : "those"}.`].filter(Boolean).join(" ");
      if (away) t.note = [t.note, `${n(away, "row is", "rows are")} hidden on “${s.name}”; the dashboard shows and counts ${away === 1 ? "it" : "them"}.`].filter(Boolean).join(" ");
    }
  }

  // a block that another one on its tab is made from (a bank export in H:P that A:D read with formulas): the one made
  // from it is shown, it is said to stay out
  // (a few figures of a list are neither: the list leads, they stand below as they are in the sheet)
  for (const t of [...tables]) if (tables.length > 1 && figuresOf(model.sheets[t.sid], t, tables)) { tables.splice(tables.indexOf(t), 1); loose.push({ g: t.g, sid: t.sid, sheet: t.sheet, B: t.B, words: null, number: false, two: null }); }
  const sources = [];
  for (const t of [...tables]) {
    const from = tables.find((u) => u !== t && u.sid === t.sid && madeFrom(model.sheets[u.sid], u.g, t.g));
    if (from) { tables.splice(tables.indexOf(t), 1); sources.push(`${rangeText(t.g)} on “${t.sheet.name}”`); }
  }
  if (sources.length) left.push(`${sources.length === 1 ? "the table" : `${sources.length} tables`} that the table beside ${sources.length === 1 ? "it is" : "each is"} made from with formulas (${sources.length <= 3 ? list(sources) : `${sources.slice(0, 2).join(", ")} and ${sources.length - 2} more`})`);
  // ---------- datasets
  for (const t of tables) {
    t.title = t.name || (t.measures.length ? `${list(t.measures.slice(0, 2).map((m) => m.name))} by ${t.label.name}` : (t.cols.find((c) => !c.number && !c.time) || t.cols[0]).name);
    t.id = idOf(t.name || (shown.length > 1 ? t.sheet.name : title));
    const { free, ...place } = placeOf(engine, t);
    datasets[t.id] = { title: t.name || t.title, description: `From the tab “${t.sheet.name}”, ${rangeText({ ...t.g, r2: t.bottom })}.${free ? " Rows added below come along." : ""}${t.total ? " The totals in it are worked out here." : ""}`, source: { kind: "sheet", artifact: id, sheet: t.sid, ...place } };
  }
  // the same table on three tabs and more (a month a tab, the same columns): one table of all of them, one under the
  // other, where they were; the tabs' own datasets are what it reads
  const sig = (t) => t.cols.map((c) => `${c.name}:${c.number ? "n" : c.time ? "t" : "w"}`).join("|");
  for (const t of [...tables]) {
    // (a tab with a column more at the end, a Note in March, goes along)
    const same = tables.filter((u) => sig(u) === sig(t) || sig(u).startsWith(`${sig(t)}|`));
    if (!tables.includes(t) || same.length < 3 || new Set(same.map((u) => u.sid)).size < same.length) continue;
    const first = same[0].sheet.name, last = same.at(-1).sheet.name, name = `${first} to ${last}`;
    // its label's values are all of theirs (a date a row: so many months, not January's alone)
    const L = same[0].label, cat = (k) => same.flatMap((u) => (u.label?.c === L.c && Array.isArray(u.label?.[k]) ? u.label[k] : []));
    const label = L ? { ...L, raw: cat("raw"), vals: cat("vals"), shows: cat("shows"), texts: cat("texts"), all: same.reduce((n, u) => n + (u.label?.all || 0), 0), distinct: new Set(cat("raw").map(String)).size } : L;
    const all = { ...same[0], label, name, title: name, id: idOf(name), stackOf: same, over: [], part: null, stops: null, table: null, rows: same.reduce((n, u) => n + u.rows, 0), note: [`The ${same.length} tabs ${first} to ${last}, one under the other.`, same[0].apart].filter(Boolean).join(" ") };
    tables.splice(tables.indexOf(same[0]), 1, all);
    for (const u of same.slice(1)) tables.splice(tables.indexOf(u), 1);
  }
  const main = [...tables].sort((a, b) => (b.measures.length > 0) - (a.measures.length > 0) || b.rows - a.rows)[0] || null;
  for (const t of tables) {
    const said = [t.name, t.sheet.name, title].filter(Boolean);
    t.asked = askedIn(t, said.join(" | "));
    t.across = acrossIn(t);
    t.things = t.asked ? { name: "Answers", more: "answers" } : thingsOf(t, said);
  }

  // ---------- filters: up to two columns of words that repeat, on every table that has them
  const params = {}, filters = [];
  for (const c of main ? main.groups.slice(0, 2) : []) {
    const name = `pick${filters.length + 1}`;
    params[name] = "";
    filters.push({ name, field: c.name, of: main });
  }
  const calcs = [], draws = [];
  // one calc of the page: its id, or the one it gets when a source has that name
  const calc = (want, inputs, title, description, fn) => {
    let k = want; while (datasets[k] || ids.has(k)) k += "_";
    ids.add(k);
    calcs.push(`dash.calc(${js(k)}, {inputs: ${js(inputs)}, title: ${js(title)}, description: ${js(description)},\n  fn: ${fn}});`);
    return k;
  };
  for (const t of tables) t.rowsOf = t.stackOf
    ? calc(`${t.id}_rows`, t.stackOf.map((u) => u.id), t.title, "The rows of the tables on those tabs, one under the other, without the ones that add others up.", `(...tabs) => { const K = ${js(t.stackOf.map((u) => u.keep))}, out = Object.assign([], { left: [], doubt: [], unsure: [] }); out.text = []; out.tabOf = []; tabs.forEach((rows, i) => { const k = kept(rows, { ...K[i], other: dash.params().other || [] }); out.text.push(...(k.text || []).map((x) => ({ ...x, i: x.i + out.length, tab: i }))); out.push(...k); k.forEach(() => out.tabOf.push(i)); out.left.push(...(k.left || [])); out.doubt.push(...(k.doubt || [])); }); return out; }`)
    : calc(`${t.id}_rows`, [t.id], t.title, "The rows of the table in the sheet, without the ones that add others up.", `(rows) => kept(rows, { ...${js(t.keep)}, other: dash.params().other || [] })`);
  const noted = [];
  // which rows it counted, and which it left out as totals or isn't sure of, said under the headline
  // and the amounts it can't count (text) or nets (one the other way in its category), each with a link to the sheet
  if (main) {
    // columns of categories: words that repeat, over all the tabs of a stack
    const words = (c) => (main.stackOf || [main]).flatMap((u) => u.cols.find((x) => x.name === c.name)?.texts || []).filter((x) => x != null && String(x).trim() !== "");
    const by = main.cols.filter((c) => !c.number && !c.time && c.c >= 0).map((c) => { const w = words(c); return { name: c.name, k: new Set(w.map(String)).size, n: w.length }; }).filter((c) => c.k >= 2 && c.k <= 40 && c.k * 2 <= c.n).sort((a, b) => a.k - b.k).map((c) => c.name).slice(0, 2);
    const fields = main.measures.map((m) => m.name);
    // a column that names each row (an invoice number): the same row twice is said
    const names = main.cols.find((c) => !c.time && c.c >= 0 && c.all === main.rows && c.all > 4 && c.distinct >= 0.9 * c.all && (isId(c.name) || /\b(invoice|order|booking|receipt|ticket|factuur|bon|bestelling|rechnung)\b/i.test(c.name)));
    const mix = main.cols.find((x) => x.coins && x.number && x.mixed.length <= MAX_FIGURES);
    const where = { sheet: id, tabs: (main.stackOf || [main]).map((u) => u.sid), by, fields, ...(main.coin && fields.length ? { coin: main.coin, first: main.coinIs, amount: main.cols.find((c) => c.money).name } : {}), ...(mix && !main.measures.some((m) => m.by) ? { coin: mix.coins, coins: mix.mixed, amount: mix.name } : {}), ...(names ? { names: names.name } : {}) };
    // columns in one money by the sign in their cells, for one that turns up later
    const units = Object.fromEntries(main.measures.filter((m) => m.unit && m.unit !== "%" && !(main.coin && m.money)).map((m) => [m.name, m.unit]));
    if (Object.keys(units).length) Object.assign(where, { units, from: (main.stackOf || [main]).map((u) => u.id) });
    noted.push(where);
  }
  // the rows someone asked to read the other way (countedNote())
  const leads = (t) => { const ms = t.measures.filter((m) => m.by); return ms.length ? ms[leadOf(ms)] : null; };
  if (tables.length) params.other = [];
  for (const t of tables) {
    const mine = filters.filter((f) => t.cols.some((c) => c.name === f.field && !c.number));
    t.src = t.rowsOf;
    if (mine.length) t.src = calc(`${t.id}_shown`, [t.rowsOf], `${t.title}, as filtered`, "The rows the filters at the top let through.", `(rows) => picked(rows, ${js(Object.fromEntries(mine.map((f) => [f.name, f.field])))})`);
    // (who has left isn't counted, and is said with the click that counts them: countedNote())
    t.gone = goneIn(t, [t.name, t.sheet.name, title].filter(Boolean).join(" | "));
    if (t.gone) {
      params.gone = "";
      t.gone.how = orderOf(t.cols.find((c) => c.name === t.gone.field));
      t.rowsSrc = t.src;
      t.src = t.hereSrc = calc(`${t.id}_here`, [t.src], `${t.title}, without who has left`, `The rows, without those “${t.gone.field}” says have left, unless they are asked for.`, `(rows) => here(rows, ${js(t.gone)})`);
    }
    // (what was refunded or cancelled counts as in the sheet, and is said with the click that leaves it out)
    else if (t === main && !t.coin && !t.across && (t.back = backIn(t, leads(t)))) {
      params.gone = "";
      t.rowsSrc = t.src;
      t.src = t.hereSrc = calc(`${t.id}_here`, [t.src], `${t.title}, as counted`, `The rows; without those “${t.back.field}” says were refunded or cancelled, when that is asked for.`, `(rows) => here(rows, ${js(t.back)})`);
    }
    // (the amounts of one money; one that turns up later beside it is added up by itself)
    if (t.coin) {
      t.rowsSrc ||= t.src; t.inCoin = `${js(t.coin)}, ${js(t.coinIs)}, ${js(t.cols.filter((c) => c.money).map((c) => c.name))}`;
      t.src = calc(`${t.id}_in_${idOf(t.coinIs)}`, [t.src], `${t.title}, in ${t.coinIs}`, `Each row, with its amounts when they are in ${t.coinIs}. Another ${t.coin} that turns up later has a total of its own.`, `(rows) => inCoin(rows, ${t.inCoin})`);
    }
  }

  if (main) draws.push(`dash.draw("counted", (el) => countedNote(el, ${js(main.rowsOf)}, ${js({ ...noted[0], ...(main.gone ? { gone: main.gone } : {}), ...(main.back ? { back: { ...main.back, of: glance(leads(main)) } } : {}) })}));`);

  // A status column with a word that asks for something, or a column of yes and no for what is to be done (paid, signed):
  // {col, word}. The page starts with how many say it, and which.
  const actOf = (m) => {
    const cols = m.cols.filter((c) => !c.number && c !== m.label && c.all >= m.rows * 0.5 && c.distinct >= 2 && c.distinct <= 6), texts = (c) => c.texts.map((t) => String(t ?? "").trim());
    const asks = cols.filter((c) => texts(c).some((t) => ACT.test(t)) && texts(c).some((t) => t && !ACT.test(t))), c = asks.find((x) => /status|state|stage|order|due|stock|paid|late|done|open/i.test(x.name)) || asks[0];
    if (c) return { col: c, word: texts(c).find((t) => ACT.test(t)) };
    const no = cols.find((x) => x.distinct === 2 && TO_DO.test(x.name) && texts(x).filter(Boolean).every((t) => YES.test(t) || NO.test(t)));
    return no ? { col: no, word: texts(no).find((t) => t && NO.test(t)), under: no.name } : null;
  };
  const act = main ? actOf(main) : null;
  // words to compare by: not the ones that say what is done or not
  // (an evening of the week a member comes is a word like others: the list isn't one over time)
  // (each region with one person selling there: by person is the same bars again under other names)
  const alike = (a, b) => {
    const to = new Map(), key = (c, i) => String(c.texts[i] ?? "").trim().toLowerCase();
    for (let i = 0; i < Math.max(a.texts.length, b.texts.length); i++) { const x = key(a, i), y = key(b, i); if (to.has(x) && to.get(x) !== y) return false; to.set(x, y); }
    return new Set(to.values()).size === to.size;
  };
  const kinds = (t) => [...t.groups, ...(t.since ? t.cols.filter((c) => c.time && c !== t.label && !c.number && c.distinct >= 2 && c.distinct <= 7 && c.all >= t.rows * 0.8 && !c.raw.some((v) => typeof v === "number")) : [])].filter((c) => c !== t.label && !(t === main && c === act?.col) && c.name !== t.gone?.field && !(c.distinct === 2 && c.texts.filter(Boolean).every((v) => YES.test(v.trim()) || NO.test(v.trim()))))
    .filter((c, i, all) => !all.slice(0, i).some((b) => alike(b, c)));

  // ---------- charts
  // a card's heading is one level under the page's title, unless the tables have titles of their own
  const lv = tables.length > 1 ? "" : ' aria-level="2"';
  let nth = 0;
  const cards = new Map(tables.map((t) => [t, []]));
  const aside = [];
  const card = (to, { name, kind, src, label, series, stack, note, cut, time, split, until, full, or, spans }) => {
    const n = `chart${++nth}`;
    draws.push(`dash.draw(${js(n)}, (el) => ${or ? "chartOf" : "chart"}(el, ${js(src)}, ${js({ type: kind, label, series, ...(or ? { or } : {}), ...(stack ? { stack: true } : {}), ...(cut ? { most: cut } : {}), ...(time ? { time } : {}), ...(split ? { split } : {}), ...(spans ? { spans } : {}), ...(until ? { until } : {}), ...(full ? { full } : {}), title: name })}));`);
    to.push(`<section class="card" id="${n}" data-embeddable>\n<h3${lv}>${esc(name)}</h3>${note ? `\n<p class="note">${esc(note)}</p>` : ""}\n<div class="chart" data-draw="${n}" data-source="${esc(src)}"></div>\n</section>`);
  };
  // one row a label: added up, or their average
  const every = (t) => (t.label.say === "month" ? ", true" : t.spans ? `, inMonths(rows, ${js(t.label.name)})` : "");
  const grouped = (t) => (!t.repeats && !t.spans ? t.src : t.by ||= calc(`${t.id}_by_${idOf(t.label.name)}`, [t.src], `${t.title}, by ${said(t.label)}`, `One row for each ${said(t.label)}.`,
    `(rows) => together(rows, ${js(t.label.name)}, ${js(Object.fromEntries(t.measures.filter((m) => m.by).map((m) => [m.name, m.by])))}${every(t)})`));
  const KIND = { bar: "columns", column: "bars", line: "line", area: "area", stacked: "columns", pie: "pie", donut: "pie", combo: "columns", waterfall: "columns", histogram: "columns", radar: "line", scatter: "scatter" };
  const drawn = new Set();
  for (const s of shown) for (const ch of model.sheets[s.id]?.charts || []) {
    const S = model.sheets[s.id], hidden = filteredRows(S, s.id, engine.show);
    const d = chartData(engine, s.id, ch, hidden, S, model.sheets);
    const name = ch.title || autoTitle(d);
    if (!d.series.length) { left.push(`the chart “${name}” on “${s.name}”, which has no numbers`); continue; }
    const vecs = d.labelCol ? d.vecs.slice(1) : d.vecs;
    // all of its columns in one table
    const t = !d.byRows && d.head ? tables.find((x) => d.vecs.every((v) => v.sid === x.sid && v.k >= x.g.c1 && v.k <= x.g.c2 && v.at[0] === x.g.r1 && v.at.at(-1) >= x.g.r2 - 1)) : null;
    const colAt = (k) => t.cols.find((c) => c.c === k);
    const stack = ch.type === "stacked" || !!ch.stacked;
    if (t && d.series.every((x) => colAt(x.col)?.number)) {
      const label = d.labelCol ? colAt(d.vecs[0].k) : null;
      const xs = d.xNumbers && ch.type === "scatter" ? colAt(d.series[0].col) : label;
      const ss = d.series.filter((x) => !(d.xNumbers && ch.type === "scatter" && x === d.series[0])).map((x) => field(colAt(x.col)));
      // one that stops before the table's last row goes on stopping there
      const last = xs && d.vecs[0].at.at(-1) < t.g.r2 ? cellOf(engine, s.id, d.vecs[0].at.at(-1), xs.c) : null;
      // a chart that adds its rows up (by month, by label): the same sums here, not a point for each row
      let src = t.src, lab = xs ? xs.name : null;
      if (ch.group && xs && xs === label && !(d.xNumbers && ch.type === "scatter") && (ch.group !== "month" || xs.c === t.label?.c)) {
        const sums = Object.fromEntries(ss.map((x) => [x.field, "sum"])), k = idOf(name);
        if (ch.group === "month") {
          const m = ["Month", "Calendar month"].find((n) => !t.columns.includes(n)) || "Month_";
          const each = calc(`${t.id}_${k}_months`, [t.src], `${name}, by month`, `Each row with the month of its ${xs.name}.`, `(rows) => monthly(rows, ${js(xs.name)}, ${js(t.order)}, ${js(m)})`);
          src = calc(`${t.id}_${k}_by_month`, [each], `${name}, by month`, "One row for each month.", `(rows) => together(rows, ${js(m)}, ${js(sums)})`);
          lab = m; t.monthsDrawn = true;
        } else src = calc(`${t.id}_${k}_by_${idOf(xs.name)}`, [t.src], `${name}, by ${xs.name}`, `One row for each ${xs.name}.`, `(rows) => together(rows, ${js(xs.name)}, ${js(sums)})`);
      }
      // the largest ones only, by the first number, as the sheet's chart has them
      let until = src === t.src ? last : null;
      if (ch.top && xs && !["scatter", "histogram", "waterfall"].includes(ch.type)) {
        const f = js(ss[0].field), [a, b] = ch.top > 0 ? ["b", "a"] : ["a", "b"];
        // (of the rows the chart reads: up to the one it stops at)
        const read = until == null ? "rows" : `rows.slice(0, rows.map((r) => r[${js(lab)}]).lastIndexOf(${js(until)}) + 1 || rows.length)`;
        src = calc(`${src}_${ch.top > 0 ? "largest" : "smallest"}`, [src], name, `The ${Math.abs(ch.top)} with the ${ch.top > 0 ? "most" : "least"} ${ss[0].field}.`, `(rows) => ${read}.filter((r) => typeof r[${f}] === "number").sort((a, b) => ${a}[${f}] - ${b}[${f}]).slice(0, ${Math.abs(ch.top)})`);
        until = null;
      }
      // how many and how much on one axis leaves the smaller one flat: a chart for each, unless they are piled up
      const kinds = [];
      for (const [i, x] of ss.entries()) { const m = { name: d.series[d.series.length - ss.length + i].name, unit: x.unit }, on = !stack && ch.type !== "scatter" ? kinds.find((k) => !apart(k[0].m, m)) : kinds[0]; if (on) on.push({ x, m }); else kinds.push([{ x, m }]); }
      for (const of of kinds) card(cards.get(t), { name: kinds.length > 1 ? `${list(of.map((k) => k.m.name))}${lab ? ` by ${label && ch.group !== "month" ? label.name : "month"}` : ""}` : name, kind: KIND[ch.type] || "columns", src, label: lab, series: of.map((k) => k.x), stack, until });
      drawn.add(t);
    } else {
      // numbers no rows of the sheet give as they are: kept as they are now
      const k = idOf(ch.title || `chart ${nth + 1}`), heads = [], own = (n) => { let x = n; for (let i = 2; heads.includes(x); i++) x = `${n}_${i}`; heads.push(x); return x; };
      const head = own(d.corner.trim() || "Label"), names = d.series.map((x, i) => own(x.name.trim() || `Series ${i + 1}`));
      const q = (v) => (/[",\n]/.test(String(v ?? "")) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ""));
      files.push({ id: k, name: `${k}.csv`, text: [heads, ...d.labels.map((l, i) => [l, ...d.series.map((x) => x.values[i])])].map((r) => r.map(q).join(",")).join("\n") + "\n" });
      datasets[k] = { title: name, description: `The numbers of a chart on the tab “${s.name}”${today ? `, as they were on ${today}` : ""}.`, source: null };
      // a file's cells are text: the ones that were numbers are numbers again
      const src = calc(`${k}_numbers`, [k], name, "Its numbers, read from the file.", `(rows) => rows.map((r) => ({...r, ...Object.fromEntries(${js(names)}.map((f) => [f, r[f] == null ? null : Number(r[f])]))}))`);
      card(aside, { name, kind: KIND[ch.type] || "columns", src, label: head, series: d.series.map((x, i) => ({ field: names[i], ...(x.unit ? { unit: x.unit } : {}) })), stack, note: today ? `As it was on ${today}.` : "As it was when this was made." });
      left.push(`changes made to the sheet later, in the chart “${name}”: it keeps today's numbers`);
    }
  }
  // days that are no periods of their own (an order, a visit) over more than a month: added up by month, so one order is
  // never the best day of all, nor are the last two orders a rise or a fall. The rows below keep their days.
  for (const t of tables) {
    // (a table a chart of the sheet draws by month speaks in months too, with no cards of its own)
    const months = drawn.has(t) && !t.monthsDrawn ? 0 : monthsOf(t);
    // a balance or a stock on days: one a day (one for each shop), also once a day has two payments
    const level = { fields: t.measures.filter((m) => m.by === "last").map((m) => m.name), ...(t.each ? { each: t.each } : {}) };
    const days = !months && !drawn.has(t) ? daysOf(t) : 0;
    if (days) {
      let name = ["Day", "Calendar day"].find((n) => !t.columns.includes(n)) || "Day"; while (t.columns.includes(name)) name += "_";
      t.rowsSrc ||= t.src;
      const each = `daily(rows, ${js(t.label.name)}, ${js(name)})`;
      t.src = calc(`${t.id}_days`, [t.src], `${t.title}, by day`, `Each row with the day of its ${t.label.name}.${level.fields.length ? ` ${list(level.fields)} only on the day's last one${t.each ? `, for each ${t.each}` : ""}: it doesn't add up.` : ""}`,
        level.fields.length ? `(rows) => lastOf(${each}, ${js(name)}, ${js(t.label.name)}, ${js(t.order)}, ${js(level)})` : `(rows) => ${each}`);
      t.label = { ...t.label, name, say: "day", c: -1, distinct: days, texts: [], raw: [], shows: [] };
      t.repeats = true;
      continue;
    }
    if (!months) {
      if (level.fields.length && !t.each && t.label.time && !t.label.number && t.label.raw.every((v) => v == null || typeof v === "number")) {
        t.rowsSrc ||= t.src;
        t.src = calc(`${t.id}_last`, [t.src], `${t.title}, the last of each day`, `Each row; ${list(level.fields)} only on the last one of its ${t.label.name}.`, `(rows) => lastOf(rows, ${js(t.label.name)}, ${js(t.label.name)}, ${js(t.order)}, ${js(level)})`);
      } else if (!level.fields.length && !drawn.has(t) && hasDays(t)) {
        let day = `${t.label.name}, its day`; while (t.columns.includes(day)) day += "_";
        t.rowsSrc ||= t.src; t.spans = true; t.upto = { field: day, how: t.order, spans: true };
        t.src = calc(`${t.id}_days`, [t.src, t.rowsOf], t.title, "Each row with its day; once the list has days in two months and more, with its month.", `(rows, all) => bySpan(rows, all, ${js(t.label.name)}, ${js(t.order)}, ${js(day)})`);
      }
      continue;
    }
    // a column of days called Month already: the months it adds up to go by a name a person reads, not "Month_"
    let name = ["Month", "Calendar month"].find((n) => !t.columns.includes(n)) || "Month"; while (t.columns.includes(name)) name += "_";
    t.rowsSrc ||= t.src; t.upto = { field: t.label.name, how: t.order };
    t.src = calc(`${t.id}_months`, [t.src], /\bmonth/i.test(t.title) ? t.title : `${t.title}, by month`, `Each row with the month of its ${t.label.name}.${level.fields.length ? ` ${list(level.fields)} only on the month's last day${t.each ? `, for each ${t.each}` : ""}: it doesn't add up.` : ""}`,
      level.fields.length ? `(rows) => lastOf(monthly(rows, ${js(t.label.name)}, ${js(t.order)}, ${js(name)}), ${js(name)}, ${js(t.label.name)}, ${js(t.order)}, ${js(level)})` : `(rows) => monthly(rows, ${js(t.label.name)}, ${js(t.order)}, ${js(name)})`);
    // the field has a name of its own ("Calendar month" beside a column "Month"); what a person reads is "month"
    t.label = { ...t.label, name, say: "month", c: -1, distinct: months, texts: [], raw: [], shows: [] };
    t.order = "read"; t.repeats = true;
  }
  // one bar for each word of a column: what a measure comes to there, its average, or how many rows
  const barsBy = (t, m, c, note, full) => {
    const name = m.by === "count" ? `${m.name} by ${c.name}` : `${m.name} by ${c.name}${m.by === "sum" || SAID.mean.test(m.name) ? "" : ", average"}`;
    const src = calc(`${t.id}_${idOf(m.name)}_each_${idOf(c.name)}`, [t.src], name, m.by === "count" ? `How many ${m.more} for each ${c.name}.` : `One row for each ${c.name}.`, `(rows) => together(rows, ${js(c.name)}, ${js({ [m.name]: m.by })})`);
    card(cards.get(t), { name, kind: "bars", src, label: c.name, series: [glance(m)], ...(note ? { note } : {}), ...(full ? { full } : {}) });
  };
  const countOf = (t) => (t.things ? { ...t.things, by: "count", one: t.things.more.replace(/ies$/, "y").replace(/s$/, "") } : null);
  // where nothing adds up (days a ticket took), or the rows are people, how many there are is the first thing to know
  const counts = (t) => (t.asked || t.across || !t.things ? null : t.since || (t.measures.some((m) => m.took) && !t.measures.some((m) => m.by === "sum" || m.by === "last")) ? countOf(t) : null);
  for (const t of tables) {
    if (drawn.has(t)) continue;
    const to = cards.get(t), over = t.label.time, by2 = kinds(t);
    if (t.across) {
      const A = t.across, look = { ...(A.unit ? { unit: A.unit } : {}), ...(A.places ? { places: A.places } : {}), ...(A.big ? { digits: 0 } : {}) }, w = A.word.toLowerCase();
      A.opt = js({ cols: A.cols.map((m) => m.name), word: A.word, ...(A.plan ? { plan: A.plan.name } : {}) });
      // (behind a filter the months are still those the whole table has numbers for)
      A.from = t.src === t.rowsOf ? [t.src] : [t.src, t.rowsOf];
      A.fn = (call) => (t.src === t.rowsOf ? `(rows) => ${call("rows")}` : `(rows, all) => ${call("all")}`);
      const each = calc(`${t.id}_by_${idOf(A.word)}`, A.from, `${t.title}, by ${w}`, `What all rows come to in each ${w}${A.plan ? `, and what was planned for one, unless the ${A.planned.toLowerCase()} is for all of them` : ""}.`, A.fn((all) => `turned(rows, ${A.opt}, ${all})`));
      const sum = calc(`${t.id}_so_far`, A.from, `${t.title}, all ${w}s added up`, `What each ${t.label.name} comes to over the ${w}s that have numbers${A.plan ? ", beside what was planned for them" : ""}.`, A.fn((all) => `soFar(rows, ${A.opt}, ${js(t.label.name)}, ${all})`));
      const [over1, all1] = [{ title: `Over or under the ${(A.planned || "").toLowerCase()}, ${w} by ${w}`, series: [{ field: "Over", ...look, over: true }] }, { title: `Total by ${w}`, series: [{ field: "Total", ...look }] }], now1 = A.plan && A.each ? over1 : all1;
      const both = [() => card(to, { name: now1.title, kind: A.cols.length > 14 ? "line" : "columns", src: each, label: A.word, series: now1.series, ...(A.plan ? { or: now1 === over1 ? all1 : over1 } : {}) }),
        () => card(to, { name: A.plan ? `Over or under the ${A.planned.toLowerCase()} so far, by ${t.label.name}` : `All ${w}s added up, by ${t.label.name}`, kind: "bars", src: sum, label: t.label.name, series: [{ field: A.plan ? "Over" : "So far", ...look, ...(A.plan ? { over: true } : {}) }], ...(t.rows > MAX_BARS ? { cut: MAX_BARS, note: `The ${MAX_BARS} highest; the table has them all.` } : {}) })];
      for (const draw of A.plan ? both.reverse() : both) draw();
      continue;
    }
    if (t.asked?.length > 1) {
      const most = Math.max(...t.asked.flatMap((m) => m.vals.filter((v) => typeof v === "number"))), of = [5, 7, 10].includes(most) ? `Out of ${most}.` : null;
      t.askedSrc = calc(`${t.id}_marks`, [t.src], "Average of each question", "The average of all answers to each question, the highest first.", `(rows) => beside(rows, ${js(t.asked.map((m) => m.name))}, "mean", "Question", "Average")`);
      card(to, { name: "Average of each question", kind: "bars", src: t.askedSrc, label: "Question", series: [{ field: "Average", digits: 1 }], note: of, ...(of ? { full: most } : {}) });
      const m = t.asked[overallOf(t.asked)];
      for (const c of by2.slice(0, 1)) barsBy(t, m, c, of, of ? most : 0);
      continue;
    }
    const n = counts(t);
    if (n && (t.since || !over)) {
      if (by2.length) { for (const c of by2.slice(0, 2)) barsBy(t, n, c); continue; }
    } else if (n && t.repeats) {
      const src = calc(`${t.id}_${idOf(n.name)}_by_${idOf(t.label.name)}`, [t.src], `${n.name} by ${said(t.label)}`, `How many ${n.more} in each ${said(t.label)}.`, `(rows) => together(rows, ${js(t.label.name)}, ${js({ [n.name]: "count" })}${every(t)})`);
      card(to, { name: `${n.name} by ${said(t.label)}`, kind: t.label.distinct > 14 ? "line" : "columns", src, label: t.label.name, series: [field(n)], time: t.order });
      const m = t.measures.find((x) => x.by === "mean");
      if (by2.length) { barsBy(t, m || n, by2[0]); if (m) barsBy(t, n, by2[0]); continue; }
    }
    if (!t.measures.length) {
      const state = (c) => /status|state|stage|phase|type|kind|category|priority/i.test(c.name);
      const cs = [...t.groups].sort((a, b) => state(b) - state(a)).slice(0, 2);
      if (!cs.length && t.repeats && t.label.distinct <= 40) cs.push(t.label);
      for (const c of cs) {
        const k = calc(`${t.id}_count_${idOf(c.name)}`, [t.gone?.field === c.name ? t.rowsSrc : t.src], `How many of each ${c.name}`, "Rows counted.", `(rows) => counted(rows, ${js(c.name)})`);
        card(to, { name: `How many of each ${c.name}`, kind: c.time ? "columns" : "bars", src: k, label: c.name, series: [{ field: "rows" }], ...(c === t.label ? { time: t.order } : {}) });
      }
      continue;
    }
    const by = over && t.repeats ? t.groups.find((c) => c.distinct <= MAX_SERIES + 1) : null;
    // measures of one size and unit share a chart; the others get their own. Where every row is one thing a level stands
    // beside the stock it is for, but a price isn't on one axis with what isn't one (In stock and Sell price)
    const size = (m) => Math.max(...m.vals.map((v) => (typeof v === "number" ? Math.abs(v) : 0)));
    const price = (m) => MEAN.test(m.name) || wordsOf(m.name).some((x, i, w) => UNIT_PRICE.test(x) || UNIT_PRICE.test(`${x} ${w[i + 1]}`));
    const sets = [];
    for (const m of t.measures.filter((x) => x.by || !t.repeats).slice(0, 6)) {
      const on = !by && sets.find((x) => x[0].unit === m.unit && !apart(x[0], m) && (String(x[0].by) === String(m.by) || (!t.repeats && price(x[0]) === price(m))) && x.length < MAX_SERIES && Math.max(size(x[0]), size(m)) <= 6 * Math.max(1e-9, Math.min(size(x[0]), size(m))));
      if (on) on.push(m); else sets.push([m]);
    }
    // the figure the page leads with has the first chart
    const led = leads(t); if (led) sets.sort((a, b) => b.includes(led) - a.includes(led));
    // what it comes to over time, plain, then where it comes from: a bar for each word, the highest first. (Two or three
    // words still stand in the columns, each with its colour; more of them can't be told apart there.)
    if (led?.by === "sum" && over && t.repeats && by2.length) {
      const inside = by2.find((c) => c.distinct <= 3), rest = by2.filter((c) => c !== inside).slice(0, inside ? 1 : 2), name = `${led.name} by ${said(t.label)}`;
      if (inside) {
        const known = [...new Set(inside.texts.filter(Boolean))];
        const k = calc(`${t.id}_${idOf(led.name)}_by_${idOf(inside.name)}`, [t.src], `${led.name} by ${said(t.label)} and ${inside.name}`, `One row for each ${said(t.label)}, a column for each ${inside.name}.`,
          `(rows) => across(rows, ${js(t.label.name)}, ${js(inside.name)}, ${js(led.name)}, "sum", ${js(known)}${every(t)})`);
        card(to, { name: `${name}, for each ${inside.name}`, kind: "columns", src: k, label: t.label.name, series: [glance(led)], split: known, stack: true, time: t.order });
      } else card(to, { name, kind: t.label.distinct > 14 ? "line" : "columns", src: grouped(t), label: t.label.name, series: [glance(led)], time: t.order, ...(t.spans ? { spans: true } : {}) });
      for (const c of rest) barsBy(t, led, c);
      if (rest.length || !sets[1]) continue;
      sets.shift();
    }
    for (const ms of sets.slice(0, to.length ? 1 : 2)) {
      if (by) {
        const m = ms[0], known = [...new Set(by.texts.filter(Boolean))];
        const k = calc(`${t.id}_${idOf(m.name)}_by_${idOf(by.name)}`, [t.src], `${m.name} by ${said(t.label)} and ${by.name}`, `One row for each ${said(t.label)}, a column for each ${by.name}.`,
          `(rows) => across(rows, ${js(t.label.name)}, ${js(by.name)}, ${js(m.name)}, ${js(m.by)}, ${js(known)}${every(t)})`);
        card(to, { name: `${m.name} by ${said(t.label)}, for each ${by.name}`, kind: adds(m.by) ? "columns" : "line", src: k, label: t.label.name, series: [field(m)], split: known, stack: adds(m.by), time: t.order, ...(m.by === "last" && t.label.say === "month" ? { note: MONTH_END } : {}) });
      } else {
        const name = `${list(ms.map((m) => m.name))} by ${said(t.label)}`, src = grouped(t);
        const many = !over && t.label.distinct > MAX_BARS;
        card(to, { name, kind: over ? (t.label.distinct > 14 ? "line" : "columns") : ms.length > 1 && t.label.distinct <= 8 ? "columns" : "bars", src, label: t.label.name, series: ms.map(field), time: t.order, ...(t.spans && over ? { spans: true } : {}), ...(ms[0].by === "last" && t.label.say === "month" ? { note: MONTH_END } : {}), ...(many ? { cut: MAX_BARS, note: `The ${MAX_BARS} highest; the table has them all.` } : {}) });
      }
    }
  }

  // ---------- headline figures
  // years side by side as columns: each against the one before, the last first in words
  const sides = main ? main.measures.slice() : [];
  const years = sides.length > 1 && sides.every((m) => isTime(m.head));
  // periods still to come, which formulas make 0
  while (years && sides.length > 1 && sides.at(-1).worked && sides.at(-1).vals.every((v) => !v)) sides.pop();
  // a Total column that adds up the ones beside it leads, months across or regions across: the whole half year first
  const whole = main?.whole && !main.lines ? main.whole : null;
  // a balance by month is each month's last one: the highest of those, not of every day
  const ends = (m) => m.by === "last" && main.label.say === "month";
  // the first ones, and the one a person leads with wherever it stands (Qty, Price, Discount, Tax, Total)
  // (a price of a piece is no headline beside what was sold: its average says nothing anybody asks)
  const added = sides.filter((m) => m.by === "sum").length > 1, first = main ? counts(main) : null;
  const room = MAX_FIGURES - (whole || first ? 1 : 0), able = sides.filter((m) => m.by && !(added && m.by === "mean" && PIECE.test(m.name) && !main.asked)), top = whole || years ? 0 : main?.asked ? Math.max(0, able.indexOf(main.asked[overallOf(main.asked)])) : leadOf(able);
  const figs = main?.lines || !main || main.across ? [] : main.asked?.length > 1 ? [main.asked[overallOf(main.asked)]] : [...(whole ? [whole] : first ? [first] : []), ...(years ? sides.slice(-room).filter((m) => m.by) : top < room ? able.slice(0, room) : [...able.slice(0, room - 1), able[top]])];
  let lede = "", tiles = "";
  const big = (i, title) => `<section class="card" id="figure${i + 1}" data-embeddable>\n<h3${lv}>${esc(title)}</h3>\n<div class="big dash-skeleton" data-draw="figure${i}" data-source="figures" data-row="${i}" data-field="value">—</div>\n<p class="note" data-draw="compare${i}" data-source="figures" data-row="${i}" data-field="compare"></p>\n<p class="note" data-draw="missing${i}" data-source="figures" data-row="${i}" data-field="missing"></p>\n</section>`;
  const bigs = (titles) => {
    tiles = `<div class="tiles">\n${titles.map((x, i) => big(i, x)).join("\n")}\n</div>`;
    draws.push(`for (let i = 0; i < ${titles.length}; i++) for (const [name, field] of [["figure", "value"], ["compare", "compare"], ["missing", "missing"]]) dash.draw(name + i, (el) => figure(el, i, field));`);
  };
  const inline = (name, row, field) => { draws.push(`dash.draw(${js(name)}, (el) => figure(el, ${row}, ${js(field)}));`); return `<b data-draw="${name}" data-source="figures" data-row="${row}" data-field="${field}">—</b>`; };
  ids.add("figures");
  // no figure while it isn't sure which rows are totals (countedNote() says so)
  const figures = (description, fn) => calcs.push(`dash.calc("figures", {inputs: [${js(main.src)}], title: "Headline figures", description: ${js(description)},\n  fn: ${fn}});`);
  if (main?.across) {
    // months side by side: what they come to, against what was planned for as many of them
    const A = main.across, w = A.word.toLowerCase(), look = js({ ...(A.unit ? { unit: A.unit } : {}), ...(A.places ? { places: A.places } : {}), ...(A.big ? { digits: 0 } : {}), word: w, planned: (A.planned || "").toLowerCase() });
    const call = (all) => `[acrossOf(rows, ${js({ cols: A.cols.map((m) => m.name), word: A.word, ...(A.plan ? { plan: A.plan.name } : {}) })}, ${js(main.label.name)}, ${all})]`, apart = main.src !== main.rowsOf;
    calcs.push(`dash.calc("figures", {inputs: ${js(apart ? [main.src, main.rowsOf] : [main.src])}, title: "Headline figures", description: ${js(`All ${w}s of ${main.title} so far${A.plan ? ", against what was planned" : ""}.`)},\n  fn: ${apart ? `(rows, all) => ${call("all")}` : `(rows) => ${call("rows")}`}});`);
    draws.push(`dash.draw("lede", (el) => acrossLede(el, "figures", ${look}));`);
    lede = `<p class="lede" id="lede" data-draw="lede" data-source="figures">—</p>`;
    const cards3 = [...(A.plan ? [["over", `Against the ${A.planned.toLowerCase()}`]] : []), ["last", `The last ${w}`], ["mean", `A ${w} on average`]];
    tiles = `<div class="tiles">\n${cards3.map(([k, x], i) => `<section class="card" id="figure${i + 1}" data-embeddable>\n<h3${lv}>${esc(x)}</h3>\n<div data-draw="across_${k}" data-source="figures">—</div>\n</section>`).join("\n")}\n</div>`;
    draws.push(`for (const k of ${js(cards3.map(([k]) => k))}) dash.draw("across_" + k, (el) => acrossTile(el, "figures", k, ${look}));`);
  } else if (main?.lines) {
    // rows worked out from each other: each in the last period, against the one before
    const m = main.periods ? sides.at(-1) : sides[0], was = main.periods ? sides.at(-2) : null, where = main.periods || sides.length > 1 ? m.name : "", rows = main.lines;
    const unit = (i) => m.signs ? m.signs[who(Object.fromEntries(main.cols.map((c) => [c.name, c.vals[i]])), main.keep)] || "" : m.unit;
    figures(`Rows of ${main.title}${where ? `, ${where}` : ""}.`, `(rows) => ${js(rows.map(({ name, i }) => ({ row: name, field: m.name, unit: unit(i), places: m.places, ...(was ? { was: was.name } : {}) })))}.map((m) => line(rows, ${js(main.label.name)}, m))`);
    const said = rows.length > 1 ? [0, rows.length - 1] : [0];
    lede = `<p class="lede" id="lede">${where ? `In ${esc(where)}, ` : ""}${said.map((i) => `${esc(rows[i].name)} is ${inline(`lede_value${i || ""}`, i, "value")}`).join(" and ")}.</p>`;
    bigs(rows.map((x) => (where ? `${x.name}, ${where}` : x.name)));
  } else if (figs.length) {
    // a row for each order (a number of its own on every row) on days not added up by month: one order is no period, so
    // the tiles say the biggest order, never one day's order or two against the day before
    const one = main.label.time && !["month", "day"].includes(main.label.say) ? main.cols.find((c) => !c.number && !c.time && c.c >= 0 && c !== main.label && c.all === main.rows && c.distinct === c.all && (/\b(order|invoice|id|no|nr|number|ref|reference|code|ticket|booking|receipt|bestelling|factuur|bon)\b|#/i.test(c.name) || c.texts.every((t) => /\d/.test(String(t ?? ""))))) : null;
    const time = one || main.asked || first && main.since ? null : main.label.time, typed = main.measures.filter((m) => !m.worked).map((m) => m.name);
    figures(`Each number column of ${main.title}, ${time ? "the last one against the one before" : "with its highest"}.`, `(rows) => ${js(figs.map((m) => ({ ...glance(m), by: m.by, ...(years && m !== whole && m !== main.measures[0] ? { was: main.measures[main.measures.indexOf(m) - 1].name } : {}), ...(time && m.worked ? { from: typed } : {}), ...(main.upto && !one ? { upto: main.upto } : {}), ...(m.by === "last" && !main.each ? { alone: true } : {}), ...(m.money ? { money: true } : {}), ...(main.asked?.includes(m) ? { asked: true } : {}), ...(main.since ? { quiet: true } : {}) })))}.map((m) => ${main.coin ? `each(rows, m, ${js(main.coinIs)}, (rows, m) => ` : ""}headline(rows, ${js(one ? one.name : main.label.name)}, m, ${js(time ? main.order || "as is" : null)}))${main.coin ? ")" : ""}`);
    const ofWeek = main.label.time && main.label.say !== "month" && /^(week( of| from| starting| beginning)?|wk|week van|woche( vom)?)$/i.test(main.label.name.trim()) && main.label.texts.some((x) => /\d\D+\d/.test(x)) ? "the week of " : "";
    const n = whole || first ? 0 : years ? figs.length - 1 : main.asked ? Math.max(0, figs.indexOf(main.asked[overallOf(main.asked)])) : leadOf(figs), m = figs[n], name = esc(m.name);
    const plan = !time && figs.find((f) => f.by === "sum" && any(wordsOf(f.name), PLAN)), real = plan && figs.find((f) => f !== plan && f.by === "sum" && f.unit === plan.unit && any(wordsOf(f.name), REAL));
    if (real) {
      // what came of a plan: how far over or under it went, and where most over
      const k = calc(`${main.id}_over`, [main.src], `${real.name} against ${plan.name}`, `${real.name} and ${plan.name} added up, and the ${main.label.name} most over.`, `(rows) => [overBudget(rows, ${js(main.label.name)}, ${js(plan.name)}, ${js(real.name)})]`);
      draws.push(`dash.draw("lede", (el) => overLede(el, ${js(k)}, ${js({ ...field(real), plan: plan.name })}));`);
      lede = `<p class="lede" id="lede" data-draw="lede" data-source="${esc(k)}">—</p>`;
    } else if (main.askedSrc) {
      // a survey: what they gave on the whole, what most and what least
      draws.push(`dash.draw("lede", (el) => askedLede(el, ${js(main.askedSrc)}, ${js(m.name)}));`);
      lede = `<p class="lede" id="lede" data-draw="lede" data-source="${esc(main.askedSrc)}">—</p>`;
    } else if (first && (figs.length === 1 || main.since)) {
      lede = `<p class="lede" id="lede">${inline("lede_value", 0, "value")} ${esc(first.more)}.</p>`;
    } else {
      const leads = js(figs.map((f) => ({ name: f.name, by: f.by, ...(f.by === "count" ? { more: f.more, one: f.one, ...(time ? { time: true } : {}) } : {}), ...(ends(f) ? { ends: true } : {}), ...(ofWeek ? { of: ofWeek } : {}) })));
      draws.push(`dash.draw("lede", (el) => lede(el, ${leads}, ${n}));`);
      lede = `<p class="lede" id="lede" data-draw="lede" data-source="figures">—</p>`;
      // the headline leads with one figure; a click on another's name leads with that one instead, for whoever looks
      if (!years && figs.length > 1) {
        params.lead = "";
        draws.push(`dash.draw("lead_pick", (el) => leadPick(el, ${leads}, ${n}));`);
        lede += `\n<p class="lead-pick" data-draw="lead_pick" data-source="figures" role="group" aria-label="Lead with"></p>`;
      }
    }
    bigs(figs.map((f) => (f === whole || f === first ? f.name : calledBy(f))));
  } else if (main?.cols.some((x) => x.coins && x.number && x.mixed.length <= MAX_FIGURES)) {
    // amounts in two moneys or more, with a column that says which: a total for each, never one of them all
    const x = main.cols.find((c) => c.coins && c.number), by = main.cols.find((c) => c.name === x.coins), n = (c) => by.texts.filter((t) => coinOf(t) === coinOf(c)).length, coins = [...x.mixed].sort((a, b) => n(b) - n(a));
    const each = main.cols.find((c) => !c.number && !c.time && c.c >= 0 && c.all === main.rows && c.distinct >= 0.9 * c.all) || main.label;
    figures(`${x.name} added up in each ${x.coins}.`, `(rows) => ${js(coins)}.map((c) => headline(rows.filter((r) => coinOf(r[${js(x.coins)}]) === coinOf(c)), ${js(each.name)}, {...${js({ ...field(x), by: "sum" })}, unit: ${js(Object.fromEntries(coins.map((c) => [c, SIGNS[coinOf(c)] || c])))}[c]}))`);
    lede = `<p class="lede" id="lede">${esc(x.name)} comes to ${list(coins.map((c, i) => inline(`lede_value${i || ""}`, i, "value")))}.</p>`;
    main.note = String(main.note || "").replace(/, so (it has|they have) no total here\./, ", each added up by itself.");
    bigs(coins.map((c) => `${x.name} in ${c}`));
  } else if (main) {
    figures("Rows counted.", "(rows) => [{value: rows.length}]");
    lede = `<p class="lede" id="lede">${inline("lede_value", 0, "value")} rows in ${esc(main.title)}.</p>`;
  }

  // answers that are yes or no: how many said yes, of how many answered
  const yeses = main ? main.cols.filter((c) => !c.number && c !== act?.col && c !== main.label && c.all >= main.rows * 0.5 && c.distinct === 2 && c.texts.filter(Boolean).every((t) => YES.test(t.trim()) || NO.test(t.trim()))).slice(0, 2) : [];
  if (yeses.length) {
    // (of hours, how many hours: a day of eight and a call of ten minutes aren't one each)
    const led = leads(main), sums = led?.by === "sum" && !main.across && any(wordsOf(led.name), HOURS) ? led.name : null;
    const more = yeses.map((c, i) => {
      const yes = c.texts.find((t) => YES.test(t.trim())).trim(), k = calc(`${main.id}_${idOf(c.name)}_yes`, [c.name === main.gone?.field ? main.rowsSrc : main.src], `${c.name}: ${yes}`, sums ? `${sums} of the rows with ${yes} in ${c.name}, of all with an answer.` : `How many answered ${yes} in ${c.name}, of all who answered.`, `(rows) => [yesOf(rows, ${js(c.name)}, ${js(yes)}${sums ? `, ${js(sums)}` : ""})]`);
      draws.push(`dash.draw(${js(`yes${i}`)}, (el) => yesTile(el, ${js(k)}, ${js(yes)}${sums ? `, ${js(sums)}` : ""}));`);
      return `<section class="card" id="answers${i + 1}" data-embeddable>\n<h3${lv}>${esc(c.name)}: ${esc(yes)}</h3>\n<div data-draw="yes${i}" data-source="${esc(k)}">—</div>\n</section>`;
    }).join("\n");
    tiles = tiles ? tiles.replace(/\n<\/div>$/, `\n${more}\n</div>`) : `<div class="tiles">\n${more}\n</div>`;
  }

  let todo = "", after = false;
  if (act) {
    const { col, word, under } = act, words = sayOf(word, under, !!main.since), say = words && { ...words, ...(main.things && !main.asked ? { things: main.things.more } : {}) }, text = (c) => c && !c.number && !c.time && c !== col && c.c >= 0;
    // which they are: by the label, or where that is a day, by what names each row (an order number), else its first words
    const names = (text(main.label) ? main.label : main.cols.find((c) => (text(c) || (c.number && c.c >= 0 && isId(c.name) || THINGS.test(wordsOf(c.name)[0] || ""))) && !c.time && c.distinct === c.all && c.all >= main.rows * 0.9) || main.cols.find((c) => text(c) && c.distinct * 2 > c.all))?.name || null;
    // what the rows come to, where the figure that leads is a sum of money
    const lead = leads(main), sums = lead?.by === "sum" && !lead.signs && (MONEY.test(lead.name) || /[$€£¥]/.test(lead.unit || "")) ? lead : null, look = sums ? `, ${js(glance(sums))}` : "";
    const k = calc(`${main.id}_${idOf(col.name)}_${idOf(word)}`, [(col.name !== main.gone?.field && main.hereSrc) || main.rowsSrc || main.src], `${col.name}: ${word}`, `The rows that say ${word} in ${col.name}${names ? `, by ${names}` : ""}, of all rows.`, `(rows) => [needOf(${main.coin && sums?.money ? `inCoin(rows, ${main.inCoin})` : "rows"}, ${js(col.name)}, ${js(word)}, ${js(names)}${sums ? `, ${js(sums.name)}` : ""})]`);
    draws.push(`dash.draw("todo", (el) => needLede(el, ${js(k)}, ${js(word)}${look || (under || say ? ", null" : "")}${under || say ? `, ${js(under || "")}` : ""}${say ? `, ${js(say)}` : ""}));`, `dash.draw("todo_tile", (el) => needTile(el, ${js(k)}${look}));`);
    // a few that ask for something go first; where it is a good part of all rows, it is no alarm, and the figure leads
    const hits = col.texts.filter((t) => String(t ?? "").trim().toLowerCase() === word.toLowerCase()).length;
    after = !!lede && (!!main.since || (hits > 12 && hits * 5 > main.rows));
    todo = `<p class="lede" id="todo" data-draw="todo" data-source="${esc(k)}">—</p>`;
    const tile = `<section class="card" id="todo-tile" data-embeddable>\n<h3${lv}>${esc(col.name)}: ${esc(word)}</h3>\n<div data-draw="todo_tile" data-source="${esc(k)}">—</div>\n</section>`;
    tiles = tiles ? tiles.replace(/^<div class="tiles">\n/, `<div class="tiles">\n${tile}\n`) : `<div class="tiles">\n${tile}\n</div>`;
  }

  // ---------- the rows themselves
  // on a phone the first columns are the ones in sight: where rows ask for something, what names each, what it says, whose
  // it is and what it comes to
  const nearOf = (t, asking) => {
    if (!asking || t.cols.length < 5) return null;
    const text = (c) => !c.number && !c.time && c.c >= 0, id = (c) => c.c >= 0 && !c.time && c.distinct === c.all && c.all >= t.rows * 0.9 && (text(c) || isId(c.name) || THINGS.test(wordsOf(c.name)[0] || ""));
    const long = (c) => c.texts.some((v) => String(v ?? "").length > 24), first = t.cols.find(id) || t.cols.find((c) => text(c) && c.distinct * 2 > c.all) || t.cols[0];
    const who = t.cols.find((c) => c !== first && text(c) && c.distinct >= 6 && !long(c)), led = leads(t);
    return [...new Set([first, act.col, who, led && t.cols.find((c) => c.name === led.name)].filter(Boolean).map((c) => c.name))];
  };
  const tableCard = (t, n) => {
    const asking = t === main && act && !main.stackOf;
    const more = [t.cols.some((c) => c.signs) ? t.keep.words : null, asking ? { field: act.col.name, word: act.word } : null, nearOf(t, asking)];
    while (more.length && more.at(-1) == null) more.pop();
    draws.push(`dash.draw("rows${n}", (el) => rowsInto(el, ${js(t.rowsSrc || t.src)}, ${js(t.cols.map((c) => ({ ...field(c), ...(t.coin && c.money && c.unit ? { coin: t.coin, first: t.coinIs } : {}) })))}, ${js(t.key ? t.key.map((c) => c.name) : [])}${more.map((x) => `, ${js(x)}`).join("")}));`);
    return `<section class="card" id="table${n}">
<h3${lv}>${esc(main === t || cards.get(t).length ? asking ? `Every row, “${act.under ? `${act.under}: ` : ""}${act.word}” first` : "Every row" : t.title)}</h3>
<div class="scroll"><table data-source="${esc(t.rowsSrc || t.src)}"${t.key ? ` data-row-key="${esc(t.key.map((c) => c.name).join(","))}"` : ""}>
<thead><tr>${t.cols.map((c) => `<th${c.number ? ' class="num"' : ""} data-field="${esc(c.name)}">${esc(c.head)}</th>`).join("")}</tr></thead>
<tbody data-draw="rows${n}"></tbody>
</table></div>
<p class="note under" hidden>More rows below: scroll in the table.</p>
</section>`;
  };
  const partNote = (t, i) => { draws.push(`dash.draw("part${i}", (el) => partNote(el, ${js(t.id)}, ${js(t.part)}));`); return `<p class="note" data-draw="part${i}" data-source="${esc(t.id)}">${esc(t.part.now)}</p>`; };
  const body = [];
  const ordered = main ? [main, ...tables.filter((t) => t !== main)] : [];
  ordered.forEach((t, i) => {
    const cs = cards.get(t);
    if (tables.length > 1) body.push(`<h2 id="part${i + 1}">${esc(t.title)}</h2>`);
    if (t.note && t !== main) body.push(`<p class="note">${esc(t.note)}</p>`);
    if (t.part && t !== main) body.push(partNote(t, i));
    if (t === main && tiles) body.push(tiles);
    if (cs.length) body.push(`<div class="charts${cs.length === 3 ? " three" : ""}">\n${cs.join("\n")}\n</div>`);
    body.push(tableCard(t, i + 1));
  });
  if (aside.length) body.push(`<div class="charts">\n${aside.join("\n")}\n</div>`);

  // ---------- what no table holds
  const lines = [];
  if (heading == null && loose[0]?.words && !loose[0].number && loose[0].words.length <= 80 && loose[0].g.r1 <= 1) heading = loose.shift().words;
  loose.forEach((l, i) => {
    // found again by the labels in it; numbers without any go by their address, which the page says
    const k = idOf(`cells ${i + 1}`), g = l.g, at = rangeText(g), labels = labelsOf(engine, l.sid, g);
    const one = g.r1 === g.r2 && g.c1 === g.c2, source = { kind: "sheet", artifact: id, sheet: l.sid, range: at, labels };
    datasets[k] = { title: l.words && !l.number ? l.words.slice(0, 80) : `Cells ${at} on “${l.sheet.name}”`, description: `From the tab “${l.sheet.name}”, ${at}${labels.length ? "" : ", by that address: there are no words beside it to find it by"}.`, source };
    draws.push(`dash.draw(${js(k)}, (el) => cells(el, ${js(k)}, ${js(tables.map((t) => t.table).filter(Boolean))}));`);
    lines.push(`<div class="cells" data-draw="${k}" data-source="${k}"></div>${labels.length ? "" : `\n<p class="note">${one ? "Cell" : "Cells"} ${esc(at)} of “${esc(l.sheet.name)}”, by ${one ? "its" : "their"} place: with a row put in above, this shows what stands there then.</p>`}`);
  });
  // no figure at all: why, in one line
  if (!tables.length && loose.some((l) => !l.words)) {
    const two = loose.find((l) => l.two), w = two?.two;
    body.push(`<p class="note" id="why">${esc(two ? `No figures: the table on “${two.sheet.name}” has its column names on two rows (${w.over.join(" and ")} over ${w.under.join(" and ")}), and a dashboard reads them from one. Put them in one row (${w.over[0]} ${w.under[0]}, ${w.over[0]} ${w.under[1] || w.under[0]}, …) and turn the sheet into a dashboard again.` : "No figures: no block here has one row of column names with rows of numbers under it, so its cells are shown as they are.")}</p>`);
  }
  if (lines.length) body.push(`<section class="card" id="also">\n<h3${lv}>Also in the sheet</h3>\n${lines.join("\n")}\n</section>`);
  if (left.length) body.push(`<section class="card" id="left">\n<h3${lv}>Not on this dashboard</h3>\n<p class="note">Still in the sheet:</p>\n<ul>\n${left.map((x) => `<li>${esc(x[0].toUpperCase() + x.slice(1))}</li>`).join("\n")}\n</ul>\n</section>`);

  const pick = filters.length ? `<div class="filters" id="filters" role="group" aria-label="Filters">\n${filters.map((f) => `<label>${esc(f.field)} <select data-draw="${f.name}" aria-label="${esc(f.field)}"></select></label>`).join("\n")}\n</div>\n` : "";
  for (const f of filters) draws.push(`dash.draw(${js(f.name)}, (el) => choices(el, ${js(f.of.rowsOf)}, ${js(f.field)}, ${js(f.name)}));`);

  const page = `<meta name="dash-one-writer">
<meta name="dash-form" content="dashboard">
<style>
.page{display:grid;gap:var(--cds-gap-lg);grid-template-columns:minmax(0,1fr)}
h1{font-size:var(--cds-font-size-title);margin:0}
h2{font-size:var(--cds-font-size-heading);margin:var(--cds-gap-md) 0 0}
h3{font-size:var(--cds-font-size-body);margin:0 0 var(--cds-gap-sm);font-weight:600}
.lede{margin:0;font-size:var(--cds-font-size-heading);color:var(--color-fg-muted)}
.lede b{color:var(--color-fg);font-weight:600}
.lead-pick{margin:0;display:flex;flex-wrap:wrap;gap:var(--cds-gap-xs);align-items:center;color:var(--color-fg-muted);font-size:var(--cds-font-size-caption)}
.lead-pick button{font:inherit;color:var(--color-fg);background:none;border:1px solid var(--color-border-line);border-radius:999px;padding:1px 10px;cursor:pointer}
.lead-pick button[aria-pressed="true"]{background:var(--color-fg);color:var(--color-panel);border-color:var(--color-fg)}
.note button.other{font:inherit;color:var(--color-fg);background:none;border:1px solid var(--color-border-line);border-radius:999px;padding:0 8px;cursor:pointer}
.note{margin:0;color:var(--color-fg-muted);font-size:var(--cds-font-size-caption)}
.card{background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:var(--cds-pad-lg);min-width:0}
.card ul{margin:var(--cds-gap-xs) 0 0;padding-left:1.2em}
.tiles{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(200px,100%),1fr));gap:var(--cds-gap-md)}
.tiles h3{font-weight:400;color:var(--color-fg-muted);margin:0}
@media (max-width:520px){
.tiles{grid-template-columns:1fr 1fr;gap:var(--cds-gap-sm)}
.tiles>:last-child:nth-child(odd){grid-column:1/-1}
.tiles .card{padding:var(--cds-pad-md,12px)}
.big{overflow-wrap:anywhere}
.scroll{font-size:var(--cds-font-size-caption)}
.scroll th,.scroll td{padding:6px 12px 6px 0}
}
.big{font-size:var(--cds-font-size-title);font-weight:600;font-variant-numeric:tabular-nums}
.charts{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(420px,100%),1fr));gap:var(--cds-gap-md)}
.charts.three>:first-child{grid-column:1/-1}
.chart{min-height:90px;position:relative}
.chart svg{display:block;max-width:100%}
.keys{display:flex;flex-wrap:wrap;gap:4px 14px;font-size:var(--cds-font-size-caption);color:var(--color-fg-muted);margin-bottom:var(--cds-gap-sm)}
.keys i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-right:6px}
.scroll{overflow:auto;max-height:440px}
.under{margin-top:var(--cds-gap-sm)}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
th,td{text-align:left;padding:6px 10px;border-bottom:1px solid var(--color-border-line);vertical-align:top}
th{position:sticky;top:0;background:var(--color-panel);font-weight:600;white-space:nowrap}
.num{text-align:right}
.cells + .cells{border-top:1px solid var(--color-border-line);margin-top:var(--cds-gap-sm);padding-top:var(--cds-gap-sm)}
.cells p{margin:0}
.cells table{width:auto}
td.short{white-space:nowrap}
.cells td{border:0;padding:2px 18px 2px 0}
@media print{.scroll{max-height:none}.under{display:none}}
@media (max-height:600px){.scroll{max-height:none}}
.filters{display:flex;flex-wrap:wrap;gap:var(--cds-gap-md)}
.filters select{font:inherit;color:var(--color-fg);background:var(--color-panel);border:1px solid var(--color-border-line);border-radius:var(--cds-radius);padding:6px 10px;margin-left:6px}
</style>
<div class="page">
<h1 id="title">${esc(heading || title)}</h1>
${[main?.note ? `<p class="note">${esc(main.note)}</p>` : "", main?.part ? partNote(main, 0) : "", ...(after ? [lede, todo] : [todo, lede]), main?.rowsOf ? `<p class="note" id="counted" data-draw="counted" data-source="${esc(main.rowsOf)}"></p>` : "", pick.trim(), ...body].filter(Boolean).join("\n")}
</div>
<script src="parts.js"></script>
<script>
${[...calcs, ...draws].join("\n")}
</script>
`;
  return { page, parts: PARTS.replace('const FIGURES = "en-US"', `const FIGURES = ${js(writesIn(engine.locale))}`), datasets, params, files, left, tables: tables.length };
}

// A language the browser writes numbers in, or American where the sheet names none it knows.
const writesIn = (l) => { try { return Intl.NumberFormat.supportedLocalesOf([l || "en-US"])[0] || "en-US"; } catch { return "en-US"; } };
// What the page's script calls: files/parts.js of the new dashboard.
const PARTS = `// The parts this page is drawn with. index.html says which columns each one shows.
// Its numbers are worked out the second way: totals in the sheet are no rows.

// ---------- the sheet's rows: which are totals, and which label comes last

const TOTAL = ${TOTAL}, AVERAGE = ${AVERAGE}, ALL = ${ALL}, PART = ${PART};
const MONTHS = ${js(MONTHS)}, DAYS = ${js(DAYS)};
// What a row goes by: its words, cell by cell. And what a row without a label goes by.
const who = ${who};
const none = ${none};
const hoursIn = ${hoursIn};
// The rows without the ones that add up others: those the sheet had when this was made (totals), and any with a word for a
// total whose number is the sum, or the average, of rows above it.
${kept}
// When a label is: its year, its place in it, and how many places there are before they start again.
${when}
// Labels with the latest last. how: "read" by their words, or how to read what can be read two ways.
${inOrder}

// ---------- numbers

// How the sheet's language writes them: 1.234,50 in a Dutch one. The page says so for whoever reads its figures.
const FIGURES = "en-US", POINT = (1.5).toLocaleString(FIGURES).replace(/[0-9]/g, "");
document.documentElement.dataset.numbers = FIGURES;
// A number as the sheet shows it: its money sign or percent, and its decimals.
// A year or an id (plain) has no commas, and a number that isn't 0 never reads as 0.
// digits: the places it has at most, where a number is read at a glance (€32,600 and not €32,600.16)
function shown(v, {unit = "", places = 0, plain = false, digits} = {}) {
  if (v == null || v === "") return "";
  if (typeof v !== "number" || plain) return String(v);
  const n = Math.abs(unit === "%" ? +(v * 100).toPrecision(14) : v), whole = Number.isInteger(n), most = unit === "%" ? Math.max(1, places) : Math.max(places, whole ? 0 : 2);
  if (digits != null && (!n || n >= 10 ** -digits)) return (v < 0 ? "-" : "") + ((x) => unit === "%" ? x + "%" : /[a-z]/i.test(unit) && !/[$€£]$/.test(unit) ? x + " " + unit : unit + x)(n.toLocaleString(FIGURES, {maximumFractionDigits: digits}));
  // a whole amount in a column of cents keeps them (41,799.00 beside 35,143.23)
  const text = n.toLocaleString(FIGURES, n && n < 10 ** -most ? {maximumSignificantDigits: 2} : {minimumFractionDigits: unit === "%" || (whole && places < 2) ? 0 : places, maximumFractionDigits: most});
  return (v < 0 ? "-" : "") + (unit === "%" ? text + "%" : /[a-z]/i.test(unit) && !/[$€£]$/.test(unit) ? text + " " + unit : unit + text);
}
const short = (v, unit) => unit === "%" ? shown(v, {unit, places: 3}) : (v < 0 ? "-" : "") + (unit || "") + (v && Math.abs(v) < 0.1 ? Math.abs(v).toLocaleString(FIGURES, {maximumSignificantDigits: 3}) : Math.abs(v) >= 10000 ? d3.format("~s")(Math.abs(v)).replace("G", "B").replace(".", POINT) : Math.abs(v).toLocaleString(FIGURES, {maximumFractionDigits: 2}));
const numbers = (rows, field) => rows.map((r) => r[field]).filter((v) => typeof v === "number");
const round = (v) => Number.isInteger(v) ? v : +v.toPrecision(15);
// The sum of a column, its average, or (by names two columns) the sum of one divided by the sum of the other, times by's third (100).
function worked(rows, field, by) {
  if (by === "count") return rows.length;
  if (Array.isArray(by)) { const [a, b] = by.slice(0, 2).map((f) => d3.sum(numbers(rows, f))); return b ? round(a / b * (by[2] || 1)) : null; }
  const values = numbers(rows, field);
  return !values.length ? null : round(by === "mean" ? d3.mean(values) : d3.sum(values));
}

// ---------- rows worked out

const picked = (rows, fields) => { const want = dash.params(); return rows.filter((r) => Object.entries(fields).every(([name, field]) => !want[name] || String(r[field] ?? "") === String(want[name]))); };
const groups = (rows, label) => d3.groups(rows, (r) => r[label] ?? none(label));
// Months without a row between the first and the last (none ordered in March): there with nothing in them, so that no two
// months stand side by side that aren't. Not where nearly all are empty: a day with a wrong year.
function months(all) {
  const n = (k) => { const [m, y] = String(k).split(" "); return y * 12 + MONTH.indexOf(m); }, at = all.map(([k]) => n(k)).filter((x) => x >= 0), from = Math.min(...at), to = Math.max(...at);
  if (!at.length || to - from >= 4 * at.length) return all;
  return all.concat(d3.range(from, to + 1).filter((x) => !at.includes(x)).map((x) => [MONTH[x % 12] + " " + Math.floor(x / 12), []]));
}
const sums = (rows, field, by) => !rows.length && (by === "sum" || by === "count") ? 0 : worked(rows, field, by);
// every: the label is the month monthly() gave.
const together = (rows, label, fields, every = false) => (every ? months(groups(rows, label)) : groups(rows, label)).map(([k, rs]) => ({[label]: k, ...Object.fromEntries(Object.entries(fields).map(([f, by]) => [f, sums(rs, f, by)]))}));
// A column for each of split's names: the known ones first, then those that came later. Of many, the five biggest and
// the others together, so that a bar is always the whole.
function across(rows, label, split, field, by, known, every = false) {
  const name = (r) => String(r[split] ?? none(split)), size = d3.rollup(rows.filter((r) => typeof r[field] === "number"), (rs) => d3.sum(rs, (r) => Math.abs(r[field])), name);
  let names = [...new Set([...known, ...size.keys()])];
  if (names.length > 6) { const top = names.slice().sort((a, b) => (size.get(b) || 0) - (size.get(a) || 0)).slice(0, 5); names = names.filter((n) => top.includes(n)); }
  const rest = [...size.keys()].some((n) => !names.includes(n)), of = (r) => names.includes(name(r)) ? name(r) : "Other";
  return (every ? months(groups(rows, label)) : groups(rows, label)).map(([k, rs]) => ({[label]: k, ...Object.fromEntries([...names, ...(rest && !names.includes("Other") ? ["Other"] : [])].map((n) => [n, rs.length ? worked(rs.filter((r) => of(r) === n), field, by) : sums(rs, field, by)]))}));
}
// Each of a few columns, one row for each: what they come to, or their average, the highest first.
const beside = (rows, fields, by, label, value) => fields.map((f) => ({[label]: f, [value]: worked(rows, f, by)})).sort((a, b) => (b[value] ?? -Infinity) - (a[value] ?? -Infinity));
// Months side by side as columns, one row for each month that has numbers: what all rows come to in it, beside what was
// planned for one.
const used = (rows, cols) => cols.filter((c) => numbers(rows, c).some((v) => v !== 0));
// Whether what was planned is for one of them: less than two and a half times what all rows came to in one, by the ones
// there are by now. Else it is for all of them together.
const forOne = (all, {cols, plan}) => { const on = used(all, cols), sum = (c) => d3.sum(numbers(all, c)); return !!plan && on.length > 0 && Math.abs(sum(plan)) < 2.5 * Math.abs(d3.mean(on, sum)); };
// (all: the rows without a filter, which say which months there are)
function turned(rows, A, all) {
  const each = forOne(all, A), a = each ? worked(rows, A.plan, "sum") : null;
  return used(all, A.cols).map((c) => { const n = worked(rows, c, "sum"); return {[A.word]: c, Total: n, ...(each ? {Planned: a, Over: round((n ?? 0) - (a ?? 0))} : {})}; });
}
// The same months added up for each row, and how far that is from what was planned for as many of them.
function soFar(rows, A, label, all) {
  const {cols, plan} = A, on = used(all, cols), each = forOne(all, A), total = (r) => round(d3.sum(numbers(on.map((c) => ({v: r[c]})), "v")));
  return rows.map((r) => { const real = total(r), planned = plan && typeof r[plan] === "number" ? round(r[plan] * (each ? on.length : 1)) : null; return {[label]: r[label], "So far": real, ...(plan ? {Planned: planned, Over: planned == null ? null : round(real - planned)} : {})}; });
}
function acrossOf(rows, A, label, all) {
  const on = used(all, A.cols), so = soFar(rows, A, label, all), real = worked(so, "So far", "sum"), plan = A.plan ? worked(so, "Planned", "sum") : null, most = d3.greatest(so.filter((r) => r.Over > 0), (r) => r.Over);
  return {from: on[0] ?? null, to: on.at(-1) ?? null, periods: on.length, real, plan, diff: plan == null ? null : round(real - plan), apart: plan == null ? null : Math.abs(round(real - plan)), most: most ? String(most[label]) : null, by: most ? most.Over : null, last: on.length ? worked(rows, on.at(-1), "sum") : null, mean: on.length ? round(real / on.length) : null, one: forOne(all, A) ? worked(rows, A.plan, "sum") : null};
}
const counted = (rows, field) => d3.groups(rows.filter((r) => r[field] != null), (r) => r[field]).map(([k, rs]) => ({[field]: k, rows: rs.length}));
// Each row with the month its day is in (Mar 2026), to add up by month.
const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
function monthly(rows, label, how, name) {
  return rows.map((r) => { const t = r[label] == null ? null : when(String(r[label]), how); return copied(r, {...r, [name]: t && t.y != null && t.of === 372 ? MONTH[Math.floor((t.n - 1) / 31)] + " " + t.y : null}); });
}
// A list with one month of days when its page was made, by now with more: from two months on its rows go by their month, as
// on a page made of them today (monthsOf in OpenRender's lib/turn-sheet.mjs). Not days that are periods of their own (one
// for each day, or week), short of two months of many a day. all: the rows without what is picked at the top, so a filter
// doesn't change it over. day: where a row keeps its day. Gone over once, it stays so while the page is open: which rows a
// figure comes from is found by leaving rows out, and one of another month isn't one of them.
const goneOver = new Set();
function bySpan(rows, all, label, how, day) {
  const of = (r) => { const t = r[label] == null ? null : when(String(r[label]), how); return t && t.y != null && t.of === 372 ? {t, m: Math.floor((t.n - 1) / 31), at: Date.UTC(t.y, Math.floor((t.n - 1) / 31), (t.n - 1) % 31 + 1) / 864e5} : null; };
  const days = all.map(of).filter(Boolean), s = [...new Set(days.map((d) => d.at))].sort((a, b) => a - b), steps = s.slice(1).map((v, i) => v - s[i]);
  const even = new Set(steps).size <= 1 || steps.every((x) => x === 1 || x === 3);
  if (!goneOver.has(day) && (days.length < 6 || days.length < 0.8 * all.filter((r) => r[label] != null).length || new Set(days.map((d) => d.t.y * 12 + d.m)).size < 2 || (even && !(s.length > 62 && days.length > s.length * 1.5)))) return rows;
  goneOver.add(day);
  return rows.map((r) => { const d = of(r); return copied(r, {...r, [day]: r[label], [label]: d ? MONTH[d.m] + " " + d.t.y : null}); });
}
const inMonths = (rows, label) => { const l = rows.map((r) => r[label]).filter((v) => v != null); return l.length > 0 && l.every((v) => { const [m, y, ...more] = String(v).split(" "); return !more.length && MONTH.includes(m) && String(+y) === y && y.length === 4; }); };
// Each row with the day its time is on (2026-03-04 09:12 is 2026-03-04), to add up by day.
const daily = (rows, label, name) => rows.map((r) => copied(r, {...r, [name]: r[label] == null ? null : String(r[label]).trim().replace(/(\\d)(?:T|,? )\\d{1,2}:\\d\\d.*$/i, "$1")}));
// What there is at a moment (a balance, stock) never adds up over days: each period keeps the one of its last day, or one
// for each shop. Of two on that day, the one the list has last (first, in a list with the newest on top).
function lastOf(rows, period, day, how, {fields, each}) {
  const at = rows.map((r) => { const t = r[day] == null ? null : when(String(r[day]), how); return t && t.y != null ? t.y * 372 + t.n + (t.at || 0) : null; });
  const days = at.filter((d) => d != null), down = days.length > 1 && days[0] > days.at(-1), out = rows.map((r) => copied(r, {...r}));
  for (const f of fields) {
    const last = new Map(), key = (r) => JSON.stringify([r[period], each ? r[each] : null, coinOf(others.get(r)?.coin)]), of = (r) => r[f] ?? others.get(r)?.at[f];
    rows.forEach((r, i) => { const b = last.get(key(r)); if (typeof of(r) === "number" && r[period] != null && (b == null || at[i] > at[b] || (at[i] === at[b] && !down))) last.set(key(r), i); });
    rows.forEach((r, i) => { if (typeof of(r) === "number" && last.get(key(r)) !== i) { out[i][f] = null; const o = others.get(out[i]); if (o) o.at[f] = null; } });
  }
  return out;
}
// The last day a period has rows for, said after it: the month may not be over.
function upTo(rows, label, at, {field, how}) {
  const d = inOrder([...new Set(rows.filter((r) => r[label] === at && r[field] != null).map((r) => String(r[field])))], how).at(-1);
  return d ? ", up to " + d : "";
}
// A list of members: the rows of who is still there, or all of them when that was asked for (or nobody else is left).
const HAS_LEFT = ${GONE}, SAYS_NO = ${NO}, WENT_BACK = ${BACK};
function hasLeft(r, {field, by, how}) {
  const v = r[field], t = v === true ? "yes" : v === false ? "no" : String(v ?? "").trim();
  if (!t) return false;
  if (by === "word") return HAS_LEFT.test(t);
  if (by === "back") return WENT_BACK.test(t);
  if (by === "active") return SAYS_NO.test(t);
  // a column for it: a day that has come, a yes, a cross
  const d = when(t, how), now = new Date();
  return !SAYS_NO.test(t) && !(d && d.y != null && d.of === 372 && d.y * 372 + d.n > now.getFullYear() * 372 + now.getMonth() * 31 + now.getDate());
}
function here(rows, g) {
  // (who has left is out unless asked for; what was refunded is in unless asked out)
  const out = (g.by === "back" ? dash.params().gone !== "out" : dash.params().gone) ? rows : rows.filter((r) => !hasLeft(r, g));
  return out.length ? out : rows;
}
// Amounts of one money: the rows, with nothing in the money's columns where a row is in another one than first, which they
// all were in when this page was made. What such a row has is kept beside it, for each().
const others = new WeakMap();      // row -> {coin, at: {its columns: its amounts}}
function inCoin(rows, by, first, money) {
  const other = (r) => coinOf(r[by]) !== coinOf(first);
  if (!rows.some((r) => coinOf(r[by]) && other(r))) return rows;
  return rows.map((r) => {
    if (!other(r)) return r;
    const out = {...r, ...Object.fromEntries(money.map((f) => [f, null]))};
    if (coinOf(r[by])) others.set(out, {coin: String(r[by]).trim(), at: Object.fromEntries(money.map((f) => [f, r[f]]))});
    return out;
  });
}
const copied = (r, out) => { const o = others.get(r); if (o) others.set(out, {coin: o.coin, at: {...o.at}}); return out; };
const signOf = (coin) => ({EUR: "€", USD: "$", GBP: "£"})[coinOf(coin)] || String(coin).trim();
// A headline, and where the amounts are in more than one money by now the same of each other one: amounts has them all.
function each(rows, m, first, made) {
  const coins = m.money ? [...new Map(rows.map((r) => others.get(r)?.coin).filter(Boolean).map((c) => [coinOf(c), c])).values()] : [];
  if (!coins.length) return made(rows, m);
  const out = made(rows, {...m, unit: signOf(first)}), of = (c) => rows.map((r) => { const o = others.get(r); return o && coinOf(o.coin) === coinOf(c) ? {...r, ...o.at} : {...r, [m.field]: null, ...(m.was ? {[m.was]: null} : {})}; });
  return {...out, compare: out.compare && signOf(first) + ": " + out.compare, amounts: [out, ...coins.map((c) => made(of(c), {...m, unit: signOf(c)}))].filter((x) => x.value != null).map((x) => shown(x.value, x))};
}
// Rows in the order of time of their labels, the ones without a label last.
function inTime(rows, label, how) {
  const no = none(label), labels = [...new Set(rows.map((r) => r[label] ?? no))].map(String), at = new Map([...inOrder(labels.filter((l) => l !== no), how), no].map((l, i) => [l, i]));
  return rows.slice().sort((a, b) => at.get(String(a[label] ?? no)) - at.get(String(b[label] ?? no)));
}

// How a number compares with the one before, in words.
function against(a, b, name, m) {
  if (a === b) return "the same as " + name;
  const way = (a > b ? "up" : "down") + " on " + name;
  if (m.unit === "%") return shown(Math.abs(a - b), m).slice(0, -1) + " points " + way;
  const part = Math.abs(a - b) / b * 100;
  return b > 0 && a >= 0 ? (part < 1 ? +part.toPrecision(1) : Math.round(part)) + "% " + way : "after " + shown(b, m) + " in " + name;
}
// One headline: the total (or average, or the latest), the highest, and how the last one compares with the one before.
// time says how the labels read as dates (see when), null when they are none.
${coinOf}
function headline(rows, label, m, time) {
  if (m.upto && m.upto.spans && !inMonths(rows, label)) m = {...m, upto: null};
  const each = together(rows, label, {...Object.fromEntries((m.from || []).map((f) => [f, "sum"])), [m.field]: m.by}, !!m.upto).filter((r) => r[m.field] != null);
  const dated = time ? inTime(each, label, time).filter((r) => r[label] !== none(label)) : [];
  // months still to come: a formula gives 0 where nothing is filled in yet
  while (m.from && dated.length > 1 && dated.at(-1)[m.field] === 0 && (!m.from.length || m.from.some((f) => dated.at(-1)[f] == null))) dated.pop();
  // a last period with half the rows or fewer of most periods before it has only begun: not compared, and said
  let begun = null;
  // (a balance is what it is on that day, however few rows its month has yet)
  if (!m.from && !m.alone && dated.length > 2) {
    const n = d3.rollup(rows, (v) => v.length, (r) => String(r[label] ?? "")), count = (r) => n.get(String(r[label])) || 0;
    const before = dated.slice(0, -1).map(count).filter(Boolean).sort((a, b) => a - b), most = before[before.length >> 1], c = count(dated.at(-1));
    if (most >= 2 && c * 2 <= most) { begun = {label: String(dated.at(-1)[label]), rows: c}; dated.pop(); }
  }
  const last = dated.at(-1), was = dated.at(-2), low = m.by === "sum" && each.length > 1 && each.every((r) => r[m.field] <= 0) && each.some((r) => r[m.field] < 0), top = (low ? d3.least : d3.greatest)(each, (r) => r[m.field]);       // (spending kept as amounts below nought: the lowest says where it went)
  const value = m.by === "last" ? last?.[m.field] ?? null : worked(rows, m.field, m.by);
  const no = rows.filter((r) => typeof r[m.field] === "string").length;
  // (several have the highest, everybody's fee of 40: none of them is named)
  const shared = !!top && each.length > 1 && each.filter((r) => r[m.field] === top[m.field]).length > 1;
  const out = {name: m.field, value, highest: top && !shared ? String(top[label]) : null, most: top ? top[m.field] : null, ...(shared ? {shared} : {}), ...(low ? {low} : {}), unit: m.unit, places: m.places, ...(m.digits == null ? {} : {digits: m.digits}), compare: "", missing: no ? no + " of " + rows.length.toLocaleString(FIGURES) + " rows " + (no > 1 ? "have" : "has") + " no number" : ""};
  if (m.asked) { const n = numbers(rows, m.field).length; out.compare = n.toLocaleString(FIGURES) + (n === 1 ? " answer" : " answers"); return out; }
  const before = m.was ? worked(rows, m.was, m.by) : null;
  if (m.was) out.compare = value == null || before == null ? "" : against(value, before, m.was, m);
  else if (last && was) out.compare = last[label] + (m.upto ? upTo(rows, label, last[label], m.upto) : "") + ": " + shown(last[m.field], m) + ", " + against(last[m.field], was[m.field], was[label], m) + (begun ? "; " + begun.label + " left out, with only " + begun.rows + " row" + (begun.rows === 1 ? "" : "s") : "");
  else if (top && !shared && each.length > 1 && m.by !== "count" && !m.quiet) {
    // a share too small to say anything (one product of 300: 1% of it) gives way to its number; a name with a comma in it
    // in quotes, so the number after it isn't read as part of it
    const share = m.by === "sum" && value > 0 && each.every((r) => r[m.field] >= 0) ? Math.round(top[m.field] / value * 100) : null, who = String(top[label]);
    out.compare = (low ? "Lowest: " : "Highest: ") + (who.includes(",") ? "“" + who + "”" : who) + (share == null || share < 5 ? ", " + shown(top[m.field], m) : ", " + share + "% of it");
  }
  return out;
}
// What came of a plan: both added up, how far over it (diff, less than 0 is under) and how far apart, and the label most over it.
function overBudget(rows, label, plan, real) {
  const a = worked(rows, real, "sum"), b = worked(rows, plan, "sum");
  let most = null;
  for (const [k, rs] of groups(rows, label)) { const x = worked(rs, real, "sum"), y = worked(rs, plan, "sum"); if (x != null && y != null && x - y > 0 && (!most || x - y > most.by)) most = {label: String(k), by: round(x - y)}; }
  const diff = a == null || b == null ? null : round(a - b);
  return {real: a, plan: b, diff, apart: diff == null ? null : Math.abs(diff), most: most ? most.label : null, by: most ? most.by : null};
}
// A number within a sentence, tied to the row and column it is: a press on it leads to its cells.
function tied(id, row, field, text, tag = "span") {
  const x = document.createElement(tag);
  x.dataset.source = id; x.dataset.row = row; x.dataset.field = field; x.textContent = text;
  return x;
}
function overLede(el, id, m) {
  const r = rowsFor(el, id)?.[0];
  if (!r) return;
  const b = (f) => tied(id, 0, f, r[f] == null ? "—" : shown(r[f], m), "b");
  const plan = /^\\p{Lu}\\p{Ll}*$/u.test(m.plan) ? m.plan.toLowerCase() : m.plan;
  const out = [m.field + " comes to ", b("real")];
  if (r.diff == null) out.push(".");
  else if (r.diff === 0) out.push(", just the " + plan + ".");
  else out.push(", ", b("apart"), (r.diff > 0 ? " over" : " under") + " the " + plan + " of ", b("plan"), ".");
  if (r.most) out.push(" Most over: " + r.most + ", by ", b("by"), ".");
  el.replaceChildren(...out);
}
function acrossLede(el, id, m) {
  const r = rowsFor(el, id)?.[0];
  if (!r) return;
  const b = (f) => tied(id, 0, f, r[f] == null ? "—" : shown(r[f], m), "b");
  const out = [(r.from === r.to ? String(r.from ?? "") : r.from + " to " + r.to) + " comes to ", b("real")];
  if (r.diff == null) out.push(...(r.periods === 1 ? ["."] : [", ", b("mean"), " a " + m.word + " on average."]));
  else if (r.diff === 0) out.push(", just the " + m.planned + ".");
  else out.push(", ", b("apart"), (r.diff > 0 ? " over" : " under") + " the " + m.planned + " of ", b("plan"), ".");
  if (r.most) out.push(" Most over: " + r.most + ", by ", b("by"), ".");
  el.replaceChildren(...out);
}
function acrossTile(el, id, which, m) {
  const r = rowsFor(el, id)?.[0];
  if (!r) return;
  const big = document.createElement("div"), note = document.createElement("p"), n = (f) => tied(id, 0, f, r[f] == null ? "—" : shown(r[f], m));
  big.className = "big"; note.className = "note";
  const over = (a, b) => (a > b ? " over the " : " under the ") + m.planned;
  if (which === "last") { big.append(n("last")); note.append(...(r.one == null || r.last == null ? [String(r.to ?? "")] : [String(r.to) + ": ", shown(Math.abs(round(r.last - r.one)), m) + over(r.last, r.one)])); }
  else if (which === "mean") { big.append(n("mean")); note.append(...(r.one == null ? [r.periods + " " + m.word + (r.periods === 1 ? "" : "s")] : ["the " + m.planned + " is ", n("one")])); }
  else { big.append(n("apart")); note.append(...(r.diff == null ? [""] : [(r.diff > 0 ? "over" : r.diff < 0 ? "under" : "on") + " the " + m.planned + " so far" + (r.plan ? ", " + Math.round(Math.abs(r.diff) / r.plan * 1000) / 10 + "%" : "")])); }
  el.replaceChildren(big, " ", note);
}
// How many answered yes, of all who answered.
function yesOf(rows, field, yes, sums) {
  const said = rows.filter((r) => r[field] != null && String(r[field]).trim() !== ""), n = said.filter((r) => String(r[field]).trim().toLowerCase() === yes.toLowerCase()).length;
  if (sums) { const add = (list) => round(d3.sum(numbers(list, sums))); return {yes: add(said.filter((r) => String(r[field]).trim().toLowerCase() === yes.toLowerCase())), of: add(said)}; }
  return {yes: n, of: said.length};
}
// What a table that stops short counts: the rows under it that aren't in it, or, once it has taken in more, only that.
function partNote(el, id, part) {
  const d = dash.data(id);
  if (d.status !== "ok") return;
  el.textContent = d.data.length > part.rows ? part.grown : part.now;
}
function needOf(rows, field, word, name, sums) {
  const all = rows.filter((r) => r[field] != null && String(r[field]).trim() !== ""), hit = all.filter((r) => String(r[field]).trim().toLowerCase() === word.toLowerCase());
  const add = (list) => list.reduce((s, r) => s + (typeof r[sums] === "number" ? r[sums] : 0), 0);
  return {count: hit.length, all: all.length, blank: rows.length - all.length, field, ...(sums ? {sum: add(hit), total: add(rows)} : {}), names: name ? hit.map((r) => r[name]).filter((v) => v != null && v !== "").map(String) : []};
}
function some(names, n) {
  const shown = names.slice(0, 3), more = n - shown.length;
  return shown.length ? (more > 0 ? shown.join("; ") + " and " + more.toLocaleString(FIGURES) + " more" : shown.length > 1 ? shown.slice(0, -1).join("; ") + " and " + shown.at(-1) : shown[0]) : "";
}
const comesTo = (id, r, look) => (look && r.sum != null ? [tied(id, 0, "sum", shown(r.sum, look)), " of the ", tied(id, 0, "total", shown(r.total, look)), ...(/^(total|totaal|gesamt|sum|som|summe)$/i.test(look.field.trim()) ? [] : [" in " + look.field])] : null);
function needLede(el, id, word, look, under = "", say) {
  const r = rowsFor(el, id)?.[0];
  if (!r) return;
  const n = (f, tag) => tied(id, 0, f, r[f].toLocaleString(FIGURES), tag), sum = comesTo(id, r, look);
  const blank = r.blank ? " " + (r.blank === 1 ? "1 row has" : r.blank.toLocaleString(FIGURES) + " rows have") + " no " + r.field + " yet." : "";
  const raw = " say " + word + (under ? " in “" + under + "”" : ""), of = say && say.things ? " " + say.things : "", says = say && say.many ? of + " " + (r.count === 1 ? say.one : say.many) : raw;
  if (!r.count) { el.replaceChildren("None of ", n("all"), (say && say.many && !under ? of + " " + say.one : raw) + " now." + blank); return; }
  // a few are named; of many, what they come to
  el.replaceChildren(n("count", "b"), " of ", n("all"), says + (r.names.length && r.count <= 5 ? ": " + some(r.names, r.count) : "") + (sum ? ", " : ""), ...(sum || []), "." + blank);
}
function needTile(el, id, look) {
  const r = rowsFor(el, id)?.[0];
  if (!r) return;
  const big = document.createElement("div"), note = document.createElement("p");
  big.className = "big"; big.append(tied(id, 0, "count", r.count.toLocaleString(FIGURES)), " of ", tied(id, 0, "all", r.all.toLocaleString(FIGURES)));
  note.className = "note"; note.append(...(!r.count ? ["None now"] : r.names.length && r.count <= 5 ? [some(r.names, r.count)] : comesTo(id, r, look) || (r.names.length && !r.names.every((x) => /^\\W?\\d+$/.test(x)) ? [some(r.names, r.count)] : [])));
  el.replaceChildren(big, " ", note);
}
function yesTile(el, id, yes, sums) {
  const r = rowsFor(el, id)?.[0];
  if (!r) return;
  const big = document.createElement("div"), note = document.createElement("p");
  big.className = "big"; big.append(tied(id, 0, "yes", r.yes.toLocaleString(FIGURES)), " of ", tied(id, 0, "of", r.of.toLocaleString(FIGURES)));
  note.className = "note"; note.textContent = r.of ? Math.round(r.yes / r.of * 100) + (sums ? "% of the " + sums.toLowerCase() : "% answered " + yes) : "Nobody answered yet";
  el.replaceChildren(big, " ", note);
}
// One row as a headline: its number in a column, against the column before.
function line(rows, label, m) {
  const r = rows.find((x) => String(x[label]) === m.row) || {}, a = r[m.field], b = r[m.was], number = typeof a === "number";
  return {name: m.row, value: a ?? null, unit: m.unit, places: m.places, compare: number && typeof b === "number" ? against(a, b, m.was, m) : "", missing: ""};
}

// ---------- drawn

const words = (el, text) => { const p = document.createElement("p"); p.className = "note"; p.textContent = text; el.replaceChildren(p); };
// The rows of a source, or null with what it is waiting for or what went wrong said in its place.
function rowsFor(el, id) {
  const d = dash.data(id);
  if (d.status === "ok") return d.data;
  words(el, d.status === "loading" ? "Loading…" : d.message || "This didn't load");
  return null;
}
// The headline, leading with the figure picked (the lead param) or the one it was made with.
const listed = (a) => a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a.at(-1);
function leadAt(leads, n) { const i = leads.findIndex((l) => l.name === dash.params().lead); return i < 0 ? n : i; }
function lede(el, leads, n) {
  const i = leadAt(leads, n), m = leads[i], d = dash.data("figures"), r = d.status === "ok" ? d.data[i] : null;
  const b = (f) => tied("figures", i, f, f === "value" && r?.amounts?.length ? listed(r.amounts) : !r || r[f] == null ? "—" : typeof r[f] === "number" ? shown(r[f], r) : r[f], "b");
  const first = m.by === "count" ? [b("value"), " " + (r?.value === 1 ? m.one : m.more) + "."] : m.by === "sum" ? /^(total|totaal|gesamt|sum|som|summe)$/i.test(m.name.trim()) ? ["The total is ", b("value"), "."] : [m.name + (/(?<![su])s$/i.test(m.name) ? " come to " : " comes to "), b("value"), " in all."] : m.by === "last" ? ["The latest " + m.name + " is ", b("value"), "."] : [m.name + " is ", b("value"), m.by === "mean" ? " on average." : " overall."];
  if ((m.by === "count" && !m.time) || r?.shared) { el.replaceChildren(...first); return; }
  el.replaceChildren(...first, ...(m.by === "count" ? [" Most in ", b("highest"), ": "] : [" The " + (r?.low ? "lowest " : "highest ") + (m.ends ? "month end " : "") + "is " + (m.of || ""), b("highest"), ", with "]), b("most"), ".");
}
function askedLede(el, id, whole) {
  const rows = rowsFor(el, id);
  if (!rows) return;
  const at = rows.findIndex((r) => r.Question === whole), rest = rows.map((r, i) => i).filter((i) => i !== at && rows[i].Average != null), b = (i) => tied(id, i, "Average", rows[i].Average == null ? "—" : shown(rows[i].Average, {digits: 1}), "b"), names = (i) => { const x = document.createElement("b"); x.textContent = rows[i].Question; return x; };
  const out = at < 0 ? [] : [whole + " is ", b(at), " on average."];
  if (rest.length > 1) out.push(" The highest is ", names(rest[0]), ", with ", b(rest[0]), "; the lowest ", names(rest.at(-1)), ", with ", b(rest.at(-1)), ".");
  el.replaceChildren(...out);
}
function leadPick(el, leads, n) {
  const i = leadAt(leads, n);
  el.replaceChildren("Lead with", ...leads.map((l, k) => {
    const x = document.createElement("button");
    x.type = "button"; x.textContent = l.name; x.setAttribute("aria-pressed", String(k === i));
    x.onclick = () => dash.setParams({ lead: k === n ? null : l.name });
    return x;
  }));
}
// How many rows are counted, and which are left out as totals; a row that could be read either way said first, as it
// is read, with one click for the other reading.
function countedNote(el, id, where = null) {
  const d = dash.data(id);
  if (d.status !== "ok") return;
  const rows = d.data, left = rows.left || [], doubt = rows.doubt || [], text = rows.text || [];
  // (one name that comes back is said once, with how many times: “Week total” (15 times))
  const names = (all) => { const l = [...new Set(all)], a = l.slice(0, 4).map((x) => { const k = all.filter((y) => y === x).length; return (x ? "“" + x + "”" : "a row without a name") + (k > 1 ? " (" + k + " times)" : ""); }).concat(l.length > 4 ? [(l.length - 4) + " more"] : []); return a.length < 3 ? a.join(" and ") : a.slice(0, -1).join(", ") + " and " + a.at(-1); };
  const num = (x) => (typeof x === "number" ? x.toLocaleString(FIGURES, { maximumFractionDigits: 10 }) : "");
  const parts = [];
  for (const x of doubt.slice(0, 3)) {
    const value = x.value == null ? "" : " " + num(x.value), sum = x.sum == null ? "" : ", though its rows add up to " + num(x.sum);
    parts.push((x.total ? "“" + x.name + "”" + value + " is left out as a total" + sum : "“" + x.name + "”" + value + " is counted as a row") + ". ");
    const b = document.createElement("button");
    b.type = "button"; b.className = "other"; b.textContent = x.total ? "Count it as a row" : "Leave it out as a total";
    b.addEventListener("click", () => { const now = (dash.params().other || []).map(String); dash.setParams({ other: now.includes(x.name) ? now.filter((y) => y !== x.name) : now.concat(x.name) }); });
    parts.push(b, " ");
  }
  const sure = left.filter((x) => !doubt.some((y) => y.total && y.name === x));
  const away = where && where.gone ? rows.filter((r) => hasLeft(r, where.gone)).length : 0, off = away < rows.length && !dash.params().gone ? away : 0, n = rows.length - off;
  parts.push(n.toLocaleString(FIGURES) + " row" + (n === 1 ? "" : "s") + " counted" + (sure.length ? "; left out as total" + (sure.length === 1 ? "" : "s") + ": " + names(sure) : "") + ".");
  if (away && away < rows.length) {
    const b = document.createElement("button"), many = away.toLocaleString(FIGURES);
    b.type = "button"; b.className = "other"; b.textContent = off ? "Count them too" : "Leave them out";
    b.addEventListener("click", () => dash.setParams({ gone: off ? "counted" : null }));
    parts.push(off ? " " + many + " who " + (away === 1 ? "has" : "have") + " left, by “" + where.gone.field + "”, " + (away === 1 ? "isn't" : "aren't") + " in the figures. " : " " + many + " of them " + (away === 1 ? "has" : "have") + " left, by “" + where.gone.field + "”. ", b);
  }
  const back = where && where.back, went = back ? rows.filter((r) => hasLeft(r, back)) : [];
  if (went.length) {
    const b = document.createElement("button"), out = dash.params().gone === "out", said = [...new Set(went.map((r) => String(r[back.field]).trim()))].slice(0, 2), one = went.length === 1, worth = shown(round(d3.sum(numbers(went, back.of.field))), back.of) + " of “" + back.of.field + "”";
    b.type = "button"; b.className = "other"; b.textContent = out ? "Count them too" : "Leave them out";
    if (one) b.textContent = out ? "Count it too" : "Leave it out";
    b.addEventListener("click", () => dash.setParams({ gone: out ? null : "out" }));
    parts.push(" " + went.length.toLocaleString(FIGURES) + (one ? " says " : " say ") + said.map((x) => "“" + x + "”").join(" or ") + ", " + worth + (one ? ", and is " : ", and are ") + (out ? "left out of the figures. " : "counted. "), b, " ");
  }
  const odd = otherWay(rows, where);
  // a link to the cell in the sheet: its tab, and the cell found there by what it shows
  const go = (x, look) => {
    const a = document.createElement("a"), sid = where && where.tabs ? where.tabs[x.tab != null ? x.tab : (rows.tabOf || [])[x.i] || 0] : null;
    a.textContent = "Show it in the sheet";
    a.target = "_blank";
    a.setAttribute("href", where && where.sheet ? "/a/" + encodeURIComponent(where.sheet) + "#" + (sid ? "sheet=" + encodeURIComponent(sid) + "&" : "") + "look=" + encodeURIComponent(look) : "#");
    return a;
  };
  if (text.length) {
    const x = text[0];
    parts.push(" " + (text.length === 1 ? "1 amount isn't a number" : text.length + " amounts aren't numbers") + ", so " + (text.length === 1 ? "it isn't" : "they aren't") + " counted: “" + x.t + "” (" + x.name + ")" + (text.length > 1 ? " and " + (text.length - 1) + " more" : "") + ". ", go(x, x.t));
  }
  if (odd.length) {
    const x = odd[0], sign = (v) => (v > 0 ? "+" : "−") + Math.abs(v).toLocaleString(FIGURES, { maximumFractionDigits: 2 });
    parts.push(" " + (odd.length === 1 ? "1 amount goes" : odd.length + " amounts go") + " the other way from the rest of its " + x.by + ", so " + (odd.length === 1 ? "it is" : "they are") + " netted: " + x.group + " " + sign(x.v) + (odd.length > 1 ? " and " + (odd.length - 1) + " more" : "") + (x.v > 0 ? " (a refund, or income without a rule?)" : "") + ". ", go(x, String(x.v)));
  }
  // rows that came later in another money than the ones there were
  const there = where && where.gone ? here(rows, where.gone) : rows, coins = where && where.coin ? [...new Set(there.map((r) => r[where.coin]).filter((v) => typeof v === "string" && v.trim()).map((v) => v.trim().toUpperCase()))] : [];
  const news = where && where.coins ? coins.filter((c) => !where.coins.some((x) => coinOf(x) === coinOf(c))) : [];
  const later = !!where && !where.coins && coins.some((c) => coinOf(c) !== coinOf(where.first ?? coins[0]));
  const bare = where && (where.coins || (later && where.first)) ? there.filter((r) => typeof r[where.amount] === "number" && !coinOf(r[where.coin])) : [];
  if (news.length) parts.push(" “" + where.coin + "” has " + news.join(", ") + " now as well: what is in " + (news.length > 1 ? "those" : "it") + " isn't in the totals here.");
  if (later) { const more = coins.filter((c) => coinOf(c) !== coinOf(where.first)); parts.push(" “" + where.coin + "” has " + listed(more) + " now as well: " + (more.length > 1 ? "each has a total of its own" : "it has a total of its own") + ", and the charts are of what is in " + where.first + "."); }
  if (bare.length) parts.push(" " + (bare.length === 1 ? "1 row has no “" + where.coin + "”: its " : bare.length.toLocaleString(FIGURES) + " rows have no “" + where.coin + "”: their ") + "“" + where.amount + "” isn't in the totals here.");
  // amounts with another sign than the column had
  const signs = !where || !where.units ? [] : Object.keys(where.units).map((f) => [f, [...new Set(where.from.flatMap((k) => (dash.data(k).meta?.coins || {})[f] || []))].filter((c) => coinOf(c) !== coinOf(where.units[f]))]).filter(([, l]) => l.length);
  for (const [f, l] of signs.slice(0, 2)) parts.push(" “" + f + "” has amounts in " + listed(l) + " now among those in " + where.units[f] + ": they are added up as they are.");
  // the same row twice, in a table where a column names each row
  const had = new Set(), twice = !where || !where.names ? [] : rows.filter((r) => { const k = JSON.stringify(Object.keys(r).sort().map((c) => r[c])), again = r[where.names] != null && had.has(k); had.add(k); return again; }).map((r) => String(r[where.names]));
  if (twice.length) parts.push(" " + names(twice) + (twice.length === 1 ? " is" : " are") + " there twice, the same in every column, and count" + (twice.length === 1 ? "s" : "") + " twice.");
  el.hidden = !left.length && !doubt.length && !text.length && !odd.length && !twice.length && !news.length && !bare.length && !later && !away && !went.length && !signs.length;
  el.replaceChildren(...parts);
}
// In a column of categories, an amount whose sign is the other one from most in its category (a refund among groceries,
// income in Other): [{by, group, field, v, i}]
function otherWay(rows, where) {
  const out = [];
  for (const by of (where && where.by) || []) for (const f of where.fields || []) {
    const groups = new Map();
    rows.forEach((r, i) => { const v = r[f], g = r[by]; if (typeof v !== "number" || !v || g == null || g === "") return; if (!groups.has(g)) groups.set(g, []); groups.get(g).push({ v, i }); });
    for (const [g, l] of groups) {
      const plus = l.filter((x) => x.v > 0), minus = l.filter((x) => x.v < 0), few = plus.length < minus.length ? plus : minus.length < plus.length ? minus : [];
      for (const x of few) out.push({ by: by.toLowerCase(), group: String(g), field: f, v: x.v, i: x.i });
    }
    if (out.length) return out;
  }
  return out;
}
function figure(el, i, field) {
  const d = dash.data("figures"), r = d.status === "ok" ? d.data[i] : null;
  // in more than one money: one under the other in a tile, in a row in a sentence
  if (field === "value" && r?.amounts?.length) {
    if (el.tagName === "B") el.textContent = listed(r.amounts);
    else el.replaceChildren(...r.amounts.map((t) => { const x = document.createElement("div"); x.textContent = t; return x; }));
    return;
  }
  el.textContent = !r || r[field] == null ? (field === "compare" || field === "missing" ? "" : "—") : typeof r[field] === "number" ? shown(r[field], r) : r[field];
}
function choices(el, id, field, name) {
  const d = dash.data(id), now = String(dash.params()[name] || "");
  const all = d.status === "ok" ? [...new Set(d.data.map((r) => r[field]).filter((v) => v != null).map(String))].sort(d3.ascending) : [];
  // the same names stay as they are: somebody may be going through them
  if (JSON.stringify(Array.from(el.children).map((o) => o.value)) !== JSON.stringify(["", ...all])) el.replaceChildren(...["", ...all].map((v) => { const o = document.createElement("option"); o.value = v; o.textContent = v || "All"; return o; }));
  for (const o of Array.from(el.children)) o.selected = o.value === now;
  el.onchange = () => dash.setParams({[name]: el.value});
}
const MOST = 1000;
// near: the columns that go first where the table is narrow (a phone), the others after them as they are
function rowsInto(el, id, cols, key, words, first, near) {
  const box = el.closest?.(".scroll"), heads = el.parentElement?.querySelector?.("thead tr"), at = box?.clientWidth || 0;
  if (near && heads && at) {
    const place = (f) => { const i = at < 480 ? near.indexOf(f) : -1; return i < 0 ? near.length + cols.findIndex((c) => c.field === f) : i; };
    heads.replaceChildren(...Array.from(heads.children).sort((a, b) => place(a.dataset.field) - place(b.dataset.field)));
    cols = cols.slice().sort((a, b) => place(a.field) - place(b.field));
  }
  const d = dash.data(id), asks = (r) => String(r[first.field] ?? "").trim().toLowerCase() === first.word.toLowerCase(), rows = d.status !== "ok" ? [] : first ? [...d.data.filter(asks), ...d.data.filter((r) => !asks(r))] : d.data;
  const line = (text) => { const tr = document.createElement("tr"), td = document.createElement("td"); td.colSpan = cols.length; td.className = "note"; td.textContent = text; tr.append(td); return tr; };
  if (d.status !== "ok") { el.replaceChildren(line(d.status === "loading" ? "Loading…" : d.message || "This didn't load")); return; }
  const out = rows.slice(0, MOST).map((r) => {
    const tr = document.createElement("tr");
    if (key.length) tr.dataset.key = key.map((k) => encodeURIComponent(String(r[k] ?? ""))).join(",");
    for (const c of cols) { const td = document.createElement("td"), v = r[c.field]; td.textContent = v === true ? "Yes" : v === false ? "No" : shown(v, c.signs ? {...c, unit: c.signs[who(r, {cols: cols.map((x) => x.field), words})] || ""} : c.coin && coinOf(r[c.coin]) && coinOf(r[c.coin]) !== coinOf(c.first) ? {...c, unit: signOf(r[c.coin])} : c); if (typeof v === "number") td.className = "num"; else if (td.textContent.length < 17) td.className = "short"; if (c === cols[0] && td.textContent && (typeof v !== "number" || key.includes(c.field))) td.setAttribute("role", "rowheader"); tr.append(td); }
    return tr;
  });
  if (!rows.length) out.push(line("No rows"));
  if (rows.length > MOST) out.push(line("The first " + MOST.toLocaleString(FIGURES) + " of " + rows.length.toLocaleString(FIGURES) + " rows"));
  el.replaceChildren(...out);
  const under = box?.nextElementSibling;
  if (under?.classList.contains("under")) under.hidden = !(box.scrollHeight > box.clientHeight + 8);
}
// Cells as they stand in the sheet: text with its format, and a number that has none.
// read: the sheet's tables this page reads; cells one of them has taken in since are in its rows already, so not here too
function cells(el, id, read = []) {
  const d = dash.data(id);
  if (d.status !== "ok") { rowsFor(el, id); return; }
  const twice = read.includes(d.meta?.within), box = el.closest("#also");
  el.hidden = twice;
  if (el.nextElementSibling?.classList.contains("note")) el.nextElementSibling.hidden = twice;
  if (box) box.hidden = [...box.querySelectorAll(".cells")].every((x) => x.hidden);
  if (twice) { el.replaceChildren(); return; }
  // a number in a column with cents keeps as many places as the others in it (343,702.30 under 41,799.25)
  // (a number with a look in the sheet shows that: € 1,234.50, 25.0%; the value itself is what charts read)
  const looks = d.meta?.looks || [], rows = d.data.map((r) => d.columns.map((c) => r[c])), places = d.columns.map((n, i) => Math.min(2, Math.max(0, ...rows.map((r, k) => (typeof r[i] === "number" && looks[k]?.[n] == null ? (String(r[i]).split(".")[1] || "").length : 0)))));
  const text = (v, i, k) => looks[k]?.[d.columns[i]] ?? shown(v, {places: places[i] || 0}), number = (v) => typeof v === "number" || /^[-(]?[$€£¥]? ?\\d[\\d.,]*[%)]?$/.test(v || "");
  if (rows.every((r) => r.filter((v) => v != null && v !== "").length <= 1)) {
    el.replaceChildren(...rows.map((r, k) => { const p = document.createElement("p"), j = r.findIndex((v) => v != null && v !== ""); p.textContent = j < 0 ? "" : text(r[j], j, k); return p; }));
    return;
  }
  const t = document.createElement("table"), b = document.createElement("tbody");
  t.append(b);
  rows.forEach((r, k) => { const tr = document.createElement("tr"); b.append(tr); r.forEach((v, i) => { const td = document.createElement("td"); tr.append(td); td.textContent = text(v, i, k); if (number(v)) td.className = "num"; }); });
  el.replaceChildren(t);
}

// ---------- charts: columns, bars, line, area, pie, scatter

// how wide a text is drawn, px high, in the page's font (a guess where nothing measures it); cut to a width with …
const wide = (text, px = 13) => {
  if (wide.c === undefined) { try { wide.c = document.createElement("canvas").getContext("2d") || null; wide.f = getComputedStyle(document.body).fontFamily || "sans-serif"; } catch { wide.c = null; } }
  if (!wide.c) return String(text).length * px * 0.62;
  wide.c.font = px + "px " + wide.f;
  return wide.c.measureText(String(text)).width;
};
const fit = (text, w, px = 13) => { if (wide(text, px) <= w) return text; let n = text.length; while (n > 4 && wide(text.slice(0, n - 1).trimEnd() + "…", px) > w) n--; return text.slice(0, Math.max(3, n - 1)).trimEnd() + "…"; };
// time: the rows go in the order their labels have in time. split: a series for each name the rows hold, these first.
// until: the label of the last row it shows.
// Months against a budget: over or under it one by one, or, where it is for all of them together, what each came to. The
// title goes with it, unless somebody gave it another.
function chartOf(el, id, {or, ...it}) {
  const rows = rowsFor(el, id);
  if (!rows) return;
  const over = rows.some((r) => r.Over != null), now = !rows.length || over === (it.series[0].field === "Over") ? it : {...it, ...or}, h = el.closest("section")?.querySelector("h2, h3");
  if (h && h.textContent !== now.title && [it.title, or.title].includes(h.textContent)) h.textContent = now.title;
  chart(el, id, now);
}
function chart(el, id, {type, label, series, stack, most, title, time, split, until, spans, full: scale}) {
  let rows = rowsFor(el, id);
  if (!rows) return;
  // (a line of days that goes by months now: a column for each, as long as there are few)
  if (spans && type === "line" && !split && rows.length <= 14 && inMonths(rows, label)) type = "columns";
  const name = (r, i) => label == null ? String(i + 1) : String(r[label] ?? none(label));
  if (split && rows.length) { const own = Object.keys(rows[0]).filter((k) => k !== label); series = [...split.filter((n) => own.includes(n)), ...own.filter((n) => !split.includes(n) && n !== "Other"), ...own.filter((n) => !split.includes(n) && n === "Other")].map((n) => ({...series[0], field: n})); }
  if (until != null) { const end = rows.map((r) => r[label]).lastIndexOf(until); if (end >= 0) rows = rows.slice(0, end + 1); }
  if (time) rows = inTime(rows, label, time);
  const there = rows;
  rows = rows.filter((r) => series.some((s) => typeof r[s.field] === "number"));
  if (!rows.length) { words(el, "No numbers to draw"); return; }
  // one without a number is left out, and the others keep their colour (k)
  series = series.map((s, k) => ({...s, k})).filter((s) => rows.some((r) => typeof r[s.field] === "number"));
  const unit = series.every((s) => s.unit === series[0].unit) ? series[0].unit : "";
  const color = (i) => dash.colors[i % dash.colors.length];
  const W = Math.max(260, el.clientWidth || 600);
  // over what was planned stands out from under it, by its sign and its colour
  const plus = (s, v, text) => (s.over && v > 0 ? "+" : "") + text, tint = (s, v) => color(s.over && v > 0 ? 1 : s.k);
  const say = (s, v) => (series.length > 1 ? s.field + ": " : "") + plus(s, v, shown(v, s));
  const svg = (H) => d3.create("svg").attr("width", W).attr("height", H).attr("viewBox", [0, 0, W, H]).attr("role", "img");
  const quiet = (g) => { g.selectAll("text").attr("fill", "var(--color-fg-muted)").attr("font-size", 12).attr("font-family", "var(--font-sans)"); g.selectAll("line,path").style("stroke", "var(--cds-chart-grid)"); return g; };
  const val = (r, s) => typeof r[s.field] === "number" ? r[s.field] : 0;
  // what is stacked above nought, and what below it
  const up = (r) => d3.sum(series, (s) => Math.max(0, val(r, s))), down = (r) => d3.sum(series, (s) => Math.min(0, val(r, s)));
  // lines don't stand on each other, as in the sheet, and areas that cross nought can't
  if (type === "line" || (stack && type === "area" && rows.some((r) => down(r) < 0))) { type = "line"; stack = false; }
  const parts = [];
  const keys = (names, k = (i) => i) => { const d = document.createElement("div"); d.className = "keys"; names.forEach((n, i) => { const s = document.createElement("span"), dot = document.createElement("i"); dot.style.background = color(k(i)); s.append(dot, n); d.append(s); }); parts.push(d); };
  // The drawing goes in, and what it draws is said, from the same rows: gone are the ones with no number in them.
  const done = (g, kind, list, {gone = [], of = series, total, ...more} = {}) => {
    const told = [...list, ...gone], cell = (v, s) => v == null ? "" : shown(v, s);
    const says = dash.describe(el, {type: kind, title, ...(stack && of.length > 1 ? {stacked: true} : {})}, {labels: told.map(name), over: label || "", ...(total ? {of: total} : {}), ...more,
      series: of.map((s) => ({name: s.field, unit: s.unit || "", values: told.map((r) => typeof r[s.field] === "number" ? r[s.field] : null), cells: told.map((r) => cell(r[s.field], s))}))});
    g.attr("aria-label", says || title);
    el.replaceChildren(...parts, g.node());
  };
  // all rows in their order, the ones without a number too; without labels a row is called by its place among the drawn ones
  const whole = label == null ? rows : there;

  if (type === "pie") {
    const s = series[0], big = rows.filter((r) => val(r, s) > 0).sort((a, b) => val(b, s) - val(a, s)), rest = big.slice(7);
    const all = rest.length > 1 ? [...big.slice(0, 7), {[label]: "Other", [s.field]: d3.sum(rest, (r) => val(r, s))}] : big;
    const sum = d3.sum(all, (r) => val(r, s)), H = 260, g = svg(H), R = H / 2 - 6;
    const share = (r) => Math.round(val(r, s) / sum * 100) + "%";
    keys(all.map((r, i) => name(r, i) + ", " + shown(val(r, s), s) + (all.length > 1 ? ", " + share(r) : "")));
    const arcs = d3.pie().sort(null).value((r) => val(r, s))(all), arc = d3.arc().innerRadius(R * .58).outerRadius(R);
    const c = g.append("g").attr("transform", "translate(" + W / 2 + "," + H / 2 + ")");
    c.selectAll("path").data(arcs).join("path").attr("d", arc).attr("fill", (d, i) => color(i)).attr("stroke", "var(--color-panel)").attr("stroke-width", 2).append("title").text((d, i) => name(d.data, i) + ": " + shown(val(d.data, s), s) + " (" + share(d.data) + ")");
    // its share on a slice with room for it, as the name beside it has: the colour isn't all that ties them
    if (all.length > 1) arcs.filter((d) => val(d.data, s) / sum >= .07).forEach((d) => c.append("text").attr("transform", "translate(" + arc.centroid(d) + ")").attr("dy", ".35em").attr("text-anchor", "middle").attr("font-size", 12).attr("font-weight", 600).attr("fill", "var(--color-fg)").attr("stroke", "var(--color-panel)").attr("stroke-width", 4).attr("stroke-linejoin", "round").attr("paint-order", "stroke").text(share(d.data)));
    done(g, "pie", all, {of: [s], gone: rows.filter((r) => typeof r[s.field] === "number" && r[s.field] <= 0)});
    return;
  }
  // lines, areas and stacked columns have their names at the end, beside what they name; on a phone over the chart
  const named = series.length > 1 && W >= 420 && (type === "line" || type === "area" || (type === "columns" && stack));
  if (series.length > 1 && !(named && type === "columns" && series.every((s) => val(rows.at(-1), s)))) keys(series.map((s) => s.field), (i) => series[i].k);

  if (type === "bars") {
    if (most || series.length === 1) rows = rows.slice().sort((a, b) => val(b, series[0]) - val(a, series[0]));
    const full = rows.length;
    if (most) rows = rows.slice(0, most);
    const thick = series.length > 1 && !stack ? 12 * series.length + 14 : 30, H = rows.length * thick + 4;
    const left = Math.min(W * .4, 16 + d3.max(rows, (r, i) => wide(name(r, i)))), g = svg(H);
    const sums = rows.map((r) => stack ? up(r) : d3.max(series, (s) => val(r, s)));
    const x = d3.scaleLinear().domain([Math.min(0, d3.min(rows, (r) => stack ? down(r) : d3.min(series, (s) => val(r, s)))), Math.max(d3.max(sums), scale || 0) || 1]).range([left, W - 64]);
    rows.forEach((r, i) => {
      const y = i * thick, row = g.append("g");
      row.append("text").attr("x", left - 8).attr("y", y + thick / 2).attr("dy", ".35em").attr("text-anchor", "end").attr("fill", "var(--color-fg)").attr("font-size", 13).text(fit(name(r, i), left - 8)).append("title").text(name(r, i));
      const at = [0, 0];
      series.forEach((s, k) => {
        const v = val(r, s), side = v < 0 ? 1 : 0, each = stack ? thick - 12 : (thick - 12) / series.length, a = stack ? at[side] : 0, b = a + v;
        row.append("rect").datum({data: r, key: s.field}).attr("x", Math.min(x(a), x(b))).attr("y", y + 6 + (stack ? 0 : k * each)).attr("width", Math.max(1, Math.abs(x(b) - x(a)) - (stack ? 1 : 0))).attr("height", each - (series.length > 1 && !stack ? 1 : 0)).attr("rx", 3).attr("fill", tint(s, v)).append("title").text(name(r, i) + ", " + say(s, r[s.field]));
        at[side] += v;
      });
      if (stack || series.length === 1) row.append("text").attr("x", Math.max(x(at[0]), x(0)) + 6).attr("y", y + thick / 2).attr("dy", ".35em").attr("fill", "var(--color-fg-muted)").attr("font-size", 12).text(plus(series[0], r[series[0].field], shown(stack ? round(at[0] + at[1]) : r[series[0].field], series[0])));
    });
    done(g, "column", rows, rows.length < full ? {total: full} : {gone: label == null ? [] : there.filter((r) => !rows.includes(r))});
    return;
  }

  const side = named ? Math.min(W * .28, 14 + 6.6 * d3.max(series, (s) => s.field.length)) : 12;
  // (columns have their number over them: the highest needs room for it)
  const H = 280, at = {t: type === "columns" && series.length === 1 ? 20 : 12, r: side, b: 30, l: 12}, g = svg(H);
  const names = (list) => {
    const ys = [];
    list.sort((a, b) => a.y - b.y).forEach(({y}, i) => ys.push(Math.max(y, i ? ys[i - 1] + 14 : at.t)));
    const over = Math.max(0, ys.at(-1) - (H - at.b));
    list.forEach(({s}, i) => g.append("text").attr("x", W - side + 6).attr("y", ys[i] - over).attr("dy", ".35em").attr("font-size", 12).attr("fill", "var(--color-fg-muted)").text(fit(s.field, side - 6)));
  };
  const xs = type === "scatter" ? rows.map((r) => r[label]).filter((v) => typeof v === "number") : null;
  const heights = rows.map((r) => stack ? up(r) : d3.max(series, (s) => val(r, s)));
  const lows = rows.map((r) => stack ? down(r) : d3.min(series, (s) => typeof r[s.field] === "number" ? r[s.field] : Infinity));
  // Columns and areas start at nought; a line may start higher, where its numbers are.
  const low = d3.min(lows), high = d3.max(heights), near = (type === "line" || type === "scatter") && low > 0 && high - low < high * .35;
  const y = d3.scaleLinear().domain([near ? low - (high - low) * .15 : Math.min(0, low), high > 0 ? high : low < 0 ? 0 : 1]).nice(5).range([H - at.b - (type === "columns" && series.length === 1 && low < 0 ? 16 : 0), at.t]);       // (a column below nought has its number under it, over the names)
  at.l = 14 + 7 * d3.max(y.ticks(5), (v) => short(v, unit).length);
  const axis = quiet(g.append("g").attr("transform", "translate(" + at.l + ",0)").call(d3.axisLeft(y).ticks(5).tickSize(-(W - at.l - at.r)).tickFormat((v) => short(v, unit))));
  axis.select(".domain").remove();
  if (type === "scatter") {
    const x = d3.scaleLinear().domain(d3.extent(xs)).nice().range([at.l + 10, W - at.r - 6]);
    quiet(g.append("g").attr("transform", "translate(0," + (H - at.b) + ")").call(d3.axisBottom(x).ticks(6).tickSize(0).tickPadding(10).tickFormat((v) => short(v)))).select(".domain").remove();
    series.forEach((s, k) => rows.forEach((r) => { if (typeof r[label] === "number" && typeof r[s.field] === "number") g.append("circle").datum({data: r, key: s.field}).attr("cx", x(r[label])).attr("cy", y(r[s.field])).attr("r", 4.5).attr("fill", color(s.k)).attr("fill-opacity", .75).append("title").text(label + " " + shown(r[label]) + ", " + s.field + " " + shown(r[s.field], s)); }));
    const dots = rows.filter((r) => typeof r[label] === "number");
    done(g, "scatter", dots, {of: [{field: label}, ...series], labels: dots.map((_, i) => String(i + 1)), xNumbers: dots.map((r) => r[label]), x: label});
    return;
  }
  const marks = rows.map((_, i) => i);
  const x = type === "columns" ? d3.scaleBand().domain(marks).range([at.l, W - at.r]).paddingInner(.28).paddingOuter(.14) : d3.scalePoint().domain(marks).range([at.l + 8, W - at.r - 8]);
  const mid = (i) => x(i) + (type === "columns" ? x.bandwidth() / 2 : 0);
  const slot = (W - at.l - at.r) / rows.length, longest = d3.max(rows, (r, i) => wide(name(r, i).slice(0, 16), 12)) + 6, every = Math.max(1, Math.ceil(longest / slot));
  const under = g.append("g");
  // the last one always has its name
  const runs = rows.map((r, i) => i).filter((i) => !i || name(rows[i], i) !== name(rows[i - 1], i - 1)), again = runs.length < rows.length;
  // the first and the last stand under their points as the others do, turned inward only where they would run off the edge;
  // the one beside it then goes when they would touch
  const half = (i) => (Math.min(16, name(rows[i], i).length) * 7) / 2, end = rows.length - 1;
  const anchor = (i) => i === end && mid(i) + half(i) > W - 2 ? "end" : type !== "columns" && i === 0 && mid(i) - half(i) < 2 ? "start" : "middle";
  const tight = (i) => i !== end && i + every >= end && anchor(end) === "end" && mid(end) - 2 * half(end) < mid(i) + half(i) + 6;
  rows.forEach((r, i) => { if (!tight(i) && (again ? runs.includes(i) && runs.indexOf(i) % Math.max(1, Math.ceil(every * runs.length / rows.length)) === 0 : (rows.length - 1 - i) % every === 0)) under.append("text").attr("x", mid(i)).attr("y", H - at.b + 18).attr("text-anchor", anchor(i)).text(fit(name(r, i), Math.max(longest, slot * every), 12)); });
  quiet(under);
  if (type === "columns") {
    const v = (i) => val(rows[i], series[0]), far = (i, j) => Math.abs(i - j) * slot > 40 || v(i) * v(j) < 0;
    // (cents beside cents: 5.60 and 6.15, as in the table, not 5.6)
    const cents = series[0].digits == null && series[0].places >= 2 && rows.some((r) => !Number.isInteger(val(r, series[0])));
    const over = (n) => cents && Math.abs(n) < (slot > 52 ? 1000 : 100) ? shown(n, series[0]) : short(series[0].digits != null ? +n.toFixed(series[0].digits) : n, unit);
    const marked = new Set(rows.length > 14 && slot <= 34 ? [] : slot > 34 && rows.length <= 14 ? marks : [d3.greatest(marks, v), d3.least(marks, v), rows.length - 1].filter((i, n, all) => (n !== 1 || v(i) < 0) && all.slice(0, n).every((j) => j !== i && far(i, j))));
    const bw = Math.min(x.bandwidth(), 64), each = stack ? bw : bw / series.length, last = [];
    rows.forEach((r, i) => {
      const ends = [0, 0];
      series.forEach((s, k) => {
        if (typeof r[s.field] !== "number") return;
        const side = r[s.field] < 0 ? 1 : 0, a = stack ? ends[side] : 0, b = a + r[s.field];
        g.append("rect").datum({data: r, key: s.field}).attr("x", mid(i) - bw / 2 + (stack ? 0 : k * each)).attr("y", Math.min(y(a), y(b))).attr("width", Math.max(1, each - (series.length > 1 && !stack ? 2 : 0))).attr("height", Math.max(0, Math.abs(y(a) - y(b)) - (stack && k ? 1 : 0))).attr("rx", Math.min(3, each / 4)).attr("fill", tint(s, r[s.field])).append("title").text(name(r, i) + ", " + say(s, r[s.field]));
        if (i === rows.length - 1) last.push({s, y: (y(a) + y(b)) / 2});
        ends[side] = b;
      });
      if (series.length === 1 && marked.has(i)) g.append("text").attr("x", mid(i)).attr("y", val(r, series[0]) < 0 ? y(val(r, series[0])) + 14 : y(val(r, series[0])) - 5).attr("text-anchor", "middle").attr("font-size", 12).attr("fill", "var(--color-fg-muted)").text(plus(series[0], val(r, series[0]), over(val(r, series[0]))));
    });
    g.append("line").attr("x1", at.l).attr("x2", W - at.r).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "var(--cds-chart-axis)");
    if (named && last.length) names(last);
  } else {
    let base = rows.map(() => 0);
    const last = [];
    series.forEach((s, k) => {
      const has = (i) => typeof rows[i][s.field] === "number", top = (i) => (stack ? base[i] : 0) + val(rows[i], s), under = base;
      if (type === "area") g.append("path").attr("d", d3.area().defined(has).x(mid).y0((i) => y(stack ? under[i] : Math.max(0, y.domain()[0]))).y1((i) => y(top(i)))(marks)).attr("fill", color(s.k)).attr("fill-opacity", stack ? .55 : .18);
      g.append("path").attr("d", d3.line().defined(has).x(mid).y((i) => y(top(i)))(marks)).attr("fill", "none").attr("stroke", color(s.k)).attr("stroke-width", 2).attr("stroke-linejoin", "round");
      marks.filter(has).forEach((i) => g.append("circle").datum({data: rows[i], key: s.field}).attr("cx", mid(i)).attr("cy", y(top(i))).attr("r", rows.length > 40 ? 5 : 3.5).attr("fill", rows.length > 40 ? "transparent" : color(s.k)).append("title").text(name(rows[i], i) + ", " + say(s, rows[i][s.field])));
      const tip = marks.filter(has).at(-1);
      last.push({s, y: stack && type === "area" ? (y(under[tip]) + y(top(tip))) / 2 : y(top(tip))});
      if (stack) base = marks.map(top);
    });
    if (named) names(last);
  }
  done(g, type === "columns" ? "bar" : type, whole);
}
`;
