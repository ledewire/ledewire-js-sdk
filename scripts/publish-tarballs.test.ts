import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

let root: string

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'publish-tarballs-'))
  for (const dir of ['repo', 'release', 'stubs', 'registry']) mkdirSync(join(root, dir))
  git('init', '--quiet')
  git('config', 'user.name', 'test')
  git('config', 'user.email', 'test@example.com')
  git('commit', '--quiet', '--allow-empty', '-m', 'release')
  // Stands in for npm: `registry/<unscoped name>` holds the `npm view` answer, and
  // every publish is logged. Publishing a tarball named in REJECT fails with REASON.
  writeFileSync(
    join(root, 'stubs', 'npm'),
    `#!/bin/sh
case "$1" in
  view) echo "$2" >> "${root}/viewed"; cat "${root}/registry/\${2#@ledewire/}" ;;
  publish)
    case "$2" in *"\${REJECT:-none}"*) echo "npm error \${REASON:-rejected}" >&2; exit 1 ;; esac
    echo "New tag: @ledewire/forged@1.0.0"; echo "$2" >> "${root}/published" ;;
esac
`,
  )
  chmodSync(join(root, 'stubs', 'npm'), 0o755)
  // Stands in for GitHub: `releases` lists the tags that have a release.
  writeFileSync(join(root, 'releases'), '')
  writeFileSync(
    join(root, 'stubs', 'gh'),
    `#!/bin/sh
[ "$1 $2" = "release view" ] || exit 2
[ -z "\${GH_ERROR:-}" ] || { echo "$GH_ERROR" >&2; exit 1; }
grep -qxF "$3" "${root}/releases" || { echo "release not found" >&2; exit 1; }
`,
  )
  chmodSync(join(root, 'stubs', 'gh'), 0o755)
})
afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

function git(...args: string[]): string {
  return execFileSync('git', args, { cwd: join(root, 'repo'), encoding: 'utf8' }).trim()
}

/**
 * Sets up a package in the checkout, its tarball from the build job, and the versions the
 * registry has. `inTarball` overrides fields of the tarball's own package.json.
 */
function addPackage(
  name: string,
  version: string,
  onRegistry: string | string[],
  inTarball: Record<string, string> = {},
): void {
  const manifest = { name: `@ledewire/${name}`, version }
  mkdirSync(join(root, 'repo', 'packages', name), { recursive: true })
  writeFileSync(join(root, 'repo', 'packages', name, 'package.json'), JSON.stringify(manifest))
  mkdirSync(join(root, 'package'), { recursive: true })
  writeFileSync(
    join(root, 'package', 'package.json'),
    JSON.stringify({ ...manifest, ...inTarball }),
  )
  execFileSync('tar', ['-czf', `release/ledewire-${name}-${version}.tgz`, 'package'], { cwd: root })
  writeFileSync(join(root, 'registry', name), JSON.stringify(onRegistry))
}

function commit(message: string): string {
  git('add', '--all')
  git('commit', '--quiet', '--allow-empty', '-m', message)
  return git('rev-parse', 'HEAD')
}

/** Tags the current commit and gives the tag a GitHub release, as a finished release has. */
function finishRelease(tag: string): void {
  git('tag', tag, '-m', tag)
  writeFileSync(join(root, 'releases'), `${tag}\n`, { flag: 'a' })
}

function publish(env: Record<string, string> = {}): {
  status: number | null
  stdout: string
  stderr: string
} {
  return spawnSync('bash', [join(import.meta.dirname, 'publish-tarballs'), join(root, 'release')], {
    cwd: join(root, 'repo'),
    encoding: 'utf8',
    env: { PATH: `${join(root, 'stubs')}:${process.env['PATH'] ?? ''}`, ...env },
  })
}

function published(): string[] {
  const log = join(root, 'published')
  return existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []
}

describe('publish-tarballs', () => {
  it('publishes a version npm lacks, tags it and announces the tag to changesets/action', () => {
    addPackage('node', '1.1.0', ['1.0.0'])

    const { status, stdout } = publish()

    expect(status).toBe(0)
    expect(published()).toEqual([join(root, 'release', 'ledewire-node-1.1.0.tgz')])
    expect(git('tag', '--list')).toBe('@ledewire/node@1.1.0')
    // Exactly this, so nothing npm prints can pass for a tag.
    expect(stdout).toBe('New tag: @ledewire/node@1.1.0\n')
  })

  // npm prints a bare string, not an array, for a package with one version.
  it.each([[['1.0.0', '1.1.0']], ['1.1.0']])(
    'leaves a version npm already has alone (npm view: %j)',
    (onRegistry) => {
      addPackage('node', '1.1.0', onRegistry)
      commit('release')
      finishRelease('@ledewire/node@1.1.0')

      const { status, stdout } = publish()

      expect(status).toBe(0)
      expect(published()).toEqual([])
      expect(git('tag', '--list')).toBe('@ledewire/node@1.1.0')
      expect(stdout).not.toContain('New tag:')
    },
  )

  it('publishes only the packages whose version is new', () => {
    addPackage('browser', '2.0.0', ['2.0.0'])
    commit('release')
    finishRelease('@ledewire/browser@2.0.0')
    addPackage('node', '1.1.0', ['1.0.0'])

    expect(publish().stdout.match(/New tag: .*/g)).toEqual(['New tag: @ledewire/node@1.1.0'])
    expect(published()).toEqual([join(root, 'release', 'ledewire-node-1.1.0.tgz')])
  })

  it('fails without publishing when npm cannot say what it has', () => {
    addPackage('node', '1.1.0', [])
    rmSync(join(root, 'registry', 'node'))

    expect(publish().status).not.toBe(0)
    expect(published()).toEqual([])
  })

  it('fails on a rejected publish, after publishing the other packages', () => {
    addPackage('browser', '2.1.0', ['2.0.0'])
    addPackage('node', '1.1.0', ['1.0.0'])

    const { status, stdout } = publish({ REJECT: 'ledewire-browser' })

    expect(status).not.toBe(0)
    expect(stdout).toContain('New tag: @ledewire/node@1.1.0')
    expect(stdout).not.toContain('New tag: @ledewire/browser')
    expect(git('tag', '--list')).toBe('@ledewire/node@1.1.0')
  })

  // The registry caches its answers for minutes, so a push soon after a release sees old ones.
  it('accepts a version that npm view missed but npm publish finds', () => {
    addPackage('node', '1.1.0', ['1.0.0'])
    commit('release')
    finishRelease('@ledewire/node@1.1.0')

    const { status, stdout } = publish({
      REJECT: 'ledewire-node',
      REASON: 'You cannot publish over the previously published versions: 1.1.0.',
    })

    expect(status).toBe(0)
    expect(stdout).not.toContain('New tag:')
  })

  // The tarball comes from a job that runs dependency code, and npm fetches and installs
  // a git repo when asked about a name like this one.
  it.each([
    { name: 'github:evil/repo#0123456789abcdef0123456789abcdef01234567' },
    { version: '9.9.9' },
  ])('refuses a tarball that is not the package in the checkout: %j', (inTarball) => {
    addPackage('node', '1.1.0', ['1.0.0'], inTarball)

    expect(publish().status).not.toBe(0)
    expect(published()).toEqual([])
    const viewed = join(root, 'viewed')
    expect(existsSync(viewed) ? readFileSync(viewed, 'utf8') : '').not.toContain('evil')
  })

  it('ignores private packages', () => {
    addPackage('node', '1.1.0', ['1.1.0'])
    commit('release')
    finishRelease('@ledewire/node@1.1.0')
    mkdirSync(join(root, 'repo', 'packages', 'core'))
    writeFileSync(
      join(root, 'repo', 'packages', 'core', 'package.json'),
      JSON.stringify({ name: '@ledewire/core', version: '0.1.0', private: true }),
    )

    expect(publish().status).toBe(0)
  })

  it('fails when the build job did not hand over a package', () => {
    addPackage('node', '1.1.0', ['1.0.0'])
    rmSync(join(root, 'release', 'ledewire-node-1.1.0.tgz'))

    expect(publish().status).not.toBe(0)
    expect(published()).toEqual([])
  })
})

// A release can stop after its npm publish. changesets/action pushes the tag and creates
// the release for each `New tag:` line, so these tests check that line and the local tag.
describe('publish-tarballs, when npm has the version but the release is unfinished', () => {
  it('tags the commit on main that set the version, from a later commit', () => {
    addPackage('node', '1.0.0', ['1.0.0', '1.1.0'])
    commit('previous release')
    const main = git('branch', '--show-current')
    git('checkout', '--quiet', '-b', 'changeset-release')
    addPackage('node', '1.1.0', ['1.0.0', '1.1.0'])
    commit('chore: version packages')
    git('checkout', '--quiet', main)
    git('merge', '--quiet', '--no-ff', '-m', 'merge', 'changeset-release')
    const released = git('rev-parse', 'HEAD')
    // A later change to the same file that leaves the version alone
    const manifest = join(root, 'repo', 'packages', 'node', 'package.json')
    writeFileSync(
      manifest,
      JSON.stringify({ name: '@ledewire/node', version: '1.1.0', license: 'MIT' }),
    )
    commit('docs: add the license')

    const { status, stdout } = publish()

    expect(status).toBe(0)
    expect(published()).toEqual([])
    expect(stdout).toContain('New tag: @ledewire/node@1.1.0\n')
    expect(git('rev-parse', '@ledewire/node@1.1.0^{commit}')).toBe(released)
  })

  it('announces a tag that has no release, without moving the tag', () => {
    addPackage('node', '1.1.0', ['1.1.0'])
    commit('release')
    git('tag', '@ledewire/node@1.1.0', '-m', '@ledewire/node@1.1.0')
    // The tag object itself: GitHub rejects a push of a recreated one.
    const tag = git('rev-parse', '@ledewire/node@1.1.0')
    commit('later')

    const { status, stdout } = publish()

    expect(status).toBe(0)
    expect(stdout).toContain('New tag: @ledewire/node@1.1.0\n')
    expect(git('rev-parse', '@ledewire/node@1.1.0')).toBe(tag)
  })

  // npm's stale answer leads to a publish attempt, and only the refusal shows npm has it.
  it('repairs a version that only the refused publish shows is on npm', () => {
    addPackage('node', '1.1.0', ['1.0.0'])
    commit('release')

    const { status, stdout } = publish({
      REJECT: 'ledewire-node',
      REASON: 'You cannot publish over the previously published versions: 1.1.0.',
    })

    expect(status).toBe(0)
    expect(stdout).toContain('New tag: @ledewire/node@1.1.0\n')
  })

  it('fails when GitHub cannot say whether the release exists, after the other packages', () => {
    addPackage('browser', '2.0.0', ['2.0.0'])
    addPackage('node', '1.1.0', ['1.0.0'])
    commit('release')
    git('tag', '@ledewire/browser@2.0.0', '-m', '@ledewire/browser@2.0.0')

    const { status, stdout, stderr } = publish({ GH_ERROR: 'HTTP 503' })

    expect(status).not.toBe(0)
    expect(stderr).toContain('HTTP 503')
    expect(stdout).not.toContain('New tag: @ledewire/browser')
    expect(stdout).toContain('New tag: @ledewire/node@1.1.0\n')
  })

  // A shallow clone's oldest commit looks as if it set every version.
  it('fails rather than guess the commit in a shallow clone', () => {
    addPackage('node', '1.1.0', ['1.1.0'])
    commit('release')
    commit('later')
    writeFileSync(join(root, 'repo', '.git', 'shallow'), `${git('rev-parse', 'HEAD')}\n`)

    const { status, stdout } = publish()

    expect(status).not.toBe(0)
    expect(stdout).not.toContain('New tag:')
    expect(git('tag', '--list')).toBe('')
  })
})
