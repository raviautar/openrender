import { Announce } from "@/components/Announce";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";

export default function SiteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <>
      <Announce />
      <Nav />
      <main>{children}</main>
      <Footer />
    </>
  );
}
