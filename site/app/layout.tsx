import type { Metadata, Viewport } from "next";
import { Geist, Instrument_Serif } from "next/font/google";
import "./globals.css";
import { AUTH_COOKIE } from "@/lib/supabase/env";
import { safeNext } from "@/lib/supabase/next-path.mjs";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap" });

// (safeNext goes in as its own text: the same check the server runs.)
const HEAD_SCRIPT = `(function(){var d=document.documentElement;d.classList.add('js');if(!/(?:^|;\\s*)${AUTH_COOKIE}(?:\\.0)?=/.test(document.cookie))return;d.classList.add('authed');var p=location.pathname,q=new URLSearchParams(location.search);if((p==='/signin'||p==='/signup')&&!q.has('error')){location.replace((${safeNext})(q.get('next')))}})()`;

const site = process.env.NEXT_PUBLIC_SITE_URL || "https://openrender-site.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "OpenRender: your agent makes it, you watch it render", template: "%s · OpenRender" },
  description:
    "Ask your agent for a design, a doc, a deck or a dashboard and watch it build live, then poke at it together. Free, open source, hosted or on your own machine.",
  openGraph: { siteName: "OpenRender", type: "website" },
};

export const viewport: Viewport = { themeColor: "#f5f8ff" };

/** Bare shell. The marketing chrome lives in app/(site)/layout.tsx; the signed-in area brings its own. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable}`} suppressHydrationWarning>
      <head>
        {/* Before first paint: mark JS, mark a signed-in visitor (CSS swaps the calls to action), and send a
            signed-in visitor on from the sign-in card to their renders. */}
        <script dangerouslySetInnerHTML={{ __html: HEAD_SCRIPT }} />
      </head>
      <body>
        {children}
      </body>
    </html>
  );
}
