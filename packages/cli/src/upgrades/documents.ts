import { readFile, writeFile } from 'node:fs/promises'
import { relative } from 'node:path'
import { generateCode, parseModule } from 'magicast'
import { getDefaultExportOptions } from 'magicast/helpers'
import { DOCS, items, nuxtConfigs, option, type Migration } from '../upgrade/migrate.ts'

/** The `path` of each entry of `account.settings.documents`, for the note on what to upload. */
const documentPaths = (documents: unknown) =>
  items(documents).map(document => option(document, 'path')).filter((path): path is string => typeof path === 'string')

/**
 * account 0.7.0 removed its documents page (`settings.pages.documents`, `settings.documents`, `/account/documents`):
 * files for signed-in users live in `@frigear-nu/documents`, uploaded to Blob and shared by grant. The options throw at
 * build time, so the upgrade removes them from each `nuxt.config` and lists the files to upload.
 */
export const accountDocuments: Migration = {
  id: 'account-documents',
  package: '@frigear-nu/account',
  since: '0.7.0',
  title: 'The account documents page moved to @frigear-nu/documents',
  docs: `${DOCS}/modules/content/documents`,
  rules: [
    {
      pattern: /(['"`])\/account\/documents\b/g,
      message: '`/account/documents` is gone: link to the documents page of `@frigear-nu/documents` (`/dashboard/documents` by default) instead.',
    },
  ],
  steps: [
    'Install `@frigear-nu/documents` (`frigear-nu add documents`) and upload the files the account listed through `/admin/documents`, shared with the same people (signed-in users, or a role in place of the old `permission`). Then delete them from `public/`, where anyone with the URL could fetch them.',
    'Remove the permissions the app registered only for account documents (in `authentication.permissions` and the roles\' `grant`).',
  ],
  async project({ root, files, dryRun }) {
    const applied: string[] = []
    const manual: string[] = []
    for (const file of nuxtConfigs(files)) {
      const at = relative(root, file)
      let mod: ReturnType<typeof parseModule>
      let options: unknown
      try {
        mod = parseModule(await readFile(file, 'utf-8'))
        options = getDefaultExportOptions(mod)
      }
      catch {
        continue
      }
      const settings = option(options, 'account.settings') as Record<string, unknown> | undefined
      if (!settings) continue
      const pages = option(settings, 'pages') as Record<string, unknown> | undefined
      const removed: string[] = []
      const paths = documentPaths(settings.documents)
      if (settings.documents !== undefined) {
        delete settings.documents
        removed.push('`account.settings.documents`')
      }
      if (pages?.documents !== undefined) {
        delete pages.documents
        removed.push('`account.settings.pages.documents`')
      }
      if (!removed.length) continue
      if (!dryRun) await writeFile(file, `${generateCode(mod).code.trimEnd()}\n`, 'utf-8')
      applied.push(`${at}: removed ${removed.join(' and ')}`)
      if (paths.length) {
        manual.push(`${at}: the account listed ${paths.map(path => `\`${path}\``).join(', ')}. Upload them through \`/admin/documents\` of \`@frigear-nu/documents\`, shared with the same people, then delete them from \`public/\`.`)
      }
    }
    return { applied, manual }
  },
}
