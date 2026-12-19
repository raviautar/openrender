// Text functions. "docs": the example and its result are on the function's page at support.microsoft.com.
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet, calc, table } from "./sheet-fn.mjs";

const NA = "#N/A", VALUE = "#VALUE!";

table("characters and their numbers", [["é"], [null], ["\tMonthly report\n"], [19], ["=1/0"]], [
  ["=CHAR(65)", "A"], ["=CHAR(33)", "!"], ["=CODE(\"A\")", 65], ["=CODE(\"!\")", 33],                              // docs
  ["=UNICHAR(66)", "B"], ["=UNICHAR(32)", " "], ["=UNICHAR(0)", VALUE], ["=UNICODE(\" \")", 32], ["=UNICODE(\"B\")", 66],      // docs
  ["=CLEAN(A3)", "Monthly report"],                                                                          // docs
  ["=CHAR(128)", "€"], ["=CHAR(150)", "–"], ["=CHAR(233)", "é"], ["=CODE(A1)", 233], ["=CODE(\"€uro\")", 128], ["=CODE(\"漢\")", 63],
  ["=CHAR(0)", VALUE], ["=CHAR(256)", VALUE], ["=CHAR(65.9)", "A"], ["=CODE(\"\")", VALUE], ["=CODE(A2)", VALUE], ["=CHAR({65,66})", [["A", "B"]]],
  ["=UNICHAR(128512)", "😀"], ["=UNICODE(\"😀\")", 128512], ["=UNICHAR(55296)", NA], ["=UNICHAR(1114112)", VALUE],
  ["=T(\"Rainfall\")", "Rainfall"], ["=T(A4)", ""], ["=T(TRUE)", ""],                                              // docs
  ["=T(A5)", "#DIV/0!"], ["=LEN(CLEAN(UNICHAR(127)))", 1],
  ["=ASC(\"ＥＸＣＥＬ　１\")", "EXCEL 1"], ["=DBCS(\"EXCEL\")", "ＥＸＣＥＬ"], ["=DBCS(\"ｶﾞｷﾞﾌﾟｱ\")", "ガギプア"], ["=ASC(\"ガギプア\")", "ｶﾞｷﾞﾌﾟｱ"], ["=ASC(\"漢字\")", "漢字"],
]);

table("REPLACE and the ones that count bytes", [["abcdefghijk"], [2009], [123456], ["Profit Margin"]], [
  ["=REPLACE(A1,6,5,\"*\")", "abcde*k"], ["=REPLACE(A2,3,2,\"10\")", "2010"], ["=REPLACE(A3,1,3,\"@\")", "@456"],      // docs
  ["=REPLACE(A4,SEARCH(\"margin\",A4),6,\"Amount\")", "Profit Amount"],                                        // docs, SEARCH
  ["=REPLACE(A1,99,5,\"!\")", "abcdefghijk!"], ["=REPLACE(A1,1,0,\"x\")", "xabcdefghijk"], ["=REPLACE(A1,0,1,\"x\")", VALUE], ["=REPLACE(A1,1,-1,\"x\")", VALUE],
  ["=REPLACEB(A1,6,5,\"*\")", "abcde*k"], ["=LEFTB(\"Sale Price\",4)", "Sale"], ["=LEFTB(\"Sweden\")", "S"], ["=RIGHTB(\"Sale Price\",5)", "Price"],
  ["=MIDB(\"Fluid Flow\",1,5)", "Fluid"], ["=LENB(\"Phoenix, AZ\")", 11], ["=FINDB(\"m\",\"Miriam McGovern\")", 6], ["=SEARCHB(\"e\",\"Statements\",6)", 7],      // docs (FIND, SEARCH, MID, LEN)
  ["=LEN(REPLACE(REPT(\"a\",32767),1,0,\"b\"))", VALUE],
]);

table("numbers as text", [[1234.567], [-1234.567], [44.332], [-0.123]], [
  ["=FIXED(A1,1)", "1,234.6"], ["=FIXED(A1,-1)", "1,230"], ["=FIXED(A2,-1,TRUE)", "-1230"], ["=FIXED(A3)", "44.33"],      // docs
  ["=FIXED(A1,,TRUE)", "1234.57"], ["=FIXED(0.5,0)", "1"], ["=FIXED(1,128)", VALUE], ["=FIXED(\"x\")", VALUE],
  ["=DOLLAR(A1,2)", "$1,234.57"], ["=DOLLAR(A1,-2)", "$1,200"], ["=DOLLAR(A2,-2)", "($1,200)"], ["=DOLLAR(A4,4)", "($0.1230)"], ["=DOLLAR(99.888)", "$99.89"],      // docs, as the page had them
  ["=DOLLAR(-0.001)", "$0.00"],
  ["=BAHTTEXT(1234)", "หนึ่งพันสองร้อยสามสิบสี่บาทถ้วน"],                                                            // docs
  ["=BAHTTEXT(0)", "ศูนย์บาทถ้วน"], ["=BAHTTEXT(21.25)", "ยี่สิบเอ็ดบาทยี่สิบห้าสตางค์"], ["=BAHTTEXT(-11)", "ลบสิบเอ็ดบาทถ้วน"], ["=BAHTTEXT(2000000)", "สองล้านบาทถ้วน"],
]);
table("FIXED, DOLLAR and NUMBERVALUE in another country", [], [
  ["=FIXED(1234.567)", "1.234,57"], ["=DOLLAR(1234.5)", "1.234,50 €"], ["=NUMBERVALUE(\"1.234,5\")", 1234.5],
], { locale: "de-DE" });

table("NUMBERVALUE", [[null]], [
  ["=NUMBERVALUE(\"2.500,27\",\",\",\".\")", 2500.27], ["=NUMBERVALUE(\"3.5%\")", 0.035], ["=NUMBERVALUE(\"9%%\")", 0.0009], ["=NUMBERVALUE(\" 3 000 \")", 3000], ["=NUMBERVALUE(\"\")", 0],      // docs
  ["=NUMBERVALUE(\"1.2.3\")", VALUE], ["=NUMBERVALUE(\"1.2,3\")", VALUE],                                         // docs: a decimal sign twice, a group sign after it
  ["=NUMBERVALUE(\"3,5\",\",\")", 3.5], ["=NUMBERVALUE(\"1,2,3\")", 123], ["=NUMBERVALUE(A1)", 0], ["=NUMBERVALUE(\"abc\")", VALUE], ["=NUMBERVALUE(\"-1e3\")", -1000],
]);

table("values as text", [[true, "=\"x\"+1"], [1234.01234, "Seattle"], ["Hello", 1123], [null, "say \"hi\""]], [
  ["=ARRAYTOTEXT(A1:B3,0)", "TRUE, #VALUE!, 1234.01234, Seattle, Hello, 1123"], ["=ARRAYTOTEXT(A1:B3,1)", "{TRUE,#VALUE!;1234.01234,\"Seattle\";\"Hello\",1123}"],      // docs, with a number where the page has a currency
  ["=VALUETOTEXT(A1,0)", "TRUE"], ["=VALUETOTEXT(A2,1)", "1234.01234"], ["=VALUETOTEXT(A3,0)", "Hello"], ["=VALUETOTEXT(A3,1)", "\"Hello\""], ["=VALUETOTEXT(B1,0)", VALUE],      // docs
  ["=ISTEXT(VALUETOTEXT(B1))", true], ["=VALUETOTEXT(B4,1)", "\"say \"\"hi\"\"\""], ["=VALUETOTEXT(1,2)", VALUE], ["=ARRAYTOTEXT(A4:B4)", ", say \"hi\""],
]);

table("ENCODEURL", [], [
  ["=ENCODEURL(\"http://contoso.sharepoint.com/Finance/Profit and Loss Statement.xlsx\")", "http%3A%2F%2Fcontoso.sharepoint.com%2FFinance%2FProfit%20and%20Loss%20Statement.xlsx"],      // docs
  ["=ENCODEURL(\"é(1)\")", "%C3%A9%281%29"],
]);

table("TEXTBEFORE and TEXTAFTER", [["Little Red Riding Hood's red hood"], ["Little red Riding Hood's red hood"], ["Marcus Aurelius"], ["Socrates"], ["Immanuel Kant"], [null]], [
  // docs, all of these
  ["=TEXTAFTER(A1,\"Red\")", " Riding Hood's red hood"], ["=TEXTAFTER(A1,\"basket\")", NA], ["=TEXTAFTER(A2,\"red\",2)", " hood"], ["=TEXTAFTER(A2,\"red\",-2)", " Riding Hood's red hood"], ["=TEXTAFTER(A2,\"Red\",,FALSE)", NA], ["=TEXTAFTER(A1,\"red\",3)", NA],
  ["=TEXTAFTER(A3,\" \",,,1)", "Aurelius"], ["=TEXTAFTER(A4,\" \",,,0)", NA], ["=TEXTAFTER(A4,\" \",,,1)", ""], ["=IF(TEXTAFTER(A4,\" \",,,1)=\"\",A4)", "Socrates"], ["=TEXTAFTER(A5,\" \",,,1)", "Kant"],
  ["=TEXTAFTER(\"Red riding hood's, red hood\",\"hood\")", "'s, red hood"], ["=TEXTAFTER(\"Red riding hood's, red hood\",\"\")", "Red riding hood's, red hood"], ["=TEXTAFTER(\"Red riding hood's, red hood\",\"\",-1)", ""],
  ["=TEXTBEFORE(A1,\"Red\")", "Little "], ["=TEXTBEFORE(A2,\"Red\")", NA], ["=TEXTBEFORE(A2,\"red\",2)", "Little red Riding Hood's "], ["=TEXTBEFORE(A2,\"red\",-2)", "Little "], ["=TEXTBEFORE(A2,\"red\",3)", NA],
  ["=TEXTBEFORE(A3,\" \",,,1)", "Marcus"], ["=TEXTBEFORE(A4,\" \",,,0)", NA], ["=TEXTBEFORE(A4,\" \",,,1)", "Socrates"], ["=TEXTBEFORE(A5,\" \",,,1)", "Immanuel"],
  ["=TEXTBEFORE(\"Red riding hood's, red hood\",\"hood\")", "Red riding "], ["=TEXTBEFORE(\"Red riding hood's, red hood\",\"\")", ""], ["=TEXTBEFORE(\"Red riding hood's, red hood\",\"\",-1)", "Red riding hood's, red hood"],
  ["=TEXTBEFORE(A1,\"red\",0)", VALUE], ["=TEXTBEFORE(A1,\"red\",99)", VALUE], ["=TEXTBEFORE(A6,\"x\")", ""],
  // exceljet.net's page on TEXTAFTER
  ["=TEXTAFTER(\"ABX-112-Red-Y\",\"-\",-2)", "Red-Y"], ["=TEXTAFTER(\"ABX-123-Red-XYZ\",\"-\",-3)", "123-Red-XYZ"], ["=TEXTAFTER(\"ABX-123-Red-XYZ\",\"-\",-4)", NA], ["=TEXTAFTER(\"ABX-123-Red-XYZ\",\"-\",-4,,1)", "ABX-123-Red-XYZ"], ["=TEXTAFTER(\"12 ft x 20 ft\",\" x \")", "20 ft"], ["=TEXTAFTER(\"\",\"-\")", VALUE],
  ["=TEXTAFTER(A2,\"RED\",2,1)", " hood"], ["=TEXTBEFORE(\"a;b,c\",{\",\",\";\"})", "a"], ["=TEXTBEFORE(\"a;b,c\",{\",\",\";\"},2)", "a;b"], ["=TEXTBEFORE(A4,\" \",,,,\"none\")", "none"], ["=TEXTBEFORE(A3:A4,\" \",,,,\"-\")", [["Marcus"], ["-"]]], ["=TEXTBEFORE(\"a\",\"b\",1,2)", VALUE],
]);

table("TEXTSPLIT, SPLIT and JOIN", [["Do. Or do not. There is no try. -Anonymous"], ["Dakota Lennon Sanchez"], ["a,b"], [null], ["c,d,e"]], [
  ["=TEXTSPLIT(A2,\" \")", [["Dakota", "Lennon", "Sanchez"]]], ["=TEXTSPLIT(\"1,2,3;4,5,6\",\",\",\";\")", [["1", "2", "3"], ["4", "5", "6"]]],      // docs
  ["=TEXTSPLIT(A1,\".\")", [["Do", " Or do not", " There is no try", " -Anonymous"]]], ["=TEXTSPLIT(A1,{\".\",\"-\"})", [["Do", " Or do not", " There is no try", " ", "Anonymous"]]],      // docs
  ["=TEXTSPLIT(\"red-blue-green\",,\"-\")", [["red"], ["blue"], ["green"]]],                                      // exceljet.net
  ["=TEXTSPLIT(\"a=1,b,c=3\",\"=\",\",\")", [["a", "1"], ["b", NA], ["c", "3"]]], ["=TEXTSPLIT(\"a=1,b,c=3\",\"=\",\",\",,,\"x\")", [["a", "1"], ["b", "x"], ["c", "3"]]],
  ["=TEXTSPLIT(\"Red,,Green\",\",\")", [["Red", "", "Green"]]], ["=TEXTSPLIT(\"Red,,Green\",\",\",,TRUE)", [["Red", "Green"]]], ["=TEXTSPLIT(\"a,b;;c\",\",\",\";\",TRUE)", [["a", "b"], ["c", NA]]],
  ["=TEXTSPLIT(\"10 X 20 x 30\",\" x \",,,1)", [["10", "20", "30"]]], ["=TEXTSPLIT(\"10 X 20 x 30\",\" x \")", [["10 X 20", "30"]]], ["=TEXTSPLIT(\"abc\",\"\")", VALUE], ["=TEXTSPLIT(\",,\",\",\",,TRUE)", "#CALC!"], ["=TEXTSPLIT(A2:A3,{\" \",\",\"})", [["Dakota"], ["a"]]],
  ["=SPLIT(\"Alas, poor Yorick\",\" \")", [["Alas,", "poor", "Yorick"]]], ["=SPLIT(\"1a2,3\",\"a,\")", [[1, 2, 3]]], ["=SPLIT(\"a--b-c\",\"--\",FALSE)", [["a", "b-c"]]], ["=SPLIT(\"a,,b\",\",\",TRUE,FALSE)", [["a", "", "b"]]], ["=SPLIT(A3:A5,\",\")", [["a", "b", 0], [0, 0, 0], ["c", "d", "e"]].map((r) => r.map((v) => (v === 0 ? null : v)))],
  ["=JOIN(\"-\",A3:A5)", "a,b--c,d,e"], ["=JOIN(\", \",{1,2},\"x\")", "1, 2, x"], ["=JOIN(\"-\",{1,2;3,4})", VALUE],
]);

const PHONES = "Sonia Rees (378) 555-4195\nAngel Brown (878) 555-8622";
table("regular expressions, the pages' examples", [["DylanWilliams"], [PHONES], ["alfalfa"], ["SoniaBrown"], ["(378) 555-4195"], ["+1(878) 555-8622"]], [
  ["=REGEXEXTRACT(A1,\"[A-Z][a-z]+\")", "Dylan"], ["=REGEXEXTRACT(A1,\"[A-Z][a-z]+\",1)", [["Dylan", "Williams"]]], ["=REGEXEXTRACT(A2,\"[0-9()]+ [0-9-]+\",1)", [["(378) 555-4195", "(878) 555-8622"]]],
  ["=REGEXTEST(A3,\"a\")", true], ["=REGEXTEST(A3,\"[a-z]\")", true], ["=REGEXTEST(A3,\"[A-Z]\")", false], ["=REGEXTEST(A3,\"[aeiou]\")", true], ["=REGEXTEST(A3,\"[0-9]\")", false],
  ["=REGEXTEST(A5:A6,\"^\\([0-9]{3}\\) [0-9]{3}-[0-9]{4}$\")", [[true], [false]]],
  ["=REGEXREPLACE(A2,\"[0-9]+-\",\"***-\")", PHONES.replace(/555-/g, "***-")], ["=REGEXREPLACE(A4,\"([A-Z][a-z]+)([A-Z][a-z]+)\",\"$2, $1\")", "Brown, Sonia"],
  // exceljet.net
  ["=REGEXREPLACE(\"tuttle\",\"t\",\"b\")", "bubble"], ["=REGEXREPLACE(\"Tuttle\",\"t\",\"b\")", "Tubble"], ["=REGEXREPLACE(\"Tuttle\",\"t\",\"b\",,1)", "bubble"], ["=REGEXREPLACE(\"0234568765\",\"(\\d{3})(\\d{3})(\\d{4})\",\"($1)-$2-$3\")", "(023)-456-8765"], ["=REGEXEXTRACT(\"10 apples\",\"[0-9]+\")", "10"], ["=REGEXREPLACE(\"hello\",\"^(.)\",\"\\U$1\")", "Hello"],
]);
table("regular expressions, the rest", [["ab12cd34"], [null], [12]], [
  ["=REGEXEXTRACT(\"2024-abc-x\",\"(\\d{4})-(\\w+)-(\\w+)\",2)", [["2024", "abc", "x"]]], ["=REGEXEXTRACT(A1,\"z\")", NA], ["=REGEXEXTRACT(A1,\"D\",0,1)", "d"], ["=REGEXEXTRACT(A1,\"a\",3)", VALUE], ["=REGEXEXTRACT(A1,\"a\",0,2)", VALUE],
  ["=REGEXREPLACE(A1,\"\\d\",\"#\",2)", "ab1#cd34"], ["=REGEXREPLACE(A1,\"\\d\",\"#\",-1)", "ab12cd3#"], ["=REGEXREPLACE(A1,\"\\d\",\"#\",9)", "ab12cd34"], ["=REGEXREPLACE(A1,\"(\\d+)\",\"<$0>\")", "ab<12>cd<34>"], ["=REGEXREPLACE(A1,\"\\d\",\"$4\")", VALUE],
  ["=REGEXTEST(A1,\"(\")", VALUE], ["=REGEXTEST(A1,\"[z-a]\")", VALUE], ["=REGEXTEST(A2,\"^$\")", true], ["=REGEXTEST(A3,\"^1\")", true],
  ["=REGEXMATCH(\"Spreadsheets\",\"S.r\")", true], ["=REGEXMATCH(\"SPAM\",\"(?i)spam\")", true], ["=REGEXMATCH(A3,\"1\")", VALUE],
]);

// What a pattern gives here is what it gives in the browser's own engine, wherever that writes it the same way.
test("patterns match as a browser's do", () => {
  const e = sheet([]), q = (s) => `"${s.replace(/"/g, '""')}"`, bad = [];
  const pats = ["a+", "a+?b", "(a|ab)(c|bcd)(d*)", "(?:a|b)*?c", "(\\w+)\\s\\1", "a{2,3}", "a{2,3}?", "a{2}", "x*", "(a*)*", "(a*)+b", "(?=.*\\d)\\w{3,}", "(?<!a)b", "(?<=ab)c", "(?<=a|bc)d", "\\bfoo\\b", "\\Boo", "[^a-c\\s]+", "[\\w.-]+@[\\w-]+\\.\\w+", "^\\s+|\\s+$", "(\\d+)-(\\d+)", "(a)|(b)", "((a)|b)+", "\\p{Lu}\\p{Ll}+", "[\\]x]", "é.", "\\u00e9|z".replace("\\u00e9", "é"), ".*c", ".*?c", "(?!ab)\\w\\w", "a|ab|abc", "(?<y>\\d)\\k<y>", "(x?)*y", "[a-c]{0,2}d", "😀+.", "$", "^"];
  const texts = ["", "aaab", "abcd", "ab ab foo food", "foo bar 12-34 55", "  Ann Lee  ", "a.b@c-d.org, x@y.nl", "bcd abc ad", "caféz éa", "xxy 11 aabbcc", "😀😀a]b"];
  for (const p of pats) for (const s of texts) {
    const want = [...s.matchAll(new RegExp(p, "gu"))], got = calc(e, `=REGEXEXTRACT(${q(s)},${q(p)},1)`), flat = Array.isArray(got) ? got[0] : [got];
    const all = want.length ? want.map((m) => m[0]) : ["#N/A"];
    if (JSON.stringify(flat) !== JSON.stringify(all)) bad.push(`${p} on ${s}: ${JSON.stringify(flat)}, not ${JSON.stringify(all)}`);
    if (!want.length || want[0].length < 2 || p === "((a)|b)+") continue;      // JavaScript forgets a group on each turn, PCRE doesn't
    const g = calc(e, `=REGEXEXTRACT(${q(s)},${q(p)},2)`), groups = want[0].slice(1).map((x) => x ?? "");
    if (JSON.stringify(Array.isArray(g) ? g[0] : [g]) !== JSON.stringify(groups)) bad.push(`groups of ${p} on ${s}: ${JSON.stringify(g)}, not ${JSON.stringify(groups)}`);
  }
  assert.equal(bad.length, 0, "\n" + bad.join("\n"));
});
table("patterns a browser writes another way", [], [
  ["=REGEXEXTRACT(\"tel: 555\",\"[[:digit:]]+\")", "555"], ["=REGEXEXTRACT(\"a-b_c\",\"[[:alpha:]]\\-[[:alpha:]]\")", "a-b"], ["=REGEXEXTRACT(\"1.5}\",\"\\Q1.5}\\E\")", "1.5}"], ["=REGEXTEST(\"aaa\",\"a++a\")", false], ["=REGEXTEST(\"aaab\",\"(?>a+)b\")", true],
  ["=REGEXEXTRACT(\"x 12\",\"(?P<n>\\d+)\",2)", "12"], ["=REGEXTEST(\"AB\",\"(?i:a)b\")", false], ["=REGEXTEST(\"Ab\",\"(?i:a)b\")", true], ["=REGEXEXTRACT(\"ab\",\"(?x) a  b # both\")", "ab"], ["=REGEXEXTRACT(\"a]b\",\"[]]b\")", "]b"], ["=REGEXTEST(\"a\"&CHAR(10)&\"b\",\"a\\Rb\")", true], ["=REGEXTEST(\"A\",\"\\x41\")", true],
]);
test("no pattern takes long", () => {
  const e = sheet([["a".repeat(30000)], ["ab ".repeat(10000)]]), start = Date.now();
  assert.equal(calc(e, "=REGEXTEST(A1,\"(a+)+$b\")"), false);
  assert.equal(calc(e, "=REGEXTEST(A1,\"(a|aa)*b\")"), false);
  assert.equal(calc(e, "=REGEXTEST(A1,\".*.*.*.*b\")"), false);
  assert.equal(calc(e, "=REGEXTEST(LEFT(A1,3000),\"^(a?){500}b\")"), false);
  assert.equal(calc(e, "=REGEXTEST(A1,\"(a*)(a*)(a*)\\1\\2\\3b\")"), "#VALUE!");      // looks back: it is stopped
  assert.equal(calc(e, "=REGEXTEST(A1,\"((((a{99}){99}){99}){99}){99}\")"), "#VALUE!");
  assert.equal(calc(e, "=REGEXTEST(A1,\"(?:(?:(?:){99999}){99999}){99999}\")"), "#VALUE!");
  assert.equal(calc(e, "=LEN(REGEXREPLACE(A2,\"\\s+\",\"\"))"), 20000);
  assert.ok(Date.now() - start < 5000, `${Date.now() - start} ms`);
});

table("ISEMAIL and ISURL", [], [
  ["=ISEMAIL(\"noreply@google.com\")", true], ["=ISEMAIL(\"noreply@google\")", false], ["=ISEMAIL(\"a b@google.com\")", false], ["=ISEMAIL(\".a@google.com\")", false], ["=ISEMAIL(12)", false],
  ["=ISURL(\"http://www.google.com\")", true], ["=ISURL(\"www.google.com\")", true], ["=ISURL(\"https://example.com:8080/a?b=c#d\")", true], ["=ISURL(\"mailto:a@b.com\")", true], ["=ISURL(\"hello\")", false], ["=ISURL(\"http://a b.com\")", false],
]);
