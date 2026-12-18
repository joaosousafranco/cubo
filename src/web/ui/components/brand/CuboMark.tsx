/**
 * The Cubo mark: a cube seen corner-on, its three faces meeting at a hub, as the spokes of a wheel meet at its cubo.
 * The faces take the theme's brand indigos; the gaps take the colour behind the mark (--cubo-cut, the page by default).
 */
export function CuboMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden data-brand="mark">
      <path d="M32 6 54.5 19 32 32 9.5 19Z" fill="var(--cubo-top)" />
      <path d="M9.5 19 32 32V58L9.5 45Z" fill="var(--cubo-side)" />
      <path d="M32 32 54.5 19V45L32 58Z" fill="var(--cubo-shade)" />
      <path
        d="M32 32V58M32 32 9.5 19M32 32 54.5 19"
        fill="none"
        stroke="var(--cubo-cut, var(--background))"
        strokeWidth={3.6}
        strokeLinecap="round"
      />
      <circle cx="32" cy="32" r="8.6" fill="var(--cubo-cut, var(--background))" />
      <circle cx="32" cy="32" r="5.6" fill="var(--cubo-hub)" />
    </svg>
  );
}
