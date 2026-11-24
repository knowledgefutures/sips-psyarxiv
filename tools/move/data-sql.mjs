#!/usr/bin/env node
/**
 * Every row of a local copy of a D1 database as INSERTs that D1 accepts, for loading it into
 * another (planning: console-deploy-plan.md §6).
 *
 *   node tools/move/data-sql.mjs prod.db > data.sql
 *
 * Instead of sqlite3's `.dump --data-only`, which since SQLite 3.4x writes text holding a
 * newline or tab as `unistr('…')`, a function D1 refuses ("not authorized to use function:
 * unistr"). `quote()` writes the same text as a plain literal. Left out: SQLite's and D1's own
 * tables, `d1_migrations` (the new database has its own), the search index (`preprints_fts`
 * and its shadow tables), which is rebuilt from Staff → Bulk data, and `catalog_aggregates`,
 * which is emptied last instead: a page read during the import computes and stores a figure
 * from the rows loaded so far (catalog/aggregates.ts), and the next read computes it again.
 */
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const source = process.argv[2]
if (!source) {
  console.error('usage: node tools/move/data-sql.mjs prod.db > data.sql')
  process.exit(1)
}
const db = new DatabaseSync(resolve(source), { readOnly: true })

const tables = db
  .prepare(
    `SELECT name FROM sqlite_master WHERE type = 'table'
       AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\'
       AND name NOT IN ('d1_migrations', 'catalog_aggregates') AND name NOT LIKE 'preprints\\_fts%' ESCAPE '\\'
     ORDER BY rowid`,
  )
  .all()
  .map((t) => t.name)

const out = process.stdout
const write = (line) => {
  if (!out.write(line + '\n')) return new Promise((r) => out.once('drain', r))
}

// Tables come in creation order; a foreign key to a later one is checked at the end.
await write('PRAGMA defer_foreign_keys = on;')
const counts = {}
for (const table of tables) {
  const columns = db
    .prepare(`SELECT name FROM pragma_table_info(?)`)
    .all(table)
    .map((c) => c.name)
  const list = columns.map((c) => `"${c}"`).join(', ')
  const values = columns.map((c) => `quote("${c}")`).join(` || ', ' || `)
  const rows = db
    .prepare(
      `SELECT 'INSERT INTO "${table}" (${list}) VALUES (' || ${values} || ');' AS s FROM "${table}"`,
    )
    .iterate()
  let n = 0
  for (const { s } of rows) {
    await write(s)
    n++
  }
  counts[table] = n
}
await write('DELETE FROM catalog_aggregates;')
console.error(JSON.stringify(counts, null, 1))
