// shadcn/ui's default theme for Tailwind v3 (MIT, see shadcn/LICENSE): the colour names, the radius
// and the light and dark values of its "neutral" base colour.
const pair = (name) => ({ DEFAULT: `hsl(var(--${name}))`, foreground: `hsl(var(--${name}-foreground))` });

const light = {
  background: "0 0% 100%", foreground: "0 0% 3.9%",
  card: "0 0% 100%", "card-foreground": "0 0% 3.9%",
  popover: "0 0% 100%", "popover-foreground": "0 0% 3.9%",
  primary: "0 0% 9%", "primary-foreground": "0 0% 98%",
  secondary: "0 0% 96.1%", "secondary-foreground": "0 0% 9%",
  muted: "0 0% 96.1%", "muted-foreground": "0 0% 45.1%",
  accent: "0 0% 96.1%", "accent-foreground": "0 0% 9%",
  destructive: "0 84.2% 60.2%", "destructive-foreground": "0 0% 98%",
  border: "0 0% 89.8%", input: "0 0% 89.8%", ring: "0 0% 3.9%",
  "chart-1": "12 76% 61%", "chart-2": "173 58% 39%", "chart-3": "197 37% 24%", "chart-4": "43 74% 66%", "chart-5": "27 87% 67%",
  radius: "0.5rem",
};
const dark = {
  background: "0 0% 3.9%", foreground: "0 0% 98%",
  card: "0 0% 3.9%", "card-foreground": "0 0% 98%",
  popover: "0 0% 3.9%", "popover-foreground": "0 0% 98%",
  primary: "0 0% 98%", "primary-foreground": "0 0% 9%",
  secondary: "0 0% 14.9%", "secondary-foreground": "0 0% 98%",
  muted: "0 0% 14.9%", "muted-foreground": "0 0% 63.9%",
  accent: "0 0% 14.9%", "accent-foreground": "0 0% 98%",
  destructive: "0 62.8% 30.6%", "destructive-foreground": "0 0% 98%",
  border: "0 0% 14.9%", input: "0 0% 14.9%", ring: "0 0% 83.1%",
  "chart-1": "220 70% 50%", "chart-2": "160 60% 45%", "chart-3": "30 80% 55%", "chart-4": "280 65% 60%", "chart-5": "340 75% 55%",
};
const vars = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => ["--" + k, v]));

export const variables = { ":root": vars(light), ".dark": vars(dark) };

export const theme = {
  extend: {
    colors: {
      border: "hsl(var(--border))", input: "hsl(var(--input))", ring: "hsl(var(--ring))",
      background: "hsl(var(--background))", foreground: "hsl(var(--foreground))",
      primary: pair("primary"), secondary: pair("secondary"), destructive: pair("destructive"),
      muted: pair("muted"), accent: pair("accent"), popover: pair("popover"), card: pair("card"),
      chart: Object.fromEntries([1, 2, 3, 4, 5].map((n) => [n, `hsl(var(--chart-${n}))`])),
    },
    borderColor: { DEFAULT: "hsl(var(--border))" },
    borderRadius: { lg: "var(--radius)", md: "calc(var(--radius) - 2px)", sm: "calc(var(--radius) - 4px)" },
    keyframes: {
      "accordion-down": { from: { height: "0" }, to: { height: "var(--radix-accordion-content-height)" } },
      "accordion-up": { from: { height: "var(--radix-accordion-content-height)" }, to: { height: "0" } },
    },
    animation: { "accordion-down": "accordion-down 0.2s ease-out", "accordion-up": "accordion-up 0.2s ease-out" },
  },
};
