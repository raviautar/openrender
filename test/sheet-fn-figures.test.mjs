// What Excel gives, formula by formula, for the everyday functions of math, statistics and money and for the operators, over
// cells as people have them: numbers, numbers kept as text, words, TRUE and FALSE, nothing, an empty text, an error. Where
// the figures come from: sums written out in whole numbers, Microsoft's own pages, or a second working out in Python.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import "../viewer/sheet-fns.js";
import { calc, table } from "./sheet-fn.mjs";

// A numbers and an error; B numbers kept as text, and words; C TRUE, FALSE and nothing; D nothing and an empty text; E numbers
const ROWS = [
  [1, "5", true, null, 0.1],
  [2, " 5 ", false, null, 0.2],
  [3, "abc", null, null, -0.3],
  [4, "1,5", null, '=""', 10.1],
  ["=1/0", "007", null, null, -10],
];

table("operators: order, kinds, text that reads as a number, empty cells", ROWS, [
  ["=-2^2", 4], ["=0-2^2", -4], ["=2^3^2", 64], ["=2^-1", 0.5], ["=10%", 0.1], ["=200+10%", 200.1], ["=50%*200", 100], ["=5%%", 0.0005], ["=10%^2", 0.01], ["=1&2+3", "15"], ["=1+2&3", "33"],
  ["=3--2", 5], ['=--"5"', 5], ['="5"*"2"', 10], ['="5"+"2"', 7], ["=B1+1", 6], ["=B2+1", 6], ["=B3+1", "#VALUE!"], ["=D1+1", 1], ["=D4+1", "#VALUE!"], ["=C1+C1", 2], ["=C1*5", 5],
  ['="TRUE"+1', "#VALUE!"], ['="abc"*1', "#VALUE!"], ['=-"abc"', "#VALUE!"], ["=A5+1", "#DIV/0!"], ['="a"&1/0', "#DIV/0!"], ["=1/0=1/0", "#DIV/0!"], ["=1/D1", "#DIV/0!"], ["=1=TRUE", false],
  ['="1"=1', false], ['=""=0', false], ["=D1=0", true], ['=D1=""', true], ["=D1=FALSE", true], ["=D1=D2", true], ['=D4=""', true], ["=D4=0", false], ["=D1<1", true], ["=D1>-1", true], ["=B3>0", true],
  ["=B3=0", false], ['="a"="A"', true], ['="a"<"B"', true], ['="10"<"9"', true], ['=10<"9"', true], ['=TRUE>"z"', true], ['="z">99', true], ["=TRUE>FALSE", true], ["=1<2<3", false],
  ['="é"="e"', false], ["=0*-1", 0], ["=1/(0*-1)", "#DIV/0!"], ["=(-8)^(1/3)", "#NUM!"], ["=2^1024", "#NUM!"], ["=1E+308*10", "#NUM!"], ["=10^-400", 0], ['="2026-12-25"-"2026-12-20"', 5],
  ['=("9:30"-"8:00")*24', 1.5], ["=A1:A3+1", [[2], [3], [4]]], ["=A1:A2+A1:A3", [[2], [4], ["#N/A"]]], ["=SUM((A1:A4>1)*(A1:A4<4))", 2], ["=0^0", "#NUM!"], ["=0^-1", "#DIV/0!"],
  ["=POWER(0,0)", "#NUM!"],
]);

table("operators: what binary fractions add stays out of sight", ROWS, [
  ["=0.1+0.2=0.3", true], ["=0.1+0.2-0.3", 0, 0], ["=1.1*3-3.3", 0, 0], ["=1-0.9-0.1", 0, 0], ["=0.5-0.4-0.1", 0, 0], ["=1.1+2.2-3.3", 0, 0], ["=1.1+2.2=3.3", true], ["=1-0.9=0.1", true],
  ["=8.2-0.2=8", true], ['=IF(8.2-0.2>=8,"y","n")', "y"], ['=IF(0.1*3>0.3,"y","n")', "n"], ["=4.35*100=435", true], ["=10/3*3=10", true], ["=1/3+1/3+1/3=1", true], ["=(0.1+0.2)*10=3", true],
  ["=0.3=0.300000000001", false], ["=1E-20=0", false],
]);

table("a text of digits with a 0 in front", ROWS, [
  ['=VALUE("0")', 0], ['=VALUE("0.5")', 0.5], ['=VALUE("-05")', -5], ['=VALUE("0123.5")', 123.5], ['="08:30"*24', 8.5], ['=COUNTIF(B1:B5,"007")', 1], ["=COUNTIF(B1:B5,7)", 0],
  ['=MID("2026-03-14",6,2)="03"', true],
]);

table("totals over blanks, text, TRUE, errors, whole columns and rows", ROWS, [
  ["=SUM(A1:A4)", 10], ["=SUM(A:A)", "#DIV/0!"], ["=SUM(1:1)", 1.1], ["=SUM(2:3)", 4.9], ["=SUM(B1:B5)", 0], ["=SUM(D1:D5)", 0], ['=SUM("5",TRUE,3)', 9], ["=SUM(B1,1)", 1], ['=SUM("abc")', "#VALUE!"],
  ['=SUM({1,"5",TRUE})', 1], ["=SUM((A1,A3))", 4], ["=SUM(A1:A2 A2:A4)", 2], ["=SUM(1,,3)", 4], ["=AVERAGE(D1:D5)", "#DIV/0!"], ["=AVERAGE(B1:B2)", "#DIV/0!"], ['=AVERAGE("5",TRUE)', 3],
  ["=AVERAGE(A1:B4)", 2.5], ["=AVERAGE(A1,D1)", 1], ["=AVERAGEA(1,,3)", 1.3333333333333333], ["=COUNT(A:A)", 4], ["=COUNT(A1:E5)", 9], ['=COUNT("5","abc",TRUE,A5)', 2], ["=COUNT(1/0)", 0],
  ["=COUNT(D1)", 0], ["=COUNT(1:1)", 2], ["=COUNTA(D1:D5)", 1], ["=COUNTA(A:A)", 5], ["=COUNTBLANK(D1:D5)", 5], ["=COUNTBLANK(A1:E5)", 8], ["=COUNT(#REF!)", 0], ["=COUNTA(#REF!)", 1],
  ["=MIN(D1:D3)", 0], ["=MAX(D1:D3)", 0], ["=MIN(C1:C2)", 0], ["=MIN(TRUE,5)", 1], ['=MAX("5",3)', 5], ["=MIN(A1:A5)", "#DIV/0!"], ["=MIN(E:E)", -10], ["=MAX(1:1)", 1], ["=MAXA(B1:C5)", 1],
  ["=MINA(B1:C5)", 0], ["=MAXA(-5,)", 0], ["=PRODUCT(A1:A4)", 24], ["=PRODUCT(D1:D3)", 0], ["=PRODUCT(A1:B4)", 24], ['=PRODUCT("2",3)', 6], ["=PRODUCT(A1,D1)", 1], ["=SUMSQ(A1:A4)", 30],
  ["=MEDIAN(E1:E5)", 0.1], ["=MEDIAN(A1:A4)", 2.5], ["=MEDIAN(TRUE,3)", 2], ["=MODE(B1:B5)", "#N/A"], ["=MODE.SNGL(1,1,2)", 1], ["=LARGE(A1:A4,1)", 4], ["=LARGE(A1:A4,0)", "#NUM!"],
  ["=LARGE(A1:A4,5)", "#NUM!"], ["=LARGE(A1:A4,D1)", "#NUM!"], ['=LARGE(A1:A4,"2")', 3], ["=LARGE(A1:A5,1)", "#DIV/0!"], ["=LARGE(D1:D3,1)", "#NUM!"], ["=SMALL(A1:A4,{1;2})", [[1], [2]]],
  ["=SMALL(E1:E5,1)", -10], ["=RANK(3,A1:A4)", 2], ["=RANK(3,A1:A4,1)", 3], ["=RANK(3,A1:A4,D1)", 2], ["=RANK(9,A1:A4)", "#N/A"], ["=RANK(3,A1:A5)", "#DIV/0!"], ["=RANK.AVG(3,{1,3,3,5})", 2.5],
  ["=PERCENTILE(A1:A4,0.9)", 3.7], ["=PERCENTILE(A1:A4,50%)", 2.5], ["=PERCENTILE(A1:A4,D1)", 1], ["=PERCENTILE(A1:A4,1.1)", "#NUM!"], ["=QUARTILE(A1:A4,1)", 1.75], ["=QUARTILE(A1:A4,5)", "#NUM!"],
  ["=PERCENTRANK(A1:A4,2)", 0.333], ["=PERCENTRANK(A1:A4,2.5)", 0.5], ["=TRIMMEAN(A1:A4,0.5)", 2.5], ["=STDEV(A1:A4)", 1.2909944487358056], ["=STDEV(A1:A1)", "#DIV/0!"],
  ["=STDEVP(A1:A4)", 1.118033988749895], ["=STDEV(D1:D4)", "#DIV/0!"], ["=VAR(1E8+1,1E8+2,1E8+3)", 1], ["=VAR(A1:A2)", 0.5], ["=GEOMEAN(0,1)", "#NUM!"], ["=HARMEAN(A1:A4)", 1.92],
  ["=FREQUENCY(A1:A4,{2;3})", [[2], [1], [1]]], ["=CORREL(A1:A4,D1:D4)", "#DIV/0!"], ["=SLOPE(E1:E4,A1:A4)", 2.95], ["=FORECAST(5,E1:E4,A1:A4)", 9.9], ["=TREND(A1:A4,,{5;6})", [[5], [6]]],
  ["=MAX(-5,)", 0], ["=MIN(5,)", 0], ["=AVERAGE(1,,3)", 1.3333333333333333], ["=AVERAGE(10,20,30,)", 15], ["=MEDIAN(1,,9)", 1], ["=COUNT(1,,3)", 3], ["=COUNTBLANK(#REF!)", "#REF!"],
  ["=ROWS(#REF!)", "#REF!"], ["=COLUMNS(#REF!)", "#REF!"],
]);

table("sums and counts with a condition", ROWS, [
  ['=SUMIF(A1:A4,">2")', 7], ["=SUMIF(A1:A4,3)", 3], ['=SUMIF(A1:A4,"3")', 3], ["=SUMIF(A1:A4,D1)", 0], ['=SUMIF(A:A,">2")', 7], ['=SUMIF(A:A,">2",E:E)', 9.8], ['=SUMIF(E:E,"<0")', -10.3],
  ['=SUMIF(B1:B5,"a*",E1:E5)', -0.3], ["=SUMIF(B1:B5,5,E1:E5)", 0.3], ['=SUMIF(B1:B5,"5",E1:E5)', 0.3], ['=SUMIF(A1:A4,">="&3)', 7], ["=SUMIF(C1:C5,TRUE,E1:E5)", 0.1], ['=SUMIF(A1:A4,">2",E1)', 9.8],
  ['=SUMIFS(E1:E5,A1:A5,">1",A1:A5,"<4")', -0.1], ['=SUMIFS(E:E,A:A,">1")', 10], ['=SUMIFS(E1:E5,A1:A4,">1")', "#VALUE!"], ['=COUNTIF(A1:A5,">1")', 3], ['=COUNTIF(A1:A5,"<>3")', 4],
  ['=COUNTIF(D1:D5,"")', 5], ['=COUNTIF(D1:D5,"<>")', 1], ['=COUNTIF(B1:B5,"*")', 5], ['=COUNTIF(B1:B5,"=5")', 2], ['=COUNTIF(A1:A5,"#DIV/0!")', 1], ['=COUNTIF(#REF!,"x")', "#REF!"],
  ['=SUMIF(#REF!,"x")', "#REF!"], ['=COUNTIFS(A1:A4,">1",E1:E4,">0")', 2], ['=COUNTIFS(A1:A4,">1",E1:E5,">0")', "#VALUE!"], ['=AVERAGEIF(A1:A4,">2")', 3.5], ['=AVERAGEIF(A1:A4,">9")', "#DIV/0!"],
  ['=AVERAGEIF(A1:A4,">2",E1:E4)', 4.9], ['=AVERAGEIFS(E1:E4,A1:A4,">2")', 4.9], ['=MAXIFS(E1:E4,A1:A4,">1")', 10.1], ['=MINIFS(E1:E4,A1:A4,">9")', 0], ['=SUMIF(A1:A4,">2",#REF!)', "#REF!"],
  ['=IFERROR(SUMIF(A1:A4,">2",#REF!),"gone")', "gone"], ['=COUNTIFS(#REF!,"x")', "#REF!"], ['=COUNTIFS(#REF!,"<>1")', "#REF!"], ['=AVERAGEIF(A1:A4,">2",#REF!)', "#REF!"],
  ['=SUMIFS(#REF!,A1:A4,">2")', "#REF!"],
]);

table("SUMPRODUCT, SUBTOTAL, AGGREGATE", ROWS, [
  ["=SUMPRODUCT(A1:A4,E1:E4)", 40], ["=SUMPRODUCT(A1:A4*E1:E4)", 40], ["=SUMPRODUCT(A1:A4*B1:B4)", "#VALUE!"], ["=SUMPRODUCT(A1:A2*B1:B2)", 15], ["=SUMPRODUCT(A1:A4,B1:B4)", 0],
  ["=SUMPRODUCT((A1:A4>2)*(E1:E4>0))", 1], ["=SUMPRODUCT(--(A1:A4>2))", 2], ["=SUMPRODUCT((A1:A4>2))", 0], ["=SUMPRODUCT({1,2,3},{4;5;6})", "#VALUE!"], ["=SUMPRODUCT(A1:A4,A1:A3)", "#VALUE!"],
  ["=SUMPRODUCT(2,3)", 6], ["=SUMPRODUCT(E:E,E:E)", 202.15], ["=SUMPRODUCT((E:E>0)*E:E)", 10.4], ["=SUMPRODUCT(A:A,A:A)", "#DIV/0!"], ["=SUBTOTAL(9,A1:A4)", 10], ["=SUBTOTAL(9,A:A)", "#DIV/0!"],
  ["=SUBTOTAL(3,B1:B5)", 5], ['=SUBTOTAL("9",A1:A4)', 10], ["=SUBTOTAL(9,D1:D3)", 0], ["=SUBTOTAL(1,D1:D3)", "#DIV/0!"], ["=SUBTOTAL(D1,A1:A4)", "#VALUE!"], ["=AGGREGATE(9,6,A:A)", 10],
  ["=AGGREGATE(9,0,A1:A5)", "#DIV/0!"], ["=AGGREGATE(9,2,A1:A5)", 10], ["=AGGREGATE(1,6,A1:A5)", 2.5], ["=AGGREGATE(14,6,A1:A5/(A1:A5>2),1)", 4], ["=AGGREGATE(5,6,A1:A5)", 1],
  ['=SUMPRODUCT(SUBTOTAL(103,INDIRECT("A"&ROW(A1:A4))),--(A1:A4>2))', 2], ["=SUBTOTAL(9,OFFSET(A1,0,0,3,1))", 6], ["=SUMPRODUCT(SUBTOTAL(109,OFFSET(A1,ROW(A1:A4)-ROW(A1),0)))", 10],
  ["=SUMPRODUCT(SUBTOTAL(9,OFFSET(A1,ROW(A1:A4)-1,0,1,1))*(A1:A4>2))", 7], ['=SUMPRODUCT(SUBTOTAL(103,OFFSET(B1,ROW(B1:B5)-ROW(B1),0,1)),--(B1:B5="abc"))', 1],
  ['=SUM(SUMIF(OFFSET(A1,{0;1},0,2,1),">1"))', 7],
]);

table("rounding", ROWS, [
  ["=ROUND(2.675,2)", 2.68, 0], ["=ROUND(1.005,2)", 1.01, 0], ["=ROUND(-2.5,0)", -3], ["=ROUND(-0.4,0)", 0], ["=ROUND(1.45,1)", 1.5, 0], ["=ROUND(1234.5,-2)", 1200], ['=ROUND("2.5",0)', 3],
  ['=ROUND("abc",0)', "#VALUE!"], ["=ROUND(TRUE,0)", 1], ["=ROUND(D1,2)", 0], ["=ROUND(2.5,)", 3], ["=ROUND(1E-300,2)", 0], ["=ROUND(1234.5678,1.9)", 1234.6, 0], ["=ROUND(1.15*1.1,2)", 1.27, 0],
  ["=ROUND(A1:A4/3,2)", [[0.33], [0.67], [1], [1.33]]], ["=ROUNDUP(0.001,2)", 0.01, 0], ["=ROUNDUP(-0.001,2)", -0.01, 0], ["=ROUNDDOWN(-1.999,2)", -1.99, 0], ["=ROUNDDOWN(0.29*100,0)", 29],
  ["=ROUNDDOWN(0.6/0.1,0)", 6], ["=TRUNC(0.29*100)", 29], ["=TRUNC(5.99,D1)", 5], ["=INT(-2.5)", -3], ['=INT("5.7")', 5], ["=INT(D1)", 0], ['=INT("abc")', "#VALUE!"],
  ["=INT(A1:A4/2)", [[0], [1], [1], [2]]], ["=CEILING(-2.5,2)", -2], ["=CEILING(-2.5,-2)", -4], ["=CEILING(2.5,-2)", "#NUM!"], ["=FLOOR(-2.5,2)", -4], ["=FLOOR(-2.5,-2)", -2],
  ["=FLOOR(2.5,-2)", "#NUM!"], ["=FLOOR(0.7,0.1)", 0.7, 0], ["=CEILING(4.42,0.05)", 4.45, 0], ["=CEILING(D1,1)", 0], ['=CEILING(7,"2")', 8], ["=CEILING(3,0.7)", 3.5, 0], ["=CEILING.MATH(-5.5)", -5],
  ["=FLOOR.MATH(-5.5)", -6], ["=MROUND(7,3)", 6], ["=MROUND(-7,3)", "#NUM!"], ["=MROUND(-7,-3)", -6], ["=MROUND(7.5,3)", 9], ["=MROUND(12.99,0.05)", 13], ["=MROUND(1.25,0.1)", 1.3, 0],
  ["=MROUND(5,D1)", 0], ["=EVEN(-1.5)", -2], ['=ODD("3.1")', 5], ["=MOD(-7,3)", 2], ["=MOD(7,-3)", -2], ["=MOD(5,0)", "#DIV/0!"], ["=MOD(-0.5,1)", 0.5], ["=MOD(10.5,0.5)", 0], ["=MOD(1,0.1)", 0],
  ["=MOD(12345678901234,97)", 88], ["=QUOTIENT(-7,2)", -3], ["=QUOTIENT(7,D1)", "#DIV/0!"], ["=INT(0.29*100)", 29], ["=INT(19.99*100)", 1999], ["=INT(0.6/0.1)", 6], ["=QUOTIENT(1.2,0.1)", 12],
  ["=QUOTIENT(0.6,0.1)", 6], ["=INT((TIME(16,0,0)-TIME(9,0,0))*24)", 7], ['=INT(("13:00"-"1:00")*24)', 12],
]);

table("times rounded to a step", [[{ v: 1 / 3, fmt: "hh:mm" }, "=CEILING(TIME(7,50,0),TIME(1,0,0))"], [null, '=FLOOR(TIME(8,20,0),"0:30")'], [null, '=MROUND(TIME(8,2,0),"0:15")']], [
  ["=B1=A1", true], ["=HOUR(B1)", 8], ['=COUNTIFS(B1:B3,">="&TIME(8,0,0))', 3], ["=MROUND(TIME(9,8,0),TIME(0,15,0))=TIME(9,15,0)", true], ["=INT(B1*24)", 8], ["=COUNTIF(B1:B3,A1)", 3],
  ['=COUNTIF(B1:B3,"8:00")', 3], ["=MATCH(A1,B1:B3,0)", 1], ['=COUNTIFS(B1:B3,"<8:00")', 0], ["=RANK(A1,B1:B3)", 1], ['=INT(CONVERT(8,"hr","day")*24)', 8],
]);

table("math", ROWS, [
  ['=ABS("-5")', 5], ["=ABS(A5)", "#DIV/0!"], ["=SQRT(D1)", 0], ["=SQRT(-1)", "#NUM!"], ['=SQRT("9")', 3], ["=LN(D1)", "#NUM!"], ["=LOG10(1000)", 3, 0], ["=LOG(1000)", 3, 0], ["=LOG(8,2)", 3, 0],
  ["=LOG(-1)", "#NUM!"], ["=LN(EXP(1))", 1], ["=EXP(1000)", "#NUM!"], ["=POWER(2,10)", 1024], ['=POWER("2",3)', 8], ["=POWER(4,0.5)", 2], ["=POWER(10,309)", "#NUM!"], ['=SIGN("-3")', -1],
  ["=FACT(3.9)", 6], ["=COMBIN(5,0)", 1], ["=GCD(12,18,24)", 6], ["=GCD(5.9,10)", 5], ["=LCM(A1:A4)", 12], ["=ROMAN(2026)", "MMXXVI"], ['=ARABIC("MMXXVI")', 2026], ["=BASE(10,2)", "1010"],
  ['=DECIMAL("1010",2)', 10], ["=MDETERM({1,2;3,4})", -2], ["=MMULT(A1:A2,{1,2})", [[1, 2], [2, 4]]], ['=CONVERT(100,"km","mi")', 62.1371192237334, 1e-13], ['=CONVERT(1,"oz","g")', "#N/A"],
  ['=CONVERT(1,"KM","m")', "#N/A"], ['=CONVERT(20,"C","F")', 68], ["=DEGREES(ATAN2(1,1))", 45, 0], ["=RANDBETWEEN(1,1)", 1],
]);

table("distributions, against tables in any textbook", ROWS, [
  ["=ROUND(NORM.S.DIST(1.96,TRUE),4)", 0.975], ["=ROUND(NORM.S.INV(0.975),3)", 1.96], ["=ROUND(T.INV.2T(0.05,10),3)", 2.228], ["=ROUND(T.INV.2T(0.05,30),3)", 2.042],
  ["=ROUND(CHISQ.INV.RT(0.05,1),3)", 3.841], ["=ROUND(CHISQ.INV.RT(0.05,10),3)", 18.307], ["=ROUND(F.INV.RT(0.05,5,10),2)", 3.33], ["=ROUND(F.INV.RT(0.01,2,20),2)", 5.85],
  ["=BINOM.DIST(3,10,0.5,TRUE)", 0.171875], ["=BINOM.DIST(5,10,0.5,FALSE)", 0.24609375], ["=POISSON.DIST(3,2,TRUE)", 0.857123460498547], ["=NORM.DIST(110,100,15,TRUE)", 0.7475074624530771],
  ["=CONFIDENCE(0.05,15,30)", 5.367582431151474, 1e-12],
]);

table("loans, savings, cash flows", ROWS, [
  ["=PMT(5%/12,360,-200000)", 1073.64, 0.000005], ["=PMT(D1,12,1200)", -100], ["=PMT(0.05,D1,1000)", "#NUM!"], ['=PMT("5%",12,1000)', -112.8254100208, 1e-11],
  ["=PMT(0.05,12,1000,,)", -112.8254100208, 1e-11], ["=PV(0,12,-100)", 1200], ["=PV(5%,D1,-100)", 0], ["=FV(5%,10,-100,,1)", 1320.6787162326, 1e-11], ["=IPMT(5%/12,1,360,200000)", -833.3333333333334],
  ["=IPMT(0.05,1,10,1000,0,1)", 0], ["=SUM(PPMT(1%,SEQUENCE(360),360,-250000))", 250000], ["=CUMIPMT(5%/12,360,200000,1,12,0)", -9932.99, 0.000001], ["=CUMIPMT(5%/12,360,-200000,1,12,0)", "#NUM!"],
  ["=CUMPRINC(1%,36,8000,1,36,0)", -8000], ["=NPV(10%,-1000,500,600)", -45.07888805409467], ["=NPV(10%,A1:B4)", 7.547981695239397], ["=NPV(10%,D1,100)", 90.9090909090909],
  ["=IRR({-1000;500;600})", 0.0639410298049854], ["=IRR({-100,0,0})", "#NUM!"], ["=IRR(A1:A4)", "#NUM!"], ["=XIRR({-10000,12000},{39448,39813})", 0.2],
  ["=XIRR({-1000,1100},{46000,46030})", 2.188680476905306], ["=XIRR({-10,5,8},{46030,46000,46060})", "#NUM!"], ["=RATE(12,-100,1200)", 0], ["=RATE(5,0,-100,150)", 0.08447177119769855],
  ["=RATE(12,100,1000)", "#NUM!"], ["=NPER(0,-100,1000)", 10], ["=NPER(1%,-5,1000)", "#NUM!"], ["=EFFECT(10%,12)", 0.10471306744129683], ["=RRI(5,100,150)", 0.08447177119769855],
  ["=SLN(10000,1000,5)", 1800], ["=SLN(10000,1000,D1)", "#DIV/0!"], ["=SYD(10000,1000,5,1)", 3000], ["=DB(10000,1000,5,1)", 3690], ["=DB(10000,1000,5,6)", "#NUM!"], ["=DDB(10000,1000,5,1)", 4000],
  ["=DDB(10000,1000,5,5)", 296], ["=VDB(10000,1000,5,0,5)", 9000], ['=YEARFRAC("2026-01-01","2026-07-01")', 0.5], ['=PRICE("2026-01-15","2036-01-15",5%,5%,100,2)', 100],
  ["=CUMIPMT(12%,360,100000,1,360,0)", -4220000, 0.000001], ["=IPMT(10%,340,360,100000)", -8648.694290689613],
]);

for (const locale of ["nl-NL", "de-DE", "fr-FR"]) table(`a comma marks the decimals: ${locale}`, ROWS, [
  ["=B4+1", 2.5], ['=SUM("1,5",1)', 2.5], ['=VALUE("12,5%")', 0.125], ['=1.5&""', "1,5"], ['=MROUND("1,5","0,5")', 1.5], ['=CEILING("1,5","1,0")', 2], ['=PMT("0,1",1,100)', -110],
  ['=NORM.S.DIST("0,0",TRUE)', 0.5], ['=LARGE(A1:A4,"1,0")', 4], ['=SUMIF(A1:A4,">1,5")', 9], ["=COUNTIF(B1:B5,1.5)", 1], ['=COUNTIF(A1:A4,">"&1.5)', 3], ['=AVERAGE("1,5",TRUE)', 1.25],
  ['=SQRT("6,25")', 2.5], ['=INT("6,25")', 6], ['=GCD("12,0",18)', 6], ['=NPV("0,1",110)', 100],
], { locale });

test("two tabs side by side", () => {
  const cells = (...rows) => Object.fromEntries(rows.flatMap(([a, b], i) => [[`A${i + 1}`, { v: a }], [`B${i + 1}`, { v: b }]]));
  const e = createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }, { id: "s2", name: "Two" }], names: {}, locale: "en-US", timeZone: "UTC" }, sheets: { s1: { cells: cells(["x", 1], ["y", 2], ["x", 3]) }, s2: { cells: cells(["x", 10], ["y", 20], ["x", 30], ["x", 40]) } } });
  for (const [f, want] of [
    ["=SUMPRODUCT(B1:B3,Two!B1:B3)", 140], ['=SUMIF(Two!A:A,"x",B:B)', 4], ['=SUMIF(A:A,"x",Two!B:B)', 40], ['=SUMIFS(Two!B:B,Sheet1!A:A,"x")', 40], ['=COUNTIFS(A:A,"x",Two!A:A,"x")', 2],
    ['=AVERAGEIFS(Two!B:B,A:A,"x")', 20], ['=SUM((A1:A9="x")*Two!B1:B9)', 40], ["=SUM(Sheet1:Two!B1)", 11], ["=SUMPRODUCT(Sheet1!B:B,Two!B:B)", 140], ["=SUMPRODUCT(Sheet1!B:B*Two!B:B)", 140],
    ['=SUMPRODUCT((Two!A:A="x")*(Sheet1!B:B))', 4], ['=SUMPRODUCT(--(Sheet1!A:A="x"),Two!B:B)', 40], ['=SUM(IF(A:A="x",Two!B:B))', 40], ["=SUMXMY2(B:B,Two!B:B)", 1134],
  ]) assert.equal(calc(e, f), want, f);
});
