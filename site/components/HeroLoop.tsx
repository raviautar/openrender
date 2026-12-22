import Image from "next/image";
import { Mark } from "./Logo";

export type Run = {
  label: string;
  title: string;
  img: { src: string; w: number; h: number; alt: string };
  prompt: string;
  replies: [string, string, string];
  comment: string;
  fix: string;
  toasts: [string, string];
  pin?: { left: string; top: string };
};

export const runs: Run[] = [
  {
    label: "Design",
    title: "Stride sign-up flow",
    img: { src: "/media/design.webp", w: 1600, h: 857, alt: "A design in OpenRender: four phone screens of a running app, built by an agent" },
    prompt: "Make a sign-up flow for a running app. Four screens.",
    replies: ["On it! Open your render while I build.", "Done: four screens. Poke at anything.", "Bolder headline, as ordered. Ticked off your comment."],
    comment: "Make the headline bolder?",
    fix: "Done, it's properly chunky now.",
    toasts: ["✓ Made 4 screens", "✓ Headline is bolder"],
  },
  {
    label: "Whiteboard",
    title: "Stride launch week",
    img: { src: "/media/whiteboard.webp", w: 1440, h: 757, alt: "A whiteboard in OpenRender with stickies in Now, Next and Later" },
    prompt: "Lay out Stride's launch week as Now, Next and Later, one sticky per task.",
    replies: ["Starting the board. Link's all yours.", "Three sections, signed stickies, tidy arrows.", "Moved pricing to Next and kept the arrow."],
    comment: "Pricing page should be Next, not Now",
    fix: "Moved it and kept the connector.",
    toasts: ["✓ Made 3 sections", "✓ Moved a sticky"],
    pin: { left: "30%", top: "36%" },
  },
  {
    label: "Doc",
    title: "Sessions RFC",
    img: { src: "/media/doc.webp", w: 1440, h: 757, alt: "A doc in OpenRender with tabs and suggestions" },
    prompt: "Draft an RFC for moving sessions to the edge, with a risks tab.",
    replies: ["Writing away. Open the doc to follow along.", "Draft's in, with a Risks tab.", "Suggested a shorter intro rather than bulldozing yours."],
    comment: "The intro is too long",
    fix: "Suggested a cut, your call.",
    toasts: ["✓ Wrote 2 tabs", "✓ Suggested an edit"],
    pin: { left: "40%", top: "24%" },
  },
];

/**
 * One agent run as a 12s loop, CSS only: a prompt goes to the agent, the render wipes in,
 * a comment gets pinned, the agent fixes it and answers. Every piece shares one clock (--loop).
 */
export function HeroLoop({ run = runs[0], priority = true, start = 0 }: { run?: Run; priority?: boolean; start?: number }) {
  return (
    <div className="window hero-loop" style={start ? { ["--start" as string]: `-${start}s` } : undefined}>
      <div className="window-bar">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="url">your renders / {run.title}</span>
        <span className="live">Agent editing</span>
      </div>
      <div className="hl-body">
        <aside className="hl-chat" aria-hidden="true">
          <div className="hl-label">Your agent</div>
          <div className="hl-me">
            <span className="hl-type">{run.prompt}</span>
          </div>
          {run.replies.map((r, n) => (
            <div key={n} className={`hl-agent hl-a${n + 1}`}>
              <Mark className="hl-mark" />
              <span>{r}</span>
            </div>
          ))}
        </aside>
        <div className="hl-stage">
          <div className="hl-skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((n) => (
              <span key={n} />
            ))}
          </div>
          <div className="hl-render">
            <Image src={run.img.src} width={run.img.w} height={run.img.h} alt={run.img.alt} priority={priority} sizes="(max-width: 860px) 100vw, 800px" />
          </div>
          <span className="hl-scan" aria-hidden="true" />
          <span className="hl-pin" aria-hidden="true" style={run.pin}>
            1
          </span>
          <div className="hl-thread" aria-hidden="true" style={run.pin ? { left: `calc(${run.pin.left} + 36px)`, top: run.pin.top } : undefined}>
            <div>
              <b>You</b> {run.comment}
            </div>
            <div className="hl-thread-reply">
              <b>Agent</b> {run.fix} <span className="hl-ok">✓ Resolved</span>
            </div>
          </div>
          <div className="hl-toast hl-t1" aria-hidden="true">
            {run.toasts[0]}
          </div>
          <div className="hl-toast hl-t2" aria-hidden="true">
            {run.toasts[1]}
          </div>
        </div>
      </div>
    </div>
  );
}
