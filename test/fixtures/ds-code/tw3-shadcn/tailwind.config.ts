import type { Config } from "tailwindcss";
import defaultTheme from "tailwindcss/defaultTheme";
import colors from "tailwindcss/colors";

const brand = { DEFAULT: "#1F5FA8", soft: "#dbe8f6" };

const config = {
  darkMode: ["class"],
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  safelist: [{ pattern: /bg-(red|green)-['"]?/ }],
  theme: {
    container: { center: true, padding: "2rem" },
    extend: {
      colors: {
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        card: { DEFAULT: "hsl(var(--card))", foreground: "hsl(var(--card-foreground))" },
        primary: { DEFAULT: "hsl(var(--primary) / <alpha-value>)", foreground: "hsl(var(--primary-foreground))" },
        action: "hsl(var(--primary))",
        brand,
        "brand-strong": brand.DEFAULT,
        buoy: { 50: "#fff7ed", 500: "#f97316", 900: "#7c2d12" },
        warn: colors.amber[500],
        ...colors.sky,
      },
      fontFamily: {
        sans: ["var(--font-sans)", ...defaultTheme.fontFamily.sans],
        display: ["Brand Display", "serif"],
      },
      fontSize: {
        hero: ["3.5rem", { lineHeight: "1.05", letterSpacing: "-0.02em", fontWeight: "700" }],
        note: ["0.8125rem", "1.25rem"],
        fluid: "clamp(1.5rem, 4vw, 2.5rem)",
      },
      spacing: { 18: "4.5rem", gutter: "24px" },
      borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
      boxShadow: { card: "0 1px 2px hsl(var(--foreground) / 0.08)", lift: ["0 2px 4px rgba(0,0,0,.1)", "0 8px 16px rgba(0,0,0,.1)"] },
    },
  },
  plugins: [require("tailwindcss-animate")],
} satisfies Config

export default config
