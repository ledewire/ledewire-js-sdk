import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { recount, type RatchetKind } from './count-ratchet'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'count-ratchet-'))
  execFileSync('git', ['init', '--quiet'], { cwd: root })
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** Writes `files` and tracks them, with `kind`'s Ceiling set to `ceiling`. */
function repo(kind: RatchetKind, ceiling: string, files: Record<string, string>): void {
  for (const [path, text] of Object.entries({ [`ceilings/${kind}`]: ceiling, ...files })) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  execFileSync('git', ['add', '--all'], { cwd: root })
}

describe('recount', () => {
  it('fails above the Ceiling, naming the count, the Ceiling and each location', () => {
    repo('eslint-disable', '1\n', {
      'src/a.ts': 'const a = 1\n// eslint-disable-next-line no-var -- old\nvar b\n',
      'src/b.ts': '/* eslint-disable no-var */\n',
    })

    const result = recount('eslint-disable', root)

    expect(result.ok).toBe(false)
    expect(result.message).toContain('eslint-disable: 2 directives, above the Ceiling of 1')
    expect(result.message).toContain('src/a.ts:2')
    expect(result.message).toContain('src/b.ts:1')
  })

  it('passes at the Ceiling, and below it without a Ceiling change', () => {
    repo('eslint-disable', '1\n', { 'a.ts': '// eslint-disable-line no-var\n' })
    expect(recount('eslint-disable', root).ok).toBe(true)

    writeFileSync(join(root, 'a.ts'), '')
    expect(recount('eslint-disable', root).ok).toBe(true)
  })

  it('ignores mentions in Markdown and docs/, untracked files, and deleted files', () => {
    repo('eslint-disable', '0\n', {
      'AGENTS.md': '// eslint-disable-next-line no-var\n',
      'docs/api/assets/main.js': '/* eslint-disable */\n',
      'gone.ts': '// eslint-disable-line\n',
    })
    rmSync(join(root, 'gone.ts'))
    writeFileSync(join(root, 'scratch.ts'), '// eslint-disable-line\n')

    expect(recount('eslint-disable', root).ok).toBe(true)
  })

  it.each([
    '/* v8 ignore */',
    '/* v8 ignore next 3 */',
    '/** c8 ignore next */',
    '// istanbul ignore if',
    '/* node:coverage ignore file */',
    '/* setup only: v8 ignore start */\nfoo()\n/* v8 ignore stop */',
  ])('counts %j as one coverage ignore', (text) => {
    repo('coverage-ignore', '0', { 'a.ts': text })

    expect(recount('coverage-ignore', root).message).toContain(
      'coverage-ignore: 1 directive, above the Ceiling of 0',
    )
  })

  it('counts shellcheck directives in .sh files and in scripts named only by their shebang', () => {
    repo('shellcheck-disable', '1', {
      'bin/tool': '#!/usr/bin/env bash\n# shellcheck disable=SC2086 # split on purpose\necho $1\n',
      'lib.sh': '# shellcheck source=x disable=SC1090\n. "$x"\n',
      LICENSE: '# shellcheck disable=SC2086\n',
    })

    expect(recount('shellcheck-disable', root).message).toContain(
      'shellcheck-disable: 2 directives, above the Ceiling of 1',
    )
  })

  it.each(['', 'five', '-1', '1.5'])('rejects %j as a Ceiling', (ceiling) => {
    repo('eslint-disable', ceiling, {})

    expect(() => recount('eslint-disable', root)).toThrow('ceilings/eslint-disable')
  })
})
