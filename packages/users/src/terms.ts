import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { isAbsolute, resolve } from 'node:path'

// Build time only (Node): reads the terms files the host names in `users.terms.files`. Workers have no file system at
// runtime, so the version and the SHA-256 of every file are computed here and handed to the server through the runtime
// config. The stored hash proves later which text was accepted: it equals `sha256sum` of the file at that revision.

/** One file's version (front matter `version`) and the SHA-256 (hex) of its exact bytes. */
export type UsersTermsFile = { version: string, hash: string }

export type UsersTermsFiles = {
  /** The version of the terms: the first file's `version` (the files should all have the same). */
  version: string
  /** Per locale, in the order of `files`. */
  locales: Record<string, UsersTermsFile>
  /** Things that do not stop the build, such as locales that disagree on the version. */
  warnings: string[]
}

/** The `version` of a markdown file's front matter (`---` block at the top), or `null` when there is none. */
export function readTermsFrontMatterVersion(source: string): string | null {
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(source)
  if (!match) return null
  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^version\s*:(.*)$/.exec(line)
    if (!field) continue
    const value = field[1]!.trim().replace(/^(['"])(.*)\1$/, '$2').trim()
    return value || null
  }
  return null
}

/** SHA-256 (hex) of the bytes as they are on disk. */
export function hashTermsSource(bytes: Uint8Array | string): string {
  return createHash('sha256').update(bytes).digest('hex')
}

/**
 * Reads every file of `files` (locale → path, relative to `rootDir`): its front matter `version` and the hash of its
 * bytes. Throws when a file is missing or has no `version`; locales that disagree on the version only add a warning
 * (a translation can lag behind for a moment), and the first file's version is the current one.
 */
export function readTermsFiles(rootDir: string, files: Record<string, string>): UsersTermsFiles {
  const entries = Object.entries(files)
  if (!entries.length) throw new Error('[@frigear-nu/users] `users.terms.files` names no file: add one per locale (`{ en: \'content/en/terms.md\' }`).')

  const locales: Record<string, UsersTermsFile> = {}
  for (const [locale, file] of entries) {
    const path = isAbsolute(file) ? file : resolve(rootDir, file)
    let bytes: Buffer
    try {
      bytes = readFileSync(path)
    }
    catch {
      throw new Error(`[@frigear-nu/users] The terms file of \`${locale}\` (\`${file}\`) could not be read.`)
    }
    const version = readTermsFrontMatterVersion(bytes.toString('utf8'))
    if (!version) throw new Error(`[@frigear-nu/users] The terms file of \`${locale}\` (\`${file}\`) has no \`version\` in its front matter.`)
    locales[locale] = { version, hash: hashTermsSource(bytes) }
  }

  const [first] = entries
  const version = locales[first![0]]!.version
  const warnings = Object.entries(locales)
    .filter(([, value]) => value.version !== version)
    .map(([locale, value]) => `[@frigear-nu/users] The terms of \`${locale}\` are version \`${value.version}\`, the terms of \`${first![0]}\` \`${version}\`: \`${version}\` is the current version.`)
  return { version, locales, warnings }
}
