import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'check-changeset-'))
  mkdirSync(join(root, 'scripts'))
  mkdirSync(join(root, 'stubs'))
  copyFileSync(
    join(import.meta.dirname, 'check-changeset'),
    join(root, 'scripts', 'check-changeset'),
  )
  // Stands in for pnpm: prints what it was asked to run, exits as told.
  writeFileSync(join(root, 'stubs', 'pnpm'), '#!/bin/sh\necho "pnpm $*"\nexit "${STUB_EXIT:-0}"\n')
  chmodSync(join(root, 'stubs', 'pnpm'), 0o755)
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function run(env: Record<string, string> = {}): { status: number | null; stdout: string } {
  return spawnSync('bash', [join(root, 'scripts', 'check-changeset')], {
    encoding: 'utf8',
    env: { PATH: `${join(root, 'stubs')}:${process.env['PATH'] ?? ''}`, ...env },
  })
}

describe('check-changeset', () => {
  it('compares against origin/main when there is no .env', () => {
    expect(run().stdout).toContain('pnpm changeset status --since=origin/main')
  })

  it("compares against the .env's BASE_BRANCH", () => {
    writeFileSync(join(root, '.env'), 'ISSUE_NUMBER=1\nBASE_BRANCH=feature/x\n')
    expect(run().stdout).toContain('--since=origin/feature/x')
  })

  it('prefers a BASE_BRANCH from the environment, which is how CI names the PR base', () => {
    writeFileSync(join(root, '.env'), 'BASE_BRANCH=feature/x\n')
    expect(run({ BASE_BRANCH: 'feature/y' }).stdout).toContain('--since=origin/feature/y')
  })

  it('fails when the changeset is missing', () => {
    expect(run({ STUB_EXIT: '1' }).status).toBe(1)
  })

  it('skips only for a truthy SHIP_SKIP_CHANGESET', () => {
    const skipped = run({ SHIP_SKIP_CHANGESET: '1', STUB_EXIT: '1' })
    expect(skipped.status).toBe(0)
    expect(skipped.stdout).not.toContain('pnpm changeset')

    for (const value of ['', '0', 'no', 'false']) {
      expect(run({ SHIP_SKIP_CHANGESET: value }).stdout).toContain('pnpm changeset')
    }
  })
})
