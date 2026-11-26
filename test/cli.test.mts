import assert from 'node:assert/strict'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { isScalar } from 'yaml'
import { copyFixture, parseRows, readJson, runCli, snapshot, writeJson } from '../test-support/helpers.mts'

test('generates dependencies and a patch that preserves tags and block scalars', t => {
  const dir = copyFixture('basic', t)
  const before = snapshot(join(dir, 'plugins'))

  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)

  const pkg = readJson(join(dir, 'package.json'))
  assert.equal(pkg.dependencies['left-pad'], '1.0.0')
  assert.equal(pkg.dependencies.alpha, 'link:./plugins/alpha')
  assert.equal(pkg.dependencies.beta, 'link:./plugins/beta')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.equal(pkg.exports?.['.'], './index.js')
  assert.equal(pkg.exports?.['./client'], './client.js')
  assert.equal(pkg.dsh.client?.platform, 'web')
  assert.equal(pkg.dsh.client?.immediately, true)
  assert.equal(pkg.dsh.aggregate.version, 1)
  assert.equal(pkg.dsh.aggregate.runtimeRowId, 'dsh-aggregate-fixture')
  assert.deepEqual(pkg.dsh.aggregate.plugins, ['alpha', 'beta'])
  assert.deepEqual(pkg.dsh.aggregate.defaults, { alpha: true, beta: true })
  assert.equal(pkg.scripts.test, 'true')
  const hostSource = readFileSync(join(dir, 'src', 'host', 'index.ts'), 'utf8')
  const clientSource = readFileSync(join(dir, 'src', 'client', 'index.ts'), 'utf8')
  assert.match(hostSource, /export const name = "@local\/dsh-aggregate-fixture"/)
  assert.match(hostSource, /export function apply\(\): void \{\}/)
  assert.match(clientSource, /import \{ createAggregateClient \} from '@miorin\/dsh-aggregate\/client'/)
  assert.match(clientSource, /bundleName: "@local\/dsh-aggregate-fixture"/)
  assert.match(clientSource, /"alpha": true/)
  assert.match(clientSource, /"beta": true/)

  const patch = readFileSync(join(dir, 'cordis.patch.yml'), 'utf8')
  assert.match(patch, /# alpha\n/)
  assert.match(patch, /!!js "process\.platform === 'win32' \? 'win' : 'posix'"/)
  assert.match(patch, /!!js process\.platform === 'win32'/)

  const rows = parseRows(patch)
  assert.deepEqual(rows.map(row => row.get('id')), ['alpha', 'beta', 'dsh-aggregate-fixture'])
  assert.equal(rows[2].get('name'), '@local/dsh-aggregate-fixture')
  for (const key of ['mode', 'plain']) {
    const value = rows[0].getIn(['config', key], true)
    assert.ok(isScalar(value))
    assert.equal(value.tag, 'tag:yaml.org,2002:js')
  }
  const note = rows[0].getIn(['config', 'note'], true)
  assert.ok(isScalar(note))
  assert.equal(note.type, 'BLOCK_LITERAL')

  const checked = runCli(dir, 'check')
  assert.equal(checked.status, 0, checked.output)
  assert.deepEqual(snapshot(join(dir, 'plugins')), before)
  assert.equal(existsSync(join(dir, 'dsh-home')), false)
  assert.equal(existsSync(join(dir, 'node_modules')), false)
})

test('check reports patch and package drift without writing', t => {
  const dir = copyFixture('basic', t)
  assert.equal(runCli(dir, 'generate').status, 0)

  const patchPath = join(dir, 'cordis.patch.yml')
  writeFileSync(patchPath, `${readFileSync(patchPath, 'utf8')}# manual edit\n`)
  const patchDrift = runCli(dir, 'check')
  assert.equal(patchDrift.status, 1, patchDrift.output)
  assert.match(patchDrift.output, /is out of date/)
  assert.match(patchDrift.output, /manual edit/)

  assert.equal(runCli(dir, 'generate').status, 0)
  const pkg = readJson(join(dir, 'package.json'))
  pkg.dependencies.alpha = 'link:./plugins/other'
  writeJson(join(dir, 'package.json'), pkg)
  const packageDrift = runCli(dir, 'check')
  assert.equal(packageDrift.status, 1, packageDrift.output)
  assert.match(packageDrift.output, /dependencies\.alpha/)

  assert.equal(runCli(dir, 'generate').status, 0)
  writeFileSync(join(dir, 'src', 'client', 'index.ts'), '// stale client\n')
  const clientDrift = runCli(dir, 'check')
  assert.equal(clientDrift.status, 1, clientDrift.output)
  assert.match(clientDrift.output, /index\.ts is out of date/)

  assert.equal(runCli(dir, 'generate').status, 0)
  const driftedDefaults = readJson(join(dir, 'package.json'))
  driftedDefaults.dsh.aggregate.defaults = { alpha: true, beta: false }
  writeJson(join(dir, 'package.json'), driftedDefaults)
  const defaultsDrift = runCli(dir, 'check')
  assert.equal(defaultsDrift.status, 1, defaultsDrift.output)
  assert.match(defaultsDrift.output, /dsh\.aggregate\.defaults\.beta/)

  assert.equal(runCli(dir, 'generate').status, 0)
  const missingDefaults = readJson(join(dir, 'package.json'))
  delete missingDefaults.dsh.aggregate.defaults
  writeJson(join(dir, 'package.json'), missingDefaults)
  const missingDefaultsDrift = runCli(dir, 'check')
  assert.equal(missingDefaultsDrift.status, 1, missingDefaultsDrift.output)
  assert.match(missingDefaultsDrift.output, /dsh\.aggregate\.defaults/)

  assert.equal(runCli(dir, 'generate').status, 0)
  const current = snapshot(dir)
  assert.equal(runCli(dir, 'check').status, 0)
  assert.deepEqual(snapshot(dir), current)
})

test('check reports missing outputs', t => {
  const dir = copyFixture('basic', t)
  const missingPatch = runCli(dir, 'check')
  assert.equal(missingPatch.status, 1, missingPatch.output)
  assert.match(missingPatch.output, /missing patch/)

  rmSync(join(dir, 'package.json'))
  const missingPackage = runCli(dir, 'check')
  assert.equal(missingPackage.status, 1, missingPackage.output)
  assert.match(missingPackage.output, /missing package\.json/)
})

for (const [fixture, pattern] of [
  ['duplicate', /duplicate loader row id "shared-row"[\s\S]*alpha[\s\S]*beta/],
  ['relative', /filesystem path/],
  ['override', /only insert/],
  ['missing-patch', /dsh\.bundle\.patch/],
  ['mismatch', /declares package "actual"/],
] as const) {
  test(`rejects the ${fixture} fixture`, t => {
    const dir = copyFixture(fixture, t)
    const result = runCli(dir, 'generate')
    assert.equal(result.status, 1, result.output)
    assert.match(result.output, pattern)
  })
}

test('drops dependencies for plugins removed from the manifest', t => {
  const dir = copyFixture('basic', t)
  assert.equal(runCli(dir, 'generate').status, 0)

  writeFileSync(
    join(dir, 'aggregate.yml'),
    [
      "name: '@local/dsh-aggregate-fixture'",
      'version: 0.1.0',
      'private: true',
      'plugins:',
      '  - name: alpha',
      '    spec: link:./plugins/alpha',
      '    enabled: true',
      '',
    ].join('\n'),
  )
  const regenerated = runCli(dir, 'generate')
  assert.equal(regenerated.status, 0, regenerated.output)

  const pkg = readJson(join(dir, 'package.json'))
  assert.equal(pkg.dependencies.alpha, 'link:./plugins/alpha')
  assert.equal(pkg.dependencies.beta, undefined)
  assert.deepEqual(pkg.dsh.aggregate.plugins, ['alpha'])
  assert.deepEqual(pkg.dsh.aggregate.defaults, { alpha: true })
  assert.doesNotMatch(readFileSync(join(dir, 'cordis.patch.yml'), 'utf8'), /id: beta/)
  assert.equal(runCli(dir, 'check').status, 0)
})

test('creates a missing package.json from the manifest', t => {
  const dir = copyFixture('basic', t)
  rmSync(join(dir, 'package.json'))

  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)

  const pkg = readJson(join(dir, 'package.json'))
  assert.equal(pkg.name, '@local/dsh-aggregate-fixture')
  assert.equal(pkg.version, '0.1.0')
  assert.equal(pkg.private, true)
  assert.equal(pkg.description, 'Fixture for the dsh-aggregate tests.')
  assert.equal(pkg.license, 'MIT')
  assert.deepEqual(pkg.keywords, ['dsh-plugin'])
  assert.equal(pkg.type, 'module')
  assert.equal(pkg.engines.dsh, '>=0.2.2-rc.5')
  assert.deepEqual(pkg.dependencies, {
    alpha: 'link:./plugins/alpha',
    beta: 'link:./plugins/beta',
  })
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  assert.deepEqual(pkg.dsh.aggregate.plugins, ['alpha', 'beta'])
  assert.deepEqual(pkg.dsh.aggregate.defaults, { alpha: true, beta: true })
})

test('accepts a scoped package and a subpath row', t => {
  const dir = copyFixture('scoped', t)
  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)
  assert.match(readFileSync(join(dir, 'cordis.patch.yml'), 'utf8'), /name: '@local\/alpha\/sub'/)
  assert.equal(runCli(dir, 'check').status, 0)
})

test('rejects duplicate manifest entries and unsupported specs', t => {
  const dir = copyFixture('basic', t)
  const manifestPath = join(dir, 'aggregate.yml')
  const original = readFileSync(manifestPath, 'utf8')

  writeFileSync(
    manifestPath,
    original.replace(
      '  - name: beta\n    spec: link:./plugins/beta\n    enabled: true',
      '  - name: alpha\n    spec: link:./plugins/alpha\n    enabled: true',
    ),
  )
  const duplicate = runCli(dir, 'generate')
  assert.equal(duplicate.status, 1, duplicate.output)
  assert.match(duplicate.output, /listed twice/)

  writeFileSync(manifestPath, original.replace('link:./plugins/alpha', 'workspace:*'))
  const workspace = runCli(dir, 'generate')
  assert.equal(workspace.status, 1, workspace.output)
  assert.match(workspace.output, /workspace: specs are not portable/)

  writeFileSync(manifestPath, `${original}extra: true\n`)
  const unknown = runCli(dir, 'generate')
  assert.equal(unknown.status, 1, unknown.output)
  assert.match(unknown.output, /unknown key/)
})

test('supports an explicit manifest path', t => {
  const dir = copyFixture('basic', t)
  writeFileSync(join(dir, 'manifest.yml'), readFileSync(join(dir, 'aggregate.yml')))
  rmSync(join(dir, 'aggregate.yml'))

  const generated = runCli(dir, 'generate', '--manifest', 'manifest.yml')
  assert.equal(generated.status, 0, generated.output)
  assert.equal(runCli(dir, 'check', '--manifest=manifest.yml').status, 0)
})

test('emits disabled: true for enabled: false, strips inherited disabled for enabled: true, and rejects missing/invalid enabled', t => {
  const dir = copyFixture('basic', t)
  // Give alpha an inherited disabled: true in its own patch to verify enabled: true strips it.
  const alphaPatch = join(dir, 'plugins', 'alpha', 'cordis.patch.yml')
  writeFileSync(alphaPatch, readFileSync(alphaPatch, 'utf8').replace('id: alpha\n', 'id: alpha\n      disabled: true\n'))

  const manifestPath = join(dir, 'aggregate.yml')
  writeFileSync(
    manifestPath,
    readFileSync(manifestPath, 'utf8').replace(
      '  - name: beta\n    spec: link:./plugins/beta\n    enabled: true',
      '  - name: beta\n    spec: link:./plugins/beta\n    enabled: false',
    ),
  )

  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)

  const pkg = readJson(join(dir, 'package.json'))
  assert.deepEqual(pkg.dsh.aggregate.defaults, { alpha: true, beta: false })
  const rows = parseRows(readFileSync(join(dir, 'cordis.patch.yml'), 'utf8'))
  assert.equal(rows[0].get('id'), 'alpha')
  assert.equal(rows[0].has('disabled'), false)
  assert.equal(rows[1].get('id'), 'beta')
  assert.equal(rows[1].get('disabled'), true)
  assert.equal(rows[2].get('id'), 'dsh-aggregate-fixture')
  assert.equal(rows[2].has('disabled'), false)
  assert.equal(runCli(dir, 'check').status, 0)

  // Missing enabled
  writeFileSync(
    manifestPath,
    "name: '@local/dsh-aggregate-fixture'\nplugins:\n  - name: alpha\n    spec: link:./plugins/alpha\n",
  )
  const missingEnabled = runCli(dir, 'generate')
  assert.equal(missingEnabled.status, 1, missingEnabled.output)
  assert.match(missingEnabled.output, /enabled must be a boolean/)

  // Non-boolean enabled
  writeFileSync(
    manifestPath,
    "name: '@local/dsh-aggregate-fixture'\nplugins:\n  - name: alpha\n    spec: link:./plugins/alpha\n    enabled: 'yes'\n",
  )
  const invalidEnabled = runCli(dir, 'generate')
  assert.equal(invalidEnabled.status, 1, invalidEnabled.output)
  assert.match(invalidEnabled.output, /enabled must be a boolean/)

  // Bare string entry
  writeFileSync(
    manifestPath,
    "name: '@local/dsh-aggregate-fixture'\nplugins:\n  - alpha\n",
  )
  const bareString = runCli(dir, 'generate')
  assert.equal(bareString.status, 1, bareString.output)
  assert.match(bareString.output, /expected an object/)
})
