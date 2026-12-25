// A type of artifact in the agent's words, and the tool that reads one: "data" and "slides" are the files' names for them.
export const KIND = { data: ["dashboard", "get_dashboard"], code: ["code render", "get_code"], motion: ["animation", "get_motion"], slides: ["deck of slides", "get_deck"], design: ["design", "get_canvas"], whiteboard: ["whiteboard", "get_whiteboard"], doc: ["doc", "get_doc"], sheet: ["sheet", "get_sheet"], "design-system": ["design system", "get_design_system"] };
export const kindWords = (t) => `${t === "motion" ? "an" : "a"} ${KIND[t]?.[0] ?? t}`;
