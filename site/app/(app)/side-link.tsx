"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

// A sidebar link that knows when it's the page you're on.
export function SideLink({ href, children }: { href: string; children: React.ReactNode }) {
  const here = usePathname() === href;
  return (
    <Link href={href} className="app-side-item" aria-current={here ? "page" : undefined}>
      {children}
    </Link>
  );
}
