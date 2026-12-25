// What functions of text, dates, lookups, conditions, logic and arrays, QUERY, TEXT's formats and typed values give, as in
// Excel 365 (Google Sheets, where Excel has no such thing). Each case by Microsoft's page of the function, its written rule or
// worked out by hand. The clock stands at 10 December 2026, noon (test/sheet-fn.mjs).
import { test } from "node:test";
import assert from "node:assert/strict";
import { table } from "./sheet-fn.mjs";
import { parseInput, formatValue } from "../viewer/sheet-format.js";
import "../viewer/sheet-fns.js";

table("a number in text with a zero in front is that number in a formula", [["20260503","05","007","0612345678",5],["2026-05-03","08:05","INV-0042"]], [
  ["=VALUE(\"05\")", 5], ["=VALUE(C1)", 7], ["=B1+1", 6], ["=--B1", 5], ["=B1*1", 5], ["=E1=VALUE(B1)", true], ["=DATE(LEFT(A1,4),MID(A1,5,2),RIGHT(A1,2))", 46145], ["=DATE(2026,\"05\",1)", 46143], ["=VALUE(MID(A2,6,2))", 5],
  ["=MONTH(DATE(2026,MID(A2,6,2),1))", 5], ["=TIME(LEFT(B2,2),RIGHT(B2,2),0)", 0.3368055555555556], ["=TIME(\"09\",\"05\",\"00\")", 0.3784722222222222], ["=VALUE(RIGHT(C2,4))", 42], ["=RIGHT(C2,4)+1", 43],
  ["=TEXT(RIGHT(C2,4)+1,\"0000\")", "0043"], ["=VALUE(\"00\")", 0], ["=VALUE(\"000123\")", 123], ["=VALUE(\"0.5\")", 0.5], ["=VALUE(\"-05\")", -5], ["=ABS(\"007\")", 7], ["=VALUE(D1)", 612345678], ["=LEN(D1)", 10],
  ["=D1&\"\"", "0612345678"], ["=VLOOKUP(VALUE(B1),{1,\"a\";5,\"b\"},2,FALSE)", "b"], ["=INDEX({\"a\";\"b\";\"c\"},\"02\")", "b"], ["=CHOOSE(\"02\",\"a\",\"b\")", "b"], ["=NUMBERVALUE(\"05\")", 5], ["=SUM(\"05\",1)", 6],
  ["=SUMPRODUCT(--{\"01\",\"02\",\"10\"})", 13],
]);
// =LEFT(A1,): an argument left empty is 0
table("LEFT RIGHT MID LEN", [["banana",null,1234.5,true,46366,"=1/0",""],["\ud83d\ude00ab","\u00e9","e\u0301"]], [
  ["=LEFT(A1)", "b"], ["=LEFT(A1,3)", "ban"], ["=LEFT(A1,0)", ""], ["=LEFT(A1,99)", "banana"], ["=LEFT(A1,-1)", "#VALUE!"], ["=LEFT(A1,\"2\")", "ba"], ["=LEFT(C1,3)", "123"], ["=LEFT(D1,2)", "TR"], ["=LEFT(E1,3)", "463"],
  ["=LEFT(F1,2)", "#DIV/0!"], ["=LEFT(A1,F1)", "#DIV/0!"], ["=LEFT(B1)", ""], ["=LEFT(A1:B1,2)", [["ba",""]]], ["=LEFT(A1,{1,2,3})", [["b","ba","ban"]]], ["=LEFT(A1,B1)", ""], ["=LEFT(A1,)", ""], ["=RIGHT(A1)", "a"],
  ["=RIGHT(A1,3)", "ana"], ["=RIGHT(A1,0)", ""], ["=RIGHT(C1,2)", ".5"], ["=RIGHT(A1,1+1)", "na"], ["=MID(A1,3,2)", "na"], ["=MID(A1,1,99)", "banana"], ["=MID(A1,7,1)", ""], ["=MID(A1,2,0)", ""], ["=MID(A1,2,-1)", "#VALUE!"],
  ["=MID(A1,SEQUENCE(6),1)", [["b"],["a"],["n"],["a"],["n"],["a"]]], ["=MID(A1,\"2\",\"1\")", "a"], ["=MID(A1,1.9,1.9)", "b"], ["=LEN(A1)", 6], ["=LEN(B1)", 0], ["=LEN(C1)", 6], ["=LEN(D1)", 4], ["=LEN(F1)", "#DIV/0!"],
  ["=LEN(\"a \")", 2], ["=LEN(A2)", 4], ["=LEN(\"\ud83d\udc68\u200d\ud83d\udc69\u200d\ud83d\udc67\")", 8], ["=LEN(B2)", 1], ["=LEN(C2)", 2], ["=SUM(LEN(A1:D1))", 16], ["=LEN(0.1+0.2)", 3], ["=LEN(1/3)", 17],
  ["=LEFT(A2,2)", "\ud83d\ude00"], ["=MID(A2,3,1)", "a"], ["=RIGHT(A2,1)", "b"], ["=UNICODE(A2)", 128512],
]);
table("TRIM CLEAN UPPER LOWER PROPER", [["  a   b  ","\u00a0x\u00a0",null,"john o'neil","SMITH-JONES",12,"a\nb"]], [
  ["=TRIM(A1)", "a b"], ["=TRIM(C1)", ""], ["=TRIM(F1)", "12"], ["=TRIM(\"a\")", "a"], ["=TRIM(SUBSTITUTE(B1,CHAR(160),\" \"))", "x"], ["=CLEAN(G1)", "ab"], ["=UPPER(\"abc \u00e9\")", "ABC \u00c9"],
  ["=LOWER(\"ABC \u00c9\")", "abc \u00e9"], ["=UPPER(F1)", "12"], ["=UPPER(TRUE)", "TRUE"], ["=PROPER(D1)", "John O'Neil"], ["=PROPER(\"d'angelo\")", "D'Angelo"], ["=PROPER(E1)", "Smith-Jones"],
  ["=PROPER(\"this is a TITLE\")", "This Is A Title"], ["=PROPER(\"2-way street\")", "2-Way Street"], ["=PROPER(\"76BudGet\")", "76Budget"], ["=PROPER(\"mary-ann van der berg\")", "Mary-Ann Van Der Berg"],
  ["=PROPER(\"\u00e9loise\")", "\u00c9loise"], ["=PROPER(C1)", ""], ["=PROPER(\"a.b.c\")", "A.B.C"], ["=PROPER(\"mcdonald\")", "Mcdonald"],
]);
table("SUBSTITUTE REPLACE FIND SEARCH", [["banana","a*b?c~d",null,"Stra\u00dfe",1212]], [
  ["=SUBSTITUTE(A1,\"a\",\"\")", "bnn"], ["=SUBSTITUTE(A1,\"\",\"x\")", "banana"], ["=SUBSTITUTE(E1,1,2)", "2222"], ["=SUBSTITUTE(A1,\"a\",\"o\",1)", "bonana"], ["=SUBSTITUTE(A1,\"a\",\"o\",3)", "banano"],
  ["=SUBSTITUTE(A1,\"a\",\"o\",-1)", "#VALUE!"], ["=SUBSTITUTE(C1,\"a\",\"b\")", ""], ["=SUBSTITUTE(A1,\"a\",C1)", "bnn"], ["=SUBSTITUTE(\"$1\",\"$1\",\"x$&\")", "x$&"], ["=LEN(A1)-LEN(SUBSTITUTE(A1,\"a\",\"\"))", 3],
  ["=SUBSTITUTE(\"a.b.c\",\".\",\",\")", "a,b,c"], ["=REPLACE(A1,1,1,\"B\")", "Banana"], ["=REPLACE(A1,2,2,\"\")", "bana"], ["=REPLACE(A1,99,1,\"x\")", "bananax"], ["=REPLACE(C1,1,1,\"x\")", "x"], ["=REPLACE(A1,1,99,\"x\")", "x"],
  ["=FIND(\"a\",A1)", 2], ["=FIND(\"n\",A1,4)", 5], ["=FIND(\"A\",A1)", "#VALUE!"], ["=FIND(\"\",A1)", 1], ["=FIND(\"a\",C1)", "#VALUE!"], ["=FIND(\"x\",A1)", "#VALUE!"], ["=FIND(\"*\",B1)", 2], ["=FIND(\"a\",A1,0)", "#VALUE!"],
  ["=FIND({\"a\",\"n\"},A1)", [[2,3]]], ["=FIND(2,E1)", 2], ["=SEARCH(\"A\",A1)", 2], ["=SEARCH(\"n*n\",A1)", 3], ["=SEARCH(\"~*\",B1)", 2], ["=SEARCH(\"~?\",B1)", 4], ["=SEARCH(\"~~\",B1)", 6], ["=SEARCH(\"?\",A1)", 1],
  ["=SEARCH(\"x\",A1)", "#VALUE!"], ["=SEARCH(\"\",A1,3)", 3], ["=ISNUMBER(SEARCH(\"nan\",A1))", true], ["=SEARCH(\"SS\",D1)", "#VALUE!"], ["=SEARCH(\"a\",A1,-1)", "#VALUE!"], ["=SEARCH(\"a?a\",A1,3)", 4],
  ["=SUM(--ISNUMBER(SEARCH({\"ban\",\"xyz\"},A1)))", 1],
]);
table("CONCAT CONCATENATE TEXTJOIN & REPT EXACT T N", [["a",null,1.5,true,46366,"=1/0","=\"\""],["b","c","d",null,null],[", ",";"]], [
  ["=CONCAT(A1:E1)", "a1.5TRUE46366"], ["=CONCAT(A1:F1)", "#DIV/0!"], ["=CONCAT(\"a\",,\"b\")", "ab"], ["=CONCATENATE(A1,B1,C1)", "a1.5"], ["=CONCATENATE(\"x\",1,TRUE)", "x1TRUE"], ["=CONCAT(A2:C2)", "bcd"], ["=A1&B1&C1", "a1.5"],
  ["=A1&F1", "#DIV/0!"], ["=1&2", "12"], ["=(1&2)+1", 13], ["=\"x\"&TRUE", "xTRUE"], ["=A2:C2&\"-\"", [["b-","c-","d-"]]], ["=A1&-1", "a-1"], ["=0.1+0.2&\"\"", "0.3"], ["=1/3&\"\"", "0.333333333333333"], ["=E1&\"\"", "46366"],
  ["=1000000&\"\"", "1000000"], ["=\"a\"&{1,2}", [["a1","a2"]]], ["=50%&\"\"", "0.5"], ["=TEXTJOIN(\", \",TRUE,A1:C1)", "a, 1.5"], ["=TEXTJOIN(\", \",FALSE,A1:C1)", "a, , 1.5"], ["=TEXTJOIN(\",\",TRUE,A1:F1)", "#DIV/0!"],
  ["=TEXTJOIN(\",\",TRUE,G1,A1)", "a"], ["=TEXTJOIN(\",\",FALSE,G1,A1)", ",a"], ["=TEXTJOIN(,TRUE,\"a\",\"b\")", "ab"], ["=TEXTJOIN(\"\",TRUE,A2:C2)", "bcd"], ["=TEXTJOIN(\",\",TRUE,IF({1,0,1},A2:C2,\"\"))", "b,d"],
  ["=TEXTJOIN(\",\",TRUE,B1)", ""], ["=TEXTJOIN(1,TRUE,\"a\",\"b\")", "a1b"], ["=TEXTJOIN(A3:B3,TRUE,\"a\",\"b\",\"c\",\"d\")", "a, b;c, d"], ["=TEXTJOIN({\",\",\";\"},TRUE,1,2,3)", "1,2;3"], ["=REPT(\"ab\",0)", ""],
  ["=REPT(\"ab\",-1)", "#VALUE!"], ["=REPT(\"ab\",\"2\")", "abab"], ["=REPT(B1,3)", ""], ["=REPT(\"\u2605\",{1,2})", [["\u2605","\u2605\u2605"]]], ["=EXACT(\"Word\",\"word\")", false], ["=EXACT(1,\"1\")", true],
  ["=EXACT(B1,\"\")", true], ["=EXACT(\"a\",\"a \")", false], ["=EXACT(A1:B1,\"a\")", [[true,false]]], ["=T(1)", ""], ["=N(\"1\")", 0], ["=N(E1)", 46366],
]);
table("CHAR CODE UNICHAR UNICODE", [["\u00e9"]], [
  ["=CHAR(10)", "\n"], ["=CHAR(9)", "\t"], ["=CHAR(160)", "\u00a0"], ["=CHAR(8364)", "#VALUE!"], ["=CODE(\"a\")", 97], ["=CODE(\"abc\")", 97], ["=CODE(\"\")", "#VALUE!"], ["=UNICODE(\"\u20ac\")", 8364],
  ["=UNICHAR(8364)", "\u20ac"], ["=UNICHAR(9733)", "\u2605"], ["=CODE(CHAR(147))", 147], ["=CHAR(\"65\")", "A"], ["=CODE(1)", 49],
]);
// =TEXTAFTER(B1,"-"): decided in sheet-fn-text.test
table("TEXTBEFORE TEXTAFTER TEXTSPLIT", [["jan@firma.nl",null,"a, b;c","x",12.5]], [
  ["=TEXTBEFORE(A1,\"@\")", "jan"], ["=TEXTAFTER(A1,\"@\")", "firma.nl"], ["=TEXTAFTER(A1,{\"@\",\".\"},-1)", "nl"], ["=TEXTBEFORE(\"a-b-c\",\"-\",2)", "a-b"], ["=TEXTBEFORE(\"a-b-c\",\"-\",-1)", "a-b"],
  ["=TEXTAFTER(\"a-b-c\",\"-\",-1)", "c"], ["=TEXTBEFORE(\"a-b\",\"x\")", "#N/A"], ["=TEXTBEFORE(\"a-b\",\"x\",,,1)", "a-b"], ["=TEXTBEFORE(\"a-b\",\"x\",,,,\"?\")", "?"], ["=TEXTBEFORE(\"aXb\",\"x\",1,1)", "a"],
  ["=TEXTBEFORE(E1,\".\")", "12"], ["=TEXTAFTER(B1,\"-\")", "#VALUE!"], ["=TEXTSPLIT(C1,{\", \",\";\"})", [["a","b","c"]]], ["=TEXTSPLIT(\"a  b\",\" \")", [["a","","b"]]], ["=TEXTSPLIT(\"a  b\",\" \",,TRUE)", [["a","b"]]],
  ["=TEXTSPLIT(\"a,b;c\",\",\",\";\")", [["a","b"],["c","#N/A"]]], ["=TEXTSPLIT(\"a,b;c\",\",\",\";\",,,\"\")", [["a","b"],["c",""]]], ["=TEXTSPLIT(\"abc\",\",\")", "abc"], ["=TEXTSPLIT(\"1,2\",\",\")", [["1","2"]]],
  ["=SUM(--TEXTSPLIT(\"1,2,3\",\",\"))", 6], ["=SUM(--TEXTSPLIT(\"01,02\",\",\"))", 3], ["=TEXTSPLIT(\"aXbxc\",\"x\",,,1)", [["a","b","c"]]], ["=TEXTSPLIT(\"a,b,,\",\",\",,TRUE)", [["a","b"]]],
  ["=INDEX(TEXTSPLIT(\"a b c\",\" \"),2)", "b"], ["=COUNTA(TEXTSPLIT(\"a b c\",\" \"))", 3], ["=TEXTSPLIT(\"a|b\",,\"|\")", [["a"],["b"]]], ["=TEXTSPLIT(E1,\".\")", [["12","5"]]],
]);
table("FIXED DOLLAR VALUE NUMBERVALUE", [[1234.567,"1,234.50","12%",null,"$ 5","(5)"," 12 ","1e3","-5","1.5.2","5-","12:30","TRUE","1 1/2","\u20ac 5"]], [
  ["=FIXED(A1)", "1,234.57"], ["=FIXED(A1,0)", "1,235"], ["=FIXED(A1,1,TRUE)", "1234.6"], ["=FIXED(-0.5,0)", "-1"], ["=FIXED(D1)", "0.00"], ["=DOLLAR(A1)", "$1,234.57"], ["=DOLLAR(-5)", "($5.00)"], ["=VALUE(B1)", 1234.5],
  ["=VALUE(C1)", 0.12], ["=VALUE(D1)", 0], ["=VALUE(E1)", 5], ["=VALUE(F1)", -5], ["=VALUE(\"(12)\")", -12], ["=VALUE(G1)", 12], ["=VALUE(H1)", 1000], ["=VALUE(I1)", -5], ["=VALUE(J1)", "#VALUE!"],
  ["=VALUE(L1)", 0.5208333333333333], ["=VALUE(M1)", "#VALUE!"], ["=VALUE(N1)", 1.5], ["=VALUE(\"\")", "#VALUE!"], ["=VALUE(\"abc\")", "#VALUE!"], ["=VALUE(5)", 5], ["=VALUE({\"1\",\"2\"})", [[1,2]]],
  ["=VALUE(\"12/10/2026\")", 46366], ["=VALUE(\"10-Dec-2026\")", 46366], ["=VALUE(\"3 PM\")", 0.625], ["=NUMBERVALUE(\"1 234,5\",\",\",\" \")", 1234.5], ["=NUMBERVALUE(\"1.234,56\",\",\",\".\")", 1234.56],
  ["=NUMBERVALUE(\"12%\")", 0.12], ["=NUMBERVALUE(\"x\")", "#VALUE!"], ["=NUMBERVALUE(\"1,234.5\")", 1234.5], ["=NUMBERVALUE(\"5\",\"\")", "#VALUE!"],
]);
table("ENCODEURL VALUETOTEXT ARRAYTOTEXT JOIN SPLIT REGEX", [["a b",1.5],["c",true]], [
  ["=ENCODEURL(\"a b&c\")", "a%20b%26c"], ["=VALUETOTEXT(A1,1)", "\"a b\""], ["=VALUETOTEXT(B1)", "1.5"], ["=ARRAYTOTEXT(A1:B2)", "a b, 1.5, c, TRUE"], ["=ARRAYTOTEXT(A1:B2,1)", "{\"a b\",1.5;\"c\",TRUE}"],
  ["=JOIN(\"-\",A1:A2)", "a b-c"], ["=SPLIT(\"a,b\",\",\")", [["a","b"]]], ["=SPLIT(\"1,2\",\",\")", [[1,2]]], ["=REGEXTEST(\"abc\",\"b\")", true], ["=REGEXTEST(\"abc\",\"B\",1)", true],
  ["=REGEXEXTRACT(\"order 123 of 456\",\"\\d+\")", "123"], ["=REGEXEXTRACT(\"order 123 of 456\",\"\\d+\",1)", [["123","456"]]], ["=REGEXREPLACE(\"a1b2\",\"\\d\",\"\")", "ab"], ["=REGEXEXTRACT(\"abc\",\"\\d\")", "#N/A"],
  ["=REGEXREPLACE(\"jan de wit\",\"(\\w+) (.*)\",\"$2, $1\")", "de wit, jan"], ["=REGEXEXTRACT(\"jan@x.nl\",\"^[^@]+\")", "jan"],
]);
// =TEXT(0.5,".00"): no 0 before the point: Excel .50; decided 1.50 for 1.5
table("TEXT: numbers", [[null,"abc",true,"5",1234.567]], [
  ["=TEXT(1234.567,\"0\")", "1235"], ["=TEXT(1234.567,\"0.00\")", "1234.57"], ["=TEXT(1234.567,\"#,##0.00\")", "1,234.57"], ["=TEXT(1234.567,\"$#,##0.00\")", "$1,234.57"], ["=TEXT(0.285,\"0.0%\")", "28.5%"],
  ["=TEXT(0.5,\"0%\")", "50%"], ["=TEXT(1234,\"0000000\")", "0001234"], ["=TEXT(5,\"000\")", "005"], ["=TEXT(12200000,\"0.00E+00\")", "1.22E+07"], ["=TEXT(0.00012,\"0.0E-00\")", "1.2E-04"], ["=TEXT(4.34,\"# ?/?\")", "4 1/3"],
  ["=TEXT(1234567,\"0.0,,\")", "1.2"], ["=TEXT(1234567,\"#,##0,\")", "1,235"], ["=TEXT(1234567,\"#,##0.0,,\"\"M\"\"\")", "1.2M"], ["=TEXT(1500,\"0.0,K\")", "1.5K"],
  ["=TEXT(-1234.5,\"#,##0.00;(#,##0.00);\"\"-\"\"\")", "(1,234.50)"], ["=TEXT(0,\"#,##0.00;(#,##0.00);\"\"-\"\"\")", "-"], ["=TEXT(1234.5,\"#,##0.00;(#,##0.00);\"\"-\"\"\")", "1,234.50"], ["=TEXT(-5,\"0;-0;;@\")", "-5"],
  ["=TEXT(0,\"0;-0;;@\")", ""], ["=TEXT(\"x\",\"0;-0;;@\")", "x"], ["=TEXT(\"x\",\"@\"\" !\"\"\")", "x !"], ["=TEXT(5,\"@\")", "5"], ["=TEXT(-5,\"0\")", "-5"], ["=TEXT(1500,\"[>999]#,##0.0,\"\"K\"\";0\")", "1.5K"],
  ["=TEXT(500,\"[>999]#,##0.0,\"\"K\"\";0\")", "500"], ["=TEXT(2500000,\"[>=1000000]0.0,,\"\"M\"\";[>=1000]0.0,\"\"K\"\";0\")", "2.5M"], ["=TEXT(2500,\"[>=1000000]0.0,,\"\"M\"\";[>=1000]0.0,\"\"K\"\";0\")", "2.5K"],
  ["=TEXT(25,\"[>=1000000]0.0,,\"\"M\"\";[>=1000]0.0,\"\"K\"\";0\")", "25"], ["=TEXT(5,\"[Red]0;[Blue]-0\")", "5"], ["=TEXT(-5,\"[Red]0;[Blue]-0\")", "-5"],
  ["=TEXT(1234567898,\"[<=9999999]###-####;(###) ###-####\")", "(123) 456-7898"], ["=TEXT(5551234,\"[<=9999999]###-####;(###) ###-####\")", "555-1234"], ["=TEXT(123456,\"##0\u00b0 00' 00''\")", "12\u00b0 34' 56''"],
  ["=TEXT(0.5,\".00\")", ".50"], ["=TEXT(0.5,\"#.##\")", ".5"], ["=TEXT(0,\"#\")", ""], ["=TEXT(0,\"#,###\")", ""], ["=TEXT(5,\"+0;-0;0\")", "+5"], ["=TEXT(-5,\"+0;-0;0\")", "-5"], ["=TEXT(0,\"+0;-0;0\")", "0"],
  ["=TEXT(5,\"0\"\" stuks\"\"\")", "5 stuks"], ["=TEXT(5,\"0 \\k\\g\")", "5 kg"], ["=TEXT(5,\"\"\"\u20ac\"\" 0.00\")", "\u20ac 5.00"], ["=TEXT(1234.5,\"\u20ac#,##0.00\")", "\u20ac1,234.50"], ["=TEXT(1234.5,\"General\")", "1234.5"],
  ["=TEXT(5,\"\")", ""], ["=TEXT(0.30000000000000004,\"0.0\")", "0.3"], ["=TEXT(10000000000,\"0\")", "10000000000"], ["=TEXT(99.995,\"0.00\")", "100.00"], ["=TEXT(1e-10,\"0.00E+00\")", "1.00E-10"],
  ["=TEXT(1234567.891,\"#,##0.00\")", "1,234,567.89"], ["=TEXT(1234.5,\"#,##0.00_);(#,##0.00)\")", "1,234.50 "], ["=TEXT(-1234.5,\"#,##0.00_);(#,##0.00)\")", "(1,234.50)"], ["=TEXT(123456789,\"000-00-0000\")", "123-45-6789"],
  ["=TEXT(A1,\"0.00\")", "0.00"], ["=TEXT(B1,\"0.00\")", "abc"], ["=TEXT(C1,\"0\")", "TRUE"], ["=TEXT(D1,\"0.00\")", "5.00"], ["=TEXT(E1,\"0\")", "1235"], ["=TEXT({1,2},\"00\")", [["01","02"]]], ["=TEXT(1/0,\"0\")", "#DIV/0!"],
  ["=TEXT(5,A1)", ""], ["=TEXT(5,0)", "5"], ["=TRIM(TEXT(0.34,\"# ?/?\"))", "1/3"],
]);
// =TEXT(0.999999,"h:mm"): decided: a time is not rounded up
table("TEXT: dates and times", [[46366,46366.65625,null,"12/10/2026",1.0625,0.0625,"2026-12-10"]], [
  ["=TEXT(A1,\"yyyy-mm-dd\")", "2026-12-10"], ["=TEXT(A1,\"dd/mm/yyyy\")", "10/12/2026"], ["=TEXT(A1,\"d-m-yy\")", "10-12-26"], ["=TEXT(A1,\"mmm\")", "Dec"], ["=TEXT(A1,\"mmmm\")", "December"], ["=TEXT(A1,\"mmmmm\")", "D"],
  ["=TEXT(A1,\"ddd\")", "Thu"], ["=TEXT(A1,\"dddd\")", "Thursday"], ["=TEXT(A1,\"dddd, mmmm d, yyyy\")", "Thursday, December 10, 2026"], ["=TEXT(A1,\"mmm-yy\")", "Dec-26"], ["=TEXT(A1,\"d-mmm-yy\")", "10-Dec-26"],
  ["=TEXT(A1,\"yyyymmdd\")", "20261210"], ["=TEXT(A1,\"MM/DD/YYYY\")", "12/10/2026"], ["=TEXT(A1,\"DD-MMM-YYYY\")", "10-Dec-2026"], ["=TEXT(A1,\"y\")", "26"], ["=TEXT(A1,\"yyy\")", "2026"], ["=TEXT(A1,\"m\")", "12"],
  ["=TEXT(A1,\"d\")", "10"], ["=TEXT(A1,\"dd\")", "10"], ["=TEXT(B1,\"h:mm\")", "15:45"], ["=TEXT(B1,\"hh:mm:ss\")", "15:45:00"], ["=TEXT(B1,\"h:mm AM/PM\")", "3:45 PM"], ["=TEXT(B1,\"hh:mm am/pm\")", "03:45 PM"],
  ["=TEXT(B1,\"h AM/PM\")", "3 PM"], ["=TEXT(B1,\"yyyy-mm-dd hh:mm\")", "2026-12-10 15:45"], ["=TEXT(B1,\"yyyymmddhhmmss\")", "20261210154500"], ["=TEXT(B1,\"mm:ss\")", "45:00"], ["=TEXT(B1,\"h\")", "15"],
  ["=TEXT(B1,\"m\")", "12"], ["=TEXT(B1,\"yyyy-mm-dd\"\"T\"\"hh:mm:ss\")", "2026-12-10T15:45:00"], ["=TEXT(B1,\"h\"\"h\"\"mm\")", "15h45"], ["=TEXT(E1,\"[h]:mm\")", "25:30"], ["=TEXT(E1,\"h:mm\")", "1:30"],
  ["=TEXT(E1,\"[mm]\")", "1530"], ["=TEXT(F1,\"[h]:mm\")", "1:30"], ["=TEXT(F1,\"[m]\")", "90"], ["=TEXT(F1,\"[ss]\")", "5400"], ["=TEXT(1/3,\"h:mm\")", "8:00"], ["=TEXT(0.999999,\"h:mm\")", "23:59"],
  ["=TEXT(D1,\"yyyy\")", "2026"], ["=TEXT(G1,\"mmmm\")", "December"], ["=TEXT(\"10-Dec-2026\",\"yyyy-mm-dd\")", "2026-12-10"], ["=TEXT(\"10:30\",\"h:mm AM/PM\")", "10:30 AM"], ["=TEXT(-1,\"yyyy-mm-dd\")", "#VALUE!"],
  ["=TEXT(C1,\"h:mm\")", "0:00"], ["=TEXT(C1,\"yyyy-mm-dd\")", "1900-01-00"], ["=TEXT(C1,\"mmmm\")", "January"], ["=TEXT(DATE(2024,2,29),\"d mmmm yyyy\")", "29 February 2024"], ["=TEXT(A1,\"[$-409]mmmm\")", "December"],
  ["=TEXT(A1,\"[$-413]mmmm\")", "december"], ["=TEXT(A1,\"[$-413]dddd d mmmm yyyy\")", "donderdag 10 december 2026"], ["=TEXT(A1,\"[$-407]dddd, d. mmmm yyyy\")", "Donnerstag, 10. Dezember 2026"],
  ["=TEXT(A1,\"[$-40C]d mmmm yyyy\")", "10 d\u00e9cembre 2026"], ["=TEXT(A1,\"[$-en-US]d mmm yyyy\")", "10 Dec 2026"], ["=TEXT(A1,\"[$-nl-NL]mmm\")", "dec"],
  ["=TEXT(A1,\"[$-F800]dddd, mmmm dd, yyyy\")", "Thursday, December 10, 2026"], ["=TEXT(A1,\"[$-809]dd mmmm yyyy;@\")", "10 December 2026"],
]);
table("TEXT in a Dutch book: names of days and months in Dutch, the Dutch codes, the comma for decimals", [[46366,1234.567,46366.65625,"1.234,5","2,5"]], [
  ["=TEXT(A1,\"mmmm\")", "december"], ["=TEXT(A1,\"mmm\")", "dec"], ["=TEXT(A1,\"dddd\")", "donderdag"], ["=TEXT(A1,\"ddd\")", "do"], ["=TEXT(A1,\"d mmmm yyyy\")", "10 december 2026"], ["=TEXT(DATE(2026,3,1),\"mmm\")", "mrt"],
  ["=TEXT(DATE(2026,5,1),\"d mmmm\")", "1 mei"], ["=TEXT(A1,\"dd-mm-jjjj\")", "10-12-2026"], ["=TEXT(A1,\"d mmmm jjjj\")", "10 december 2026"], ["=TEXT(A1,\"jjjj\")", "2026"], ["=TEXT(A1,\"jj\")", "26"],
  ["=TEXT(A1,\"jjjj-mm-dd\")", "2026-12-10"], ["=TEXT(A1,\"yyyy-mm-dd\")", "2026-12-10"], ["=TEXT(C1,\"u:mm\")", "15:45"], ["=TEXT(C1,\"uu:mm\")", "15:45"], ["=TEXT(C1,\"hh:mm\")", "15:45"], ["=TEXT(B1,\"0,00\")", "1234,57"],
  ["=TEXT(B1,\"#.##0,00\")", "1.234,57"], ["=TEXT(B1,\"\u20ac #.##0,00\")", "\u20ac 1.234,57"], ["=TEXT(0.285,\"0,0%\")", "28,5%"], ["=TEXT(B1,\"#.##0\")", "1.235"], ["=TEXT(B1,\"0\")", "1235"], ["=TEXT(B1,\"0,0\")", "1234,6"],
  ["=TEXT(B1,\"#,##0.00\")", "1.234,57"], ["=TEXT(B1,\"0.00\")", "1234,57"], ["=TEXT(E1,\"0.0\")", "2,5"], ["=TEXT(12200000,\"0,00E+00\")", "1,22E+07"], ["=B1&\"\"", "1234,567"], ["=VALUE(\"1.234,5\")", 1234.5],
  ["=NUMBERVALUE(\"1.234,5\")", 1234.5], ["=D1+1", 1235.5], ["=FIXED(B1)", "1.234,57"], ["=DOLLAR(B1)", "\u20ac 1.234,57"], ["=TEXTJOIN(\";\",TRUE,1.5,2)", "1,5;2"], ["=VALUE(\"10-12-2026\")", 46366],
  ["=DATEVALUE(\"10-12-2026\")", 46366], ["=DATEVALUE(\"10 december 2026\")", 46366], ["=DATEVALUE(\"3 maart 2026\")", 46084], ["=DATEVALUE(\"2 mei 2026\")", 46144], ["=DATEVALUE(\"9 okt 2026\")", 46304],
  ["=VALUE(\"3 maart 2026\")", 46084], ["=MONTH(\"3 maart 2026\")", 3], ["=VALUE(\"\u20ac 12,50\")", 12.5], ["=VALUE(\"12,5%\")", 0.125],
], { locale: "nl-NL" });
table("TEXT in a German book", [[46366,1234.567,46366.65625,"1.234,5","2,5"]], [
  ["=TEXT(A1,\"mmmm\")", "Dezember"], ["=TEXT(A1,\"MMMM\")", "Dezember"], ["=TEXT(A1,\"dddd\")", "Donnerstag"], ["=TEXT(A1,\"ddd\")", "Do"], ["=TEXT(A1,\"mmm\")", "Dez"], ["=TEXT(DATE(2026,3,1),\"mmmm\")", "M\u00e4rz"],
  ["=TEXT(A1,\"TT.MM.JJJJ\")", "10.12.2026"], ["=TEXT(A1,\"TTTT\")", "Donnerstag"], ["=TEXT(A1,\"T. MMMM JJJJ\")", "10. Dezember 2026"], ["=TEXT(A1,\"JJJJ-MM-TT\")", "2026-12-10"], ["=TEXT(A1,\"MM/JJ\")", "12/26"],
  ["=TEXT(A1,\"dd.mm.yyyy\")", "10.12.2026"], ["=TEXT(B1,\"#.##0,00 \u20ac\")", "1.234,57 \u20ac"], ["=TEXT(B1,\"0,00\")", "1234,57"], ["=TEXT(B1,\"#,##0.00\")", "1.234,57"], ["=TEXT(C1,\"hh:mm\")", "15:45"],
  ["=DATEVALUE(\"10.12.2026\")", 46366], ["=DATEVALUE(\"10. Dezember 2026\")", 46366], ["=DATEVALUE(\"3. M\u00e4rz 2026\")", 46084], ["=VALUE(\"1.234,50 \u20ac\")", 1234.5], ["=DATEVALUE(\"1. Mai 2026\")", 46143],
], { locale: "de-DE" });
// =TEXT(B1,"# ##0,00"): the space between thousands: ours is a plain one
table("TEXT in a French book", [[46366,1234.567,46366.65625,"1.234,5","2,5"]], [
  ["=TEXT(A1,\"mmmm\")", "d\u00e9cembre"], ["=TEXT(A1,\"dddd\")", "jeudi"], ["=TEXT(A1,\"jj/mm/aaaa\")", "10/12/2026"], ["=TEXT(A1,\"aaaa\")", "2026"], ["=TEXT(A1,\"jjjj j mmmm aaaa\")", "jeudi 10 d\u00e9cembre 2026"],
  ["=TEXT(B1,\"# ##0,00\")", "1 234,57"], ["=TEXT(B1,\"0,00\")", "1234,57"], ["=DATEVALUE(\"10 d\u00e9cembre 2026\")", 46366], ["=VALUE(\"1 234,5\")", 1234.5], ["=DATEVALUE(\"15 ao\u00fbt 2026\")", 46249],
], { locale: "fr-FR" });
// =DATE(B1,1,1): 1 in Excel, 2 here and in Google: the same day
// =SUMPRODUCT(--(MONTH(A5:A9)=12)): five empty cells are no December rows
table("DATE and its parts", [[46366,null,"2026-12-10","12/10/2026 3:45 PM","abc",46366.75,-1],["10-Dec-2026","Dec 10, 2026","2026/12/10","March","8/22/11"]], [
  ["=DATE(2026,12,10)", 46366], ["=DATE(2026,13,1)", 46388], ["=DATE(2026,0,1)", 45992], ["=DATE(2026,1,0)", 46022], ["=DATE(2026,-1,1)", 45962], ["=DATE(2024,2,30)", 45352], ["=DATE(2026,1,400)", 46422], ["=DATE(26,1,1)", 9498],
  ["=DATE(-1,1,1)", "#NUM!"], ["=DATE(10000,1,1)", "#NUM!"], ["=DATE(\"x\",1,1)", "#VALUE!"], ["=DATE(2026,{1,2},1)", [[46023,46054]]], ["=DATE(B1,1,1)", 2], ["=YEAR(A1)", 2026], ["=MONTH(A1)", 12], ["=DAY(A1)", 10],
  ["=YEAR(C1)", 2026], ["=MONTH(C1)", 12], ["=DAY(D1)", 10], ["=YEAR(E1)", "#VALUE!"], ["=YEAR(G1)", "#NUM!"], ["=DAY(F1)", 10], ["=YEAR(A2)", 2026], ["=MONTH(A2)", 12], ["=MONTH(B2)", 12], ["=MONTH(C2)", 12], ["=MONTH(E2)", 8],
  ["=A2+1", 46367], ["=C2+1", 46367], ["=B2-A1", 0], ["=MONTH(1&D2)", 3], ["=MONTH(D2&1)", 3], ["=MONTH(D2&\" 1\")", 3], ["=MONTH(DATEVALUE(D2&\" 1\"))", 3], ["=MONTH(DATEVALUE(\"1 \"&D2&\" 2026\"))", 3],
  ["=MONTH(\"1 \"&D2&\" 2026\")", 3], ["=DATEVALUE(\"1-\"&\"Mar\"&\"-2026\")", 46082], ["=MONTH(\"1-Mar-2026\")", 3], ["=VALUE(\"1-Mar-2026\")", 46082], ["=MONTH(\"22-AUG-2011\")", 8], ["=DAY(\"15-Apr-11\")", 15],
  ["=MONTH(B1)", 1], ["=YEAR(B1)", 1900], ["=DAY(B1)", 0], ["=SUMPRODUCT(--(MONTH(A5:A9)=12))", 0], ["=WEEKDAY(A1)", 5], ["=WEEKDAY(A1,2)", 4], ["=WEEKDAY(A1,3)", 3], ["=WEEKDAY(A1,{1,2})", [[5,4]]], ["=WEEKDAY(A1,0)", "#NUM!"],
  ["=WEEKDAY(A1,18)", "#NUM!"], ["=WEEKDAY(A1,11)", 4], ["=WEEKDAY(A1,14)", 1], ["=WEEKDAY(A1,13)", 2], ["=WEEKDAY(B1)", 7], ["=WEEKDAY(\"12/10/2026\")", 5], ["=WEEKDAY(A1,2)>5", false],
  ["=CHOOSE(WEEKDAY(A1),\"Su\",\"Mo\",\"Tu\",\"We\",\"Th\",\"Fr\",\"Sa\")", "Th"], ["=TODAY()", 46366], ["=NOW()", 46366.5], ["=TODAY()-A1", 0], ["=YEAR(TODAY())", 2026],
]);
table("EDATE EOMONTH DATEDIF", [[46053,45351,null,"2026-01-31","31-Jan-2026"]], [
  ["=EDATE(A1,1)", 46081], ["=EDATE(A1,-1)", 46022], ["=EDATE(B1,12)", 45716], ["=EDATE(B1,48)", 46812], ["=EDATE(A1,\"1\")", 46081], ["=EDATE(\"x\",1)", "#VALUE!"], ["=EDATE(D1,1)", 46081], ["=EDATE(E1,1)", 46081],
  ["=EDATE(A1,-9999)", "#NUM!"], ["=EDATE(A1,{1;2})", [[46081],[46112]]], ["=EDATE(A1,-1.9)", 46022], ["=EOMONTH(A1,0)", 46053], ["=EOMONTH(A1,1)", 46081], ["=EOMONTH(DATE(2024,1,15),1)", 45351], ["=EOMONTH(A1,-1)", 46022],
  ["=EOMONTH(A1,-1)+1", 46023], ["=EOMONTH(A1,11)", 46387], ["=DAY(EOMONTH(B1,0))", 29], ["=EOMONTH(E1,0)", 46053], ["=EOMONTH(A1,12)", 46418], ["=EOMONTH(A1,-25)", 45291], ["=DATEDIF(DATE(1980,5,15),DATE(2026,5,14),\"Y\")", 45],
  ["=DATEDIF(DATE(1980,5,15),DATE(2026,5,15),\"y\")", 46], ["=DATEDIF(DATE(2026,1,1),DATE(2026,12,31),\"M\")", 11], ["=DATEDIF(DATE(2026,1,1),DATE(2026,12,31),\"D\")", 364], ["=DATEDIF(DATE(2024,3,20),DATE(2026,12,10),\"YM\")", 8],
  ["=DATEDIF(DATE(2024,3,20),DATE(2026,12,10),\"MD\")", 20], ["=DATEDIF(DATE(2024,3,20),DATE(2026,12,10),\"YD\")", 265], ["=DATEDIF(DATE(2026,1,2),DATE(2026,1,1),\"D\")", "#NUM!"], ["=DATEDIF(B1,DATE(2025,2,28),\"Y\")", 0],
  ["=DATEDIF(B1,DATE(2025,3,1),\"Y\")", 1], ["=DATEDIF(A1,A1,\"M\")", 0], ["=DATEDIF(E1,\"1-Mar-2026\",\"M\")", 1], ["=DATEDIF(\"2026-01-31\",\"2026-03-01\",\"D\")", 29], ["=DATEDIF(A1,DATE(2026,2,28),\"M\")", 0],
]);
table("DATEVALUE TIMEVALUE TIME HOUR MINUTE SECOND", [[46366.65625,null,"15:45:30","3:45 PM"]], [
  ["=DATEVALUE(\"12/10/2026\")", 46366], ["=DATEVALUE(\"2026-12-10\")", 46366], ["=DATEVALUE(\"10-Dec-26\")", 46366], ["=DATEVALUE(\"Dec 10, 2026\")", 46366], ["=DATEVALUE(\"2026-12-10 15:45\")", 46366],
  ["=DATEVALUE(\"1/1/29\")", 47119], ["=DATEVALUE(\"1/1/30\")", 10959], ["=DATEVALUE(\"5/12/45\")", 16569], ["=YEAR(\"1/1/31\")", 1931], ["=DATEVALUE(\"1/1/50\")", 18264], ["=DATEVALUE(\"2/29/2025\")", "#VALUE!"],
  ["=DATEVALUE(\"\")", "#VALUE!"], ["=DATEVALUE(B1)", "#VALUE!"], ["=TIMEVALUE(\"15:45\")", 0.65625], ["=TIMEVALUE(D1)", 0.65625], ["=TIMEVALUE(C1)", 0.6565972222222223], ["=TIME(15,45,0)", 0.65625], ["=TIME(24,0,0)", 0],
  ["=TIME(0,90,0)", 0.0625], ["=TIME(12,0,-1)", 0.4999884259259259], ["=TIME(1.5,0,0)", 0.041666666666666664], ["=HOUR(A1)", 15], ["=MINUTE(A1)", 45], ["=SECOND(A1)", 0], ["=HOUR(D1)", 15], ["=HOUR(C1)", 15], ["=SECOND(C1)", 30],
  ["=HOUR(1.0625)", 1], ["=HOUR(B1)", 0], ["=MINUTE(\"0:59\")", 59], ["=HOUR(\"3 PM\")", 15], ["=HOUR(TIME(23,59,59))", 23], ["=MINUTE(8/24+1E-12)", 0],
]);
// =YEARFRAC(DATE(1980,5,15),DATE(2026,5,15),1): 16,801 days over the mean of the 47 years 1980 to 2026: 45.998, not 46
// =YEARFRAC(DATE(2024,2,29),DATE(2025,2,28),0): both are the last day of February: 30 to 30
table("DAYS DAYS360 YEARFRAC", [[40909,41120]], [
  ["=DAYS(B1,A1)", 211], ["=DAYS(\"2026-12-10\",\"2026-12-01\")", 9], ["=DAYS(A1,B1)", -211], ["=DAYS360(DATE(2026,1,31),DATE(2026,2,28))", 28], ["=DAYS360(DATE(2026,2,28),DATE(2026,3,31))", 30],
  ["=DAYS360(DATE(2026,1,30),DATE(2026,1,31))", 0], ["=DAYS360(DATE(2026,1,29),DATE(2026,1,31))", 2], ["=DAYS360(DATE(2026,1,29),DATE(2026,1,31),TRUE)", 1], ["=YEARFRAC(A1,B1)", 0.58055556, 1e-7],
  ["=YEARFRAC(A1,B1,1)", 0.57650273, 1e-7], ["=YEARFRAC(A1,B1,2)", 0.5861111111111111], ["=YEARFRAC(A1,B1,3)", 0.57808219, 1e-7], ["=YEARFRAC(A1,B1,4)", 0.5805555555555556], ["=YEARFRAC(B1,A1)", 0.58055556, 1e-7],
  ["=YEARFRAC(A1,A1)", 0], ["=YEARFRAC(A1,B1,5)", "#NUM!"], ["=INT(YEARFRAC(DATE(1980,5,15),DATE(2026,5,14)))", 45], ["=YEARFRAC(DATE(1980,5,15),DATE(2026,5,15),1)", 45.9979612046368],
  ["=YEARFRAC(DATE(2026,1,1),DATE(2027,1,1),1)", 1], ["=YEARFRAC(DATE(2024,2,29),DATE(2025,2,28),0)", 1], ["=YEARFRAC(DATE(2026,1,31),DATE(2026,2,28),0)", 0.07777777777777778], ["=YEARFRAC(\"x\",A1)", "#VALUE!"],
  ["=YEARFRAC(\"2012-01-01\",\"2012-07-30\")", 0.58055556, 1e-7],
]);
table("weeks at the ends of years", [[46023]], [
  ["=WEEKNUM(DATE(2026,1,1))", 1], ["=WEEKNUM(DATE(2026,1,4))", 2], ["=WEEKNUM(DATE(2026,1,4),2)", 1], ["=WEEKNUM(DATE(2026,1,5),2)", 2], ["=WEEKNUM(DATE(2026,12,31))", 53], ["=WEEKNUM(DATE(2026,12,31),21)", 53],
  ["=WEEKNUM(DATE(2027,1,1),21)", 53], ["=WEEKNUM(DATE(2027,1,1))", 1], ["=ISOWEEKNUM(DATE(2025,12,29))", 1], ["=ISOWEEKNUM(DATE(2025,12,28))", 52], ["=ISOWEEKNUM(DATE(2027,1,3))", 53], ["=ISOWEEKNUM(DATE(2027,1,4))", 1],
  ["=ISOWEEKNUM(DATE(2020,12,31))", 53], ["=ISOWEEKNUM(DATE(2024,12,30))", 1], ["=WEEKNUM(DATE(2026,12,10),21)", 50], ["=ISOWEEKNUM(\"2026-12-10\")", 50], ["=WEEKNUM(A1,10)", "#NUM!"], ["=ISOWEEKNUM(\"x\")", "#VALUE!"],
]);
// =NETWORKDAYS.INTL(A1,B1,7): Friday and Saturday off: 1 Dec is a Tuesday; 31 - 4 Fridays - 4 Saturdays
table("NETWORKDAYS and WORKDAY", [[46357,46387,46381,46382],["x",null]], [
  ["=NETWORKDAYS(A1,B1)", 23], ["=NETWORKDAYS(A1,B1,C1:D1)", 22], ["=NETWORKDAYS(B1,A1)", -23], ["=NETWORKDAYS(A1,B1,B2)", 23], ["=NETWORKDAYS(A1,A1)", 1], ["=NETWORKDAYS(DATE(2026,12,5),DATE(2026,12,6))", 0],
  ["=NETWORKDAYS(A1,B1,{46381,46381})", 22], ["=NETWORKDAYS(A2,B1)", "#VALUE!"], ["=NETWORKDAYS(A1,B1,A2)", "#VALUE!"], ["=NETWORKDAYS.INTL(A1,B1,1)", 23], ["=NETWORKDAYS.INTL(A1,B1,11)", 27],
  ["=NETWORKDAYS.INTL(A1,B1,\"0000011\",C1)", 22], ["=NETWORKDAYS.INTL(A1,B1,\"0000001\")", 27], ["=NETWORKDAYS.INTL(A1,B1,7)", 23], ["=NETWORKDAYS.INTL(A1,B1,\"0000000\")", 31], ["=NETWORKDAYS.INTL(A1,B1,8)", "#NUM!"],
  ["=NETWORKDAYS.INTL(A1,B1,\"000\")", "#VALUE!"], ["=NETWORKDAYS.INTL(A1,B1,,C1)", 22], ["=WORKDAY(A1,10)", 46371], ["=WORKDAY(A1,20,C1)", 46386], ["=WORKDAY(A1,-1)", 46356], ["=WORKDAY(A1,0)", 46357],
  ["=WORKDAY(DATE(2026,12,5),1)", 46363], ["=WORKDAY(DATE(2026,12,24),1,C1:D1)", 46384], ["=WORKDAY(B1+1,-1)", 46387], ["=WORKDAY.INTL(A1,6,\"0000001\")", 46364], ["=WORKDAY.INTL(A1,5,\"1111100\")", 46375],
  ["=WORKDAY(\"1-Dec-2026\",10)", 46371], ["=WORKDAY.INTL(A1,1,\"1111111\")", "#VALUE!"],
]);
// =VLOOKUP(3,A2:D7,3,FALSE): an empty cell looked up is 0
table("VLOOKUP HLOOKUP", [["Id","Name","City","Age"],[1,"Ann","Delft",30],[3,"Bob",null,41],[5,"bob","Ghent",25],["7","Cy*","Bonn",60],[9,"=1/0","Rome",null],[null,"Eve","Oslo",18]], [
  ["=VLOOKUP(3,A2:D7,2,FALSE)", "Bob"], ["=VLOOKUP(3,A2:D7,3,FALSE)", 0], ["=VLOOKUP(3,A2:D7,3,FALSE)&\"\"", ""], ["=VLOOKUP(3,A2:D7,3,FALSE)=\"\"", true], ["=VLOOKUP(\"3\",A2:D7,2,FALSE)", "#N/A"],
  ["=VLOOKUP(7,A2:D7,2,FALSE)", "#N/A"], ["=VLOOKUP(\"7\",A2:D7,2,FALSE)", "Cy*"], ["=VLOOKUP(--\"3\",A2:D7,2,FALSE)", "Bob"], ["=VLOOKUP(9,A2:D7,2,FALSE)", "#DIV/0!"], ["=VLOOKUP(4,A2:D7,2,FALSE)", "#N/A"],
  ["=VLOOKUP(4,A2:D7,2)", "Bob"], ["=VLOOKUP(4,A2:D7,2,TRUE)", "Bob"], ["=VLOOKUP(0,A2:D7,2)", "#N/A"], ["=VLOOKUP(99,A2:D7,4)", 0], ["=VLOOKUP(3,A2:D7,2,0)", "Bob"], ["=VLOOKUP(3,A2:D7,5,FALSE)", "#REF!"],
  ["=VLOOKUP(3,A2:D7,0,FALSE)", "#VALUE!"], ["=VLOOKUP(1/0,A2:D7,2,FALSE)", "#DIV/0!"], ["=VLOOKUP(A7,A2:D7,2,FALSE)", "#N/A"], ["=VLOOKUP(3,A:D,2,FALSE)", "Bob"], ["=VLOOKUP(3,A2:D7,\"2\",FALSE)", "Bob"],
  ["=VLOOKUP(3,A2:D7,{2,4},FALSE)", [["Bob",41]]], ["=VLOOKUP({1;5},A2:D7,2,FALSE)", [["Ann"],["bob"]]], ["=VLOOKUP(\"BOB\",B2:D7,2,FALSE)", 0], ["=VLOOKUP(\"BOB\",B2:D7,3,FALSE)", 41], ["=VLOOKUP(\"b*\",B2:D7,3,FALSE)", 41],
  ["=VLOOKUP(\"*y~*\",B2:D7,2,FALSE)", "Bonn"], ["=VLOOKUP(\"?ve\",B2:D7,2,FALSE)", "Oslo"], ["=VLOOKUP(\"A\"&\"*\",B2:D7,2,FALSE)", "Delft"], ["=IFERROR(VLOOKUP(\"zz\",B2:D7,2,FALSE),\"none\")", "none"],
  ["=IFNA(VLOOKUP(\"zz\",B2:D7,2,FALSE),\"\")", ""], ["=VLOOKUP(\"Ann \",B2:D7,2,FALSE)", "#N/A"], ["=VLOOKUP(3,{1,\"a\";3,\"b\"},2,FALSE)", "b"], ["=VLOOKUP(TRUE,{TRUE,\"y\";FALSE,\"n\"},2,FALSE)", "y"],
  ["=HLOOKUP(\"Name\",A1:D7,3,FALSE)", "Bob"], ["=HLOOKUP(\"name\",A1:D7,2,FALSE)", "Ann"], ["=HLOOKUP(\"Na*\",A1:D7,2,FALSE)", "Ann"], ["=HLOOKUP(\"x\",A1:D7,2,FALSE)", "#N/A"], ["=HLOOKUP(\"Name\",A1:D7,9,FALSE)", "#REF!"],
  ["=HLOOKUP(\"City\",1:7,3,FALSE)", 0],
]);
table("grades: a table from low to high", [[0,"F"],[55,"D"],[65,"C"],[75,"B"],[85,"A"]], [
  ["=VLOOKUP(54.9,A1:B5,2)", "F"], ["=VLOOKUP(55,A1:B5,2)", "D"], ["=VLOOKUP(100,A1:B5,2)", "A"], ["=VLOOKUP(-1,A1:B5,2)", "#N/A"], ["=LOOKUP(80,A1:A5,B1:B5)", "B"], ["=INDEX(B1:B5,MATCH(70,A1:A5))", "C"],
  ["=XLOOKUP(70,A1:A5,B1:B5,,-1)", "C"], ["=XLOOKUP(70,A1:A5,B1:B5,,1)", "B"], ["=LOOKUP(80,{0,55,65,75,85},{\"F\",\"D\",\"C\",\"B\",\"A\"})", "B"], ["=XLOOKUP(-1,A1:A5,B1:B5,\"?\",-1)", "?"],
  ["=IFS(80>=85,\"A\",80>=75,\"B\",TRUE,\"C\")", "B"],
]);
// =XLOOKUP(1,(B2:B7="bob")*(A2:A7=5),D2:D7): the error in B6 is passed over
table("XLOOKUP", [["Id","Name","City","Age"],[1,"Ann","Delft",30],[3,"Bob",null,41],[5,"bob","Ghent",25],["7","Cy*","Bonn",60],[9,"=1/0","Rome",null],[null,"Eve","Oslo",18]], [
  ["=XLOOKUP(3,A2:A7,B2:B7)", "Bob"], ["=XLOOKUP(3,A2:A7,C2:C7)", 0], ["=XLOOKUP(3,A2:A7,C2:C7)&\"\"", ""], ["=XLOOKUP(\"bob\",B2:B7,D2:D7)", 41], ["=XLOOKUP(\"bob\",B2:B7,D2:D7,,0,-1)", 25],
  ["=XLOOKUP(\"zz\",B2:B7,D2:D7)", "#N/A"], ["=XLOOKUP(\"zz\",B2:B7,D2:D7,\"none\")", "none"], ["=XLOOKUP(\"zz\",B2:B7,D2:D7,\"\")", ""], ["=XLOOKUP(\"zz\",B2:B7,D2:D7,0)", 0], ["=XLOOKUP(\"b*\",B2:B7,D2:D7,,2)", 41],
  ["=XLOOKUP(\"b*\",B2:B7,D2:D7,,2,-1)", 25], ["=XLOOKUP(\"b*\",B2:B7,D2:D7)", "#N/A"], ["=XLOOKUP(\"Cy~*\",B2:B7,D2:D7,,2)", 60], ["=XLOOKUP(\"Cy*\",B2:B7,D2:D7)", 60], ["=XLOOKUP(4,A2:A7,B2:B7,,-1)", "Bob"],
  ["=XLOOKUP(4,A2:A7,B2:B7,,1)", "bob"], ["=XLOOKUP(\"7\",A2:A7,B2:B7)", "Cy*"], ["=XLOOKUP(7,A2:A7,B2:B7)", "#N/A"], ["=XLOOKUP(5,A2:A7,B2:D7)", [["bob","Ghent",25]]], ["=XLOOKUP(\"City\",A1:D1,A2:D2)", "Delft"],
  ["=XLOOKUP(\"City\",A1:D1,A2:D4)", [["Delft"],[null],["Ghent"]]], ["=XLOOKUP({1;5},A2:A7,B2:B7)", [["Ann"],["bob"]]], ["=XLOOKUP(5,A2:A7,XLOOKUP(\"Age\",A1:D1,A2:D7))", 25], ["=XLOOKUP(1/0,A2:A7,B2:B7)", "#DIV/0!"],
  ["=XLOOKUP(9,A2:A7,B2:B7)", "#DIV/0!"], ["=XLOOKUP(9,A2:A7,B2:B7,\"none\")", "#DIV/0!"], ["=XLOOKUP(1,A2:A7,B2:B5)", "#VALUE!"], ["=XLOOKUP(1,A2:B7,C2:C7)", "#VALUE!"], ["=XLOOKUP(1,A2:A7,B2:B7,,3)", "#VALUE!"],
  ["=XLOOKUP(3,A:A,B:B)", "Bob"], ["=XLOOKUP(1,(B2:B7=\"bob\")*(A2:A7=5),D2:D7)", 25], ["=XLOOKUP(3,{1,2,3,4},{\"a\",\"b\",\"c\",\"d\"},,0,2)", "c"], ["=XLOOKUP(2.5,{1,2,3,4},{\"a\",\"b\",\"c\",\"d\"},,-1,2)", "b"],
  ["=XLOOKUP(2.5,{4,3,2,1},{\"a\",\"b\",\"c\",\"d\"},,1,-2)", "b"], ["=XLOOKUP(MAX(A2:A7),A2:A7,B2:B7,,0)", "#DIV/0!"],
]);
table("MATCH INDEX XMATCH LOOKUP", [["Id","Name","City","Age"],[1,"Ann","Delft",30],[3,"Bob",null,41],[5,"bob","Ghent",25],["7","Cy*","Bonn",60],[9,"=1/0","Rome",null],[null,"Eve","Oslo",18]], [
  ["=MATCH(3,A2:A7,0)", 2], ["=MATCH(\"3\",A2:A7,0)", "#N/A"], ["=MATCH(\"7\",A2:A7,0)", 4], ["=MATCH(\"BOB\",B2:B7,0)", 2], ["=MATCH(\"*e\",B2:B7,0)", 6], ["=MATCH(\"Cy~*\",B2:B7,0)", 4], ["=MATCH(4,A2:A7)", 2],
  ["=MATCH(\"City\",A1:D1,0)", 3], ["=MATCH(3,A:A,0)", 3], ["=MATCH(1,{3,2,1},-1)", 3], ["=MATCH(2,{3,2,1},-1)", 2], ["=MATCH(A7,A2:A7,0)", "#N/A"], ["=MATCH(TRUE,{FALSE,TRUE},0)", 2], ["=MATCH({1;5},A2:A7,0)", [[1],[3]]],
  ["=MATCH(1/0,A2:A7,0)", "#DIV/0!"], ["=MATCH(TRUE,INDEX(D2:D7>40,0),0)", 2], ["=MATCH(1,(A2:A7=5)*(C2:C7=\"Ghent\"),0)", 3], ["=MATCH(2,{1,2,2,2,3})", 4], ["=MATCH(2,{1,2,2,2,3},0)", 2], ["=MATCH(\"\",{\"a\",\"\",\"b\"},0)", 2],
  ["=INDEX(B2:B7,2)", "Bob"], ["=INDEX(A2:D7,2,4)", 41], ["=INDEX(A2:D7,0,4)", [[30],[41],[25],[60],[null],[18]]], ["=INDEX(A1:D1,3)", "City"], ["=INDEX(A2:D7,7,1)", "#REF!"], ["=INDEX(A2:D7,1,5)", "#REF!"], ["=INDEX(C2:C7,2)", 0],
  ["=INDEX(C2:C7,2)&\"\"", ""], ["=INDEX(B:B,3)", "Bob"], ["=INDEX(A2:D7,MATCH(\"Eve\",B2:B7,0),MATCH(\"City\",A1:D1,0))", "Oslo"], ["=SUM(INDEX(D2:D7,1):INDEX(D2:D7,3))", 96], ["=INDEX({1,2;3,4},2,1)", 3],
  ["=INDEX(A2:D3,{1,2},1)", [[1,3]]], ["=INDEX(B2:B7,\"2\")", "Bob"], ["=SUM(INDEX(D2:D7,0))", 174], ["=INDEX(B2:B7,1.9)", "Ann"], ["=XMATCH(\"bob\",B2:B7)", 2], ["=XMATCH(\"bob\",B2:B7,0,-1)", 3], ["=XMATCH(4,A2:A7,1)", 3],
  ["=XMATCH(4,A2:A7,-1)", 2], ["=LOOKUP(4,A2:A7,B2:B7)", "Bob"], ["=LOOKUP(2,1/(C2:C7<>\"\"),C2:C7)", "Oslo"], ["=LOOKUP(1E+99,D2:D7)", 18], ["=LOOKUP(\"zzz\",B2:B7)", "Eve"], ["=ADDRESS(1,1)", "$A$1"], ["=ADDRESS(2,28,4)", "AB2"],
  ["=INDIRECT(\"B2\")", "Ann"], ["=INDIRECT(\"B\"&2)", "Ann"], ["=SUM(INDIRECT(\"D2:D4\"))", 96], ["=INDIRECT(\"nope!A1\")", "#REF!"], ["=INDIRECT(ADDRESS(2,2))", "Ann"], ["=INDIRECT(\"\")", "#REF!"], ["=OFFSET(A1,1,1)", "Ann"],
  ["=SUM(OFFSET(D1,1,0,3))", 96], ["=OFFSET(A1,-1,0)", "#REF!"], ["=ROW()", 5001], ["=COLUMN()", 51], ["=ROWS(A2:A7)", 6], ["=COLUMNS(A:D)", 4], ["=ROW(A3:A5)", [[3],[4],[5]]], ["=CHOOSE(2,\"a\",\"b\")", "b"],
  ["=CHOOSE(3,\"a\",\"b\")", "#VALUE!"], ["=CHOOSE(0,\"a\")", "#VALUE!"], ["=SUM(CHOOSE(2,A2:A3,D2:D3))", 71], ["=HYPERLINK(\"https://a.nl\",\"a\")", "a"], ["=AREAS((A1,B2:C3))", 2], ["=FORMULATEXT(B6)", "=1/0"],
  ["=ISFORMULA(B6)", true],
]);
// =SUMIF(A1:A14,5,B1:B14): decided: 05 stays another text (Excel takes it as 5 too: 7)
table("criteria", [[5,1],["5",2],["05",4],["apple",8],["Apple pie",16],[null,32],["=\"\"",64],[0,128],[true,256],["=NA()",512],["a*c",1024],[46366,2048],[-2,4096],["10%",8192]], [
  ["=SUMIF(A1:A14,5,B1:B14)", 3], ["=COUNTIF(A1:A14,\"apple\")", 1], ["=COUNTIF(A1:A14,\"apple*\")", 2], ["=COUNTIF(A1:A14,\"*\")", 7], ["=COUNTIF(A1:A14,\"?????\")", 1], ["=COUNTIF(A1:A14,\"a~*c\")", 1],
  ["=COUNTIF(A1:A14,\"<>\")", 13], ["=COUNTIF(A1:A14,\"\")", 2], ["=COUNTIF(A1:A14,\"=\")", 1], ["=COUNTIF(A1:A14,\">0\")", 2], ["=COUNTIF(A1:A14,\"<0\")", 1], ["=COUNTIF(A1:A14,\"<=0\")", 2], ["=COUNTIF(A1:A14,0)", 1],
  ["=COUNTIF(A1:A14,A6)", 1], ["=COUNTIF(A1:A14,TRUE)", 1], ["=COUNTIF(A1:A14,\"<>apple\")", 13], ["=COUNTIF(A1:A14,\">=apple\")", 2], ["=COUNTIF(A1:A14,\"12/10/2026\")", 1], ["=COUNTIF(A1:A14,\">\"&DATE(2026,1,1))", 1],
  ["=COUNTIF(A1:A14,\"10-Dec-2026\")", 1], ["=COUNTIF(A1:A14,\">=1-Dec-2026\")", 1], ["=SUMIFS(B1:B14,A1:A14,\">=1-Dec-2026\",A1:A14,\"<1-Jan-2027\")", 2048], ["=COUNTIF(A1:A14,\">=2026/12/01\")", 1],
  ["=COUNTIF(A1:A14,\"#N/A\")", 1], ["=COUNTIF(A1:A14,\">\"&A1)", 1], ["=SUMIF(A1:A14,\"<>\",B1:B14)", 16351], ["=COUNTIF(A1:A14,\" apple\")", 0], ["=SUMIFS(B1:B14,A1:A14,\"a*\",B1:B14,\">8\")", 1040],
  ["=COUNTIFS(A1:A14,\"a*\",B1:B14,\"<10\")", 1], ["=AVERAGEIF(A1:A14,\"a*\",B1:B14)", 349.3333333333333], ["=AVERAGEIF(A1:A14,\"zz\",B1:B14)", "#DIV/0!"], ["=SUMIF(A:A,\"apple\",B:B)", 8],
  ["=COUNTIF(A1:A14,{\"apple\",\"a~*c\"})", [[1,1]]], ["=SUMIFS(B1:B14,A1:A14,A6)", 128],
]);
// =E1+1: text TRUE in arithmetic: #VALUE! in Excel too
table("IF and its family", [[null,0,"x","=1/0","TRUE",5,"=\"\""]], [
  ["=IF(TRUE,1,2)", 1], ["=IF(FALSE,1)", false], ["=IF(A1,1,2)", 2], ["=IF(A1=\"\",\"empty\",\"full\")", "empty"], ["=IF(A1=0,\"zero\",\"no\")", "zero"], ["=IF(G1=\"\",\"empty\",\"full\")", "empty"],
  ["=IF(G1=0,\"zero\",\"no\")", "no"], ["=IF(C1,1,2)", "#VALUE!"], ["=IF(D1,1,2)", "#DIV/0!"], ["=IF(TRUE,D1,2)", "#DIV/0!"], ["=IF(TRUE,A1,2)", 0], ["=IF(TRUE,,2)", 0], ["=IF(5,1,2)", 1], ["=IF(E1,1,2)", 1],
  ["=IF({TRUE,FALSE},1,2)", [[1,2]]], ["=IF(F1>3,\"big\",\"small\")", "big"], ["=IF(\"a\"=\"A\",1,2)", 1], ["=IF(FALSE,D1,\"ok\")", "ok"], ["=IF(ISBLANK(A1),\"b\",\"n\")", "b"], ["=IF(ISBLANK(G1),\"b\",\"n\")", "n"],
  ["=IF(A1:C1=\"x\",1,0)", [[0,0,1]]], ["=IFERROR(D1,\"e\")", "e"], ["=IFERROR(5,\"e\")", 5], ["=IFERROR(A1,\"e\")", 0], ["=IFERROR(D1,)", 0], ["=IFERROR(A1:D1,\"e\")", [[null,0,"x","e"]]], ["=IFNA(NA(),0)", 0],
  ["=IFNA(D1,0)", "#DIV/0!"], ["=IFS(F1>9,\"a\",F1>3,\"b\")", "b"], ["=IFS(F1>9,\"a\")", "#N/A"], ["=IFS(D1,\"a\")", "#DIV/0!"], ["=SWITCH(F1,5,\"five\",\"other\")", "five"], ["=SWITCH(6,5,\"five\",\"other\")", "other"],
  ["=SWITCH(6,5,\"five\")", "#N/A"], ["=SWITCH(TRUE,F1>9,\"a\",F1>3,\"b\",\"c\")", "b"], ["=SWITCH(\"5\",5,\"n\",\"5\",\"t\")", "t"], ["=AND(TRUE,FALSE)", false], ["=AND(F1>1,F1<9)", true], ["=AND(A1:C1)", false],
  ["=OR(FALSE,F1=5)", true], ["=OR(D1,TRUE)", "#DIV/0!"], ["=AND(TRUE,\"x\")", "#VALUE!"], ["=NOT(A1)", true], ["=XOR(TRUE,FALSE)", true], ["=AND(TRUE,)", false], ["=NOT(5)", false], ["=OR(F1={1,5})", true],
  ["=AND(\"TRUE\",TRUE)", true], ["=ISBLANK(A1)", true], ["=ISBLANK(G1)", false], ["=ISNUMBER(F1)", true], ["=ISNUMBER(\"5\")", false], ["=ISTEXT(C1)", true], ["=ISTEXT(A1)", false], ["=ISNONTEXT(A1)", true],
  ["=ISERROR(D1)", true], ["=ISERR(D1)", true], ["=ISNA(D1)", false], ["=ISLOGICAL(TRUE)", true], ["=ISLOGICAL(E1)", false], ["=ISEVEN(4)", true], ["=ISODD(4)", false], ["=ISEVEN(A1)", true], ["=ISEVEN(\"x\")", "#VALUE!"],
  ["=TYPE(A1)", 1], ["=TYPE(C1)", 2], ["=TYPE(D1)", 16], ["=N(C1)", 0], ["=N(TRUE)", 1], ["=ERROR.TYPE(D1)", 2], ["=ERROR.TYPE(1)", "#N/A"], ["=ISREF(A1)", true], ["=SHEET()", 1], ["=SHEETS()", 1], ["=CELL(\"row\",F1)", 1],
  ["=CELL(\"contents\",F1)", 5], ["=CELL(\"address\",F1)", "$F$1"], ["=ISDATE(DATE(2026,1,1))", true], ["=ISDATE(\"10-Dec-2026\")", true], ["=ISDATE(\"2026/12/10\")", true], ["=ISDATE(\"abc\")", false], ["=1/0", "#DIV/0!"],
  ["=C1+1", "#VALUE!"], ["=A1+1", 1], ["=E1+1", "#VALUE!"], ["=TRUE+1", 2], ["=\"5\"*2", 10], ["=5%", 0.05], ["=A1&\"x\"", "x"], ["=\"a\"<\"b\"", true], ["=\"a\"=\"A\"", true], ["=\"10\"<\"9\"", true], ["=10<\"9\"", true],
  ["=TRUE>\"z\"", true], ["=\"\u00e9\"<\"z\"", true], ["=\"\u00c9mile\"<\"Frank\"", true],
]);
// =FILTER(A2:C5,B2:B5="Z"): as Google; Excel #CALC!
table("FILTER", [["Name","Dept","Pay"],["Ann","A",10],["Bob","B",20],["Cy","A",null],["Dee","C",40]], [
  ["=FILTER(A2:A5,B2:B5=\"A\")", [["Ann"],["Cy"]]], ["=FILTER(A2:C5,B2:B5=\"A\")", [["Ann","A",10],["Cy","A",null]]], ["=FILTER(A2:C5,B2:B5=\"Z\")", "#N/A"], ["=FILTER(A2:C5,B2:B5=\"Z\",\"none\")", "none"],
  ["=FILTER(A2:C5,B2:B5=\"Z\",\"\")", ""], ["=IFERROR(FILTER(A2:C5,B2:B5=\"Z\"),\"x\")", "x"], ["=FILTER(A2:A5,(B2:B5=\"A\")*(C2:C5>5))", "Ann"], ["=FILTER(A2:A5,(B2:B5=\"A\")+(B2:B5=\"C\"))", [["Ann"],["Cy"],["Dee"]]],
  ["=FILTER(A1:C5,{1,0,1})", [["Name","Pay"],["Ann",10],["Bob",20],["Cy",null],["Dee",40]]], ["=FILTER(A2:A5,B2:B4=\"A\")", "#VALUE!"], ["=FILTER(A2:A5,C2:C5)", [["Ann"],["Bob"],["Dee"]]], ["=SUM(FILTER(C2:C5,B2:B5=\"A\"))", 10],
  ["=COUNTA(FILTER(A2:A5,B2:B5=\"A\"))", 2], ["=ROWS(FILTER(A2:A5,B2:B5=\"B\"))", 1], ["=FILTER(A2:A5,1/(C2:C5-10)>0)", "#DIV/0!"], ["=FILTER(A2:A5,ISNUMBER(SEARCH(\"e\",A2:A5)))", "Dee"],
  ["=FILTER(A:A,B:B=\"A\")", [["Ann"],["Cy"]]],
]);
table("SORT SORTBY UNIQUE SEQUENCE", [["b",2],["a",2],[null,null],["C",1],["a",3],["\u00c9mile",5],["Zoe",4],["Frank",6]], [
  ["=SORT(B1:B5)", [[1],[2],[2],[3],[null]]], ["=SORT(B1:B5,,-1)", [[3],[2],[2],[1],[null]]], ["=SORT(A1:B5,2,-1)", [["a",3],["b",2],["a",2],["C",1],[null,null]]],
  ["=SORT(A1:B5,{1,2},{1,-1})", [["a",3],["a",2],["b",2],["C",1],[null,null]]], ["=SORT({\"x\";1;TRUE;\"a\";-1})", [[-1],[1],["a"],["x"],[true]]], ["=SORT({\"x\";1;TRUE;\"a\";-1},,-1)", [[true],["x"],["a"],[1],[-1]]],
  ["=SORT({3,1,2})", [[3,1,2]]], ["=SORT({3,1,2},,,TRUE)", [[1,2,3]]], ["=SORT({3,1,2},1,-1,TRUE)", [[3,2,1]]], ["=SORT(A1:B5,3)", "#VALUE!"], ["=SORT(5)", 5], ["=SORT({\"b10\";\"b2\";\"b1\"})", [["b1"],["b10"],["b2"]]],
  ["=SORT(A6:A8)", [["\u00c9mile"],["Frank"],["Zoe"]]], ["=SORT({\"zebra\";\"\u00d6zil\";\"Olga\";\"Peter\"})", [["Olga"],["\u00d6zil"],["Peter"],["zebra"]]], ["=SORTBY(A6:A8,A6:A8)", [["\u00c9mile"],["Frank"],["Zoe"]]],
  ["=SORT(A1:B2,1,TRUE)", [["a",2],["b",2]]], ["=SORTBY(A1:A2,B1:B2,1)", [["b"],["a"]]], ["=SORTBY(A1:A2,A1:A2,-1)", [["b"],["a"]]], ["=SORTBY(A1:A5,B1:B5)", [["C"],["b"],["a"],["a"],[null]]], ["=UNIQUE({1;2;2;3})", [[1],[2],[3]]],
  ["=UNIQUE({\"a\";\"A\";\"b\"})", [["a"],["b"]]], ["=UNIQUE({1;\"1\"})", [[1],["1"]]], ["=UNIQUE({1;2;2;3},,TRUE)", [[1],[3]]], ["=UNIQUE({1,1,2},TRUE)", [[1,2]]], ["=UNIQUE({1,1,2})", [[1,1,2]]],
  ["=UNIQUE({1,2;1,2;1,3})", [[1,2],[1,3]]], ["=COUNTA(UNIQUE(A1:A2))", 2], ["=SORT(UNIQUE({3;1;3}))", [[1],[3]]], ["=ROWS(UNIQUE(A1:A5))", 4], ["=SEQUENCE(3)", [[1],[2],[3]]], ["=SEQUENCE(1,3)", [[1,2,3]]],
  ["=SEQUENCE(2,2,10,5)", [[10,15],[20,25]]], ["=SEQUENCE(3,,0)", [[0],[1],[2]]], ["=SEQUENCE(1)", 1], ["=SEQUENCE(-1)", "#VALUE!"], ["=TEXT(SEQUENCE(3,,DATE(2026,1,1),31),\"mmm\")", [["Jan"],["Feb"],["Mar"]]],
]);
table("TAKE DROP VSTACK HSTACK TOCOL WRAPROWS EXPAND CHOOSECOLS LET LAMBDA", [[1,2,3],[4,5,6],[7,8,9]], [
  ["=TAKE(A1:C3,1)", [[1,2,3]]], ["=TAKE(A1:C3,-1)", [[7,8,9]]], ["=TAKE(A1:C3,,1)", [[1],[4],[7]]], ["=TAKE(A1:C3,,-1)", [[3],[6],[9]]], ["=DROP(A1:C3,1)", [[4,5,6],[7,8,9]]], ["=DROP(A1:C3,,-1)", [[1,2],[4,5],[7,8]]],
  ["=DROP(A1:C3,5)", "#CALC!"], ["=VSTACK(A1:C1,A3:C3)", [[1,2,3],[7,8,9]]], ["=HSTACK(A1:A3,C1:C3)", [[1,3],[4,6],[7,9]]], ["=VSTACK({1,2},{3})", [[1,2],[3,"#N/A"]]], ["=IFNA(VSTACK({1,2},{3}),\"\")", [[1,2],[3,""]]],
  ["=TOCOL(A1:B2)", [[1],[2],[4],[5]]], ["=TOCOL(A1:B2,,TRUE)", [[1],[4],[2],[5]]], ["=TOROW(A1:B2)", [[1,2,4,5]]], ["=WRAPROWS({1,2,3,4,5},2,0)", [[1,2],[3,4],[5,0]]], ["=WRAPCOLS({1,2,3,4,5},2,0)", [[1,3,5],[2,4,0]]],
  ["=EXPAND({1,2},2,3,0)", [[1,2,0],[0,0,0]]], ["=CHOOSECOLS(A1:C3,3,1)", [[3,1],[6,4],[9,7]]], ["=CHOOSECOLS(A1:C3,-1)", [[3],[6],[9]]], ["=CHOOSEROWS(A1:C3,2)", [[4,5,6]]], ["=TRANSPOSE(A1:C1)", [[1],[2],[3]]],
  ["=TAKE(SORT(A1:A3,,-1),2)", [[7],[4]]], ["=SUM(TAKE(A1:A3,2))", 5], ["=LET(a,1,b,2,a+b)", 3], ["=LET(r,A1:A3,SUM(r)/COUNT(r))", 4], ["=LAMBDA(x,x*2)(4)", 8], ["=MAP(A1:A3,LAMBDA(v,v*2))", [[2],[8],[14]]],
  ["=BYROW(A1:C3,LAMBDA(r,SUM(r)))", [[6],[15],[24]]], ["=BYROW(A1:C3,SUM)", [[6],[15],[24]]], ["=BYCOL(A1:C3,LAMBDA(c,MAX(c)))", [[7,8,9]]], ["=REDUCE(0,A1:A3,LAMBDA(a,v,a+v))", 12],
  ["=SCAN(0,A1:A3,LAMBDA(a,v,a+v))", [[1],[5],[12]]], ["=MAKEARRAY(2,2,LAMBDA(r,c,r+c))", [[2,3],[3,4]]], ["=PERCENTOF(A1:A1,A1:A3)", 0.08333333333333333], ["=SUM(A1:C1*A2:C2)", 32], ["=SUM(--(A1:C3>4))", 5],
  ["=TRIMRANGE(A1:E9)", [[1,2,3],[4,5,6],[7,8,9]]],
]);
// =GROUPBY(A1:A6,D1:D6,SUM): found by itself, the names row shows only with several group levels or value columns, says the page
// =GROUPBY(B2:B6,D2:D6,HSTACK(COUNT,SUM)): exceljet: several functions get their names on top
// =PIVOTBY(A2:A6,C2:C6,D2:D6,PERCENTOF): relative_to left out: a part of its column's total
// =PIVOTBY(A2:A6,C2:C6,D2:D6,PERCENTOF,0,0,,0,,,1): 1: a part of its row's total
table("GROUPBY PIVOTBY", [["Region","Product","Year","Amount"],["East","Pen",2025,10],["West","Ink",2025,20],["East","Ink",2026,30],["West","Pen",2026,100],["east","Pen",2026,5]], [
  ["=GROUPBY(A2:A6,D2:D6,SUM)", [["East",45],["West",120],["Total",165]]], ["=GROUPBY(A2:A6,D2:D6,SUM,,0)", [["East",45],["West",120]]], ["=GROUPBY(A2:A6,D2:D6,SUM,0,0,-2)", [["West",120],["East",45]]],
  ["=GROUPBY(A1:A6,D1:D6,SUM,3)", [["Region","Amount"],["East",45],["West",120],["Total",165]]], ["=GROUPBY(A1:A6,D1:D6,SUM,1)", [["East",45],["West",120],["Total",165]]],
  ["=GROUPBY(A1:A6,D1:D6,SUM)", [["East",45],["West",120],["Total",165]]], ["=GROUPBY(A2:A6,D2:D6,AVERAGE,0,0)", [["East",15],["West",60]]], ["=GROUPBY(A2:A6,D2:D6,COUNT,0,0)", [["East",3],["West",2]]],
  ["=GROUPBY(A2:A6,D2:D6,PERCENTOF,0,0)", [["East",0.2727272727272727],["West",0.7272727272727273]]], ["=GROUPBY(B2:B6,D2:D6,HSTACK(COUNT,SUM))", [["","COUNT","SUM"],["Ink",2,50],["Pen",3,115],["Total",5,165]]],
  ["=PIVOTBY(A2:A6,C2:C6,D2:D6,PERCENTOF)", [["",2025,2026,"Total"],["East",0.3333333333333333,0.25925925925925924,0.2727272727272727],["West",0.6666666666666666,0.7407407407407407,0.7272727272727273],["Total",1,1,1]]],
  ["=PIVOTBY(A2:A6,C2:C6,D2:D6,PERCENTOF,0,0,,0,,,1)", [["",2025,2026],["East",0.2222222222222222,0.7777777777777778],["West",0.16666666666666666,0.8333333333333334]]],
  ["=PIVOTBY(A2:A6,C2:C6,D2:D6,PERCENTOF,0,0,,0,,,2)", [["",2025,2026],["East",0.06060606060606061,0.21212121212121213],["West",0.12121212121212122,0.6060606060606061]]],
  ["=GROUPBY(A2:A6,B2:B6,ARRAYTOTEXT,0,0)", [["East","Pen, Ink, Pen"],["West","Ink, Pen"]]], ["=GROUPBY(A2:A6,D2:D6,SUM,0,-1)", [["Total",165],["East",45],["West",120]]],
  ["=GROUPBY(A2:A6,D2:D6,SUM,0,0,,C2:C6=2026)", [["East",35],["West",100]]], ["=PIVOTBY(A2:A6,C2:C6,D2:D6,SUM)", [["",2025,2026,"Total"],["East",10,35,45],["West",20,100,120],["Total",30,135,165]]],
  ["=PIVOTBY(A2:A6,C2:C6,D2:D6,SUM,0,0,,0)", [["",2025,2026],["East",10,35],["West",20,100]]],
]);
table("QUERY", [["Region","Product","Year","Amount"],["East","Pen",2025,10],["West","Ink",2025,20],["East","Ink",2026,30],["West","Pen",2026,100],["east","Pen",2026,5]], [
  ["=QUERY(A1:D6,\"select A, D where C = 2026\")", [["Region","Amount"],["East",30],["West",100],["east",5]]], ["=QUERY(A1:D6,\"select B, sum(D) group by B\")", [["Product","sum Amount"],["Ink",50],["Pen",115]]],
  ["=QUERY(A1:D6,\"select B, sum(D) group by B order by sum(D) desc\")", [["Product","sum Amount"],["Pen",115],["Ink",50]]], ["=QUERY(A1:D6,\"select A where B = 'Pen' and D > 9\")", [["Region"],["East"],["West"]]],
  ["=QUERY(A1:D6,\"select A, D order by D desc limit 2\")", [["Region","Amount"],["West",100],["East",30]]], ["=QUERY(A1:D6,\"select A, D order by D desc limit 2 offset 1\")", [["Region","Amount"],["East",30],["West",20]]],
  ["=QUERY(A1:D6,\"select count(A)\")", [["count Region"],[5]]], ["=QUERY(A1:D6,\"select A, count(A) group by A\")", [["Region","count Region"],["East",2],["West",2],["east",1]]],
  ["=QUERY(A1:D6,\"select upper(A), D where lower(A) = 'east'\")", [["upper(Region)","Amount"],["EAST",10],["EAST",30],["EAST",5]]], ["=QUERY(A1:D6,\"select A where A like 'E%'\")", [["Region"],["East"],["East"]]],
  ["=QUERY(A1:D6,\"select A where A matches 'E.*|W.*'\")", [["Region"],["East"],["West"],["East"],["West"]]], ["=QUERY(A1:D6,\"select avg(D), min(D), max(D)\")", [["avg Amount","min Amount","max Amount"],[33,5,100]]],
  ["=QUERY(A1:D6,\"select B, sum(D) group by B label sum(D) 'Total', B 'What'\")", [["What","Total"],["Ink",50],["Pen",115]]],
  ["=QUERY(A1:D6,\"select * where not B contains 'P'\")", [["Region","Product","Year","Amount"],["West","Ink",2025,20],["East","Ink",2026,30]]],
  ["=QUERY(A1:D6,\"select A, D where D >= 20 or C = 2025\")", [["Region","Amount"],["East",10],["West",20],["East",30],["West",100]]],
]);

// [locale, what is typed, the value it is, how it shows (null: either way)]
test("what is typed is the value Excel makes of it, or stays the text it is", () => {
  const near = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 * Math.max(1, Math.abs(b)) : a === b);
  for (const [l, t, want, look] of [
  ["en-US", "12.5", 12.5, "12.5"], ["en-US", "1,200", 1200, "1,200"], ["en-US", "$1,200.50", 1200.5, "$1,200.50"], ["en-US", "15%", 0.15, "15%"], ["en-US", "(500)", -500, null], ["en-US", "1e5", 100000, null],
  ["en-US", "-5", -5, "-5"], ["en-US", "+5", 5, "5"], ["en-US", ".5", 0.5, "0.5"], ["en-US", " 5 ", 5, "5"], ["en-US", "TRUE", true, "TRUE"], ["en-US", "true", true, "TRUE"], ["en-US", "5 kg", "5 kg", null],
  ["en-US", "0612345678", "0612345678", null], ["en-US", "12/10/2026", 46366, "12/10/2026"], ["en-US", "2026-12-10", 46366, null], ["en-US", "12/10/26", 46366, null], ["en-US", "Dec 10, 2026", 46366, null],
  ["en-US", "December 10, 2026", 46366, null], ["en-US", "10 Dec 2026", 46366, null], ["en-US", "10-Dec-2026", 46366, "10-Dec-2026"], ["en-US", "10-Dec-26", 46366, "10-Dec-26"], ["en-US", "10-DEC-2026", 46366, "10-Dec-2026"],
  ["en-US", "10 Dec 26", 46366, "10 Dec 2026"], ["en-US", "2026/12/10", 46366, "2026/12/10"], ["en-US", "10/Dec/2026", 46366, "10/Dec/2026"], ["en-US", "2026/12/10 15:45", 46366.65625, "2026/12/10 15:45"],
  ["en-US", "10-Dec-2026 15:45", 46366.65625, null], ["en-US", "3/4/45", 16500, "3/4/1945"], ["en-US", "7/1/38", 14062, "7/1/1938"], ["en-US", "7/1/29", 47300, "7/1/2029"], ["en-US", "3:45 PM", 0.65625, "3:45 PM"],
  ["en-US", "3:45pm", 0.65625, "3:45 PM"], ["en-US", "3 PM", 0.625, "3:00 PM"], ["en-US", "15:45", 0.65625, "15:45"], ["en-US", "15:45:30", 0.6565972222222223, "15:45:30"], ["en-US", "12/10/2026 3:45 PM", 46366.65625, null],
  ["en-US", "2026-12-10T15:45", 46366.65625, null], ["en-US", "2026-12-10 15:45:30", 46366.65659722222, null], ["en-US", "15:45:30.5", 0.6566030092592593, null], ["en-US", "2026-12-10 15:45:30.123", 46366.65659864583, null],
  ["en-US", "1/2", "1/2", null], ["en-US", "\u20ac5", 5, "\u20ac5"], ["en-US", "$-5", -5, "-$5"], ["en-US", "-$5", -5, "-$5"], ["en-US", "5-", "5-", null], ["en-US", "1.2.3", "1.2.3", null], ["en-US", "10.1.12", "10.1.12", null],
  ["en-US", "2/30/2026", "2/30/2026", null], ["en-US", "=1+1", undefined, null], ["en-US", "'5", "5", null], ["en-GB", "10/12/2026", 46366, "10/12/2026"], ["en-GB", "10 December 2026", 46366, null],
  ["en-GB", "10-Dec-26", 46366, "10-Dec-26"], ["en-GB", "\u00a35.50", 5.5, "\u00a35.50"], ["nl-NL", "1,5", 1.5, "1,5"], ["nl-NL", "1.234,56", 1234.56, "1.234,56"], ["nl-NL", "1.234", 1234, "1.234"],
  ["nl-NL", "10-12-2026", 46366, "10-12-2026"], ["nl-NL", "10/12/2026", 46366, "10-12-2026"], ["nl-NL", "3 maart 2026", 46084, "3 mrt 2026"], ["nl-NL", "10 december 2026", 46366, "10 dec 2026"],
  ["nl-NL", "10-dec-2026", 46366, null], ["nl-NL", "10-mei-26", 46152, null], ["nl-NL", "\u20ac 12,50", 12.5, "\u20ac 12,50"], ["nl-NL", "12,5%", 0.125, "12,5%"], ["nl-NL", "15:45", 0.65625, "15:45"],
  ["de-DE", "1.234,56", 1234.56, "1.234,56"], ["de-DE", "10.12.2026", 46366, "10.12.2026"], ["de-DE", "10.12.26", 46366, "10.12.2026"], ["de-DE", "10. Dezember 2026", 46366, null], ["de-DE", "3. M\u00e4rz 2026", 46084, null],
  ["de-DE", "1 Mai 2026", 46143, "1 Mai 2026"], ["de-DE", "12,50 \u20ac", 12.5, "12,50 \u20ac"], ["fr-FR", "1 234,56", 1234.56, "1 234,56"], ["fr-FR", "1\u202f234,56", 1234.56, "1 234,56"],
  ["fr-FR", "10/12/2026", 46366, "10/12/2026"], ["fr-FR", "3 f\u00e9vrier 2026", 46056, null], ["fr-FR", "1 avril 2026", 46113, null], ["fr-FR", "15 ao\u00fbt 2026", 46249, null], ["fr-FR", "10 d\u00e9cembre 2026", 46366, null],
  ["fr-FR", "14 juillet 2026", 46217, null], ["fr-FR", "1 juin 2026", 46174, null], ["fr-FR", "12,50 \u20ac", 12.5, "12,50 \u20ac"], ["fr-FR", "5 mars 2026", 46086, null],
  ]) { const p = parseInput(t, l); assert.ok(near(p.v, want), `${t}, ${l}: ${JSON.stringify(p.v)}`); if (look != null) assert.equal(formatValue(p.v, p.fmt, l).text, look, `${t}, ${l}`); }
});
// [value, format, locale, how it shows]
test("formats show a value as Excel does", () => {
  for (const [v, f, l, want] of [
  [46366, "d mmmm yyyy", "en-US", "10 December 2026"], [46366, "d mmmm yyyy", "nl-NL", "10 december 2026"], [46366, "dddd d mmmm yyyy", "nl-NL", "donderdag 10 december 2026"], [46366, "ddd d mmm", "nl-NL", "do 10 dec"],
  [46366, "d. mmmm yyyy", "de-DE", "10. Dezember 2026"], [46366, "mmm yyyy", "de-DE", "Dez 2026"], [46366, "d mmmm yyyy", "fr-FR", "10 d\u00e9cembre 2026"], [46366, "dddd", "fr-FR", "jeudi"],
  [46082, "mmm yyyy", "nl-NL", "mrt 2026"], [46143, "mmmm", "nl-NL", "mei"], [46366, "mmm-yy", "en-GB", "Dec-26"], [46366, "[$-413]d mmmm yyyy", "en-US", "10 december 2026"], [46366, "[$-407]mmmm", "en-US", "Dezember"],
  [46366, "[$-409]mmmm", "nl-NL", "December"], [46366, "[$-413]d mmmm yyyy;@", "nl-NL", "10 december 2026"], [1234.5, "#,##0.00", "nl-NL", "1.234,50"], [1234.5, "#,##0.00", "fr-FR", "1 234,50"],
  [1234.5, "#,##0.00 [$\u20ac-407]", "de-DE", "1.234,50 \u20ac"], [0.65625, "h:mm AM/PM", "en-US", "3:45 PM"],
  ]) assert.equal(formatValue(v, f, l).text, want, `${v} in ${f}, ${l}`);
});

test("an amount typed in a cell keeps its figures: a rate with a point in a Dutch or German sheet, a printed minus after the sign", () => {
  const shown = (t, locale) => { const p = parseInput(t, locale); return [p.v, typeof p.v === "number" ? formatValue(p.v, p.fmt, locale).text : null]; };
  for (const [locale, t, v, text] of [
    ["nl-NL", "1.0845", 1.0845, "1,0845"], ["de-DE", "1.23456", 1.23456, "1,23456"], ["nl-NL", "1.234", 1234, "1.234"], ["nl-NL", "1.234,5", 1234.5, "1.234,5"], ["de-DE", "1.234.567", 1234567, "1.234.567"], ["en-US", "1,234.5", 1234.5, "1,234.5"],
    ["nl-NL", "€ \u22125,00", -5, "-€ 5,00"], ["en-US", "$\u22125.25", -5.25, "-$5.25"], ["nl-NL", "\u2212€ 5,00", -5, "-€ 5,00"], ["nl-NL", "€ -5,00", -5, "-€ 5,00"],
  ]) assert.deepEqual(shown(t, locale), [v, text], `${locale} ${t}`);
});
