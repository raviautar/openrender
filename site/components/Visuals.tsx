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

/** Cover art for blog posts: four scenes from the brand set (hosted renders, the mark, a resolved comment, plain files). */
export function Cover({ seed = 0 }: { seed?: number }) {
  // eslint-disable-next-line @next/next/no-img-element
  return <img className="art" src={`/art/covers/cover-${seed % 4}.svg`} alt="" style={{ objectFit: "cover" }} />;
}
