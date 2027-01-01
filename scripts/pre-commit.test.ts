import { spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'pre-commit-'))
  for (const dir of ['bin', 'host', 'node_modules/.bin']) {
    mkdirSync(join(root, dir), { recursive: true })
  }
  copyFileSync(join(import.meta.dirname, '../bin/pre-commit'), join(root, 'bin/pre-commit'))
  stub('node_modules/.bin/lint-staged', '')
  container('down')
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function stub(path: string, script: string): void {
  writeFileSync(join(root, path), `#!/bin/sh\n${script}\n`)
  chmodSync(join(root, path), 0o755)
}

/** Puts `tool` on the host's PATH, exiting with `exit` when it does its work. */
function onHost(tool: 'pnpm' | 'gitleaks', exit = 0): void {
  stub(
    `host/${tool}`,
    `case "$*" in *--help*) exit 0 ;; esac\necho "host: ${tool} $*"\nexit ${exit}`,
  )
}

/** Stands in for bin/dexec, with the container stopped, or up with or without gitleaks. */
function container(state: 'down' | 'up' | 'up, no gitleaks', gitleaksExit = 0): void {
  if (state === 'down') {
    stub('bin/dexec', 'echo "service sdk is not running" >&2; exit 1')
    return
  }
  const version = state === 'up' ? 0 : 127
  stub(
    'bin/dexec',
    `case "$*" in
  true) exit 0 ;;
  *"gitleaks version"*) exit ${String(version)} ;;
  *gitleaks*) echo "container: $*"; exit ${String(gitleaksExit)} ;;
  *) echo "container: $*" ;;
esac`,
  )
}

function commit(env: Record<string, string> = {}): { status: number | null; output: string } {
  const { status, stdout, stderr } = spawnSync('/bin/bash', [join(root, 'bin/pre-commit')], {
    encoding: 'utf8',
    // Only the stubs and the base system, so a real pnpm or gitleaks can't answer.
    env: { PATH: `${join(root, 'host')}:/usr/bin:/bin`, ...env },
  })
  return { status, output: stdout + stderr }
}

describe('pre-commit', () => {
  it("uses the host's tools when it has them", () => {
    onHost('pnpm')
    onHost('gitleaks')

    const { status, output } = commit()

    expect(status).toBe(0)
    expect(output).toContain('host: pnpm lint-staged')
    expect(output).toContain('host: gitleaks git --pre-commit --staged')
    expect(output).not.toContain('skipped')
  })

  it("falls back to the container's tools", () => {
    container('up')

    const { status, output } = commit()

    expect(status).toBe(0)
    expect(output).toMatch(/container: .*pnpm lint-staged/)
    expect(output).toMatch(/container: .*gitleaks git --pre-commit --staged/)
  })

  it('hands the container the index being committed, which `git commit -a` moves', () => {
    container('up')

    const { output } = commit({ GIT_INDEX_FILE: join(root, '.git/index.lock') })

    expect(output).toContain('GIT_INDEX_FILE=.git/index.lock pnpm lint-staged')
    expect(output).toContain('GIT_INDEX_FILE=.git/index.lock gitleaks git')
  })

  it('warns and lets the commit through when the container is stopped', () => {
    const { status, output } = commit()

    expect(status).toBe(0)
    expect(output).toMatch(/skipped Prettier and ESLint/)
    expect(output).toMatch(/skipped the gitleaks secret scan/)
  })

  it('warns about gitleaks alone when neither side has it', () => {
    container('up, no gitleaks')

    const { status, output } = commit()

    expect(status).toBe(0)
    expect(output).not.toMatch(/skipped Prettier/)
    expect(output).toMatch(/skipped the gitleaks secret scan/)
  })

  it('warns when dependencies are not installed', () => {
    onHost('pnpm')
    onHost('gitleaks')
    rmSync(join(root, 'node_modules'), { recursive: true })

    const { status, output } = commit()

    expect(status).toBe(0)
    expect(output).toMatch(/skipped Prettier and ESLint/)
  })

  it('blocks the commit when a check that ran fails', () => {
    onHost('pnpm', 1)
    onHost('gitleaks')
    expect(commit().status).toBe(1)

    onHost('pnpm')
    onHost('gitleaks', 1)
    expect(commit().status).toBe(1)

    rmSync(join(root, 'host/gitleaks'))
    container('up', 1)
    expect(commit().status).toBe(1)
  })
})
