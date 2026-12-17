import Link from "next/link";
import type { ReactNode } from "react";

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
  if (href !== "/signup" && href !== "/signin") return link;
  const alt = signedIn === undefined ? (href === "/signup" ? { href: "/renders", label: "Your renders" } : null) : signedIn;
  return (
    <Swap
      out={link}
      in={
        alt && (
          <Link href={alt.href} className={className}>
            {alt.label}
            {href === "/signup" && <span className="arrow"> →</span>}
          </Link>
        )
      }
    />
  );
}
