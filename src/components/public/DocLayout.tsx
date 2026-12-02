/**
 * A reading page with its sections listed in a left sidebar: Policies and About. On wide
 * screens the list starts level with the text, below the title, stays in view as the reader
 * scrolls, and marks the section they are in; on narrow ones it sits above the text. Pages whose headings are long questions (the FAQ) keep
 * their contents at the top instead (LegalPage).
 */
import { useEffect, useState, type ReactNode } from 'react'

export interface DocSection {
  id: string
  text: string
}

export function DocLayout({
  header,
  sections,
  children,
}: {
  header: ReactNode
  sections: DocSection[]
  children: ReactNode
}) {
  const active = useActiveSection(sections)
  return (
    <div className="page py-8 sm:py-10">
      <div className="lg:grid lg:grid-cols-[14rem_minmax(0,48rem)] lg:grid-rows-[auto_1fr] lg:gap-x-12">
        <div className="lg:col-start-2 lg:row-start-1">{header}</div>
        {sections.length ? (
          <nav
            aria-labelledby="on-this-page-h"
            className="border-line mb-8 border-b pb-6 lg:col-start-1 lg:row-start-2 lg:mb-0 lg:border-b-0 lg:pb-0"
          >
            <div className="lg:sticky lg:top-[calc(6rem_+_var(--banner-h,0px))]">
              <h2
                id="on-this-page-h"
                className="text-muted mb-2 text-xs font-semibold tracking-wide uppercase"
              >
                On this page
              </h2>
              <ul className="space-y-0.5 text-sm">
                {sections.map((s) => {
                  const here = s.id === active
                  return (
                    <li key={s.id}>
                      <a
                        href={`#${s.id}`}
                        aria-current={here ? 'location' : undefined}
                        className={`-ml-3 block border-l-2 py-1 pl-3 no-underline hover:underline ${
                          here
                            ? 'border-brand-600 text-ink font-medium'
                            : 'text-ink-soft hover:text-ink border-transparent'
                        }`}
                      >
                        {s.text}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </div>
          </nav>
        ) : null}
        <div className="lg:col-start-2 lg:row-start-2 [&_.prose-body>:first-child]:mt-0">
          {children}
        </div>
      </div>
    </div>
  )
}

/** The section whose heading the reader last scrolled past, or the first. */
function useActiveSection(sections: DocSection[]): string | undefined {
  const [active, setActive] = useState<string | undefined>(sections[0]?.id)
  const key = sections.map((s) => s.id).join(' ')
  useEffect(() => {
    const ids = key ? key.split(' ') : []
    if (!ids.length || typeof window === 'undefined') return
    const update = () => {
      // A heading counts once it is in the top quarter of the window.
      const line = window.innerHeight * 0.25
      let current = ids[0]
      for (const id of ids) {
        const el = document.getElementById(id)
        if (el && el.getBoundingClientRect().top <= line) current = id
      }
      // At the bottom of the page, the last section, even if its heading can't reach the line.
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2)
        current = ids.at(-1)
      setActive(current)
    }
    update()
    window.addEventListener('scroll', update, { passive: true })
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update)
      window.removeEventListener('resize', update)
    }
  }, [key])
  return active
}
