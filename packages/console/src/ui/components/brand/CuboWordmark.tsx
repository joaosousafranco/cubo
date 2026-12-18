/** The Cubo wordmark, drawn rather than typed so it looks the same everywhere; it takes the text colour. */
export function CuboWordmark({ className }: { className?: string }) {
  return (
    <svg viewBox="-2 0 164 60" className={className} aria-hidden data-brand="wordmark">
      <g
        fill="none"
        stroke="currentColor"
        strokeWidth={8}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M27.9 28.1A14 14 0 1 0 27.9 47.9" />
        <path d="M44 24V38a14 14 0 0 0 28 0M72 24V52" />
        <path d="M86 6V52" />
        <circle cx="100" cy="38" r="14" />
        <circle cx="140" cy="38" r="14" />
      </g>
    </svg>
  );
}
