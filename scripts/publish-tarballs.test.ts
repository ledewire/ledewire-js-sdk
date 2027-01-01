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

      const { status, stdout } = publish()

      expect(status).toBe(0)
      expect(published()).toEqual([])
      expect(git('tag', '--list')).toBe('')
      expect(stdout).not.toContain('New tag:')
    },
  )

  it('publishes only the packages whose version is new', () => {
    addPackage('browser', '2.0.0', ['2.0.0'])
    addPackage('node', '1.1.0', ['1.0.0'])

    publish()

    expect(git('tag', '--list')).toBe('@ledewire/node@1.1.0')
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
