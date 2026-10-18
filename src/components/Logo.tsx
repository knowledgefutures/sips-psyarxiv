/**
 * The PsyArXiv logo as SVG: three crimson squares in an L (Ψ above, A and X below) and the
 * wordmark. Rebuilt from the original PNG so it works on any background: the squares stay
 * crimson, the wordmark takes `currentColor` and the look's heading font, so the same mark
 * sits on the dark Classic header, the white Minimal one and the black Archive one.
 * public/brand/psyarxiv-logo.svg is the standalone file.
 */
export function Logo({
  className = 'h-8 w-auto',
  mark = false,
  title = 'PsyArXiv',
}: {
  className?: string
  /** Just the squares, for tight spaces. */
  mark?: boolean
  title?: string
}) {
  const glyph = {
    fill: '#ffffff',
    fontFamily: 'var(--font-display), Georgia, serif',
    fontSize: 20,
    textAnchor: 'middle' as const,
  }
  return (
    <svg
      className={className}
      viewBox={mark ? '0 0 62 62' : '0 0 236 62'}
      role="img"
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>{title}</title>
      {/* The squares stay PsyArXiv crimson in every look: they are the brand mark. */}
      <g fill="#c1272d">
        <rect x="0" y="0" width="29" height="29" />
        <rect x="0" y="33" width="29" height="29" />
        <rect x="33" y="33" width="29" height="29" />
      </g>
      <text x="14.5" y="21.5" {...glyph} fontSize={21}>
        Ψ
      </text>
      <text x="14.5" y="54" {...glyph} fontStyle="italic">
        A
      </text>
      <text x="47.5" y="54" {...glyph}>
        χ
      </text>
      {mark ? null : (
        <text
          x="70"
          y="56"
          fill="currentColor"
          style={{
            fontFamily: 'var(--font-display), Georgia, serif',
            fontSize: 38,
            letterSpacing: '-0.01em',
          }}
        >
          PsyArXiv
        </text>
      )}
    </svg>
  )
}
