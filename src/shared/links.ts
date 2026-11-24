/**
 * Whether a data, preregistration or materials link is a DOI or points at a repository that
 * keeps its links working. Others get a warning on the Statements step, not a block (beta
 * feedback #145): a lab page or a Google Drive folder tends to move or disappear.
 */
const STABLE_HOSTS = [
  'doi.org',
  'dx.doi.org',
  'hdl.handle.net',
  'n2t.net',
  'identifiers.org',
  'osf.io',
  'zenodo.org',
  'figshare.com',
  'datadryad.org',
  'dataverse.harvard.edu',
  'dataverse.nl',
  'dataverse.no',
  'borealisdata.ca',
  'researchbox.org',
  'aspredicted.org',
  'clinicaltrials.gov',
  'crd.york.ac.uk',
  'socialscienceregistry.org',
  'archive.softwareheritage.org',
  'psycharchives.org',
  'openneuro.org',
  'icpsr.umich.edu',
  'reshare.ukdataservice.ac.uk',
]

export function isStableLink(link: string): boolean {
  let u: URL
  try {
    u = new URL(link)
  } catch {
    return false
  }
  const host = u.hostname.toLowerCase().replace(/^www\./, '')
  // A DOI pasted with its resolver under any host (e.g. a publisher's /doi/10.… path) still names a DOI.
  if (/(^|\/)10\.\d{4,9}\//.test(u.pathname)) return true
  return (
    STABLE_HOSTS.includes(host) || host.endsWith('.figshare.com') || host.endsWith('.zenodo.org')
  )
}
