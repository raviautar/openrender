// What the server says of itself (/api/info), asked once for the whole page.

let asked = null;
export const serverInfo = () => (asked ||= fetch("/api/info").then((r) => r.json()).catch(() => { asked = null; return { export: false, local: true, publicUrl: null }; }));
