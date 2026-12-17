import { AuthForm } from "./AuthForm";

/** The sign-in card, alone in the middle of the first screen. Rendered static: no blank page while it loads. */
export function AuthShell() {
  return (
    <section className="gs">
      <AuthForm />
    </section>
  );
}
