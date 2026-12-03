/** About PsyArXiv: what it is, how moderation works, who runs it, and the platform. */
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { DocLayout, type DocSection } from '~/components/public/DocLayout'
import { PageHeader } from '~/components/ui'
import { apiGet } from '~/lib/api-client'

interface Member {
  id: string
  name: string
  url: string | null
}

/** SIPS's member institutions, kept by admins (Staff, Member institutions). Left out while the list is empty. */
function useMembers() {
  return useQuery({
    queryKey: ['members'],
    queryFn: () => apiGet<{ members: Member[] }>('/api/v1/members'),
    staleTime: 5 * 60_000,
  })
}

function MemberInstitutions() {
  const { data } = useMembers()
  if (!data?.members.length) return null
  return (
    <>
      <h2 id="members">Member institutions</h2>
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
  const members = !!useMembers().data?.members.length
  const sections: DocSection[] = [
    { id: 'what', text: 'What PsyArXiv is' },
    { id: 'governance', text: 'Governance' },
    ...(members ? [{ id: 'members', text: 'Member institutions' }] : []),
    { id: 'platform', text: 'The platform' },
    { id: 'contact', text: 'Contact' },
  ]
  return (
    <DocLayout
      header={
        <PageHeader
          title="PsyArXiv"
          documentTitle="About"
          subtitle="A free, moderated preprint service for psychology."
        />
      }
      sections={sections}
    >
      <div className="prose-body">
        <h2 id="what">What PsyArXiv is</h2>
        <p>
          PsyArXiv hosts preprints, postprints, and other scholarly work in psychology and related
          fields. Since 2016, researchers have posted more than 55,000 works on PsyArXiv.
        </p>
        <p>
          PsyArXiv is a pre-moderation service: every submission is reviewed by a volunteer
          moderator before it is posted, usually within 24 to 72 hours. Until August 19, 2025, it
          was a post-moderation service, where preprints were posted first and checked afterward, so
          preprints from that time that did not meet the policies were withdrawn rather than
          rejected.
        </p>
        <p>
          Moderation is a check of fit and completeness, not peer review: moderators confirm that a
          submission is scholarly work in psychology, that its metadata matches the manuscript, and
          that it meets the <Link to="/about/policies">policies</Link>. Where moderators have little
          experience in a topic, or when a submission is a review, an opinion piece, a commentary,
          or similar work, they check the authors' publication history to make sure it is grounded
          in scientific expertise in psychology.{' '}
          <Link to="/about/workflow">How moderation works</Link> lists the states a submission can
          be in and who may change them, and the <Link to="/about/faq">FAQ</Link> answers common
          questions.
        </p>

        <h2 id="governance">Governance</h2>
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

        <h2 id="platform">The platform</h2>
        <p>
          PsyArXiv was hosted on the Open Science Framework from 2016 to 2026. It now runs on a
          platform built and hosted by{' '}
          <a href="https://www.knowledgefutures.org">Knowledge Futures</a>, a nonprofit that builds
          open infrastructure for research communities. The code is{' '}
          <a href="https://github.com/knowledgefutures/sips-psyarxiv">open source</a>. SIPS retains
          authority over policy, moderation, and the data, and PsyArXiv will register its own DOIs
          with Crossref.
        </p>
        <p>For readers and researchers, the platform offers:</p>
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
          Every preprint posted on OSF came across with its versions, DOIs, and dates. Existing
          preprint links and DOIs continue to work, and OSF addresses for PsyArXiv preprints will
          lead to the same preprint here.
        </p>

        <h2 id="contact">Contact</h2>
        <p>
          For questions about PsyArXiv, or feedback on the service or its content, write to{' '}
          <a href="mailto:psyarxiv@improvingpsych.org">psyarxiv@improvingpsych.org</a>. Institutions
          interested in supporting PsyArXiv can reach the fundraising team at{' '}
          <a href="mailto:psyarxiv_funding@improvingpsych.org">
            psyarxiv_funding@improvingpsych.org
          </a>
          .
        </p>
        <p>
          To follow new preprints, the{' '}
          <a href="https://bsky.app/profile/psyarxivbot.bsky.social">PsyArXiv bot on Bluesky</a>{' '}
          posts a link to each one.
        </p>
      </div>
    </DocLayout>
  )
}
