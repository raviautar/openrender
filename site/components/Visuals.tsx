/* Small CSS-only scenes that stand in for product video. No images, no JS. */

export function AskScene() {
  return (
    <div className="chat">
      <div className="bubble me">Make a sign-up flow for a running app. Four screens.</div>
      <div className="bubble agent">
        On it. Open this while I build: <span className="mini-link">…/a/5fKq2</span>
      </div>
      <div className="bubble agent">
        <span className="typing">
          <i />
          <i />
          <i />
        </span>
      </div>
    </div>
  );
}

export function BuildScene() {
  const blocks = [
    { l: "6%", t: "8%", w: "40%", h: "36%", bg: "#d9e8ff", d: "0s" },
    { l: "52%", t: "8%", w: "42%", h: "16%", bg: "#e7e1ff", d: "0.4s" },
    { l: "52%", t: "28%", w: "42%", h: "16%", bg: "#dff2ff", d: "0.8s" },
    { l: "6%", t: "50%", w: "26%", h: "40%", bg: "#3d6df2", d: "1.2s" },
    { l: "36%", t: "50%", w: "26%", h: "40%", bg: "#7b61ff", d: "1.6s" },
    { l: "66%", t: "50%", w: "28%", h: "40%", bg: "#4fb3f6", d: "2s" },
  ];
  return (
    <div className="build">
      {blocks.map((b, n) => (
        <span key={n} className="blk" style={{ left: b.l, top: b.t, width: b.w, height: b.h, background: b.bg, animationDelay: b.d }} />
      ))}
      <span className="cursor-tag">Claude</span>
    </div>
  );
}

export function CommentScene() {
  return (
    <div className="build" style={{ background: "#fff" }}>
      <span style={{ position: "absolute", left: "8%", top: "10%", width: "56%", height: "14%", borderRadius: 8, background: "#121a33" }} />
      <span style={{ position: "absolute", left: "8%", top: "30%", width: "40%", height: "6%", borderRadius: 6, background: "#dbe4f3" }} />
      <span style={{ position: "absolute", left: "8%", top: "40%", width: "84%", height: "28%", borderRadius: 10, background: "#d9e8ff" }} />
      <span className="pin" style={{ left: "60%", top: "4%" }}>
        1
      </span>
      <div className="thread">
        <div>
          <div className="who">You</div>
          Make the headline bolder?
        </div>
        <div>
          <div className="who" style={{ color: "#7b61ff" }}>
            Agent
          </div>
          Done, it&apos;s 800 now.
        </div>
        <div className="done">✓ Resolved</div>
      </div>
    </div>
  );
}

/** Abstract cover art for posts and cards, from a seed. */
export function Cover({ seed = 0 }: { seed?: number }) {
  const palettes = [
    ["#23207a", "#3d6df2", "#4fb3f6"],
    ["#3b2ba8", "#7b61ff", "#d9e8ff"],
    ["#0e1130", "#2d58d6", "#7b61ff"],
    ["#1d1b5e", "#4fb3f6", "#e7e1ff"],
  ];
  const [a, b, c] = palettes[seed % palettes.length];
  return (
    <svg className="art" viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`g${seed}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      <rect width="400" height="250" fill={`url(#g${seed})`} />
      <circle cx={120 + (seed * 70) % 200} cy={150 - (seed * 30) % 80} r="90" fill={c} opacity="0.35" />
      <rect x={210 - (seed * 40) % 120} y="60" width="140" height="100" rx="16" fill="#fff" opacity="0.92" />
      <rect x={226 - (seed * 40) % 120} y="78" width="80" height="10" rx="5" fill={a} opacity="0.8" />
      <rect x={226 - (seed * 40) % 120} y="98" width="108" height="8" rx="4" fill={b} opacity="0.35" />
      <rect x={226 - (seed * 40) % 120} y="114" width="94" height="8" rx="4" fill={b} opacity="0.35" />
      <rect x={226 - (seed * 40) % 120} y="134" width="40" height="14" rx="7" fill={b} />
    </svg>
  );
}
