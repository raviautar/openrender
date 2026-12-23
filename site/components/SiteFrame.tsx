import { Geist_Mono } from "next/font/google";
import { Nav } from "./Nav";
import { Footer } from "./Footer";
import "@/app/site.css";

const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

/** Every public page: warm paper, one ink, Geist for headings and Geist Mono for the words. Its rules all sit under .home. */
export function SiteFrame({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={`home ${mono.variable}`}>
      <Nav />
      <main>{children}</main>
      <Footer />
    </div>
  );
}
