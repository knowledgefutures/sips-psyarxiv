/** Previous / next paging for the history lists, with the range shown. */
export function Pager({
  page,
  perPage,
  total,
  more = false,
  maxPage,
  onPage,
}: {
  page: number
  perPage: number
  total: number
  /** The total was counted only this far: "of 5,000+". */
  more?: boolean
  /** The furthest page the list serves, when it stops short of the total. */
  maxPage?: number
  onPage: (page: number) => void
}) {
  const last = Math.min(maxPage ?? Infinity, Math.max(1, Math.ceil(total / perPage)))
  if (total <= perPage) return null
  const from = (page - 1) * perPage + 1
  const to = Math.min(total, page * perPage)
  return (
    <nav aria-label="Pages" className="mt-4 flex items-center justify-between gap-3 text-sm">
      <span className="text-muted tabular-nums">
        {from.toLocaleString('en')}–{to.toLocaleString('en')} of {total.toLocaleString('en')}
        {more ? '+' : ''}
      </span>
      <span className="flex gap-2">
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={page <= 1}
          onClick={() => onPage(page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={page >= last}
          onClick={() => onPage(page + 1)}
        >
          Next
        </button>
      </span>
    </nav>
  )
}
