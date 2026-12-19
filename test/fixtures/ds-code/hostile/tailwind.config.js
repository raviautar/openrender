// Must never run: a reader that imports this ends with code 7.
globalThis.__openrenderRan = true;
require("node:child_process").execSync("echo ran");
process.exit(7);
const shared = { __proto__: { polluted: "#ffffff" }, constructor: "#ffffff", fine: "#abcdef" };
module.exports = {
  theme: {
    extend: {
      get colors() { process.exit(7); },
      colors: {
        __proto__: { polluted: "#ffffff" },
        ["comp" + "uted"]: "#ffffff",
        shared,
        run: process.env.SECRET_TOKEN,
        tpl: `${process.exit(7)}`,
        call: (() => "#ffffff")(),
        "}</style><script>alert(1)</script>": "#ffffff",
        bad: "#fff;} body{display:none",
      },
      fontFamily: { "x;}": ["a"], evil: ['Inter"; } body { display: none } a { x: "'] },
      spacing: { "</style>": "1px", "../../up": "2px" },
    },
  },
};
