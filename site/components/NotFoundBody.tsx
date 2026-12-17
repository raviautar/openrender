import Link from "next/link";

export function NotFoundBody() {
  return (
    <section className="hero" style={{ minHeight: "62vh" }}>
      <title>Page not found · OpenRender</title>
      <div className="wrap">
        <div className="eyebrow">404</div>
        <h1 className="display" style={{ marginTop: 20 }}>
          Nothing rendered <em>here.</em>
        </h1>
        <p className="lead">This page doesn&apos;t exist, or it moved. Your renders are safe either way.</p>
        <div className="hero-ctas">
          <Link className="btn btn-primary" href="/">
            Go home <span className="arrow">→</span>
          </Link>
          <Link className="btn btn-ghost" href="/renders">
            Your renders
          </Link>
        </div>
      </div>
    </section>
  );
}
