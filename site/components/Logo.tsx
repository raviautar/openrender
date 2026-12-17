export function Mark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="2" y="2" width="28" height="28" rx="8" fill="#3d6df2" />
      <circle cx="12.5" cy="12.5" r="3.6" fill="none" stroke="#fff" strokeWidth="2.4" />
      <path d="M18 21.5h5.5M20.75 18.75v5.5" stroke="#d9e8ff" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export function BigMark({ className }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 32 32" aria-hidden="true">
      <rect x="1" y="1" width="30" height="30" rx="8.5" fill="currentColor" />
      <circle cx="12.5" cy="12.5" r="3.6" fill="none" stroke="var(--bg)" strokeWidth="2.4" />
      <path d="M18 21.5h5.5M20.75 18.75v5.5" stroke="var(--bg)" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}
