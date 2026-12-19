import { AuthForm } from "./AuthForm";

const agents = ["Claude Code", "Claude Desktop", "Cursor", "Codex", "Windsurf", "Zed", "And more"];

/** One card for signing in and signing up, on a softly tinted page. Rendered static: no blank page while it loads. */
export function AuthShell() {
  return (
    <section className="gs">
      <AuthForm />
      <div className="gs-trust">
        <div className="eyebrow center">Works with the agents you already use</div>
        <div className="marquee">
          <div className="marquee-track" style={{ animationDuration: "28s" }}>
            {[...agents, ...agents].map((a, n) => (
              <span key={n} className="marquee-item" aria-hidden={n >= agents.length}>
                {a}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
