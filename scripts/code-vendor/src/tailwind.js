// Tailwind v3's own engine over the page's DOM: the classes in the document in, one <style> out.
// Only Tailwind's internals that turn class names into rules are used; its file watching, content
// scanning and PostCSS plugin stay out.
import postcss from "postcss";
import resolveConfigModule from "tailwindcss/lib/public/resolve-config";
import { createContext } from "tailwindcss/lib/lib/setupContextUtils";
import { generateRules } from "tailwindcss/lib/lib/generateRules";
import { NOT_ON_DEMAND } from "tailwindcss/lib/lib/sharedState";
import evaluateModule from "tailwindcss/lib/lib/evaluateTailwindFunctions";
import defaultsModule from "tailwindcss/lib/lib/resolveDefaultsAtRules";
import duplicatesModule from "tailwindcss/lib/lib/collapseDuplicateDeclarations";
import animate from "tailwindcss-animate";
import { theme, variables } from "./shadcn-theme.js";

// Tailwind's files are CommonJS with a `default`; from an ES module the import is the whole exports object.
const own = (m) => m.default ?? m;
const resolveConfig = own(resolveConfigModule), evaluateFunctions = own(evaluateModule);
const resolveDefaults = own(defaultsModule), collapseDuplicates = own(duplicatesModule);

const baseConfig = (preflight) => ({
  content: [],
  darkMode: ["class"],
  theme,
  plugins: [animate, ({ addBase }) => addBase(variables)],
  ...(preflight ? {} : { corePlugins: { preflight: false } }),
});

// An engine: add(classes) makes the rules of the ones it hasn't seen and says whether any came out,
// css() is the whole sheet in Tailwind's order.
function engine({ preflight = true, config } = {}) {
  const resolved = config ? resolveConfig(config, baseConfig(preflight)) : resolveConfig(baseConfig(preflight));
  const context = createContext(resolved);
  const seen = new Set();
  const text = new Map(); // rule -> its css, made once (an entry is made anew when Tailwind sorts its variants)

  const finish = (nodes) => {
    const root = postcss.root({ nodes: nodes.map((n) => n.clone()) });
    evaluateFunctions(context)(root);
    resolveDefaults(context)(root);
    collapseDuplicates(context)(root);
    root.walkComments((c) => { if (!c.text.startsWith("!")) c.remove(); });
    root.walkRules((r) => { if (!r.nodes.length) r.remove(); });
    return root.nodes.length ? root.toString() : "";
  };

  generateRules(new Set([NOT_ON_DEMAND]), context);
  const entries = context.offsets.sort([...context.ruleCache]);
  const base = [
    finish(entries.filter(([s]) => s.layer === "defaults").map(([, n]) => n)),
    ...entries.filter(([s]) => s.layer !== "defaults").map(([, n]) => finish([n])),
  ].join("\n");
  const isBase = new Set(entries);

  const add = (classes) => {
    const before = context.ruleCache.size;
    for (const c of classes) {
      if (!c || seen.has(c)) continue;
      seen.add(c);
      // One odd class name must not cost the page the rest of its styles.
      try { for (const e of generateRules(new Set([c]), context)) if (!text.has(e[1])) text.set(e[1], finish([e[1]])); }
      catch { /* not a Tailwind class */ }
    }
    return context.ruleCache.size !== before;
  };
  // A rule on a class only comes out once the class is used; the dark colours should be there to switch to.
  add(["dark", ...(resolved.safelist || []).filter((s) => typeof s === "string")]);

  const css = () => {
    const out = [base];
    for (const e of context.offsets.sort([...context.ruleCache].filter((e) => !isBase.has(e)))) {
      const t = text.get(e[1]);
      if (t) out.push(t);
    }
    return out.join("\n") + "\n";
  };
  return { add, css };
}

const split = (s) => (s ? s.split(/\s+/) : []);

function classesUnder(node, into) {
  if (node.nodeType !== 1 && node.nodeType !== 9) return into;
  const own = node.getAttribute?.("class");
  if (own) for (const c of split(own)) into.add(c);
  for (const el of node.querySelectorAll("[class]")) for (const c of split(el.getAttribute("class"))) into.add(c);
  return into;
}

let running = null;

// Style the page and keep it styled. Returns { style, stop() }. A second call starts over.
function start(options = {}) {
  running?.stop();
  const tw = engine(options);
  const style = document.createElement("style");
  style.setAttribute("data-tailwind", "");
  tw.add(classesUnder(document, new Set()));
  style.textContent = tw.css();
  // First in the head, so the page's own styles win over it where they're as specific.
  const head = document.head || document.documentElement;
  head.insertBefore(style, head.firstChild);

  // An observer's callback is a microtask: the styles are in before the browser paints the change.
  const observer = new MutationObserver((records) => {
    const found = new Set();
    for (const r of records) {
      if (r.type === "attributes") for (const c of split(r.target.getAttribute("class"))) found.add(c);
      else for (const n of r.addedNodes) if (n !== style) classesUnder(n, found);
    }
    if (found.size && tw.add(found)) style.textContent = tw.css();
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["class"] });
  return (running = { style, stop() { observer.disconnect(); style.remove(); running = null; } });
}

// The sheet for a list of classes, without a page.
function compile(classes, options = {}) {
  const tw = engine(options);
  tw.add(Array.isArray(classes) ? classes : split(classes));
  return tw.css();
}

window.__orTailwind = { start, compile, version: __TAILWIND_VERSION__ };
