import { runCommand } from 'citty'
import consola from 'consola'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { findModule, moduleEntry, resolveModuleName, searchModules, shortModuleName } from '../src/modules/registry.ts'
import { addDeps } from '../src/utils/install.ts'

vi.mock('../src/utils/install.ts', () => ({
  installDeps: vi.fn(),
  addDeps: vi.fn(),
  runPackageScript: vi.fn(),
  execBin: vi.fn(),
}))

const manifests: Record<string, Record<string, unknown>> = {
  '@frigear-nu/users': {
    name: '@frigear-nu/users',
    version: '3.1.5',
    description: 'The user entity',
    homepage: 'https://docs.frigear.dev/modules/identity/users',
    repository: { url: 'git+https://github.com/Frigear-nu/frigear-nu.git' },
    exports: { '.': './dist/module.mjs' },
    dependencies: { '@frigear-nu/auth': '^0.6.0', '@frigear-nu/module-kit': '^0.3.0', 'zod': '^4.0.0' },
    peerDependencies: { '@frigear-nu/admin': '^0.5.0', '@nuxt/ui': '^4.0.0' },
  },
  '@frigear-nu/auth': { name: '@frigear-nu/auth', version: '0.6.8', description: 'Authentication' },
  '@frigear-nu/cli': { name: '@frigear-nu/cli', version: '0.2.7', description: 'The CLI' },
  '@frigear-nu/frigear-resource': { name: '@frigear-nu/frigear-resource', version: '0.1.6', deprecated: 'Renamed' },
  'nuxt-thing': { name: 'nuxt-thing', version: '1.0.0', description: 'Unscoped third-party module', exports: { '.': './a.mjs', './nuxt': './b.mjs' } },
}

const orgListing = Object.fromEntries(Object.keys(manifests).filter(name => name.startsWith('@frigear-nu/')).map(name => [name, 'write']))

const searchResults = [
  { package: { name: '@acme/tickets', version: '2.0.0', description: 'Third-party tickets', keywords: ['frigear-module'] } },
  { package: { name: '@acme/unrelated', version: '1.0.0', keywords: ['other'] } },
  { package: { name: '@frigear-nu/auth', version: '0.6.8', keywords: ['frigear-module'] } },
]

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })

const fetchMock = vi.fn(async (input: string | URL) => {
  const url = new URL(String(input))
  if (url.pathname === '/-/org/frigear-nu/package') return json(orgListing)
  if (url.pathname === '/-/v1/search') return json({ objects: searchResults })
  const match = decodeURIComponent(url.pathname).match(/^\/(.+)\/latest$/)
  const manifest = match ? manifests[match[1]!] : undefined
  return manifest ? json(manifest) : json({ error: 'Not found' }, 404)
})

let cwd: string
beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'frigear-modules-'))
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(process, 'exit').mockImplementation((code) => {
    throw new Error(`process.exit(${code})`)
  })
})
afterEach(async () => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.mocked(addDeps).mockClear()
  await rm(cwd, { recursive: true, force: true })
})

const run = async (rawArgs: string[]) => {
  const { mainCmd } = await import('../src/cli.ts')
  const sub = await (mainCmd.subCommands as Record<string, () => Promise<Parameters<typeof runCommand>[0]>>).module!()
  return runCommand(sub, { rawArgs })
}

const captureStdout = () => {
  let out = ''
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk) => {
    out += String(chunk)
    return true
  })
  return () => out
}

const makeApp = async () => {
  const app = join(cwd, 'apps/web')
  await mkdir(app, { recursive: true })
  await writeFile(join(cwd, 'pnpm-workspace.yaml'), 'packages:\n  - apps/*\n')
  await writeFile(join(app, 'package.json'), JSON.stringify({ name: 'web', dependencies: { '@frigear-nu/auth': '^0.6.8' } }))
  await writeFile(join(app, 'nuxt.config.ts'), `export default defineNuxtConfig({\n  modules: ['@nuxt/ui'],\n})\n`)
  return app
}

describe('names', () => {
  it('resolves short names to the @frigear-nu scope and keeps full ones', () => {
    expect(resolveModuleName('users')).toBe('@frigear-nu/users')
    expect(resolveModuleName('@frigear-nu/users')).toBe('@frigear-nu/users')
    expect(resolveModuleName('@acme/thing')).toBe('@acme/thing')
    expect(shortModuleName('@frigear-nu/users')).toBe('users')
    expect(shortModuleName('@acme/thing')).toBe('@acme/thing')
  })

  it('puts the module subpath into nuxt.config when the package has one', () => {
    expect(moduleEntry({ name: 'a', exports: { '.': './a.mjs' } })).toBe('a')
    expect(moduleEntry({ name: 'a', exports: './a.mjs' })).toBe('a')
    expect(moduleEntry({ name: 'a', exports: { '.': './a.mjs', './nuxt': './n.mjs' } })).toBe('a/nuxt')
    expect(moduleEntry({ name: 'a', exports: { './nuxt': './n.mjs', './module': './m.mjs' } })).toBe('a/module')
  })
})

describe('searchModules', () => {
  it('lists first-party modules and keyword-tagged third-party ones, without tools or deprecated packages', async () => {
    const modules = await searchModules()
    expect(modules.map(mod => mod.name)).toEqual(['@frigear-nu/auth', '@frigear-nu/users', '@acme/tickets'])
    expect(modules[0]).toMatchObject({ firstParty: true, version: '0.6.8' })
    expect(modules[2]).toMatchObject({ firstParty: false, description: 'Third-party tickets' })
  })

  it('filters on name and description', async () => {
    expect((await searchModules('ticket')).map(mod => mod.name)).toEqual(['@acme/tickets'])
  })
})

describe('findModule', () => {
  it('finds a module by short or full name, and an unscoped third-party package', async () => {
    expect((await findModule('users'))?.name).toBe('@frigear-nu/users')
    expect((await findModule('@frigear-nu/users'))?.name).toBe('@frigear-nu/users')
    expect(await findModule('nuxt-thing')).toMatchObject({ name: 'nuxt-thing', entry: 'nuxt-thing/nuxt' })
    expect(await findModule('@acme/missing')).toBeUndefined()
  })
})

describe('module list', () => {
  it('prints JSON and marks the modules the app has', async () => {
    await makeApp()
    const out = captureStdout()
    await run(['list', '--json', '--cwd', cwd])
    const modules = JSON.parse(out()) as { name: string, installed?: string }[]
    expect(modules.find(mod => mod.name === '@frigear-nu/auth')?.installed).toBe('^0.6.8')
    expect(modules.find(mod => mod.name === '@frigear-nu/users')?.installed).toBeUndefined()
  })

  it('puts third-party modules in their own section', async () => {
    const out = captureStdout()
    vi.spyOn(consola, 'info').mockImplementation(() => {})
    await run(['list', '--cwd', cwd])
    const text = out()
    expect(text.indexOf('Third-party')).toBeGreaterThan(text.indexOf('users'))
    expect(text.indexOf('@acme/tickets')).toBeGreaterThan(text.indexOf('Third-party'))
  })
})

describe('module info', () => {
  it('prints the same for the short and the full name', async () => {
    const out = captureStdout()
    await run(['info', 'users', '--cwd', cwd])
    const short = out()
    await run(['info', '@frigear-nu/users', '--cwd', cwd])
    expect(out()).toBe(short + short)
    expect(short).toContain('3.1.5')
    expect(short).toContain('Pulls in:    auth')
    expect(short).not.toContain('module-kit')
    expect(short).toContain('Works with:  admin (optional)')
    expect(short).toContain('module add users')
    expect(short).toContain('Publisher:   Frigear')
  })

  it('marks a third-party module', async () => {
    const out = captureStdout()
    await run(['info', 'nuxt-thing', '--cwd', cwd])
    expect(out()).toContain('third-party, not reviewed by Frigear')
  })

  it('exits with an error for an unknown module', async () => {
    vi.spyOn(consola, 'error').mockImplementation(() => {})
    await expect(run(['info', 'nope', '--cwd', cwd])).rejects.toThrow('process.exit(1)')
  })
})

describe('module add', () => {
  const pick = async (rawArgs: string[], picked: string[]) => {
    const isTTY = process.stdin.isTTY
    process.stdin.isTTY = true
    const prompt = vi.spyOn(consola, 'prompt').mockResolvedValue(picked as never)
    try {
      await run(['add', ...rawArgs, '--cwd', cwd])
    }
    finally {
      process.stdin.isTTY = isTTY
    }
    return (prompt.mock.calls[0]![1] as { options: { value: string, hint?: string }[] }).options
  }

  it('opens a picker of Frigear modules without names and installs what was picked', async () => {
    const app = await makeApp()
    const options = await pick([], ['@frigear-nu/users'])
    expect(options.map(option => option.value)).toEqual(['@frigear-nu/users'])
    expect(addDeps).toHaveBeenCalledWith(['@frigear-nu/users'], app)
    expect(await readFile(join(app, 'nuxt.config.ts'), 'utf-8')).toContain('@frigear-nu/users')
  })

  it('offers third-party modules with --all, marked, and warns when installing one', async () => {
    const app = await makeApp()
    let stderr = ''
    vi.spyOn(process.stderr, 'write').mockImplementation((chunk) => {
      stderr += String(chunk)
      return true
    })
    const options = await pick(['--all'], ['@frigear-nu/users', '@acme/tickets'])
    expect(options.find(option => option.value === '@acme/tickets')?.hint).toContain('third-party')
    expect(addDeps).toHaveBeenCalledWith(['@frigear-nu/users', '@acme/tickets'], app)
    expect(stderr).toMatch(/Third-party, not reviewed by Frigear: @acme\/tickets/)
    expect(await readFile(join(app, 'nuxt.config.ts'), 'utf-8')).toContain('@acme/tickets')
  })

  it('asks for names when there is no terminal', async () => {
    await makeApp()
    const isTTY = process.stdin.isTTY
    process.stdin.isTTY = false
    vi.spyOn(consola, 'error').mockImplementation(() => {})
    try {
      await expect(run(['add', '--cwd', cwd])).rejects.toThrow('process.exit(1)')
    }
    finally {
      process.stdin.isTTY = isTTY
    }
  })
})
