import Image from "next/image";
import { Mark } from "./Logo";

/**
 * The whole product in one 12s loop, CSS only: a prompt goes to the agent, the design renders in,
 * a comment gets pinned, the agent fixes it and answers. Every piece shares one clock (--loop).
 */
export function HeroLoop() {
  return (
    <div className="window hero-loop reveal" style={{ ["--d" as string]: "0.3s" }}>
      <div className="window-bar">
        <span className="dots">
          <i />
          <i />
          <i />
        </span>
        <span className="url">your renders / Stride sign-up flow</span>
        <span className="live">Agent editing</span>
      </div>
      <div className="hl-body">
        <aside className="hl-chat" aria-hidden="true">
          <div className="hl-label">Claude Code</div>
          <div className="hl-me">
            <span className="hl-type">Make a sign-up flow for a running app. Four screens.</span>
          </div>
          <div className="hl-agent hl-a1">
            <Mark className="hl-mark" />
            <span>On it. Open your render while I build.</span>
          </div>
          <div className="hl-agent hl-a2">
            <Mark className="hl-mark" />
            <span>Done: four screens. Comment on anything.</span>
          </div>
          <div className="hl-agent hl-a3">
            <Mark className="hl-mark" />
            <span>Headline is bolder now. Resolved your comment.</span>
          </div>
        </aside>
        <div className="hl-stage">
          <div className="hl-skeleton" aria-hidden="true">
            {[0, 1, 2, 3].map((n) => (
              <span key={n} />
            ))}
          </div>
          <div className="hl-render">
            <Image src="/media/design.webp" width={1600} height={857} alt="A design in OpenRender: four phone screens of a running app, built by an agent" priority sizes="(max-width: 860px) 100vw, 800px" />
          </div>
          <span className="hl-scan" aria-hidden="true" />
          <span className="hl-pin" aria-hidden="true">
            1
          </span>
          <div className="hl-thread" aria-hidden="true">
            <div>
              <b>You</b> Make the headline bolder?
            </div>
            <div className="hl-thread-reply">
              <b>Agent</b> Done, it&apos;s 800 now. <span className="hl-ok">✓ Resolved</span>
            </div>
          </div>
          <div className="hl-toast hl-t1" aria-hidden="true">
            ✓ Made 4 screens
          </div>
          <div className="hl-toast hl-t2" aria-hidden="true">
            ✓ Headline is bolder
          </div>
        </div>
      </div>
    </div>
  );
}
