// AndroidManifest.xml edits as text, like the Info.plist ones: only the launcher activity gets intent filters added.

const ATTRIBUTE = (name: string) => new RegExp(`android:${name}\\s*=\\s*"([^"]*)"`)

/** Resolves `@string/name` from `strings.xml` contents. */
export function readAndroidStrings(xml: string): Record<string, string> {
  const strings: Record<string, string> = {}
  for (const match of xml.matchAll(/<string\s+name="([^"]+)"[^>]*>([\s\S]*?)<\/string>/g)) strings[match[1]!] = match[2]!.trim()
  return strings
}

function resolve(value: string, strings: Record<string, string>): string {
  const reference = /^@string\/(.+)$/.exec(value)
  return reference ? (strings[reference[1]!] ?? value) : value
}

export interface ManifestLinks {
  /** Custom schemes with a VIEW intent filter. */
  schemes: string[]
  /** `https` hosts with a VIEW intent filter. */
  hosts: string[]
}

/** `xml` with its comments blanked out (same length, so offsets stay valid): a commented-out filter registers nothing. */
const withoutComments = (xml: string) => xml.replace(/<!--[\s\S]*?-->/g, comment => comment.replace(/[^\r\n]/g, ' '))

const escapeAttribute = (value: string) => value
  .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const decodeAttribute = (value: string) => value
  .replace(/&quot;/g, '"').replace(/&apos;/g, '\'').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

/** The schemes and hosts the manifest's VIEW intent filters accept (`@string/...` resolved from `strings`). */
export function readManifestLinks(xml: string, strings: Record<string, string> = {}): ManifestLinks {
  const schemes = new Set<string>()
  const hosts = new Set<string>()
  for (const filter of withoutComments(xml).matchAll(/<intent-filter\b[^>]*>([\s\S]*?)<\/intent-filter>/g)) {
    const body = filter[1]!
    if (!body.includes('android.intent.action.VIEW')) continue
    // Android merges the `<data>` elements of one filter: a scheme and a host may sit on separate elements.
    const filterSchemes = new Set<string>()
    const filterHosts = new Set<string>()
    for (const data of body.matchAll(/<data\b[^>]*?\/?>/g)) {
      const scheme = ATTRIBUTE('scheme').exec(data[0])?.[1]
      const host = ATTRIBUTE('host').exec(data[0])?.[1]
      if (scheme) filterSchemes.add(resolve(decodeAttribute(scheme), strings))
      if (host) filterHosts.add(resolve(decodeAttribute(host), strings).toLowerCase())
    }
    for (const scheme of filterSchemes) {
      if (scheme === 'https') filterHosts.forEach(host => hosts.add(host))
      else if (scheme !== 'http') schemes.add(scheme)
    }
  }
  return { schemes: [...schemes], hosts: [...hosts] }
}

/** The launcher activity: the one with the MAIN / LAUNCHER intent filter (Capacitor's `.MainActivity`). */
function findLauncherActivity(source: string): { start: number, closeStart: number } | undefined {
  const xml = withoutComments(source)
  for (const open of xml.matchAll(/<activity\b[^>]*>/g)) {
    if (open[0].endsWith('/>')) continue
    const closeStart = xml.indexOf('</activity>', open.index)
    if (closeStart === -1) return undefined
    if (xml.slice(open.index, closeStart).includes('android.intent.category.LAUNCHER')) return { start: open.index, closeStart }
  }
  return undefined
}

/**
 * Adds a VIEW intent filter for every custom scheme (the OAuth redirect, deep links) and a verified app-link filter for
 * every `https` host to the launcher activity. Idempotent: schemes and hosts the manifest already accepts are skipped.
 * Android schemes are case-sensitive, so they are compared as given (the module passes them lowercase).
 */
export function patchAndroidManifest(xml: string, options: { schemes: string[], hosts?: string[], strings?: Record<string, string> }): { contents: string, changed: boolean, added: string[] } {
  const existing = readManifestLinks(xml, options.strings)
  const schemes = [...new Set(options.schemes)].filter(scheme => !existing.schemes.includes(scheme))
  const hosts = [...new Set((options.hosts ?? []).map(host => host.toLowerCase()))].filter(host => !existing.hosts.includes(host))
  if (!schemes.length && !hosts.length) return { contents: xml, changed: false, added: [] }

  const activity = findLauncherActivity(xml)
  if (!activity) throw new Error('No launcher activity (MAIN / LAUNCHER intent filter) in AndroidManifest.xml.')

  const nl = xml.includes('\r\n') ? '\r\n' : '\n'
  const lineStart = xml.lastIndexOf('\n', activity.closeStart - 1) + 1
  const activityIndent = /^[ \t]*/.exec(xml.slice(xml.lastIndexOf('\n', activity.start - 1) + 1))![0]
  const unit = activityIndent.length >= 4 && !activityIndent.includes('\t') ? '    ' : (activityIndent.includes('\t') ? '\t' : '    ')
  const i1 = activityIndent + unit
  const i2 = i1 + unit
  const filter = (data: string, verify = false) => [
    `${i1}<intent-filter${verify ? ' android:autoVerify="true"' : ''}>`,
    `${i2}<action android:name="android.intent.action.VIEW" />`,
    `${i2}<category android:name="android.intent.category.DEFAULT" />`,
    `${i2}<category android:name="android.intent.category.BROWSABLE" />`,
    `${i2}${data}`,
    `${i1}</intent-filter>`,
  ].join(nl)

  const blocks = [
    ...schemes.map(scheme => filter(`<data android:scheme="${escapeAttribute(scheme)}" />`)),
    ...hosts.map(host => filter(`<data android:scheme="https" android:host="${escapeAttribute(host)}" />`, true)),
  ]
  const before = /^[ \t]*$/.test(xml.slice(lineStart, activity.closeStart)) ? lineStart : activity.closeStart
  const prefix = before === activity.closeStart ? nl : ''
  const contents = `${xml.slice(0, before)}${prefix}${blocks.join(nl)}${nl}${xml.slice(before)}`
  return { contents, changed: true, added: [...schemes.map(scheme => `scheme ${scheme}`), ...hosts.map(host => `app link ${host}`)] }
}

export const NFC_PERMISSION = 'android.permission.NFC'
export const NFC_FEATURE = 'android.hardware.nfc'

/** Whether the manifest asks for the NFC permission, and declares the NFC feature (and whether it is required). */
export function readManifestNfc(xml: string): { permission: boolean, feature: boolean, featureRequired: boolean } {
  const source = withoutComments(xml)
  const permission = [...source.matchAll(/<uses-permission\b[^>]*>/g)].some(tag => ATTRIBUTE('name').exec(tag[0])?.[1] === NFC_PERMISSION)
  const feature = [...source.matchAll(/<uses-feature\b[^>]*>/g)].find(tag => ATTRIBUTE('name').exec(tag[0])?.[1] === NFC_FEATURE)
  return { permission, feature: !!feature, featureRequired: !!feature && ATTRIBUTE('required').exec(feature[0])?.[1] !== 'false' }
}

/**
 * Adds the NFC permission and the NFC feature, not required (the app installs on phones without NFC), before
 * `</manifest>`. Idempotent: what the manifest has already is kept as it is.
 */
export function patchAndroidManifestNfc(xml: string): { contents: string, changed: boolean, added: string[] } {
  const existing = readManifestNfc(xml)
  const nl = xml.includes('\r\n') ? '\r\n' : '\n'
  const lines: string[] = []
  const added: string[] = []
  if (!existing.permission) {
    lines.push(`    <uses-permission android:name="${NFC_PERMISSION}" />`)
    added.push(NFC_PERMISSION)
  }
  if (!existing.feature) {
    lines.push(`    <uses-feature android:name="${NFC_FEATURE}" android:required="false" />`)
    added.push(NFC_FEATURE)
  }
  if (!lines.length) return { contents: xml, changed: false, added }
  const close = withoutComments(xml).lastIndexOf('</manifest>')
  if (close === -1) throw new Error('No </manifest> in AndroidManifest.xml.')
  const lineStart = xml.lastIndexOf('\n', close - 1) + 1
  const before = /^[ \t]*$/.test(xml.slice(lineStart, close)) ? lineStart : close
  const prefix = before === close ? nl : ''
  return { contents: `${xml.slice(0, before)}${prefix}${lines.join(nl)}${nl}${xml.slice(before)}`, changed: true, added }
}
