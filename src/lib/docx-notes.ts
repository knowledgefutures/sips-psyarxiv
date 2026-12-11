/**
 * Footnotes and endnotes in a converted Word file. mammoth writes each note reference as
 * `<sup><a href="#footnote-1" id="footnote-ref-1">[1]</a></sup>` and every note, footnotes then
 * endnotes, in one `<ol>` at the end with a link back to its reference. Here that list becomes a
 * Notes section with a heading, the references plain superscript numbers, and the back links
 * labeled, so a note (often the corresponding author's email) reads as part of the document.
 *
 * In-document links (`#id`) are rewritten to `about:srcdoc#id`: the preview is a srcdoc frame,
 * whose relative links resolve against the parent page's address, so a bare `#id` would load
 * the whole site into the frame instead of scrolling to the note.
 *
 * Runs on sanitized HTML, in the browser (DOMParser).
 */
const NOTE = 'li[id^="footnote-"], li[id^="endnote-"]'
const REF = 'a[id^="footnote-ref-"], a[id^="endnote-ref-"]'
const BACK = 'a[href^="#footnote-ref-"], a[href^="#endnote-ref-"]'

export function withNotes(html: string): string {
  const doc = new DOMParser().parseFromString(`<!doctype html><body>${html}</body>`, 'text/html')

  const lists: HTMLElement[] = []
  doc.querySelectorAll<HTMLLIElement>(NOTE).forEach((li) => {
    const ol = li.parentElement
    if (ol && ol.tagName === 'OL' && !lists.includes(ol)) lists.push(ol)
  })
  const first = lists[0]
  if (first) {
    const section = doc.createElement('section')
    section.className = 'notes'
    section.setAttribute('aria-labelledby', 'docx-notes')
    const heading = doc.createElement('h2')
    heading.id = 'docx-notes'
    heading.textContent = 'Notes'
    first.parentNode?.insertBefore(section, first)
    section.appendChild(heading)
    for (const ol of lists) section.appendChild(ol)
  }

  doc.querySelectorAll(REF).forEach((a) => {
    const n = (a.textContent ?? '').replace(/^\[|\]$/g, '')
    a.textContent = n
    a.setAttribute('aria-label', `Note ${n}`)
  })
  doc.querySelectorAll(BACK).forEach((a) => {
    a.textContent = '↩'
    a.setAttribute('aria-label', 'Back to the text')
  })
  doc.querySelectorAll('a[href^="#"]').forEach((a) => {
    a.setAttribute('href', `about:srcdoc${a.getAttribute('href')}`)
  })
  return doc.body.innerHTML
}
