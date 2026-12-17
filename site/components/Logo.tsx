/**
 * OpenRender mark: an O that opens at the top right, with a rendered tile in the opening.
 * Drop-in for components/Logo.tsx: same exports (Mark, BigMark), same props.
 *
 * Mark    : colour, tuned for 14 to 40 px (nav, chat avatars, small badges).
 * BigMark : one colour (currentColor), the large geometry, for the footer and anywhere on a flat fill.
 * Gradient ids are shared on purpose: every Mark on a page draws the same gradients.
 */
export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="or-mark-ring" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#3d6df2" />
          <stop offset=".6" stopColor="#6564fb" />
          <stop offset="1" stopColor="#7b61ff" />
        </linearGradient>
        <linearGradient id="or-mark-tile" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#2f9ff0" />
          <stop offset="1" stopColor="#62c2fb" />
        </linearGradient>
      </defs>
      <path d="M46.12 31.36A17.5 17.5 0 1 1 32.64 17.88" stroke="url(#or-mark-ring)" strokeWidth="13.5" strokeLinecap="round" />
      <rect x="42.5" y="4" width="17.5" height="17.5" rx="5" fill="url(#or-mark-tile)" />
    </svg>
  );
}

export function BigMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M47.38 27.67A18.5 18.5 0 1 1 36.33 16.62" stroke="currentColor" strokeWidth="11.5" strokeLinecap="round" />
      <rect x="40" y="6" width="15" height="15" rx="4.5" fill="currentColor" />
    </svg>
  );
}
