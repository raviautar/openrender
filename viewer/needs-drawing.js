// Whether this server (/api/info) has no browser of its own for a render's page: the hosted site, or a computer without
// Chrome. What a browser must draw or read is then drawn here in the page (doc-send.js), or left to the agent.
export const needsDrawing = (info) => !!info && (info.hosted === true || info.browser === false);
