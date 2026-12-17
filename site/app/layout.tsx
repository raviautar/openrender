import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans", display: "swap" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono", display: "swap" });
const serif = Instrument_Serif({ subsets: ["latin"], weight: "400", style: ["normal", "italic"], variable: "--font-serif", display: "swap" });

const HEAD_SCRIPT = "(function(){var d=document.documentElement;d.classList.add('js');if(!/(?:^|;\\s*)sb-[^=]+-auth-token(?:\\.0)?=/.test(document.cookie))return;d.classList.add('authed');var p=location.pathname,q=new URLSearchParams(location.search);if((p==='/signin'||p==='/signup')&&!q.has('error')){var n=q.get('next')||'';location.replace(/^\\/(?![\\/\\\\])/.test(n)?n:'/renders')}})()";

const site = process.env.NEXT_PUBLIC_SITE_URL || "https://openrender-site.vercel.app";

export const metadata: Metadata = {
  metadataBase: new URL(site),
  title: { default: "OpenRender: your agent makes it, you watch it render", template: "%s · OpenRender" },
  description:
    "Designs, docs, slides and more that any agent builds live while you watch and edit. Free and open source, hosted or on your own machine.",
  openGraph: { siteName: "OpenRender", type: "website" },
};

export const viewport: Viewport = { themeColor: "#f7f9fc" };

/** Bare shell. The marketing chrome lives in app/(site)/layout.tsx; the signed-in area brings its own. */
export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable}`} suppressHydrationWarning>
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
