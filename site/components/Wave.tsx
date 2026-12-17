/** Splits a label into letters so hover can run a small wave through it. Screen readers get the plain label. */
export function Wave({ children }: { children: string }) {
  return (
    <span className="wave" aria-label={children}>
      {Array.from(children).map((c, i) => (
        <span key={i} aria-hidden="true" style={{ ["--i" as string]: i }}>
          {c}
        </span>
      ))}
    </span>
  );
}
