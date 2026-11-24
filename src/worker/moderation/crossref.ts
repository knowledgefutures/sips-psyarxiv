/**
 * The Crossref deposit a version would send (crum Q4: "what metadata actually reaches
 * Crossref is unknown" — so show it). A `posted_content` record of type `preprint` in the
 * 5.3.1 schema, with ORCIDs on contributors, a JATS abstract, the licence as an access
 * indicator, and the link to the previous version's DOI.
 *
 * A preview only: PsyArXiv takes over its own DOI prefix at launch, and deposits start then.
 */

function x(s: string | null | undefined): string {
  return (s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

export interface CrossrefInput {
  doi: string
  url: string
  title: string
  abstract: string | null
  postedAt: Date
  authors: {
    name: string
    orcid: string | null
    affiliation: string | null
    affiliationRor?: string | null
  }[]
  licenseUrl: string | null
  previousDoi: string | null
  publicationDoi: string | null
  batchId: string
}

/** "Jane Q. Smith" → given "Jane Q.", surname "Smith". Crossref requires a surname. */
function splitName(name: string): { given: string | null; surname: string } {
  const parts = name.trim().split(/\s+/)
  if (parts.length < 2) return { given: null, surname: parts[0] ?? name }
  const surname = parts.pop()!
  return { given: parts.join(' '), surname }
}

export function crossrefXml(i: CrossrefInput): string {
  const contributors = i.authors
    .map((a, n) => {
      const { given, surname } = splitName(a.name)
      return [
        `        <person_name sequence="${n === 0 ? 'first' : 'additional'}" contributor_role="author">`,
        given ? `          <given_name>${x(given)}</given_name>` : null,
        `          <surname>${x(surname)}</surname>`,
        a.affiliation
          ? `          <affiliations><institution><institution_name>${x(a.affiliation)}</institution_name>${
              a.affiliationRor
                ? `<institution_id type="ror">${x(a.affiliationRor)}</institution_id>`
                : ''
            }</institution></affiliations>`
          : null,
        a.orcid
          ? `          <ORCID authenticated="false">https://orcid.org/${x(a.orcid)}</ORCID>`
          : null,
        '        </person_name>',
      ]
        .filter(Boolean)
        .join('\n')
    })
    .join('\n')

  const relations = [
    i.previousDoi
      ? `          <rel:intra_work_relation relationship-type="isVersionOf" identifier-type="doi">${x(i.previousDoi)}</rel:intra_work_relation>`
      : null,
    i.publicationDoi
      ? `          <rel:intra_work_relation relationship-type="isPreprintOf" identifier-type="doi">${x(i.publicationDoi)}</rel:intra_work_relation>`
      : null,
  ].filter(Boolean)

  const abstract = i.abstract
    ? `      <jats:abstract>\n${i.abstract
        .split(/\n{2,}/)
        .map((p) => `        <jats:p>${x(p.trim())}</jats:p>`)
        .join('\n')}\n      </jats:abstract>\n`
    : ''

  return `<?xml version="1.0" encoding="UTF-8"?>
<doi_batch version="5.3.1" xmlns="http://www.crossref.org/schema/5.3.1"
  xmlns:jats="http://www.ncbi.nlm.nih.gov/JATS1"
  xmlns:ai="http://www.crossref.org/AccessIndicators.xsd"
  xmlns:rel="http://www.crossref.org/relations.xsd">
  <head>
    <doi_batch_id>${x(i.batchId)}</doi_batch_id>
    <timestamp>${i.postedAt.getTime()}</timestamp>
    <depositor>
      <depositor_name>PsyArXiv</depositor_name>
      <email_address>psyarxiv@improvingpsych.org</email_address>
    </depositor>
    <registrant>Society for the Improvement of Psychological Science</registrant>
  </head>
  <body>
    <posted_content type="preprint" language="en">
      <group_title>Psychology</group_title>
      <contributors>
${contributors}
      </contributors>
      <titles>
        <title>${x(i.title)}</title>
      </titles>
      <posted_date>
        <month>${i.postedAt.getUTCMonth() + 1}</month>
        <day>${i.postedAt.getUTCDate()}</day>
        <year>${i.postedAt.getUTCFullYear()}</year>
      </posted_date>
${abstract}${
    i.licenseUrl
      ? `      <ai:program name="AccessIndicators">
        <ai:license_ref applies_to="vor">${x(i.licenseUrl)}</ai:license_ref>
      </ai:program>
`
      : ''
  }${
    relations.length
      ? `      <rel:program>
        <rel:related_item>
${relations.join('\n')}
        </rel:related_item>
      </rel:program>
`
      : ''
  }      <doi_data>
        <doi>${x(i.doi)}</doi>
        <resource>${x(i.url)}</resource>
      </doi_data>
    </posted_content>
  </body>
</doi_batch>
`
}
