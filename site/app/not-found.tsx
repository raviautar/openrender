import type { Metadata } from "next";
import { NotFoundBody } from "@/components/NotFoundBody";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <>
      <Nav />
      <main>
        <NotFoundBody />
      </main>
      <Footer />
    </>
  );
}
