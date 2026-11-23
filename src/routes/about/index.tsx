/** About PsyArXiv: what it is, who runs it, and this new platform. */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { Notice, Page, PageHeader } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface Member {
  id: string
  name: string
  url: string | null
}

/** SIPS's member institutions, kept by admins (Staff, Member institutions). Left out while the list is empty. */
function MemberInstitutions() {
  const { data } = useQuery({
    queryKey: ['members'],
    queryFn: () => apiGet<{ members: Member[] }>('/api/v1/members'),
    staleTime: 5 * 60_000,
  })
  if (!data?.members.length) return null
  return (
    <>
      <h2>Member institutions</h2>
      <p>
        These institutions support PsyArXiv financially and strategically through the Member
        Advisory Board.
      </p>
      <ul className="sm:columns-2">
        {data.members.map((m) => (
          <li key={m.id} className="break-inside-avoid">
            {m.url ? (
              <a href={m.url} target="_blank" rel="noreferrer">
                {m.name}
                <span className="sr-only"> (opens in a new tab)</span>
              </a>
            ) : (
              m.name
            )}
          </li>
        ))}
      </ul>
    </>
  )
}

export default function About() {
  return (
    <Page width="reading">
      <PageHeader
        title="PsyArXiv"
        subtitle="A free, moderated preprint service for the psychological sciences."
      />

      <Notice className="mb-8" title="This is a prototype of the new platform.">
        PsyArXiv's live service is still at{' '}
        <a className="link" href="https://osf.io/preprints/psyarxiv">
          osf.io/preprints/psyarxiv
        </a>
        . The catalog here is a recent copy of it; submissions made here are for evaluating the new
        workflow and are not published to the live service.
      </Notice>

      <div className="prose-body">
        <h2>What PsyArXiv is</h2>
        <p>
          PsyArXiv hosts preprints, postprints, and other scholarly work in psychology and related
          fields. All submissions are reviewed by a volunteer moderator before they are posted,
          usually within 24 to 72 hours. Since 2016, researchers have posted more than 55,000 works
          on PsyArXiv.
        </p>
        <p>
          Moderation is a check of fit and completeness, not peer review: moderators confirm that a
          submission is scholarly work in the psychological sciences, that its metadata matches the
          manuscript, and that it meets the posting guidelines.{' '}
          <Link to="/about/workflow">How moderation works</Link> lists the states a submission can
          be in and who may change them.
        </p>

        <h2>Governance</h2>
        <p>
          PsyArXiv is owned and run by the{' '}
          <a href="https://improvingpsych.org" target="_blank" rel="noreferrer">
            Society for the Improvement of Psychological Science
            <span className="sr-only"> (opens in a new tab)</span>
          </a>{' '}
          (SIPS). Policy is set by the PsyArXiv Scientific Advisory Board, whose members are
          approved by the SIPS Executive Committee, and a Member Advisory Board of supporting
          institutions and librarians helps sustain the service. Moderators are volunteers.
        </p>

        <MemberInstitutions />

        <h2>The new platform</h2>
        <p>
          PsyArXiv is moving from the Open Science Framework to a platform built and hosted by{' '}
          <a href="https://www.knowledgefutures.org">Knowledge Futures</a>, a non-profit that builds
          open infrastructure for research communities. The code is{' '}
          <a href="https://github.com/knowledgefutures/sips-psyarxiv">open source</a>. SIPS retains
          authority over policy, moderation, and the data, and PsyArXiv will register its own DOIs
          with Crossref.
        </p>
        <p>What changes for readers and researchers:</p>
        <ul>
          <li>
            <Link to="/help/search">Search</Link> with Boolean operators, exact phrases, truncation,
            and field limits, and export results to RIS, BibTeX, or CSV for systematic reviews.
          </li>
          <li>
            An <Link to="/api">open API</Link> that requires no key, and yearly bulk downloads of
            the full catalog.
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
          Existing preprint links and DOIs will continue to work. Old OSF addresses will redirect to
          the same preprint on this site.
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
    </Page>
  )
}
