import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import da from '../../src/runtime/i18n/lang/da.json'
import en from '../../src/runtime/i18n/lang/en.json'

type Messages = { [key: string]: string | Messages }

const resolve = (messages: Messages, path: string): string | undefined => {
  const value = path.split('.').reduce<string | Messages | undefined>(
    (node, key) => (node && typeof node === 'object' ? node[key] : undefined),
    messages,
  )
  return typeof value === 'string' ? value : undefined
}

const appDir = fileURLToPath(new URL('../../src/runtime/app/', import.meta.url))
const files = ['pages', 'components', 'composables'].flatMap(dir => readdirSync(`${appDir}${dir}`).map(file => `${dir}/${file}`))

// Every `t('key', 'English fallback')` call, with the namespace its `useModuleT` names.
const translations = (file: string) => {
  const source = readFileSync(`${appDir}${file}`, 'utf8')
  const namespaces = Object.fromEntries([...source.matchAll(/const (\w+) = useModuleT\('([\w.]+)'\)/g)].map(([, name, namespace]) => [name, namespace]))
  return [...source.matchAll(/\b(\w+)\('([\w.]+)', '((?:[^'\\]|\\.)*)'/g)]
    .filter(([, name]) => name! in namespaces)
    .map(([, name, key, fallback]) => ({ path: `${namespaces[name!]}.${key}`, fallback: fallback!.replace(/\\'/g, '\'') }))
}

// Words that read the same in both languages.
const SAME = ['SMS', 'Crew', 'Status', 'Operation', 'Online', 'Offline', 'nuxt.config', 'Send SMS']

describe('sms locale messages', () => {
  it.each(files)('has a Danish and an English text for every string of %s', (file) => {
    for (const { path, fallback } of translations(file)) {
      expect(resolve(en as Messages, path), path).toBe(fallback)
      const danish = resolve(da as Messages, path)
      expect(danish, path).toBeTypeOf('string')
      if (!SAME.includes(fallback)) expect(danish, path).not.toBe(fallback)
    }
  })
})
