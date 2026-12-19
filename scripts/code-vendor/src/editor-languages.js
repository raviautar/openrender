// What highlights each language of viewer/code-langs.js. Text has nothing. The full parsers are for the
// languages people write most here; C++, Java, Go and Rust use the small modes, whose full parsers add 300 KB.
import { StreamLanguage } from "@codemirror/language";
import { javascript } from "@codemirror/lang-javascript";
import { html } from "@codemirror/lang-html";
import { css } from "@codemirror/lang-css";
import { sass } from "@codemirror/lang-sass";
import { less } from "@codemirror/lang-less";
import { json } from "@codemirror/lang-json";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { python } from "@codemirror/lang-python";
import { php } from "@codemirror/lang-php";
import { sql } from "@codemirror/lang-sql";
import { c, cpp, java, csharp, kotlin, scala, dart, objectiveC } from "@codemirror/legacy-modes/mode/clike";
import { go } from "@codemirror/legacy-modes/mode/go";
import { rust } from "@codemirror/legacy-modes/mode/rust";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { powerShell } from "@codemirror/legacy-modes/mode/powershell";
import { dockerFile } from "@codemirror/legacy-modes/mode/dockerfile";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { perl } from "@codemirror/legacy-modes/mode/perl";
import { r } from "@codemirror/legacy-modes/mode/r";
import { haskell } from "@codemirror/legacy-modes/mode/haskell";
import { clojure } from "@codemirror/legacy-modes/mode/clojure";
import { scheme } from "@codemirror/legacy-modes/mode/scheme";
import { commonLisp } from "@codemirror/legacy-modes/mode/commonlisp";
import { diff } from "@codemirror/legacy-modes/mode/diff";
import { nginx } from "@codemirror/legacy-modes/mode/nginx";
import { properties } from "@codemirror/legacy-modes/mode/properties";
import { toml } from "@codemirror/legacy-modes/mode/toml";
import { stex } from "@codemirror/legacy-modes/mode/stex";
import { octave } from "@codemirror/legacy-modes/mode/octave";
import { julia } from "@codemirror/legacy-modes/mode/julia";
import { erlang } from "@codemirror/legacy-modes/mode/erlang";
import { fortran } from "@codemirror/legacy-modes/mode/fortran";
import { groovy } from "@codemirror/legacy-modes/mode/groovy";
import { protobuf } from "@codemirror/legacy-modes/mode/protobuf";
import { cmake } from "@codemirror/legacy-modes/mode/cmake";
import { verilog } from "@codemirror/legacy-modes/mode/verilog";
import { vhdl } from "@codemirror/legacy-modes/mode/vhdl";
import { pascal } from "@codemirror/legacy-modes/mode/pascal";
import { fSharp, oCaml } from "@codemirror/legacy-modes/mode/mllike";
import { coffeeScript } from "@codemirror/legacy-modes/mode/coffeescript";
import { vb } from "@codemirror/legacy-modes/mode/vb";
import { gas } from "@codemirror/legacy-modes/mode/gas";
import { mermaid, elixir, graphql, hcl, makefile } from "./editor-modes.js";

const made = new Map();
// A mode's language is made once: StreamLanguage.define registers a new one each time.
const mode = (m) => () => {
  if (!made.has(m)) made.set(m, StreamLanguage.define(m));
  return made.get(m);
};

export const SUPPORT = {
  text: () => [],
  javascript: () => javascript({ jsx: true }),
  typescript: () => javascript({ typescript: true }),
  jsx: () => javascript({ jsx: true }),
  tsx: () => javascript({ jsx: true, typescript: true }),
  html: () => html(),
  vue: () => html({ selfClosingTags: true }),
  svelte: () => html({ selfClosingTags: true }),
  css: () => css(),
  scss: () => sass(),
  sass: () => sass({ indented: true }),
  less: () => less(),
  svg: () => xml(),
  xml: () => xml(),
  json: () => json(),
  markdown: () => markdown({ base: markdownLanguage }),
  yaml: () => yaml(),
  python: () => python(),
  php: () => php(),
  sql: () => sql(),
  c: mode(c), cpp: mode(cpp), java: mode(java), go: mode(go), rust: mode(rust), elixir: mode(elixir),
  csharp: mode(csharp), kotlin: mode(kotlin), scala: mode(scala), dart: mode(dart), "objective-c": mode(objectiveC),
  ruby: mode(ruby), swift: mode(swift), shell: mode(shell), powershell: mode(powerShell), dockerfile: mode(dockerFile),
  lua: mode(lua), perl: mode(perl), r: mode(r), haskell: mode(haskell), clojure: mode(clojure), scheme: mode(scheme),
  commonlisp: mode(commonLisp), diff: mode(diff), nginx: mode(nginx), ini: mode(properties), toml: mode(toml), latex: mode(stex),
  matlab: mode(octave), julia: mode(julia), erlang: mode(erlang), fortran: mode(fortran), groovy: mode(groovy),
  protobuf: mode(protobuf), cmake: mode(cmake), verilog: mode(verilog), vhdl: mode(vhdl), pascal: mode(pascal),
  fsharp: mode(fSharp), ocaml: mode(oCaml), coffeescript: mode(coffeeScript), vb: mode(vb), assembly: mode(gas),
  mermaid: mode(mermaid), graphql: mode(graphql), hcl: mode(hcl), makefile: mode(makefile),
};
