import Link from "next/link";

export function NotFoundBody() {
  return (
    <section className="hm-hero hm-page-hero hm-lost">
      <title>Page not found · OpenRender</title>
      <div className="hm-col">
        <h1 className="hm-h1 hm-h1-page">
          Nothing <span className="hm-scribble">here.</span>
        </h1>
        <p className="hm-lead">This page doesn&apos;t exist, or it has moved. Your renders are safe.</p>
        <div className="hm-ctas">
          <Link className="hm-btn hm-btn-ink" href="/">
            Go to the home page
          </Link>
          <Link className="hm-btn hm-btn-line" href="/renders">
            Your renders
          </Link>
        </div>
      </div>
    </section>
  );
}
