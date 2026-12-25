// A code render that draws nothing is not ok: a chart without a height, a field its rows don't have, a drawing made
// before it was on the page, a chart kind we lack, a component that returns nothing. check_code says so in a line that
// names what to change, and look_at under "To put right". Plotly's 3D charts and maps draw; @apply in a React render's
// <style> gives its classes, and in a page's plain <style> it is said with its line. A render that does draw stays ok.
// Needs Chrome (skipped without it).
import { test } from "node:test";
import assert from "node:assert/strict";
import { startServer } from "./helpers.mjs";
import { findBrowser } from "../lib/thumbs.mjs";
import { makeTools, ToolError } from "../mcp/tools.mjs";

const skip = !findBrowser() ? "no Chrome here" : false;
const ROWS = `[{ week: "W1", cups: 12 }, { week: "W2", cups: 19 }, { week: "W3", cups: 15 }]`;
const CASES = [
  { n: "no height", ok: false, says: /has no height/, code: `import { ResponsiveContainer, BarChart, Bar, XAxis } from "recharts";
export default function App() { return <div><h1>Cups</h1><ResponsiveContainer width="100%" height="100%"><BarChart data={${ROWS}}><XAxis dataKey="week" /><Bar dataKey="cups" /></BarChart></ResponsiveContainer></div>; }` },
  { n: "wrong field", ok: false, says: /dataKey “Cups” isn't a field of its rows, which have week, cups/, code: `import { BarChart, Bar, XAxis } from "recharts";
export default function App() { return <div><h1>Cups</h1><BarChart width={500} height={260} data={${ROWS}}><XAxis dataKey="week" /><Bar dataKey="Cups" /></BarChart></div>; }` },
  { n: "data later", ok: true, code: `import { useEffect, useState } from "react";
import { BarChart, Bar, XAxis } from "recharts";
export default function App() { const [d, setD] = useState([]); useEffect(() => { setTimeout(() => setD(${ROWS}), 800); }, []);
  return <div><h1>Cups</h1><BarChart width={500} height={260} data={d}><XAxis dataKey="week" /><Bar dataKey="cups" /></BarChart></div>; }` },
  { n: "plotly 3d", ok: true, code: `import Plot from "react-plotly.js";
export default function App() { return <Plot data={[{ type: "scatter3d", mode: "markers", x: [1, 2, 3], y: [3, 1, 2], z: [2, 3, 1] }]} layout={{ width: 500, height: 400 }} />; }` },
  { n: "plotly map", ok: true, code: `import Plot from "react-plotly.js";
export default function App() { return <Plot data={[{ type: "choropleth", locationmode: "country names", locations: ["France", "Spain"], z: [3, 5] }]} layout={{ width: 600, height: 400, geo: { scope: "europe" } }} />; }` },
  { n: "plotly, all of it in one render", ok: true, code: `import Plot from "react-plotly.js";
const D = [[{ type: "surface", z: [[1, 2, 3], [2, 4, 2], [3, 2, 1]] }], [{ type: "scattergeo", lon: [4, 10], lat: [52, 58] }], [{ type: "indicator", mode: "gauge+number", value: 72 }],
  [{ type: "scatterpolar", r: [3, 5, 2], theta: ["Taste", "Smell", "Price"], fill: "toself" }], [{ type: "candlestick", x: ["Mon", "Tue"], open: [1, 2], close: [2, 1], high: [3, 3], low: [0, 1] }],
  [{ type: "sunburst", labels: ["All", "Tea", "Coffee"], parents: ["", "All", "All"], values: [0, 4, 6] }], [{ type: "sankey", node: { label: ["Tea", "Cup"] }, link: { source: [0], target: [1], value: [5] } }],
  [{ type: "table", header: { values: ["Tea"] }, cells: { values: [["Green", "Black"]] } }], [{ type: "waterfall", x: ["a", "b"], y: [3, -1] }], [{ type: "bar", x: ["a", "b"], y: [3, 1] }]];
export default function App() { return <div>{D.map((d, i) => <Plot key={i} data={d} layout={{ width: 300, height: 220 }} />)}</div>; }` },
  { n: "plotly lacks", ok: false, says: /no “scattermapbox” chart, so it drew scatter in its place\. It has .*\bbar\b.*names it in quotes/, code: `import Plot from "react-plotly.js";
export default function App() { return <Plot data={[{ type: "scattermapbox", lon: [4], lat: [52] }]} layout={{ width: 500, height: 400 }} />; }` },
  { n: "three and what comes beside it", ok: true, code: `import { useEffect, useRef } from "react"; import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js"; import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js"; import { RenderPass } from "three/addons/postprocessing/RenderPass.js"; import { FontLoader } from "three/addons/loaders/FontLoader.js";
export default function App() { const b = useRef(null);
  useEffect(() => { const r = new THREE.WebGLRenderer(), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(50, 1.5, 0.1, 50); r.setSize(300, 200); b.current.append(r.domElement); c.position.set(2, 2, 3);
    s.add(new THREE.Mesh(new RoundedBoxGeometry(1, 1, 1, 3, 0.1), new THREE.MeshNormalMaterial())); const o = new OrbitControls(c, r.domElement); o.update(); const e = new EffectComposer(r); e.addPass(new RenderPass(s, c)); e.render();
    if (!(o instanceof THREE.EventDispatcher) || typeof FontLoader !== "function") throw new Error("another three"); }, []);
  return <div ref={b}><h1>Box</h1></div>; }` },
  { n: "drawn too early", ok: false, says: /is empty: nothing in it has a size, so nothing was drawn in it/, code: `import * as d3 from "d3";
export default function App() { d3.select("#pie").append("circle").attr("r", 40); return <div><h1>Share</h1><svg id="pie" width="300" height="200" /></div>; }` },
  { n: "returns nothing", ok: false, says: /The component rendered nothing/, code: `export default function App() { const rows = []; if (!rows.length) return null; return <p>rows</p>; }` },
  { n: "apply", ok: true, code: `import { useEffect, useRef } from "react";
export default function App() { const b = useRef(null);
  useEffect(() => { setTimeout(() => { const s = getComputedStyle(b.current); if (s.backgroundColor !== "rgb(234, 88, 12)" || s.borderRadius !== "8px") throw new Error("@apply gave " + s.backgroundColor + " " + s.borderRadius); }, 600); }, []);
  return <div className="p-8"><style>{\`.btn { @apply rounded-lg bg-orange-600 px-5 py-3 text-white; }\`}</style><button ref={b} className="btn">Order</button></div>; }` },
  { n: "apply typo", ok: false, says: /^line 2, runtime: "@apply: “text-emeral-800” isn't a Tailwind class/, code: `export default function App() {
  return <main className="p-8"><style>{\`.tag { @apply rounded-full px-3 text-emeral-800; }\`}</style><span className="tag">New</span></main>; }` },
  { n: "apply in a page", kind: "html", ok: false, says: /^line 3, runtime: "@apply does nothing in a plain <style>/, code: `<!doctype html><html><head>
<style>
  .card { @apply rounded-xl p-6; }
</style></head><body><div class="card"><h2>Plan</h2><p>Three sessions.</p></div></body></html>` },
  { n: "a drawing in CSS", ok: true, code: `export default function App() { return <div className="p-10"><div className="h-32 w-32 rounded-full bg-gradient-to-br from-amber-300 to-rose-500" /></div>; }` },
  { n: "an ordinary page", ok: true, code: `import { Check } from "lucide-react";
export default function App() { return <main className="p-8"><h1 className="text-2xl font-bold">Plans</h1><p className="flex gap-2"><Check className="h-5 w-5" />Starter</p></main>; }` },
];

test("a render that draws nothing is not ok, and says what to change; one that draws is", { skip, timeout: 240000 }, async () => {
  const s = await startServer({ watch: false });
  const client = { async call(method, p, body) { const r = await fetch(s.url + p, { method, headers: body == null ? {} : { "content-type": "application/json" }, body: body == null ? undefined : JSON.stringify(body) }); if (!r.ok) { const j = await r.json().catch(() => null); throw Object.assign(new ToolError(j?.error || String(r.status)), { status: r.status }); } return r.json(); } };
  const T = makeTools({ client, link: (p) => p, agent: () => "Tester" });
  try {
    for (const c of CASES) {
      const { id } = JSON.parse(await T.call("create_code", { kind: c.kind || "react", title: c.n, code: c.code }));
      const r = JSON.parse(await T.call("check_code", { id, wait: 3 }));
      const said = (r.errors || []).join(" | ");
      assert.equal(r.ran, true, `${c.n} ran`);
      assert.equal(r.ok, c.ok, `${c.n}: ${said}`);
      if (c.says) assert.ok((r.errors || []).some((e) => c.says.test(e)), `${c.n} says it: ${said}`);
      if (c.n === "no height") {
        const look = (await T.run("look_at", { id, width: 800 })).filter((x) => x.type === "text").map((x) => x.text).join(" ");
        assert.match(look, /To put right:[\s\S]*Shows nothing: A Recharts ResponsiveContainer .* has no height/, "look_at says it too");
      }
    }
  } finally { await s.stop(); }
});
