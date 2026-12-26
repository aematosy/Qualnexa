/** Three run ticks closed by a check: many runs, one verdict. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <rect width="24" height="24" rx="6" fill="#2b5ce6" />
      <path d="M5.5 9.5v5M9 7v10" stroke="#fff" strokeOpacity=".62" strokeWidth="2" strokeLinecap="round" />
      <path d="m12.4 13 2.4 2.6 4.2-6.8" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
