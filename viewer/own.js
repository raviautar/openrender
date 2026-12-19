// Names that come from outside (an id, a file's name, a column, a theme) and every object's own words: a plain object
// answers to "constructor" and "toString" though nobody put them there, and loses what is kept under "__proto__".
// So what is looked up by such a name is a map with nothing in it but its own (dict), or is asked for its own (own).
// Plain JavaScript, no imports, runs in Node and browsers.

// o as a map: it has the names that were put in it and no others, "__proto__" too. The object itself, changed.
export const dict = (o) => Object.setPrototypeOf(o, null);

// What o itself has under a name, or undefined.
export const own = (o, name) => (o != null && Object.hasOwn(o, name) ? o[name] : undefined);

// The names a thing's fields can't have: every object has them, or looks as if it had.
export const badKey = (name) => name === "prototype" || name in Object.prototype;
