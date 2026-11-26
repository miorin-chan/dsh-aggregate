import { getField, isRecord, isStringArray } from './data.mts'
import { AggregateError } from './errors.mts'
import type { AggregateManifest, DependencyEntries } from './types.mts'

export const CLIENT_INJECT = [
  '@deepseek-ai/dsh-client-locale',
  '@deepseek-ai/dsh-api-remotes',
  '@deepseek-ai/dsh-client-ui-plugin-manager',
  '@deepseek-ai/dsh-client-ui-slots',
] as const

/**
 * Return the package.json that `generate` should write.
 *
 * Existing package metadata and unrelated dependencies are preserved. The
 * managed fields are `exports['.']` & `exports['./client']`, the declared
 * dependency specs, `dsh.bundle.patch`, `dsh.client`, and `dsh.aggregate` v1,
 * whose `plugins` list lets a later generation remove dropped dependencies.
 */
export function buildPackageJson(
  manifest: AggregateManifest,
  dependencies: DependencyEntries,
  existing?: Record<string, unknown>,
): Record<string, unknown> {
  const pkg =
    existing === undefined
      ? newPackageJson(manifest)
      : structuredClone(existing)

  if (existing !== undefined && pkg.name !== manifest.name) {
    throw new AggregateError(
      `package.json name ${JSON.stringify(pkg.name)} does not match aggregate.yml name ${JSON.stringify(manifest.name)}`,
    )
  }

  const rawExports = pkg.exports === undefined ? {} : pkg.exports
  if (!isRecord(rawExports)) {
    throw new AggregateError('package.json exports must be a mapping')
  }
  const restExports = { ...rawExports }
  delete restExports['.']
  delete restExports['./client']
  pkg.exports = {
    '.': './index.js',
    './client': './client.js',
    ...restExports,
  }

  const dsh = pkg.dsh === undefined ? {} : pkg.dsh
  if (!isRecord(dsh)) {
    throw new AggregateError('package.json dsh must be a mapping')
  }
  pkg.dsh = dsh
  const bundle = dsh.bundle === undefined ? {} : dsh.bundle
  if (!isRecord(bundle)) {
    throw new AggregateError('package.json dsh.bundle must be a mapping')
  }
  dsh.bundle = bundle
  const declared = pkg.dependencies === undefined ? {} : pkg.dependencies
  if (!isRecord(declared)) {
    throw new AggregateError('package.json dependencies must be a mapping')
  }

  const aggregate = dsh.aggregate
  if (aggregate !== undefined && !isRecord(aggregate)) {
    throw new AggregateError('package.json dsh.aggregate must be a mapping')
  }
  const previous = aggregate?.plugins
  if (previous !== undefined && !isStringArray(previous)) {
    throw new AggregateError('package.json dsh.aggregate.plugins must be a list of package names')
  }

  bundle.patch = manifest.patch
  dsh.client = {
    platform: 'web',
    immediately: true,
    inject: [...CLIENT_INJECT],
  }

  const names = manifest.plugins.map(plugin => plugin.name)
  const defaults = Object.fromEntries(manifest.plugins.map(plugin => [plugin.name, plugin.enabled]))
  const deps = { ...declared }
  for (const name of previous ?? []) {
    if (!names.includes(name)) delete deps[name]
  }
  for (const [name, spec] of dependencies) deps[name] = spec
  pkg.dependencies = deps
  dsh.aggregate = {
    version: 1,
    runtimeRowId: manifest.runtimeRowId,
    plugins: names,
    defaults,
  }
  return pkg
}

/** Return every drift problem in an existing package.json; empty means current. */
export function validatePackageJson(
  pkg: Record<string, unknown>,
  manifest: AggregateManifest,
  dependencies: DependencyEntries,
): string[] {
  const problems: string[] = []
  if (pkg.name !== manifest.name) {
    problems.push(
      `name: expected ${JSON.stringify(manifest.name)}, found ${JSON.stringify(pkg.name)}`,
    )
  }

  if (!isRecord(pkg.exports)) {
    problems.push('exports: expected a mapping')
  } else {
    if (pkg.exports['.'] !== './index.js') {
      problems.push(`exports["."]: expected "./index.js", found ${JSON.stringify(pkg.exports['.'])}`)
    }
    if (pkg.exports['./client'] !== './client.js') {
      problems.push(`exports["./client"]: expected "./client.js", found ${JSON.stringify(pkg.exports['./client'])}`)
    }
  }

  const aggregate = getField(pkg.dsh, 'aggregate')
  const actual = getField(aggregate, 'plugins')
  const declared = pkg.dependencies ?? {}
  if (!isRecord(declared)) {
    problems.push('dependencies: expected a mapping')
  } else {
    for (const [name, spec] of dependencies) {
      if (declared[name] !== spec) {
        problems.push(
          `dependencies.${name}: expected ${JSON.stringify(spec)}, ` +
            `found ${JSON.stringify(declared[name])}`,
        )
      }
    }
    for (const name of Array.isArray(actual) ? actual : []) {
      if (!manifest.plugins.some(plugin => plugin.name === name) && declared[String(name)] !== undefined) {
        problems.push(`dependencies.${name}: stale dependency for a plugin removed from aggregate.yml`)
      }
    }
  }

  const patch = getField(getField(pkg.dsh, 'bundle'), 'patch')
  if (patch !== manifest.patch) {
    problems.push(
      `dsh.bundle.patch: expected ${JSON.stringify(manifest.patch)}, ` +
        `found ${JSON.stringify(patch)}`,
    )
  }

  const client = getField(pkg.dsh, 'client')
  if (!isRecord(client)) {
    problems.push('dsh.client: expected a mapping')
  } else {
    if (client.platform !== 'web') {
      problems.push(`dsh.client.platform: expected "web", found ${JSON.stringify(client.platform)}`)
    }
    if (client.immediately !== true) {
      problems.push(`dsh.client.immediately: expected true, found ${JSON.stringify(client.immediately)}`)
    }
    if (!isStringArray(client.inject) || client.inject.join('\0') !== CLIENT_INJECT.join('\0')) {
      problems.push(`dsh.client.inject: expected ${JSON.stringify(CLIENT_INJECT)}, found ${JSON.stringify(client.inject)}`)
    }
  }

  const version = getField(aggregate, 'version')
  if (version !== 1) {
    problems.push(`dsh.aggregate.version: expected 1, found ${JSON.stringify(version)}`)
  }
  const runtimeRowId = getField(aggregate, 'runtimeRowId')
  if (runtimeRowId !== manifest.runtimeRowId) {
    problems.push(
      `dsh.aggregate.runtimeRowId: expected ${JSON.stringify(manifest.runtimeRowId)}, ` +
        `found ${JSON.stringify(runtimeRowId)}`,
    )
  }

  const names = manifest.plugins.map(plugin => plugin.name)
  if (!Array.isArray(actual) || actual.join('\0') !== names.join('\0')) {
    problems.push(
      `dsh.aggregate.plugins: expected ${JSON.stringify(names)}, ` +
        `found ${JSON.stringify(actual)}`,
    )
  }

  const defaults = getField(aggregate, 'defaults')
  if (!isRecord(defaults)) {
    problems.push('dsh.aggregate.defaults: expected a mapping of member package names to booleans')
  } else {
    const expectedKeys = new Set(names)
    for (const plugin of manifest.plugins) {
      if (defaults[plugin.name] !== plugin.enabled) {
        problems.push(
          `dsh.aggregate.defaults.${plugin.name}: expected ${JSON.stringify(plugin.enabled)}, ` +
            `found ${JSON.stringify(defaults[plugin.name])}`,
        )
      }
    }
    for (const key of Object.keys(defaults)) {
      if (!expectedKeys.has(key)) {
        problems.push(`dsh.aggregate.defaults.${key}: stale entry for a plugin removed from aggregate.yml`)
      }
    }
  }
  return problems
}

function newPackageJson(manifest: AggregateManifest): Record<string, unknown> {
  const pkg: Record<string, unknown> = {
    name: manifest.name,
    version: manifest.version,
    private: manifest.private,
  }
  if (manifest.description !== undefined) pkg.description = manifest.description
  if (manifest.license !== undefined) pkg.license = manifest.license
  if (manifest.keywords !== undefined) pkg.keywords = manifest.keywords
  pkg.type = 'module'
  if (manifest.engines !== undefined) pkg.engines = manifest.engines
  pkg.exports = {
    '.': './index.js',
    './client': './client.js',
  }
  pkg.dependencies = {}
  return pkg
}
