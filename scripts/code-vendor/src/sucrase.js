import { parse } from "sucrase/dist/esm/parser/index.js";
import { state } from "sucrase/dist/esm/parser/traverser/base.js";
import { TokenType as tt } from "sucrase/dist/esm/parser/tokenizer/types.js";

export { transform } from "sucrase";

// Sucrase reads JSX without matching the tags: it lets <b>…</i> through, and says only where the file ended when a
// tag is never closed. This finds the tag: {message, line} or null.
export function jsxTags(code, typescript = false) {
  try { parse(code, true, typescript, false); } catch {}
  const tokens = state?.tokens || [], open = [];
  const line = (t) => code.slice(0, t.start).split("\n").length;
  const show = (n) => (n ? `<${n}>` : "<>");
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.type === tt.jsxTagStart) {
      let k = i + 1;
      const closing = tokens[k]?.type === tt.slash;
      if (closing) k++;
      const from = k;
      while (k < tokens.length && [tt.jsxName, tt.dot, tt.colon].includes(tokens[k].type) && (k === from || tokens[k].start === tokens[k - 1].end)) k++;
      const name = k > from ? code.slice(tokens[from].start, tokens[k - 1].end) : "";
      if (!closing) open.push({ name, line: line(t) });
      else {
        const last = open.pop();
        if (!last) return { message: `</${name}> closes a tag that was never opened.`, line: line(t) };
        if (last.name !== name) return { message: `${show(last.name)} on line ${last.line} is closed by ${name ? `</${name}>` : "</>"}. Close ${show(last.name)} first.`, line: line(t) };
      }
    } else if (t.type === tt.jsxTagEnd && tokens[i - 1]?.type === tt.slash && tokens[i - 2]?.type !== tt.jsxTagStart) open.pop();
  }
  const last = open.pop();
  return last ? { message: `${show(last.name)} is never closed.`, line: last.line } : null;
}
