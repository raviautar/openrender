import Link from "next/link";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";

export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <div className="announce">
        Hosted renders are here: sign in and your agent&apos;s work lives online, visible only to you.
        <Link href="/signup">Start free ›</Link>
      </div>
      <Nav />
      <main>{children}</main>
      <Footer />
    </>
  );
}
