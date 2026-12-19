import Link from "next/link";

export function NotFoundBody() {
  return (
    <section className="hero" style={{ minHeight: "62vh" }}>
      <title>Page not found · OpenRender</title>
      <div className="wrap">
        <div className="eyebrow">Page not found</div>
        <h1 className="display" style={{ marginTop: 20 }}>
          Nothing <em>here.</em>
        </h1>
        <p className="lead">This page doesn't exist, or it has moved. Your renders are safe.</p>
        <div className="hero-ctas">
          <Link className="btn btn-primary" href="/">
            Go to the home page <span className="arrow">→</span>
          </Link>
          <Link className="btn btn-ghost" href="/renders">
            Your renders
          </Link>
        </div>
      </div>
    </section>
  );
}
