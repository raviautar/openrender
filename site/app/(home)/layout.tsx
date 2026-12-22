import { Geist_Mono } from "next/font/google";
import { Nav } from "@/components/Nav";
import { Footer } from "@/components/Footer";
import "./home.css";

const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });

/** The landing page has its own quieter look: warm paper, one column, mono for the words. Its rules all sit under .home. */
export default function HomeLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <div className={`home ${mono.variable}`}>
      <Nav plain />
      <main>{children}</main>
      <Footer plain />
    </div>
  );
}
