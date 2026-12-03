/**
 * A reading page with its sections listed in a sidebar to the right of the text: Policies and
 * About. The list starts level with the text, stays in view as the reader scrolls, and marks the
 * section they are in; on narrow screens it sits above the text. The FAQ,
 * whose headings are long questions, keeps its own contents at the top (MarkdownPage).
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
  const body = <div className="[&_.prose-body>:first-child]:mt-0">{children}</div>
  if (!sections.length) {
    return (
      <div className="page py-8 sm:py-10">
        <div className="max-w-3xl">
          {header}
          {body}
        </div>
      </div>
    )
  }
  // The text keeps the reading width and position of other pages; the list sits to its right
  // from the first line of the text, and stays in view (Travis chose it, 2026-12-02).
  return (
    <div className="page py-8 sm:py-10">
      <div className="lg:grid lg:grid-cols-[minmax(0,48rem)_14rem] lg:grid-rows-[auto_1fr] lg:gap-x-12">
        <div className="lg:col-start-1 lg:row-start-1">{header}</div>
        <nav
          aria-labelledby="on-this-page-h"
          className="border-line mb-8 border-b pb-6 lg:col-start-2 lg:row-start-2 lg:mb-0 lg:border-b-0 lg:pb-0"
        >
          <div className="lg:sticky lg:top-[calc(6rem_+_var(--banner-h,0px))]">
            <TocList sections={sections} active={active} />
          </div>
        </nav>
        <div className="lg:col-start-1 lg:row-start-2">{body}</div>
      </div>
    </div>
  )
}

/** The heading and the links; `active` marks the section in view. */
function TocList({ sections, active }: { sections: DocSection[]; active: string | undefined }) {
  return (
    <>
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
    </>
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
