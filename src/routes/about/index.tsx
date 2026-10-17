/** About PsyArXiv: what it is, who runs it, and this new platform. */
import { Link } from 'react-router'

import { PageHeader } from '~/components/ui'

export default function About() {
  return (
    <div className="page max-w-3xl py-8">
      <PageHeader
        eyebrow="About"
        title="PsyArXiv"
        subtitle="A free, community-led preprint service for the psychological sciences."
      />

      <div className="card border-brand-200 bg-brand-50 text-ink-soft mb-8 p-4 text-sm">
        <strong className="text-ink">You are looking at a prototype of the new platform.</strong>{' '}
        PsyArXiv's live service is still at{' '}
        <a className="link" href="https://osf.io/preprints/psyarxiv">
          osf.io/preprints/psyarxiv
        </a>
        . The catalog here is a recent copy of it; submissions made here are for evaluating the new
        workflow and are not published to the live service.
      </div>

      <div className="prose-body">
        <h2>What PsyArXiv is</h2>
        <p>
          PsyArXiv hosts preprints, postprints and other work across psychology and its neighbouring
          fields. Posting is free, reading is free, and every submission is checked by a volunteer
          moderator before it appears, usually within 24 to 72 hours. Since 2016 researchers have
          shared more than 55,000 works here.
        </p>
        <p>
          Moderation is a check of fit and completeness, not peer review: moderators confirm that a
          submission is scholarly work in the psychological sciences, that its metadata matches the
          manuscript, and that it meets the posting guidelines.{' '}
          <Link to="/about/workflow">How moderation works</Link> sets out every state a submission
          can be in and who can move it.
        </p>

        <h2>Who runs it</h2>
        <p>
          PsyArXiv is owned and run by the{' '}
          <a href="https://improvingpsych.org">
            Society for the Improvement of Psychological Science
          </a>{' '}
          (SIPS). Policy is set by the PsyArXiv Scientific Advisory Board, whose members are
          approved by the SIPS Executive Committee, and a Member Advisory Board of supporting
          institutions and librarians helps sustain the service. Moderators are volunteers.
        </p>

        <h2>The new platform</h2>
        <p>
          PsyArXiv is moving from the Open Science Framework to a platform built and hosted by{' '}
          <a href="https://www.knowledgefutures.org">Knowledge Futures</a>, a non-profit that builds
          open infrastructure for research communities. The code is open source. SIPS keeps every
          decision about policy, moderation and the data, and PsyArXiv will register its own DOIs
          with Crossref.
        </p>
        <p>What changes for readers and researchers:</p>
        <ul>
          <li>
            <Link to="/help/search">Search</Link> with Boolean operators, exact phrases, truncation
            and field limits, and export results to RIS, BibTeX or CSV for systematic reviews.
          </li>
          <li>
            An <Link to="/api">open API</Link> with no key, and yearly bulk downloads of the whole
            catalog.
          </li>
          <li>
            Each version of a preprint keeps its own DOI and date, and a preprint's first-posted
            date never moves.
          </li>
          <li>
            A moderation workflow designed with the PsyArXiv moderators, with no preselected
            decisions.
          </li>
        </ul>
        <p>
          Existing preprint links and DOIs will keep working: old OSF addresses will redirect to the
          same preprint here.
        </p>

        <h2>Contact</h2>
        <p>
          For questions about PsyArXiv, write to{' '}
          <a href="mailto:psyarxiv@improvingpsych.org">psyarxiv@improvingpsych.org</a>. Institutions
          interested in supporting PsyArXiv can reach the fundraising team at{' '}
          <a href="mailto:psyarxiv_funding@improvingpsych.org">
            psyarxiv_funding@improvingpsych.org
          </a>
          .
        </p>
      </div>
    </div>
  )
}
