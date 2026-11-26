import { existsSync } from 'node:fs'
import { mkdir, readFile, realpath, writeFile } from 'node:fs/promises'
import { dirname, join, resolve, sep } from 'node:path'
import { getField, isRecord } from './data.mts'
import { firstDifference } from './diff.mts'
import { AggregateError, isMissingFile } from './errors.mts'
import { loadManifest } from './manifest.mts'
import { buildPackageJson, validatePackageJson } from './package.mts'
import { displayPath } from './paths.mts'
import { buildPlan } from './plugins.mts'
import { renderPatch } from './render.mts'
import { buildRuntimeSources } from './runtime-build.mts'
import { isExactVersion } from './specifiers.mts'
import type { AggregateManifest, AggregatePlan } from './types.mts'

interface AggregateResult {
  manifest: AggregateManifest
  plan: AggregatePlan
  packagePath: string
  patchPath: string
  hostPath: string
  clientPath: string
}

/**
 * Write `package.json`, `cordis.patch.yml`, `src/host/index.ts`, and `src/client/index.ts` from `aggregate.yml`.
 *
 * The output paths are checked before writing: generated files must live inside the
 * aggregate package and must never overwrite a plugin's own files.
 */
export async function generate(manifestPath: string): Promise<AggregateResult> {
  const manifest = await loadManifest(manifestPath)
  const plan = await buildPlan(manifest)
  const patch = renderPatch(plan.rows, plan.runtimeRow)
  const { hostSource, clientSource } = buildRuntimeSources(manifest)
  const packagePath = join(manifest.dir, 'package.json')
  const patchPath = resolve(manifest.dir, manifest.patch)
  const hostPath = join(manifest.dir, 'src', 'host', 'index.ts')
  const clientPath = join(manifest.dir, 'src', 'client', 'index.ts')
  assertOutputs(manifest, plan, { patchPath, packagePath, hostPath, clientPath })

  const existing = await readJson(packagePath, true)
  const next = buildPackageJson(manifest, plan.dependencies, existing)

  await writeIfChanged(packagePath, `${JSON.stringify(next, null, 2)}\n`)
  await writeIfChanged(patchPath, patch)
  await writeIfChanged(hostPath, hostSource)
  await writeIfChanged(clientPath, clientSource)

  return { manifest, plan, packagePath, patchPath, hostPath, clientPath }
}

/** Compare the checked-in outputs with what `generate` would write. */
export async function check(manifestPath: string): Promise<AggregateResult> {
  const manifest = await loadManifest(manifestPath)
  const plan = await buildPlan(manifest)
  const expectedPatch = renderPatch(plan.rows, plan.runtimeRow)
  const { hostSource, clientSource } = buildRuntimeSources(manifest)
  const packagePath = join(manifest.dir, 'package.json')
  const patchPath = resolve(manifest.dir, manifest.patch)
  const hostPath = join(manifest.dir, 'src', 'host', 'index.ts')
  const clientPath = join(manifest.dir, 'src', 'client', 'index.ts')
  assertOutputs(manifest, plan, { patchPath, packagePath, hostPath, clientPath })

  const problems: string[] = []
  await checkGeneratedFile(patchPath, expectedPatch, 'patch', problems)
  await checkGeneratedFile(hostPath, hostSource, 'host source', problems)
  await checkGeneratedFile(clientPath, clientSource, 'client source', problems)

  const pkg = await readJson(packagePath, true)
  if (pkg === undefined) {
    problems.push(`missing package.json: ${displayPath(packagePath, process.cwd())}`)
  } else {
    const packageProblems = validatePackageJson(pkg, manifest, plan.dependencies)
    if (packageProblems.length > 0) {
      problems.push(
        `${displayPath(packagePath, process.cwd())} is out of date:\n` +
          packageProblems.map(problem => `  - ${problem}`).join('\n'),
      )
    }
  }

  if (problems.length > 0) {
    throw new AggregateError(`${problems.join('\n')}\nrun generate to update the aggregate`)
  }
  return { manifest, plan, packagePath, patchPath, hostPath, clientPath }
}

async function checkGeneratedFile(
  path: string,
  expected: string,
  label: string,
  problems: string[],
): Promise<void> {
  let actual
  try {
    actual = await readFile(path, 'utf8')
  } catch (error) {
    if (!isMissingFile(error)) throw error
    problems.push(`missing ${label}: ${displayPath(path, process.cwd())}`)
    return
  }
  if (actual !== expected) {
    problems.push(
      `${displayPath(path, process.cwd())} is out of date:\n${firstDifference(actual, expected)}`,
    )
  }
}

/** Validate publication inputs before building and packing the aggregate bundle. */
export async function verifyRelease(manifestPath: string): Promise<AggregatePlan> {
  const manifest = await loadManifest(manifestPath)
  for (const { name, spec } of manifest.plugins) {
    if (!isExactVersion(spec)) {
      throw new AggregateError(`plugin ${JSON.stringify(name)}: publishing requires an exact registry version, found ${JSON.stringify(spec)}`)
    }
  }

  const plan = await buildPlan(manifest)
  const nodeModules = await realpath(join(manifest.dir, 'node_modules'))
  for (const { name, dir } of plan.plugins) {
    if (!isInside(await realpath(dir), nodeModules)) {
      throw new AggregateError(
        `plugin ${JSON.stringify(name)}: publishing requires a registry install, not a local link; ` +
          'install the committed lockfile in a clean checkout',
      )
    }
  }

  const pkg = await readJson(join(manifest.dir, 'package.json'), false)
  const problems = validatePackageJson(pkg, manifest, plan.dependencies)
  if (problems.length > 0) {
    throw new AggregateError(
      ['package.json is out of date:', ...problems.map(problem => `  - ${problem}`),
        'run generate and update the lockfile before publishing'].join('\n'),
    )
  }

  const runtimeSpec = getField(pkg.devDependencies, '@miorin/dsh-aggregate')
  if (runtimeSpec !== undefined) {
    if (typeof runtimeSpec !== 'string' || !isExactVersion(runtimeSpec)) {
      throw new AggregateError(
        `devDependencies["@miorin/dsh-aggregate"]: publishing requires an exact registry version, found ${JSON.stringify(runtimeSpec)}`,
      )
    }
    const runtimeDir = join(manifest.dir, 'node_modules', '@miorin', 'dsh-aggregate')
    if (!existsSync(join(runtimeDir, 'package.json')) || !isInside(await realpath(runtimeDir), nodeModules)) {
      throw new AggregateError(
        'devDependencies["@miorin/dsh-aggregate"]: publishing requires a registry install, not a local link; ' +
          'install the committed lockfile in a clean checkout',
      )
    }
    const installedPkg = await readJson(join(runtimeDir, 'package.json'), false)
    if (installedPkg.version !== runtimeSpec) {
      throw new AggregateError(
        `devDependencies["@miorin/dsh-aggregate"]: expected version ${runtimeSpec}, found ${JSON.stringify(installedPkg.version)}`,
      )
    }
  }

  return plan
}

async function writeIfChanged(path: string, value: string): Promise<void> {
  let current
  try {
    current = await readFile(path, 'utf8')
  } catch (error) {
    if (!isMissingFile(error)) throw error
  }
  if (current === value) return

  await mkdir(dirname(path), { recursive: true })
  await writeFile(path, value)
}

function assertOutputs(
  manifest: AggregateManifest,
  plan: AggregatePlan,
  outputs: { patchPath: string; packagePath: string; hostPath: string; clientPath: string },
): void {
  for (const [label, path] of [
    ['patch', outputs.patchPath],
    ['package.json', outputs.packagePath],
    ['src/host/index.ts', outputs.hostPath],
    ['src/client/index.ts', outputs.clientPath],
  ] as const) {
    if (!isInside(path, manifest.dir)) {
      throw new AggregateError(`${label} path ${path} escapes the aggregate package ${manifest.dir}`)
    }
    for (const plugin of plan.plugins) {
      if (isInside(path, plugin.dir)) {
        throw new AggregateError(
          `${label} path ${path} is inside plugin ${plugin.name}; choose a path outside plugin directories`,
        )
      }
    }
  }
}

function isInside(path: string, dir: string): boolean {
  return path === dir || path.startsWith(dir + sep)
}

async function readJson(path: string, allowMissing: false): Promise<Record<string, unknown>>
async function readJson(path: string, allowMissing: true): Promise<Record<string, unknown> | undefined>
async function readJson(path: string, allowMissing: boolean): Promise<Record<string, unknown> | undefined> {
  let text
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if (isMissingFile(error)) {
      if (allowMissing) return undefined
      throw new AggregateError(`package.json not found: ${path}`)
    }
    throw error
  }

  let value: unknown
  try {
    value = JSON.parse(text)
  } catch (error) {
    if (error instanceof SyntaxError) {
      throw new AggregateError(`cannot parse ${path}: ${error.message}`)
    }
    throw error
  }
  if (!isRecord(value)) throw new AggregateError(`${path} must contain a JSON object`)
  return value
}
