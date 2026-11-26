import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { bundleAggregate } from '../src/bundle.mts'
import { copyFixture, readJson, runCli, writeJson } from '../test-support/helpers.mts'

test('the installed bin runs from node_modules without type stripping or tool dependencies', async t => {
  const dir = pinnedFixture(t, 'registry')
  const installed = join(dir, 'node_modules', '@miorin', 'dsh-aggregate')
  const manifest = fileURLToPath(new URL('../package.json', import.meta.url))
  const { bin } = readJson<{ bin: Record<string, string> }>(manifest)
  mkdirSync(join(installed, 'dist'), { recursive: true })
  writeFileSync(join(installed, bin['dsh-aggregate']), await bundleAggregate())

  for (const args of [['--help'], ['generate', '.'], ['check', '.']]) {
    const result = spawnSync(
      process.execPath,
      ['--no-experimental-strip-types', join(installed, bin['dsh-aggregate']), ...args],
      { cwd: dir, encoding: 'utf8' },
    )
    assert.equal(result.status, 0, result.stdout + result.stderr)
  }
})

function pinnedFixture(t: TestContext, source: 'registry' | 'link') {
  const dir = copyFixture('basic', t)
  const manifest = join(dir, 'aggregate.yml')
  writeFileSync(manifest, readFileSync(manifest, 'utf8').replace(/link:\.\/plugins\/(?:alpha|beta)/g, '0.1.0'))
  const dependencies = join(dir, 'node_modules')
  mkdirSync(dependencies)
  for (const name of ['alpha', 'beta']) {
    const checkout = join(dir, 'plugins', name)
    let target = checkout
    if (source === 'registry') {
      target = join(dependencies, '.pnpm', `${name}@0.1.0`, 'node_modules', name)
      cpSync(checkout, target, { recursive: true })
    }
    symlinkSync(target, join(dependencies, name), 'junction')
  }
  return dir
}

test('regenerates a missing patch from exact pins and verifies publication inputs independently of the patch', t => {
  const dir = pinnedFixture(t, 'registry')
  const patchPath = join(dir, 'cordis.patch.yml')
  assert.equal(existsSync(patchPath), false)

  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)
  const patch = readFileSync(patchPath, 'utf8')
  assert.match(patch, /id: alpha[\s\S]+id: beta/)
  rmSync(patchPath)

  const publish = runCli(dir, 'verify-release')
  assert.equal(publish.status, 0, publish.output)
  assert.equal(existsSync(patchPath), false)
  const rebuilt = runCli(dir, 'generate')
  assert.equal(rebuilt.status, 0, rebuilt.output)
  assert.equal(readFileSync(patchPath, 'utf8'), patch)

  const packagePath = join(dir, 'package.json')
  const pkg = readJson(packagePath)
  pkg.dependencies.alpha = 'link:./plugins/alpha'
  writeJson(packagePath, pkg)
  const drift = runCli(dir, 'verify-release')
  assert.equal(drift.status, 1, drift.output)
  assert.match(drift.stderr, /dependencies\.alpha: expected "0\.1\.0", found "link:/)
  assert.deepEqual(readJson(packagePath), pkg)
  assert.equal(readFileSync(patchPath, 'utf8'), patch)
})

test('permits version-matched local links for development and rejects them for publication', t => {
  const dir = pinnedFixture(t, 'link')
  const generated = runCli(dir, 'generate')
  assert.equal(generated.status, 0, generated.output)
  const patchPath = join(dir, 'cordis.patch.yml')
  const patch = readFileSync(patchPath, 'utf8')

  const publish = runCli(dir, 'verify-release')
  assert.equal(publish.status, 1, publish.output)
  assert.match(publish.stderr, /publishing requires a registry install, not a local link/)

  const memberPath = join(dir, 'plugins', 'alpha', 'package.json')
  writeJson(memberPath, { ...readJson<Record<string, unknown>>(memberPath), version: '0.2.0' })
  const mismatched = runCli(dir, 'generate')
  assert.equal(mismatched.status, 1, mismatched.output)
  assert.match(mismatched.stderr, /expected version 0\.1\.0, found "0\.2\.0"/)
  assert.equal(readFileSync(patchPath, 'utf8'), patch)
})

test('rejects a declared link spec before publishing', t => {
  const dir = copyFixture('basic', t)
  const publish = runCli(dir, 'verify-release')
  assert.equal(publish.status, 1, publish.output)
  assert.match(publish.stderr, /publishing requires an exact registry version, found "link:/)
  assert.equal(existsSync(join(dir, 'cordis.patch.yml')), false)
})

test('verify-release requires an exact registry @miorin/dsh-aggregate devDependency inside node_modules', t => {
  const dir = pinnedFixture(t, 'registry')
  assert.equal(runCli(dir, 'generate').status, 0)

  const pkgPath = join(dir, 'package.json')
  const basePkg = readJson<Record<string, unknown>>(pkgPath)

  // Local link spec in devDependencies is rejected.
  writeJson(pkgPath, { ...basePkg, devDependencies: { '@miorin/dsh-aggregate': 'link:../../packages/dsh-aggregate' } })
  const linkSpec = runCli(dir, 'verify-release')
  assert.equal(linkSpec.status, 1, linkSpec.output)
  assert.match(linkSpec.stderr, /devDependencies\["@miorin\/dsh-aggregate"\].*exact registry version/)

  // Exact version pointing to an external symlinked checkout is rejected.
  writeJson(pkgPath, { ...basePkg, devDependencies: { '@miorin/dsh-aggregate': '0.1.0' } })
  mkdirSync(join(dir, 'node_modules', '@miorin'), { recursive: true })
  const externalCheckout = join(dir, 'plugins', 'external-aggregate')
  mkdirSync(externalCheckout, { recursive: true })
  writeJson(join(externalCheckout, 'package.json'), { name: '@miorin/dsh-aggregate', version: '0.1.0' })
  symlinkSync(externalCheckout, join(dir, 'node_modules', '@miorin', 'dsh-aggregate'), 'junction')
  const externalLink = runCli(dir, 'verify-release')
  assert.equal(externalLink.status, 1, externalLink.output)
  assert.match(externalLink.stderr, /devDependencies\["@miorin\/dsh-aggregate"\].*registry install/)

  // Real installed package inside node_modules/.pnpm matching version 0.1.0 passes.
  rmSync(join(dir, 'node_modules', '@miorin', 'dsh-aggregate'))
  const pnpmPkgDir = join(dir, 'node_modules', '.pnpm', '@miorin+dsh-aggregate@0.1.0', 'node_modules', '@miorin', 'dsh-aggregate')
  mkdirSync(pnpmPkgDir, { recursive: true })
  writeJson(join(pnpmPkgDir, 'package.json'), { name: '@miorin/dsh-aggregate', version: '0.1.0' })
  symlinkSync(pnpmPkgDir, join(dir, 'node_modules', '@miorin', 'dsh-aggregate'), 'junction')
  const valid = runCli(dir, 'verify-release')
  assert.equal(valid.status, 0, valid.output)
})
