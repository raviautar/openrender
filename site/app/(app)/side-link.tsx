"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";

// A sidebar link that knows when it's the page you're on. Its page is fetched ahead once a pointer, a finger or the
// keyboard is on it, not with every open of Your renders.
export function SideLink({ href, children }: { href: string; children: React.ReactNode }) {
  const here = usePathname() === href, [near, setNear] = useState(false), come = () => setNear(true);
  return (
    <Link href={href} prefetch={near ? null : false} onPointerEnter={come} onTouchStart={come} onFocus={come} className="app-side-item" aria-current={here ? "page" : undefined}>
      {children}
    </Link>
  );
}
