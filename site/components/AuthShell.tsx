import { AuthForm } from "./AuthForm";

/** One card for signing in and signing up, on a softly tinted page. Rendered static: no blank page while it loads. */
export function AuthShell() {
  return (
    <section className="gs">
      <AuthForm />
      <p className="gs-trust">Works with Claude Code and any other agent that speaks MCP.</p>
    </section>
  );
}
