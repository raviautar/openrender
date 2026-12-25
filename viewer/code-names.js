// What the kinds of a code render are called, for menus and titles; the rest of them is in code-kinds.js. No dependencies.

export const KINDS = {
  html: { one: "Web page", many: "Web pages", file: "page.html", language: "html", runs: true, about: "One HTML file with its styles and scripts inside" },
  react: { one: "React component", many: "React components", file: "component.jsx", language: "jsx", runs: true, about: "One component that runs live, with Tailwind classes" },
  svg: { one: "SVG", many: "SVGs", file: "image.svg", language: "svg", picture: true, about: "A drawing you can zoom and save as PNG" },
  mermaid: { one: "Mermaid diagram", many: "Mermaid diagrams", file: "diagram.mermaid", language: "mermaid", picture: true, about: "A flowchart, sequence or other diagram, written as text" },
  part: { one: "3D part", many: "3D parts", file: "part.js", language: "javascript", solid: true, about: "A solid made from code, for printing or CAD" },
  code: { one: "Code file", many: "Code files", file: "code.txt", language: "text", about: "A file in any language, with its colours" },
};
export const KIND_ORDER = ["html", "react", "svg", "mermaid", "part", "code"];
