import Link from "next/link";

export function NotFoundBody() {
  return (
    <section className="hero" style={{ minHeight: "62vh", display: "grid", alignContent: "center" }}>
      <title>Page not found · OpenRender</title>
      <div className="wrap">
        <p className="eyebrow">404</p>
        <h1 className="display">
          Nothing rendered <em>here.</em>
        </h1>
        <p className="lead">This page doesn&apos;t exist, or it moved. Your renders are safe either way.</p>
        <div className="hero-actions">
          <Link className="btn btn-primary" href="/">
            Go home
          </Link>
          <Link className="textlink" href="/renders">
            Your renders
          </Link>
        </div>
      </div>
    </section>
  );
}
