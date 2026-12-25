// The sheets' functions for math, trigonometry and engineering. Tables headed "docs" hold the examples of Microsoft's
// function pages (support.microsoft.com), with the result the page gives and how far it rounds; the others were worked
// out by hand or with mpmath to 30 digits. None come from our own code.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createEngine } from "../viewer/sheet-engine.js";
import { F, Ref } from "../viewer/sheet-funcs.js";
import { sheet, calc, table, NOW } from "./sheet-fn.mjs";

const V = "#VALUE!", N = "#NUM!", D = "#DIV/0!", NA = "#N/A";
// ---------- docs

table("docs: trigonometry", [[30], [45]], [
  ["=ACOS(-0.5)", 2.094395102, 1e-9], ["=ACOS(-0.5)*180/PI()", 120], ["=ACOSH(1)", 0], ["=ACOSH(10)", 2.9932228, 1e-7], ["=ACOT(2)", 0.4636, 1e-4], ["=ACOTH(6)", 0.168, 5e-4], ["=ASIN(-0.5)", -0.523598776, 1e-9], ["=DEGREES(ASIN(-0.5))", -30],
  ["=ASINH(-2.5)", -1.647231146, 1e-9], ["=ASINH(10)", 2.99822295, 1e-8], ["=ATAN(1)", 0.785398163, 1e-9], ["=DEGREES(ATAN(1))", 45], ["=ATAN2(1,1)", 0.785398163, 1e-9], ["=ATAN2(-1,-1)", -2.35619449, 1e-8], ["=DEGREES(ATAN2(-1,-1))", -135], ["=ATANH(0.76159416)", 1.00000001, 1e-8], ["=ATANH(-0.1)", -0.100335348, 1e-9],
  ["=COT(A1)", -0.156, 5e-4], ["=COT(A2)", 0.617, 5e-4], ["=COTH(2)", 1.037, 5e-4], ["=CSC(15)", 1.538, 5e-4], ["=CSCH(1.5)", 0.4696, 5e-5], ["=SEC(45)", 1.90359, 1e-5], ["=SEC(30)", 6.48292, 1e-5], ["=SECH(45)/5.73E-20", 1, 1e-3], ["=SECH(30)/1.87E-13", 1, 5e-3],
  ["=DEGREES(PI())", 180], ["=RADIANS(270)", 4.712389, 1e-6], ["=2.868*SINH(0.0342*1.03)", 0.1010491, 1e-6], ["=TAN(0.785)", 0.9992, 1e-5], ["=TAN(RADIANS(45))", 1], ["=TANH(-2)", -0.964028, 1e-6], ["=TANH(0)", 0], ["=TANH(0.5)", 0.462117, 1e-6],
]);
table("docs: rounding", [[null]], [
  ["=CEILING(2.5,1)", 3], ["=CEILING(-2.5,-2)", -4], ["=CEILING(-2.5,2)", -2], ["=CEILING(1.5,0.1)", 1.5], ["=CEILING(0.234,0.01)", 0.24], ["=FLOOR(3.7,2)", 2], ["=FLOOR(-2.5,-2)", -2], ["=FLOOR(2.5,-2)", N], ["=FLOOR(1.58,0.1)", 1.5], ["=FLOOR(0.234,0.01)", 0.23],
  ["=CEILING.MATH(24.3,5)", 25], ["=CEILING.MATH(6.7)", 7], ["=CEILING.MATH(-8.1,2)", -8], ["=CEILING.MATH(-5.5,2,-1)", -6], ["=CEILING.MATH(-6.3,1,1)", -7], ["=FLOOR.MATH(24.3,5)", 20], ["=FLOOR.MATH(6.7)", 6], ["=FLOOR.MATH(-8.1,2)", -10], ["=FLOOR.MATH(-5.5,2,-1)", -4],
  ...["CEILING.PRECISE", "ISO.CEILING"].flatMap((f) => [[`=${f}(4.3)`, 5], [`=${f}(-4.3)`, -4], [`=${f}(4.3,2)`, 6], [`=${f}(4.3,-2)`, 6], [`=${f}(-4.3,2)`, -4], [`=${f}(-4.3,-2)`, -4]]),
  ["=FLOOR.PRECISE(-3.2,-1)", -4], ["=FLOOR.PRECISE(3.2,1)", 3], ["=FLOOR.PRECISE(-3.2,1)", -4], ["=FLOOR.PRECISE(3.2,-1)", 3], ["=FLOOR.PRECISE(3.2)", 3], ["=MROUND(10,3)", 9], ["=MROUND(-10,-3)", -9], ["=MROUND(1.3,0.2)", 1.4], ["=MROUND(5,-2)", N],
  ["=EVEN(1.5)", 2], ["=EVEN(3)", 4], ["=EVEN(2)", 2], ["=EVEN(-1)", -2], ["=ODD(1.5)", 3], ["=ODD(3)", 3], ["=ODD(2)", 3], ["=ODD(-1)", -1], ["=ODD(-2)", -3], ["=TRUNC(8.9)", 8], ["=TRUNC(-8.9)", -8], ["=TRUNC(0.45)", 0],
  ["=QUOTIENT(5,2)", 2], ["=QUOTIENT(4.5,3.1)", 1], ["=QUOTIENT(-10,3)", -3], ["=SIGN(10)", 1], ["=SIGN(4-4)", 0], ["=SIGN(-0.00001)", -1],
]);
table("docs: numbers and their texts", [["mcmxii"]], [
  ["=LOG(10)", 1], ["=LOG(8,2)", 3], ["=LOG(86,2.7182818)", 4.4543473, 1e-7], ["=FACT(5)", 120], ["=FACT(1.9)", 1], ["=FACT(0)", 1], ["=FACT(-1)", N], ["=FACTDOUBLE(6)", 48], ["=FACTDOUBLE(7)", 105], ["=COMBIN(8,2)", 28], ["=COMBINA(4,3)", 20], ["=COMBINA(10,3)", 220], ["=MULTINOMIAL(2,3,4)", 1260],
  ["=GCD(5,2)", 1], ["=GCD(24,36)", 12], ["=GCD(5,0)", 5], ["=LCM(5,2)", 10], ["=LCM(24,36)", 72], ["=SQRTPI(1)", 1.772454, 1e-6], ["=SQRTPI(2)", 2.506628, 1e-6], ["=SUMSQ(3,4)", 25],
  ["=ARABIC(\"LVII\")", 57], ["=ARABIC(A1)", 1912], ["=ROMAN(499,0)", "CDXCIX"], ["=ROMAN(499,1)", "LDVLIV"], ["=ROMAN(499,2)", "XDIX"], ["=ROMAN(499,3)", "VDIV"], ["=ROMAN(499,4)", "ID"],
  ["=BASE(7,2)", "111"], ["=BASE(100,16)", "64"], ["=BASE(15,2,10)", "0000001111"], ["=DECIMAL(\"FF\",16)", 255], ["=DECIMAL(111,2)", 7], ["=DECIMAL(\"zap\",36)", 45745],
]);
table("docs: pairs of arrays", [[2, 6], [3, 5], [9, 11], [1, 7], [8, 5], [7, 4], [5, 4]], [["=SUMX2MY2(A1:A7,B1:B7)", -55], ["=SUMX2PY2(A1:A7,B1:B7)", 521], ["=SUMXMY2(A1:A7,B1:B7)", 79], ["=SUMXMY2({2,3,9,1,8,7,5},{6,5,11,7,5,4,4})", 79]]);
table("docs: SERIESSUM", [[{ f: "=PI()/4" }], [1], [{ f: "=-1/FACT(2)" }], [{ f: "=1/FACT(4)" }], [{ f: "=-1/FACT(6)" }]], [["=SERIESSUM(A1,0,2,A2:A5)", 0.707103, 1e-6]]);
table("docs: MDETERM", [[1, 3, 8, 5], [1, 3, 6, 1], [1, 1, 1, 0], [7, 3, 10, 2]], [["=MDETERM(A1:D4)", 88], ["=MDETERM({3,6,1;1,1,0;3,10,2})", 1], ["=MDETERM({3,6;1,1})", -3], ["=MDETERM({1,3,8,5;1,3,6,1})", V]]);
table("docs: SUBTOTAL", [[120], [10], [150], [23]], [["=SUBTOTAL(9,A1:A4)", 303], ["=SUBTOTAL(1,A1:A4)", 75.75]]);
table("docs: AGGREGATE", [[{ f: "=1/0" }, 82], [72, 65], [30, 95], [{ f: "=SQRT(-1)" }, 63], [31, 53], [96, 71], [32, 55], [81, 83], [33, 100], [53, 91], [34, 89]], [["=AGGREGATE(4,6,A1:A11)", 96], ["=AGGREGATE(14,6,A1:A11,3)", 72], ["=AGGREGATE(15,6,A1:A11)", V], ["=AGGREGATE(12,6,A1:A11,B1:B11)", 68]]);
table("docs: number systems and bits", [[null]], [
  ["=BIN2DEC(1100100)", 100], ["=BIN2DEC(1111111111)", -1], ["=BIN2HEX(11111011,4)", "00FB"], ["=BIN2HEX(1110)", "E"], ["=BIN2HEX(1111111111)", "FFFFFFFFFF"], ["=BIN2OCT(1001,3)", "011"], ["=BIN2OCT(1100100)", "144"], ["=BIN2OCT(1111111111)", "7777777777"],
  ["=DEC2BIN(9,4)", "1001"], ["=DEC2BIN(-100)", "1110011100"], ["=DEC2HEX(100,4)", "0064"], ["=DEC2HEX(-54)", "FFFFFFFFCA"], ["=DEC2HEX(28)", "1C"], ["=DEC2HEX(64,1)", N],
  ["=HEX2BIN(\"F\",8)", "00001111"], ["=HEX2BIN(\"B7\")", "10110111"], ["=HEX2BIN(\"FFFFFFFFFF\")", "1111111111"], ["=HEX2DEC(\"A5\")", 165], ["=HEX2DEC(\"FFFFFFFF5B\")", -165], ["=HEX2DEC(\"3DA408B9\")", 1.034e9, 1e-3], ["=HEX2OCT(\"F\",3)", "017"], ["=HEX2OCT(\"3B4E\")", "35516"], ["=HEX2OCT(\"FFFFFFFF00\")", "7777777400"],
  ["=OCT2BIN(3,3)", "011"], ["=OCT2BIN(7777777000)", "1000000000"], ["=OCT2DEC(54)", 44], ["=OCT2DEC(7777777533)", -165], ["=OCT2HEX(100,4)", "0040"], ["=OCT2HEX(7777777533)", "FFFFFFFF5B"],
  ["=BITAND(1,5)", 1], ["=BITAND(13,25)", 9], ["=BITOR(23,10)", 31], ["=BITXOR(5,3)", 6], ["=BITLSHIFT(4,2)", 16], ["=BITRSHIFT(13,2)", 3], ["=DELTA(5,4)", 0], ["=DELTA(5,5)", 1], ["=DELTA(0.5,0)", 0], ["=GESTEP(5,4)", 1], ["=GESTEP(5,5)", 1], ["=GESTEP(-4,-5)", 1], ["=GESTEP(-1)", 0],
]);
// The Bessel functions of Excel itself are good to about 7 digits: its 0.329925829 is 0.329925728 in full.
table("docs: ERF and Bessel", [[null]], [
  ["=ERF(0.745)", 0.70792892, 1e-8], ["=ERF(1)", 0.84270079, 1e-8], ["=ERF.PRECISE(0.745)", 0.70792892, 1e-8], ["=ERFC(1)", 0.15729921, 1e-8], ["=ERFC.PRECISE(1)", 0.15729921, 1e-8],
  ["=BESSELJ(1.9,2)", 0.329925829, 2e-7], ["=BESSELY(2.5,1)", 0.145918138, 2e-7], ["=BESSELI(1.5,1)", 0.981666428, 2e-7], ["=BESSELK(1.5,1)", 0.277387804, 2e-7],
]);
// Left out: IMCOT("4+3i") and IMSEC("4+3i"), whose 16th digit is a 5, so the 15th may round either way. Their parts are
// in the table further down.
table("docs: complex numbers", [[null]], [
  ["=COMPLEX(3,4)", "3+4i"], ["=COMPLEX(3,4,\"j\")", "3+4j"], ["=COMPLEX(0,1)", "i"], ["=COMPLEX(1,0)", "1"], ["=IMABS(\"5+12i\")", 13], ["=IMAGINARY(\"3+4i\")", 4], ["=IMAGINARY(\"0-j\")", -1], ["=IMAGINARY(4)", 0], ["=IMREAL(\"6-9i\")", 6], ["=IMARGUMENT(\"3+4i\")", 0.92729522, 1e-8], ["=IMCONJUGATE(\"3+4i\")", "3-4i"],
  ["=IMDIV(\"-238+240i\",\"10+24i\")", "5+12i"], ["=IMPRODUCT(\"3+4i\",\"5-3i\")", "27+11i"], ["=IMPRODUCT(\"1+2i\",30)", "30+60i"], ["=IMSUB(\"13+4i\",\"5+3i\")", "8+i"], ["=IMSUM(\"3+4i\",\"5-3i\")", "8+i"],
  ["=IMPOWER(\"2+3i\",3)", "-46+9i"],      // the page's result has 9.00000000000001i, and -46 + 9i beside it
  ["=IMCOS(\"1+i\")", "0.833730025131149-0.988897705762865i"], ["=IMCOSH(\"4+3i\")", "-27.0349456030742+3.85115333481178i"], ["=IMCSC(\"4+3i\")", "-0.0754898329158637+0.0648774713706355i"], ["=IMCSCH(\"4+3i\")", "-0.036275889628626-0.0051744731840194i"],
  ["=IMEXP(\"1+i\")", "1.46869393991589+2.28735528717884i"], ["=IMLN(\"3+4i\")", "1.6094379124341+0.927295218001612i"], ["=IMLOG10(\"3+4i\")", "0.698970004336019+0.402719196273373i"], ["=IMLOG2(\"3+4i\")", "2.32192809488736+1.33780421245098i"], ["=IMSECH(\"4+3i\")", "-0.0362534969158689-0.00516434460775318i"],
  ["=IMSIN(\"4+3i\")", "-7.61923172032141-6.548120040911i"], ["=IMSINH(\"4+3i\")", "-27.0168132580039+3.85373803791938i"], ["=IMSQRT(\"1+i\")", "1.09868411346781+0.455089860562227i"], ["=IMTAN(\"4+3i\")", "0.00490825806749606+1.00070953606723i"],
]);
// Left out: 6 gallons as 22.71741274 liters, which the page gives. A gallon is 231 cubic inches, so 6 are 22.712470704.
table("docs: CONVERT", [[6]], [
  ["=CONVERT(1,\"lbm\",\"kg\")", 0.4535924, 1e-7], ["=CONVERT(68,\"F\",\"C\")", 20], ["=CONVERT(2.5,\"ft\",\"sec\")", NA], ["=CONVERT(CONVERT(100,\"ft\",\"m\"),\"ft\",\"m\")", 9.290304], ["=CONVERT(A1,\"C\",\"F\")", 42.8], ["=CONVERT(A1,\"tsp\",\"tbs\")", 2],
  ["=CONVERT(A1,\"mi\",\"km\")", 9.656064], ["=CONVERT(A1,\"km\",\"mi\")", 3.728227153, 1e-9], ["=CONVERT(A1,\"in\",\"ft\")", 0.5], ["=CONVERT(A1,\"cm\",\"in\")", 2.362204724, 1e-9],
]);
test("docs: every unit of the CONVERT page is known, and only the metric ones take a prefix", () => {
  const e = sheet([[null]]), bad = [];
  const kinds = ["g sg lbm u ozm grain cwt shweight uk_cwt lcwt hweight stone ton uk_ton LTON brton", "m mi Nmi in ft yd ang ell ly parsec pc Picapt Pica pica survey_mi", "yr day d hr mn min sec s", "Pa p atm at mmHg psi Torr", "N dyn dy lbf pond", "J e c cal eV ev HPh hh Wh wh flb BTU btu", "HP h PS W w", "T ga", "C cel F fah K kel Rank Reau",
    "tsp tspm tbs oz cup pt us_pt uk_pt qt uk_qt gal uk_gal l L lt ang3 ang^3 barrel bushel ft3 ft^3 in3 in^3 ly3 ly^3 m3 m^3 mi3 mi^3 yd3 yd^3 Nmi3 Nmi^3 Picapt3 Picapt^3 Pica3 Pica^3 GRT regton MTON", "uk_acre us_acre ang2 ang^2 ar ft2 ft^2 ha in2 in^2 ly2 ly^2 m2 m^2 Morgen mi2 mi^2 Nmi2 Nmi^2 Picapt2 Pica2 Pica^2 Picapt^2 yd2 yd^2", "bit byte", "admkn kn m/h m/hr m/s m/sec mph"];
  for (const kind of kinds) { const units = kind.split(" "); for (const u of units) if (typeof calc(e, `=CONVERT(1,"${units[0]}","${u}")`) !== "number") bad.push(u); }
  for (const [i, p] of [..."YZEPTGMkh", "da", "e", ..."dcmunpfazy"].entries()) { const ten = [24, 21, 18, 15, 12, 9, 6, 3, 2, 1, 1, -1, -2, -3, -6, -9, -12, -15, -18, -21, -24][i], got = calc(e, `=CONVERT(1,"${p}N","N")`); if (Math.abs(got / 10 ** ten - 1) > 1e-12) bad.push(p); }
  ["ki", "Mi", "Gi", "Ti", "Pi", "Ei", "Zi", "Yi"].forEach((p, i) => { if (calc(e, `=CONVERT(1,"${p}bit","bit")`) !== 1024 ** (i + 1)) bad.push(p); });
  for (const u of ["klbm", "kft", "kgal", "kmph", "kinm"]) if (calc(e, `=CONVERT(1,"${u}","${u.slice(1)}")`) !== NA) bad.push(u);
  assert.deepEqual(bad, []);
});

// ---------- worked out

table("trigonometry: values and limits", [[0.5, null, "x", true, "0.5"]], [
  ["=SIN(1)", 0.8414709848078965], ["=COS(0)", 1], ["=TAN(0)", 0], ["=SIN(B1)", 0], ["=SIN(D1)", 0.8414709848078965], ["=SIN(E1)", Math.sin(0.5)], ["=SIN(C1)", V],
  ["=COT(2)", -0.4576575543602858], ["=CSC(2)", 1.099750170294616], ["=SEC(2)", -2.402997961722381],
  ["=COTH(2)", 1.037314720727548], ["=CSCH(2)", 0.2757205647717832], ["=SECH(2)", 0.2658022288340797],
  ["=SINH(1)", 1.175201193643801], ["=COSH(4)", 27.30823283601649], ["=TANH(-2)", -0.9640275800758169],
  ["=COT(0)", D], ["=CSC(0)", D], ["=COTH(0)", D], ["=CSCH(0)", D], ["=SEC(0)", 1], ["=SECH(0)", 1],
  ["=SIN(2^27)", N], ["=COS(-2^27)", N], ["=TAN(2^27)", N], ["=SINH(1000)", N], ["=COSH(1000)", N], ["=TANH(1000)", 1],
  ["=ASIN(2)", N], ["=ACOS(-1.1)", N], ["=ACOSH(0.9)", N], ["=ATANH(1)", N], ["=ACOTH(1)", N], ["=ACOTH(-0.5)", N],
  ["=ASINH(2)", 1.44363547517881], ["=ACOSH(2)", 1.316957896924817], ["=ACOTH(2)", 0.5493061443340548],
  ["=ACOT(0)", Math.PI / 2], ["=ACOT(2)", 0.4636476090008061], ["=ACOT(-2)", Math.PI - 0.4636476090008061], ["=ATAN2(0,0)", D], ["=ATAN2(0,1)", Math.PI / 2],
  ["=SIN({0,1;1,0})", [[0, 0.8414709848078965], [0.8414709848078965, 0]]], ["=SIN(1/0)", D], ["=RADIANS(180)", Math.PI], ["=DEGREES(PI())", 180],
]);

table("rounding to multiples: signs, zero, binary fractions", [[-5.5, null, "x"]], [
  ["=CEILING(2.5,-1)", N], ["=FLOOR(2.5,-1)", N], ["=CEILING(2.5,0)", 0], ["=FLOOR(2.5,0)", D], ["=CEILING(0,-1)", 0], ["=CEILING(C1,1)", V], ["=CEILING(B1,1)", 0],
  ["=CEILING(0.3,0.1)", 0.3, 0], ["=FLOOR(0.7,0.1)", 0.7, 0], ["=FLOOR(4.35,0.01)", 4.35, 0], ["=CEILING(1.1*3,1.1)", 3.3, 0],
  ["=CEILING.MATH(A1,2)", -4], ["=CEILING.MATH(A1,2,1)", -6], ["=CEILING.MATH(A1,,1)", -6], ["=CEILING.MATH(5.5,-2)", 6], ["=CEILING.MATH(5.5,0)", 0],
  ["=FLOOR.MATH(A1,2)", -6], ["=FLOOR.MATH(A1,2,1)", -4], ["=FLOOR.MATH(A1,,1)", -5], ["=FLOOR.MATH(5.5,-2)", 4],
  ["=ISO.CEILING(4.3)", 5], ["=CEILING.PRECISE(4.3,0)", 0], ["=FLOOR.PRECISE(4.3,0)", 0],
  ["=MROUND(2.5,1)", 3], ["=MROUND(-2.5,-1)", -3], ["=MROUND(6.05,0.1)", 6.1, 0], ["=MROUND(5,0)", 0], ["=MROUND(0,-3)", 0], ["=MROUND(TRUE,1)", V],
  ["=EVEN(0)", 0], ["=EVEN(2.0001)", 4], ["=EVEN(0.1*3*20)", 6], ["=EVEN(-0.1*3*20)", -6], ["=ODD(0.1*3*10)", 3], ["=EVEN(6.0000000001)", 8], ["=EVEN(-3)", -4], ["=ODD(0)", 1], ["=ODD(0.2)", 1], ["=ODD(-0.2)", -1], ["=ODD(4)", 5], ["=ODD(-3)", -3],
  ["=TRUNC(1234.567,2)", 1234.56, 0], ["=TRUNC(1234.567,-2)", 1200], ["=TRUNC(-0.5)", 0], ["=TRUNC(4.35,2)", 4.35, 0],
  ["=SIGN(0)", 0], ["=SIGN(-3)", -1], ["=SIGN(TRUE)", 1], ["=QUOTIENT(1,0)", D], ["=QUOTIENT(7,-2)", -3], ["=QUOTIENT(TRUE,1)", V], ["=MROUND({7;8},3)", [[6], [9]]],
]);

table("logarithms, factorials, combinations", [[8, "x", null, true, 12], [6, 4, null, 9.9, -1]], [
  ["=LOG(1000)", 3, 0], ["=LOG(125,5)", 3, 0], ["=LOG(0.5,2)", -1, 0], ["=LOG(0)", N], ["=LOG(8,0)", N], ["=LOG(8,1)", D], ["=LOG(8,C1)", N], ["=LOG({10,100})", [[1, 2]]],
  ["=FACT(0)", 1], ["=FACT(20)", 2432902008176640000], ["=FACT(170)", 7.257415615307994e306, 1e-12], ["=FACT(171)", N], ["=FACT(-1)", N], ["=FACT(D1)", 1],
  ["=FACTDOUBLE(0)", 1], ["=FACTDOUBLE(9.9)", 945], ["=FACTDOUBLE(-1)", N], ["=FACTDOUBLE(D1)", V], ["=FACTDOUBLE(B1)", V],
  ["=COMBIN(52,5)", 2598960, 0], ["=COMBIN(60,30)", 118264581564861420, 1e-14], ["=COMBIN(5.9,2.9)", 10], ["=COMBIN(3,4)", N], ["=COMBIN(-1,0)", N], ["=COMBIN(3000,1500)", N], ["=COMBIN(10^9,2)", 499999999500000000],
  ["=COMBINA(3,5)", 21], ["=COMBINA(0,0)", 1], ["=COMBINA(-1,2)", N],
  ["=GCD(A1,E1)", 4], ["=GCD(A1:A2)", 2], ["=GCD(A1:C1)", V], ["=GCD(A2:C2)", 2], ["=GCD(D1,2)", V], ["=GCD(0,0)", 0], ["=GCD(-2,4)", N], ["=GCD(D2)", 9], ["=GCD(\"12\",18)", 6],
  ["=LCM(4,6,0)", 0], ["=LCM(A2:C2)", 12], ["=LCM(2^52,3)", N], ["=LCM(E2)", N],
  ["=MULTINOMIAL(5)", 1], ["=MULTINOMIAL(1,1,1,1)", 24], ["=MULTINOMIAL(-1,2)", N], ["=SQRTPI(-1)", N], ["=SQRTPI(0)", 0],
]);

table("bases and Roman numerals", [["mcmxii", 5, null, "FF"]], [
  ["=BASE(255,16)", "FF"], ["=BASE(35,36)", "Z"], ["=BASE(0,2)", "0"], ["=BASE(0,2,3)", "000"], ["=BASE(7.9,2.9)", "111"], ["=BASE(-1,2)", N], ["=BASE(2^53,2)", N], ["=BASE(7,1)", N], ["=BASE(7,37)", N], ["=BASE(7,2,256)", N], ["=LEN(BASE(7,2,255))", 255], ["=BASE(\"x\",2)", V],
  ["=DECIMAL(\"zz\",36)", 1295], ["=DECIMAL(D1,16)", 255], ["=DECIMAL(101,2)", 5], ["=DECIMAL(\"12\",2)", N], ["=DECIMAL(\"1\",1)", N], ["=DECIMAL(\"-1\",10)", N], ["=DECIMAL(BASE(123456789,7),7)", 123456789],
  ["=ROMAN(1994)", "MCMXCIV"], ["=ROMAN(3999)", "MMMCMXCIX"], ["=ROMAN(0)", ""], ["=ROMAN(4000)", V], ["=ROMAN(-1)", V], ["=ROMAN(499,5)", V], ["=ROMAN(499,TRUE)", "CDXCIX"], ["=ROMAN(499,FALSE)", "ID"], ["=ROMAN(B1)", "V"],
  ["=ARABIC(\"MMMCMXCIX\")", 3999], ["=ARABIC(\" -MMXI \")", -2011], ["=ARABIC(\"\")", 0], ["=ARABIC(\"ID\")", 499], ["=ARABIC(B1)", V], ["=ARABIC(\"abc\")", V], ["=ARABIC(ROMAN(1888))", 1888],
]);

table("sums of squares and series", [[2, 3], [null, 4], ["x", 5], [4, true], [1, 1 / 4]], [
  ["=SUMSQ(A1:B3)", 4 + 9 + 16 + 25], ["=SUMSQ(TRUE,\"3\")", 10], ["=SUMSQ(\"x\")", V],
  ["=SUMX2MY2(A1:A3,B1:B3)", 4 - 9], ["=SUMX2PY2(A1:A5,B1:B5)", 13 + 1 + 1 / 16], ["=SUMXMY2(A1:A3,B1:B2)", NA], ["=SUMXMY2({1,2},{3,5})", 13],
  ["=SERIESSUM(2,0,1,{1,1,1,1})", 15], ["=SERIESSUM(2,1,2,A1:A2)", 4], ["=SERIESSUM(2,0,1,A3)", V], ["=SERIESSUM({1,2},0,1,{1,1})", [[2, 3]]], ["=SERIESSUM(10,300,300,{1,1})", N],
]);

table("matrices", [[1, 2, null], [3, 4, "x"]], [
  ["=MMULT(A1:B2,{5,6;7,8})", [[19, 22], [43, 50]]], ["=MMULT({1,2,3},{4;5;6})", 32], ["=MMULT(A1:B2,{1,2})", V], ["=MMULT(A1:C2,{1;2;3})", V], ["=MMULT(A1:B2,1/0)", D],
  ["=MDETERM(A1:B2)", -2, 0], ["=MDETERM({1,2,3;4,5,6;7,8,9})", 0, 0], ["=MDETERM({0,1;1,0})", -1], ["=MDETERM(A1:C2)", V], ["=MDETERM(5)", 5], ["=MDETERM({0.5,0;0,0.5})", 0.25],
  ["=MINVERSE(A1:B2)", [[-2, 1], [1.5, -0.5]]], ["=MINVERSE({0,2;4,0})", [[0, 0.25], [0.5, 0]]], ["=MINVERSE({1,2;2,4})", N], ["=MINVERSE({1,2,3;4,5,6;7,8,9})", N], ["=MINVERSE(B1:C2)", V],
  ["=MUNIT(2.9)", [[1, 0], [0, 1]]], ["=MUNIT(0)", V], ["=MUNIT(1001)", V],
]);

test("random numbers stay within their limits", () => {
  const e = sheet([[null]]), grid = calc(e, "=RANDARRAY(50,4,5,7,TRUE)"), plain = calc(e, "=RANDARRAY(20,2)");
  assert.equal(grid.length, 50); assert.equal(grid[0].length, 4);
  assert.deepEqual([...new Set(grid.flat())].sort(), [5, 6, 7]);
  assert.ok(plain.length === 20 && plain.flat().every((x) => x >= 0 && x < 1));
  assert.ok(new Set(plain.flat()).size > 30);
  assert.equal(calc(e, "=RANDARRAY(,3)")[0].length, 3);
  for (let i = 0; i < 50; i++) { const x = calc(e, "=RANDBETWEEN(-1.5,1.5)"); assert.ok([-1, 0, 1].includes(x)); }
  const r = calc(e, "=RAND()"); assert.ok(r >= 0 && r < 1);
  for (const [f, want] of [["=RANDBETWEEN(2,1)", N], ["=RANDBETWEEN(3,3)", 3], ["=RANDARRAY(0)", "#CALC!"], ["=RANDARRAY(-1)", V], ["=RANDARRAY(2,2,5,1)", V], ["=RANDARRAY(2,2,0.5,3,TRUE)", V], ["=RANDARRAY(1001,1000)", V]]) assert.equal(calc(e, f), want, f);
  for (const f of ["RAND", "RANDBETWEEN", "RANDARRAY"]) assert.equal(F[f].volatile, true);
});

// 1 to 6 down column A, the same total of two of them in A7; row 3 is hidden by hand, rows 5 and 6 by a filter
test("SUBTOTAL and AGGREGATE leave out hidden rows and other totals", () => {
  const X = { locale: "en-US", step() {}, read: (ref) => data.slice(ref.r1, ref.r2 + 1).map((v) => [v]), cellOf: (ref) => data[ref.r1], hidden: (s, r) => (r === 2 ? 2 : r === 4 || r === 5 ? 1 : 0), formulaAt: (s, r) => (r === 6 ? "=1+subtotal (9,A1:A2)" : r === 3 ? '="SUBTOTAL("&1' : null) };
  const data = [1, 2, 3, 4, 5, 6, 100];
  const all = new Ref("s1", 0, 0, 6, 0);
  const sub = (k) => F.SUBTOTAL.fn([k, all], X), agg = (k, o, ...n) => F.AGGREGATE.fn([k, o, all, ...n], X);
  assert.equal(sub(9), 1 + 2 + 3 + 4); assert.equal(sub(109), 1 + 2 + 4); assert.equal(sub(102), 3); assert.equal(sub(4), 4);
  assert.equal(agg(9, 0), 21); assert.equal(agg(9, 1), 7); assert.equal(agg(9, 4), 121); assert.equal(agg(9, 5), 107); assert.equal(agg(14, 1, 1), 4); assert.equal(agg(14, 4, 1), 100);
});
test("SUBTOTAL in a sheet with a row hidden by hand", () => {
  const e = createEngine({ book: { sheets: [{ id: "s1", name: "Sheet1" }], names: {}, locale: "en-US", timeZone: "UTC" }, sheets: { s1: { rows: { 2: { hidden: true } }, cells: { A1: { v: 1 }, A2: { v: 2 }, A3: { v: 4 }, A4: { f: "=SUBTOTAL(9,A1:A3)" } } } } }, { now: () => NOW });
  assert.equal(calc(e, "=SUBTOTAL(9,A1:A4)"), 7);
  assert.equal(calc(e, "=SUBTOTAL(109,A1:A4)"), 5);
  assert.equal(calc(e, "=AGGREGATE(9,5,A1:A4)"), 12);
});

table("SUBTOTAL and AGGREGATE: each kind of total", [[2, "x"], [4, null], [4, true], [4, { f: "=1/0" }], [5], [5], [7], [9]], [
  ["=SUBTOTAL(1,A1:A8)", 5], ["=SUBTOTAL(2,A1:B8)", 8], ["=SUBTOTAL(3,A1:B8)", 11], ["=SUBTOTAL(4,A1:A8)", 9], ["=SUBTOTAL(5,A1:A8)", 2], ["=SUBTOTAL(6,A1:A3)", 32],
  ["=SUBTOTAL(7,A1:A8)", Math.sqrt(32 / 7)], ["=SUBTOTAL(8,A1:A8)", 2], ["=SUBTOTAL(9,A1:A8)", 40], ["=SUBTOTAL(10,A1:A8)", 32 / 7], ["=SUBTOTAL(11,A1:A8)", 4], ["=SUBTOTAL(9,A1:A2,A8)", 15],
  ["=SUBTOTAL({9,4},A1:A8)", [[40, 9]]], ["=SUBTOTAL(12,A1)", V], ["=SUBTOTAL(0,A1)", V], ["=SUBTOTAL(9,{1,2})", V], ["=SUBTOTAL(9,B1:B4)", D], ["=SUBTOTAL(1,B1)", D], ["=SUBTOTAL(7,A1)", D], ["=SUBTOTAL(4,B1)", 0],
  ["=AGGREGATE(9,6,A1:B8)", 40], ["=AGGREGATE(9,4,A1:B8)", D], ["=AGGREGATE(3,6,A1:B8)", 10], ["=AGGREGATE(12,0,A1:A8)", 4.5], ["=AGGREGATE(13,0,A1:A8)", 4], ["=AGGREGATE(13,0,A7:A8)", NA], ["=AGGREGATE(12,6,B1:B4)", N],
  ["=AGGREGATE(14,6,A1:A8,{1,2})", [[9, 7]]], ["=AGGREGATE(15,6,A1:A8/(A1:A8>4),1)", 5], ["=AGGREGATE(14,4,A1:A8/(A1:A8>4),1)", D], ["=AGGREGATE(14,4,A1:A8,9)", N],
  ["=AGGREGATE(16,4,{1,2,3,4},0.5)", 2.5], ["=AGGREGATE(17,4,{1,2,3,4},1)", 1.75], ["=AGGREGATE(17,4,{1,2,3,4},5)", N], ["=AGGREGATE(18,4,{1,2,3,4},0.25)", 1.25], ["=AGGREGATE(18,4,{1,2,3,4},0.1)", N], ["=AGGREGATE(19,4,{1,2,3,4},3)", 3.75], ["=AGGREGATE(19,4,{1,2,3,4},0)", N],
  ["=AGGREGATE(9,6,{1,2})", V], ["=AGGREGATE(20,0,A1)", V], ["=AGGREGATE(9,8,A1)", V], ["=AGGREGATE(9,,A1:A2)", 6],
]);

table("number systems: limits, places, odd input", [[true, null, "", "x", 101]], [
  ["=BIN2DEC(\"1000000000\")", -512], ["=BIN2DEC(\"0111111111\")", 511], ["=BIN2DEC(\"12\")", N], ["=BIN2DEC(\"11111111111\")", N], ["=BIN2DEC(A1)", V], ["=BIN2DEC(B1)", 0], ["=BIN2DEC(C1)", 0], ["=BIN2DEC(E1)", 5], ["=BIN2DEC(-1)", N], ["=BIN2DEC({1;10})", [[1], [2]]],
  ["=DEC2BIN(511)", "111111111"], ["=DEC2BIN(512)", N], ["=DEC2BIN(-512)", "1000000000"], ["=DEC2BIN(-513)", N], ["=DEC2BIN(9.9,4.9)", "1001"], ["=DEC2BIN(9,3)", N], ["=DEC2BIN(9,11)", N], ["=DEC2BIN(9,-1)", N], ["=DEC2BIN(1,0)", N], ["=DEC2BIN(D1)", V], ["=DEC2BIN(A1)", V], ["=DEC2BIN(1,D1)", V], ["=DEC2BIN(-1,2)", "1111111111"],
  ["=DEC2HEX(549755813887)", "7FFFFFFFFF"], ["=DEC2HEX(549755813888)", N], ["=DEC2HEX(-549755813888)", "8000000000"], ["=DEC2OCT(536870911)", "3777777777"], ["=DEC2OCT(536870912)", N], ["=DEC2OCT(-1)", "7777777777"],
  ["=HEX2DEC(\"ff\")", 255], ["=HEX2DEC(\"G\")", N], ["=HEX2DEC(\"8000000000\")", -549755813888], ["=HEX2BIN(\"1FF\")", "111111111"], ["=HEX2BIN(\"200\")", N], ["=HEX2BIN(\"FFFFFFFE00\")", "1000000000"], ["=HEX2OCT(\"1FFFFFFF\")", "3777777777"], ["=HEX2OCT(\"20000000\")", N],
  ["=OCT2DEC(8)", N], ["=OCT2DEC(\"4000000000\")", -536870912], ["=OCT2BIN(777)", "111111111"], ["=OCT2BIN(1000)", N], ["=OCT2HEX(17)", "F"], ["=BIN2OCT(1000)", "10"], ["=BIN2HEX(\"1111111111\")", "FFFFFFFFFF"],
  ["=BITAND(2^47+1,2^47+2)", 2 ** 47, 0], ["=BITOR(2^47,1)", 2 ** 47 + 1, 0], ["=BITXOR(2^48,1)", N], ["=BITAND(-1,1)", N], ["=BITAND(1.5,1)", N], ["=BITAND(D1,1)", V],
  ["=BITLSHIFT(1,47)", 2 ** 47, 0], ["=BITLSHIFT(1,48)", N], ["=BITLSHIFT(8,-2)", 2], ["=BITRSHIFT(2,-2)", 8], ["=BITRSHIFT(1,54)", N], ["=BITRSHIFT(5,40)", 0],
  ["=DELTA(0)", 1], ["=DELTA(A1,1)", V], ["=GESTEP(0)", 1], ["=GESTEP(-1)", 0], ["=GESTEP(D1)", V],
]);

table("the error function", [[true]], [
  ["=ERF(0)", 0], ["=ERF(0.5)", 0.52049987781304654, 1e-15], ["=ERF(-1)", -0.84270079294971487, 1e-15], ["=ERF(3)", 0.99997790950300141, 1e-15], ["=ERF(6)", 1], ["=ERF(1,2)", 0.15262147206923786, 1e-15], ["=ERF.PRECISE(0.5)", 0.52049987781304654, 1e-15],
  ["=ERFC(3)/2.2090496998585441E-05", 1, 1e-13], ["=ERFC(6)/2.1519736712498913E-17", 1, 1e-13], ["=ERFC(-1)", 1.84270079294971487, 1e-15], ["=ERFC.PRECISE(0.5)", 0.47950012218695346, 1e-15], ["=ERF(A1)", V], ["=ERF(\"x\")", V],
]);

table("Bessel functions", [[1.9]], [
  ["=BESSELJ(A1,2)", 0.32992572769238722, 1e-14], ["=BESSELJ(30,5)", -0.14324029551207708, 1e-14], ["=BESSELJ(-1.9,3)", -0.1134234066389601, 1e-14], ["=BESSELJ(0,0)", 1], ["=BESSELJ(0,2)", 0], ["=BESSELJ(1.9,2.9)", 0.32992572769238722, 1e-14],
  ["=BESSELY(1.9,2)", -0.66987867900128895, 1e-14], ["=BESSELY(30,5)", 0.031627359289264433, 1e-14], ["=BESSELY(2.5,1)", 0.1459181379667858, 1e-14],
  ["=BESSELI(1.9,2)", 0.60327243294347836, 1e-14], ["=BESSELI(30,5)", 512151465476.93497, 1e-13], ["=BESSELI(-1.9,3)", -0.17819714580546065, 1e-14],
  ["=BESSELK(1.9,2)", 0.2969092982578029, 1e-14], ["=BESSELK(30,5)/3.2103335105890262E-14", 1, 1e-12],
  ["=BESSELJ(1,-1)", N], ["=BESSELY(0,1)", N], ["=BESSELK(-1,1)", N], ["=BESSELI(1000,1)", N], ["=BESSELY(0.001,200)", N], ["=BESSELJ(\"x\",1)", V], ["=BESSELJ(1,1E+300)", N],
]);

// each function's real and imaginary part, at 4+3i and at -0.5-2i
const PARTS = { IMCOS: [-6.580663040551156, 7.581552742746544, 3.301637332914095, -1.738809504474316], IMCOSH: [-27.03494560307422, 3.851153334811778, -0.4692579782290534, 0.473830620416407],
  IMCOT: [0.004901182394304473, -0.9992669278059015, -0.03143578783052203, 1.019500449106123], IMCSC: [-0.0754898329158637, 0.06487747137063549, -0.1347651955014384, 0.237812142014664],
  IMCSCH: [-0.03627588962862601, -0.005174473184019398, 0.1974323016283859, 0.9335239832066439], IMEXP: [-54.05175886107816, 7.704891372731155, -0.2524058153082637, -0.5515167681675807],
  IMLN: [1.6094379124341, 0.6435011087932844, 0.7234594914681627, -1.815774989921761], IMLOG10: [0.6989700043360188, 0.2794689806475475, 0.3141944650251558, -0.7885810585009534],
  IMLOG2: [2.321928094887362, 0.9283758584626207, 1.04373142062517, -2.619609573330332], IMSEC: [-0.06529402785794705, -0.07522496030277323, 0.2371138960159079, 0.1248761915565979],
  IMSECH: [-0.03625349691586887, -0.005164344607753179, -1.055179784219261, -1.0654618887767], IMSIN: [-7.61923172032141, -6.548120040911002, -1.803692695532182, -3.182869448337149],
  IMSINH: [-27.01681325800393, 3.853738037919377, 0.2168521629207897, -1.025347388583988], IMSQRT: [2.121320343559643, 0.7071067811865475, 0.8836155308755133, -1.131713924277869],
  IMTAN: [0.00490825806749606, 1.000709536067233, -0.03021598732287757, -0.9799408499617381] };
table("complex functions, part by part", [["4+3i", "-0.5-2i"]], Object.entries(PARTS).flatMap(([f, w]) => [`IMREAL(${f}(A1))`, `IMAGINARY(${f}(A1))`, `IMREAL(${f}(B1))`, `IMAGINARY(${f}(B1))`].map((x, i) => ["=" + x, w[i], 1e-13])));
table("complex numbers as text", [["3+4i", null, true, "1+j", 5]], [
  ["=COMPLEX(0,0)", "0"], ["=COMPLEX(0,-1)", "-i"], ["=COMPLEX(-1.5,-2.5,\"j\")", "-1.5-2.5j"], ["=COMPLEX(1,1,\"I\")", V], ["=COMPLEX(1,1,\"k\")", V], ["=COMPLEX(C1,1)", V], ["=COMPLEX(\"x\",1)", V], ["=COMPLEX(1E-7,0)", "1E-07"], ["=COMPLEX({1,2},1)", [["1+i", "2+i"]]],
  ["=IMREAL(\"i\")", 0], ["=IMAGINARY(\"-i\")", -1], ["=IMAGINARY(\"2.5j\")", 2.5], ["=IMREAL(\"1E+2-3E-1i\")", 100], ["=IMAGINARY(\"1E+2-3E-1i\")", -0.3], ["=IMREAL(E1)", 5], ["=IMREAL(B1)", 0], ["=IMREAL(C1)", V], ["=IMREAL(\"3+4I\")", N], ["=IMREAL(\"3 + 4i\")", N], ["=IMREAL(\"34\")", 34], ["=IMABS(\"abc\")", N],
  ["=IMARGUMENT(0)", D], ["=IMARGUMENT(\"-1\")", Math.PI], ["=IMCONJUGATE(E1)", "5"], ["=IMSQRT(\"-4\")", "2i"], ["=IMSQRT(0)", "0"], ["=IMLN(0)", N], ["=IMDIV(1,0)", N], ["=IMDIV(1,\"i\")", "-i"], ["=IMCOT(0)", N], ["=IMCSC(0)", N],
  ["=IMSUM(A1,D1)", V], ["=IMSUM(D1,D1)", "2+2j"], ["=IMSUM(A1:B1,E1)", "8+4i"], ["=IMSUM(C1)", V], ["=IMSUB(A1,A1)", "0"], ["=IMSUB(5,D1)", "4-j"], ["=IMPRODUCT(\"i\",\"i\")", "-1"], ["=IMPRODUCT(A1,0)", "0"], ["=IMPRODUCT(A1,A1,1)", "-7+24i"],
  ["=IMPOWER(\"i\",2)", "-1"], ["=IMPOWER(\"1+i\",-2)", "-0.5i"], ["=IMREAL(IMPOWER(\"1+i\",2.5))", -0.9101797211244547], ["=IMAGINARY(IMPOWER(\"1+i\",2.5))", 2.19736822693562], ["=IMPOWER(0,0)", N], ["=IMPOWER(0,2)", "0"], ["=IMPOWER(A1,\"x\")", V], ["=IMEXP(1000)", N], ["=IMTAN(\"1+400i\")", "i"],
]);
table("complex numbers where a comma marks the decimals", [["1,5+2,5i"]], [["=IMREAL(A1)", 1.5], ["=COMPLEX(1.5,2)", "1,5+2i"], ["=IMSUM(A1,A1)", "3+5i"]], { locale: "de-DE" });

table("CONVERT: kinds, prefixes, names", [[6, true]], [
  ["=CONVERT(1,\"mi\",\"km\")", 1.609344, 0], ["=CONVERT(1,\"kg\",\"g\")", 1000, 0], ["=CONVERT(1,\"dam\",\"m\")", 10, 0], ["=CONVERT(1,\"em\",\"m\")", 10, 0], ["=CONVERT(1,\"stone\",\"lbm\")", 14], ["=CONVERT(1,\"uk_ton\",\"lbm\")", 2240], ["=CONVERT(1,\"lbm\",\"grain\")", 7000], ["=CONVERT(1,\"sg\",\"kg\")", 14.5939029372, 1e-10],
  ["=CONVERT(1,\"Nmi\",\"m\")", 1852], ["=CONVERT(1,\"in\",\"Pica\")", 72], ["=CONVERT(1,\"in\",\"pica\")", 6], ["=CONVERT(1,\"ell\",\"in\")", 45], ["=CONVERT(1,\"pc\",\"ly\")", 3.26156377717, 1e-11], ["=CONVERT(1,\"survey_mi\",\"m\")", 1609.347218694, 1e-11], ["=CONVERT(1,\"ang\",\"nm\")", 0.1],
  ["=CONVERT(1,\"yr\",\"d\")", 365.25], ["=CONVERT(1,\"hr\",\"min\")", 60], ["=CONVERT(1,\"s\",\"msec\")", 1000], ["=CONVERT(1,\"atm\",\"Pa\")", 101325], ["=CONVERT(760,\"Torr\",\"atm\")", 1], ["=CONVERT(1,\"psi\",\"Pa\")", 6894.757293168, 1e-11], ["=CONVERT(1,\"lbf\",\"N\")", 4.4482216152605], ["=CONVERT(1,\"N\",\"dyn\")", 100000],
  ["=CONVERT(1,\"kWh\",\"MJ\")", 3.6], ["=CONVERT(1,\"BTU\",\"J\")", 1055.05585262], ["=CONVERT(1,\"cal\",\"J\")", 4.1868], ["=CONVERT(1,\"HPh\",\"hh\")", 1], ["=CONVERT(1,\"HP\",\"W\")", 745.69987158227], ["=CONVERT(1,\"PS\",\"W\")", 735.49875], ["=CONVERT(1,\"T\",\"ga\")", 10000],
  ["=CONVERT(0,\"K\",\"C\")", -273.15, 0], ["=CONVERT(100,\"C\",\"F\")", 212, 0], ["=CONVERT(0,\"C\",\"Rank\")", 491.67], ["=CONVERT(100,\"C\",\"Reau\")", 80], ["=CONVERT(1,\"kK\",\"K\")", 1000],
  ["=CONVERT(1,\"gal\",\"l\")", 3.785411784, 0], ["=CONVERT(1,\"uk_gal\",\"l\")", 4.54609], ["=CONVERT(1,\"m^3\",\"l\")", 1000], ["=CONVERT(1,\"cm3\",\"ml\")", 1], ["=CONVERT(1,\"barrel\",\"gal\")", 42], ["=CONVERT(1,\"GRT\",\"ft^3\")", 100], ["=CONVERT(1,\"MTON\",\"ft3\")", 40], ["=CONVERT(1,\"bushel\",\"in3\")", 2150.42], ["=CONVERT(1,\"tspm\",\"ml\")", 5],
  ["=CONVERT(1,\"km2\",\"m2\")", 1e6, 0], ["=CONVERT(1,\"ha\",\"ar\")", 100], ["=CONVERT(1,\"mi2\",\"uk_acre\")", 640], ["=CONVERT(1,\"us_acre\",\"m^2\")", 4046.872609874, 1e-11], ["=CONVERT(1,\"Morgen\",\"m2\")", 2500], ["=CONVERT(1,\"ft2\",\"in^2\")", 144],
  ["=CONVERT(1,\"byte\",\"bit\")", 8], ["=CONVERT(1,\"kibyte\",\"byte\")", 1024], ["=CONVERT(1,\"Yibit\",\"bit\")", 2 ** 80, 0], ["=CONVERT(1,\"Mbyte\",\"kbyte\")", 1000], ["=CONVERT(1,\"kn\",\"m/h\")", 1852], ["=CONVERT(1,\"admkn\",\"m/h\")", 1853.184], ["=CONVERT(1,\"mph\",\"km/h\")", 1.609344],
  ["=CONVERT(1,\"kim\",\"m\")", NA], ["=CONVERT(1,\"kmi\",\"mi\")", NA], ["=CONVERT(1,\"M\",\"m\")", NA], ["=CONVERT(1,\"\",\"m\")", NA], ["=CONVERT(\"x\",\"m\",\"km\")", V], ["=CONVERT(B1,\"m\",\"km\")", V], ["=CONVERT(1,\"m\",{\"cm\",\"mm\"})", [[100, 1000]]], ["=CONVERT(1/0,\"m\",\"km\")", D],
]);

test("functions that take whole ranges say so", () => {
  for (const n of ["SUBTOTAL", "AGGREGATE", "SUMSQ", "MMULT", "MDETERM", "MINVERSE", "GCD", "LCM", "MULTINOMIAL", "SERIESSUM", "SUMX2MY2", "SUMX2PY2", "SUMXMY2", "IMSUM", "IMPRODUCT"]) assert.equal(F[n].wide, true, n);
});
