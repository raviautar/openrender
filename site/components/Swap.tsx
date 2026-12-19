import Link from "next/link";
import type { ReactNode } from "react";
import { safeNext } from "@/lib/supabase/next-path.mjs";

/**
 * Shows `out` to signed-out visitors and `in` to signed-in ones. The page stays static: an inline script in the
 * root layout puts `authed` on <html> before first paint when the session cookie is there, and CSS picks the side.
 */
export function Swap({ out, in: inside }: { out: ReactNode; in?: ReactNode }) {
  return (
    <>
      <span className="when-out">{out}</span>
      {inside && <span className="when-in">{inside}</span>}
    </>
  );
}

/**
 * A call to action that knows the visitor: "Start free" (to /signup) becomes "Your renders", and a sign-in link
 * becomes the `signedIn` fallback or disappears.
 */
export function CtaLink({
  href,
  className,
  children,
  signedIn,
}: {
  href: string;
  className?: string;
  children: ReactNode;
  signedIn?: { href: string; label: ReactNode } | null;
}) {
  const link = (
    <Link href={href} className={className}>
      {children}
    </Link>
  );
  const [path, query = ""] = href.split("?");
  if (path !== "/signup" && path !== "/signin") return link;
  // /signup?next=/connect: signed in, go straight to /connect under the same label.
  const nextOk = safeNext(new URLSearchParams(query).get("next"), "") || null;
  const alt =
    signedIn !== undefined ? signedIn : nextOk ? { href: nextOk, label: children } : path === "/signup" ? { href: "/renders", label: "Your renders" } : null;
  return (
    <Swap
      out={link}
      in={
        alt && (
          <Link href={alt.href} className={className}>
            {alt.label}
            {path === "/signup" && !nextOk && <span className="arrow"> →</span>}
          </Link>
        )
      }
    />
  );
}
