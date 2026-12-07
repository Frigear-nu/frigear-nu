#!/usr/bin/env node
// Times what a new project made from each starter costs: install, dev server start (cold and warm) and build of every
// app. Each starter is copied out of the repo the way `giget` users get it (published @frigear-nu versions, no
// `.nuxt`), one at a time so the runs do not load each other. Zero dependencies; run from the repo root. Needs pnpm on
// PATH and free local ports.
//
//   node scripts/bench-starters.mjs [starter...] [--mode both|starter|repo] [--out <dir>] [--runs <n>] [--skip-install]
//
// Two setups per starter, to see what keeping the app and the packages in separate repos saves:
//   starter   a copy outside the repo on the published @frigear-nu versions (prebuilt, nothing to build)
//   repo      the same apps inside a fresh clone of this monorepo on `workspace:*` (TypeScript source, stubbed at
//             install; an app build first builds the packages it depends on, as Turbo's `^build` does)
//
//   starter          folders under .starters/ (default: all)
//   --out <dir>      where the copies, logs and results go (default: $TMPDIR/bench-starters)
//   --runs <n>       dev server starts per app; the first is cold, the rest warm (default: 2)
//   --mode <mode>    both (default), starter or repo
//   --skip-install   reuse the copies and clones of an earlier run instead of copying and installing again
//
// Writes <out>/results.json and <out>/results.md, logs per step in <out>/logs/. The pnpm store is whatever is on the
// machine, so install times are with a warm store unless it was pruned.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, createWriteStream, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { cpus, platform, release, tmpdir, totalmem } from 'node:os'
import { join, resolve } from 'node:path'

const root = process.cwd()
const startersDir = join(root, '.starters')
const DEV_TIMEOUT_MS = 240_000

const args = process.argv.slice(2)
const options = { out: join(process.env.TMPDIR || tmpdir(), 'bench-starters'), runs: 2, skipInstall: false, mode: 'both' }
const selected = []
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (arg === '--out') options.out = resolve(args[++i])
  else if (arg === '--runs') options.runs = Math.max(1, Number(args[++i]) || 1)
  else if (arg === '--skip-install') options.skipInstall = true
  else if (arg === '--mode') options.mode = args[++i]
  else if (arg.startsWith('--')) fail(`unknown option ${arg}`)
  else selected.push(arg)
}

if (!['starter', 'repo', 'both'].includes(options.mode)) fail(`--mode is starter, repo or both, not ${options.mode}`)

const allStarters = readdirSync(startersDir).filter(name => existsSync(join(startersDir, name, 'package.json')))
const starters = selected.length ? selected : allStarters
for (const name of starters) if (!allStarters.includes(name)) fail(`unknown starter ${name} (have: ${allStarters.join(', ')})`)

const logsDir = join(options.out, 'logs')
mkdirSync(logsDir, { recursive: true })

function fail(message) {
  console.error(`bench-starters: ${message}`)
  process.exit(1)
}

function log(message) {
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${message}`)
}

function seconds(ms) {
  return ms == null ? null : Math.round(ms / 100) / 10
}

function tail(file, lines = 15) {
  try {
    return readFileSync(file, 'utf8').trimEnd().split('\n').slice(-lines).join('\n')
  }
  catch {
    return ''
  }
}

function dirSize(dir) {
  if (!existsSync(dir)) return null
  let total = 0
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) total += dirSize(path)
    else if (entry.isFile()) total += statSync(path).size
  }
  return total
}

/** Runs a command to completion; resolves with its duration, or the error and the end of its log. */
function timed(label, command, commandArgs, cwd, env = {}) {
  const logFile = join(logsDir, `${label}.log`)
  const out = createWriteStream(logFile)
  const started = performance.now()
  return new Promise((done) => {
    const child = spawn(command, commandArgs, { cwd, env: { ...process.env, CI: '1', ...env }, stdio: ['ignore', 'pipe', 'pipe'] })
    child.stdout.pipe(out, { end: false })
    child.stderr.pipe(out, { end: false })
    child.on('close', (code) => {
      out.end()
      const ms = performance.now() - started
      if (code === 0) done({ ok: true, seconds: seconds(ms) })
      else done({ ok: false, seconds: seconds(ms), error: `exit ${code}`, log: tail(logFile) })
    })
  })
}

function freePort() {
  return new Promise((done, reject) => {
    const server = createServer()
    server.unref()
    server.on('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
}

function killGroup(child) {
  return new Promise((done) => {
    if (child.exitCode != null || child.signalCode != null) return done()
    const timer = setTimeout(() => {
      try {
        process.kill(-child.pid, 'SIGKILL')
      }
      catch {}
    }, 10_000)
    child.once('exit', () => {
      clearTimeout(timer)
      done()
    })
    try {
      process.kill(-child.pid, 'SIGTERM')
    }
    catch {
      clearTimeout(timer)
      done()
    }
  })
}

/**
 * Starts `nuxt dev` for one app and measures the time to the printed local URL (`ready`) and to the first answer of
 * `GET /` that is not a 5xx (`firstResponse`), then stops the whole process group.
 */
async function devRun(label, cwd, app) {
  const port = await freePort()
  const logFile = join(logsDir, `${label}.log`)
  const out = createWriteStream(logFile)
  const started = performance.now()
  const child = spawn('pnpm', ['--filter', `./apps/${app}`, 'exec', 'nuxt', 'dev', '--port', String(port), '--no-tui'], {
    cwd,
    detached: true,
    env: { ...process.env, CI: '1', NO_COLOR: '1', PORT: String(port), NUXT_TELEMETRY_DISABLED: '1' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  // Nuxt prints `➜ Local: http://localhost:3000/` when it listens, before the build, and `Ready in 3.16s → <url>`
  // once the app is built. The server may listen on ::1 only, so the printed URL is what gets fetched.
  let ready = null
  let nuxtReady = null
  let url = null
  let exited = false
  let buffer = ''
  const onData = (chunk) => {
    out.write(chunk)
    if (ready != null) return
    buffer += chunk.toString()
    url ??= buffer.match(/Local:\s+(https?:\/\/\S+)/)?.[1] ?? null
    const match = buffer.match(/Ready in ([\d.]+)(m?s)\b.*?(https?:\/\/\S+)/)
    if (match) {
      ready = performance.now() - started
      nuxtReady = Number(match[1]) * (match[2] === 'ms' ? 1 : 1000)
      url ??= match[3]
    }
  }
  child.stdout.on('data', onData)
  child.stderr.on('data', onData)
  child.on('exit', () => {
    exited = true
  })

  let firstResponse = null
  let status = null
  while (performance.now() - started < DEV_TIMEOUT_MS && !exited) {
    if (!url) {
      await new Promise(r => setTimeout(r, 250))
      continue
    }
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(60_000) })
      await response.arrayBuffer()
      if (response.status < 500) {
        firstResponse = performance.now() - started
        status = response.status
        break
      }
      status = response.status
    }
    catch {}
    await new Promise(r => setTimeout(r, 250))
  }
  const exitedEarly = exited
  await killGroup(child)
  out.end()
  if (firstResponse == null) {
    const reason = exitedEarly ? 'dev server exited' : status ? `still HTTP ${status} after ${DEV_TIMEOUT_MS / 1000}s` : `no answer after ${DEV_TIMEOUT_MS / 1000}s`
    return { ok: false, ready: seconds(ready), nuxtReady: seconds(nuxtReady), error: reason, log: tail(logFile) }
  }
  return { ok: true, ready: seconds(ready), nuxtReady: seconds(nuxtReady), firstResponse: seconds(firstResponse), status }
}

function appPackage(dir) {
  return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
}

/** Times dev (cold, then warm) and build of every Nuxt app under `<dir>/apps`, optionally only the given folders. */
async function benchApps(label, dir, apps, depsBuild) {
  const entries = []
  for (const { folder, app } of apps) {
    const appDir = join(dir, 'apps', folder)
    const pkg = appPackage(appDir)
    const scripts = pkg.scripts ?? {}
    const entry = { app, folder, dev: [], depsBuild: null, build: null, buildLocal: null }
    entries.push(entry)

    // Cold means no Vite/Nitro cache from an earlier dev or build; `nuxt prepare` (postinstall) has run.
    rmSync(join(appDir, 'node_modules', '.cache'), { recursive: true, force: true })
    rmSync(join(appDir, '.nuxt', 'cache'), { recursive: true, force: true })
    for (let run = 1; run <= options.runs; run++) {
      log(`${label}/${app}: dev run ${run}`)
      entry.dev.push(await devRun(`${label}-${app}-dev-${run}`, dir, folder))
    }

    if (depsBuild) {
      log(`${label}/${app}: build the workspace packages it depends on`)
      entry.depsBuild = await depsBuild(pkg.name, `${label}-${app}-deps-build`)
    }
    log(`${label}/${app}: build (${scripts.build})`)
    entry.build = await timed(`${label}-${app}-build`, 'pnpm', ['--filter', `./apps/${folder}`, 'run', 'build'], dir)
    entry.build.outputBytes = dirSize(join(appDir, '.output'))

    if (scripts['build:local']) {
      log(`${label}/${app}: build:local`)
      entry.buildLocal = await timed(`${label}-${app}-build-local`, 'pnpm', ['--filter', `./apps/${folder}`, 'run', 'build:local'], dir)
      entry.buildLocal.outputBytes = dirSize(join(appDir, '.output'))
    }
  }
  return entries
}

function nuxtApps(dir) {
  return readdirSync(join(dir, 'apps')).filter(app => existsSync(join(dir, 'apps', app, 'nuxt.config.ts')))
}

/** The starter as a new project: a copy outside the repo on the published @frigear-nu versions. */
async function benchStarter(starter) {
  const dir = join(options.out, starter)
  const result = { starter, mode: 'starter', install: null, apps: [] }
  log(`${starter}: start`)

  if (!options.skipInstall || !existsSync(join(dir, 'node_modules'))) {
    rmSync(dir, { recursive: true, force: true })
    cpSync(join(startersDir, starter), dir, { recursive: true })
    log(`${starter}: install`)
    result.install = await timed(`${starter}-install`, 'pnpm', ['install', '--no-frozen-lockfile'], dir)
    if (!result.install.ok) {
      log(`${starter}: install failed, skipping`)
      return result
    }
    await timed(`${starter}-prepare-env`, 'pnpm', ['prepare:env'], dir)
  }

  result.apps = await benchApps(starter, dir, nuxtApps(dir).map(app => ({ folder: app, app })))
  log(`${starter}: done`)
  return result
}

/**
 * The same apps inside this monorepo: a fresh local clone of the repo at HEAD, the starter's apps added as
 * `apps/bench-<app>` with their @frigear-nu dependencies on `workspace:*`, the way apps/website consumes the packages
 * (TypeScript source, stubbed at install, built by Turbo before an app build).
 */
async function benchInRepo(starter) {
  const label = `${starter}-in-repo`
  const dir = join(options.out, 'repo', starter)
  const result = { starter, mode: 'repo', install: null, apps: [] }
  log(`${label}: start`)

  const starterApps = nuxtApps(join(startersDir, starter))
  if (!options.skipInstall || !existsSync(join(dir, 'node_modules'))) {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(options.out, 'repo'), { recursive: true })
    execFileSync('git', ['clone', '--quiet', '--shared', root, dir])
    const workspacePackages = new Set(readdirSync(join(dir, 'packages'))
      .filter(folder => existsSync(join(dir, 'packages', folder, 'package.json')))
      .map(folder => appPackage(join(dir, 'packages', folder)).name))
    for (const app of starterApps) {
      const target = join(dir, 'apps', `bench-${app}`)
      cpSync(join(startersDir, starter, 'apps', app), target, { recursive: true })
      const pkg = appPackage(target)
      for (const deps of [pkg.dependencies, pkg.devDependencies]) {
        for (const name of Object.keys(deps ?? {})) if (workspacePackages.has(name)) deps[name] = 'workspace:*'
      }
      writeFileSync(join(target, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
      // The secrets `prepare:env` made for the starter copy, else the example.
      for (const file of ['.env', '.env.example']) {
        const source = join(options.out, starter, 'apps', app, file)
        if (existsSync(source)) {
          cpSync(source, join(target, '.env'))
          break
        }
      }
    }
    log(`${label}: install`)
    result.install = await timed(`${label}-install`, 'pnpm', ['install', '--no-frozen-lockfile'], dir)
    if (!result.install.ok) {
      log(`${label}: install failed, skipping`)
      return result
    }
  }

  const depsBuild = (name, logLabel) => timed(logLabel, 'pnpm', ['exec', 'turbo', 'run', 'build', `--filter=${name}^...`, '--concurrency=4'], dir, { TURBO_TELEMETRY_DISABLED: '1' })
  result.apps = await benchApps(label, dir, starterApps.map(app => ({ folder: `bench-${app}`, app })), depsBuild)
  log(`${label}: done`)
  return result
}

function version(command, commandArgs) {
  try {
    return execFileSync(command, commandArgs, { encoding: 'utf8' }).trim()
  }
  catch {
    return null
  }
}

function cell(step, key = 'seconds') {
  if (!step) return '–'
  if (!step.ok) return `✗ ${step.error}`
  return step[key] == null ? '?' : `${step[key]} s`
}

function mb(bytes) {
  return bytes == null ? '–' : `${Math.round(bytes / 1e5) / 10} MB`
}

function value(step, key = 'seconds') {
  return step?.ok ? step[key] ?? null : null
}

function diff(starter, repo) {
  if (starter == null || repo == null) return '–'
  const saved = Math.round((repo - starter) * 10) / 10
  return `${starter} s vs ${repo} s (${saved >= 0 ? '−' : '+'}${Math.abs(saved)} s)`
}

function setupTable(results, mode) {
  const rows = results.filter(r => r.mode === mode)
  if (!rows.length) return []
  const lines = [
    '',
    mode === 'starter' ? '## Starters (published packages, outside the repo)' : '## Same apps inside the monorepo (`workspace:*`)',
    '',
    '| Starter | Install | App | Dev ready (cold) | First response (cold) | Dev ready (warm) | First response (warm) | Packages build | App build | Output | Build (local mode) |',
    '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |',
  ]
  for (const starter of rows) {
    if (!starter.apps.length) {
      lines.push(`| ${starter.starter} | ${cell(starter.install)} | – | | | | | | | | |`)
      continue
    }
    starter.apps.forEach((app, index) => {
      const cold = app.dev[0]
      const warm = app.dev.length > 1 ? app.dev.at(-1) : null
      lines.push(`| ${index ? '' : starter.starter} | ${index ? '' : cell(starter.install)} | ${app.app} | ${cell(cold, 'ready')} | ${cell(cold, 'firstResponse')} | ${cell(warm, 'ready')} | ${cell(warm, 'firstResponse')} | ${mode === 'starter' ? 'none' : cell(app.depsBuild)} | ${cell(app.build)} | ${mb(app.build?.outputBytes)} | ${app.buildLocal ? `${cell(app.buildLocal)} (${mb(app.buildLocal.outputBytes)})` : '–'} |`)
    })
  }
  return lines
}

function comparison(results) {
  const lines = [
    '',
    '## Starter vs in-repo',
    '',
    'Starter time vs in-repo time, and what the starter setup saves (−) or costs (+). Build = packages build + app build.',
    '',
    '| Starter | App | Install | First response (cold) | First response (warm) | Build |',
    '| --- | --- | --- | --- | --- | --- |',
  ]
  let any = false
  for (const starter of results.filter(r => r.mode === 'starter')) {
    const repo = results.find(r => r.mode === 'repo' && r.starter === starter.starter)
    if (!repo) continue
    starter.apps.forEach((app, index) => {
      const other = repo.apps.find(a => a.app === app.app)
      if (!other) return
      any = true
      const build = step => (value(step.build) == null ? null : Math.round(((value(step.depsBuild) ?? 0) + value(step.build)) * 10) / 10)
      const warm = step => (step.dev.length > 1 ? value(step.dev.at(-1), 'firstResponse') : null)
      lines.push(`| ${index ? '' : starter.starter} | ${app.app} | ${index ? '' : diff(value(starter.install), value(repo.install))} | ${diff(value(app.dev[0], 'firstResponse'), value(other.dev[0], 'firstResponse'))} | ${diff(warm(app), warm(other))} | ${diff(build(app), build(other))} |`)
    })
  }
  return any ? lines : []
}

function markdown(report) {
  const lines = [
    `# Starter benchmark`,
    '',
    `${report.date} · Node ${report.machine.node} · pnpm ${report.machine.pnpm} · ${report.machine.cpu} (${report.machine.cores} cores, ${report.machine.memoryGb} GB) · ${report.machine.os}`,
    '',
    'Dev: wall time from `nuxt dev` to Nuxt\'s `Ready in` line (ready) and to the first non-5xx answer of `GET /` (first response, which includes the SSR/Vite warm-up); run 1 is cold, later runs warm. Installs use the machine\'s pnpm store (warm). In-repo installs cover the whole monorepo, including stubbing every package.',
    ...comparison(report.results),
    ...setupTable(report.results, 'starter'),
    ...setupTable(report.results, 'repo'),
  ]
  const failures = report.results.flatMap((starter) => {
    const name = starter.mode === 'repo' ? `${starter.starter} (in repo)` : starter.starter
    return [
      starter.install && !starter.install.ok ? [`${name} install`, starter.install] : null,
      ...starter.apps.flatMap(app => [
        ...app.dev.map((run, i) => (run.ok ? null : [`${name}/${app.app} dev run ${i + 1}`, run])),
        app.depsBuild && !app.depsBuild.ok ? [`${name}/${app.app} packages build`, app.depsBuild] : null,
        app.build && !app.build.ok ? [`${name}/${app.app} build`, app.build] : null,
        app.buildLocal && !app.buildLocal.ok ? [`${name}/${app.app} build:local`, app.buildLocal] : null,
      ]),
    ]
  }).filter(Boolean)
  if (failures.length) {
    lines.push('', '## Failures')
    for (const [label, step] of failures) lines.push('', `**${label}**: ${step.error}`, '', '```', step.log || '(no output)', '```')
  }
  return `${lines.join('\n')}\n`
}

const report = {
  date: new Date().toISOString(),
  machine: {
    node: process.version,
    pnpm: version('pnpm', ['--version']),
    cpu: cpus()[0]?.model,
    cores: cpus().length,
    memoryGb: Math.round(totalmem() / 2 ** 30),
    os: `${platform()} ${release()}`,
  },
  options,
  results: [],
}

// Keep the results of an earlier run in the same --out for the starters and setups this run does not redo, so the two
// setups can be measured separately and still land in one report.
const previous = join(options.out, 'results.json')
if (existsSync(previous)) {
  const redone = (starter, mode) => starters.includes(starter) && (options.mode === 'both' || options.mode === mode)
  report.results = JSON.parse(readFileSync(previous, 'utf8')).results
    .map(r => ({ mode: 'starter', ...r }))
    .filter(r => !redone(r.starter, r.mode))
}

for (const starter of starters) {
  if (options.mode !== 'repo') report.results.push(await benchStarter(starter))
  if (options.mode !== 'starter') report.results.push(await benchInRepo(starter))
  writeFileSync(join(options.out, 'results.json'), `${JSON.stringify(report, null, 2)}\n`)
  writeFileSync(join(options.out, 'results.md'), markdown(report))
}
log(`results: ${join(options.out, 'results.md')}`)
