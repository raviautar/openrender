// The functions for finance and databases. "docs" marks what Microsoft's page of the function gives as its example
// (support.microsoft.com); the rest is plain arithmetic, said beside it, or one function undoing another.
import { table } from "./sheet-fn.mjs";

// a result the source rounds to so many decimals
const to = (f, want, places) => [f, want, (0.51 * 10 ** -places) / Math.max(1, Math.abs(want))];
const D = (y, m, d) => (Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 864e5;

table("loans and savings: the examples in the docs", [], [
  to("=PMT(8%/12,10,10000)", -1037.03, 2),
  to("=PMT(8%/12,10,10000,,1)", -1030.16, 2),
  to("=PMT(6%/12,18*12,0,50000)", -129.08, 2),
  to("=FV(0.06/12,10,-200,-500,1)", 2581.40, 2),
  to("=FV(0.12/12,12,-1000)", 12682.50, 2),
  to("=FV(0.11/12,35,-2000,,1)", 82846.25, 2),
  to("=FV(0.06/12,12,-100,-1000,1)", 2301.40, 2),
  to("=PV(8%/12,12*20,500,,0)", -59777.15, 2),
  to("=NPER(0.12/12,-100,-1000,10000,1)", 59.6738657, 7),
  to("=NPER(0.12/12,-100,-1000,10000)", 60.0821229, 7),
  to("=NPER(0.12/12,-100,-1000)", -9.57859404, 7),
  to("=RATE(4*12,-200,8000)", 0.01, 2),
  to("=RATE(4*12,-200,8000)*12", 0.0924, 4),
  to("=IPMT(10%/12,1,3*12,8000)", -66.67, 2),
  to("=IPMT(10%,3,3,8000)", -292.45, 2),
  to("=PPMT(10%/12,1,2*12,2000)", -75.62, 2),
  to("=PPMT(8%,10,10,200000)", -27598.05, 2),
  to("=CUMIPMT(0.09/12,30*12,125000,13,24,0)", -11135.23213, 5),
  ["=CUMIPMT(0.09/12,30*12,125000,1,1,0)", -937.5],
  to("=CUMPRINC(0.09/12,30*12,125000,13,24,0)", -934.1071234, 7),
  to("=CUMPRINC(0.09/12,30*12,125000,1,1,0)", -68.27827118, 8),
  to("=EFFECT(0.0525,4)", 0.0535427, 7),
  to("=NOMINAL(0.053543,4)", 0.05250032, 8),
  to("=PDURATION(2.5%,2000,2200)", 3.86, 2),
  to("=PDURATION(0.025/12,1000,1200)", 87.6, 1),
  to("=RRI(96,10000,11000)", 0.0009933, 7),
  ["=DOLLARDE(1.02,16)", 1.125], ["=DOLLARDE(1.1,32)", 1.3125], ["=DOLLARFR(1.125,16)", 1.02], ["=DOLLARFR(1.125,32)", 1.04],
]);

table("loans and savings: the edges", [[null, "8%", "abc", true], [0.05], [0.1]], [
  // no interest: the sum over the periods
  ["=PMT(0,10,1000)", -100], ["=PMT(0,10,1000,500)", -150], ["=FV(0,10,-100,-50)", 1050], ["=PV(0,10,-100,-50)", 1050], ["=NPER(0,-100,1000)", 10], ["=IPMT(0,3,10,1000)", 0], ["=PPMT(0,3,10,1000)", -100],
  // one period at 10%: 100 is paid back with 110
  ["=PMT(0.1,1,100)", -110], ["=PMT(0.1,1,100,0,1)", -100], ["=IPMT(0.1,1,1,100)", -10], ["=PPMT(0.1,1,1,100)", -100], ["=RATE(1,-110,100)", 0.1], ["=NPER(0.1,-110,100)", 1],
  // a rate so small that 1 + rate is 1; payments for ever are worth 1 / rate; a rate below 0: 100 * 0.9^2
  ["=PMT(1E-17,10,1000)", -100], ["=PV(0.1,100000,-1)", 10], ["=PMT(0.1,100000,100)", -10], ["=FV(-0.1,2,0,-100)", 81],
  // paid at the start of each period: every payment grows one period longer
  ["=FV(0.05,10,-100,0,1)/FV(0.05,10,-100)", 1.05], ["=PV(0.05,10,-100,0,1)/PV(0.05,10,-100)", 1.05],
  // the two parts make the payment; the parts of all periods make the whole
  ["=IPMT(0.01,7,36,8000,100,1)+PPMT(0.01,7,36,8000,100,1)-PMT(0.01,36,8000,100,1)", 0, 1e-8],
  ["=IPMT(0.01,1,36,8000,0,1)", 0], ["=SUM(PPMT(0.01,{1,2,3,4},4,1000))", -1000],
  ["=SUM(IPMT(0.01,{3;4;5},36,8000))-CUMIPMT(0.01,36,8000,3,5,0)", 0, 1e-8], ["=SUM(IPMT(0.01,{1;2;3},36,8000,0,1))-CUMIPMT(0.01,36,8000,1,3,1)", 0, 1e-8],
  ["=SUM(PPMT(0.01,{1;2;3},36,8000,0,1))-CUMPRINC(0.01,36,8000,1,3,1)", 0, 1e-8], ["=CUMPRINC(0.01,36,8000,1,36,0)", -8000],
  // equal parts of 1000000 over 4 periods: interest on 4, 3, 2 and 1 parts, the first period being 0
  ["=ISPMT(0.1,{0,1,2,3},4,1000000)", [[-100000, -75000, -50000, -25000]]], ["=ISPMT(0.1,1,0,100)", "#DIV/0!"],
  // the arguments
  ["=PMT(A1,10,1000)", -100], ["=PMT(B1,1,100)", -108], ["=PMT(C1,10,1000)", "#VALUE!"], ["=PMT(D1,1,100)", -200], ["=PMT(1/0,C1,100)", "#DIV/0!"], ["=PMT(0.1,0,100)", "#NUM!"],
  ["=PMT(A2:A3,1,100)", [[-105], [-110]]], ["=FV({0.1;0.2},1,0,{-100,-200})", [[110, 220], [120, 240]]],
  ["=IPMT(0.1,0,10,100)", "#NUM!"], ["=IPMT(0.1,11,10,100)", "#NUM!"], ["=PPMT(0.1,11,10,100)", "#NUM!"], ["=NPER(0,0,100)", "#NUM!"], ["=NPER(0.1,-5,100)", "#NUM!"],
  ["=CUMIPMT(0,12,100,1,2,0)", "#NUM!"], ["=CUMIPMT(0.1,12,100,0,2,0)", "#NUM!"], ["=CUMIPMT(0.1,12,100,3,2,0)", "#NUM!"], ["=CUMIPMT(0.1,12,100,1,13,0)", "#NUM!"], ["=CUMIPMT(0.1,12,100,1,2,2)", "#NUM!"], ["=CUMPRINC(0.1,12,-100,1,2,0)", "#NUM!"],
  ["=EFFECT(0,4)", "#NUM!"], ["=EFFECT(0.1,0.9)", "#NUM!"], ["=EFFECT(0.1,1.9)", 0.1], ["=EFFECT(TRUE,4)", "#VALUE!"], ["=EFFECT(\"x\",4)", "#VALUE!"], ["=NOMINAL(EFFECT(0.07,12),12)", 0.07], ["=NOMINAL(0.1,0)", "#NUM!"],
  ["=PDURATION(0,1,2)", "#NUM!"], ["=PDURATION(1,1,8)", 3], ["=RRI(3,1,8)", 1], ["=RRI(0,1,2)", "#NUM!"], ["=RRI(2,0,5)", "#NUM!"], ["=RRI(2,100,-5)", "#NUM!"],
  ["=DOLLARDE(-1.5,16.9)", -4.125], ["=DOLLARDE(1.5,0.5)", "#DIV/0!"], ["=DOLLARDE(1.5,-1)", "#NUM!"], ["=DOLLARFR(1.5,0)", "#DIV/0!"], ["=DOLLARFR(1.5,-2)", "#NUM!"], ["=DOLLARDE(1.5,10)", 1.5],
]);

table("rates that have to be searched for", [[-100], ["x"], [true], [null], [110]], [
  ["=RATE(12,0,-100,200)", 2 ** (1 / 12) - 1], ["=RATE(10,-10,100)", 0], ["=RATE(2,0,-100,81)", -0.1], ["=RATE(360,-1000,PV(0.005,360,-1000))", 0.005], ["=RATE(24,-50,PV(0.02,24,-50,-200,1),-200,1)", 0.02],
  ["=RATE(1,0,-1,1000)", 999], ["=RATE(1,0,-1,1000,0,0.5)", 999],
  ["=RATE(10,100,100)", "#NUM!"], ["=RATE(0,-100,100)", "#NUM!"], ["=RATE(10,-10,50,,,-1)", "#NUM!"],
  // two rates do: x^2 - 2.3x + 1.32 = (x - 1.1)(x - 1.2); the nearer one to the guess
  ["=IRR({-100,230,-132},0.05)", 0.1], ["=IRR({-100,230,-132},0.25)", 0.2],
  // no rate does: 230^2 < 4 * 100 * 150
  ["=IRR({-100,230,-150})", "#NUM!"], ["=IRR({1,2,3})", "#NUM!"], ["=IRR({-1,-2})", "#NUM!"], ["=IRR({-100,110},-2)", "#NUM!"],
  // only the numbers of a range count, in their order; leading zeros don't change the rate
  ["=IRR(A1:A5)", 0.1], ["=IRR({0,0,-100,110})", 0.1], ["=IRR({-100,0,0,0,10})", 0.1 ** 0.25 - 1], ["=IRR({-1,1000000})", 999999], ["=IRR({-100,110},{0.1,0.2})", [[0.1, 0.1]]], ["=IRR(C2:C9)", "#NUM!"], ["=IRR({-100,110},\"x\")", "#VALUE!"],
  ["=YIELD(DATE(2020,1,1),DATE(2050,1,1),5%,PRICE(DATE(2020,1,1),DATE(2050,1,1),5%,9%,100,2),100,2)", 0.09], ["=YIELD(DATE(2020,1,15),DATE(2021,7,1),0,102,100,2)<0", true],
]);

table("cash flows: the examples in the docs", [
  [-70000, 0.1, 0.08, -120000, -10000, D(2008, 1, 1)], [12000, -10000, -40000, 39000, 2750, D(2008, 3, 1)], [15000, 3000, 8000, 30000, 4250, D(2008, 10, 30)],
  [18000, 4200, 9200, 21000, 3250, D(2009, 2, 15)], [21000, 6800, 10000, 37000, 2750, D(2009, 4, 1)], [26000, null, 12000, 46000], [null, null, 14500]], [
  to("=IRR(A1:A5)", -0.021, 3), to("=IRR(A1:A6)", 0.087, 3), to("=IRR(A1:A3,-10%)", -0.444, 3),
  to("=NPV(B1,B2,B3,B4,B5)", 1188.44, 2), to("=NPV(C1,C3:C7)+C2", 1922.06, 2), to("=NPV(C1,C3:C7,-9000)+C2", -3749.47, 2),
  to("=MIRR(D1:D6,0.1,0.12)", 0.13, 2), to("=MIRR(D1:D4,0.1,0.12)", -0.05, 2), to("=MIRR(D1:D6,0.1,14%)", 0.13, 2),
  ["=XIRR(E1:E5,F1:F5,0.1)", 0.373362535, 1e-7], ["=XIRR(E1:E5,F1:F5)", 0.373362535, 1e-7], to("=XNPV(0.09,E1:E5,F1:F5)", 2086.65, 2),
  ["=FVSCHEDULE(1,{0.09,0.11,0.1})", 1.33089], // 1.09 * 1.11 * 1.1; the docs round it
  ["=XNPV(XIRR(E1:E5,F1:F5),E1:E5,F1:F5)", 0, 1e-7], ["=NPV(IRR(A1:A6),A1:A6)", 0, 1e-7],
]);

table("cash flows: the edges", [
  [-100, D(2021, 1, 1), 0.1, "x"], [null, null, null, 0.1], ["text", null, 0.2], [true], [121, D(2022, 1, 1)], [null, null]], [
  // text, TRUE and empty cells in a range are passed over: 121 comes in the second period
  ["=NPV(0.1,A1:A6)", -100 / 1.1 + 100], ["=NPV(0,A1:A6)", 21], ["=NPV(-1,A1:A6)", "#DIV/0!"], ["=NPV(\"x\",A1)", "#VALUE!"], ["=NPV({0,1},{1,2})", [[3, 1]]], ["=NPV(0.1,1/0)", "#DIV/0!"], ["=NPV(1,\"4\")", 2],
  ["=MIRR({-100,121},0.5,0.5)", 0.21], ["=MIRR({-100,0,121},0.5,0.5)", 0.1], ["=MIRR({100,121},0.1,0.1)", "#DIV/0!"], ["=MIRR({-100,-121},0.1,0.1)", "#DIV/0!"],
  // 365 days are a year
  ["=XIRR({-100,121},{44197,44562})", 0.21], ["=XIRR({-100,50},{44197,44562})", -0.5], ["=XNPV(0.21,{-100,121},{44197,44562.9})", 0, 1e-9], ["=XNPV(0,{-100,121},{44197,44562})", 21],
  ["=XIRR({-100,121},{44562,44197})", "#NUM!"], ["=XIRR({-100,121},{44197})", "#NUM!"], ["=XIRR({100,121},{44197,44562})", "#NUM!"], ["=XIRR(A1:A5,B1:B5)", "#VALUE!"],
  ["=XNPV(-0.1,{-100,121},{44197,44562})", "#NUM!"], ["=XNPV(0.1,{-100,121},{44562,44197})", "#NUM!"], ["=XNPV(0.1,{-100,\"x\"},{44197,44562})", "#VALUE!"], ["=XIRR(A1,1/0)", "#DIV/0!"],
  ["=FVSCHEDULE(100,C1:C3)", 132], ["=FVSCHEDULE(100,D1:D2)", "#VALUE!"], ["=FVSCHEDULE({100,200},C1)", [[110, 220]]],
]);

table("what a thing loses in value: the examples in the docs", [], [
  to("=SLN(30000,7500,10)", 2250, 2), to("=SYD(30000,7500,10,1)", 4090.91, 2), to("=SYD(30000,7500,10,10)", 409.09, 2),
  to("=DB(1000000,100000,6,1,7)", 186083.33, 2), to("=DB(1000000,100000,6,2,7)", 259639.42, 2), to("=DB(1000000,100000,6,3,7)", 176814.44, 2), to("=DB(1000000,100000,6,4,7)", 120410.64, 2),
  to("=DB(1000000,100000,6,5,7)", 81999.64, 2), to("=DB(1000000,100000,6,6,7)", 55841.76, 2), to("=DB(1000000,100000,6,7,7)", 15845.10, 2),
  to("=DDB(2400,300,10*365,1)", 1.32, 2), to("=DDB(2400,300,10*12,1,2)", 40, 2), to("=DDB(2400,300,10,1,2)", 480, 2), to("=DDB(2400,300,10,2,1.5)", 306, 2), to("=DDB(2400,300,10,10)", 22.12, 2),
  to("=VDB(2400,300,10*365,0,1)", 1.32, 2), to("=VDB(2400,300,10*12,0,1)", 40, 2), to("=VDB(2400,300,10,0,1)", 480, 2), to("=VDB(2400,300,10*12,6,18)", 396.31, 2), to("=VDB(2400,300,10*12,6,18,1.5)", 311.81, 2), to("=VDB(2400,300,10,0,0.875,1.5)", 315, 2),
  ["=AMORDEGRC(2400,39679,39813,300,1,0.15,1)", 776], ["=AMORLINC(2400,39679,39813,300,1,0.15,1)", 360],
]);

table("what a thing loses in value: the edges", [], [
  ["=SLN(100,10,0)", "#DIV/0!"], ["=SYD(100,10,5,6)", "#NUM!"], ["=SYD(100,10,0,1)", "#NUM!"], ["=SUM(SYD(100,10,5,{1,2,3,4,5}))", 90],
  ["=DB(0,0,5,1)", 0], ["=DB(100,10,5,6)", "#NUM!"], ["=DB(100,10,5,7,6)", "#NUM!"], ["=DB(100,10,5,1,13)", "#NUM!"], ["=DB(100,0,5,1)", 100],
  ["=DDB(100,10,5,0)", "#NUM!"], ["=DDB(100,10,5,6)", "#NUM!"], ["=DDB(100,10,5,1,0)", "#NUM!"], ["=DDB(100,90,5,{1,2})", [[10, 0]]], ["=DDB(100,10,1,1)", 90],
  // even parts from the third year on: 40 and 24 at twice a fifth, then 36 - 10 over three years, 14.4 being more at first
  ["=VDB(100,10,5,0,1)", 40], ["=VDB(100,10,5,1,2)", 24], ["=VDB(100,10,5,2,3)", 14.4], ["=VDB(100,10,5,3,5)", 11.6], ["=VDB(100,10,5,0,5)", 90], ["=VDB(100,0,5,4,5,1,TRUE)", 100 * 0.8 ** 4 * 0.2], ["=VDB(100,0,5,4,5,1)", 20], ["=VDB(100,0,5,0,2,,TRUE)", 64],
  // a start inside a period, as Excel has it (docs of the ExcelFinancialFunctions library): (100 - 100/26) / 13 / 2
  ["=VDB(100,10,13,0.5,1,1)", (100 - 100 / 26) / 26], ["=VDB(100,10,13,0.5,1,1,TRUE)", 100 / 26],
  ["=VDB(100,10,5,2,1)", "#NUM!"], ["=VDB(100,10,5,0,6)", "#NUM!"], ["=VDB(100,10,5,-1,1)", "#NUM!"],
  // the first period: 134 of the 366 days of 2008; the last one takes the rest
  ["=AMORLINC(2400,39679,39813,300,0,0.15,1)", (2400 * 0.15 * 134) / 366], ["=SUM(AMORLINC(2400,39679,39813,300,{0,1,2,3,4,5,6,7},0.15,1))", 2100], ["=AMORLINC(2400,39679,39813,300,9,0.15,1)", 0], ["=AMORLINC(2400,39679,39813,300,1,0.15,2)", "#NUM!"],
  ["=AMORDEGRC(2400,39679,39813,300,0,0.15,1)", 330], ["=AMORDEGRC(2400,39679,39813,300,1,0.4,1)", "#NUM!"], ["=AMORDEGRC(2400,39679,39813,300,1,0.22,1)", "#NUM!"],
]);

table("days and coupons", [[D(2012, 1, 1), D(2012, 7, 30)], [D(2011, 1, 25), D(2011, 11, 15)]], [
  // docs
  to("=YEARFRAC(A1,B1)", 0.58055556, 8), to("=YEARFRAC(A1,B1,1)", 0.57650273, 8), to("=YEARFRAC(A1,B1,3)", 0.57808219, 8),
  ["=COUPDAYBS(A2,B2,2,1)", 71], ["=COUPDAYS(A2,B2,2,1)", 181], ["=COUPDAYSNC(A2,B2,2,1)", 110], ["=COUPNCD(A2,B2,2,1)", D(2011, 5, 15)], ["=COUPPCD(A2,B2,2,1)", D(2010, 11, 15)], ["=COUPNUM(DATE(2007,1,25),DATE(2008,11,15),2,1)", 4],
  // days counted by hand; the American months of 30 days as in David Wheeler's account of YEARFRAC: the end of February
  // is a 30th at the start, and a 31st at the end stays one unless the start is a 30th or 31st of its own
  ["=YEARFRAC(A1,B1,2)", 211 / 360], ["=YEARFRAC(B1,A1,2)", 211 / 360], ["=YEARFRAC(A1,B1,4)", 209 / 360], ["=YEARFRAC(A1,A1)", 0],
  ["=YEARFRAC(\"2023-01-31\",\"2023-02-28\",{0,4})", [[28 / 360, 28 / 360]]], ["=YEARFRAC(\"2023-02-28\",\"2023-03-31\",{0,4})", [[31 / 360, 32 / 360]]], ["=YEARFRAC(\"2023-01-30\",\"2023-03-31\",0)", 60 / 360], ["=YEARFRAC(\"2023-01-29\",\"2023-03-31\",0)", 62 / 360],
  ["=YEARFRAC(\"2000-01-01\",\"2003-01-01\",1)", 1096 / 365.25], ["=YEARFRAC(\"2023-03-01\",\"2024-02-29\",1)", 365 / 366], ["=YEARFRAC(\"2023-03-01\",\"2024-02-28\",1)", 364 / 365], ["=YEARFRAC(\"2024-03-01\",\"2025-03-01\",1)", 1], ["=YEARFRAC(\"2024-02-29\",\"2025-02-28\",1)", 365 / 366],
  ["=YEARFRAC(A1,B1,5)", "#NUM!"], ["=YEARFRAC(A1,B1,-1)", "#NUM!"], ["=YEARFRAC(A1,B1,3.9)", 211 / 365], ["=YEARFRAC(-1,B1)", "#NUM!"], ["=YEARFRAC(\"soon\",B1)", "#VALUE!"], ["=YEARFRAC(A1,TRUE)", "#VALUE!"], ["=YEARFRAC(A1+0.9,B1+0.1,3)", 211 / 365], ["=YEARFRAC(A1:A2,B1,2)", [[211 / 360], [552 / 360]]],
  // a bond that ends on the last day of a month pays on last days; a settlement on a coupon date starts a period
  ["=COUPPCD(\"2023-10-15\",\"2024-02-29\",2)", D(2023, 8, 31)], ["=COUPNCD(\"2023-07-31\",\"2024-01-31\",2)", D(2024, 1, 31)], ["=COUPDAYBS(\"2023-07-31\",\"2024-01-31\",2,1)", 0], ["=COUPNUM(\"2023-07-30\",\"2024-01-31\",4)", 3], ["=COUPPCD(\"2023-12-01\",\"2024-05-30\",4)", D(2023, 11, 30)],
  ["=COUPDAYS(A2,B2,{1,2,4},3)", [[365, 182.5, 91.25]]], ["=COUPDAYS(A2,B2,4)", 90], ["=COUPNUM(A2,B2,3)", "#NUM!"], ["=COUPNUM(B2,A2,2)", "#NUM!"], ["=COUPNUM(A2,A2,2)", "#NUM!"], ["=COUPNUM(A2,B2,2,7)", "#NUM!"],
]);

table("bonds and bills: the examples in the docs", [], [
  to("=ACCRINT(39508,39691,39569,0.1,1000,2,0)", 16.666667, 6), to("=ACCRINT(DATE(2008,3,5),39691,39569,0.1,1000,2,0,FALSE)", 15.555556, 6), to("=ACCRINT(DATE(2008,4,5),39691,39569,0.1,1000,2,0,TRUE)", 7.2222222, 7),
  to("=ACCRINTM(39539,39614,0.1,1000,3)", 20.54794521, 8),
  to("=INTRATE(DATE(2008,2,15),DATE(2008,5,15),1000000,1014420,2)", 0.05768, 5),
  to("=RECEIVED(DATE(2008,2,15),DATE(2008,5,15),1000000,5.75%,2)", 1014584.65, 2),
  to("=PRICEDISC(DATE(2008,2,16),DATE(2008,3,1),5.25%,100,2)", 99.80, 2), to("=YIELDDISC(DATE(2008,2,16),DATE(2008,3,1),99.795,100,2)", 0.052823, 6),
  to("=PRICEMAT(DATE(2008,2,15),DATE(2008,4,13),DATE(2007,11,11),6.1%,6.1%,0)", 99.98, 2), to("=YIELDMAT(DATE(2008,3,15),DATE(2008,11,3),DATE(2007,11,8),6.25%,100.0123,0)", 0.060954, 6),
  to("=TBILLEQ(DATE(2008,3,31),DATE(2008,6,1),9.14%)", 0.09415, 5), to("=TBILLPRICE(DATE(2008,3,31),DATE(2008,6,1),9%)", 98.45, 2), to("=TBILLYIELD(DATE(2008,3,31),DATE(2008,6,1),98.45)", 0.0914, 4),
  to("=PRICE(DATE(2008,2,15),DATE(2017,11,15),5.75%,6.5%,100,2,0)", 94.63, 2), to("=YIELD(DATE(2008,2,15),DATE(2016,11,15),5.75%,95.04287,100,2,0)", 0.065, 7),
  to("=DURATION(DATE(2018,7,1),DATE(2048,1,1),8%,9%,2,1)", 10.9191453, 7), to("=MDURATION(DATE(2008,1,1),DATE(2016,1,1),8%,9%,2,1)", 5.736, 3),
  to("=ODDFPRICE(DATE(2008,11,11),DATE(2021,3,1),DATE(2008,10,15),DATE(2009,3,1),7.85%,6.25%,100,2,1)", 113.60, 2), to("=ODDFYIELD(DATE(2008,11,11),DATE(2021,3,1),DATE(2008,10,15),DATE(2009,3,1),5.75%,84.5,100,2,0)", 0.0772, 4),
  to("=ODDLPRICE(DATE(2008,2,7),DATE(2008,6,15),DATE(2007,10,15),3.75%,4.05%,100,2,0)", 99.88, 2), to("=ODDLYIELD(DATE(2008,4,20),DATE(2008,6,15),DATE(2007,12,24),3.75%,99.875,100,2,0)", 0.04519, 5),
]);

table("bonds and bills: the edges", [[D(2020, 1, 1), D(2030, 1, 1), D(2019, 9, 1), D(2020, 7, 1)], ["=TBILLEQ(A1,A1+300,0.1)"]], [
  // half a year at 10% on 1000 is 50: three halves, and only what came after the first interest date
  ["=ACCRINT(\"2008-01-01\",\"2008-07-01\",\"2009-07-01\",0.1,1000,2)", 150], ["=ACCRINT(\"2008-01-01\",\"2008-07-01\",\"2008-10-01\",0.1,1000,2,0,FALSE)", 25], ["=ACCRINT(\"2008-01-01\",\"2008-07-01\",\"2008-07-01\",0.1,,2)", 50],
  ["=ACCRINT(A1,B1,A1,0.1,1000,2)", "#NUM!"], ["=ACCRINT(C1,D1,A1,0,1000,2)", "#NUM!"], ["=ACCRINT(C1,D1,A1,0.1,1000,3)", "#NUM!"], ["=ACCRINTM(C1,A1,0.1,)", 1000 * 0.1 / 3], ["=ACCRINTM(A1,A1,0.1,1000)", "#NUM!"],
  ["=DISC(\"2007-01-25\",\"2007-06-15\",97.975,100,1)", (0.02025 * 365) / 141], ["=DISC(A1,B1,50,100)", 0.05], ["=DISC(B1,A1,50,100)", "#NUM!"], ["=INTRATE(A1,B1,100,200)", 0.1], ["=INTRATE(A1,B1,0,200)", "#NUM!"], ["=RECEIVED(A1,B1,100,0.05)", 200], ["=RECEIVED(A1,B1,100,0.1)", "#NUM!"],
  ["=PRICEDISC(A1,B1,0.05,100)", 50], ["=YIELDDISC(A1,B1,50,100)", 0.1], ["=PRICEDISC(A1,B1,0,100)", "#NUM!"], ["=YIELDMAT(A1,D1,C1,5%,PRICEMAT(A1,D1,C1,5%,7%,1),1)", 0.07], ["=PRICEMAT(A1,D1,A1,5%,7%)", "#NUM!"],
  // a coupon as high as the yield on a coupon date: the price is what is paid back
  ["=PRICE(A1,B1,6%,6%,100,{1,2,4})", [[100, 100, 100]]], ["=PRICE(A1,B1,0,10%,100,1)", 100 / 1.1 ** 10], ["=PRICE(A1,B1,5%,0,100,2)", 150], ["=PRICE(\"2029-10-01\",B1,8%,4%,100,2)", 104 / 1.01 - 2], ["=YIELD(\"2029-10-01\",B1,8%,104/1.01-2,100,2)", 0.04],
  ["=PRICE(B1,A1,6%,6%,100,2)", "#NUM!"], ["=PRICE(A1,B1,6%,-1%,100,2)", "#NUM!"], ["=PRICE(A1,B1,-6%,1%,100,2)", "#NUM!"], ["=YIELD(A1,B1,6%,0,100,2)", "#NUM!"],
  // without coupons the money is out until the end
  ["=DURATION(A1,B1,0,5%,2)", 10], ["=MDURATION(A1,B1,0,5%,1)", 10 / 1.05], ["=DURATION(A1,B1,0,0,4)", 10], ["=DURATION(A1,B1,-1%,0,4)", "#NUM!"],
  ["=TBILLPRICE(A1,A1+180,0.1)", 95], ["=TBILLYIELD(A1,A1+180,50)", 2], ["=TBILLPRICE(A1,A1+400,0.1)", "#NUM!"], ["=TBILLYIELD(A1,A1,50)", "#NUM!"], ["=TBILLEQ(A1,A1+180,0)", "#NUM!"],
  // longer than half a year: the bill's price grows to 100 over half a year and the days after it
  ["=(1-0.1*300/360)*(1+A2/2)*(1+A2*(300/365-1/2))", 1],
  ["=ODDFYIELD(A1,B1,C1,D1,5%,ODDFPRICE(A1,B1,C1,D1,5%,8%,100,2),100,2)", 0.08], ["=ODDFYIELD(A1,B1,\"2017-03-01\",\"2021-01-01\",5%,ODDFPRICE(A1,B1,\"2017-03-01\",\"2021-01-01\",5%,8%,100,4,1),100,4,1)", 0.08],
  // a first period that isn't odd after all
  ["=ODDFPRICE(\"2020-03-01\",B1,A1,D1,5%,8%,100,2)-PRICE(\"2020-03-01\",B1,5%,8%,100,2)", 0],
  ["=ODDFPRICE(A1,B1,C1,\"2020-06-30\",5%,8%,100,2)", "#NUM!"], ["=ODDFPRICE(C1,B1,A1,D1,5%,8%,100,2)", "#NUM!"],
  ["=ODDLYIELD(A1,D1,C1,5%,ODDLPRICE(A1,D1,C1,5%,8%,100,2),100,2)", 0.08], ["=ODDLPRICE(\"2020-04-01\",D1,A1,8%,4%,100,2)", 104 / 1.01 - 2], ["=ODDLPRICE(C1,D1,A1,5%,8%,100,2)", "#NUM!"],
]);

// the orchard of the docs, with their criteria: A1:F3 is (apple, over 10, under 16) or (pear)
const orchard = (pear, age, last) => [
  ["Tree", "Height", "Age", "Yield", "Profit", "Height"],
  [{ v: "=Apple" }, ">10", null, null, null, "<16"],
  pear,
  ["Tree", "Height", "Age", "Yield", "Profit"],
  ["Apple", 18, 20, 14, 105],
  ["Pear", 12, 12, 10, 96],
  ["Cherry", 13, 14, 9, 105],
  ["Apple", 14, age, 10, 75],
  ["Pear", 9, 8, 8, 77],
  ["Apple", ...last, 6, 45],
];
const PEAR = [{ v: "=Pear" }];
table("databases: the examples in the docs", orchard(PEAR, 15, [8, 9]), [
  ["=DSUM(A4:E10,\"Profit\",A1:A2)", 225], ["=DSUM(A4:E10,\"Profit\",A1:F3)", 248], ["=DAVERAGE(A4:E10,\"Yield\",A1:B2)", 12],
  ["=DCOUNTA(A4:E10,\"Profit\",A1:F2)", 1], ["=DGET(A4:E10,\"Yield\",A1:A3)", "#NUM!"],
  ["=DMAX(A4:E10,\"Profit\",A1:F3)", 96], ["=DMIN(A4:E10,\"Profit\",A1:F3)", 75], ["=DPRODUCT(A4:E10,\"Yield\",A1:F3)", 800],
  to("=DSTDEV(A4:E10,\"Yield\",A1:A3)", 2.96648, 5), to("=DSTDEVP(A4:E10,\"Yield\",A1:A3)", 2.6532998, 7), ["=DVAR(A4:E10,\"Yield\",A1:A3)", 8.8], ["=DVARP(A4:E10,\"Yield\",A1:A3)", 7.04],
  // the database as its own criteria: every record
  ["=DAVERAGE(A4:E10,3,A4:E10)", 13],
]);
table("databases: DCOUNT in the docs", orchard(["Pear", ">12"], "N/A", [12, 11]), [["=DCOUNT(A4:E10,\"Age\",A1:F2)", 1]]);
table("databases: DGET in the docs", orchard(["Pear", ">12"], 15, [8, 9]), [["=DGET(A4:E10,\"Yield\",A1:F3)", 10]]);

table("databases: fields, criteria and what is missing", [
  ["Name", "Sales", "Paid", "Note", "", "Name", "Name", "Name", "Sales", "Sales", "Note", "Note", "Check", "Check", "Check", "Paid", "Other"],
  ["Dav", 10, true, null, "", "dav", { v: "=dav" }, "?avi*", 10, ">10", { v: "=" }, "<>", "=1=1", "=1=2", "=B2>15", true, "x"],
  ["Davolio", 20, false, "a", "", null, null, { v: "=B*" }, "30", "<30"],
  ["David", 30, true, "b"],
  ["Buchanan", "40", true, null],
  ["bob", null, null, "=x"],
], [
  // text alone: begins with; "=text": the whole cell; with wildcards; no difference between capitals and small letters
  ["=DCOUNTA(A1:D6,\"Name\",F1:F2)", 3], ["=DCOUNTA(A1:D6,\"name\",G1:G2)", 1], ["=DCOUNTA(A1:D6,1,H1:H2)", 1], ["=DCOUNTA(A1:D6,1,H1:H3)", 3],
  // an empty row of criteria: every record, also beside rows that ask for something
  ["=DSUM(A1:D6,\"Sales\",F1:F3)", 60], ["=DSUM(A1:D6,2,Z1:Z2)", 60], ["=DCOUNT(A1:D6,,F1:F3)", 5],
  ["=DSUM(A1:D6,2,I1:I2)", 10], ["=DSUM(A1:D6,2,I1:I3)", 40], ["=DSUM(A1:D6,2,J1:J2)", 50], ["=DCOUNT(A1:D6,,J1:J3)", 3], ["=DSUM(A1:D6,2,P1:P2)", 40],
  ["=DCOUNT(A1:D6,,K1:K2)", 2], ["=DCOUNT(A1:D6,,L1:L2)", 3], ["=DCOUNTA(A1:D6,4,F1:F2)", 2], ["=DCOUNT(A1:D6,2,F1:F3)", 3],
  // a condition under a header of its own; one that should follow the records is refused, not guessed
  ["=DSUM(A1:D6,2,M1:M2)", 60], ["=DSUM(A1:D6,2,N1:N2)", 0], ["=DSUM(A1:D6,2,O1:O2)", "#VALUE!"], ["=DSUM(A1:D6,2,Q1:Q2)", 0],
  ["=DGET(A1:D6,\"Sales\",G1:G2)", 10], ["=DGET(A1:D6,\"Name\",I1:I2)", "Dav"], ["=DGET(A1:D6,\"Paid\",G1:G2)", true], ["=DGET(A1:D6,1,F1:F2)", "#NUM!"], ["=DGET(A1:D6,1,N1:N2)", "#VALUE!"],
  ["=DMAX(A1:D6,2,N1:N2)", 0], ["=DMIN(A1:D6,2,N1:N2)", 0], ["=DPRODUCT(A1:D6,2,N1:N2)", 0], ["=DAVERAGE(A1:D6,2,N1:N2)", "#DIV/0!"], ["=DVAR(A1:D6,2,G1:G2)", "#DIV/0!"], ["=DVARP(A1:D6,2,G1:G2)", 0], ["=DSTDEV(A1:D6,2,G1:G2)", "#DIV/0!"], ["=DSTDEVP(A1:D6,2,N1:N2)", "#DIV/0!"],
  ["=DSUM(A1:D6,\"Nothing\",F1:F2)", "#VALUE!"], ["=DSUM(A1:D6,5,F1:F2)", "#VALUE!"], ["=DSUM(A1:D6,0,F1:F2)", "#VALUE!"], ["=DSUM(A1:D6,,F1:F2)", "#VALUE!"], ["=DSUM(A1:D6,2,F1)", "#VALUE!"], ["=DSUM(A1:D6,1/0,F1:F2)", "#DIV/0!"],
  ["=DSUM(A1:D6,{\"Sales\",\"Name\"},F1:F2)", [[60, 0]]],
]);
