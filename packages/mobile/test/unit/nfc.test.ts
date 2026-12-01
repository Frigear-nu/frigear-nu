import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import { resolveNfc, usedPlugins } from '../../src/build'
import { ANDROID_MANIFEST, ANDROID_STRINGS, IOS_PBXPROJ, IOS_PLIST, runDoctor } from '../../src/runtime/cli/doctor'
import { patchAndroidManifest, patchAndroidManifestNfc, readManifestNfc } from '../../src/runtime/cli/manifest'
import { readAppBuildSetting, setAppBuildSetting } from '../../src/runtime/cli/pbxproj'
import { NFC_READER_ENTITLEMENT, patchEntitlements, patchInfoPlist, readPlistString, readPlistStringArray } from '../../src/runtime/cli/plist'
import type { ListenerHandle, NfcPluginLike, NfcTagEventLike } from '../../src/runtime/shared/native'
import { isNfcError, nfcTagIdToHex, readNfcTagId } from '../../src/runtime/shared/nfc'
import type { MobileNativeManifest } from '../../src/types'

const fixture = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8')

describe('mobile.nfc', () => {
  it('resolves the option and adds the plugin to the used ones', () => {
    expect(resolveNfc(undefined)).toBeNull()
    expect(resolveNfc(false)).toBeNull()
    expect(resolveNfc(true)?.usageDescription).toBeTruthy()
    expect(resolveNfc({ usageDescription: ' Reads your wristband. ' })).toEqual({ usageDescription: 'Reads your wristband.' })
    const plugins = usedPlugins({ nativeChrome: false, statusBar: false, keyboardAccessoryBar: false, oauth: false, nfc: true })
    expect(plugins.find(plugin => plugin.name === '@capgo/capacitor-nfc')).toBeTruthy()
    expect(usedPlugins({ nativeChrome: false, statusBar: false, keyboardAccessoryBar: false, oauth: false }).some(plugin => plugin.name === '@capgo/capacitor-nfc')).toBe(false)
  })
})

describe('Info.plist NFCReaderUsageDescription', () => {
  it('adds it once and keeps an existing text', () => {
    const once = patchInfoPlist(fixture('Info.plist'), { schemes: [], nfcUsageDescription: 'Reads <your> wristband.' })
    expect(once.added).toEqual(['NFCReaderUsageDescription'])
    expect(readPlistString(once.contents, 'NFCReaderUsageDescription')).toBe('Reads <your> wristband.')
    expect(patchInfoPlist(once.contents, { schemes: [], nfcUsageDescription: 'Another text' }).changed).toBe(false)
  })
})

describe('entitlements', () => {
  it('creates a file with the TAG reader format', () => {
    const { contents, changed, added } = patchEntitlements(null, { nfcReaderFormats: ['TAG'] })
    expect(changed).toBe(true)
    expect(added).toEqual([`${NFC_READER_ENTITLEMENT}: TAG`])
    expect(readPlistStringArray(contents, NFC_READER_ENTITLEMENT)).toEqual(['TAG'])
    expect(contents).toContain(`\t<key>${NFC_READER_ENTITLEMENT}</key>\n\t<array>\n\t\t<string>TAG</string>\n\t</array>\n</dict>`)
    expect(patchEntitlements(contents, { nfcReaderFormats: ['TAG'] })).toEqual({ contents, changed: false, added: [] })
  })

  it('adds TAG to an existing list and keeps other entitlements', () => {
    const existing = `<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0">
<dict>
\t<key>aps-environment</key>
\t<string>development</string>
\t<key>${NFC_READER_ENTITLEMENT}</key>
\t<array>
\t\t<string>NDEF</string>
\t</array>
</dict>
</plist>
`
    const { contents } = patchEntitlements(existing, { nfcReaderFormats: ['TAG'] })
    expect(readPlistStringArray(contents, NFC_READER_ENTITLEMENT)).toEqual(['NDEF', 'TAG'])
    expect(readPlistString(contents, 'aps-environment')).toBe('development')
  })
})

describe('pbxproj build settings', () => {
  const pbxproj = fixture('project.pbxproj')

  it('sets CODE_SIGN_ENTITLEMENTS on every app configuration, in order, once', () => {
    expect(readAppBuildSetting(pbxproj, 'CODE_SIGN_ENTITLEMENTS').map(setting => setting.value)).toEqual([undefined, undefined])
    const { contents, changed } = setAppBuildSetting(pbxproj, 'CODE_SIGN_ENTITLEMENTS', 'App/App.entitlements')
    expect(changed).toBe(true)
    expect(readAppBuildSetting(contents, 'CODE_SIGN_ENTITLEMENTS').map(setting => setting.value)).toEqual(['App/App.entitlements', 'App/App.entitlements'])
    expect(contents).toMatch(/\t\t\t\tASSETCATALOG_COMPILER_APPICON_NAME = AppIcon;\n\t\t\t\tCODE_SIGN_ENTITLEMENTS = App\/App.entitlements;\n\t\t\t\tCODE_SIGN_STYLE = Automatic;/)
    expect(setAppBuildSetting(contents, 'CODE_SIGN_ENTITLEMENTS', 'Other.entitlements')).toEqual({ contents, changed: false })
    // Only the app target's configurations: the project's own Debug / Release are left alone.
    expect(contents.split('CODE_SIGN_ENTITLEMENTS').length - 1).toBe(2)
  })
})

describe('AndroidManifest.xml NFC', () => {
  it('adds the permission and an optional feature once', () => {
    const template = fixture('AndroidManifest.xml')
    expect(readManifestNfc(template)).toEqual({ permission: false, feature: false, featureRequired: false })
    const { contents, added } = patchAndroidManifestNfc(template)
    expect(added).toEqual(['android.permission.NFC', 'android.hardware.nfc'])
    expect(readManifestNfc(contents)).toEqual({ permission: true, feature: true, featureRequired: false })
    expect(contents).toContain('    <uses-feature android:name="android.hardware.nfc" android:required="false" />\n</manifest>')
    expect(patchAndroidManifestNfc(contents)).toEqual({ contents, changed: false, added: [] })
  })

  it('reads a required feature', () => {
    expect(readManifestNfc('<manifest><uses-feature android:name="android.hardware.nfc" /></manifest>').featureRequired).toBe(true)
  })
})

describe('runDoctor with mobile.nfc', () => {
  const manifest: MobileNativeManifest = {
    appId: 'com.getcapacitor.App',
    appName: 'App',
    redirectUri: '',
    schemes: [],
    hosts: [],
    allowLocalNetworking: false,
    plugins: usedPlugins({ nativeChrome: false, statusBar: false, keyboardAccessoryBar: false, oauth: false, nfc: true }),
    nfc: { usageDescription: 'Reads tags.' },
  }
  const packageJson = { dependencies: Object.fromEntries([...manifest.plugins.map(plugin => plugin.name), '@capacitor/ios', '@capacitor/android'].map(name => [name, '^8.0.0'])), devDependencies: { '@capacitor/cli': '^8.0.0' } }

  it('reports the missing usage description, entitlement and permission', () => {
    const files: Record<string, string> = {
      [IOS_PLIST]: fixture('Info.plist'),
      [IOS_PBXPROJ]: fixture('project.pbxproj'),
      [ANDROID_MANIFEST]: fixture('AndroidManifest.xml'),
      [ANDROID_STRINGS]: fixture('strings.xml'),
    }
    const messages = runDoctor({ manifest, packageJson, readFile: path => files[path] ?? null }).map(finding => `${finding.level}: ${finding.message}`)
    expect(messages.find(message => message.includes('NFCReaderUsageDescription'))).toMatch(/^error/)
    expect(messages.find(message => message.includes('CODE_SIGN_ENTITLEMENTS'))).toMatch(/^error/)
    expect(messages.find(message => message.includes('NFC permission'))).toMatch(/^info/)
  })

  it('is quiet when the projects are patched', () => {
    const entitlements = patchEntitlements(null, { nfcReaderFormats: ['TAG'] }).contents
    const files: Record<string, string> = {
      [IOS_PLIST]: patchInfoPlist(fixture('Info.plist'), { schemes: [], nfcUsageDescription: 'Reads tags.' }).contents,
      [IOS_PBXPROJ]: setAppBuildSetting(fixture('project.pbxproj'), 'CODE_SIGN_ENTITLEMENTS', 'App/App.entitlements').contents,
      'ios/App/App/App.entitlements': entitlements,
      [ANDROID_MANIFEST]: patchAndroidManifestNfc(patchAndroidManifest(fixture('AndroidManifest.xml'), { schemes: [] }).contents).contents,
      [ANDROID_STRINGS]: fixture('strings.xml'),
    }
    expect(runDoctor({ manifest, packageJson, readFile: path => files[path] ?? null })).toEqual([])
    const withoutTag = { ...files, 'ios/App/App/App.entitlements': patchEntitlements(null, { nfcReaderFormats: ['NDEF'] }).contents }
    expect(runDoctor({ manifest, packageJson, readFile: path => withoutTag[path] ?? null }).map(finding => finding.message).join('\n')).toContain('does not list TAG')
  })
})

/** A fake `@capgo/capacitor-nfc`: `emit` sends an event to the listeners, as the native side does. */
function fakePlugin(options: { supported?: boolean, status?: 'NFC_OK' | 'NO_NFC' | 'NFC_DISABLED', startError?: { code: string, message: string } } = {}) {
  const listeners = new Map<string, Set<(event: never) => void>>()
  const plugin = {
    isSupported: vi.fn(async () => ({ supported: options.supported ?? true })),
    getStatus: vi.fn(async () => ({ status: options.status ?? 'NFC_OK' })),
    startScanning: vi.fn(async () => {
      if (options.startError) throw Object.assign(new Error(options.startError.message), { code: options.startError.code })
    }),
    stopScanning: vi.fn(async () => {}),
    addListener: vi.fn(async (event: string, listener: (event: never) => void): Promise<ListenerHandle> => {
      if (!listeners.has(event)) listeners.set(event, new Set())
      listeners.get(event)!.add(listener)
      return { remove: async () => void listeners.get(event)?.delete(listener) }
    }),
  }
  const emit = (event: 'nfcEvent' | 'nfcSessionEnd', data: NfcTagEventLike | { reason: string }) => {
    for (const listener of listeners.get(event) ?? []) (listener as (data: unknown) => void)(data)
  }
  const count = () => [...listeners.values()].reduce((sum, set) => sum + set.size, 0)
  return { plugin: plugin as unknown as NfcPluginLike & typeof plugin, emit, count }
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0))

describe('readNfcTagId', () => {
  it('formats a tag id as uppercase hex', () => {
    expect(nfcTagIdToHex([4, 162, 36, 178, 195, 94, 128])).toBe('04A224B2C35E80')
    expect(nfcTagIdToHex(undefined)).toBe('')
  })

  it('is unsupported without the plugin or NFC, and disabled when NFC is off', async () => {
    await expect(readNfcTagId(null)).rejects.toSatisfy(error => isNfcError(error, 'unsupported'))
    await expect(readNfcTagId(fakePlugin({ supported: false }).plugin)).rejects.toSatisfy(error => isNfcError(error, 'unsupported'))
    await expect(readNfcTagId(fakePlugin({ status: 'NFC_DISABLED' }).plugin)).rejects.toSatisfy(error => isNfcError(error, 'disabled'))
  })

  it('reads the id of the first tag with a tag session, then stops and removes its listeners', async () => {
    const { plugin, emit, count } = fakePlugin()
    const reading = readNfcTagId(plugin, { alertMessage: 'Hold it near' })
    await tick()
    expect(plugin.startScanning).toHaveBeenCalledWith({ iosSessionType: 'tag', invalidateAfterFirstRead: true, alertMessage: 'Hold it near' })
    emit('nfcEvent', { tag: { id: [0xDE, 0xAD, 0xBE, 0xEF] } })
    expect(await reading).toBe('DEADBEEF')
    await tick()
    expect(plugin.stopScanning).toHaveBeenCalled()
    expect(count()).toBe(0)
  })

  it('resolves null when the iOS sheet is closed or the signal aborts', async () => {
    const closed = fakePlugin()
    const reading = readNfcTagId(closed.plugin)
    await tick()
    closed.emit('nfcSessionEnd', { reason: 'userCancelled' })
    expect(await reading).toBeNull()

    const aborted = fakePlugin()
    const controller = new AbortController()
    const second = readNfcTagId(aborted.plugin, { signal: controller.signal })
    await tick()
    controller.abort()
    expect(await second).toBeNull()
    expect(aborted.plugin.stopScanning).toHaveBeenCalled()
  })

  it('ignores events left over from before the session started', async () => {
    const { plugin, emit } = fakePlugin()
    plugin.startScanning.mockImplementationOnce(async () => {
      emit('nfcSessionEnd', { reason: 'userCancelled' })
      emit('nfcEvent', { tag: { id: [1, 2, 3, 4] } })
    })
    const reading = readNfcTagId(plugin)
    await tick()
    emit('nfcEvent', { tag: { id: [0xAA, 0xBB, 0xCC, 0xDD] } })
    expect(await reading).toBe('AABBCCDD')
  })

  it('is denied when the session cannot start, unreadable for a tag without an id', async () => {
    await expect(readNfcTagId(fakePlugin({ startError: { code: 'NO_NFC', message: 'Missing entitlement' } }).plugin)).rejects.toSatisfy(error => isNfcError(error, 'denied'))
    const { plugin, emit } = fakePlugin()
    const reading = readNfcTagId(plugin)
    await tick()
    emit('nfcEvent', { tag: {} })
    await expect(reading).rejects.toSatisfy(error => isNfcError(error, 'unreadable'))
  })
})
