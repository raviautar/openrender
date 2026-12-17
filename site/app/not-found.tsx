import type { Metadata } from "next";
import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <Nav />
      <main>
        <section className="hero" style={{ minHeight: "62vh" }}>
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
      </main>
      <Footer />
    </>
  );
}
