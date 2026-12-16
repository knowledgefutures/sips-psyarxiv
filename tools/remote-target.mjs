/**
 * The deployed database or bucket a terminal tool writes to. There is no default: production's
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
  if (named) return { name: named, production: named === PRODUCTION[kind] }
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
