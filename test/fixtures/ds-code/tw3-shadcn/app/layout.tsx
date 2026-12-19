import { Inter, JetBrains_Mono as Mono } from "next/font/google";
import localFont from "next/font/local";
import "./globals.css";

const inter = Inter({ subsets: ["latin"], variable: "--font-sans" });
const mono = Mono({ subsets: ["latin"], variable: "--font-code" });
const display = localFont({ src: "./fonts/BrandDisplay-Bold.woff2", weight: "700", variable: "--font-brand" });

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html className={`${inter.variable} ${mono.variable} ${display.variable}`}><body>Don't panic{children}</body></html>;
}
