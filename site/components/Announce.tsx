"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** The strip above the nav, on the home page only. It scrolls away; the nav rides up into its place. */
export function Announce() {
  if (usePathname() !== "/") return null;
  return (
    <span className="when-out">
      <div className="announce">
        Hosted renders are here: sign in and your agent&apos;s work lives online, visible only to you.
        <Link href="/signup">Start free ›</Link>
      </div>
    </span>
  );
}
