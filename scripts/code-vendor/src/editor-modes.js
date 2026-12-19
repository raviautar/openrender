// Small highlighters for languages CodeMirror has no permissive package for.
import { simpleMode } from "@codemirror/legacy-modes/mode/simple-mode";
import { tags as t } from "@lezer/highlight";

// simpleMode reads a dot in a token name as two tokens, so the ones with a modifier get names of their own.
const tokenTable = { fn: t.function(t.variableName), special: t.special(t.variableName), sigil: t.special(t.string) };
const mode = (states) => ({ ...simpleMode(states), tokenTable });

const words = (s, flags = "") => new RegExp(`(?:${s.trim().split(/\s+/).join("|")})\\b`, flags);
const comments = (line, block) => ({ commentTokens: { line, ...(block ? { block: { open: block[0], close: block[1] } } : {}) } });

export const mermaid = mode({
  start: [
    { regex: /%%\{.*?\}%%/, token: "meta" },
    { regex: /%%.*/, token: "comment" },
    { regex: /---\s*$/, sol: true, token: "meta" },
    { regex: /"[^"]*"?/, token: "string" },
    { regex: /\|[^|]*\|/, token: "string" },
    { regex: /#[0-9a-fA-F]{3,8}\b/, token: "number" },
    { regex: /(?:stateDiagram-v2|xychart-beta|block-beta|sankey-beta|packet-beta|radar-beta|architecture-beta|treemap-beta|flowchart-elk)\b/, token: "keyword" },
    { regex: words("flowchart graph sequenceDiagram classDiagram stateDiagram erDiagram gantt pie journey gitGraph mindmap timeline quadrantChart requirementDiagram xychart sankey packet radar architecture treemap kanban block C4Context C4Container C4Component C4Dynamic C4Deployment zenuml"), token: "keyword" },
    { regex: words("subgraph end participant actor as activate deactivate loop alt else opt par and critical break rect note over of box autonumber create destroy state direction class classDef style linkStyle click namespace section title dateFormat axisFormat tickInterval excludes includes todayMarker commit branch checkout merge cherry-pick x-axis y-axis bar line service group junction columns accTitle accDescr showData"), token: "atom" },
    { regex: words("TB TD BT RL LR"), token: "typeName" },
    { regex: /(?:<\|?|[ox*])?(?:-{2,}|={2,}|-\.+-|~{3,}|\.{2,})(?:\|?>{1,2}|[ox)*](?![\w]))?/, token: "operator" },
    { regex: /-?>>?\+?|-\)|:::?|&/, token: "operator" },
    { regex: /\d+(?:\.\d+)?%?/, token: "number" },
    { regex: /[[\](){}]+/, token: "bracket" },
    { regex: /[\w$-]*[\w$]/, token: "variableName" },
  ],
  languageData: { name: "mermaid", ...comments("%%") },
});

export const graphql = mode({
  start: [
    { regex: /#.*/, token: "comment" },
    { regex: /"""/, token: "string", next: "block" },
    { regex: /"(?:[^\\"]|\\.)*"?/, token: "string" },
    { regex: words("query mutation subscription fragment on schema scalar type interface union enum input directive extend implements repeatable"), token: "keyword" },
    { regex: words("true false null"), token: "atom" },
    { regex: /\$\w+/, token: "special" },
    { regex: /@\w+/, token: "meta" },
    { regex: /-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?/, token: "number" },
    { regex: /[A-Z]\w*/, token: "typeName" },
    { regex: /[a-z_]\w*(?=\s*:)/, token: "propertyName" },
    { regex: /[!=|&]|\.{3}/, token: "operator" },
    { regex: /[{[(]/, token: "bracket", indent: true },
    { regex: /[}\])]/, token: "bracket", dedent: true },
    { regex: /\w+/, token: "variableName" },
  ],
  block: [{ regex: /.*?"""/, token: "string", next: "start" }, { regex: /.*/, token: "string" }],
  languageData: { name: "graphql", ...comments("#") },
});

export const hcl = mode({
  start: [
    { regex: /(?:#|\/\/).*/, token: "comment" },
    { regex: /\/\*/, token: "comment", next: "comment" },
    { regex: /"(?:[^\\"]|\\.)*"?/, token: "string" },
    { regex: /(resource|data|variable|output|module|provider|terraform|locals|backend|moved|import|check|dynamic|lifecycle|provisioner|connection)(?=\s*["{])/, token: "keyword" },
    { regex: words("for in if else endif endfor"), token: "keyword" },
    { regex: words("true false null"), token: "atom" },
    { regex: words("string number bool list map set object tuple any"), token: "typeName" },
    { regex: /\d+(?:\.\d+)?/, token: "number" },
    { regex: /[\w-]+(?=\s*=[^=>])/, token: "propertyName" },
    { regex: /[\w-]+(?=\()/, token: "fn" },
    { regex: /[{[(]/, token: "bracket", indent: true },
    { regex: /[}\])]/, token: "bracket", dedent: true },
    { regex: /=>|[=!<>]=?|&&|\|\||[-+*/%?:]/, token: "operator" },
    { regex: /[\w-]+/, token: "variableName" },
  ],
  comment: [{ regex: /.*?\*\//, token: "comment", next: "start" }, { regex: /.*/, token: "comment" }],
  languageData: { name: "hcl", ...comments("#", ["/*", "*/"]) },
});

export const makefile = mode({
  start: [
    { regex: /#.*/, token: "comment" },
    { regex: /(?:-?include|ifeq|ifneq|ifdef|ifndef|else|endif|define|endef|export|unexport|override|vpath)\b/, sol: true, token: "keyword" },
    { regex: /\.[A-Z_]+(?=\s*:)/, sol: true, token: "meta" },
    { regex: /[\w./%-]+(?=\s*(?:[:?+]|::)?=)/, sol: true, token: "propertyName" },
    { regex: /[^\s:=#$]+(?=[^=]*:(?!=))/, sol: true, token: "fn" },
    { regex: /\$[@<^+?*%]/, token: "special" },
    { regex: /\$[({][^)}]*[)}]?/, token: "special" },
    { regex: /"(?:[^\\"]|\\.)*"?|'[^']*'?/, token: "string" },
    { regex: /[:?+]?=|::?/, token: "operator" },
    { regex: /[^\s#$"':=]+/, token: null },
  ],
  languageData: { name: "makefile", indentUnit: 4, ...comments("#") },
});

export const elixir = mode({
  start: [
    { regex: /#.*/, token: "comment" },
    { regex: /(?:~[a-zA-Z])?"""/, token: "string", next: "heredoc" },
    { regex: /~[a-zA-Z](?:\([^)]*\)?|\[[^\]]*\]?|\{[^}]*\}?|\/(?:[^\\/]|\\.)*\/?|"(?:[^\\"]|\\.)*"?|\|[^|]*\|?|<[^>]*>?)[a-z]*/, token: "sigil" },
    { regex: /"(?:[^\\"]|\\.)*"?/, token: "string" },
    { regex: /'(?:[^\\']|\\.)*'?/, token: "string" },
    { regex: /@[a-z_]\w*/, token: "meta" },
    { regex: /:(?:[a-zA-Z_]\w*[?!]?|"[^"]*")/, token: "atom" },
    { regex: /[a-z_]\w*[?!]?:(?=\s)/, token: "propertyName" },
    { regex: /(def|defp|defmacro|defmacrop|defguard|defguardp|defdelegate)(\s+)([a-z_]\w*[?!]?)/, token: ["keyword", null, "fn"] },
    { regex: words("do fn case cond if unless receive try with for quote"), token: "keyword" },
    { regex: words("defmodule defstruct defexception defprotocol defimpl defoverridable end else rescue catch after when and or not in import alias require use raise reraise throw unquote unquote_splicing super"), token: "keyword" },
    { regex: words("true false nil __MODULE__ __DIR__ __ENV__ __CALLER__"), token: "atom" },
    { regex: /[A-Z]\w*(?:\.[A-Z]\w*)*/, token: "typeName" },
    { regex: /0x[0-9a-fA-F_]+|0b[01_]+|0o[0-7_]+|\d[\d_]*(?:\.\d[\d_]*)?(?:[eE][+-]?\d+)?/, token: "number" },
    { regex: /\|>|<>|->|<-|=>|::|\+\+|--|&&|\|\||[=!<>]=?=?|[-+*/|&^.\\%]/, token: "operator" },
    { regex: /[a-z_]\w*[?!]?(?=\()/, token: "fn" },
    { regex: /[[\](){}]/, token: "bracket" },
    { regex: /\w+[?!]?/, token: "variableName" },
  ],
  heredoc: [{ regex: /.*?"""/, token: "string", next: "start" }, { regex: /.*/, token: "string" }],
  languageData: { name: "elixir", ...comments("#") },
});
