import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { hashTermsSource, readTermsFiles, readTermsFrontMatterVersion } from '../../src/terms'
import { splitUsersTermsText, usersTermsLinkParams } from '../../src/runtime/app/utils/terms'

const dir = mkdtempSync(join(tmpdir(), 'users-terms-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

function write(name: string, content: string) {
  writeFileSync(join(dir, name), content)
  return name
}

describe('readTermsFrontMatterVersion', () => {
  it('reads `version` from the front matter, quoted or not', () => {
    expect(readTermsFrontMatterVersion('---\ntitle: Terms\nversion: 2026-01\n---\n# Terms')).toBe('2026-01')
    expect(readTermsFrontMatterVersion('---\nversion: "2"\n---\n')).toBe('2')
    expect(readTermsFrontMatterVersion('---\r\nversion: \'3.1\'\r\n---\r\nbody')).toBe('3.1')
  })

  it('answers null without front matter or without a version', () => {
    expect(readTermsFrontMatterVersion('# Terms\nversion: 1')).toBeNull()
    expect(readTermsFrontMatterVersion('---\ntitle: Terms\n---\nversion: 1')).toBeNull()
    expect(readTermsFrontMatterVersion('---\nversion: \n---\n')).toBeNull()
  })
})

describe('readTermsFiles', () => {
  it('hashes the exact bytes of each file (what `sha256sum` prints) and takes the first file\'s version', () => {
    const en = '---\nversion: 2026-01\n---\n\nThe terms.\n'
    const da = '---\nversion: 2026-01\n---\n\nBetingelserne.\n'
    const result = readTermsFiles(dir, { en: write('en.md', en), da: write('da.md', da) })
    expect(result.version).toBe('2026-01')
    expect(result.warnings).toEqual([])
    expect(result.locales.en).toEqual({ version: '2026-01', hash: createHash('sha256').update(en).digest('hex') })
    expect(result.locales.da!.hash).toBe(hashTermsSource(da))
    expect(Object.keys(result.locales)).toEqual(['en', 'da'])
  })

  it('gives the same hash for the same text and another for any change, even whitespace', () => {
    const text = '---\nversion: 1\n---\nSame.\n'
    const first = readTermsFiles(dir, { en: write('same-a.md', text) }).locales.en!.hash
    const second = readTermsFiles(dir, { en: write('same-b.md', text) }).locales.en!.hash
    const changed = readTermsFiles(dir, { en: write('same-c.md', `${text} `) }).locales.en!.hash
    expect(first).toBe(second)
    expect(changed).not.toBe(first)
  })

  it('fails the build when a file has no version or cannot be read', () => {
    expect(() => readTermsFiles(dir, { en: write('no-version.md', '---\ntitle: Terms\n---\n') })).toThrow(/has no `version`/)
    expect(() => readTermsFiles(dir, { en: 'missing.md' })).toThrow(/could not be read/)
    expect(() => readTermsFiles(dir, {})).toThrow(/names no file/)
  })

  it('warns when the locales disagree on the version, and keeps the first one\'s', () => {
    const result = readTermsFiles(dir, {
      en: write('new.md', '---\nversion: 2\n---\n'),
      da: write('old.md', '---\nversion: 1\n---\n'),
    })
    expect(result.version).toBe('2')
    expect(result.warnings).toHaveLength(1)
    expect(result.warnings[0]).toMatch(/`da` are version `1`/)
  })
})

describe('splitUsersTermsText', () => {
  it('cuts a translated sentence into text and links, in the translator\'s order', () => {
    const links = usersTermsLinkParams('terms', 'privacy')
    const sentence = `I accept the ${links.terms} and have read the ${links.privacy}.`
    expect(splitUsersTermsText(sentence)).toEqual([
      { text: 'I accept the ' },
      { link: 'terms' },
      { text: ' and have read the ' },
      { link: 'privacy' },
      { text: '.' },
    ])
    expect(splitUsersTermsText(`${links.privacy} first`)).toEqual([{ link: 'privacy' }, { text: ' first' }])
  })
})
