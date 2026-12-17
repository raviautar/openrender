import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import { Motion } from "@/components/Motion";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap" });

const site = process.env.NEXT_PUBLIC_SITE_URL || "https://openrender-site.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "OpenRender: your agent builds it, you watch it render", template: "%s · OpenRender" },
  description:
    "The free, open-source alternative to Claude Artifacts. Designs, whiteboards, docs, slides, sheets and dashboards that any agent builds while you watch. Hosted for you, or on your own machine.",
  openGraph: { siteName: "OpenRender", type: "website" },
};

export const viewport: Viewport = { themeColor: "#f5f8ff" };

/** Bare shell. The marketing chrome lives in app/(site)/layout.tsx; the signed-in area brings its own. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: "document.documentElement.classList.add('js')" }} />
      </head>
      <body>
        {children}
        <Motion />
      </body>
    </html>
  );
}
