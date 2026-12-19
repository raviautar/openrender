// OpenRender: what a write took away (lib/unseen.mjs), in one line, for the tools and the command line. No dependencies.

const LISTED = 12;
export const replacedList = (list) => [...list.slice(0, LISTED).map((x) => `${x.part}${x.was == null ? "" : ` (“${x.was}”)`}`), ...(list.length > LISTED ? ["and more"] : [])].join("; ");
