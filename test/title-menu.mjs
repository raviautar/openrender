// What viewer/artifact-more.js hands a kind's title menu, for the tests that open one without the page's bar.
export const menu = async () => ({ ...(await import("../viewer/details.js")), importItems: (await import("../viewer/design-files.js")).importItems });
