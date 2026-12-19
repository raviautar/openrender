// The code editor of a code render: CodeMirror 6 set up once, behind a handful of functions.
import { EditorState, EditorSelection, Compartment, Annotation, Transaction } from "@codemirror/state";
import { EditorView, keymap, lineNumbers, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, drawSelection, dropCursor, rectangularSelection, crosshairCursor } from "@codemirror/view";
import { history, historyKeymap, defaultKeymap, indentWithTab, undo, redo, undoDepth, redoDepth } from "@codemirror/commands";
import { syntaxHighlighting, HighlightStyle, bracketMatching, indentOnInput, indentUnit } from "@codemirror/language";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { search, searchKeymap, highlightSelectionMatches, openSearchPanel } from "@codemirror/search";
import { presentableDiff } from "@codemirror/merge";
import { tags as t } from "@lezer/highlight";
import { LANGUAGES, languageOf } from "../../../viewer/code-langs.js";
import { SUPPORT } from "./editor-languages.js";

export { LANGUAGES, languageOf };

// Name: [light, dark]. The page's --code-<name> wins over both.
const COLOURS = {
  bg: ["#ffffff", "#161616"], fg: ["#1f2328", "#e6e6e6"], gutter: ["#8c959f", "#6e7681"],
  keyword: ["#cf222e", "#ff7b72"], string: ["#0a3069", "#a5d6ff"], comment: ["#6e7781", "#8b949e"],
  number: ["#0550ae", "#79c0ff"], function: ["#8250df", "#d2a8ff"], type: ["#953800", "#ffa657"],
  tag: ["#116329", "#7ee787"], attr: ["#0550ae", "#79c0ff"], punct: ["#57606a", "#b1bac4"],
  sel: ["#b6d7ff", "#264f78"], active: ["rgba(128,128,128,.08)", "rgba(128,128,128,.12)"],
};

function look(dark) {
  const v = (name) => `var(--code-${name}, ${COLOURS[name][dark ? 1 : 0]})`;
  const line = `color-mix(in srgb, ${v("fg")} 16%, transparent)`;
  const theme = EditorView.theme({
    "&": { color: v("fg"), backgroundColor: v("bg"), height: "100%", fontSize: "var(--code-size, 13px)" },
    "&.cm-focused": { outline: "none" },
    ".cm-scroller": { fontFamily: "var(--code-font, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace)", lineHeight: "1.55", overflow: "auto" },
    ".cm-content": { caretColor: v("fg"), padding: "10px 0" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: v("fg") },
    "& > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-content ::selection": { backgroundColor: v("sel") },
    ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: v("active") },
    ".cm-gutters": { backgroundColor: v("bg"), color: v("gutter"), border: "none" },
    ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 14px", minWidth: "34px" },
    ".cm-activeLineGutter": { color: v("fg") },
    ".cm-selectionMatch": { backgroundColor: `color-mix(in srgb, ${v("sel")} 45%, transparent)` },
    "&.cm-focused .cm-matchingBracket": { backgroundColor: `color-mix(in srgb, ${v("sel")} 60%, transparent)`, outline: `1px solid ${line}` },
    "&.cm-focused .cm-nonmatchingBracket": { backgroundColor: "transparent", color: v("keyword") },
    ".cm-searchMatch": { backgroundColor: "color-mix(in srgb, #e3b341 40%, transparent)" },
    ".cm-searchMatch-selected": { backgroundColor: "color-mix(in srgb, #e3b341 75%, transparent)" },
    ".cm-panels": { backgroundColor: v("bg"), color: v("fg") },
    ".cm-panels.cm-panels-top": { borderBottom: `1px solid ${line}` },
    ".cm-panels.cm-panels-bottom": { borderTop: `1px solid ${line}` },
    ".cm-panel.cm-search": { padding: "8px 34px 8px 10px", fontFamily: "system-ui, sans-serif", fontSize: "13px" },
    ".cm-textfield": { backgroundColor: "transparent", color: "inherit", border: `1px solid ${line}`, borderRadius: "6px", padding: "4px 8px", fontSize: "inherit" },
    ".cm-button": { background: "transparent", color: "inherit", border: `1px solid ${line}`, borderRadius: "6px", padding: "4px 8px", fontSize: "inherit" },
    ".cm-button:active": { background: v("active") },
    ".cm-panel.cm-search [name=close]": { color: "inherit", fontSize: "18px", top: "6px", right: "10px", cursor: "pointer" },
  }, { dark });
  const style = HighlightStyle.define([
    { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.self], color: v("keyword") },
    { tag: [t.string, t.special(t.string), t.regexp, t.character, t.attributeValue, t.docString, t.inserted], color: v("string") },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: v("comment"), fontStyle: "italic" },
    { tag: [t.number, t.bool, t.null, t.atom, t.literal, t.unit, t.color, t.escape, t.constant(t.name)], color: v("number") },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)), t.macroName, t.labelName], color: v("function") },
    { tag: [t.typeName, t.className, t.namespace, t.standard(t.name), t.special(t.variableName)], color: v("type") },
    { tag: [t.tagName, t.special(t.tagName)], color: v("tag") },
    { tag: [t.attributeName, t.propertyName, t.definition(t.propertyName), t.annotation, t.meta, t.processingInstruction], color: v("attr") },
    { tag: [t.punctuation, t.bracket, t.operator, t.separator, t.angleBracket], color: v("punct") },
    { tag: t.heading, color: v("keyword"), fontWeight: "600" },
    { tag: t.strong, fontWeight: "600" },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.strikethrough, textDecoration: "line-through" },
    { tag: [t.link, t.url], color: v("string"), textDecoration: "underline" },
    { tag: [t.deleted, t.invalid], color: v("keyword") },
  ]);
  return [theme, syntaxHighlighting(style)];
}

const support = (language) => {
  const l = languageOf(language);
  return l && SUPPORT[l.id] ? SUPPORT[l.id]() : [];
};

// CodeMirror counts every line break as one character, so a file's own \r\n is put back on the way out.
const breakOf = (text) => (/\r\n/.test(text) && !/(^|[^\r])\n/.test(text) ? "\r\n" : "\n");
const plain = (text) => String(text ?? "").replace(/\r\n?/g, "\n");

const External = Annotation.define();
const NARROW = 640;

export function createEditor({ parent, doc = "", language = "text", readOnly = false, dark = false, onChange, onSave, onCursor } = {}) {
  let eol = breakOf(String(doc ?? "")), narrow = null;
  const lang = new Compartment(), theme = new Compartment(), lock = new Compartment(), wrap = new Compartment();
  const locked = (on) => (on ? [EditorState.readOnly.of(true), EditorView.editable.of(false), EditorView.contentAttributes.of({ tabindex: "0" })] : []);
  const getText = () => { const s = view.state.doc.toString(); return eol === "\n" ? s : s.replace(/\n/g, eol); };
  const where = (state) => {
    const { from, to, head } = state.selection.main, line = state.doc.lineAt(head);
    return { line: line.number, col: head - line.from + 1, selected: to - from };
  };

  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: plain(doc),
      extensions: [
        lineNumbers(), highlightActiveLineGutter(), highlightSpecialChars(), history(), drawSelection(), dropCursor(),
        EditorState.allowMultipleSelections.of(true), EditorState.tabSize.of(2), indentUnit.of("  "),
        indentOnInput(), bracketMatching(), closeBrackets(), rectangularSelection(), crosshairCursor(),
        highlightActiveLine(), highlightSelectionMatches(), search({ top: true }),
        keymap.of([
          { key: "Mod-s", preventDefault: true, run: () => { onSave?.(); return true; } },
          ...closeBracketsKeymap, ...defaultKeymap, ...searchKeymap, ...historyKeymap, indentWithTab,
        ]),
        EditorView.contentAttributes.of({ "aria-label": "Code", spellcheck: "false", autocapitalize: "off", autocorrect: "off" }),
        lang.of(support(language)), theme.of(look(dark)), lock.of(locked(readOnly)), wrap.of([]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged && onChange && !u.transactions.some((tr) => tr.annotation(External))) onChange(getText());
          if (onCursor && (u.docChanged || u.selectionSet)) onCursor(where(u.state));
        }),
      ],
    }),
  });

  // Long lines wrap when the editor itself is narrow: a phone, or a pane dragged small.
  const fit = (width) => {
    if (!width || (width < NARROW) === narrow) return;
    narrow = width < NARROW;
    view.dispatch({ effects: wrap.reconfigure(narrow ? EditorView.lineWrapping : []) });
  };
  fit(view.dom.clientWidth);
  const size = typeof ResizeObserver === "function" ? new ResizeObserver((e) => fit(e[e.length - 1].contentRect.width)) : null;
  size?.observe(view.dom);

  return {
    view,
    getText,
    // Only the parts that differ are replaced, so the cursor, the scroll and the undo steps around it stay.
    // { external: true }: somebody else's change. It can't be undone here, and onChange isn't called.
    setText(text, { external = false } = {}) {
      eol = breakOf(String(text ?? ""));
      const now = view.state.doc.toString(), next = plain(text);
      if (now === next) return false;
      view.dispatch({
        changes: presentableDiff(now, next, { scanLimit: 500, timeout: 100 }).map((c) => ({ from: c.fromA, to: c.toA, insert: next.slice(c.fromB, c.toB) })),
        annotations: external ? [External.of(true), Transaction.addToHistory.of(false), Transaction.remote.of(true)] : [],
      });
      return true;
    },
    setLanguage(language) { view.dispatch({ effects: lang.reconfigure(support(language)) }); },
    setDark(on) { view.dispatch({ effects: theme.reconfigure(look(!!on)) }); },
    setReadOnly(on) { view.dispatch({ effects: lock.reconfigure(locked(!!on)) }); },
    undo: () => undo(view),
    redo: () => redo(view),
    canUndo: () => undoDepth(view.state) > 0,
    canRedo: () => redoDepth(view.state) > 0,
    focus: () => view.focus(),
    openSearch: () => openSearchPanel(view),
    goTo(line, col = 1) {
      const l = view.state.doc.line(Math.max(1, Math.min(Math.trunc(line) || 1, view.state.doc.lines)));
      const at = l.from + Math.max(0, Math.min((Math.trunc(col) || 1) - 1, l.length));
      view.dispatch({ selection: EditorSelection.cursor(at), effects: EditorView.scrollIntoView(at, { y: "center" }) });
      view.focus();
    },
    destroy() { size?.disconnect(); view.destroy(); },
  };
}
