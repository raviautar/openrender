"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** The strip above the nav, on the home page only. It scrolls away; the nav rides up into its place. */
export function Announce() {
  if (usePathname() !== "/") return null;
  return (
    <span className="when-out">
      <div className="announce">
        Psst: hosted renders are live. Sign in and your agent&apos;s work lives online, for your eyes only.
        <Link href="/signup">Take a look ›</Link>
      </div>
    </span>
  );
}
