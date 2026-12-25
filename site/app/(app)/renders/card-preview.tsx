// A render's card picture in Your renders, drawn from its card (host.mjs works it out with OpenRender's own store),
// the way the laptop's home draws it (viewer/home.js thumb): a design's or whiteboard's first page as boxes, a doc's
// first lines, a sheet's top left, a dashboard's outline, a design system's colours, or the board set as its
// thumbnail: its picture once taken, else the board itself, live and scaled down. Nothing to draw: null, and the list
// shows the kind's own picture.

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { coverPicture, linePath, stickerBox, writtenLines } from "./pictures.mjs";
import "./previews.css";

type Box = { kind: string; x: number; y: number; w: number; h: number; x2?: number; y2?: number; fill?: string; d?: string; lines?: number; name?: string };
type Line = { k: string; t?: string; n?: number; c?: boolean; num?: number };
type Cell = { t: string; n?: boolean; b?: boolean; fill?: string; color?: string; al?: string } | null;
type Preview = {
  boxes?: Box[]; width?: number; height?: number;
  doc?: boolean; title?: string; lines?: Line[];
  sheet?: boolean; widths?: number[]; rows?: Cell[][];
  dash?: boolean; lede?: string; figures?: number; charts?: number; tables?: number;
  colors?: string[];
};
// job: the agent's session that made it; by: the agent whose change is its last write; asks: the threads where an agent
// asks him something and waits, the newest named (host.mjs cardOf).
export type Card = { preview: Preview | null; thumbnail: { w: number; h: number; src: string; url?: string } | null; icon?: string; job?: string; maker?: string; by?: { name: string; at: string }; asks?: { n: number; thread: string; by: string; text?: string } };

// Sticky fills: the design's own colours (viewer/design.js), so a card looks like its design.
const FILL: Record<string, string> = {
  yellow: "#fef2a2", gray: "#d6d6d0", red: "#f2c6c0", orange: "#fad8ba", green: "#d0e4c8",
  teal: "#cce0dc", blue: "#c8daf4", purple: "#dcccf0", pink: "#f6c8de",
};

// Pen ink: a whiteboard's named colours (viewer/home.js INK), else a plain colour, else near-black.
const INK: Record<string, string> = { ink: "#1f2433", terracotta: "#c4623f", black: "#1c2024", gray: "#6b7080", blue: "#3d6df2", red: "#d93f3f", green: "#2f9a5e", orange: "#e8711c", purple: "#8a4fd6", yellow: "#d6b000", pink: "#d4458f", teal: "#1f8f86" };

// A colour from a render's own files goes into a style only when it's plainly a colour.
const COLOR = /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\)|[a-z]{3,20})$/i;
const color = (c?: unknown) => (typeof c === "string" && COLOR.test(c.trim()) ? c.trim() : undefined);

// The words on a sticky or a box as lines of ink (viewer/home.js written): a brainstorm doesn't look empty.
function written(b: Box, i: number): ReactNode {
  const ls = writtenLines(b);
  if (!ls.length) return null;
  return <g key={`w${i}`}>{ls.map((l, j) => <rect key={j} x={l.x} y={l.y} width={l.w} height={l.h} rx={l.h / 2} fill="#1b2130" opacity={0.32} />)}</g>;
}

function boxes(p: Preview): ReactNode {
  const W = p.width || 1, H = p.height || 1;
  const pad = Math.max(W, H) * 0.03;
  const parts = (p.boxes || []).map((b, i) => {
    if (b.kind === "board") return <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} rx={Math.min(b.w, b.h) * 0.04} fill="#fff" stroke="var(--prev-line)" strokeWidth={0.6} vectorEffect="non-scaling-stroke" />;
    if (b.kind === "sticky") return [<rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill={FILL[b.fill || ""] || FILL.yellow} />, written(b, i)];
    if (b.kind === "title") return <rect key={i} x={b.x} y={b.y + b.h * 0.2} width={b.w} height={b.h * 0.6} rx={b.h * 0.1} fill="var(--prev-title)" opacity={0.7} />;
    if (b.kind === "rect" || b.kind === "oval") {
      const fill = FILL[b.fill || ""] || color(b.fill) || "#e4e7ee";
      return [b.kind === "oval"
        ? <ellipse key={i} cx={b.x + b.w / 2} cy={b.y + b.h / 2} rx={b.w / 2} ry={b.h / 2} fill={fill} />
        : <rect key={i} x={b.x} y={b.y} width={b.w} height={b.h} fill={fill} />, written(b, i)];
    }
    if (b.kind === "sticker") { const at = stickerBox(b); return at ? <Sticker key={i} name={b.name as string} {...at} /> : null; }
    if (b.kind === "stroke" && typeof b.d === "string" && /^[ML\d.\s-]+$/.test(b.d)) return <path key={i} d={b.d} fill="none" stroke={(typeof b.fill === "string" && Object.hasOwn(INK, b.fill) ? INK[b.fill] : color(b.fill)) || "#2b3245"} strokeWidth={1.2} strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
    const d = linePath(b);
    if (d) return <path key={i} d={d} fill="none" stroke="var(--prev-arrow)" strokeWidth={0.8} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />;
    if (b.kind === "arrow" || b.kind === "line") return <line key={i} x1={b.x} y1={b.y} x2={b.x2} y2={b.y2} stroke="var(--prev-arrow)" strokeWidth={0.8} vectorEffect="non-scaling-stroke" />;
    return null;
  });
  // A page taller than the card fills its width and shows its top, like a page seen from above.
  return (
    <span className="app-prev-sheet app-prev-canvas">
      <svg viewBox={`${-pad} ${-pad} ${W + 2 * pad} ${H + 2 * pad}`} preserveAspectRatio={W / H < 1.6 ? "xMidYMin slice" : "xMidYMin meet"} aria-hidden="true">{parts}</svg>
    </span>
  );
}

function doc(p: Preview): ReactNode {
  const lines = (p.lines || []).filter((l) => l.t || l.k === "divider");
  const title = p.title && p.title !== "Untitled document" ? p.title : "";
  if (!title && !lines.some((l) => l.t)) return null;   // an empty doc: the doc picture says more than a blank page
  // A numbered item's number as the doc shows it (the card has it; one saved before it did is counted here, per depth).
  let count: number[] = [];
  const numbers = lines.map((l) => {
    const d = l.n || 0;
    if (l.k === "number") { count = count.slice(0, d + 1); count[d] = l.num ?? (count[d] ?? 0) + 1; return count[d]; }
    count = l.k === "bullet" || l.k === "check" ? count.slice(0, d) : [];
    return 0;
  });
  return (
    <span className="app-prev-sheet app-prev-doc">
      {title && <span className="dt">{title}</span>}
      {lines.map((l, i) => {
        if (l.k === "divider") return <hr key={i} />;
        const mark = l.k === "bullet" ? "• " : l.k === "number" ? `${numbers[i]}. ` : l.k === "check" ? (l.c ? "☑ " : "☐ ") : "";
        return <span key={i} className={`dl dl-${l.k}`} style={l.n ? { marginLeft: l.n * 8 } : undefined}>{mark + (l.t || "")}</span>;
      })}
    </span>
  );
}

function sheet(p: Preview): ReactNode {
  const widths = (p.widths || []).map((w) => Math.max(14, Math.round(w * 0.42)));
  const style = { "--cols": `14px ${widths.map((w) => `${w}px`).join(" ")}` } as CSSProperties;
  return (
    <span className="app-prev-sheet app-prev-grid" style={style}>
      <span className="sr hd"><span />{widths.map((_, i) => <span key={i}>{String.fromCharCode(65 + i)}</span>)}</span>
      {(p.rows || []).map((r, i) => (
        <span key={i} className="sr"><span className="rn">{i + 1}</span>
          {r.map((c, j) => c == null ? <span key={j} /> : (
            <span key={j} className={`${c.n ? "n" : ""}${c.b ? " b" : ""}`}
              style={{ background: color(c.fill), color: color(c.color), textAlign: (["left", "right", "center"].includes(c.al || "") ? c.al : undefined) as CSSProperties["textAlign"] }}>{c.t}</span>
          ))}
        </span>
      ))}
    </span>
  );
}

function dash(p: Preview): ReactNode {
  const figs = Math.max(0, Math.min(3, p.figures || 0));
  if (!p.title && !p.lede && !figs && !p.charts && !p.tables) return null;
  return (
    <span className="app-prev-sheet app-prev-dash">
      <span className="dt">{p.title || ""}</span>
      <span className="dl">{p.lede || ""}</span>
      {figs > 0 && <span className="df">{Array.from({ length: figs }, (_, i) => <span key={i}><b /><s /></span>)}</span>}
      {!!p.charts && <span className="dc">{[5, 8, 6, 11, 9, 13, 10].map((h, i) => <i key={i} style={{ height: h * 2, left: 8 + i * 9 }} />)}</span>}
      {!!p.tables && <span className="dtb">{[0, 1, 2, 3].map((i) => <u key={i} />)}</span>}
    </span>
  );
}

function system(p: Preview): ReactNode {
  const cs = (p.colors || []).map(color).filter(Boolean).slice(0, 9) as string[];
  if (!cs.length) return null;
  return (
    <span className="app-prev-sheet app-prev-ds">
      <span className="dsb">{cs.slice(0, 2).map((c, i) => <i key={i} style={{ background: c }} />)}</span>
      {cs.length > 2 && <span className="dss">{cs.slice(2).map((c, i) => <i key={i} style={{ background: c }} />)}</span>}
    </span>
  );
}

// A sticker as the whiteboard draws it (viewer/stickers.js, the same file the laptop's home draws it with, fetched once
// and only for a card that has one); a plain dot until then. Its name only picks one of the drawings: an unknown name is
// the plain dot, and nothing of the render goes into the markup.
type Draw = (name: string, initial?: string) => string;
let stickers: Promise<Draw | null> | null = null;
function stickerDrawing(): Promise<Draw | null> {
  const at = "/viewer/stickers.js";
  return (stickers ||= import(/* webpackIgnore: true */ /* turbopackIgnore: true */ at).then((m) => m.stickerSvg as Draw, () => { stickers = null; return null; }));
}
function Sticker({ name, x, y, w, h }: { name: string; x: number; y: number; w: number; h: number }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let on = true;
    stickerDrawing().then((draw) => { if (on && draw) setSvg(draw(name, "").replace("<svg ", `<svg x="${x}" y="${y}" width="${w}" height="${h}" `)); });
    return () => { on = false; };
  }, [name, x, y, w, h]);
  if (!svg) return <circle cx={x + w / 2} cy={y + h / 2} r={Math.min(w, h) * 0.32} fill="#dfe2e8" />;
  return <g dangerouslySetInnerHTML={{ __html: svg }} />;
}

// The board set as the thumbnail (or a deck's first slide): its picture once taken, else the board live and scaled to the
// card. A picture that doesn't come (gone from the bucket) gives way to the live board too.
function cover(t: NonNullable<Card["thumbnail"]>, width: number): ReactNode {
  if (!(t.w > 0 && t.h > 0) || typeof t.src !== "string" || !t.src.startsWith("/a/")) return null;
  const s = width / t.w;
  const frame = `/viewer/thumb.html?src=${encodeURIComponent(t.src)}&w=${t.w}&h=${t.h}&s=${s.toFixed(4)}`;
  const img = coverPicture(t);
  return (
    <span className="app-prev-sheet app-prev-cover">
      {img ? <CoverPicture key={img.src} img={img} frame={frame} /> : <ThumbFrame src={frame} />}
    </span>
  );
}

function CoverPicture({ img, frame }: { img: NonNullable<ReturnType<typeof coverPicture>>; frame: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <ThumbFrame src={frame} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img {...img} onError={() => setFailed(true)} />;
}

// The live picture loads only once it is shown: a phone's list hides the pictures, and Chrome loads a hidden frame even
// when it is lazy (each one a page with its boards in frames of their own, some 200 pages for 30 designs). Shown later
// (the grid picked, a wider window), it loads then.
function ThumbFrame({ src }: { src: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const f = ref.current;
    if (!f || on) return;
    const see = new ResizeObserver(() => { if (f.getClientRects().length) setOn(true); });
    see.observe(f);
    return () => see.disconnect();
  }, [on]);
  // Until then a plain box: an empty frame in the page held back its first paint on a slow phone (30 of them).
  if (!on) return <span ref={ref} style={{ display: "block", width: "100%", height: "100%" }} />;
  return <iframe src={src} tabIndex={-1} aria-hidden="true" scrolling="no" sandbox="allow-scripts allow-same-origin" loading="lazy" title="" />;
}

export function CardPreview({ type, card }: { type: string; card: Card | null }): ReactNode {
  if (!card) return null;
  const p = card.preview;
  if (card.thumbnail && type !== "design-system") return cover(card.thumbnail, 300);
  if (!p) return null;
  if (type === "doc" && p.doc) return doc(p);
  if (type === "sheet" && p.sheet) return sheet(p);
  if (type === "data" && p.dash) return dash(p);
  if (type === "design-system") return system(p);
  if ((type === "design" || type === "whiteboard") && p.boxes?.length) return boxes(p);
  return null;
}
