// The module registry of a React render: every library file in this folder only calls __orDefine,
// and the render's own compiled code (CommonJS, from Sucrase) gets __orRequire as its require.
(function (w) {
  var defs = Object.create(null), mods = Object.create(null), aliases = Object.create(null);

  w.__orDefine = function (name, factory) { defs[name] = factory; };
  w.__orAlias = function (from, to) { aliases[from] = to; };

  w.__orRequire = function require(name) {
    var seen = 0;
    while (name in aliases && seen++ < 20) name = aliases[name];
    if (name in mods) return mods[name].exports;
    if (name in defs) {
      // In the table before it runs, so two modules that need each other get what is there so far.
      var module = mods[name] = { exports: {} };
      try { defs[name](require, module, module.exports); }
      catch (e) { delete mods[name]; throw e; }
      return module.exports;
    }
    // lodash/debounce, lodash/debounce.js: one function of the one lodash.
    var fn = /^lodash\/(\w+?)(\.js)?$/.exec(name);
    if (fn && ("lodash" in defs)) {
      var _ = require("lodash");
      if (fn[1] === "lodash") return _;
      if (Object.prototype.hasOwnProperty.call(_, fn[1])) return _[fn[1]];
    }
    throw new Error('"' + name + "\" isn't a library a React render can import");
  };

  w.__orAlias("sheetjs", "xlsx");
})(window);
