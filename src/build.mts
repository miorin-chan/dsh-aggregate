import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { chmod, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bundleAggregate } from './bundle.mts'
import { isMissingFile } from './lib/errors.mts'

const root = fileURLToPath(new URL('..', import.meta.url))
const distDir = join(root, 'dist')
const distRuntimeDir = join(distDir, 'runtime')
const cliOutput = join(distDir, 'cli.mjs')
const require = createRequire(import.meta.url)
const tscBin = require.resolve('typescript/bin/tsc')
const check = process.argv.includes('--check')

async function collectFiles(dir: string, prefix = ''): Promise<Map<string, Buffer>> {
  const result = new Map<string, Buffer>()
  const entries = await readdir(dir, { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      for (const [k, v] of await collectFiles(full, rel)) result.set(k, v)
    } else if (entry.isFile()) {
      result.set(rel, await readFile(full))
    }
  }
  return result
}

const expectedCli = await bundleAggregate()

if (check) {
  let stale = false
  let actualCli: string | undefined
  try {
    actualCli = await readFile(cliOutput, 'utf8')
  } catch (error) {
    if (!isMissingFile(error)) throw error
  }
  if (actualCli !== expectedCli) {
    console.error('dist/cli.mjs is missing or stale. Run npm run build.')
    stale = true
  }

  const stageDir = await mkdtemp(join(tmpdir(), 'dsh-aggregate-build-check-'))
  try {
    execFileSync(process.execPath, [tscBin, '-p', join(root, 'tsconfig.build.json'), '--outDir', stageDir], {
      cwd: root,
      stdio: 'inherit',
    })
    const expectedRuntime = await collectFiles(join(stageDir, 'runtime'))
    let actualRuntime: Map<string, Buffer>
    try {
      actualRuntime = await collectFiles(distRuntimeDir)
    } catch (error) {
      if (!isMissingFile(error)) throw error
      actualRuntime = new Map()
    }
    const keys = new Set([...expectedRuntime.keys(), ...actualRuntime.keys()])
    for (const key of [...keys].sort()) {
      const exp = expectedRuntime.get(key)
      const act = actualRuntime.get(key)
      if (!exp || !act || !exp.equals(act)) {
        console.error(`dist/runtime/${key} is missing, extra, or stale. Run npm run build.`)
        stale = true
      }
    }
  } finally {
    await rm(stageDir, { recursive: true, force: true })
  }

  if (stale) process.exitCode = 1
} else {
  await mkdir(distDir, { recursive: true })
  await rm(distRuntimeDir, { recursive: true, force: true })
  execFileSync(process.execPath, [tscBin, '-p', join(root, 'tsconfig.build.json')], {
    cwd: root,
    stdio: 'inherit',
  })

  let currentCli: string | undefined
  try {
    currentCli = await readFile(cliOutput, 'utf8')
  } catch (error) {
    if (!isMissingFile(error)) throw error
  }
  if (currentCli !== expectedCli) {
    const temporary = `${cliOutput}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, expectedCli)
      await chmod(temporary, 0o755)
      await rename(temporary, cliOutput)
    } catch (error) {
      await rm(temporary, { force: true })
      throw error
    }
  } else {
    await chmod(cliOutput, 0o755)
  }
}
