// The statistics functions: node --test test/sheet-fn-stats.test.mjs
// Tables named "docs" hold the examples of Microsoft's function pages (support.microsoft.com), rounded as they are there:
// the third item says how far off that may be. The others are worked out by hand, or with exact sums and 45-digit
// arithmetic (Python's mpmath: series of the incomplete gamma and beta functions, inverses by halving).
import { test } from "node:test";
import assert from "node:assert/strict";
import { sheet, calc, table } from "./sheet-fn.mjs";
import { F, argRange } from "../viewer/sheet-funcs.js";

const D0 = "#DIV/0!", NUM = "#NUM!", NA = "#N/A", VAL = "#VALUE!";
const col = (...v) => v.map((x) => [x]);
const strength = col(1345, 1301, 1368, 1322, 1310, 1370, 1318, 1350, 1303, 1299);

table("docs: spreads", strength, [
  ["=STDEV.S(A1:A10)", 27.46391572, 1e-9], ["=STDEV.P(A1:A10)", 26.05455814, 1e-9], ["=STDEVA(A1:A10)", 27.46391572, 1e-9],
  ["=VAR.S(A1:A10)", 754.27, 1e-5], ["=VAR.P(A1:A10)", 678.84], ["=VARA(A1:A10)", 754.26667, 1e-8],
  // the same by their other names, from the same numbers: 6788.4 / 9 and / 10
  ["=STDEV(A1:A10)", Math.sqrt(6788.4 / 9)], ["=STDEVP(A1:A10)", Math.sqrt(678.84)], ["=STDEVPA(A1:A10)", Math.sqrt(678.84)],
  ["=VAR(A1:A10)", 6788.4 / 9], ["=VARP(A1:A10)", 678.84], ["=VARPA(A1:A10)", 678.84],
]);
table("docs: means and shape", [[4, 3], [5, 4], [8, 5], [7, 2], [11, 3], [4, 4], [3, 5], [null, 6], [null, 4], [null, 7]], [
  ["=DEVSQ(A1:A7)", 48], ["=GEOMEAN(A1:A7)", 5.476987, 1e-7], ["=HARMEAN(A1:A7)", 5.028376, 1e-7],
  ["=KURT(B1:B10)", -0.151799637, 1e-9], ["=SKEW(B1:B10)", 0.359543, 2e-6], ["=SKEW.P(B1:B10)", 0.3031933393541437],
  ["=AVEDEV({4,5,6,7,5,4,3})", 1.020408, 1e-6], ["=TRIMMEAN({4,5,6,7,2,3,4,5,1,2,3},0.2)", 3.778, 3e-4],
]);
table("docs: AVERAGEA, MODE", [[10], [7], [9], [2], ["Not available"], [null], [5.6], [4], [4], [3], [2], [4]], [
  ["=AVERAGEA(A1:A5)", 5.6], ["=AVERAGEA(A1:A4,A6)", 7], ["=MODE.SNGL(A7:A12)", 4], ["=MODE(A7:A12)", 4],
  ["=MODE.MULT({1,2,3,4,3,2,1,2,3,5,6,1})", [[1], [2], [3]]],
]);
table("docs: AVERAGEIFS", [
  ["Cozy Rambler", 230000, "Issaquah", 3, "No"], ["Snug Bungalow", 197000, "Bellevue", 2, "Yes"], ["Cool Cape Codder", 345678, "Bellevue", 4, "Yes"],
  ["Splendid Split Level", 321900, "Issaquah", 2, "Yes"], ["Exclusive Tudor", 450000, "Bellevue", 5, "Yes"], ["Classy Colonial", 395000, "Bellevue", 4, "No"],
  [75, 85, 87], [94, 80, 88], [86, 93, "Incomplete"], ["Incomplete", 75, 75],
], [
  ['=AVERAGEIFS(B1:B6,C1:C6,"Bellevue",D1:D6,">2",E1:E6,"Yes")', 397839], ['=AVERAGEIFS(B1:B6,C1:C6,"Issaquah",D1:D6,"<=3",E1:E6,"No")', 230000],
  ['=AVERAGEIFS(B7:B10,B7:B10,">95")', D0], ['=AVERAGEIFS(C7:C10,C7:C10,"<>Incomplete",C7:C10,">80")', 87.5], ['=AVERAGEIFS(A7:A10,A7:A10,">70",A7:A10,"<90")', 80.5],
]);
table("the IFS functions", [[10, "a", 1], [20, "b", 2], [null, "a", 3], ["x", "a", 4], [40, "a", 5], [true, "b", 6], [{ f: "=1/0" }, "c", 7], [-5, null, 8]], [
  ['=MAXIFS(A1:A8,B1:B8,"a")', 40], ['=MINIFS(A1:A8,B1:B8,"a")', 10], ['=AVERAGEIFS(A1:A8,B1:B8,"a")', 25],
  ['=MAXIFS(A1:A8,B1:B8,"zz")', 0], ['=MINIFS(A1:A8,B1:B8,"zz")', 0], ['=MINIFS(A1:A8,B1:B8,"a",C1:C8,">1")', 40], ['=MAXIFS(A1:A8,C1:C8,"<5",B1:B8,"?")', 20],
  ['=AVERAGEIFS(A1:A8,B1:B8,"a",C1:C8,">2",C1:C8,"<5")', D0], ['=MAXIFS(A1:A8,B1:B8,"c")', D0], ['=AVERAGEIFS(A1:A8,B1:B8,"c")', D0], ['=MINIFS(A1:A8,B1:B8,"=")', -5],
  ['=MAXIFS(A1:A8,B1:B7,"a")', VAL], ['=AVERAGEIFS(A1:A8,B1:C8,"a")', VAL],
  ['=MAXIFS(A1:A8,B1:B8,{"a","b"})', [[40, 20]]], ['=AVERAGEIFS(A1:A8,B1:B8,{"a";"b"})', [[25], [20]]],
]);
table("which values count", [[1, "5", true, null], [2, "x", false, null], [4, null, 3, null], [{ f: "=1/0" }]], [
  // in a range only numbers count; typed ones are read; with an A at the end text is 0 and TRUE 1
  ["=STDEV(A1:C3)", Math.sqrt(5 / 3)], ["=VAR(A1:D3)", 5 / 3], ['=VAR("5",TRUE)', 8], ['=VAR("x",1)', VAL], ["=VAR(1,,2)", 1],
  // 1, 0, 1, 2, 0, 0, 4, 3: the squares add up to 31, the squared deviations to 31 - 11 * 11 / 8 = 15.875
  ["=VARA(A1:C3)", 15.875 / 7], ["=VARPA(A1:C3)", 15.875 / 8], ["=STDEVA(A1:C3)", Math.sqrt(15.875 / 7)], ["=STDEVPA(A1:C3)", Math.sqrt(15.875 / 8)],
  ["=AVERAGEA(A1:C3)", 11 / 8], ["=MAXA(B1:C2)", 1], ["=MINA(A1:C3)", 0], ["=MAXA(D1:D3)", 0], ["=MINA(D1:D3)", 0], ['=MAXA("7",TRUE)', 7], ['=MINA("x")', VAL], ["=AVERAGEA(D1:D3)", D0],
  ["=STDEV(A1:A4)", D0], ["=MAXA(A1:A4)", D0], ["=CORREL(A1:A4,A1:A4)", D0],
  // too few
  ["=STDEV(A1)", D0], ["=STDEVP(A1)", 0], ["=VAR(D1:D3)", D0], ["=VARP(D1:D3)", D0], ["=SKEW(1,2)", D0], ["=SKEW(2,2,2)", D0], ["=SKEW.P(1,2)", D0], ["=KURT(1,2,3)", D0], ["=KURT(1,1,1,1)", D0],
  ["=DEVSQ(D1:D3)", NUM], ["=AVEDEV(D1:D3)", NUM], ["=GEOMEAN(1,0)", NUM], ["=HARMEAN(1,-1)", NUM], ["=GEOMEAN(4,9)", 6], ["=GEOMEAN(1E200,1E200)", 1e200], ["=MODE(1,2,3)", NA], ["=MODE.MULT(1,2)", NA], ["=MODE(3,1,1,3)", 3],
  // equal values have no spread at all; large ones keep theirs
  ["=STDEV(0.1,0.1,0.1)", 0, 0], ["=VAR(1000000000004,1000000000007,1000000000013,1000000000016)", 30], ["=VARP({1;2;3;4}+1E12)", 1.25],
]);
table("places in a sample", [[7, 1], [3.5, 2], [3.5, 3], [1, 4], [2, "x"], [null, null]], [
  ["=RANK(A2,A1:A5,1)", 3], ["=RANK(A1,A1:A5,1)", 5], ["=RANK(3.5,A1:A6)", 2], ["=RANK(2,A1:A6)", 4], ["=RANK.EQ(1,A1:A6,0)", 5], ["=RANK.AVG(3.5,A1:A6)", 2.5], ["=RANK.AVG(3.5,A1:A6,1)", 3.5],
  ["=RANK(9,A1:A6)", NA], ['=RANK("3.5",A1:A6)', 2], ['=RANK("x",A1:A6)', VAL], ["=RANK(A1:A5,A1:A5)", [[1], [2], [2], [5], [4]]], ["=RANK({1,9},A1:A5)", [[5, NA]]],
  ["=PERCENTILE(B1:B6,0.3)", 1.9], ["=PERCENTILE.INC(B1:B6,0)", 1], ["=PERCENTILE.INC(B1:B6,1)", 4], ["=PERCENTILE(B1:B6,1.1)", NUM], ["=PERCENTILE(B1:B6,-0.1)", NUM], ["=PERCENTILE(A6:B6,0.5)", NUM],
  ["=PERCENTILE(B1:B6,{0,0.5,1})", [[1, 2.5, 4]]], ['=PERCENTILE(B1:B6,"a")', VAL], ["=PERCENTILE({10,20,30,40,50},0.29)", 21.6],
  ["=PERCENTILE.EXC({6,7,15,36,39,40,41,42,43,47,49},0.25)", 15], ["=PERCENTILE.EXC(B1:B6,0.3)", 1.5], ["=PERCENTILE.EXC(B1:B6,0.1)", NUM], ["=PERCENTILE.EXC(B1:B6,0)", NUM], ["=PERCENTILE.EXC(B1:B6,0.8)", 4], ["=PERCENTILE.EXC(B1:B6,0.81)", NUM],
  ["=QUARTILE({1,2,4,7,8,9,10,12},1)", 3.5], ["=QUARTILE.INC({1,2,4,7,8,9,10,12},{0;2;3;4})", [[1], [7.5], [9.25], [12]]], ["=QUARTILE({1,2,4,7,8,9,10,12},1.9)", 3.5], ["=QUARTILE(B1:B4,5)", NUM], ["=QUARTILE(B1:B4,-1)", NUM],
  ["=QUARTILE.EXC({6,7,15,36,39,40,41,42,43,47,49},{1,2,3})", [[15, 40, 43]]], ["=QUARTILE.EXC(B1:B4,0)", NUM], ["=QUARTILE.EXC(B1:B4,4)", NUM],
  ["=TRIMMEAN({1,2,3,100},0.5)", 2.5], ["=TRIMMEAN({1,2,3},1.5)", NUM], ["=TRIMMEAN({1,2,3},-0.1)", NUM], ["=TRIMMEAN({1,2,3,4,5,6,7,8,9,30},0.3)", 5.5],
  ["=FREQUENCY({79,85,78,85,50,81,95,88,97},{70,79,89})", [[1], [2], [4], [2]]], ["=FREQUENCY({1,2,3,4},{3,1,3})", [[2], [1], [0], [1]]], ["=FREQUENCY(A1:A6,B6)", 5],
]);
table("docs: percent ranks, PROB", [[13, 1, 0, 0.2], [12, 2, 1, 0.3], [11, 3, 2, 0.1], [8, 6, 3, 0.4], [4, 6], [3, 6], [2, 7], [1, 8], [1, 9], [1]], [
  ["=PERCENTRANK.INC(A1:A10,2)", 0.333], ["=PERCENTRANK.INC(A1:A10,4)", 0.555], ["=PERCENTRANK.INC(A1:A10,8)", 0.666], ["=PERCENTRANK.INC(A1:A10,5)", 0.583], ["=PERCENTRANK(A1:A10,5)", 0.583],
  ["=PERCENTRANK.EXC(B1:B9,7)", 0.7], ["=PERCENTRANK.EXC(B1:B9,5.43)", 0.381], ["=PERCENTRANK.EXC(B1:B9,5.43,1)", 0.3],
  ["=PROB(C1:C4,D1:D4,2)", 0.1], ["=PROB(C1:C4,D1:D4,1,3)", 0.8],
  // and what they do at the edges
  ["=PERCENTRANK(A1:A10,14)", NA], ["=PERCENTRANK(A1:A10,2,0)", NUM], ["=PERCENTRANK(A1:A10,2,5)", 0.33333], ["=PERCENTRANK({1,3,3,6},4.5)", 0.833], ["=PERCENTRANK(A1:A10,{1,13})", [[0, 1]]], ["=PROB(C1:C4,D1:D3,2)", NA], ["=PROB(C1:C3,D1:D3,2)", NUM],
]);

table("docs: two samples", [[3, 9, 2, 6], [2, 7, 3, 5], [4, 12, 9, 11], [5, 15, 1, 7], [6, 17, 8, 5], [null, null, 7, 4], [null, null, 5, 4], [6, 20], [7, 28], [9, 31], [15, 38], [21, 40]], [
  ["=COVARIANCE.P(A1:A5,B1:B5)", 5.2], ["=COVAR(A1:A5,B1:B5)", 5.2], ["=COVARIANCE.S({2,4,8},{5,11,12})", 9.666666667],
  ["=INTERCEPT({2;3;9;1;8},{6;5;11;7;5})", 0.0483871, 1e-7], ["=SLOPE(C1:C7,D1:D7)", 0.305556, 1e-6], ["=F.TEST(A8:A12,B8:B12)", 0.64831785, 1e-8], ["=FTEST(A8:A12,B8:B12)", 0.64831785, 1e-8],
  ["=CHISQ.TEST({58,35;11,25;10,23},{45.35,47.65;17.56,18.44;16.09,16.91})", 0.0003082, 1e-7], ["=CHITEST({58,35;11,25;10,23},{45.35,47.65;17.56,18.44;16.09,16.91})", 0.0003082, 1e-7],
  // not from the docs, on their numbers
  ["=SLOPE(C1:C7,D1:D7)", 11 / 36], ["=INTERCEPT(C1:C7,D1:D7)", 19 / 6], ["=STEYX(C1:C7,D1:D7)", 3.3057189502100415], ["=RSQ(C1:C7,D1:D7)", 0.05795019157088123],
  ["=CORREL(C1:C7,D1:D7)", 0.24072846024282468], ["=PEARSON(C1:C7,D1:D7)", 0.24072846024282468], ["=FORECAST(30,C1:C7,D1:D7)", 37 / 3], ["=FORECAST.LINEAR({0,30},C1:C7,D1:D7)", [[19 / 6, 37 / 3]]],
]);
table("pairs", [[1, 2, "x"], [2, null, 5], [3, 6, 6], [4, "y", 7], [5, 10, 9], [null, 99, 1]], [
  // a pair counts when both are numbers
  ["=CORREL(A1:A6,B1:B6)", 1, 0], ["=SLOPE(B1:B6,A1:A6)", 2], ["=INTERCEPT(B1:B6,A1:A6)", 0], ["=COVARIANCE.S(A1:A5,C1:C5)", 13 / 6], ["=CORREL({1,2,3},{3,2,1})", -1, 0],
  ["=CORREL(A1:A5,B1:B4)", NA], ["=CORREL({1,1,1},{1,2,3})", D0], ["=CORREL({0.1,0.1,0.1},{1,2,3})", D0], ["=SLOPE({1,2,3},{2,2,2})", D0], ["=CORREL(A6,B6)", D0], ["=COVARIANCE.S({1},{2})", D0], ["=COVARIANCE.P({1},{2})", 0],
  ["=STEYX({1,2},{1,2})", D0], ["=STEYX({2,4,6},{1,2,3})", 0], ["=FORECAST(1,A1:A5,B1:B4)", NA], ["=FORECAST(1,{1,2},{3,3})", D0], ['=FORECAST("a",{1,2},{3,4})', VAL], ["=RSQ({1,2,4},{1,2,3})", 27 / 28],
  ["=F.TEST({1},{1,2})", D0], ["=F.TEST({1,1},{1,2})", D0], ["=CHISQ.TEST({1,2},{1;2})", NA], ["=CHISQ.TEST({1},{1})", NA], ["=CHISQ.TEST({1,2},{0,2})", D0],
]);
table("t and z tests", [[3, 6, 3], [4, 19, 6], [5, 3, 7], [8, 2, 8], [9, 14, 6], [1, 4, 5], [2, 5, 4], [4, 17, 2], [5, 1, 1], [null, null, 9]], [
  ["=T.TEST(A1:A9,B1:B9,2,1)", 0.1960157849252821], ["=TTEST(A1:A9,B1:B9,1,1)", 0.09800789246264105], ["=T.TEST(A1:A9,B1:B9,2,2)", 0.19199588676039622], ["=T.TEST(A1:A7,B1:B9,2,3)", 0.21915451498821859],
  ["=T.TEST(A1:A7,B1:B9,2,1)", NA], ["=T.TEST(A1:A9,B1:B9,3,1)", NUM], ["=T.TEST(A1:A9,B1:B9,2,4)", NUM], ["=T.TEST({1},{2},2,2)", D0], ["=T.TEST({1,2},{1,2},2,1)", D0],
  ["=Z.TEST(C1:C10,4)", 0.09057419685136377], ["=ZTEST(C1:C10,4,2)", 0.04099516050019149], ["=Z.TEST(C1:C10,{4,6})", [[0.09057419685136377, 0.8630433891295299]]], ["=Z.TEST(D1:D3,4)", NA], ["=Z.TEST({3},4)", D0], ["=Z.TEST({3,4},4,0)", NUM],
]);

table("docs: distributions", [], [
  ["=BETA.DIST(2,8,10,TRUE,1,3)", 0.6854706, 1e-7], ["=BETA.DIST(2,8,10,FALSE,1,3)", 1.4837646, 1e-7], ["=BETADIST(2,8,10,1,3)", 0.6854706, 1e-7], ["=BETA.INV(0.685470581,8,10,1,3)", 2, 1e-8], ["=BETAINV(0.685470581,8,10,1,3)", 2, 1e-8],
  ["=BINOM.DIST(6,10,0.5,FALSE)", 0.205078125], ["=BINOMDIST(6,10,0.5,FALSE)", 0.205078125], ["=BINOM.DIST.RANGE(60,0.75,48)", 0.084, 5e-4], ["=BINOM.DIST.RANGE(60,0.75,45,50)", 0.524, 5e-4], ["=BINOM.INV(6,0.5,0.75)", 4], ["=CRITBINOM(6,0.5,0.75)", 4],
  ["=CHISQ.DIST(0.5,1,TRUE)", 0.52049988, 1e-8], ["=CHISQ.DIST(2,3,FALSE)", 0.20755375, 1e-8], ["=CHISQ.DIST.RT(18.307,10)", 0.0500006, 1e-7], ["=CHIDIST(18.307,10)", 0.0500006, 1e-7],
  ["=CHISQ.INV(0.93,1)", 3.283020286, 1e-9], ["=CHISQ.INV(0.6,2)", 1.832581464, 1e-9], ["=CHISQ.INV.RT(0.050001,10)", 18.306973, 1e-7], ["=CHIINV(0.050001,10)", 18.306973, 1e-7],
  ["=CONFIDENCE.NORM(0.05,2.5,50)", 0.692952, 1e-6], ["=CONFIDENCE(0.05,2.5,50)", 0.692952, 1e-6], ["=CONFIDENCE.T(0.05,1,50)", 0.284196855, 1e-9],
  ["=EXPON.DIST(0.2,10,TRUE)", 0.86466472, 1e-8], ["=EXPON.DIST(0.2,10,FALSE)", 1.35335283, 1e-8], ["=EXPONDIST(0.2,10,TRUE)", 0.86466472, 1e-8],
  ["=F.DIST(15.2069,6,4,TRUE)", 0.99, 1e-6], ["=F.DIST(15.2069,6,4,FALSE)", 0.0012238, 1e-7], ["=F.DIST.RT(15.2068649,6,4)", 0.01, 1e-9], ["=FDIST(15.2068649,6,4)", 0.01, 1e-9], ["=F.INV(0.01,6,4)", 0.10930991, 1e-8], ["=F.INV.RT(0.01,6,4)", 15.20686, 1e-6], ["=FINV(0.01,6,4)", 15.20686, 1e-6],
  ["=FISHER(0.75)", 0.9729551, 1e-7], ["=FISHERINV(0.972955)", 0.75, 1e-7], ["=GAMMA(2.5)", 1.329, 5e-4], ["=GAMMA(-3.75)", 0.268, 5e-4], ["=GAMMA(0)", NUM], ["=GAMMA(-2)", NUM],
  ["=GAMMA.DIST(10.00001131,9,2,FALSE)", 0.032639, 1e-6], ["=GAMMA.DIST(10.00001131,9,2,TRUE)", 0.068094, 1e-6], ["=GAMMADIST(10.00001131,9,2,TRUE)", 0.068094, 1e-6], ["=GAMMA.INV(0.068094,9,2)", 10.0000112, 1e-7], ["=GAMMAINV(0.068094,9,2)", 10.0000112, 1e-7],
  ["=GAMMALN(4)", 1.7917595, 1e-7], ["=GAMMALN.PRECISE(4)", 1.7917595, 1e-7], ["=GAUSS(2)", 0.47725, 1e-6], ["=HYPGEOM.DIST(1,4,8,20,TRUE)", 0.4654, 1e-4], ["=HYPGEOM.DIST(1,4,8,20,FALSE)", 0.3633, 1e-4], ["=HYPGEOMDIST(1,4,8,20)", 0.3633, 1e-4],
  ["=LOGNORM.DIST(4,3.5,1.2,TRUE)", 0.0390836, 1e-7], ["=LOGNORM.DIST(4,3.5,1.2,FALSE)", 0.0176176, 1e-7], ["=LOGNORMDIST(4,3.5,1.2)", 0.0390836, 1e-7], ["=LOGNORM.INV(0.039084,3.5,1.2)", 4.0000252, 1e-7], ["=LOGINV(0.039084,3.5,1.2)", 4.0000252, 1e-7],
  ["=NORM.S.DIST(1.333333,TRUE)", 0.908788726, 1e-9], ["=NORM.S.DIST(1.333333,FALSE)", 0.164010148, 1e-9], ["=NORMSDIST(1.333333)", 0.908788726, 1e-9], ["=NORM.S.INV(0.908789)", 1.3333347, 1e-7], ["=NORMSINV(0.908789)", 1.3333347, 1e-7],
  ["=T.DIST(60,1,TRUE)", 0.99469533, 1e-8], ["=T.DIST(8,3,FALSE)", 0.00073691, 1e-8], ["=PERMUT(100,3)", 970200], ["=PERMUT(3,2)", 6], ["=PERMUTATIONA(3,2)", 9], ["=PERMUTATIONA(2,2)", 4],
]);
table("distributions, to the last digits", [], [
  ["=NORM.DIST(42,40,1.5,TRUE)", 0.9087887802741321], ["=NORMDIST(42,40,1.5,FALSE)", 0.10934004978399575], ["=NORM.INV(0.95,10,3)", 14.934560880854416], ["=NORMINV(0.5,3,2)", 3], ["=STANDARDIZE(42,40,1.5)", 4 / 3], ["=PHI(0.75)", 0.30113743215480443],
  ["=NORM.S.DIST(-38,TRUE)/2.88542836006878E-316", 1, 1e-7], ["=NORM.S.DIST(-10,TRUE)*1E23", 0.7619853024160526], ["=NORM.S.INV(0.4999999)*1E7", -2.5066282747031063], ["=NORM.S.DIST(0,TRUE)", 0.5, 0], ["=NORM.S.INV(0.975)", 1.959963984540054], ["=GAUSS(-2)", -0.4772498680518208],
  ["=T.DIST.2T(1.96,60)", 0.05464492973652925], ["=T.DIST.RT(1.96,60)", 0.05464492973652925 / 2], ["=TDIST(1.96,60,1)", 0.05464492973652925 / 2], ["=TDIST(1.96,60,2)", 0.05464492973652925], ["=T.DIST(1,1,TRUE)", 0.75], ["=T.DIST.RT(-1,1)", 0.75], ["=T.DIST(0,1,FALSE)", 1 / Math.PI],
  ["=T.INV(0.75,1)", 1], ["=T.INV(0.25,1)", -1], ["=T.INV(0.5,7)", 0, 0], ["=T.INV.2T(0.5,1)", 1], ["=TINV(0.5,2)", Math.sqrt(2 / 3)], ["=T.INV.2T(1,5)", 0], ["=T.INV.2T(0.00000001,1)", 63661977.23675813],
  ["=WEIBULL.DIST(105,20,100,TRUE)", 0.9295813900692768], ["=WEIBULL(105,20,100,FALSE)", 0.03558886402450438], ["=POISSON.DIST(2,5,TRUE)", 0.12465201948308115], ["=POISSON(2,5,FALSE)", 12.5 * Math.exp(-5)],
  ["=NEGBINOM.DIST(10,5,0.25,FALSE)", 1001 * 0.25 ** 5 * 0.75 ** 10], ["=NEGBINOMDIST(10,5,0.25)", 1001 * 0.25 ** 5 * 0.75 ** 10], ["=NEGBINOM.DIST(1,2,0.5,TRUE)", 0.5], ["=BINOM.DIST(1,3,0.5,TRUE)", 0.5],
  ["=GAMMA(6)", 120, 0], ["=GAMMA(0.5)", Math.sqrt(Math.PI)], ["=GAMMA(-0.5)", -2 * Math.sqrt(Math.PI)], ["=GAMMALN(1)", 0, 0], ["=EXP(GAMMALN(0.5))", Math.sqrt(Math.PI)], ["=CHISQ.DIST(2,2,TRUE)", 1 - Math.exp(-1)], ["=CHISQ.INV.RT(0.1,2)", -2 * Math.log(0.1)],
  ["=BETA.DIST(0.3,1,1,TRUE)", 0.3], ["=BETA.INV(0.25,0.5,0.5)", Math.sin(Math.PI / 8) ** 2], ["=F.DIST(1,7,7,TRUE)", 0.5], ["=F.INV(0.5,9,9)", 1],
  // sizes a sum of terms would hang on
  ["=BINOM.INV(1000000000,0.5,0.5)", 500000000], ["=BINOM.DIST(499999999,999999999,0.5,TRUE)", 0.5], ["=POISSON.DIST(1000000,1000000,TRUE)", 0.5002659615, 1e-9], ["=PERMUT(1000000000,999999999)", NUM], ["=BINOM.DIST.RANGE(1000000,0.5,400000,600000)", 1],
  ["=HYPGEOM.DIST(249999999,499999999,500000000,999999998,TRUE)", 0.5, 1e-4],
]);
table("distributions: the arguments", [[null, "abc", "1", true]], [
  ["=NORM.DIST({1,2,3},2,1,TRUE)", [[0.15865525393145707, 0.5, 0.8413447460685429]]], ["=NORM.S.DIST(B1,TRUE)", VAL], ["=NORM.S.DIST(0,B1)", VAL], ["=NORM.S.DIST(A1,TRUE)", 0.5], ["=NORM.S.DIST(1/0,TRUE)", D0], ["=NORM.S.DIST(0,1)", 0.5], ['=NORM.S.DIST(0,"TRUE")', 0.5], ["=STANDARDIZE(C1,0,D1)", 1],
  ["=NORM.DIST(1,0,0,TRUE)", NUM], ["=NORM.INV(0,0,1)", NUM], ["=NORM.S.INV(1)", NUM], ["=LOGNORM.DIST(0,0,1,TRUE)", NUM], ["=CONFIDENCE(0,1,9)", NUM], ["=CONFIDENCE(0.05,1,0.9)", NUM], ["=CONFIDENCE.T(0.05,1,1)", D0], ["=FISHER(1)", NUM], ["=STANDARDIZE(1,0,0)", NUM],
  ["=T.DIST(1,0,TRUE)", NUM], ["=T.DIST(1,1.9,TRUE)", 0.75], ["=T.DIST.2T(-1,5)", NUM], ["=TDIST(1,5,3)", NUM], ["=T.INV(0,5)", NUM], ["=T.INV.2T(0,5)", NUM], ["=F.DIST(-1,2,2,TRUE)", NUM], ["=F.DIST(1,0.5,2,TRUE)", NUM], ["=F.INV(1,2,2)", NUM], ["=F.INV(0,2,2)", 0], ["=F.DIST(0,1,2,FALSE)", NUM],
  ["=CHISQ.DIST(-1,2,TRUE)", NUM], ["=CHISQ.DIST(1,0,TRUE)", NUM], ["=CHISQ.INV(1.1,2)", NUM], ["=CHISQ.INV(0,2)", 0], ["=CHISQ.INV.RT(1,2)", 0], ["=GAMMA.DIST(1,0,1,TRUE)", NUM], ["=GAMMA.INV(-0.1,1,1)", NUM], ["=GAMMALN(0)", NUM], ["=GAMMA(172)", NUM],
  ["=BETA.DIST(2,1,1,TRUE)", NUM], ["=BETA.DIST(1,1,1,TRUE,1,1)", NUM], ["=BETA.INV(0,1,1)", NUM], ["=BETA.INV(0.5,1,1,,4)", 2], ["=EXPON.DIST(-1,1,TRUE)", NUM], ["=WEIBULL(1,0,1,TRUE)", NUM],
  ["=BINOM.DIST(11,10,0.5,FALSE)", NUM], ["=BINOM.DIST(6.9,10.9,0.5,FALSE)", 0.205078125], ["=BINOM.DIST(0,5,0,FALSE)", 1], ["=BINOM.DIST(5,5,1,TRUE)", 1], ["=BINOM.INV(6,0.5,1)", NUM], ["=BINOM.INV(6,0.5,0.34375)", 2], ["=BINOM.DIST.RANGE(10,0.5,5,4)", NUM],
  ["=POISSON(-1,2,TRUE)", NUM], ["=POISSON(0,0,FALSE)", 1], ["=NEGBINOM.DIST(1,0,0.5,TRUE)", NUM], ["=HYPGEOM.DIST(5,4,8,20,TRUE)", NUM], ["=HYPGEOM.DIST(0,15,8,20,TRUE)", NUM], ["=HYPGEOM.DIST(4,4,8,20,TRUE)", 1], ["=PERMUT(2,3)", NUM], ["=PERMUTATIONA(0,1)", NUM], ["=PERMUTATIONA(0,0)", 1],
]);

const houses = [[2310, 2, 2, 20, 142000], [2333, 2, 2, 12, 144000], [2356, 3, 1.5, 33, 151000], [2379, 3, 2, 43, 150000], [2402, 2, 3, 53, 139000], [2425, 4, 2, 23, 169000], [2448, 2, 1.5, 99, 126000], [2471, 2, 2, 34, 142900], [2494, 3, 3, 23, 163000], [2517, 4, 4, 55, 169000], [2540, 2, 3, 22, 149000]];
table("docs: lines and curves", [...houses, ...[[11, 33100], [12, 47300], [13, 69000], [14, 102000], [15, 150000], [16, 220000], [17], [18]]], [
  ["=LINEST({1;9;5;7},{0;4;2;3},,FALSE)", [[2, 1]]], ["=SUM(LINEST({3100;4500;4400;5400;7500;8100},{1;2;3;4;5;6})*{9,1})", 11000],
  // the page rounds: -234.2371645, 13.26801148, 0.996747993, 459.7536742, 1732393319; the rest is from exact sums
  ["=LINEST(E1:E11,A1:D11,TRUE,TRUE)", [[-234.23716447120242, 2553.210660391538, 12529.768167086751, 27.641387366020286, 52317.83050729132], [13.268011475500364, 530.6691519303783, 400.0668381939531, 5.429374041545316, 12237.361602862353],
    [0.9967479933845101, 970.5784629285063, NA, NA, NA], [459.75367422539244, 6, NA, NA, NA], [1732393319.2292507, 5652135.31620397, NA, NA, NA]]],
  ["=ROUND(GROWTH(B12:B17,A12:A17),0)", col(32618, 47729, 69841, 102197, 149542, 218822)], ["=ROUND(GROWTH(B12:B17,A12:A17,A18:A19),0)", col(320197, 468536)],
  ["=LOGEST(B12:B17,A12:A17,TRUE,TRUE)", [[1.463275628116176, 495.3047701587274], [0.0026334028914250613, 0.035834282435717624], [0.9998086197758176, 0.011016314665073015], [20896.80109942032, 4], [2.5360188299385666, 0.00048543675519961113]]],
]);
table("lines and curves", [[1, 2.1, 1, 2, 1], [2, 3.9, 2, 4, 2], [3, 6.2, 3, 6, 4], [4, 7.8, 4, 8, "x"], [5, 10.1, 5, 10, null]], [
  ["=LINEST(B1:B5,A1:A5,FALSE,TRUE)", [[2.0036363636363634, 0], [0.022286637585693218, NA], [0.9995053518298279, 0.16528212794546737], [8082.555740432603, 4], [220.80072727272727, 0.1092727272727274]]],
  ["=LINEST({1,3,5})", [[2, -1]]], ["=LINEST(5,1)", [[0, 5]]], ["=LINEST({0},{1})", [[0, 0]]], ["=LINEST({1,2,4},{1,2,3;1,4,9})", [[0.5, -0.5, 1]]],
  // no scatter at all, one point per unknown, and a column that says what another one does
  ["=LINEST(D1:D5,A1:A5,TRUE,TRUE)", [[2, 0], [0, 0], [1, 0], [NUM, 3], [40, 0]]], ["=LINEST({1;2},{1;2},TRUE,TRUE)", [[1, 0], [0, 0], [1, 0], [NUM, 0], [0.5, 0]]], ["=SUM(LINEST(B1:B5,C1:D5)*{2,1,0})", 1.99],
  // x, x^2 and x^3 of years, nearly the same column three times
  ["=LINEST({1.2;2.9;3.1;5.8;9.5;14.1;21.7;29.9;41.2;55},{2001;2002;2003;2004;2005;2006;2007;2008;2009;2010}^{1,2,3})", [[0.0460955710955711, -276.5177156177157, 552924.2265151516, -368542158.1673427]], 1e-6],
  ["=LINEST({1;2;3},{1;2})", "#REF!"], ['=LINEST({1;2;3},{1;2;"a"})', VAL], ["=LINEST(E1:E5)", VAL],
  ["=TREND({2;4;6},{1;2;3},{4;5})", [[8], [10]]], ["=TREND({2,4,6},,{4,5})", [[8, 10]]], ["=TREND({1;2;4})", col(5 / 6, 7 / 3, 23 / 6)], ["=TREND({2;4;7},{1;2;3},0,FALSE)", 0], ["=TREND({3;5;8;9},{1,1;2,1;3,2;4,1},{5,2;0,0})", col(12, 0)], ["=TREND({3;5;8;9},{1,1;2,1;3,2;4,1},{5;6})", "#REF!"],
  ["=GROWTH({1,2,4},,{4,5})", [[8, 16]]], ["=GROWTH({2;4;8},{1;2;3},4,FALSE)", 16], ["=GROWTH({1,0,4})", NUM], ["=LOGEST({1,-2,4})", NUM], ["=LOGEST({2;4;8},{1;2;3},FALSE)", [[2, 1]]],
]);

test("ten thousand rows take no time", () => {
  const e = sheet(Array.from({ length: 10000 }, (_, i) => [i % 977, (i * 7919) % 10007, i])), t = Date.now();
  assert.equal(calc(e, "=SUM(RANK(A1:A10000,A1:A10000))") > 0, true);
  assert.equal(calc(e, "=ROWS(LINEST(B1:B10000,A1:C10000^1,TRUE,TRUE))"), 5);
  assert.equal(calc(e, "=COUNT(PERCENTRANK(A1:A10000,A1:A10000),FREQUENCY(A1:A10000,C1:C10000),NORM.S.INV((C1:C10000+1)/10001))"), 30001);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});

test("each function says what it takes", () => {
  const names = `AVEDEV AVERAGEA AVERAGEIFS MAXIFS MINIFS BETA.DIST BETA.INV BETADIST BETAINV BINOM.DIST BINOM.DIST.RANGE BINOM.INV BINOMDIST CHIDIST CHIINV CHITEST CHISQ.DIST CHISQ.DIST.RT CHISQ.INV CHISQ.INV.RT CHISQ.TEST CONFIDENCE
    CONFIDENCE.NORM CONFIDENCE.T CORREL COVAR COVARIANCE.P COVARIANCE.S CRITBINOM DEVSQ EXPON.DIST EXPONDIST F.DIST F.DIST.RT F.INV F.INV.RT F.TEST FDIST FINV FTEST FISHER FISHERINV FORECAST FORECAST.LINEAR FREQUENCY GAMMA GAMMA.DIST
    GAMMA.INV GAMMADIST GAMMAINV GAMMALN GAMMALN.PRECISE GAUSS GEOMEAN GROWTH HARMEAN HYPGEOM.DIST HYPGEOMDIST INTERCEPT KURT LINEST LOGEST LOGINV LOGNORM.DIST LOGNORM.INV LOGNORMDIST MAXA MINA MODE MODE.MULT MODE.SNGL NEGBINOM.DIST
    NEGBINOMDIST NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV NORMDIST NORMINV NORMSDIST NORMSINV PEARSON PERCENTILE PERCENTILE.EXC PERCENTILE.INC PERCENTRANK PERCENTRANK.EXC PERCENTRANK.INC PERMUT PERMUTATIONA PHI POISSON POISSON.DIST PROB
    QUARTILE QUARTILE.EXC QUARTILE.INC RANK RANK.AVG RANK.EQ RSQ SKEW SKEW.P SLOPE STANDARDIZE STDEV STDEV.P STDEV.S STDEVA STDEVP STDEVPA STEYX T.DIST T.DIST.2T T.DIST.RT T.INV T.INV.2T T.TEST TDIST TINV TTEST TREND TRIMMEAN VAR VAR.P
    VAR.S VARA VARP VARPA WEIBULL WEIBULL.DIST Z.TEST ZTEST`.trim().split(/\s+/);
  assert.deepEqual(names.filter((n) => !F[n]), []);
  for (const n of names) {
    assert.ok(F[n].desc && !/—/.test(F[n].desc) && F[n].desc.endsWith("."), n);
    const [min, max] = argRange(F[n]);
    assert.ok(min >= 1 && max >= min, n);
  }
});
