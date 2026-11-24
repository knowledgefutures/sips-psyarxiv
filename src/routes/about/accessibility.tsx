/**
 * Accessibility statement (beta feedback #162; WCAG 2 AA is a funder requirement). Says what the
 * site does, where it falls short, and how to report a barrier. It claims no formal conformance:
 * no independent audit has been done yet.
 */
import { Page, PageHeader } from '~/components/ui'

export default function Accessibility() {
  return (
    <Page width="reading">
      <PageHeader
        eyebrow="About"
        title="Accessibility"
        subtitle="PsyArXiv aims to be usable by everyone, and to meet the Web Content Accessibility Guidelines (WCAG) 2.2 at level AA."
      />
      <div className="prose-body">
        <h2>What we do</h2>
        <ul>
          <li>
            Every form control has a label, and errors are announced as text, not by color alone.
          </li>
          <li>
            Every page works with a keyboard, with a visible focus outline and a link to skip to the
            main content.
          </li>
          <li>Text and interface colors are checked for contrast.</li>
          <li>Headings are in order, and images that carry meaning have text alternatives.</li>
          <li>
            The site's code is checked automatically against a set of accessibility rules as it is
            developed.
          </li>
        </ul>

        <h2>Known limitations</h2>
        <ul>
          <li>
            Manuscripts are supplied by their authors. A PDF or Word file may lack headings, tagged
            structure, or alternative text, and we cannot fix it on the author's behalf.
          </li>
          <li>
            The preview of Word and Markdown manuscripts is converted in the browser and may not
            keep every heading and table of the original.
          </li>
          <li>Charts on the Statistics page are also available as numbers through the API.</li>
          <li>The site has not yet had an independent accessibility audit.</li>
        </ul>

        <h2>Report a barrier</h2>
        <p>
          If something on PsyArXiv is hard or impossible for you to use, please write to{' '}
          <a href="mailto:psyarxiv@improvingpsych.org">psyarxiv@improvingpsych.org</a> with the page
          and what happened. We will reply and, where we can, fix it or provide what you need in
          another form.
        </p>

        <p className="text-muted text-sm">This statement was last reviewed in November 2026.</p>
      </div>
    </Page>
  )
}
