import { Suspense } from "react";
import { AuthForm } from "./AuthForm";
import { BuildScene } from "./Visuals";

export function AuthShell({ mode }: { mode: "signin" | "signup" }) {
  return (
    <section className="auth">
      <div className="auth-main">
        <Suspense fallback={<div className="auth-card" style={{ minHeight: 520 }} />}>
          <AuthForm mode={mode} />
        </Suspense>
      </div>
      <aside className="auth-side" aria-hidden="true">
        <div className="eyebrow" style={{ color: "#c3c9ff" }}>
          OpenRender · hosted
        </div>
        <div style={{ display: "grid", placeItems: "center" }}>
          <BuildScene />
        </div>
        <h2 className="h2">
          Your agent builds it. <em>You keep it.</em>
        </h2>
      </aside>
    </section>
  );
}
