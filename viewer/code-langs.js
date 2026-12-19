// The languages a code file can be in: the one list the server, the pages and the editor share.
// Plain data and one lookup, so it runs in Node and in the browser alike.
// `ext` is without the dot and the first one is what a new file gets; `files` are whole file names.
// An extension belongs to one language only (test/code-vendor.test.mjs checks).

const L = (id, name, ext, more = {}) => ({ id, name, ext, mime: "text/plain", aliases: [], ...more });

export const LANGUAGES = [
  L("text", "Plain text", ["txt", "text", "log"], { aliases: ["plain", "plaintext", "none"] }),
  L("javascript", "JavaScript", ["js", "mjs", "cjs"], { mime: "text/javascript", aliases: ["node", "ecmascript"] }),
  L("typescript", "TypeScript", ["ts", "mts", "cts"], { mime: "text/typescript" }),
  L("jsx", "JavaScript (React)", ["jsx"], { mime: "text/jsx", aliases: ["react", "javascriptreact"] }),
  L("tsx", "TypeScript (React)", ["tsx"], { mime: "text/tsx", aliases: ["typescriptreact"] }),
  L("html", "HTML", ["html", "htm", "xhtml"], { mime: "text/html" }),
  L("css", "CSS", ["css"], { mime: "text/css" }),
  L("scss", "SCSS", ["scss"], { mime: "text/x-scss" }),
  L("sass", "Sass", ["sass"], { mime: "text/x-sass" }),
  L("less", "Less", ["less"], { mime: "text/x-less" }),
  L("svg", "SVG", ["svg"], { mime: "image/svg+xml" }),
  L("mermaid", "Mermaid", ["mermaid", "mmd"], { mime: "text/vnd.mermaid" }),
  L("json", "JSON", ["json", "jsonc", "json5", "ipynb", "webmanifest", "geojson"], { mime: "application/json" }),
  L("markdown", "Markdown", ["md", "markdown", "mdx"], { mime: "text/markdown" }),
  L("xml", "XML", ["xml", "xsd", "xsl", "xslt", "plist", "rss", "atom"], { mime: "application/xml" }),
  L("yaml", "YAML", ["yaml", "yml"], { mime: "text/yaml" }),
  L("toml", "TOML", ["toml"], { mime: "application/toml" }),
  L("ini", "INI", ["ini", "properties", "cfg", "conf", "env", "editorconfig"], { files: [".env", ".gitconfig", ".npmrc"], aliases: ["dotenv"] }),
  L("vue", "Vue", ["vue"]),
  L("svelte", "Svelte", ["svelte"]),
  L("python", "Python", ["py", "pyw", "pyi"], { mime: "text/x-python", aliases: ["python3"] }),
  L("java", "Java", ["java"], { mime: "text/x-java" }),
  L("kotlin", "Kotlin", ["kt", "kts"], { mime: "text/x-kotlin" }),
  L("scala", "Scala", ["scala", "sc"], { mime: "text/x-scala" }),
  L("groovy", "Groovy", ["groovy", "gradle"], { files: ["Jenkinsfile"] }),
  L("c", "C", ["c", "h"], { mime: "text/x-c" }),
  L("cpp", "C++", ["cpp", "cc", "cxx", "hpp", "hh", "hxx", "ino"], { mime: "text/x-c++", aliases: ["c++", "cplusplus", "arduino"] }),
  L("csharp", "C#", ["cs", "csx"], { mime: "text/x-csharp", aliases: ["c#"] }),
  L("objective-c", "Objective-C", ["m", "mm"], { aliases: ["objectivec", "objc", "obj-c"] }),
  L("go", "Go", ["go"], { mime: "text/x-go", aliases: ["golang"] }),
  L("rust", "Rust", ["rs"], { mime: "text/x-rust" }),
  L("swift", "Swift", ["swift"], { mime: "text/x-swift" }),
  L("dart", "Dart", ["dart"]),
  L("php", "PHP", ["php", "phtml"], { mime: "application/x-httpd-php" }),
  L("ruby", "Ruby", ["rb", "rake", "gemspec"], { mime: "text/x-ruby", files: ["Gemfile", "Rakefile"] }),
  L("perl", "Perl", ["pl", "pm"], { mime: "text/x-perl" }),
  L("lua", "Lua", ["lua"], { mime: "text/x-lua" }),
  L("r", "R", ["r"], { mime: "text/x-r", aliases: ["rlang"] }),
  L("julia", "Julia", ["jl"]),
  L("matlab", "MATLAB", ["matlab", "octave"], { aliases: ["oct"] }),
  L("sql", "SQL", ["sql", "ddl", "dml"], { mime: "application/sql", aliases: ["postgres", "postgresql", "mysql", "sqlite", "plsql"] }),
  L("shell", "Shell", ["sh", "bash", "zsh", "ksh"], { mime: "application/x-sh", files: [".bashrc", ".zshrc", ".profile"], aliases: ["shellscript", "console"] }),
  L("powershell", "PowerShell", ["ps1", "psm1", "psd1"], { aliases: ["pwsh"] }),
  L("dockerfile", "Dockerfile", ["dockerfile"], { files: ["Dockerfile", "Containerfile"], aliases: ["docker"] }),
  L("makefile", "Makefile", ["mk", "mak"], { files: ["Makefile", "GNUmakefile"], aliases: ["make"] }),
  L("cmake", "CMake", ["cmake"], { files: ["CMakeLists.txt"] }),
  L("nginx", "Nginx", ["nginx"], { files: ["nginx.conf"] }),
  L("hcl", "Terraform (HCL)", ["tf", "tfvars", "hcl"], { aliases: ["terraform"] }),
  L("graphql", "GraphQL", ["graphql", "gql", "graphqls"], { mime: "application/graphql" }),
  L("protobuf", "Protocol Buffers", ["proto"], { aliases: ["protocol-buffers"] }),
  L("diff", "Diff", ["diff", "patch"], { mime: "text/x-diff" }),
  L("elixir", "Elixir", ["ex", "exs"]),
  L("erlang", "Erlang", ["erl", "hrl"]),
  L("haskell", "Haskell", ["hs"], { mime: "text/x-haskell" }),
  L("ocaml", "OCaml", ["ml", "mli"]),
  L("fsharp", "F#", ["fs", "fsx", "fsi"], { aliases: ["f#"] }),
  L("clojure", "Clojure", ["clj", "cljs", "cljc", "edn"]),
  L("scheme", "Scheme", ["scm", "ss", "rkt"], { aliases: ["racket"] }),
  L("commonlisp", "Common Lisp", ["lisp", "lsp", "cl", "el"], { aliases: ["lisp", "elisp", "common-lisp"] }),
  L("coffeescript", "CoffeeScript", ["coffee"]),
  L("fortran", "Fortran", ["f90", "f", "for", "f77", "f95", "f03"]),
  L("pascal", "Pascal", ["pas", "pp"], { aliases: ["delphi"] }),
  L("vb", "Visual Basic", ["vb", "bas", "vbs"], { aliases: ["visualbasic", "visual-basic", "vbnet", "vbscript"] }),
  L("verilog", "Verilog", ["v", "vh", "sv", "svh"], { aliases: ["systemverilog"] }),
  L("vhdl", "VHDL", ["vhd", "vhdl"]),
  L("assembly", "Assembly", ["asm", "s"], { aliases: ["nasm", "gas", "x86asm"] }),
  L("latex", "LaTeX", ["tex", "sty", "cls", "bib", "ltx"], { mime: "application/x-tex", aliases: ["stex"] }),
];

const byKey = new Map(), byExt = new Map(), byFile = new Map();
for (const l of LANGUAGES) {
  for (const k of [l.id, l.name.toLowerCase(), ...l.aliases]) if (!byKey.has(k)) byKey.set(k, l);
  for (const e of l.ext) if (!byExt.has(e)) byExt.set(e, l);
  for (const f of l.files || []) byFile.set(f.toLowerCase(), l);
}

// The language of an id ("python"), a name or alias ("C++", "golang"), an extension ("py", ".py")
// or a file name or path ("src/app.tsx", "Dockerfile"), else null.
export function languageOf(nameOrExt) {
  const s = String(nameOrExt ?? "").trim().toLowerCase();
  if (!s) return null;
  const file = s.split(/[\\/]/).pop();
  if (byFile.has(file)) return byFile.get(file);
  if (byKey.has(s)) return byKey.get(s);
  if (byExt.has(s)) return byExt.get(s);
  // Dockerfile.dev, nginx.conf.example: the first part names it when the last one doesn't.
  const dot = file.lastIndexOf(".");
  if (dot < 0) return null;
  return byExt.get(file.slice(dot + 1)) || byFile.get(file.slice(0, dot)) || null;
}
