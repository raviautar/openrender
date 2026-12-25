// The number formats the menus of a sheet offer: [format, how it looks].
export const FORMATS = {
  number: [["0", "1235"], ["0.0", "1234.6"], ["0.00", "1234.57"], ["#,##0", "1,235"], ["#,##0.00", "1,234.57"], ["0.00E+00", "1.23E+03"]],
  percent: [["0%", "12%"], ["0.0%", "12.3%"], ["0.00%", "12.35%"]],
  currency: [["$#,##0.00", "$1,234.57"], ["$#,##0", "$1,235"], ["€#,##0.00", "€1,234.57"], ["£#,##0.00", "£1,234.57"], ["¥#,##0", "¥1,235"], ["$#,##0.00;($#,##0.00)", "($1,234.57)"]],
  // (the sign at the left of the cell, the number at the right, a dash for nothing)
  accounting: ["$", "€", "£"].map((c) => [`_(${c}* #,##0.00_);_(${c}* (#,##0.00);_(${c}* "-"??_);_(@_)`, `${c}1,234.57`]),
  date: [["m/d/yyyy", "12/10/2026"], ["yyyy-mm-dd", "2026-12-10"], ["d/m/yyyy", "10/12/2026"], ["mmm d, yyyy", "Dec 10, 2026"], ["mmmm d, yyyy", "December 10, 2026"], ["dddd, mmmm d, yyyy", "Thursday, December 10, 2026"], ["mmm yyyy", "Dec 2026"], ["h:mm AM/PM", "3:45 PM"], ["hh:mm", "15:45"], ["hh:mm:ss", "15:45:30"], ["m/d/yyyy h:mm AM/PM", "12/10/2026 3:45 PM"], ["yyyy-mm-dd hh:mm", "2026-12-10 15:45"]],
};
