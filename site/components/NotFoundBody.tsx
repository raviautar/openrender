import Link from "next/link";

export function NotFoundBody() {
  return (
    <section className="hero" style={{ minHeight: "62vh" }}>
      <title>Page not found · OpenRender</title>
      <div className="wrap">
        <div className="eyebrow">404</div>
        <h1 className="display" style={{ marginTop: 20 }}>
          Well, this is <em>awkward.</em>
        </h1>
        <p className="lead">Nothing rendered here. The page wandered off or never existed. Your renders are safe and sound, though.</p>
        <div className="hero-ctas">
          <Link className="btn btn-primary" href="/">
            Take me home <span className="arrow">→</span>
          </Link>
          <Link className="btn btn-ghost" href="/renders">
            Your renders
          </Link>
        </div>
      </div>
    </section>
  );
}
