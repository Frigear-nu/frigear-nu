import { existsSync } from 'node:fs'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, relative } from 'node:path'
import { DOCS, nuxtConfigs, type Migration } from '../upgrade/migrate.ts'

type Dialect = 'sqlite' | 'postgresql'
const DIALECTS: Dialect[] = ['sqlite', 'postgresql']

/** The drizzle imports and the `users` extension that re-declares the dropped columns, per dialect. */
const DIALECT_SOURCE: Record<Dialect, { module: string, table: string, flag: string, columns: string }> = {
  sqlite: {
    module: 'drizzle-orm/sqlite-core',
    table: 'sqliteTable',
    flag: 'integer',
    columns: 'integer({ mode: \'boolean\' }).notNull().default(false)',
  },
  postgresql: {
    module: 'drizzle-orm/pg-core',
    table: 'pgTable',
    flag: 'boolean',
    columns: 'boolean().notNull().default(false)',
  },
}

const INDEX = 'users_people_number_idx'

/** The names an extension file of `dialect` imports from drizzle for the block. */
const neededImports = (dialect: Dialect, withIndex: boolean) => {
  const { table, flag } = DIALECT_SOURCE[dialect]
  return [table, 'text', flag, ...(withIndex ? ['index'] : [])]
}

/**
 * The `users` export of `server/db/extend.<dialect>.ts` with the columns users 4.0.0 dropped. The keys are the ones the
 * package used, so the app's drizzle `casing` turns them into the same SQL names its migrations already have.
 */
export const usersExtensionBlock = (dialect: Dialect, withIndex = true) => {
  const { table, columns } = DIALECT_SOURCE[dialect]
  return [
    '// The people number and media opt-outs @frigear-nu/users dropped in 4.0.0: the app keeps them (and their data).',
    `export const users = ${table}('users', {`,
    '  peopleNumber: text(),',
    `  photoOptOut: ${columns},`,
    `  tagOptOut: ${columns},`,
    withIndex ? `}, t => [\n  index('${INDEX}').on(t.peopleNumber),\n])` : '})',
    '',
  ].join('\n')
}

/** A new `server/db/extend.<dialect>.ts` holding only the block. */
const newExtensionFile = (dialect: Dialect, withIndex: boolean) =>
  `import { ${[...neededImports(dialect, withIndex)].sort().join(', ')} } from '${DIALECT_SOURCE[dialect].module}'\n\n${usersExtensionBlock(dialect, withIndex)}`

const escapeRE = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * `text` (an existing extension file) with the block appended and the drizzle imports it needs added, or `undefined`
 * when that is not safe: the file already exports `users`, or imports a needed name under an alias.
 */
export const mergeUsersExtension = (text: string, dialect: Dialect, withIndex = true): string | undefined => {
  if (/\bexport\s+(?:const|let|var|function)\s+users\b/.test(text) || /\bexport\s*\{[^}]*\busers\b[^}]*\}/.test(text)) return undefined
  const { module } = DIALECT_SOURCE[dialect]
  const needed = neededImports(dialect, withIndex)
  const importRE = new RegExp(`^import\\s*\\{([^}]*)\\}\\s*from\\s*(['"])${escapeRE(module)}\\2;?[ \\t]*$`, 'm')
  const existing = importRE.exec(text)
  let merged: string
  if (existing) {
    const specifiers = existing[1]!.split(',').map(part => part.trim()).filter(Boolean)
    if (specifiers.some(specifier => /\bas\b/.test(specifier) && needed.includes(specifier.split(/\s+as\s+/)[0]!))) return undefined
    const names = [...new Set([...specifiers, ...needed])].sort()
    merged = `${text.slice(0, existing.index)}import { ${names.join(', ')} } from ${existing[2]}${module}${existing[2]}${text.slice(existing.index + existing[0].length)}`
  }
  else {
    const line = `import { ${[...needed].sort().join(', ')} } from '${module}'\n`
    const imports = [...text.matchAll(/^import\b[^\n]*\n/gm)]
    const last = imports.at(-1)
    merged = last ? `${text.slice(0, last.index + last[0].length)}${line}${text.slice(last.index + last[0].length)}` : `${line}\n${text}`
  }
  return `${merged.replace(/\n*$/, '\n')}\n${usersExtensionBlock(dialect, withIndex)}`
}

/** Every `.sql` file under `dir`, with the dialect folder it is in (`migrations/<dialect>/...`), if any. */
const sqlFiles = async (dir: string): Promise<string[]> => {
  if (!existsSync(dir)) return []
  const entries = await readdir(dir, { withFileTypes: true })
  const nested = await Promise.all(entries.map(async (entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sqlFiles(path)
    return entry.name.endsWith('.sql') ? [path] : []
  }))
  return nested.flat()
}

const COLUMN = /[`"](?:people_number|peopleNumber)[`"]/
const DROPPED = /DROP\s+COLUMN\s+[`"]?(?:people_number|peopleNumber)\b/i

/**
 * users 4.0.0 dropped `users.peopleNumber`, `photoOptOut`, `tagOptOut` and their index: an app that wants them declares
 * them itself, maps them into the DTOs with `users:dto` and shows them through widget areas. Without that, the app's
 * next generated migration drops the columns and their data. The upgrade writes (or extends) the app's
 * `server/db/extend.<dialect>.ts` for every app whose migrations created them, so the next `db generate` is a no-op.
 *
 * Release: the three entries of this file ship together, in two runs of the release workflow (one run gives every
 * package the same increment): `packages: users`, `increment: major` (3.2.0 → 4.0.0), then
 * `packages: ui account subscriptions crew operations teams cli`, `increment: minor` (ui 0.4.0, account 0.8.0,
 * subscriptions 0.7.0, crew 0.2.0, operations 0.3.0, teams 0.3.0, cli 0.4.0). If a run produces other versions, change
 * the `since` values here and the row in the Upgrading docs to match.
 */
export const usersHostFields: Migration = {
  id: 'users-host-fields',
  package: '@frigear-nu/users',
  since: '4.0.0',
  title: 'The people number and media opt-outs moved into the app',
  docs: `${DOCS}/modules/identity/users#fields-of-your-own`,
  schema: true,
  rules: [
    {
      pattern: /\b(?:normalizeUserPeopleNumber|USER_PEOPLE_NUMBER_MAX_LENGTH|USER_MEDIA_OPT_OUTS|UserMediaOptOut)\b/g,
      message: 'Removed from `@frigear-nu/users`: keep your own copy in the app, next to the columns.',
    },
    {
      pattern: /\b(?:peopleNumber|photoOptOut|tagOptOut)\b/g,
      message: 'No longer on `AdminUserDto`, `ProfileDto`, `UserRef`, `CrewMemberDto`, `PATCH /api/users/me` or `PATCH /api/admin/users/:id`, and no longer shown by Account, Users, Crew or Teams. Copy it into the DTOs in a `users:dto` hook and show and edit it in the app (see the docs).',
      files: /\.(?:vue|ts)$/,
      unless: /\b(?:sqliteTable|pgTable|defineTableColumns)\s*\(|users:dto/,
    },
    {
      pattern: /\bmediaOptOut\b/g,
      message: 'The users list (and the subscriptions export) no longer filters by `mediaOptOut`: add the filter in a `users:admin:list` hook, its control in the `admin.users.filters` widget area.',
      files: /\.(?:vue|ts)$/,
    },
  ],
  steps: [
    'Run `nuxt db generate` in each app: with the `users` export of `server/db/extend.<dialect>.ts` it must print no change. If it generates a migration that drops `people_number`, `photo_opt_out`, `tag_opt_out` or `users_people_number_idx`, delete it and declare the columns in the extend file.',
    'Teams shows every listed member\'s avatar now: hide those of people who opted out of photos in a `teams:public:members` hook.',
  ],
  async project({ root, files, dryRun }) {
    const applied: string[] = []
    const manual: string[] = []
    const apps = [...new Set(nuxtConfigs(files).map(file => dirname(file)))]
    for (const app of apps) {
      const sql = await sqlFiles(join(app, 'server/db/migrations'))
      const byDialect = new Map<Dialect, string>()
      for (const file of sql) {
        const dialect = DIALECTS.find(name => relative(join(app, 'server/db/migrations'), file).split(/[\\/]/)[0] === name) ?? 'sqlite'
        byDialect.set(dialect, `${byDialect.get(dialect) ?? ''}\n${await readFile(file, 'utf-8')}`)
      }
      const used = [...byDialect].filter(([, text]) => COLUMN.test(text) && !DROPPED.test(text))
      if (!used.length) continue
      const withIndex = used.some(([, text]) => text.includes(INDEX))
      // Both twins, whichever dialect the app runs on: every extension file ships with its `.postgresql.ts` twin.
      for (const dialect of DIALECTS) {
        const file = join(app, `server/db/extend.${dialect}.ts`)
        const at = relative(root, file)
        const legacy = join(app, `server/db/users.extend.${dialect}.ts`)
        if (existsSync(legacy)) {
          manual.push(`${relative(root, legacy)}: add \`peopleNumber\`, \`photoOptOut\` and \`tagOptOut\` (and the \`${INDEX}\` index) as users 3.x declared them, so the next migration keeps them:\n\n\`\`\`ts\n${usersExtensionBlock(dialect, withIndex)}\`\`\``)
          continue
        }
        if (!existsSync(file)) {
          if (!dryRun) await writeFile(file, newExtensionFile(dialect, withIndex), 'utf-8')
          applied.push(`${at}: declares \`users.peopleNumber\`, \`photoOptOut\` and \`tagOptOut\`${withIndex ? ` and \`${INDEX}\`` : ''}, so the next migration keeps them`)
          continue
        }
        const text = await readFile(file, 'utf-8')
        if (/\bpeopleNumber\b/.test(text)) continue
        const merged = mergeUsersExtension(text, dialect, withIndex)
        if (merged === undefined) {
          manual.push(`${at}: add these columns (and the index) to its \`users\` export, so the next migration keeps them:\n\n\`\`\`ts\n${usersExtensionBlock(dialect, withIndex)}\`\`\``)
          continue
        }
        if (!dryRun) await writeFile(file, merged, 'utf-8')
        applied.push(`${at}: added a \`users\` export with \`peopleNumber\`, \`photoOptOut\` and \`tagOptOut\`${withIndex ? ` and \`${INDEX}\`` : ''}, so the next migration keeps them`)
      }
    }
    return { applied, manual }
  },
}

/** crew 0.2.0 (release: see `usersHostFields`): the media opt-out export, badges and DTO fields are gone; the app adds its own through hooks. */
export const crewMediaOptOuts: Migration = {
  id: 'crew-media-opt-outs',
  package: '@frigear-nu/crew',
  since: '0.2.0',
  title: 'Crew no longer knows photo and tag opt-outs',
  docs: `${DOCS}/modules/volunteering/crew#badges-and-actions-of-the-app`,
  rules: [
    {
      pattern: /\bmediaOptOuts\b|\/media-opt-outs\b|\bCrewMediaOptOutRow\b/g,
      message: 'The media opt-out CSV (`GET /api/admin/crew/operations/:operationId/media-opt-outs`, `crewApi.admin.mediaOptOuts`) is removed: put an export of the app\'s own in the `crew.admin.actions` widget area.',
    },
  ],
  steps: [
    'Show the app\'s badges on crew rows and in the member slideover by pushing them onto `members[i].badges` in a `crew:members` hook.',
  ],
}

/** operations 0.3.0 (release: see `usersHostFields`): the wristband import finds people by an app's identity columns instead of `peopleNumber`. */
export const operationsWristbandIdentities: Migration = {
  id: 'operations-wristband-identities',
  package: '@frigear-nu/operations',
  since: '0.3.0',
  title: 'The wristband import matches the app\'s identity columns',
  docs: `${DOCS}/modules/volunteering/operations#csv-import`,
  rules: [
    {
      pattern: /\bpeople_number_shared\b/g,
      replace: 'identity_shared',
      message: 'The import reason `people_number_shared` is now `identity_shared` (more than one user has the value of an app\'s identity column).',
    },
  ],
  steps: [
    'The CSV import no longer reads a `peopleNumber` column by itself: register it with an `operations:wristbands:identities` hook (`column`, `aliases`, `where`, `key`). Until then such a file needs an `email` or `userId` column.',
  ],
}
