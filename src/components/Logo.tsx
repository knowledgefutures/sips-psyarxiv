/**
 * The PsyArXiv logo as SVG (its geometry is in shared/logo.ts). The squares keep the original's
 * red and the letters stay white; the wordmark takes `currentColor`, so the same mark sits on the
 * dark header and on white.
 */
import {
  LETTERS,
  LOGO_RED,
  LOGO_VIEWBOX,
  MARK_VIEWBOX,
  SQUARE_SIZE,
  SQUARES,
  WORDMARK,
  WORDMARK_AT,
} from '~/shared/logo'

const SQUARE_RECTS = (
  <g fill={LOGO_RED}>
    {SQUARES.map(([x, y]) => (
      <rect key={`${x}-${y}`} x={x} y={y} width={SQUARE_SIZE} height={SQUARE_SIZE} />
    ))}
  </g>
)

export function Logo({
  className = 'h-9 w-auto',
  mark = false,
  title = 'PsyArXiv',
}: {
  className?: string
  /** Just the squares, for tight spaces. */
  mark?: boolean
  title?: string
}) {
  return (
    <svg
      className={className}
      viewBox={mark ? MARK_VIEWBOX : LOGO_VIEWBOX}
      role="img"
      aria-label={title}
      xmlns="http://www.w3.org/2000/svg"
    >
      <title>{title}</title>
      {SQUARE_RECTS}
      <path fill="#ffffff" d={LETTERS} />
      {mark ? null : <path fill="currentColor" d={WORDMARK} transform={WORDMARK_AT} />}
    </svg>
  )
}
