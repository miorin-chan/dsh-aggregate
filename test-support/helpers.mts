import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestContext } from 'node:test'
import { fileURLToPath } from 'node:url'
import { isMap, isSeq, parseDocument } from 'yaml'

export type AggregatePackage = {
  name: string
  version: string
  private: boolean
  description: string
  license: string
  keywords: string[]
  type: string
  engines: { dsh: string }
  exports?: Record<string, string>
  dependencies: Record<string, string | undefined>
  devDependencies?: Record<string, string | undefined>
  scripts: Record<string, string>
  dsh: {
    bundle: { patch: string }
    client?: { platform: string; immediately: boolean; inject: string[] }
    aggregate: {
      version?: number
      runtimeRowId?: string
      plugins: string[]
      defaults?: Record<string, boolean>
    }
  }
}

export const CLI = fileURLToPath(new URL('../src/cli.mts', import.meta.url))
export const FIXTURES = fileURLToPath(new URL('../test/fixtures/', import.meta.url))

export function copyFixture(name: string, t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), `dsh-aggregate-${name}-`))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  cpSync(join(FIXTURES, name), dir, { recursive: true })
  return dir
}

export function runCli(dir: string, ...args: string[]) {
  const result = spawnSync(process.execPath, [CLI, ...args], {
    cwd: dir,
    encoding: 'utf8',
    env: { ...process.env, DSH_HOME: join(dir, 'dsh-home') },
  })
  if (result.error) throw result.error
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    stdout: result.stdout,
    stderr: result.stderr,
  }
}

export function readJson<T = AggregatePackage>(path: string): T {
  return JSON.parse(readFileSync(path, 'utf8')) as T
}

export function parseRows(patch: string) {
  const doc = parseDocument(patch)
  assert.deepEqual(doc.errors, [])
  assert.ok(isSeq(doc.contents))
  const [insert] = doc.contents.items
  assert.ok(isMap(insert))
  const rows = insert.get('insert', true)
  assert.ok(isSeq(rows))
  return rows.items.map(row => {
    assert.ok(isMap(row))
    return row
  })
}

export function writeJson(path: string, value: unknown) {
  writeFileSync(path, `${JSON.stringify(value, null, 2)}\n`)
}

export function snapshot(dir: string) {
  const files: Record<string, string> = {}
  const walk = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name)
      if (entry.isDirectory()) walk(path)
      else files[path] = createHash('sha256').update(readFileSync(path)).digest('hex')
    }
  }
  walk(dir)
  return files
}
