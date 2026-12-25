// The kinds of a code render, shared by the server, the page and the home: what each is called, its file, what a new
// one starts with, and how a kind is told from a name or from the text itself. No dependencies.
//
//   html      a single web page, self-contained          page.html
//   react     one component, the default export          component.jsx (or .tsx)
//   svg       a picture                                   image.svg
//   mermaid   a diagram in Mermaid's language             diagram.mermaid
//   part      a 3D part, a solid made from code           part.js
//   code      a file in any language, shown as code       code.<ext>

import { languageOf } from "./code-langs.js";

export const KINDS = {
  html: { one: "Web page", many: "Web pages", file: "page.html", language: "html", runs: true, about: "One HTML file with its styles and scripts inside" },
  react: { one: "React component", many: "React components", file: "component.jsx", language: "jsx", runs: true, about: "One component that runs live, with Tailwind classes" },
  svg: { one: "SVG", many: "SVGs", file: "image.svg", language: "svg", picture: true, about: "A drawing you can zoom and save as PNG" },
  mermaid: { one: "Mermaid diagram", many: "Mermaid diagrams", file: "diagram.mermaid", language: "mermaid", picture: true, about: "A flowchart, sequence or other diagram, written as text" },
  part: { one: "3D part", many: "3D parts", file: "part.js", language: "javascript", solid: true, about: "A solid made from code: turn it, measure it, change its sizes, take it out for printing or CAD" },
  code: { one: "Code file", many: "Code files", file: "code.txt", language: "text", about: "A file in any language, with its colours" },
};
export const KIND_ORDER = ["html", "react", "svg", "mermaid", "part", "code"];
export const MAX_TEXT = 23 * 1024 * 1024;       // as Claude's custom artifacts: 23 MiB

// Other names a kind is asked for by, Claude's own artifact types among them.
const ALIAS = {
  html: "html", page: "html", webpage: "html", "web page": "html", "web-page": "html", website: "html", "text/html": "html",
  react: "react", jsx: "react", tsx: "react", component: "react", "react component": "react", "react-component": "react", "application/vnd.ant.react": "react",
  svg: "svg", "image/svg+xml": "svg",
  mermaid: "mermaid", diagram: "mermaid", "mermaid diagram": "mermaid", "application/vnd.ant.mermaid": "mermaid",
  part: "part", "3d": "part", "3d part": "part", "3d-part": "part", "3d model": "part", cad: "part", solid: "part", replicad: "part",
  code: "code", snippet: "code", "code file": "code", "code-file": "code", "application/vnd.ant.code": "code",
};
export const kindOf = (name) => (typeof name === "string" && Object.hasOwn(ALIAS, name.trim().toLowerCase()) ? ALIAS[name.trim().toLowerCase()] : null);

// The file a render of this kind is kept in, and downloaded as.
export function extOf(kind, language) {
  if (kind === "react") return language === "tsx" || language === "typescript" ? "tsx" : "jsx";
  if (kind !== "code") return KINDS[kind].file.split(".").pop();
  return languageOf(language)?.ext?.[0] || "txt";
}
export function fileOf(kind, language) {
  const base = KINDS[kind].file.split(".")[0];
  return `${base}.${extOf(kind, language)}`;
}

// The language a kind is coloured as in the editor.
export function editorLanguage(kind, language) {
  if (kind === "react") return language === "tsx" || language === "typescript" ? "tsx" : "jsx";
  if (kind === "svg") return languageOf("svg") ? "svg" : "xml";
  if (kind === "part") return "javascript";
  return kind === "code" ? languageOf(language)?.id || "text" : kind;
}

// What a new one holds, so its preview is something. A render still holding it was never written.
export const STARTER = {
  html: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>New page</title>
<style>
  /* A neutral start: choose this page's own colours, fonts and sizes here. */
  :root { --ink: #1d1d1b; --muted: #55534e; --paper: #faf9f6; --font: system-ui, sans-serif; }
  body { margin: 0; font: 18px/1.55 var(--font); color: var(--ink); background: var(--paper); }
  main { max-width: 68ch; padding: 12vh 6vw; }
  main p { color: var(--muted); }
</style>
</head>
<body>
  <main><p>A new page. Write it in Code, or ask your agent.</p></main>
</body>
</html>
`,
  react: `export default function App() {
  return (
    <main className="min-h-screen px-[6vw] py-[12vh] bg-stone-50 text-stone-900">
      <p className="max-w-prose text-lg text-stone-600">A new component. Write it in Code, or ask your agent.</p>
    </main>
  );
}
`,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 160" width="240" height="160">
  <rect x="20" y="20" width="200" height="120" rx="16" fill="#e2eaff" stroke="#3d6df2" stroke-width="2"/>
</svg>
`,
  mermaid: `flowchart LR
  A[Start] --> B[Finish]
`,
  part: `import { drawRoundedRectangle } from "replicad";

// Sizes in millimetres; each of these can be changed beside the part.
export const params = {
  width: { value: 60, min: 20, max: 200 },
  depth: { value: 40, min: 20, max: 200 },
  height: { value: 20, min: 5, max: 100 },
};

export default function part({ width, depth, height }) {
  return drawRoundedRectangle(width, depth, 4).sketchOnPlane().extrude(height);
}
`,
  code: "",
};

// The kind a piece of text most likely is, for text that comes without one (a paste, a file); language for code.
export function guessKind(text, name = "") {
  const ext = /\.([A-Za-z0-9]+)$/.exec(name || "")?.[1]?.toLowerCase();
  if (ext === "html" || ext === "htm") return { kind: "html", language: "html" };
  if (ext === "jsx" || ext === "tsx") return { kind: "react", language: ext };
  if (ext === "svg") return { kind: "svg", language: "svg" };
  if (ext === "mermaid" || ext === "mmd") return { kind: "mermaid", language: "mermaid" };
  if (ext) { const l = languageOf(ext); if (l) return { kind: "code", language: l.id }; }
  const t = String(text || "").replace(/^\uFEFF/, "").trimStart();
  if (/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)?(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(t)) return { kind: "svg", language: "svg" };
  if (/^<!doctype html|^<html[\s>]/i.test(t)) return { kind: "html", language: "html" };
  if (/^(---\n[\s\S]*?\n---\s*)?(%%.*\n\s*)*(flowchart|graph|sequenceDiagram|classDiagram|stateDiagram(-v2)?|erDiagram|journey|gantt|pie|quadrantChart|requirementDiagram|gitGraph|mindmap|timeline|sankey-beta|xychart-beta|block-beta|packet-beta|kanban|architecture-beta|C4\w+)\b/.test(t)) return { kind: "mermaid", language: "mermaid" };
  if (/\bfrom\s+["']replicad["']/.test(t)) return { kind: "part", language: "javascript" };
  if (/\bexport\s+default\b/.test(t) && /<[A-Za-z][\w.]*[\s/>]/.test(t) && /\b(className=|from\s+["']react["']|return\s*\()/.test(t)) return { kind: "react", language: "jsx" };
  return { kind: "code", language: "text" };
}
