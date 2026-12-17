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

/** Cover art for posts: each seed gets its own scene (screens, a doc, a comment thread, a folder of files). */
export function Cover({ seed = 0 }: { seed?: number }) {
  const palettes = [
    ["#23207a", "#3d6df2", "#4fb3f6"],
    ["#3b2ba8", "#7b61ff", "#d9e8ff"],
    ["#0e1130", "#2d58d6", "#7b61ff"],
    ["#1d1b5e", "#4fb3f6", "#e7e1ff"],
  ];
  const [a, b, c] = palettes[seed % palettes.length];
  const id = `cv${seed}`;
  const scene = seed % 4;
  return (
    <svg className="art" viewBox="0 0 400 250" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={a} />
          <stop offset="1" stopColor={b} />
        </linearGradient>
      </defs>
      <rect width="400" height="250" fill={`url(#${id})`} />
      <circle cx="320" cy="40" r="110" fill={c} opacity="0.22" />
      {scene === 0 && (
        <g>
          {[0, 1, 2, 3].map((n) => (
            <g key={n} transform={`translate(${58 + n * 74} ${n % 2 ? 62 : 48})`}>
              <rect width="60" height="124" rx="12" fill="#fff" />
              <rect x="8" y="12" width="44" height="40" rx="7" fill={n === 3 ? "#7b61ff" : b} opacity={n === 3 ? 1 : 0.75} />
              <rect x="8" y="60" width="36" height="6" rx="3" fill={a} opacity="0.5" />
              <rect x="8" y="72" width="44" height="6" rx="3" fill={a} opacity="0.25" />
              <rect x="8" y="102" width="44" height="12" rx="6" fill={b} />
            </g>
          ))}
        </g>
      )}
      {scene === 1 && (
        <g>
          <rect x="86" y="34" width="228" height="190" rx="14" fill="#fff" />
          <text x="110" y="88" fontFamily="Georgia, serif" fontSize="34" fill={a}>Rebuilt</text>
          <text x="110" y="122" fontFamily="Georgia, serif" fontStyle="italic" fontSize="34" fill={b}>by Claude</text>
          {[0, 1, 2].map((n) => (
            <rect key={n} x="110" y={146 + n * 16} width={170 - n * 30} height="7" rx="3.5" fill={a} opacity="0.22" />
          ))}
        </g>
      )}
      {scene === 2 && (
        <g>
          <rect x="60" y="56" width="180" height="52" rx="16" fill="#fff" />
          <rect x="78" y="74" width="130" height="8" rx="4" fill={a} opacity="0.5" />
          <rect x="78" y="88" width="90" height="8" rx="4" fill={a} opacity="0.25" />
          <rect x="150" y="126" width="190" height="56" rx="16" fill="#e7e1ff" />
          <rect x="168" y="144" width="120" height="8" rx="4" fill="#7b61ff" opacity="0.7" />
          <rect x="168" y="158" width="80" height="8" rx="4" fill="#7b61ff" opacity="0.35" />
          <circle cx="52" cy="48" r="16" fill="#4fb3f6" />
          <text x="46" y="54" fontSize="16" fontWeight="700" fill="#fff" fontFamily="sans-serif">1</text>
          <rect x="262" y="196" width="78" height="22" rx="11" fill="#0f5d4a" />
          <text x="274" y="211" fontSize="11" fontWeight="700" fill="#fff" fontFamily="sans-serif">✓ Resolved</text>
        </g>
      )}
      {scene === 3 && (
        <g fontFamily="ui-monospace, monospace" fontSize="13" fill="#fff">
          <rect x="70" y="40" width="260" height="174" rx="14" fill="#0e1130" opacity="0.85" />
          {["data/", "  artifacts/5fKq2/", "    artifact.json", "    board.html", "    doc.md", "    versions/"].map((t, n) => (
            <text key={n} x="92" y={74 + n * 24} opacity={n === 0 ? 1 : 0.85} fill={n > 1 && n < 5 ? c : "#fff"}>
              {t}
            </text>
          ))}
        </g>
      )}
    </svg>
  );
}
