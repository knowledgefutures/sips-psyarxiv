/**
 * The deployed database or bucket a terminal tool writes to: production's or staging's, by name. There is no default: production's
 * only with `--production`, any other (staging's) by `PSYARXIV_D1` or `PSYARXIV_BUCKET`. A tool
 * that once fell back to production when the variable was forgotten could rewrite the live site.
 */
export const PRODUCTION = { d1: 'kf-sips-psyarxiv--db', bucket: 'kf-sips-psyarxiv' }
const STAGING = { d1: 'kf-sips-psyarxiv--staging--db', bucket: 'kf-sips-psyarxiv--staging' }

const VARIABLE = { d1: 'PSYARXIV_D1', bucket: 'PSYARXIV_BUCKET' }

/** @param {'d1' | 'bucket'} kind */
export function remoteTarget(kind, argv = process.argv, env = process.env) {
  const named = env[VARIABLE[kind]]
  const production = argv.includes('--production')
  if (named && production) {
    fail(`Pass --production or set ${VARIABLE[kind]}, not both.`)
  }
  if (named === PRODUCTION[kind]) return { name: named, production: true }
  // Only staging's by name: a binding name or another alias could be production's under a
  // name this check doesn't know.
  if (named && named !== STAGING[kind]) {
    fail(`${VARIABLE[kind]}=${named} is not staging's (${STAGING[kind]}) or production's.`)
  }
  if (named) return { name: named, production: false }
  if (production) return { name: PRODUCTION[kind], production: true }
  fail(
    `Say which ${kind === 'd1' ? 'database' : 'bucket'}: --production for production's, ` +
      `or ${VARIABLE[kind]}=<name> for another (staging's is ${STAGING[kind]}).`,
  )
}

function fail(message) {
  console.error(message)
  process.exit(1)
}
