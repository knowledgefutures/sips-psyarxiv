// Page counts with Gauge (kf/gauge@1) on readers' pages only: Gauge lists paths, and private ones carry ids.
declare global {
  interface Window {
    kf?: { track: (kind: string, name?: string, props?: Record<string, string>) => void }
  }
}

const PREPRINT = /^\/preprint\/([^/]+)\/v(\d+)(?:\.\d+)?$/

const COUNTED: RegExp[] = [
  /^\/$/,
  /^\/search$/,
  /^\/subjects(\/[^/]+)?$/,
  PREPRINT,
  /^\/authors\/[^/]+$/,
  /^\/stats$/,
  /^\/about(\/(accessibility|workflow|policies))?$/,
  /^\/faq$/,
  /^\/api(\/osf)?$/,
  /^\/help\/search$/,
  /^\/news(\/[^/]+)?$/,
]

function normalise(pathname: string): string {
  return pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
}

/** Whether Gauge counts a page: readers' pages yes; anything else, unknown paths included, no. */
export function countedPath(pathname: string): boolean {
  const path = normalise(pathname)
  return COUNTED.some((re) => re.test(path))
}

/** The page's `kf:subject`: `preprint:<id>_v<n>` for the version a preprint page shows. */
export function subjectFor(pathname: string): string | null {
  const m = PREPRINT.exec(normalise(pathname))
  return m ? `preprint:${m[1]}_v${Number(m[2])}` : null
}

export interface GaugePage {
  /** Add Gauge's script, which counts the page it loads on. */
  load: () => void
  /** Count a view of the current page. */
  track: () => void
  /** Set the `kf:subject` meta, or remove it (null). */
  setSubject: (subject: string | null) => void
}

/** Call with the path after each render: loads the script on the first counted page, then tracks. */
export function pageCounter(gauge: GaugePage): (pathname: string) => void {
  let loaded = false
  let last: string | null = null
  return (pathname) => {
    const path = normalise(pathname)
    if (path === last) return
    last = path
    const counted = countedPath(path)
    gauge.setSubject(counted ? subjectFor(path) : null)
    if (!counted) return
    if (loaded) {
      gauge.track()
    } else {
      loaded = true
      gauge.load()
    }
  }
}

function setSubject(subject: string | null) {
  const el = document.head.querySelector<HTMLMetaElement>('meta[name="kf:subject"]')
  if (!subject) {
    el?.remove()
    return
  }
  const meta = el ?? document.head.appendChild(document.createElement('meta'))
  meta.name = 'kf:subject'
  meta.content = subject
}

/** pageCounter for this document, with Gauge's script at `src`. */
export function gaugeCounter(src: string): (pathname: string) => void {
  return pageCounter({
    load: () => {
      if (document.querySelector('script[data-gauge]')) return
      const s = document.createElement('script')
      s.src = src
      s.async = true
      s.dataset.gauge = ''
      document.head.appendChild(s)
    },
    track: () => window.kf?.track('view'),
    setSubject,
  })
}
