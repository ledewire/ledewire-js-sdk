import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'apply-version-patch-'))
  mkdirSync(join(root, 'repo'))
  git('init', '--quiet')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@example.com')
  write('.changeset/brave-cats.md', 'A fix.\n')
  write('packages/node/package.json', '{"version":"1.0.0"}\n')
  write('packages/node/CHANGELOG.md', '## 1.0.0\n')
  write('scripts/tool', 'echo safe\n')
  git('add', '--all')
  git('commit', '--quiet', '-m', 'base')
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: join(root, 'repo'), encoding: 'utf8' })
}

function write(path: string, content: string): void {
  mkdirSync(dirname(join(root, 'repo', path)), { recursive: true })
  writeFileSync(join(root, 'repo', path), content)
}

/** Makes the working tree's changes the patch, as the build job does, then undoes them. */
function handOver(): void {
  git('add', '--all')
  writeFileSync(join(root, 'version.patch'), git('diff', '--cached', '--binary'))
  git('reset', '--quiet', '--hard')
}

function apply(): { status: number | null; stderr: string } {
  return spawnSync(
    'bash',
    [join(import.meta.dirname, 'apply-version-patch'), join(root, 'version.patch')],
    { cwd: join(root, 'repo'), encoding: 'utf8' },
  )
}

describe('apply-version-patch', () => {
  it('applies what `changeset version` changes', () => {
    rmSync(join(root, 'repo/.changeset/brave-cats.md'))
    write('packages/node/package.json', '{"version":"1.0.1"}\n')
    write('packages/node/CHANGELOG.md', '## 1.0.1\n\n## 1.0.0\n')
    write('examples/node-merchant/CHANGELOG.md', '## 0.0.2\n')
    handOver()

    expect(apply().status).toBe(0)
    expect(existsSync(join(root, 'repo/.changeset/brave-cats.md'))).toBe(false)
    expect(readFileSync(join(root, 'repo/packages/node/package.json'), 'utf8')).toContain('1.0.1')
    expect(existsSync(join(root, 'repo/examples/node-merchant/CHANGELOG.md'))).toBe(true)
  })

  // changesets/action copies each changelog into the public PR body, following links.
  it('refuses a changelog turned into a symlink', () => {
    rmSync(join(root, 'repo/packages/node/CHANGELOG.md'))
    symlinkSync('/home/runner/.netrc', join(root, 'repo/packages/node/CHANGELOG.md'))
    handOver()

    const { status, stderr } = apply()

    expect(status).not.toBe(0)
    expect(stderr).toContain('packages/node/CHANGELOG.md')
    expect(git('status', '--porcelain')).toBe('')
  })

  it.each(['.github/workflows/evil.yml', 'scripts/tool', 'packages/node/src/CHANGELOG.md'])(
    'refuses a change to %s',
    (path) => {
      write(path, 'evil\n')
      handOver()

      const { status, stderr } = apply()

      expect(status).not.toBe(0)
      expect(stderr).toContain(path)
      expect(git('status', '--porcelain')).toBe('')
    },
  )
})
